import qrcode from 'qrcode-generator';
import { FACTIONS, FREE_FACTIONS, type Faction } from '../src/config';
import { insignia } from '../src/ui/insignia';
import { Compra, lojaAberta } from './compra';
import { JOGO, LOJA } from './config';
import { novoPedido, pixCopiaCola } from './pix';

const $ = <T extends HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const todos = <T extends HTMLElement>(s: string, f: (e: T) => void, r: ParentNode = document) => r.querySelectorAll<T>(s).forEach(f);
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const reais = LOJA.preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

todos('[data-preco]', e => { e.textContent = reais; });
todos<HTMLAnchorElement>('[data-email]', e => { e.textContent = LOJA.email; e.href = 'mailto:' + LOJA.email; });
{ const v = LOJA.vendedor; $('[data-vendedor]').textContent = [v.nome, v.documento, v.endereco].filter(Boolean).join(', '); }
/** venda automática, quando o servidor da loja estiver ligado; se não, vale a venda conferida à mão, mais abaixo */
const auto = lojaAberta(LOJA.api).then(l => {
  if (!l) return null; const p = (l.preco / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), v = l.vendedor;
  todos('[data-preco]', e => { e.textContent = p; }); $('[data-vendedor]').textContent = [v.nome, v.documento, v.endereco].filter(Boolean).join(', '); todos<HTMLAnchorElement>('[data-email]', e => { e.textContent = v.email; e.href = 'mailto:' + v.email; });
  document.documentElement.classList.add('auto'); return new Compra($<HTMLDialogElement>('#compra'), LOJA.api, l);
});
const topo = $('.topo'), h1 = $('.hero h1');
new IntersectionObserver(([e]) => topo.classList.toggle('cheio', !e.isIntersecting), { rootMargin: '-90px 0px 0px' }).observe(h1);

// ---------- exércitos ----------
const FOTOS = import.meta.glob('./img/{eua,alemanha,urss,japao,reino,italia}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const EX: Record<Faction, { foto: string; nome: string; txt: string; blindado: string; apoio: string }> = {
  solar: { foto: 'eua', nome: 'EUA', txt: 'Indústria pesada: blindagem grossa e energia de sobra para construir sem parar.', blindado: 'Tanque Pesado de 90 mm', apoio: 'Bombardeio aéreo' },
  ferro: { foto: 'alemanha', nome: 'Alemanha', txt: 'Blindados velozes e artilharia que acerta antes de ser vista. Castiga quem fica parado.', blindado: 'Obuseiro Autopropulsado de 150 mm', apoio: 'Barragem de artilharia' },
  boreal: { foto: 'urss', nome: 'URSS', txt: 'Lenta e quase impossível de parar. Avança como uma parede e esmaga o que encontra.', blindado: 'Caça-Tanques de 100 mm', apoio: 'Bombardeio aéreo' },
  viboras: { foto: 'japao', nome: 'Japão', txt: 'Rouba o petróleo, some na poeira e volta por outro lado. Para quem gosta de atacar primeiro.', blindado: 'Carro Blindado com foguetes', apoio: 'Barragem de artilharia' },
  uk: { foto: 'reino', nome: 'Reino Unido', txt: 'Disciplina, pontaria e fogo. Atira de mais longe e limpa casamatas de perto com o lança-chamas.', blindado: 'Tanque Lança-Chamas', apoio: 'Bombardeio aéreo' },
  italia: { foto: 'italia', nome: 'Itália', txt: 'O exército que mudou de lado para libertar o próprio país. O mais rápido de todos, feito para emboscadas.', blindado: 'Canhão de Assalto de 75 mm', apoio: 'Barragem de artilharia' },
};
const abas = $('.ex-abas'), ficha = $('.ex-ficha'), quadro = $('.ex-foto'), facs = Object.keys(EX) as Faction[];
abas.innerHTML = facs.map(f => `<button role="tab" id="aba-${f}" aria-controls="ficha" data-f="${f}">${insignia(f)}<span>${EX[f].nome}</span></button>`).join('');
const escolhe = (f: Faction, foco = false) => {
  const x = EX[f], pago = !FREE_FACTIONS.includes(f);
  todos<HTMLButtonElement>('button', b => { const on = b.dataset.f === f; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && foco) b.focus(); }, abas);
  ficha.setAttribute('aria-labelledby', 'aba-' + f);
  ficha.innerHTML = `<h3>${FACTIONS[f].name}</h3><p>${x.txt}</p><dl><dt>Vantagem</dt><dd>${FACTIONS[f].perk.replace(' · ', ' e ').replace(' e −', ', mas −')}</dd><dt>Só ele tem</dt><dd>${x.blindado}</dd><dt>Apoio de fogo</dt><dd>${x.apoio}</dd></dl>${pago ? '<button class="liga" data-comprar>Vem na Edição Completa</button>' : ''}`;
  let im = quadro.querySelector<HTMLImageElement>(`[data-f="${f}"]`);
  if (!im) { im = new Image(); im.alt = ''; im.dataset.f = f; im.src = FOTOS[`./img/${x.foto}.webp`]; quadro.append(im); void im.offsetWidth; }
  const mostra = () => todos('img', i => i.classList.toggle('on', i === im), quadro);
  im.decode().then(() => { if (abas.querySelector('[aria-selected=true]')?.getAttribute('data-f') === f) mostra(); }, mostra);
};
abas.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-f]'); if (b) escolhe(b.dataset.f as Faction); });
abas.addEventListener('keydown', e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!k) return; e.preventDefault(); const i = facs.findIndex(f => $('#aba-' + f).tabIndex === 0); escolhe(facs[(i + k + facs.length) % facs.length], true); });
escolhe('solar');

