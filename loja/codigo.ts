import type { Env } from './tipos';

const T = new TextEncoder();
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
let chave: Promise<CryptoKey> | null = null;
const abre = (env: Env) => chave ??= (() => { const [d, x, y] = env.LICENCA_CHAVE!.trim().split('.'); return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d, x, y, ext: false }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']); })();
/** Código da Edição Completa: FF2.<pedido|data|nome>.<assinatura>. O jogo confere com a chave pública, sem internet. */
export async function assina(env: Env, pedido: string, nome: string, quando: number): Promise<string> {
  const dia = new Date(quando - 3 * 3_600_000).toISOString().slice(0, 10); // data de Brasília
  const corpo = 'FF2.' + b64(T.encode(`${pedido}|${dia}|${nome.replace(/\|/g, ' ')}`));
  return corpo + '.' + b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await abre(env), T.encode(corpo))));
}
