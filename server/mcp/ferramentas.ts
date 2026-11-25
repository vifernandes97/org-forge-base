import { z } from 'zod4';
import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import { moverEtapa, type Etapa } from '../negocios/etapa.js';
import { usuarioDe, type Usuario } from './index.js';
import { restComo, type Rest } from './rest.js';

// Ferramentas do conector MCP (docs/MCP.md, tabela "Ferramentas"). Todas leem
// e gravam pelo PostgREST com o JWT do usuário (RLS). A exceção é mover_etapa,
// que confere o acesso pela RLS e só então chama moverEtapa() (pool de
// serviço), para manter atividade, SLA e webhook da etapa iguais ao Kanban.
//
// Fora de propósito (AGENTS.md): criar negócio/empresa/contato (só por
// resolve_company_contact), editar empresa, tarefas com action (Orbi),
// external_*, WhatsApp e apagar qualquer coisa.

class ErroDaFerramenta extends Error {}

const ok = (dados: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(dados, null, 2) }] });
const falha = (msg: string): CallToolResult => ({ content: [{ type: 'text', text: msg }], isError: true });

type Corpo<A> = (args: A, u: Usuario, rest: Rest) => Promise<unknown>;

/** Envolve a ferramenta: usuário do token, escopo, PostgREST dele, erro legível e log sem conteúdo. */
function executar<A>(nome: string, escrita: boolean, corpo: Corpo<A>) {
  return async (args: A, ctx: ServerContext): Promise<CallToolResult> => {
    const inicio = Date.now();
    const u = usuarioDe(ctx);
    try {
      if (escrita && !u.escopos.includes('crm:write')) {
        throw new ErroDaFerramenta('Esta conexão é só de leitura. Para alterar o CRM, desconecte e conecte de novo autorizando alterações.');
      }
      return ok(await corpo(args, u, await restComo(u)));
    } catch (e) {
      if (e instanceof ErroDaFerramenta) return falha(e.message);
      console.error(`[mcp] ${nome}`, e);
      return falha('Erro ao consultar o CRM. Tente de novo em instantes.');
    } finally {
      console.log(`[mcp] ${nome} user=${u.id} client=${u.clientId} ${Date.now() - inicio}ms`);
    }
  };
}

/** PostgREST devolve { data, error }: erro vira exceção, sem vazar detalhe do banco ao cliente. */
function dados<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

const orgSchema = z.string().uuid().optional()
  .describe('Organização (de listar_organizacoes). Obrigatório só para quem é de mais de uma.');

async function organizacao(rest: Rest, u: Usuario, informada?: string): Promise<string> {
  const membros = dados(await rest.from('organization_members').select('organization_id').eq('user_id', u.id)) as { organization_id: string }[];
  const ids = membros.map((m) => m.organization_id);
  if (informada) {
    if (!ids.includes(informada)) throw new ErroDaFerramenta('Você não faz parte dessa organização.');
    return informada;
  }
  if (ids.length === 1) return ids[0];
  if (!ids.length) throw new ErroDaFerramenta('Seu usuário não faz parte de nenhuma organização.');
  throw new ErroDaFerramenta('Você faz parte de mais de uma organização: chame listar_organizacoes e passe organization_id.');
}

interface NegocioBase {
  id: string;
  organization_id: string;
  name: string;
  funnel_id: string;
  stage_id: string;
}

/** Lê o negócio com a RLS do usuário: se não vem, ele não tem acesso (ou não existe). */
async function negocioVisivel(rest: Rest, id: string): Promise<NegocioBase> {
  const n = dados(await rest.from('leads').select('id, organization_id, name, funnel_id, stage_id').eq('id', id).is('merged_into_lead_id', null).maybeSingle()) as NegocioBase | null;
  if (!n) throw new ErroDaFerramenta('Negócio não encontrado (ou você não tem acesso a ele).');
  return n;
}