// ---------- compra ----------
interface Pedido { id: string; nome: string; email: string }
const CH = 'ffr-pedido', dlg = $<HTMLDialogElement>('#compra'); dlg.className = 'compra';
const guardado = (): Pedido | null => { try { return JSON.parse(localStorage.getItem(CH) ?? 'null'); } catch { return null; } };
const guarda = (p: Pedido | null) => { try { if (p) localStorage.setItem(CH, JSON.stringify(p)); else localStorage.removeItem(CH); } catch { /* sem armazenamento: o pedido vale só nesta visita */ } };
const recado = (p: Pedido) => `Olá! Paguei a Edição Completa do Frente de Ferro.\n\nPedido: ${p.id}\nNome: ${p.nome}\nE-mail: ${p.email}\nValor: ${reais.replace('\u00a0', ' ')}\n\nPode me mandar o código?`;
const copia = async (t: string, b: HTMLElement, campo?: HTMLTextAreaElement) => {
  const antes = b.textContent!; let ok = true;
  try { await navigator.clipboard.writeText(t); } catch { campo?.select(); ok = !!campo && document.execCommand('copy'); }
  b.textContent = ok ? 'Copiado' : 'Selecione o texto e copie'; setTimeout(() => { b.textContent = antes; }, 2200);
};
const tela = (html: string) => { dlg.innerHTML = html; const h = $('h2', dlg); h.id = 'c-t'; h.tabIndex = -1; h.focus(); dlg.scrollTop = 0; todos('[data-fecha]', b => b.addEventListener('click', () => dlg.close()), dlg); };

