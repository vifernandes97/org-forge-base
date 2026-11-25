// O que cada escopo do conector MCP (docs/MCP.md) deixa o Claude fazer, nas
// palavras de quem autoriza. Os escopos de identidade viram uma linha só.

const IDENTIDADE = new Set(['openid', 'profile', 'email']);

const DESCRICAO: Record<string, string> = {
  'crm:read': 'Ver empresas, contatos, negócios e tarefas que você já vê no CRM',
  'crm:write': 'Adicionar notas, criar e concluir tarefas e mover negócios de etapa em seu nome',
  offline_access: 'Continuar conectado sem pedir seu login de novo, até você desconectar',
};

export function descreverEscopos(escopos: string[]): string[] {
  const linhas: string[] = [];
  if (escopos.some((e) => IDENTIDADE.has(e))) linhas.push('Saber quem você é (nome e e-mail)');
  for (const e of ['crm:read', 'crm:write', 'offline_access']) if (escopos.includes(e)) linhas.push(DESCRICAO[e]);
  return linhas;
}

export const podeEscrever = (escopos: string[]) => escopos.includes('crm:write');
