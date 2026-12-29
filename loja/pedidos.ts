import { cabe, cria, faxina, muda, pagosDe, pedido, pendentes, semEmail } from './banco';
import { assina } from './codigo';
import { ativacao, cartaCodigo, cartaDevolucao, cartaDono, cartaJogo, manda } from './correio';
import type { Cobrador } from './pix';
// o limite por endereço de internet é folgado: no 4G, muita gente divide o mesmo
import { Aviso, DIA, HORA, igual, MIN, preco, reais, sha, sorteio, TERMOS_VERSAO, type Env, type Pedido } from './tipos';

/** As regras da venda, sem saber de rotas nem de qual banco cobra. */
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const novoId = () => 'FF' + [...crypto.getRandomValues(new Uint8Array(7))].map(b => LETRAS[b % LETRAS.length]).join('');
const PRAZO = 7 * DIA; // direito de arrependimento, CDC art. 49

export class Loja {
  constructor(private env: Env, private cobrador: Cobrador, private base: string) {}
  private get db() { return this.env.DB; }
  /** e-mail que não pode derrubar a venda se falhar */
  private async tenta(c: ReturnType<typeof cartaDono>) { try { await manda(this.env, c); return true; } catch (e) { console.error(String(e)); return false; } }

  /** o que a tela do cliente pode ver */
  mostra(p: Pedido) {
    const venc = p.status === 'pix' && p.pix_ate < Date.now();
    return { id: p.id, status: p.status === 'novo' ? 'codigo' : venc ? 'vencido' : p.status, nome: p.nome, email: p.email, valor: p.valor,
      ...(p.status === 'novo' ? { reenviar: Math.max(0, p.cod_env + MIN - Date.now()) } : {}),
      ...(p.status === 'pix' && !venc ? { pix: { qr: p.pix_qr, falta: p.pix_ate - Date.now() } } : {}),
      ...(p.status === 'pago' ? { codigo: p.codigo, link: ativacao(p), pago: p.pago, email_enviado: !!p.mail_ok, desistir_ate: p.pago! + PRAZO } : {}) };
  }
  async abre(id: string, k: string): Promise<Pedido> {
    const p = /^FF[A-Z0-9]{6,8}$/.test(id) ? await pedido(this.db, id) : null;
    if (!p || !igual(p.k, k)) throw new Aviso('Não achei esse pedido.', 404); return p;
  }

