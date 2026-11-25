// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// As travas do conector MCP (docs/MCP.md) que a RLS não cobre sozinha:
// escopo crm:write, papel viewer (mover_etapa grava pelo pool de serviço),
// etapa de outro funil e tipos de tarefa com integração (Orbi).

const moverEtapa = vi.fn();
vi.mock('../negocios/etapa.js', () => ({ moverEtapa: (...a: unknown[]) => moverEtapa(...a) }));
vi.mock('./index.js', () => ({
  usuarioDe: (ctx: { http: { authInfo: { extra: { usuario: unknown } } } }) => ctx.http.authInfo.extra.usuario,
}));

// PostgREST falso: cada tabela devolve o que o teste pôs em `tabelas`, e
// grava as chamadas de escrita.
let tabelas: Record<string, unknown>;
let escritas: { tabela: string; op: string; valor: unknown }[];
let consultas: number;
function cadeia(tabela: string, op = 'select', valor?: unknown) {
  const c: Record<string, unknown> = {};
  const self = () => c;
  for (const m of ['select', 'eq', 'is', 'order', 'limit', 'ilike', 'lte']) c[m] = self;
  c.maybeSingle = self;
  c.single = self;
  c.then = (res: (v: unknown) => void) => {
    if (op !== 'select') escritas.push({ tabela, op, valor });
    const d = tabelas[tabela];
    return Promise.resolve({ data: typeof d === 'function' ? d() : d ?? null, error: null }).then(res);
  };
  return c;
}
vi.mock('./rest.js', () => ({
  restComo: async () => {
    consultas++;
    return {
      from: (t: string) => ({
        ...cadeia(t),
        insert: (v: unknown) => cadeia(t, 'insert', v),
        update: (v: unknown) => cadeia(t, 'update', v),
      }),
      rpc: () => cadeia('rpc'),
    };
  },
}));

const { registrarFerramentas } = await import('./ferramentas.js');

type Resultado = { isError?: boolean; content: { text: string }[] };
const ferramentas: Record<string, (args: unknown, ctx: unknown) => Promise<Resultado>> = {};
registrarFerramentas({ registerTool: (nome: string, _c: unknown, cb: never) => { ferramentas[nome] = cb; } } as never);

const usuario = (escopos = ['crm:read', 'crm:write']) => ({
  http: { authInfo: { extra: { usuario: { id: 'u1', email: 'a@b.c', escopos, clientId: 'claude' } } } },
});

const ORG = 'org-1';
const negocio = { id: 'lead-1', organization_id: ORG, name: 'Buffet X', funnel_id: 'funil-1', stage_id: 'etapa-a' };
const etapa = (id: string, funnel_id = 'funil-1') => ({ id, name: id, position: 0, funnel_id, sla_hours: null, webhook_url: null });

beforeEach(() => {
  moverEtapa.mockReset();
  escritas = [];
  consultas = 0;
  tabelas = {
    leads: negocio,
    organization_members: { role: 'member' },
    profiles: { full_name: 'Ana' },
  };
});

describe('escopo crm:write', () => {
  it('conexão só de leitura não escreve e nem consulta o banco', async () => {
    const r = await ferramentas.adicionar_nota({ negocio_id: 'lead-1', texto: 'oi' }, usuario(['crm:read']));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/só de leitura/);
    expect(consultas).toBe(0);
    expect(escritas).toEqual([]);
  });
});

describe('mover_etapa', () => {
  it('viewer não move (moverEtapa passa por cima da RLS)', async () => {
    tabelas.organization_members = { role: 'viewer' };
    const r = await ferramentas.mover_etapa({ negocio_id: 'lead-1', etapa_id: 'etapa-b' }, usuario());
    expect(r.isError).toBe(true);
    expect(moverEtapa).not.toHaveBeenCalled();
  });

  it('recusa etapa de outro funil', async () => {
    let n = 0;
    tabelas.stages = () => (n++ === 0 ? etapa('etapa-a') : etapa('etapa-z', 'funil-2'));
    const r = await ferramentas.mover_etapa({ negocio_id: 'lead-1', etapa_id: 'etapa-z' }, usuario());
    expect(r.content[0].text).toMatch(/outro funil/);
    expect(moverEtapa).not.toHaveBeenCalled();
  });

  it('move pelo moverEtapa, marcando via mcp', async () => {
    let n = 0;
    tabelas.stages = () => (n++ === 0 ? etapa('etapa-a') : etapa('etapa-b'));
    moverEtapa.mockResolvedValue(true);
    const r = await ferramentas.mover_etapa({ negocio_id: 'lead-1', etapa_id: 'etapa-b' }, usuario());
    expect(r.isError).toBeFalsy();
    expect(moverEtapa).toHaveBeenCalledWith(expect.objectContaining({
      leadId: 'lead-1', userId: 'u1', quem: 'Ana', metadata: { via: 'mcp', client_id: 'claude' },
    }));
  });
});

describe('criar_tarefa e concluir_tarefa', () => {
  it('não cria tarefa de tipo com integração (Orbi)', async () => {
    tabelas.task_types = [{ code: 'meeting', label: 'Reunião', action: 'orbi_meeting' }, { code: 'call', label: 'Ligação', action: 'none' }];
    const r = await ferramentas.criar_tarefa({ negocio_id: 'lead-1', titulo: 'Demo', vencimento: '2026-11-27T14:00:00-03:00', tipo: 'meeting', prioridade: 'medium' }, usuario());
    expect(r.content[0].text).toMatch(/integração/);
    expect(escritas).toEqual([]);
  });

  it('não conclui tarefa do Orbi', async () => {
    tabelas.tasks = { id: 't1', organization_id: ORG, title: 'Demo', completed_at: null, external_status: 'accepted', task_types: { action: 'orbi_meeting' } };
    const r = await ferramentas.concluir_tarefa({ tarefa_id: 't1' }, usuario());
    expect(r.isError).toBe(true);
    expect(escritas).toEqual([]);
  });
});
