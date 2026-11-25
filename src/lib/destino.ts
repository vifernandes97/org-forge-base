/**
 * Caminho interno para onde voltar depois do login (?next=). Só aceita caminhos
 * do próprio CRM ("/leads?lead=…"); URL externa, "//host" ou vazio caem no padrão.
 */
export function destinoSeguro(next: string | null, padrao = '/dashboard'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return padrao;
  if (next.startsWith('/login')) return padrao;
  return next;
}

/**
 * Login aberto pelo /authorize do OAuth (conector MCP, docs/MCP.md): a query
 * vem assinada (sig). Depois de entrar, quem leva o navegador de volta ao
 * Claude é o authClient; navegar para o app aqui cancelaria esse redirect.
 */
export function emFluxoOAuth(params: URLSearchParams): boolean {
  return params.has('sig') && params.has('client_id');
}
