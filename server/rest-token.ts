import { SignJWT } from 'jose';

// JWT curto que o PostgREST aceita como o usuário (sub = auth.uid() nas
// policies). Usado pelo portão /rest (server/app.ts) e pelo conector MCP
// (server/mcp/rest.ts): os dois chegam aos dados pela mesma RLS.

export const PGRST_URL = process.env.PGRST_URL ?? 'http://localhost:3000';

const jwtSecret = () => {
  const s = process.env.PGRST_JWT_SECRET;
  if (!s || s.length < 32) throw new Error('PGRST_JWT_SECRET ausente ou curta (mínimo 32)');
  return new TextEncoder().encode(s);
};

export async function tokenPostgrest(userId: string, email: string | null): Promise<string> {
  return new SignJWT({ role: 'authenticated', email: email ?? undefined })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(jwtSecret());
}
