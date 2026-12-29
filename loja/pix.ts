import { Aviso, hmac, igual, MIN, type Env } from './tipos';

export interface Cobranca { id: string; qr: string; ate: number }
export interface Situacao { id: string; pedido: string; centavos: number; estado: 'esperando' | 'pago' | 'morto' | 'devolvido' }
/** Quem recebe o Pix. Para trocar de serviço, basta outro objeto com estas três funções. */
export interface Cobrador {
  cobra(o: { pedido: string; centavos: number; email: string; tentativa: string }): Promise<Cobranca>;
  consulta(id: string): Promise<Situacao | null>;
  /** confere a assinatura do aviso e devolve o id da cobrança; null = aviso que não interessa ou falso */
  aviso(r: Request, corpo: string): Promise<string | null>;
}

const VALE = 30 * MIN; // menor prazo aceito pelo Mercado Pago para Pix
interface Order { id: string; external_reference?: string; total_amount?: string; status?: string; status_detail?: string; transactions?: { payments?: { payment_method?: { qr_code?: string } }[] } }

/** Mercado Pago, API de Orders (Checkout Transparente) */
export function mercadoPago(env: Env): Cobrador {
  const base = env.MP_URL || 'https://api.mercadopago.com';
  const pede = (caminho: string, o: RequestInit = {}) => fetch(base + caminho, { ...o, headers: { Authorization: `Bearer ${env.MP_TOKEN}`, 'Content-Type': 'application/json', ...o.headers }, signal: AbortSignal.timeout(12_000) });
  return {
    async cobra(o) {
      const v = (o.centavos / 100).toFixed(2);
      const cria = (prazo: object, chave: string) => pede('/v1/orders', { method: 'POST', headers: { 'X-Idempotency-Key': chave }, body: JSON.stringify({
        type: 'online', processing_mode: 'automatic', external_reference: o.pedido, total_amount: v, description: 'Frente de Ferro, Edição Completa',
        payer: { email: o.email }, transactions: { payments: [{ amount: v, payment_method: { id: 'pix', type: 'bank_transfer' }, ...prazo }] },
      }) });
      let r = await cria({ expiration_time: `PT${VALE / MIN}M` }, o.tentativa);
      if (r.status === 400) { console.error('mercado pago recusou o prazo do Pix', (await r.text()).slice(0, 300)); r = await cria({}, o.tentativa + '-b'); } // sem prazo, vale o padrão deles
      const d = await r.json().catch(() => null) as Order | null, qr = d?.transactions?.payments?.[0]?.payment_method?.qr_code;
      if (!r.ok || !d?.id || !qr) { console.error('mercado pago não criou o Pix', r.status, JSON.stringify(d).slice(0, 500)); throw new Aviso('O banco não gerou o Pix agora. Espere um minuto e tente de novo.', 502); }
      return { id: d.id, qr, ate: Date.now() + VALE };
    },
    async consulta(id) {
      const r = await pede('/v1/orders/' + encodeURIComponent(id)); if (!r.ok) { console.error('consulta ao mercado pago', r.status); return null; }
      const d = await r.json() as Order, s = d.status ?? '';
      const estado = s === 'refunded' || s === 'charged_back' ? 'devolvido' : s === 'processed' ? (d.status_detail === 'refunded' ? 'devolvido' : 'pago') : ['expired', 'canceled', 'cancelled', 'failed'].includes(s) ? 'morto' : 'esperando';
      return { id: d.id, pedido: d.external_reference ?? '', centavos: Math.round(Number(d.total_amount) * 100), estado };
    },
    async aviso(r, corpo) {
      const u = new URL(r.url), x = Object.fromEntries((r.headers.get('x-signature') ?? '').split(',').map(p => p.trim().split('=')));
      let id = u.searchParams.get('data.id') ?? ''; if (!id) try { id = JSON.parse(corpo).data?.id ?? ''; } catch { return null; }
      if (!id || !x.ts || !x.v1 || !env.MP_ASSINATURA) return null;
      const req = r.headers.get('x-request-id'), base = (i: string) => `id:${i};${req ? `request-id:${req};` : ''}ts:${x.ts};`;
      for (const i of new Set([id.toLowerCase(), id])) if (igual(await hmac(env.MP_ASSINATURA, base(i)), x.v1)) return id;
      return null;
    },
  };
}
