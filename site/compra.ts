import qrcode from 'qrcode-generator';

/** Compra automática: dados → e-mail confirmado → Pix → jogo liberado. Fala com o servidor em loja/. */
export interface Loja { aberta: boolean; preco: number; turnstile: string; vendedor: { nome: string; documento: string; endereco: string; email: string } }
interface Visao { id: string; k?: string; status: 'codigo' | 'pix' | 'vencido' | 'pago' | 'devolucao' | 'devolvido'; nome: string; email: string; valor: number; reenviar?: number; pix?: { qr: string; falta: number }; codigo?: string; link?: string; pago?: number; email_enviado?: boolean; desistir_ate?: number }
interface Turnstile { render(e: HTMLElement, o: Record<string, unknown>): string; remove(id: string): void; reset(id: string): void }
declare global { interface Window { turnstile?: Turnstile } }

const CH = 'ffr-compra', TS = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
class Erro extends Error { constructor(m: string, public campo?: string, public status = 0) { super(m); } }

export async function lojaAberta(api: string): Promise<Loja | null> {
  try { const r = await fetch(api + '/api/loja', { signal: AbortSignal.timeout(6000) }); if (!r.ok || !/json/.test(r.headers.get('Content-Type') ?? '')) return null; const l = await r.json() as Loja; return l.aberta ? l : null; } catch { return null; }
}