/**
 * Mesma regra das policies de escrita em leads, tasks e lead_activities
 * (owner/admin/member); o viewer só lê. Em mover_etapa é a única barreira,
 * porque moverEtapa grava pelo pool de serviço; nas outras, a RLS também
 * barraria, e isto só troca o erro genérico por um que a pessoa entende.
 */
async function exigirPapelQueAltera(rest: Rest, u: Usuario, org: string) {
  const m = dados(await rest.from('organization_members').select('role').eq('user_id', u.id).eq('organization_id', org).maybeSingle()) as { role: string } | null;
  if (!m || !['owner', 'admin', 'member'].includes(m.role)) {
    throw new ErroDaFerramenta('Seu papel nesta organização é só de leitura: você não pode alterar o CRM.');
  }
}

const SITUACAO = { aberto: 'open', ganho: 'won', inativo: 'inactive' } as const;

export function registrarFerramentas(s: McpServer) {
  const leitura = { readOnlyHint: true, openWorldHint: false } as const;

  s.registerTool('listar_organizacoes', {
    title: 'Listar organizações',
    description: 'Organizações do CRM de que o usuário faz parte, com o papel dele em cada uma.',
    inputSchema: z.object({}),
    annotations: leitura,
  }, executar('listar_organizacoes', false, async (_a: Record<string, never>, u, rest) => {
    return dados(await rest.from('organization_members').select('organization_id, role, organizations(name)').eq('user_id', u.id));
  }));

  s.registerTool('listar_funis', {
    title: 'Listar funis e etapas',
    description: 'Funis de venda da organização e as etapas de cada um, na ordem. Use os ids em buscar_negocios e mover_etapa.',
    inputSchema: z.object({ organization_id: orgSchema }),
    annotations: leitura,
  }, executar('listar_funis', false, async (a: { organization_id?: string }, u, rest) => {
    const org = await organizacao(rest, u, a.organization_id);
    return dados(await rest.from('funnels')
      .select('id, name, is_default, stages(id, name, position, sla_hours)')
      .eq('organization_id', org).order('name').order('position', { referencedTable: 'stages' }));
  }));

  s.registerTool('buscar_empresas', {
    title: 'Buscar empresas',
    description: 'Busca empresas por nome fantasia, razão social, CNPJ ou dados de contato. 20 por página.',
    inputSchema: z.object({
      busca: z.string().optional().describe('Texto: nome, CNPJ, e-mail ou telefone de um contato'),
      pagina: z.number().int().min(0).default(0),
      organization_id: orgSchema,
    }),
    annotations: leitura,
  }, executar('buscar_empresas', false, async (a: { busca?: string; pagina: number; organization_id?: string }, u, rest) => {
    const org = await organizacao(rest, u, a.organization_id);
    const r = dados(await rest.rpc('list_companies', { p_org: org, p_filters: { q: a.busca ?? '' }, p_page: a.pagina, p_page_size: 20 })) as { rows: Record<string, unknown>[]; total: number };
    return {
      total: r.total,
      pagina: a.pagina,
      empresas: r.rows.map((e) => ({
        id: e.id, nome: e.trade_name, razao_social: e.legal_name, cnpj: e.cnpj, instagram: e.instagram, segmento: e.segment_label,
        contatos: e.contacts_count, negocios_abertos: e.open_leads_count, valor_aberto: e.open_value, ultima_atividade: e.last_activity_at,
      })),
    };
  }));

  s.registerTool('buscar_contatos', {
    title: 'Buscar contatos',
    description: 'Busca contatos por nome, e-mail ou telefone. 20 por página.',
    inputSchema: z.object({
      busca: z.string().optional(),
      pagina: z.number().int().min(0).default(0),
      organization_id: orgSchema,
    }),
    annotations: leitura,
  }, executar('buscar_contatos', false, async (a: { busca?: string; pagina: number; organization_id?: string }, u, rest) => {
    const org = await organizacao(rest, u, a.organization_id);
    const r = dados(await rest.rpc('list_contacts', { p_org: org, p_filters: { q: a.busca ?? '' }, p_page: a.pagina, p_page_size: 20 })) as { rows: Record<string, unknown>[]; total: number };
    return {
      total: r.total,
      pagina: a.pagina,
      contatos: r.rows.map((c) => ({
        id: c.id, nome: c.name, email: c.email, telefone: c.phone, empresa_id: c.company_id, empresa: c.company_trade_name,
        negocios: c.leads_count, em_negocio_aberto: c.in_active_lead,
      })),
    };
  }));

  s.registerTool('buscar_negocios', {
    title: 'Buscar negócios',
    description: 'Negócios (deals) do funil, do mais recente em atividade para o mais antigo. Filtra por texto, funil, etapa, situação e responsável.',
    inputSchema: z.object({
      busca: z.string().optional().describe('Parte do nome do negócio'),
      funil_id: z.string().uuid().optional(),
      etapa_id: z.string().uuid().optional(),
      situacao: z.enum(['aberto', 'ganho', 'inativo', 'todos']).default('aberto').describe('inativo = perdido/arquivado'),
      so_meus: z.boolean().default(false).describe('Só os negócios em que o usuário é o responsável'),
      limite: z.number().int().min(1).max(50).default(20),
      organization_id: orgSchema,
    }),
    annotations: leitura,
  }, executar('buscar_negocios', false, async (a: { busca?: string; funil_id?: string; etapa_id?: string; situacao: keyof typeof SITUACAO | 'todos'; so_meus: boolean; limite: number; organization_id?: string }, u, rest) => {
    const org = await organizacao(rest, u, a.organization_id);
    let q = rest.from('leads')
      .select('id, name, value, status, priority, last_activity_at, stage_entered_at, funnels!leads_funnel_id_fkey(id, name), stages!leads_stage_id_fkey(id, name), companies!leads_company_id_fkey(id, trade_name), responsavel:profiles!leads_assigned_to_fkey(full_name)')
      .eq('organization_id', org).is('merged_into_lead_id', null)
      .order('last_activity_at', { ascending: false }).limit(a.limite);
    if (a.situacao !== 'todos') q = q.eq('status', SITUACAO[a.situacao]);
    if (a.busca) q = q.ilike('name', `%${a.busca.replace(/[%_,()]/g, ' ').trim()}%`);
    if (a.funil_id) q = q.eq('funnel_id', a.funil_id);
    if (a.etapa_id) q = q.eq('stage_id', a.etapa_id);
    if (a.so_meus) q = q.eq('assigned_to', u.id);
    return dados(await q);
  }));

  s.registerTool('ver_negocio', {
    title: 'Ver negócio',
    description: 'Detalhe de um negócio: etapa, empresa, contatos, últimas 15 atividades e tarefas em aberto.',
    inputSchema: z.object({ negocio_id: z.string().uuid() }),
    annotations: leitura,
  }, executar('ver_negocio', false, async (a: { negocio_id: string }, _u, rest) => {
    await negocioVisivel(rest, a.negocio_id);
    const [negocio, contatos, atividades, tarefas] = await Promise.all([
      rest.from('leads').select('id, name, value, status, priority, source, tags, created_at, stage_entered_at, last_activity_at, archived_at, archive_details, funnels!leads_funnel_id_fkey(id, name), stages!leads_stage_id_fkey(id, name), companies!leads_company_id_fkey(id, trade_name, legal_name, cnpj, instagram), responsavel:profiles!leads_assigned_to_fkey(full_name, email)').eq('id', a.negocio_id).single(),
      rest.from('lead_contacts').select('is_primary, contacts(id, name, email, phone)').eq('lead_id', a.negocio_id),
      rest.from('lead_activities').select('activity_type, title, description, created_at').eq('lead_id', a.negocio_id).order('created_at', { ascending: false }).limit(15),
      rest.from('tasks').select('id, title, task_type, due_date, priority, external_status, responsavel:profiles!tasks_assigned_to_fkey(full_name)').eq('lead_id', a.negocio_id).is('completed_at', null).order('due_date'),
    ]);
    return { ...(dados(negocio) as object), contatos: dados(contatos), atividades: dados(atividades), tarefas_abertas: dados(tarefas) };
  }));

  s.registerTool('minhas_tarefas', {
    title: 'Minhas tarefas',
    description: 'Tarefas em aberto do usuário, por vencimento (atrasadas primeiro).',
    inputSchema: z.object({
      ate: z.string().optional().describe('Só as que vencem até esta data (ISO 8601). Sem ela, todas em aberto.'),
      limite: z.number().int().min(1).max(100).default(30),
    }),
    annotations: leitura,
  }, executar('minhas_tarefas', false, async (a: { ate?: string; limite: number }, u, rest) => {
    let q = rest.from('tasks')
      .select('id, title, description, task_type, due_date, priority, external_status, negocio:leads!tasks_lead_id_fkey(id, name)')
      .eq('assigned_to', u.id).is('completed_at', null).order('due_date').limit(a.limite);
    if (a.ate) q = q.lte('due_date', a.ate);
    return dados(await q);
  }));

  s.registerTool('adicionar_nota', {
    title: 'Adicionar nota ao negócio',
    description: 'Registra uma nota na linha do tempo do negócio, em nome do usuário.',
    inputSchema: z.object({ negocio_id: z.string().uuid(), texto: z.string().min(1).max(5000) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, executar('adicionar_nota', true, async (a: { negocio_id: string; texto: string }, u, rest) => {
    const n = await negocioVisivel(rest, a.negocio_id);
    await exigirPapelQueAltera(rest, u, n.organization_id);
    dados(await rest.from('lead_activities').insert({
      organization_id: n.organization_id, lead_id: n.id, user_id: u.id, activity_type: 'note',
      title: 'Nota', description: a.texto, metadata: { via: 'mcp', client_id: u.clientId },
    }));
    dados(await rest.from('leads').update({ last_activity_at: new Date().toISOString() }).eq('id', n.id));
    return { ok: true, negocio: n.name };
  }));

  s.registerTool('criar_tarefa', {
    title: 'Criar tarefa',
    description: 'Cria uma tarefa num negócio. tipo é o código do tipo de tarefa da organização (ex.: follow_up, call). Tipos ligados a integrações (reunião ou chamado do Orbi) não podem ser criados por aqui.',
    inputSchema: z.object({
      negocio_id: z.string().uuid(),
      titulo: z.string().min(1).max(200),
      vencimento: z.string().describe('Data e hora em ISO 8601, com fuso (ex.: 2026-11-26T14:00:00-03:00)'),
      tipo: z.string().default('follow_up'),
      descricao: z.string().max(5000).optional(),
      prioridade: z.enum(['low', 'medium', 'high']).default('medium'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, executar('criar_tarefa', true, async (a: { negocio_id: string; titulo: string; vencimento: string; tipo: string; descricao?: string; prioridade: string }, u, rest) => {
    const n = await negocioVisivel(rest, a.negocio_id);
    await exigirPapelQueAltera(rest, u, n.organization_id);
    const vence = new Date(a.vencimento);
    if (Number.isNaN(vence.getTime())) throw new ErroDaFerramenta('vencimento inválido: use ISO 8601, como 2026-11-26T14:00:00-03:00.');
    const tipos = dados(await rest.from('task_types').select('code, label, action').eq('organization_id', n.organization_id).eq('is_active', true)) as { code: string; label: string; action: string }[];
    const tipo = tipos.find((t) => t.code === a.tipo);
    const permitidos = tipos.filter((t) => t.action === 'none').map((t) => `${t.code} (${t.label})`).join(', ');
    if (!tipo) throw new ErroDaFerramenta(`Tipo "${a.tipo}" não existe. Tipos possíveis: ${permitidos}.`);
    if (tipo.action !== 'none') throw new ErroDaFerramenta(`"${tipo.label}" dispara uma integração e só pode ser criado pela tela do CRM. Tipos possíveis aqui: ${permitidos}.`);
    const t = dados(await rest.from('tasks').insert({
      organization_id: n.organization_id, lead_id: n.id, assigned_to: u.id, title: a.titulo, description: a.descricao ?? null,
      task_type: tipo.code, due_date: vence.toISOString(), priority: a.prioridade,
    }).select('id, title, due_date').single());
    return { ok: true, tarefa: t, negocio: n.name };
  }));

  s.registerTool('concluir_tarefa', {
    title: 'Concluir tarefa',
    description: 'Marca uma tarefa como concluída. Reuniões e chamados do Orbi não: esses se concluem pelo próprio Orbi.',
    inputSchema: z.object({ tarefa_id: z.string().uuid() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, executar('concluir_tarefa', true, async (a: { tarefa_id: string }, u, rest) => {
    const t = dados(await rest.from('tasks').select('id, organization_id, title, completed_at, external_status, task_types!tasks_task_type_id_fkey(action)').eq('id', a.tarefa_id).maybeSingle()) as
      { id: string; organization_id: string; title: string; completed_at: string | null; external_status: string | null; task_types: { action: string } | null } | null;
    if (!t) throw new ErroDaFerramenta('Tarefa não encontrada (ou você não tem acesso a ela).');
    await exigirPapelQueAltera(rest, u, t.organization_id);
    if (t.completed_at) return { ok: true, ja_estava_concluida: true, tarefa: t.title };
    if ((t.task_types?.action ?? 'none') !== 'none' || t.external_status) {
      throw new ErroDaFerramenta('Esta tarefa é de uma integração (Orbi) e só é concluída por ela.');
    }
    dados(await rest.from('tasks').update({ completed_at: new Date().toISOString() }).eq('id', t.id));
    return { ok: true, tarefa: t.title };
  }));

  s.registerTool('mover_etapa', {
    title: 'Mover negócio de etapa',
    description: 'Move um negócio para outra etapa do mesmo funil, como no Kanban: registra a mudança, cria a tarefa de SLA e dispara o webhook da etapa, se houver.',
    inputSchema: z.object({
      negocio_id: z.string().uuid(),
      etapa_id: z.string().uuid().describe('Etapa de destino (de listar_funis), do mesmo funil do negócio'),
      motivo: z.string().max(1000).optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, executar('mover_etapa', true, async (a: { negocio_id: string; etapa_id: string; motivo?: string }, u, rest) => {
    const n = await negocioVisivel(rest, a.negocio_id);
    await exigirPapelQueAltera(rest, u, n.organization_id);
    const colunas = 'id, name, position, funnel_id, sla_hours, webhook_url';
    const [de, para, perfil] = await Promise.all([
      rest.from('stages').select(colunas).eq('id', n.stage_id).single(),
      rest.from('stages').select(colunas).eq('id', a.etapa_id).maybeSingle(),
      rest.from('profiles').select('full_name').eq('id', u.id).maybeSingle(),
    ]);
    const origem = dados(de) as Etapa;
    const destino = dados(para) as Etapa | null;
    if (!destino) throw new ErroDaFerramenta('Etapa não encontrada (ou você não tem acesso a ela).');
    if (destino.funnel_id !== n.funnel_id) throw new ErroDaFerramenta('A etapa de destino é de outro funil. Use uma etapa do funil do negócio (listar_funis).');
    if (destino.id === origem.id) return { ok: true, sem_mudanca: true, etapa: origem.name };
    const quem = (dados(perfil) as { full_name: string | null } | null)?.full_name || u.email || 'Claude';
    const movido = await moverEtapa({
      leadId: n.id, de: origem, para: destino, userId: u.id, quem,
      motivo: a.motivo ?? null, metadata: { via: 'mcp', client_id: u.clientId },
    });
    if (!movido) {
      const atual = dados(await rest.from('leads').select('stages!leads_stage_id_fkey(name)').eq('id', n.id).single()) as { stages: { name: string } | null };
      throw new ErroDaFerramenta(`Alguém mexeu no negócio antes: ele está agora em "${atual.stages?.name ?? '?'}". Nada foi alterado.`);
    }
    return { ok: true, negocio: n.name, de: origem.name, para: destino.name };
  }));
}
