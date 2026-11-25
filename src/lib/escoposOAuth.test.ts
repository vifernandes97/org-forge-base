import { describe, expect, it } from 'vitest';
import { descreverEscopos, podeEscrever } from './escoposOAuth';

describe('descreverEscopos (tela de consentimento do conector MCP)', () => {
  it('junta os escopos de identidade numa linha e descreve os do CRM', () => {
    const linhas = descreverEscopos(['openid', 'profile', 'email', 'offline_access', 'crm:read', 'crm:write']);
    expect(linhas).toHaveLength(4);
    expect(linhas[0]).toMatch(/quem você é/);
    expect(linhas.some((l) => l.includes('mover negócios'))).toBe(true);
  });
  it('só leitura não promete alterar nada', () => {
    const linhas = descreverEscopos(['openid', 'crm:read']);
    expect(linhas.join(' ')).not.toMatch(/mover|criar/);
    expect(podeEscrever(['crm:read'])).toBe(false);
  });
});
