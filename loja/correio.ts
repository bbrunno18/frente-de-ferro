import { reais, vendedor, type Env, type Pedido } from './tipos';

export interface Carta { para: string; assunto: string; html: string; texto: string }
/** Entrega por Resend ou Brevo, o que tiver chave. Lança erro se o serviço recusar. */
export async function manda(env: Env, c: Carta) {
  const m = (env.EMAIL_REMETENTE ?? '').match(/^\s*(.*?)\s*<([^>]+)>\s*$/), nome = m?.[1] || 'Frente de Ferro', de = m?.[2] ?? env.EMAIL_REMETENTE!, resposta = env.EMAIL_DONO!;
  const r = env.RESEND_CHAVE
    ? await fetch((env.RESEND_URL || 'https://api.resend.com') + '/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_CHAVE}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ from: `${nome} <${de}>`, to: [c.para], reply_to: resposta, subject: c.assunto, html: c.html, text: c.texto }) })
    : await fetch((env.BREVO_URL || 'https://api.brevo.com') + '/v3/smtp/email', { method: 'POST', headers: { 'api-key': env.BREVO_CHAVE!, 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ sender: { name: nome, email: de }, to: [{ email: c.para }], replyTo: { email: resposta }, subject: c.assunto, htmlContent: c.html, textContent: c.texto }) });
  if (!r.ok) throw new Error(`e-mail recusado: ${r.status} ${(await r.text()).slice(0, 300)}`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const primeiro = (n: string) => n.split(' ')[0];
const data = (t: number) => new Date(t - 3 * 3_600_000).toISOString().replace(/^(\d+)-(\d+)-(\d+)T(\d+):(\d+).*/, '$3/$2/$1 às $4:$5');
export const ativacao = (p: Pedido) => `${p.base}/jogar/#ativar=${p.codigo}`;
export const pagina = (p: Pedido) => `${p.base}/#pedido=${p.id}.${p.k}`;

const P = (h: string) => `<p style="margin:0 0 16px;font:400 17px/1.55 Arial,Helvetica,sans-serif;color:#23271a">${h}</p>`;
const M = (h: string) => `<p style="margin:0 0 12px;font:400 14px/1.55 Arial,Helvetica,sans-serif;color:#4c4f3b">${h}</p>`;
const B = (t: string, u: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr><td bgcolor="#b3281e" style="padding:15px 30px"><a href="${esc(u)}" style="font:700 19px/1.2 Georgia,'Times New Roman',serif;color:#fff7ea;text-decoration:none">${t}</a></td></tr></table>`;
/** moldura comum: tabelas e estilos na própria tag, que é o que os leitores de e-mail respeitam */
function folha(env: Env, o: { base: string; previa: string; titulo: string; foto?: boolean; miolo: string }) {
  const v = vendedor(env);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(o.titulo)}</title></head><body style="margin:0;background:#1a1d13">
<div style="display:none;max-height:0;overflow:hidden">${esc(o.previa)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1d13"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px" bgcolor="#ece6d4">
<tr><td bgcolor="#2c3020" style="padding:18px 28px;font:700 24px/1.1 Georgia,'Times New Roman',serif;color:#ece6d4">Frente de Ferro</td></tr>
${o.foto ? `<tr><td><img src="${esc(o.base)}/carta.jpg" width="600" alt="Tanque superpesado ao entardecer" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ''}
<tr><td style="padding:30px 28px 14px"><h1 style="margin:0 0 18px;font:700 30px/1.15 Georgia,'Times New Roman',serif;color:#1a1d13">${esc(o.titulo)}</h1>${o.miolo}</td></tr>
<tr><td bgcolor="#2c3020" style="padding:18px 28px;font:400 13px/1.6 Arial,Helvetica,sans-serif;color:#c8bd98">${esc([v.nome, v.documento, v.endereco].filter(Boolean).join(', '))}<br>Dúvidas? Responda este e-mail.<br><a href="${esc(o.base)}/termos.html" style="color:#ece6d4">Termos e condições</a> &nbsp; <a href="${esc(o.base)}/privacidade.html" style="color:#ece6d4">Privacidade</a></td></tr>
</table></td></tr></table></body></html>`;
}

export function cartaCodigo(env: Env, p: Pedido, numero: string): Carta {
  return { para: p.email, assunto: `${numero} é o seu código do Frente de Ferro`, texto: `Olá, ${primeiro(p.nome)}!\n\nSeu código para confirmar o e-mail: ${numero}\n\nDigite o código na página da compra. Ele vale por 15 minutos.\nSe não foi você, ignore esta mensagem: nada foi cobrado.`,
    html: folha(env, { base: p.base, previa: `Digite ${numero} na página da compra.`, titulo: 'Confirme o seu e-mail', miolo:
      P(`Olá, ${esc(primeiro(p.nome))}! Digite este código na página da compra. É neste endereço que o seu jogo vai chegar.`)
      + `<p style="margin:0 0 20px;padding:16px 0;background:#fffdf6;border:2px solid #1a1d13;text-align:center;font:700 40px/1 'Courier New',monospace;letter-spacing:10px;color:#1a1d13">${numero}</p>`
      + M('O código vale por 15 minutos. Se não foi você, ignore esta mensagem: nada foi cobrado.') }) };
}
export function cartaJogo(env: Env, p: Pedido, denovo = false): Carta {
  const n = primeiro(p.nome), l = ativacao(p), linha = (a: string, b: string) => `<tr><td style="padding:5px 18px 5px 0;font:400 15px/1.4 Arial,sans-serif;color:#4c4f3b">${a}</td><td style="padding:5px 0;font:700 15px/1.4 Arial,sans-serif;color:#1a1d13">${b}</td></tr>`;
  return { para: p.email, assunto: denovo ? 'Seu link do Frente de Ferro' : `${n}, seu jogo completo está liberado`,
    texto: `${n}, seu jogo completo está liberado!\n\nAbra este link no aparelho em que vai jogar. Ele ativa a Edição Completa sozinho:\n${l}\n\nVai jogar em outro aparelho? Abra o mesmo link nele, ou cole este código em Configurações, Ativar um código:\n${p.codigo}\n\nO link é só seu. Seus amigos não precisam dele: crie uma sala e convide, que eles entram de graça.\n\nRecibo\nPedido: ${p.id}\nProduto: Frente de Ferro, Edição Completa\nValor: ${reais(p.valor)} por Pix\nPago em: ${data(p.pago!)}\n\nVocê tem 7 dias para desistir e receber o dinheiro de volta. Para pedir, ou para ver o seu pedido:\n${pagina(p)}\n\nTermos aceitos (versão ${p.termos}): ${p.base}/termos.html`,
    html: folha(env, { base: p.base, previa: 'Abra o link e a Edição Completa ativa sozinha.', titulo: denovo ? `Aqui está o seu link, ${n}` : `Às ordens, ${n}. A frente é sua.`, foto: true, miolo:
      P(denovo ? 'Abra no aparelho em que vai jogar. A Edição Completa ativa sozinha.' : 'O seu Pix foi confirmado. Abra o jogo pelo botão, no aparelho em que vai jogar, e a Edição Completa ativa sozinha.') + B('Abrir o jogo completo', l)
      + P('<b>Reino Unido e Itália</b> já estão à sua espera, com dez missões, três mapas e o tanque superpesado.')
      + P('<b>Vai jogar em outro aparelho?</b> Abra este e-mail nele e toque no botão de novo. Se preferir, copie o código e cole em Configurações, Ativar um código:')
      + `<p style="margin:0 0 20px;padding:12px;background:#fffdf6;border:2px solid #1a1d13;font:400 13px/1.45 'Courier New',monospace;color:#1a1d13;word-break:break-all">${esc(p.codigo!)}</p>`
      + P('<b>Chame os amigos.</b> Crie uma sala em Jogar online e mande o convite. Eles entram de graça. Já este link é só seu: não repasse.')
      + `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;border-top:2px solid #1a1d13;padding-top:10px;width:100%">${linha('Pedido', p.id)}${linha('Produto', 'Edição Completa')}${linha('Valor', reais(p.valor) + ' por Pix')}${linha('Pago em', data(p.pago!))}</table>`
      + M(`Você tem 7 dias para desistir da compra e receber o dinheiro de volta. <a href="${esc(pagina(p))}" style="color:#1a1d13">Ver o pedido ou pedir a devolução</a>. Guarde este e-mail: ele é o seu recibo e traz os <a href="${esc(p.base)}/termos.html" style="color:#1a1d13">termos que você aceitou</a>.`) }) };
}
export function cartaDevolucao(env: Env, p: Pedido, feita: boolean): Carta {
  const t = feita ? 'Seu dinheiro foi devolvido' : 'Recebemos o seu pedido de devolução';
  const c = feita ? `Os ${reais(p.valor)} do pedido ${p.id} voltaram para a conta de onde saiu o Pix. O código da Edição Completa deixou de valer, e o jogo grátis continua seu.` : `Você desistiu do pedido ${p.id}. Os ${reais(p.valor)} voltam para a mesma conta de onde saiu o Pix, e avisamos por aqui quando a devolução for feita.`;
  return { para: p.email, assunto: t, texto: `Olá, ${primeiro(p.nome)}!\n\n${c}`, html: folha(env, { base: p.base, previa: c.slice(0, 90), titulo: t, miolo: P(`Olá, ${esc(primeiro(p.nome))}!`) + P(c) }) };
}
/** avisos para o dono da loja */
export function cartaDono(env: Env, assunto: string, linhas: string[]): Carta {
  return { para: env.EMAIL_DONO!, assunto, texto: linhas.join('\n'), html: `<div style="font:400 16px/1.6 Arial,sans-serif;color:#1a1d13">${linhas.map(l => esc(l)).join('<br>')}</div>` };
}
