import { createMcpHandler, McpServer, type ServerContext } from '@modelcontextprotocol/server';
import { requireMcpAuth } from '@better-auth/mcp';
import { auth, MCP_RESOURCE } from '../auth.js';
import { conexaoAtiva } from '../conexoes.js';
import { registrarFerramentas } from './ferramentas.js';

// Servidor MCP do CRM (docs/MCP.md). Cada requisição chega com o access token
// do OAuth (aud = /mcp, emitido pelo plugin mcp do Better Auth): o
// requireMcpAuth confere assinatura, emissor, audiência, validade e o escopo
// crm:read; sem token, responde 401 com o WWW-Authenticate que faz o Claude
// abrir o login. Depois, conexaoAtiva confere que a pessoa não desconectou o
// aplicativo em /conta/conexoes (o JWT vale 1 h e não fica no banco).
//
// Quem é o usuário vai para as ferramentas em authInfo.extra; elas falam com
// o PostgREST com o JWT dele (server/mcp/rest.ts), então a RLS é a mesma da tela.

export interface Usuario {
  id: string;
  email: string | null;
  escopos: string[];
  clientId: string;
}

export const usuarioDe = (ctx: ServerContext): Usuario => {
  const u = ctx.http?.authInfo?.extra?.usuario as Usuario | undefined;
  if (!u) throw new Error('Sem usuário autenticado');
  return u;
};

const handler = createMcpHandler(() => {
  const servidor = new McpServer(
    { name: 'crm-oni', version: '1.0.0' },
    {
      instructions:
        'CRM comercial (Oni/Neosoluti). Tudo é visto e feito como o usuário que conectou, com as permissões dele. ' +
        'Negócio = deal/lead no funil; etapas pertencem a um funil. Se o usuário for de mais de uma organização, ' +
        'chame listar_organizacoes e passe organization_id. Antes de alterar algo, confirme com o usuário.',
    },
  );
  registrarFerramentas(servidor);
  return servidor;
}, { legacy: 'stateless', onerror: (e) => console.error('[mcp]', e.message) });

const emissor = new URL('/api/auth', MCP_RESOURCE).toString();

// 120 chamadas por minuto por usuário, por processo: segura um laço do
// cliente sem atrapalhar uma conversa normal.
const LIMITE_POR_MINUTO = 120;
const janelas = new Map<string, { inicio: number; n: number }>();
function dentroDoLimite(userId: string): boolean {
  const agora = Date.now();
  const j = janelas.get(userId);
  if (!j || agora - j.inicio > 60_000) {
    if (janelas.size > 10_000) janelas.clear();
    janelas.set(userId, { inicio: agora, n: 1 });
    return true;
  }
  return ++j.n <= LIMITE_POR_MINUTO;
}

// O cast é só de tipo: as opções literais do betterAuth() não batem com o
// BetterAuthOptions genérico em options.verification (tipo "fraco" do TS).
type AuthMcp = Parameters<typeof requireMcpAuth>[0];

export const rotaMcp = requireMcpAuth(auth as unknown as AuthMcp, async (req, claims) => {
  const userId = String(claims.sub ?? '');
  const clientId = String(claims.azp ?? claims.client_id ?? '');
  if (!userId || !clientId || !(await conexaoAtiva(userId, clientId))) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32001, message: 'Conexão desfeita: autorize de novo' }, id: null },
      { status: 401, headers: { 'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${new URL('/.well-known/oauth-protected-resource/mcp', MCP_RESOURCE)}"` } },
    );
  }
  if (!dentroDoLimite(userId)) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32000, message: 'Muitas chamadas: espere um minuto' }, id: null },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }
  const escopos = String(claims.scope ?? '').split(' ').filter(Boolean);
  const usuario: Usuario = { id: userId, email: (claims.email as string | undefined) ?? null, escopos, clientId };
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  return handler.fetch(req, { authInfo: { token, clientId, scopes: escopos, extra: { usuario } } });
}, { resource: MCP_RESOURCE, issuer: emissor, requiredScopes: ['crm:read'] });
