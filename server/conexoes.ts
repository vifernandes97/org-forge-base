import { Hono } from 'hono';
import { auth } from './auth.js';
import { authPool } from './db.js';

// Conexões do usuário com o conector MCP (docs/MCP.md): cada pessoa vê e
// desliga só as próprias autorizações (app_auth.oauth_consent). Fica fora de
// Configurações porque não é da organização, é de quem conectou.
//
// Revogar apaga o consentimento e marca os tokens do par usuário+cliente como
// revogados. O /mcp confere o consentimento a cada chamada, então o access
// token (JWT de 1 h, que não fica no banco) para de valer na hora.

export const conexoes = new Hono();

export interface Conexao {
  id: string;
  client_id: string;
  nome: string | null;
  site: string | null;
  escopos: string[];
  criada_em: string;
}

conexoes.get('/', async (c) => {
  const sessao = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!sessao?.user) return c.json({ error: 'Não autenticado' }, 401);
  const { rows } = await authPool().query<Conexao>(
    `select c.id, c.client_id, cl.name as nome, cl.uri as site, c.scopes as escopos, c.created_at as criada_em
       from oauth_consent c
       join oauth_client cl on cl.client_id = c.client_id
      where c.user_id = $1
      order by c.created_at desc`,
    [sessao.user.id]);
  return c.json(rows);
});

conexoes.delete('/:id', async (c) => {
  const sessao = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!sessao?.user) return c.json({ error: 'Não autenticado' }, 401);
  const userId = sessao.user.id;
  const cliente = await authPool().connect();
  try {
    await cliente.query('begin');
    const { rows } = await cliente.query<{ client_id: string }>(
      `delete from oauth_consent where id = $1 and user_id = $2 returning client_id`, [c.req.param('id'), userId]);
    if (!rows[0]) {
      await cliente.query('rollback');
      return c.json({ error: 'Conexão não encontrada' }, 404);
    }
    const { client_id } = rows[0];
    await cliente.query(
      `update oauth_refresh_token set revoked = now() where user_id = $1 and client_id = $2 and revoked is null`, [userId, client_id]);
    await cliente.query(
      `update oauth_access_token set revoked = now() where user_id = $1 and client_id = $2 and revoked is null`, [userId, client_id]);
    await cliente.query('commit');
    return c.json({ ok: true });
  } catch (e) {
    await cliente.query('rollback').catch(() => {});
    throw e;
  } finally {
    cliente.release();
  }
});

/** O /mcp chama a cada requisição: sem consentimento vivo, o token não vale mais. */
export async function conexaoAtiva(userId: string, clientId: string): Promise<boolean> {
  const { rowCount } = await authPool().query(
    `select 1 from oauth_consent where user_id = $1 and client_id = $2 limit 1`, [userId, clientId]);
  return (rowCount ?? 0) > 0;
}