  async novo(o: { nome: string; email: string; termos: boolean; ip: string }) {
    const nome = o.nome.trim().replace(/\s+/g, ' ').replace(/[|<>\u0000-\u001f]/g, '').slice(0, 40), email = o.email.trim().toLowerCase();
    if (nome.length < 2) throw new Aviso('Escreva o seu nome.', 400, 'nome');
    if (email.length > 80 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(email)) throw new Aviso('Confira o e-mail: falta alguma parte do endereço.', 400, 'email');
    if (!o.termos) throw new Aviso('Para continuar, aceite os termos e condições.', 400, 'termos');
    if (!await cabe(this.db, 'ip:' + (await sha(o.ip + this.env.LICENCA_CHAVE)).slice(0, 24), 40, HORA) || !await cabe(this.db, 'mail:' + await sha(email), 6, HORA)) throw new Aviso('Foram muitas tentativas seguidas. Espere uma hora e tente de novo.', 429);
    const p: Partial<Pedido> = { id: novoId(), k: sorteio(18), nome, email, termos: TERMOS_VERSAO, base: this.base, criado: Date.now(), status: 'novo', valor: preco(this.env) };
    await cria(this.db, p); const q = (await pedido(this.db, p.id!))!;
    await this.mandaCodigo(q); return { ...this.mostra((await pedido(this.db, q.id))!), k: q.k };
  }
  /** manda (ou manda de novo) os 6 números; aceita corrigir o e-mail */
  async mandaCodigo(p: Pedido) {
    if (p.status !== 'novo') throw new Aviso('Este e-mail já foi confirmado.');
    if (Date.now() < p.cod_env + MIN) throw new Aviso('Espere um minuto para pedir outro código.', 429);
    if (p.envios >= 5) throw new Aviso('Já mandamos 5 códigos para este pedido. Comece outro pedido.', 429);
    const n = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    await muda(this.db, p.id, { cod: await sha(p.id + n), cod_ate: Date.now() + 15 * MIN, cod_n: 0, cod_env: Date.now(), envios: p.envios + 1 });
    try { await manda(this.env, cartaCodigo(this.env, p, n)); }
    catch (e) { console.error(String(e)); await muda(this.db, p.id, { cod_env: 0 }); throw new Aviso('Não consegui mandar o e-mail. Confira o endereço e tente de novo.', 502, 'email'); }
  }
  async confirma(p: Pedido, numero: string) {
    if (p.status === 'novo') {
      const n = numero.replace(/\D/g, '');
      if (!p.cod || p.cod_ate < Date.now()) throw new Aviso('Esse código venceu. Peça outro.');
      if (p.cod_n >= 5) throw new Aviso('Foram 5 tentativas erradas. Peça outro código.', 429);
      if (!igual(p.cod, await sha(p.id + n))) { await muda(this.db, p.id, { cod_n: p.cod_n + 1 }); throw new Aviso('O código não confere. Veja os 6 números no e-mail.', 400, 'codigo'); }
      await this.cobra(p);
    }
    return this.mostra((await pedido(this.db, p.id))!);
  }
  /** cria o Pix, ou outro quando o anterior venceu */
  async cobra(p: Pedido) {
    if (p.status === 'pix') { await this.confere(p, true); p = (await pedido(this.db, p.id))!; if (p.status !== 'pix' || p.pix_ate > Date.now()) return; }
    if (p.status !== 'novo' && p.status !== 'pix') return;
    if (!await cabe(this.db, 'pix:' + p.id, 8, DIA)) throw new Aviso('Este pedido já gerou muitos Pix. Comece outro pedido.', 429);
    const c = await this.cobrador.cobra({ pedido: p.id, centavos: p.valor, email: p.email, tentativa: `${p.id}-${sorteio(6)}` });
    await muda(this.db, p.id, { status: 'pix', cod: null, pix_id: c.id, pix_qr: c.qr, pix_ate: c.ate, visto: Date.now() }, "status IN ('novo', 'pix')");
  }
  /** pergunta ao banco se caiu; a tela chama a cada poucos segundos, mas o banco só é consultado de 8 em 8 */
  async confere(p: Pedido, ja = false) {
    if (p.status !== 'pix' || !p.pix_id || (!ja && Date.now() - p.visto < 8000)) return;
    await muda(this.db, p.id, { visto: Date.now() }); await this.acerta(p.pix_id);
  }
  /** ponto único que libera a venda: nunca confia no aviso, sempre consulta o banco, e só vale uma vez */
  async acerta(cobranca: string) {
    const s = await this.cobrador.consulta(cobranca); if (!s) return false;
    const p = s.pedido ? await pedido(this.db, s.pedido) : null; if (!p) return true;
    if (s.estado === 'devolvido') {
      if (s.id === p.pix_id && await muda(this.db, p.id, { status: 'devolvido', devol: Date.now() }, "status IN ('pago', 'devolucao')")) await this.tenta(cartaDevolucao(this.env, p, true));
      return true;
    }
    if (s.estado !== 'pago') return true;
    if (s.centavos !== p.valor) { if (await cabe(this.db, 'valor:' + s.id, 1, 30 * DIA)) await this.tenta(cartaDono(this.env, `Pix com valor diferente, pedido ${p.id}`, [`Esperado ${reais(p.valor)}, recebido ${reais(s.centavos)}.`, `Cobrança ${s.id} no Mercado Pago. O jogo não foi liberado: confira.`])); return true; }
    const t = Date.now(), codigo = await assina(this.env, p.id, p.nome, t);
    if (await muda(this.db, p.id, { status: 'pago', pago: t, codigo, pix_id: s.id }, "status IN ('novo', 'pix') AND pago IS NULL")) { await this.entrega({ ...p, status: 'pago', pago: t, codigo }, true); return true; }
    if (s.id !== p.pix_id && await cabe(this.db, 'dobro:' + s.id, 1, 30 * DIA)) await this.tenta(cartaDono(this.env, `Pix em dobro, pedido ${p.id}`, [`${p.nome} (${p.email}) pagou duas vezes.`, `Devolva a cobrança ${s.id} no Mercado Pago.`]));
    return true;
  }
  /** e-mail com o jogo; se falhar, a rotina tenta de novo */
  async entrega(p: Pedido, primeira = false) {
    await muda(this.db, p.id, { mail_n: p.mail_n + 1 });
    if (await this.tenta(cartaJogo(this.env, p))) await muda(this.db, p.id, { mail_ok: 1 });
    if (primeira) await this.tenta(cartaDono(this.env, `Venda de ${reais(p.valor)}, pedido ${p.id}`, [`${p.nome} (${p.email}) comprou a Edição Completa.`, 'O jogo já foi entregue. Você não precisa fazer nada.']));
  }
  /** "perdi o meu link": a resposta é a mesma exista ou não a compra, para não revelar quem é cliente */
  async recupera(email: string, ip: string) {
    const e = email.trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) throw new Aviso('Confira o e-mail: falta alguma parte do endereço.', 400, 'email');
    if (!await cabe(this.db, 'rec:' + (await sha(ip + this.env.LICENCA_CHAVE)).slice(0, 24), 20, HORA)) throw new Aviso('Foram muitas tentativas seguidas. Espere uma hora e tente de novo.', 429);
    if (await cabe(this.db, 'recm:' + await sha(e), 3, HORA)) for (const p of (await pagosDe(this.db, e)).filter(x => x.status === 'pago')) await this.tenta(cartaJogo(this.env, p, true));
  }
  /** desistência em até 7 dias: o cliente pede aqui, recebe a confirmação na hora, e o dono devolve o dinheiro no Mercado Pago */
  async desiste(p: Pedido) {
    if (p.status === 'devolucao' || p.status === 'devolvido') return;
    if (p.status !== 'pago') throw new Aviso('Este pedido não foi pago.');
    if (Date.now() > p.pago! + PRAZO) throw new Aviso('O prazo de 7 dias terminou. Escreva para nós, que a gente conversa.');
    if (!await muda(this.db, p.id, { status: 'devolucao', devol: Date.now() }, "status = 'pago'")) return;
    await this.tenta(cartaDevolucao(this.env, p, false));
    await this.tenta(cartaDono(this.env, `Devolver ${reais(p.valor)}, pedido ${p.id}`, [`${p.nome} (${p.email}) desistiu da compra dentro do prazo de 7 dias.`, `Abra o Mercado Pago, ache a cobrança ${p.pix_id} e toque em Devolver.`, 'Quando a devolução sair, o cliente é avisado sozinho.']));
  }
  /** de 10 em 10 minutos: avisos perdidos, e-mails que falharam e limpeza */
  async rotina() {
    for (const p of await pendentes(this.db)) { try { await this.confere(p, true); } catch (e) { console.error(p.id, String(e)); } }
    for (const p of await semEmail(this.db)) await this.entrega(p);
    await faxina(this.db);
  }
}
