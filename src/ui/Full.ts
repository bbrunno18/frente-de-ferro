import { Capacitor } from '@capacitor/core';
import { sfx } from '../audio/Sfx';
import { License } from '../premium/License';
import { PERKS, PRICE, SITE_URL } from '../premium/catalogo';
import { SaveGames, type SavedGame } from '../premium/SaveGame';
import { esc } from '../systems/Rank';
import { currentLang } from '../i18n';
import { THUMB } from './MenuScene';

/** Nos apps das lojas não se fala de preço nem de pagamento fora da loja: só dá para ativar um código que a pessoa já tem. */
export const canSell = () => !Capacitor.isNativePlatform();
export const openSite = () => { window.open(SITE_URL + '#completa', '_blank', 'noopener'); };

const nm = (s: string) => `<span translate="no">${esc(s)}</span>`;
function modal(host: HTMLElement, cls: string) { host.querySelector('.' + cls)?.remove(); const w = document.createElement('div'); w.className = `audio-modal ${cls}`; host.append(w); return w; }
const on = (w: HTMLElement, sel: string, f: (b: HTMLElement) => void) => w.querySelectorAll<HTMLElement>(sel).forEach(b => b.addEventListener('click', () => { sfx.unlock(); sfx.click(); f(b); }));

/** Tela da Edição Completa: apresenta, vende (só na web) e ativa. `why` explica por que ela abriu. */
export function openFull(host: HTMLElement, done: () => void, o: { why?: string; error?: string; justBought?: boolean } = {}) {
  const w = modal(host, 'full-wrap'), close = () => { w.remove(); done(); };
  const owned = (fresh: boolean) => {
    const me = License.owner!;
    w.innerHTML = `<div class="panel sheet"><h2>${fresh ? 'Edição Completa ativada' : 'Edição Completa'}</h2>
      <p class="hint">${fresh ? '<span>Tudo liberado. Obrigado pelo apoio,</span> ' + nm(me.name) + '!' : '<span>Ativada em nome de</span> ' + nm(me.name) + ` <span>Pedido</span> ${nm(me.order)}`}</p>
      <ul class="fl">${PERKS.map(p => `<li><b>${p.t}</b><span>${p.d}</span></li>`).join('')}</ul>
      <p class="hint">Guarde o seu código: ele ativa o jogo de novo se você trocar de aparelho.</p>
      <div class="btns"><button id="fu-ok" class="go">${fresh ? 'Jogar' : 'Pronto'}</button><button id="fu-copy">Copiar meu código</button></div></div>`;
    on(w, '#fu-ok', close);
    on(w, '#fu-copy', async b => { const c = License.code; try { await navigator.clipboard.writeText(c); b.textContent = 'Código copiado'; } catch { window.prompt('Copie o seu código:', c); } });
  };
  const form = (msg = '') => {
    w.innerHTML = `<form class="panel sheet"><h2>Ativar o jogo completo</h2>
      <p class="hint">Cole aqui o código ou o link que você recebeu depois do pagamento.</p>
      <textarea id="fu-code" rows="3" autocomplete="off" spellcheck="false" placeholder="FF1…" aria-label="Código de ativação"></textarea>
      <p class="pf-msg" role="alert">${msg}</p>
      <div class="btns"><button type="submit" class="go">Ativar</button><button type="button" id="fu-back">Voltar</button></div></form>`;
    const t = w.querySelector('textarea')!; t.focus();
    on(w, '#fu-back', offer);
    w.querySelector('form')!.addEventListener('submit', e => {
      e.preventDefault(); sfx.click();
      if (License.activate(t.value)) { sfx.ready(); owned(true); } else w.querySelector('.pf-msg')!.textContent = t.value.trim() ? 'Este código não é válido. Copie de novo, inteiro, da mensagem que você recebeu.' : 'Cole o código para ativar.';
    });
  };
  const offer = () => {
    const sell = canSell();
    w.innerHTML = `<div class="panel sheet"><h2>Edição Completa</h2>
      <p class="hint">${o.why ?? 'O jogo grátis continua inteiro. A Edição Completa soma tudo isto:'}</p>
      <div class="fl-pics">${['costa', 'alpes', 'cidade'].map(m => `<img src="${THUMB(m)}" alt="">`).join('')}</div>
      <ul class="fl">${PERKS.map(p => `<li><b>${p.t}</b><span>${p.d}</span></li>`).join('')}</ul>
      ${sell ? '<p class="hint fl-note">Pagamento único por Pix, no site do jogo.</p>' : ''}
      <div class="btns">${sell ? `<button id="fu-buy" class="go">Comprar por ${PRICE}</button>` : ''}<button id="fu-have" ${sell ? '' : 'class="go"'}>Já tenho o código</button><button id="fu-no">Agora não</button></div></div>`;
    on(w, '#fu-buy', openSite); on(w, '#fu-have', () => form()); on(w, '#fu-no', close);
  };
  if (License.full) owned(!!o.justBought); else if (o.error) form(o.error); else offer();
}

const when = (t: number) => new Date(t).toLocaleString(currentLang() === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Lista de partidas salvas, para continuar ou apagar */
export function openSaves(host: HTMLElement, done: () => void, play: (s: SavedGame) => void) {
  const w = modal(host, 'saves-wrap'), close = () => { w.remove(); done(); };
  let ask = '';
  const draw = async () => {
    const l = await SaveGames.load();
    w.innerHTML = `<div class="panel sheet"><h2>Partidas salvas</h2>
      ${l.length ? `<ul class="sv">${l.map(s => `<li><img src="${THUMB(s.base.mapId)}" alt=""><div><b>${s.title}</b><span><span>${s.auto ? 'Salva sozinha' : 'Salva por você'}</span>, ${when(s.when)}</span><span><span>${s.sub}</span>, ${clock(s.secs)}</span></div>
        ${ask === s.id ? `<button data-yes="${s.id}">Apagar de vez</button>` : `<button data-go="${s.id}" class="go">Continuar</button><button data-del="${s.id}">Apagar</button>`}</li>`).join('')}</ul>`
      : '<p class="hint">Nenhuma partida guardada. Durante uma batalha, abra o menu e escolha Salvar partida.</p>'}
      <div class="btns"><button id="sv-ok">Voltar</button></div></div>`;
    on(w, '#sv-ok', close);
    on(w, '[data-go]', b => { const s = l.find(x => x.id === b.dataset.go)!; w.remove(); play(s); });
    on(w, '[data-del]', b => { ask = b.dataset.del!; void draw(); });
    on(w, '[data-yes]', async b => { ask = ''; await SaveGames.remove(b.dataset.yes!); void draw(); });
  };
  void draw();
}
