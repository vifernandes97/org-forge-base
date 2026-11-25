import { describe, expect, it } from 'vitest';
import { destinoSeguro, emFluxoOAuth } from './destino';

describe('destinoSeguro', () => {
  it('mantém caminho interno com o lead', () => {
    expect(destinoSeguro('/dashboard?lead=abc')).toBe('/dashboard?lead=abc');
  });
  it('recusa URL externa e protocolo relativo', () => {
    expect(destinoSeguro('https://evil.com')).toBe('/dashboard');
    expect(destinoSeguro('//evil.com')).toBe('/dashboard');
    expect(destinoSeguro('/\\evil.com')).toBe('/dashboard');
  });
  it('sem next ou apontando para o login cai no dashboard', () => {
    expect(destinoSeguro(null)).toBe('/dashboard');
    expect(destinoSeguro('/login?next=x')).toBe('/dashboard');
  });
});

describe('emFluxoOAuth (login aberto pelo /authorize do conector MCP)', () => {
  it('reconhece a query assinada do OAuth', () => {
    expect(emFluxoOAuth(new URLSearchParams('client_id=x&scope=crm%3Aread&sig=abc'))).toBe(true);
  });
  it('login comum não é fluxo OAuth', () => {
    expect(emFluxoOAuth(new URLSearchParams('next=%2Fleads'))).toBe(false);
    expect(emFluxoOAuth(new URLSearchParams('client_id=x'))).toBe(false);
  });
});
