import { PostgrestClient } from '@supabase/postgrest-js';
import { PGRST_URL, tokenPostgrest } from '../rest-token.js';
import type { Usuario } from './index.js';

// O PostgREST como o usuário do token: o mesmo JWT do portão /rest, então a
// RLS decide o que o conector vê e altera. Nada aqui usa servico/servicePool.
export async function restComo(usuario: Usuario) {
  const token = await tokenPostgrest(usuario.id, usuario.email);
  return new PostgrestClient(PGRST_URL, { headers: { Authorization: `Bearer ${token}` } });
}

export type Rest = Awaited<ReturnType<typeof restComo>>;