export class Compra {
  private v: Visao | null = null; private k = ''; private rob = ''; private gasto = false; private wid = ''; private tick = 0; private poll = 0; private vez = 0;
  constructor(private d: HTMLDialogElement, private api: string, private l: Loja) {
    d.addEventListener('close', () => this.para());
    // voltou do aplicativo do banco: pergunta na hora, sem esperar a próxima vez
    document.addEventListener('visibilitychange', () => { if (!document.hidden && d.open && this.v?.status === 'pix') void this.olha(); });
  }
  private $<T extends HTMLElement>(s: string) { return this.d.querySelector(s) as T; }
  private para() { clearInterval(this.tick); clearTimeout(this.poll); if (this.wid) { try { window.turnstile?.remove(this.wid); } catch { /* já saiu */ } this.wid = ''; } }
  private guarda() { try { if (this.v) localStorage.setItem(CH, JSON.stringify({ id: this.v.id, k: this.k })); else localStorage.removeItem(CH); } catch { /* sem armazenamento */ } }
  private async chama(rota: string, corpo: Record<string, unknown>): Promise<Visao> {
    let r: Response; try { r = await fetch(`${this.api}/api/${rota}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(25_000) }); } catch { throw new Erro('Sem resposta do servidor. Confira a internet e tente de novo.'); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Erro(j.erro ?? 'Algo falhou. Tente de novo.', j.campo, r.status); return j as Visao;
  }
  private meu(rota: string, mais: Record<string, unknown> = {}) { return this.chama(rota, { id: this.v!.id, k: this.k, ...mais }); }

  /** abre onde a pessoa parou, ou no pedido que veio no link do e-mail */
  async abre(link?: string) {
    this.d.showModal(); let g: { id: string; k: string } | null = null;
    if (link) { const [id, k] = link.split('.'); g = { id, k }; } else try { g = JSON.parse(localStorage.getItem(CH) ?? 'null'); } catch { /* começa do zero */ }
    if (!g?.id) return this.dados();
    this.tela('<h2>Abrindo o seu pedido</h2>', 0);
    try { this.v = await this.chama('pedido/ver', g); this.k = g.k; this.guarda(); this.vai(); }
    catch (e) { if ((e as Erro).status === 404) { this.v = null; if (!link) this.guarda(); this.dados(); } else this.tela(`<h2>Não consegui abrir o pedido</h2><p>${esc((e as Error).message)}</p><div class="acoes"><button class="placa" data-de-novo>Tentar de novo</button><button class="liga" data-fecha>Fechar</button></div>`, 0).querySelector('[data-de-novo]')!.addEventListener('click', () => { this.d.close(); void this.abre(link); }); }
  }
  private vai() { const s = this.v!.status; if (s === 'codigo') this.codigo(); else if (s === 'pix') this.pix(); else if (s === 'vencido') this.vencido(); else if (s === 'pago') this.pronto(); else this.devolvido(); }

  /** desenha uma tela; `passo` (1 a 4) marca onde a pessoa está */
  private tela(html: string, passo: number): HTMLElement {
    this.para(); const P = ['Seus dados', 'Confirmar e-mail', 'Pix', 'Jogo liberado'];
    this.d.innerHTML = `<div class="corpo">${passo ? `<ol class="trilha">${P.map((n, i) => `<li${i + 1 === passo ? ' aria-current="step"' : i + 1 < passo ? ' class="feito"' : ''}><span>${n}</span></li>`).join('')}</ol>` : ''}${html}</div>`;
    const h = this.$('h2'); h.id = 'c-t'; h.tabIndex = -1; h.focus(); this.d.scrollTop = 0; this.d.querySelectorAll('[data-fecha]').forEach(b => b.addEventListener('click', () => this.d.close())); return this.d;
  }
  private erro(e: unknown) { const x = e as Erro, p = this.$('.erro'); if (p) p.textContent = x.message; if (x.campo) this.$(`[name=${x.campo}]`)?.focus(); if (this.wid && this.gasto) { this.gasto = false; window.turnstile?.reset(this.wid); } }
  /** trava o botão enquanto o servidor responde */
  private async faz(b: HTMLButtonElement, texto: string, f: () => Promise<void>) { const t = b.textContent!; b.disabled = true; b.textContent = texto; const p = this.$('.erro'); if (p) p.textContent = ''; try { await f(); } catch (e) { b.disabled = false; b.textContent = t; this.erro(e); } }

  // ---------- validador da Cloudflare ----------
  private async validador() {
    const alvo = this.$('.robo'); this.rob = ''; this.gasto = false;
    if (!window.turnstile) await new Promise<void>((ok, no) => { const s = document.createElement('script'); s.src = TS; s.async = true; s.onload = () => ok(); s.onerror = () => { s.remove(); no(); }; document.head.append(s); }).catch(() => undefined);
    if (!alvo.isConnected) return; if (!window.turnstile) { alvo.textContent = 'O validador não carregou. Desligue o bloqueador de anúncios nesta página e tente de novo.'; return; }
    this.wid = window.turnstile.render(alvo, { sitekey: this.l.turnstile, theme: 'light', size: 'flexible', language: 'pt-br', callback: (t: string) => { this.rob = t; }, 'expired-callback': () => { this.rob = ''; }, 'error-callback': () => { this.rob = ''; return true; } });
  }
  private async token() { for (let i = 0; i < 40 && !this.rob; i++) await new Promise(r => setTimeout(r, 250)); if (!this.rob) throw new Erro('O validador ainda não terminou. Espere alguns segundos e tente de novo.'); const t = this.rob; this.rob = ''; this.gasto = true; return t; }

  // ---------- 1. dados ----------
  private dados(nome = '', email = '') {
    this.tela(`<form novalidate><h2>Edição Completa por ${reais(this.l.preco)}</h2>
      <p>Pagamento único por Pix. O jogo é liberado assim que o Pix cai.</p>
      <label>Seu nome<input name="nome" autocomplete="name" maxlength="40" required value="${esc(nome)}"></label>
      <label>Seu e-mail<input name="email" type="email" inputmode="email" autocomplete="email" maxlength="80" required value="${esc(email)}"><small>Vamos mandar um código para confirmar. É nele que o jogo chega.</small></label>
      <label class="aceite"><input name="termos" type="checkbox"><span>Li e aceito os <a href="./termos.html" target="_blank" rel="noopener">termos e condições</a> e a <a href="./privacidade.html" target="_blank" rel="noopener">política de privacidade</a>.</span></label>
      <div class="robo"></div><p class="erro" role="alert"></p>
      <div class="acoes"><button class="placa" type="submit">Continuar</button><button class="liga" type="button" data-perdi>Já comprei e perdi o link</button></div>
      <small>Você tem 7 dias para desistir e receber o dinheiro de volta.</small></form>`, 1);
    void this.validador(); this.$('[data-perdi]').addEventListener('click', () => this.perdi());
    this.$('form').addEventListener('input', () => { this.$('.erro').textContent = ''; }); // corrigiu: o aviso some
    this.$('form').addEventListener('submit', e => {
      e.preventDefault(); const f = new FormData(e.target as HTMLFormElement), n = String(f.get('nome')).trim(), m = String(f.get('email')).trim(), t = f.get('termos') === 'on';
      if (n.length < 2) return this.erro(new Erro('Escreva o seu nome.', 'nome'));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m)) return this.erro(new Erro('Confira o e-mail: falta alguma parte do endereço.', 'email'));
      if (!t) return this.erro(new Erro('Para continuar, aceite os termos e condições.', 'termos'));
      void this.faz(this.$('[type=submit]'), 'Mandando o código', async () => { this.v = await this.chama('pedido', { nome: n, email: m, termos: t, robo: await this.token() }); this.k = this.v.k!; this.guarda(); this.codigo(); });
    });
  }
  // ---------- 2. confirmar e-mail ----------
  private codigo() {
    const v = this.v!, ate = Date.now() + (v.reenviar ?? 0);
    this.tela(`<form novalidate><h2>Confirme o seu e-mail</h2><p>Mandamos 6 números para <b>${esc(v.email)}</b>. Se não chegar em um minuto, olhe a caixa de spam.</p>
      <label>Código de 6 números<input name="codigo" class="numeros" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label><p class="erro" role="alert"></p>
      <div class="acoes"><button class="placa" type="submit">Confirmar</button><button class="liga" type="button" data-outro></button><button class="liga" type="button" data-corrige>Corrigir o e-mail</button></div></form>`, 2);
    const b = this.$<HTMLButtonElement>('[data-outro]'), i = this.$<HTMLInputElement>('[name=codigo]'), conta = () => { const s = Math.ceil((ate - Date.now()) / 1000); b.disabled = s > 0; b.textContent = s > 0 ? `Mandar outro em ${s} s` : 'Mandar outro código'; };
    conta(); this.tick = window.setInterval(conta, 1000); i.focus();
    const manda = () => void this.faz(this.$('[type=submit]'), 'Gerando o Pix', async () => { this.v = await this.meu('pedido/confirma', { codigo: i.value }); this.vai(); });
    i.addEventListener('input', () => { if (i.value.replace(/\D/g, '').length === 6 && !this.$<HTMLButtonElement>('[type=submit]').disabled) manda(); });
    this.$('form').addEventListener('submit', e => { e.preventDefault(); manda(); });
    b.addEventListener('click', () => void this.faz(b, 'Mandando', async () => { this.v = await this.meu('pedido/codigo'); this.codigo(); }));
    this.$('[data-corrige]').addEventListener('click', () => { this.v = null; this.guarda(); this.dados(v.nome, v.email); });
  }
  // ---------- 3. Pix ----------
  private pix() {
    const v = this.v!, x = v.pix!, fim = Date.now() + x.falta, q = qrcode(0, 'M'); q.addData(x.qr, 'Byte'); q.make(); this.vez = 0;
    // no celular ninguém aponta a câmera para a própria tela: copiar vem primeiro
    const cel = matchMedia('(max-width: 520px)').matches, conta = `<dl><dt>Pedido</dt><dd>${v.id}</dd><dt>Vale por</dt><dd class="relogio"></dd></dl>`,
      img = q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }).replace('<svg', '<svg role="img" aria-label="QR Code do Pix"'),
      copia = `<div class="copia"><label for="cc">Pix copia e cola</label><textarea id="cc" readonly>${esc(x.qr)}</textarea><div class="acoes"><button class="placa" data-copia>Copiar código Pix</button></div></div>`,
      espera = '<p class="espera" role="status"><i></i><span>Esperando o Pix cair. Esta tela muda sozinha.</span></p>';
    this.tela(`<h2>Pague ${reais(v.valor)} com Pix</h2>
      ${cel ? `<p>Copie o código, abra o aplicativo do seu banco, escolha <b>Pix copia e cola</b> e volte para esta página.</p>${copia}${espera}<div class="pix">${conta}</div><details><summary>Pagar com outro aparelho, pelo QR Code</summary><div class="pix">${img}</div></details>`
        : `<div class="pix">${img}<div><p>No aplicativo do seu banco, escolha Pix e aponte para o QR Code. Se preferir, copie o código e use <b>Pix copia e cola</b>.</p>${conta}</div></div>${copia}${espera}`}
      <small>Pode fechar esta página: quando o Pix cair, o jogo também chega em ${esc(v.email)}.</small>`, 3);
    const c = this.$<HTMLTextAreaElement>('#cc'); c.addEventListener('focus', () => c.select());
    this.$('[data-copia]').addEventListener('click', e => void this.copia(x.qr, e.target as HTMLElement, c));
    const r = this.$('.relogio'), anda = () => { const s = Math.max(0, Math.ceil((fim - Date.now()) / 1000)); r.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (!s) { clearInterval(this.tick); void this.olha(); } };
    anda(); this.tick = window.setInterval(anda, 1000); this.agenda();
  }
  /** pergunta a cada 4 s no começo e vai espaçando até 15 s */
  private agenda() { clearTimeout(this.poll); this.poll = window.setTimeout(() => void this.olha(), Math.min(15_000, 4000 + this.vez++ * 250)); }
  private async olha() {
    clearTimeout(this.poll); if (!this.d.open || this.v?.status !== 'pix') return; if (document.hidden) return this.agenda();
    try { const n = await this.meu('pedido/ver'); if (n.status !== 'pix') { this.v = n; return this.vai(); } } catch { /* sem internet por um instante: tenta na próxima */ }
    this.agenda();
  }
  private vencido() {
    this.tela(`<h2>O Pix venceu</h2><p>Ele valia por 30 minutos e nada foi cobrado. Se você pagou no último instante, espere um pouco: o jogo chega por e-mail.</p><p class="erro" role="alert"></p>
      <div class="acoes"><button class="placa" data-outro>Gerar outro Pix</button><button class="liga" data-fecha>Fechar</button></div>`, 3);
    this.$('[data-outro]').addEventListener('click', e => void this.faz(e.target as HTMLButtonElement, 'Gerando o Pix', async () => { this.v = await this.meu('pedido/pix'); this.vai(); }));
  }
  // ---------- 4. pronto ----------
  private pronto() {
    const v = this.v!, pode = Date.now() < (v.desistir_ate ?? 0);
    this.tela(`<h2>Jogo completo liberado</h2><p>O seu Pix caiu, ${esc(v.nome.split(' ')[0])}. Toque no botão e a Edição Completa ativa neste aparelho.</p>
      <div class="acoes"><a class="placa" href="${esc(v.link!)}">Abrir o jogo completo</a></div>
      <p>${v.email_enviado ? `Também mandamos o link para <b>${esc(v.email)}</b>. Abra o e-mail nos outros aparelhos em que for jogar.` : `O e-mail para <b>${esc(v.email)}</b> está a caminho. Enquanto isso, guarde o código abaixo.`}</p>
      <div class="copia"><label for="cc">Código, para colar em Configurações, Ativar um código</label><textarea id="cc" readonly>${esc(v.codigo!)}</textarea><div class="acoes"><button class="liga" data-copia>Copiar código</button></div></div>
      <small>Pedido ${v.id}, ${reais(v.valor)}. O link é só seu: seus amigos entram de graça nas salas que você criar.</small><p class="erro" role="alert"></p>
      <div class="acoes">${pode ? '<button class="liga" data-desiste>Desistir da compra</button>' : ''}<button class="liga" data-fecha>Fechar</button></div>`, 4);
    const c = this.$<HTMLTextAreaElement>('#cc'); c.addEventListener('focus', () => c.select()); this.$('[data-copia]').addEventListener('click', e => void this.copia(v.codigo!, e.target as HTMLElement, c));
    this.$('[data-desiste]')?.addEventListener('click', () => this.desiste());
  }
  private desiste() {
    const v = this.v!;
    this.tela(`<h2>Desistir da compra?</h2><p>Os ${reais(v.valor)} voltam para a conta de onde saiu o Pix, e o código da Edição Completa deixa de valer. O jogo grátis continua seu.</p><p class="erro" role="alert"></p>
      <div class="acoes"><button class="placa" data-sim>Pedir o dinheiro de volta</button><button class="liga" data-nao>Ficar com o jogo</button></div>`, 0);
    this.$('[data-nao]').addEventListener('click', () => this.pronto()); this.$('[data-sim]').addEventListener('click', e => void this.faz(e.target as HTMLButtonElement, 'Enviando', async () => { this.v = await this.meu('pedido/desistir'); this.vai(); }));
  }
  private devolvido() {
    const v = this.v!, f = v.status === 'devolvido';
    this.tela(`<h2>${f ? 'Dinheiro devolvido' : 'Pedido de devolução recebido'}</h2><p>${f ? `Os ${reais(v.valor)} do pedido ${v.id} voltaram para a conta de onde saiu o Pix.` : `Recebemos a desistência do pedido ${v.id}. A confirmação foi para <b>${esc(v.email)}</b>, e avisamos por lá quando o dinheiro voltar.`}</p>
      <div class="acoes"><button class="placa" data-fecha>Voltar ao site</button><button class="liga" data-novo>Fazer outro pedido</button></div>`, 0);
    this.$('[data-novo]').addEventListener('click', () => { this.v = null; this.guarda(); this.dados(v.nome, v.email); });
  }
  private perdi() {
    this.tela(`<form novalidate><h2>Receber o link de novo</h2><p>Escreva o e-mail que você usou na compra.</p><label>Seu e-mail<input name="email" type="email" inputmode="email" autocomplete="email" maxlength="80" required></label>
      <div class="robo"></div><p class="erro" role="alert"></p><div class="acoes"><button class="placa" type="submit">Mandar o link</button><button class="liga" type="button" data-volta>Voltar</button></div></form>`, 0);
    void this.validador(); this.$('[data-volta]').addEventListener('click', () => this.dados());
    this.$('form').addEventListener('submit', e => { e.preventDefault(); const m = this.$<HTMLInputElement>('[name=email]').value; void this.faz(this.$('[type=submit]'), 'Mandando', async () => { await this.chama('recuperar', { email: m, robo: await this.token() });
      this.tela(`<h2>Confira o seu e-mail</h2><p>Se houver uma compra com <b>${esc(m)}</b>, o link chega em instantes. Olhe também a caixa de spam.</p><div class="acoes"><button class="placa" data-fecha>Entendi</button></div>`, 0); }); });
  }
  private async copia(t: string, b: HTMLElement, c: HTMLTextAreaElement) { const a = b.textContent!; let ok = true; try { await navigator.clipboard.writeText(t); } catch { c.select(); ok = document.execCommand('copy'); } b.textContent = ok ? 'Copiado' : 'Selecione o texto e copie'; setTimeout(() => { b.textContent = a; }, 2200); }
}
