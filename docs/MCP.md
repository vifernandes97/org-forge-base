# Conector MCP do CRM

> Status (2026-11-25): **implementado e testado no dev local**, ainda não está em
> produção. Antes de liberar, siga "Colocar em produção" abaixo.

## O que é

Um usuário do CRM adiciona `https://crm.neosoluti.com.br/mcp` como conector
personalizado no Claude (claude.ai → Configurações → Conectores → Adicionar
conector personalizado), entra com a própria conta do CRM e autoriza. A partir
daí o Claude lê e faz o básico no CRM **com as permissões desse usuário**: a
mesma RLS da tela, nada a mais.

**Cada usuário conecta o próprio Claude** (decidido em 2026-11-25): não existe
interruptor por organização. A pessoa vê e desconecta os aplicativos em
**Conexões** (`/conta/conexoes`), no menu do avatar no desktop e em "Mais" no
celular. A página fica fora de Configurações porque é de quem conectou, não da
organização. É lá também que está o endereço para colar no Claude.

## Como funciona

```
Claude ──descoberta──────────────▶ /.well-known/oauth-protected-resource/mcp
                                   /.well-known/oauth-authorization-server/api/auth
Claude ──OAuth 2.1 + PKCE────────▶ /api/auth/oauth2/*   (registro por CIMD ou DCR)
        login: /login · consentimento: /oauth/consent
Claude ──Bearer (JWT, aud=/mcp)──▶ /mcp
          requireMcpAuth: assinatura, emissor, audiência, validade, escopo crm:read
          conexaoAtiva: o consentimento ainda existe (desconectar vale na hora)
          limite: 120 chamadas/min por usuário
          ├─ ferramentas → PostgREST com o JWT de 60 s do usuário (o mesmo do /rest) → RLS
          └─ mover_etapa → confere pela RLS e pelo papel, depois moverEtapa()
```

### Peças

| Arquivo | O que faz |
|---|---|
| server/auth.ts | plugins `jwt()`, `mcp()` (é o oauth-provider configurado para MCP) e `cimd()`; escopos `crm:read`/`crm:write` |
| server/auth-esquema-oauth.ts | mapa camelCase → snake_case das tabelas dos plugins no `app_auth` |
| db/73_oauth_mcp.sql | as 8 tabelas: `jwks`, `oauth_client`, `oauth_resource`, `oauth_client_resource`, `oauth_refresh_token`, `oauth_access_token`, `oauth_consent`, `oauth_client_assertion` |
| server/app.ts | `/.well-known/*` → Better Auth; `/mcp`; `/api/conta/conexoes` |
| server/rest-token.ts | `tokenPostgrest()`: o JWT de 60 s, compartilhado pelo portão `/rest` e pelo MCP |
| server/mcp/index.ts | rota `/mcp`: autenticação, consentimento vivo, limite, servidor MCP sem estado |
| server/mcp/ferramentas.ts | as 11 ferramentas |
| server/conexoes.ts | listar e desconectar (apaga o consentimento e revoga os tokens) |
| src/pages/OAuthConsentPage.tsx | tela de consentimento |
| src/pages/ConexoesPage.tsx | página Conexões |
| src/lib/destino.ts (`emFluxoOAuth`) | login aberto pelo `/authorize` não navega para o app: quem leva de volta ao Claude é o authClient |

### Versões e escolhas

- Better Auth subiu de 1.7.4 para 1.7.28, porque `@better-auth/mcp`,
  `@better-auth/cimd` e `@better-auth/oauth-provider` exigem a mesma versão. O
  `mcp()` substitui o `oauthProvider()`: não registre os dois.
- O cliente se registra de dois jeitos: **CIMD** (o `client_id` é uma URL com o
  documento do cliente, o padrão do MCP 2026-07-28) e **DCR** aberto
  (`/oauth2/register`, para clientes mais antigos). O `fetchClientMetadataResource`
  de `@better-auth/cimd/node` funciona no Bun (testado).
- O servidor é `@modelcontextprotocol/server` 2.4 (SDK v2), com
  `createMcpHandler(..., { legacy: 'stateless' })`. Ele atende o protocolo novo
  (2026-07-28) e o de 2025. Não guarda sessão: GET e DELETE do protocolo de 2025
  respondem 405.
- O SDK v2 usa zod 4. O front continua no zod 3, e o servidor importa
  `zod4` (alias `npm:zod@^4.2`) só em server/mcp/.
- O emissor (issuer) é `<origem>/api/auth`. A metadata do servidor de
  autorização fica em `/.well-known/oauth-authorization-server/api/auth`
  (RFC 8414 com caminho) e em `/api/auth/.well-known/openid-configuration`.
- Tokens: o access token é um JWT de 1 h com `aud` = URL do `/mcp`. O refresh
  token é rotativo, com 30 dias.

## Ferramentas

