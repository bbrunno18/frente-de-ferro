import { p256 } from '@noble/curves/p256.js';
import { Storage } from '../systems/Storage';
import { DEMO } from '../demo';

/**
 * EDIÇÃO COMPLETA — quem comprou recebe um código assinado, no formato
 *   FF1.<dados em base64url>.<assinatura>
 * O jogo confere a assinatura com a chave pública abaixo, sem servidor e sem internet. A chave que assina fica só com o
 * Brunno (arquivo gerador-de-codigos.html), nunca neste repositório.
 * Quem quiser reagir à ativação assina `License.on(fn)`: ninguém precisa conhecer a tela de compra.
 */
const PUB = '03207f220adae42498e4830b8af156569bc493a6a17da776f62697359a70605f3c';

export interface Owner { name: string; order: string; date: string }

const hex = (s: string) => Uint8Array.from(s.match(/../g)!, x => parseInt(x, 16));
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
/** acha códigos no que a pessoa colou: o código sozinho, o link ou a mensagem inteira, mesmo quebrada em linhas pelo aplicativo */
const found = (raw: string) => { const R = /FF1\.[\w-]+\.[\w-]{80,}/g; return [...(raw.match(R) ?? []), ...(raw.replace(/\s+/g, '').match(R) ?? [])]; };

function verify(code: string): Owner | null {
  try {
    const [v, body, sig] = code.split('.'), msg = new TextEncoder().encode(`${v}.${body}`);
    if (!p256.verify(unb64(sig), msg, hex(PUB), { lowS: false })) return null;
    const [order, date, ...name] = new TextDecoder().decode(unb64(body)).split('|');
    return { order, date, name: name.join('|') };
  } catch { return null; }
}
/** primeiro código válido do texto, com o dono; null se não houver */
export function check(raw: string): (Owner & { code: string }) | null {
  for (const code of found(raw)) { const o = verify(code); if (o) return { ...o, code }; }
  return null;
}

class LicenseImpl {
  owner: Owner | null = null;
  private subs = new Set<(o: Owner | null) => void>();
  /** a Edição Completa está ativada neste aparelho? */
  get full() { return !!this.owner; }
  get code() { return Storage.data.license ?? ''; }
  /** lê o código guardado; chamar depois de Storage.load() */
  init() { this.owner = Storage.data.license && !DEMO ? check(Storage.data.license) : null; }
  activate(raw: string): Owner | null {
    const o = check(raw); if (!o) return null;
    Storage.data.license = o.code; Storage.save(); this.owner = o; this.subs.forEach(f => f(o)); return o;
  }
  remove() { Storage.data.license = ''; Storage.save(); this.owner = null; this.subs.forEach(f => f(null)); }
  on(f: (o: Owner | null) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
}
export const License = new LicenseImpl();
