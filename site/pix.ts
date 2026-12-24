/** Pix "copia e cola" estático (padrão EMV do Banco Central): chave, valor e identificador do pedido. */
const campo = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v;
export function crc16(s: string): string {
  let c = 0xffff;
  for (const b of new TextEncoder().encode(s)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, '0');
}
export function pixCopiaCola(o: { chave: string; nome: string; cidade: string; valor: number; pedido: string }): string {
  const s = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', o.chave)) + campo('52', '0000') + campo('53', '986') + campo('54', o.valor.toFixed(2))
    + campo('58', 'BR') + campo('59', o.nome.slice(0, 25)) + campo('60', o.cidade.slice(0, 15)) + campo('62', campo('05', o.pedido)) + '6304';
  return s + crc16(s);
}
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem I, O, 0 e 1, que se confundem ao digitar
export const novoPedido = () => 'FF' + [...crypto.getRandomValues(new Uint8Array(6))].map(b => LETRAS[b % LETRAS.length]).join('');
