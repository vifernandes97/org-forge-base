import { betterAuth } from 'better-auth';
import { verifyPassword } from 'better-auth/crypto';
import { jwt } from 'better-auth/plugins';
import { mcp } from '@better-auth/mcp';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import bcrypt from 'bcryptjs';
import { authPool } from './db.js';
import { esquemaJwt, esquemaOauth } from './auth-esquema-oauth.js';

// Identidade da app. As tabelas moram no schema app_auth (search_path do
// papel app_auth_svc), fora do que o PostgREST expõe. A sessão (cookie) é
// conferida no portão /rest (server/app.ts), que repassa o id do usuário ao
// PostgREST num JWT curto: sub = auth.uid() nas policies.

// Só a origem (esquema + host): barra final, espaço ou caminho no valor da
// env viram "Invalid origin" no Better Auth.
const origem = (valor?: string) => {
  const v = valor?.trim();
  if (!v) return undefined;
  try {
    return new URL(v.includes('://') ? v : `https://${v}`).origin;
  } catch {
    return undefined;
  }
};

const baseURL = origem(process.env.BETTER_AUTH_URL);

/** O recurso protegido do conector MCP (docs/MCP.md): o token sai com aud = esta URL. */
export const MCP_RESOURCE = `${baseURL ?? 'http://localhost:8080'}/mcp`;
/** Escopos próprios do CRM; o servidor /mcp confere crm:write antes de qualquer escrita. */
export const ESCOPOS_CRM = ['crm:read', 'crm:write'] as const;

export const auth = betterAuth({
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  basePath: '/api/auth',
  database: authPool(),
  // O /token do plugin jwt emitiria um JWT a partir do cookie da sessão; o
  // conector só usa tokens do OAuth (docs/MCP.md).
  disabledPaths: ['/token'],
  plugins: [
    jwt({ disableSettingJwtHeader: true, schema: esquemaJwt }),
    // Servidor OAuth 2.1 do conector MCP: o Claude se registra (CIMD ou DCR),
    // a pessoa entra em /login, autoriza em /oauth/consent, e o token vale só
    // para o /mcp. Cada usuário conecta o próprio Claude.
    mcp({
      loginPage: '/login',
      consentPage: '/oauth/consent',
      resource: MCP_RESOURCE,
      scopes: ['openid', 'profile', 'email', 'offline_access', ...ESCOPOS_CRM],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
      schema: esquemaOauth,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
  ],
  trustedOrigins: [baseURL, origem(process.env.APP_DEV_ORIGIN)].filter(Boolean) as string[],
  advanced: {
    database: { generateId: 'uuid' },
  },
  user: {
    modelName: 'users',
    fields: {
      emailVerified: 'email_verified',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  session: {
    // Sem cookieCache, de propósito: o portão /rest confere a sessão no banco
    // a cada consulta, e sair (ou revogar) vale na hora — com o cache, um
    // cookie antigo seguia lendo por até 1 min depois do logout.
    fields: {
      expiresAt: 'expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      ipAddress: 'ip_address',
      userAgent: 'user_agent',
      userId: 'user_id',
    },
  },
  account: {
    fields: {
      accountId: 'account_id',
      providerId: 'provider_id',
      userId: 'user_id',
      accessToken: 'access_token',
      refreshToken: 'refresh_token',
      idToken: 'id_token',
      accessTokenExpiresAt: 'access_token_expires_at',
      refreshTokenExpiresAt: 'refresh_token_expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  verification: {
    fields: {
      expiresAt: 'expires_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // O Supabase tinha auto-confirm: ninguém verifica e-mail hoje.
    requireEmailVerification: false,
    password: {
      // Quem veio do Supabase tem hash bcrypt ($2a$/$2b$); conta nova usa o
      // scrypt da biblioteca. As duas entram pela mesma porta.
      verify: async ({ hash, password }) =>
        hash.startsWith('$2') ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
    },
  },
});