function dados(p?: Pedido) {
  tela(`<form novalidate><h2>Edição Completa por ${reais}</h2>
    <p>Pagamento único por Pix. Diga para quem vai o código:</p>
    <label>Seu nome<input name="nome" autocomplete="name" maxlength="40" required value="${esc(p?.nome ?? '')}"></label>
    <label>Seu e-mail<input name="email" type="email" autocomplete="email" maxlength="80" required value="${esc(p?.email ?? '')}"><small>É para lá que o link do jogo completo será enviado.</small></label>
    <p class="erro" role="alert"></p>
    <div class="acoes"><button class="placa" type="submit">Ver o Pix</button><button class="liga" type="button" data-fecha>Voltar ao site</button></div>
    <small>Nome e e-mail ficam só neste aparelho até você mandar a mensagem do pedido. Você tem 7 dias para desistir da compra e receber o dinheiro de volta.</small></form>`);
  $('form', dlg).addEventListener('submit', e => {
    e.preventDefault(); const f = new FormData(e.target as HTMLFormElement), nome = String(f.get('nome')).trim().replace(/\s+/g, ' ').replace(/\|/g, ''), email = String(f.get('email')).trim(), erro = $('.erro', dlg);
    if (nome.length < 2) { erro.textContent = 'Escreva o seu nome.'; $('[name=nome]', dlg).focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { erro.textContent = 'Confira o e-mail: falta alguma parte do endereço.'; $('[name=email]', dlg).focus(); return; }
    const novo = { id: p?.id ?? novoPedido(), nome, email }; guarda(novo); pagar(novo);
  });
}
function pagar(p: Pedido) {
  const br = pixCopiaCola({ ...LOJA.pix, valor: LOJA.preco, pedido: p.id }), qr = qrcode(0, 'M'); qr.addData(br, 'Byte'); qr.make();
  tela(`<div class="corpo"><h2>Pague ${reais} com Pix</h2>
    <div class="pix">${qr.createSvgTag({ cellSize: 4, margin: 12, scalable: true }).replace('<svg', '<svg role="img" aria-label="QR Code do Pix"')}
      <dl><dt>Pedido</dt><dd>${p.id}</dd><dt>Valor</dt><dd>${reais}</dd><dt>Para</dt><dd>${esc(LOJA.vendedor.nome)}</dd><dt>Chave</dt><dd>${esc(LOJA.pix.chave)}</dd></dl></div>
    <div class="copia"><label for="cc">Pix copia e cola</label><textarea id="cc" readonly>${esc(br)}</textarea><div class="acoes"><button class="placa mini" data-copia>Copiar código Pix</button></div></div>
    <small>Abra o aplicativo do seu banco, escolha Pix e aponte para o QR Code, ou use Pix copia e cola. Confira o nome de quem recebe antes de confirmar.</small>
    <div class="acoes"><button class="placa" data-paguei>Já paguei</button><button class="liga" data-volta>Corrigir meus dados</button><button class="liga" data-fecha>Fechar</button></div></div>`);
  const t = $<HTMLTextAreaElement>('#cc', dlg);
  $('[data-copia]', dlg).addEventListener('click', e => copia(br, e.target as HTMLElement, t)); t.addEventListener('focus', () => t.select());
  $('[data-paguei]', dlg).addEventListener('click', () => avisar(p)); $('[data-volta]', dlg).addEventListener('click', () => dados(p));
}
function avisar(p: Pedido) {
  const msg = recado(p), mail = `mailto:${LOJA.email}?subject=${encodeURIComponent('Frente de Ferro, pedido ' + p.id)}&body=${encodeURIComponent(msg)}`;
  tela(`<div class="corpo"><h2>Falta só avisar</h2>
    <p>Mande a mensagem do pedido <b>${p.id}</b>. Assim que o Pix for conferido, o link do jogo completo chega em <b>${esc(p.email)}</b>.</p>
    <div class="acoes">${LOJA.whatsapp ? `<a class="placa" href="https://wa.me/${LOJA.whatsapp}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">Avisar pelo WhatsApp</a>` : ''}<a class="${LOJA.whatsapp ? 'liga' : 'placa'}" href="${esc(mail)}">Avisar por e-mail</a></div>
    <div class="copia"><label for="msg">Se nada abrir, copie e envie para ${esc(LOJA.email)}</label><textarea id="msg" readonly style="height:150px">${esc(msg)}</textarea><div class="acoes"><button class="liga" data-copia>Copiar mensagem</button></div></div>
    <p>Já recebeu o código? <a class="liga" href="${JOGO}">Abra o jogo</a> e toque em Edição Completa.</p>
    <div class="acoes"><button class="liga" data-volta>Ver o Pix de novo</button><button class="liga" data-novo>Fazer outro pedido</button><button class="liga" data-fecha>Fechar</button></div></div>`);
  $('[data-copia]', dlg).addEventListener('click', e => copia(msg, e.target as HTMLElement, $<HTMLTextAreaElement>('#msg', dlg)));
  $('[data-volta]', dlg).addEventListener('click', () => pagar(p)); $('[data-novo]', dlg).addEventListener('click', () => { guarda(null); dados(); });
}
document.addEventListener('click', e => {
  if (!(e.target as HTMLElement).closest('[data-comprar]')) return;
  void auto.then(c => { if (dlg.open) return; if (c) return c.abre(); dlg.showModal(); const p = guardado(); if (p?.id && p.email) pagar(p); else dados(); });
});
// link "ver o pedido" que vai no e-mail: …/#pedido=FFXXXXXXX.chave
const doLink = () => { const m = location.hash.match(/^#pedido=(FF[A-Z0-9]+\.[0-9a-f]+)$/); if (!m) return; history.replaceState(null, '', location.pathname); void auto.then(c => c?.abre(m[1])); };
doLink(); window.addEventListener('hashchange', doLink);
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
