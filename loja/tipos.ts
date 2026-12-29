/** O que o servidor da loja recebe da Cloudflare: ligações, segredos e ajustes. Nenhum valor fica no repositório. */
export interface Linha { [k: string]: string | number | null }
export interface Banco { prepare(sql: string): Consulta }
export interface Consulta { bind(...v: (string | number | null)[]): Consulta; first<T = Linha>(): Promise<T | null>; all<T = Linha>(): Promise<{ results: T[] }>; run(): Promise<{ meta: { changes: number } }> }
export interface Env {
  DB: Banco; ASSETS: { fetch(r: Request): Promise<Response> };
  // --- segredos (painel da Cloudflare, tipo "Secret") ---
  /** Access Token de produção do Mercado Pago */
  MP_TOKEN?: string;
  /** assinatura secreta dos avisos (Webhooks) do Mercado Pago */
  MP_ASSINATURA?: string;
  /** chave secreta do Turnstile */
  TURNSTILE_SECRETA?: string;
  /** um dos dois serviços de e-mail */
  RESEND_CHAVE?: string; BREVO_CHAVE?: string;
  /** chave que assina os códigos do jogo: d.x.y em base64url */
  LICENCA_CHAVE?: string;
  // --- ajustes (tipo "Text") ---
  /** chave pública do Turnstile */
  TURNSTILE_SITE?: string;
  /** remetente, ex.: Frente de Ferro <jogo@seudominio.com.br> */
  EMAIL_REMETENTE?: string;
  /** para onde vão as respostas dos clientes e os avisos de venda */
  EMAIL_DONO?: string;
  PRECO_CENTAVOS?: string; VENDEDOR_NOME?: string; VENDEDOR_DOCUMENTO?: string; VENDEDOR_ENDERECO?: string;
  /** outros endereços que podem usar esta loja, separados por vírgula */
  ORIGENS?: string;
  /** só para testes: troca os endereços dos serviços */
  MP_URL?: string; RESEND_URL?: string; BREVO_URL?: string; TURNSTILE_URL?: string;
}
export type Situacao = 'novo' | 'pix' | 'pago' | 'devolucao' | 'devolvido';
export interface Pedido {
  id: string; k: string; nome: string; email: string; termos: string; base: string; criado: number; status: Situacao;
  cod: string | null; cod_ate: number; cod_n: number; cod_env: number; envios: number;
  valor: number; pix_id: string | null; pix_qr: string | null; pix_ate: number; visto: number;
  pago: number | null; codigo: string | null; mail_ok: number; mail_n: number; devol: number | null;
}
/** erro com mensagem que pode ir para a tela do cliente */
export class Aviso extends Error { constructor(msg: string, public status = 400, public campo?: string) { super(msg); } }

export const TERMOS_VERSAO = '2026-12-29';
export const MIN = 60_000, HORA = 3_600_000, DIA = 86_400_000;
export const reais = (c: number) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
export const preco = (e: Env) => Math.max(100, Math.round(Number(e.PRECO_CENTAVOS) || 990));
export const vendedor = (e: Env) => ({ nome: e.VENDEDOR_NOME || 'Brunno Almeida', documento: e.VENDEDOR_DOCUMENTO || '', endereco: e.VENDEDOR_ENDERECO || '', email: e.EMAIL_DONO || 'bbrunno18@yahoo.com.br' });
/** o que ainda falta ligar; vazio = venda automática aberta */
export const faltam = (e: Env): string[] => [
  ...(['MP_TOKEN', 'MP_ASSINATURA', 'TURNSTILE_SITE', 'TURNSTILE_SECRETA', 'LICENCA_CHAVE', 'EMAIL_REMETENTE', 'EMAIL_DONO'] as const).filter(k => !e[k]),
  ...(e.RESEND_CHAVE || e.BREVO_CHAVE ? [] : ['RESEND_CHAVE ou BREVO_CHAVE']),
];
const hexa = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const T = new TextEncoder();
export const sha = async (s: string) => hexa(await crypto.subtle.digest('SHA-256', T.encode(s)));
export const hmac = async (segredo: string, s: string) => hexa(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', T.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), T.encode(s)));
export const sorteio = (n: number) => hexa(crypto.getRandomValues(new Uint8Array(n)));
/** compara sem revelar, pelo tempo, onde está a diferença */
export const igual = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