| Ferramenta | Tipo | Como faz |
|---|---|---|
| `listar_organizacoes` | leitura | `organization_members` do usuário |
| `listar_funis` | leitura | funis e etapas na ordem |
| `buscar_empresas` | leitura | RPC `list_companies` (`q`), 20 por página |
| `buscar_contatos` | leitura | RPC `list_contacts` (`q`), 20 por página |
| `buscar_negocios` | leitura | `leads` por nome, funil, etapa, situação (aberto/ganho/inativo) e "só meus" |
| `ver_negocio` | leitura | negócio + empresa + contatos + 15 últimas atividades + tarefas abertas |
| `minhas_tarefas` | leitura | tarefas abertas do usuário, por vencimento |
| `adicionar_nota` | escrita | `lead_activities` `note`, `metadata.via = 'mcp'` |
| `criar_tarefa` | escrita | `tasks` pelo *code*, **só tipos com `action = 'none'`** |
| `concluir_tarefa` | escrita | `completed_at`, **recusa tarefa de tipo com `action` ou com `external_status`** |
| `mover_etapa` | escrita | `moverEtapa()`, com `metadata.via = 'mcp'` |

Quem é de mais de uma organização passa `organization_id`, e a ferramenta o
confere contra `organization_members`.

**Regras das escritas:**

- Exigem o escopo `crm:write`. Uma conexão só com `crm:read` é recusada antes de
  tocar no banco.
- Exigem o papel owner, admin ou member, a mesma regra das policies de escrita.
  O **viewer só lê**. Em `mover_etapa` essa é a única barreira, porque
  `moverEtapa()` grava pelo pool de serviço. Nas outras ferramentas a RLS também
  barraria, e a conferência só troca o erro genérico por um que a pessoa entende.
- Em `mover_etapa`, a etapa tem que ser do mesmo funil. Se alguém mover o negócio
  antes, nada muda e a resposta traz a etapa atual.

**Fica de fora, de propósito** (cada item tem uma regra no AGENTS.md que um
atalho quebraria):

- criar negócio, empresa ou contato (só por `resolve_company_contact`);
- editar empresa (`trade_name_source`, `company_segments`);
- tarefas do Orbi e `external_*`;
- WhatsApp e templates (`teopro-template.ts` não tem retry);
- apagar qualquer coisa.

## Segurança

- A RLS é a fronteira. O `/mcp` não usa `servico`/`servicePool` para ler, só
  `moverEtapa()` para gravar a mudança de etapa, depois das conferências acima.
- **Desconectar vale na hora:** o `/mcp` confere a cada chamada se o
  consentimento (usuário + cliente) ainda existe. Desconectar apaga o
  consentimento e marca os refresh e access tokens como revogados.
- O log de cada chamada (`[mcp] ferramenta user= client= ms`) não guarda o
  conteúdo. As escritas ficam marcadas com `via: 'mcp'` e `client_id` na atividade.
- Nome e site do cliente (`client_name`, `client_uri`) são autodeclarados. A
  tela de consentimento mostra os dois só como texto, sem logo de fora.
- O registro é aberto (DCR/CIMD), como o MCP exige. O que protege é o
  consentimento: nada acontece sem login e sem clicar em Autorizar.

### Testado no dev (2026-11-25)

- descoberta;
- 401 com `resource_metadata`;
- DCR;
- PKCE;
- consentimento (tela);
- troca do código;
- refresh com rotação;
- as 11 ferramentas;
- isolamento: negócio de outra org dá "não encontrado";
- tipo `meeting` recusado;
- etapa inválida recusada;
- viewer lê mas não escreve;
- token `crm:read` não escreve;
- desconectar pela tela: o access token dá 401 na hora e o refresh dá `invalid_grant`;
- app inteiro servido pelo Bun.

Os testes automatizados ficam em `server/mcp/ferramentas.test.ts`,
`src/lib/escoposOAuth.test.ts` e `src/lib/destino.test.ts`.

## Colocar em produção

1. Aplicar `db/73_oauth_mcp.sql` no banco de produção, como dono do banco. O
   arquivo pode rodar de novo sem erro.
2. Conferir `BETTER_AUTH_URL=https://crm.neosoluti.com.br`: o recurso do MCP
   (`<origem>/mcp`) e o emissor saem dela, e o plugin recusa recurso que não seja
   HTTPS fora de localhost.
3. Deploy. O Traefik já manda o domínio inteiro para o app, então
   `/.well-known/*` e `/mcp` chegam sem mudança.
4. Conferir:
   - `curl https://crm.neosoluti.com.br/.well-known/oauth-protected-resource/mcp`
     devolve 200;
   - `curl -X POST https://crm.neosoluti.com.br/mcp` devolve 401 com
     `WWW-Authenticate`.
5. Teste real: conectar no claude.ai com a conta interna, buscar um negócio,
   adicionar uma nota, mover de etapa e conferir no Kanban a atividade, a tarefa
   de SLA e o webhook.
6. Rodar a skill `auditoria-seguranca` focada em `/mcp` e no OAuth antes de
   anunciar aos clientes.
7. Liberar com um passo a passo, por exemplo um artigo de ajuda.

## Em aberto

- **Plano do Claude:** conector personalizado exige plano pago. Nos planos
  Team/Enterprise, quem adiciona o conector para todos é o admin do workspace.
  Verificar as regras atuais antes de anunciar.
- **Próximas ferramentas:** criar negócio é a candidata mais provável. Precisa
  de desenho próprio, por `resolve_company_contact`.
