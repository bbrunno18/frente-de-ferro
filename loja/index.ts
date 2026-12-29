import { abre, pedido } from './banco';
import { Loja } from './pedidos';
import { mercadoPago } from './pix';
import { Aviso, faltam, preco, vendedor, type Env } from './tipos';

const json = (d: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });

/** Turnstile, o validador da Cloudflare: confere no servidor que quem preencheu é gente */
async function humano(env: Env, token: unknown, ip: string, anfitrioes: string[]) {
  if (typeof token !== 'string' || !token || token.length > 2048) throw new Aviso('Espere o validador terminar e tente de novo.', 400, 'robo');
  const r = await fetch(env.TURNSTILE_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRETA, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000) }).then(x => x.json() as Promise<{ success: boolean; hostname?: string }>).catch(() => null);
  const teste = env.TURNSTILE_SECRETA!.startsWith('1x000');
  if (!r?.success || (!teste && !anfitrioes.includes(r.hostname ?? ''))) throw new Aviso('O validador não reconheceu este acesso. Tente de novo.', 403, 'robo');
}

async function api(r: Request, env: Env, u: URL): Promise<Response> {
  const rota = u.pathname.slice(5), falta = faltam(env), origens = (env.ORIGENS ?? '').split(',').map(s => s.trim()).filter(Boolean), de = r.headers.get('Origin') ?? '';
  // o jogo pergunta, uma vez por dia, se o código ainda vale (uma compra devolvida deixa de valer)
  if (rota === 'licenca' && r.method === 'GET') {
    const id = u.searchParams.get('p') ?? ''; if (!/^FF[A-Z0-9]{6,8}$/.test(id)) return json({ valida: true }, 200, { 'Access-Control-Allow-Origin': '*' });
    await abre(env.DB); const p = await pedido(env.DB, id); return json({ valida: p?.status !== 'devolvido' }, 200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
  }
  const cors: Record<string, string> = origens.includes(de) ? { 'Access-Control-Allow-Origin': de, Vary: 'Origin' } : {};
  if (r.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
  if (rota === 'loja' && r.method === 'GET') return json({ aberta: !falta.length, faltam: falta, preco: preco(env), turnstile: env.TURNSTILE_SITE ?? '', vendedor: vendedor(env) }, 200, cors);
  if (r.method !== 'POST') return json({ erro: 'Não existe.' }, 404, cors);
  if (falta.length) return json({ erro: 'A venda automática ainda não está ligada.' }, 503, cors);
  if (Number(r.headers.get('Content-Length') ?? 0) > 20_000) return json({ erro: 'Mensagem grande demais.' }, 413, cors);
  const corpo = await r.text(), loja = new Loja(env, mercadoPago(env), u.origin); await abre(env.DB);

  if (rota === 'aviso') { // Mercado Pago: responde 200 rápido; se a consulta falhar, 500 faz o serviço tentar de novo
    const id = await mercadoPago(env).aviso(r, corpo); if (!id) return json({ erro: 'assinatura' }, 401);
    if (!/^ORD/i.test(id)) return json({ ok: true });
    const ok = await loja.acerta(id); return json({ ok }, ok ? 200 : 500);
  }
  if (de && de !== u.origin && !origens.includes(de)) return json({ erro: 'Origem não permitida.' }, 403);
  try {
    const d = JSON.parse(corpo || '{}') as Record<string, unknown>, s = (k: string) => typeof d[k] === 'string' ? d[k] as string : '', ip = r.headers.get('CF-Connecting-IP') ?? 'local';
    const anf = [u.hostname, ...origens.map(o => new URL(o).hostname)];
    if (rota === 'pedido') { await humano(env, d.robo, ip, anf); return json(await loja.novo({ nome: s('nome'), email: s('email'), termos: d.termos === true, ip }), 200, cors); }
    if (rota === 'recuperar') { await humano(env, d.robo, ip, anf); await loja.recupera(s('email'), ip); return json({ ok: true }, 200, cors); }
    const p = await loja.abre(s('id'), s('k'));
    if (rota === 'pedido/ver') { await loja.confere(p); return json(loja.mostra(await loja.abre(p.id, p.k)), 200, cors); }
    if (rota === 'pedido/codigo') { await loja.mandaCodigo(p); return json(loja.mostra(await loja.abre(p.id, p.k)), 200, cors); }
    if (rota === 'pedido/confirma') return json(await loja.confirma(p, s('codigo')), 200, cors);
    if (rota === 'pedido/pix') { if (p.status === 'novo') throw new Aviso('Confirme o e-mail primeiro.'); await loja.cobra(p); return json(loja.mostra(await loja.abre(p.id, p.k)), 200, cors); }
    if (rota === 'pedido/desistir') { await loja.desiste(p); return json(loja.mostra(await loja.abre(p.id, p.k)), 200, cors); }
    return json({ erro: 'Não existe.' }, 404, cors);
  } catch (e) {
    if (e instanceof Aviso) return json({ erro: e.message, campo: e.campo }, e.status, cors);
    if (e instanceof SyntaxError) return json({ erro: 'Mensagem inválida.' }, 400, cors);
    console.error(e instanceof Error ? e.stack : String(e)); return json({ erro: 'Algo falhou do nosso lado. Espere um minuto e tente de novo.' }, 500, cors);
  }
}

export default {
  async fetch(r: Request, env: Env): Promise<Response> { const u = new URL(r.url); return u.pathname.startsWith('/api/') ? api(r, env, u) : env.ASSETS.fetch(r); },
  async scheduled(_: unknown, env: Env) { if (faltam(env).length) return; await abre(env.DB); await new Loja(env, mercadoPago(env), '').rotina(); },
};
