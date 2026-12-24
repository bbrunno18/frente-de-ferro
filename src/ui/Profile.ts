import { FACTIONS, Faction } from '../config';
import { sfx } from '../audio/Sfx';
import { Storage } from '../systems/Storage';
import { Rank, rankOf, esc, Card, Row, Board } from '../systems/Rank';
import { currentLang } from '../i18n';
import { insignia } from './insignia';
import { License } from '../premium/License';
import { isFullFaction } from '../premium/catalogo';

const FACS = Object.keys(FACTIONS) as Faction[];
const mine = () => FACS.filter(f => License.full || !isFullFaction(f));
const num = (n: number) => n.toLocaleString(currentLang() === 'en' ? 'en-US' : 'pt-BR');
const hours = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${num(Math.round(s / 360) / 10)} h`);
const nm = (s: string) => `<span translate="no">${esc(s)}</span>`;

function modal(host: HTMLElement, cls: string) {
  host.querySelector('.' + cls)?.remove();
  const w = document.createElement('div'); w.className = `audio-modal ${cls}`; host.append(w); return w;
}
const on = (w: HTMLElement, sel: string, f: (b: HTMLElement) => void) => w.querySelectorAll<HTMLElement>(sel).forEach(b => b.addEventListener('click', () => { sfx.click(); f(b); }));

/** quadro de números do perfil: do servidor quando existe, senão do aparelho */
function stats(c?: Card) {
  const s = Storage.data, done = Object.values(s.campaign).filter(v => v > 0).length;
  const rows: [string, string][] = c
    ? [['Vitórias', num(c.wins)], ['Derrotas', num(c.losses)], ['Vitórias online', num(c.onlineWins)], ['Missões', num(c.missions)], ['Abates', num(c.kills)], ['Tempo de jogo', hours(c.secs)]]
    : [['Vitórias', num(s.wins)], ['Derrotas', num(s.losses)], ['Missões', num(done)], ['Abates', num(s.stats?.kills ?? 0)]];
  return `<dl class="pf-stats">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}
const head = (name: string, f: Faction, c?: Card) => {
  const r = c && rankOf(c.points);
  return `<div class="pf-head">${insignia(f)}<div><h2>${nm(name)}</h2>${r ? `<p><b>${r.name}</b>, <span>${num(c.points)} pontos</span>${c.pos ? `, <span>${num(c.pos)}º lugar</span>` : ''}</p>
    ${r.next ? `<div class="pf-bar"><i style="width:${Math.round(r.part * 100)}%"></i></div><small>Faltam ${num(r.left)} pontos para ${r.next}</small>` : ''}` : ''}</div></div>`;
};

/** criar, ver e editar o próprio perfil */
export function openProfile(host: HTMLElement, done: () => void) {
  const w = modal(host, 'prof-wrap'), p = Rank.me();
  let fac: Faction = p?.faction ?? Storage.data.faction;
  const close = () => { w.remove(); done(); };
  const view = () => {
    const me = Rank.me()!;
    w.innerHTML = `<div class="panel sheet">${head(me.name, me.faction, me.card)}${stats(me.card)}
      <div class="btns"><button id="pf-ok" class="go">Pronto</button><button id="pf-edit">Editar</button>${Rank.on ? '<button id="pf-rank">Ver ranking</button>' : ''}</div></div>`;
    on(w, '#pf-ok', close); on(w, '#pf-edit', edit); on(w, '#pf-rank', () => { w.remove(); openRanking(host, done); });
  };
  const edit = () => {
    const me = Rank.me();
    w.innerHTML = `<form class="panel sheet"><h2>${me ? 'Editar perfil' : 'Criar perfil'}</h2>
      ${me ? '' : `<p class="hint">${Rank.on ? 'Seu nome aparece no ranking e para os amigos nas partidas online.' : 'Seu nome aparece para os amigos nas partidas online.'}</p>`}
      <label class="mm-row"><h3>Nome</h3><input id="pf-name" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(me?.name ?? '')}"></label>
      <div class="mm-row"><h3>Emblema</h3><div class="mm-facs">${mine().map(f => `<button type="button" data-f="${f}" class="${f === fac ? 'on' : ''}" title="${FACTIONS[f].name}">${insignia(f)}</button>`).join('')}</div></div>
      <p class="pf-msg" role="alert"></p>
      ${me ? '<button type="button" id="pf-del" class="pf-link">Excluir perfil</button>' : ''}
      <div class="btns"><button type="submit" class="go">${me ? 'Salvar' : 'Criar perfil'}</button><button type="button" id="pf-no">Voltar</button></div></form>`;
    const inp = w.querySelector('#pf-name') as HTMLInputElement, msg = w.querySelector('.pf-msg') as HTMLElement;
    on(w, '[data-f]', b => { fac = b.dataset.f as Faction; w.querySelectorAll<HTMLElement>('[data-f]').forEach(x => x.classList.toggle('on', x === b)); });
    on(w, '#pf-no', () => (Rank.me() ? view() : close()));
    on(w, '#pf-del', del);
    w.querySelector('form')!.addEventListener('submit', async e => {
      e.preventDefault(); sfx.click(); msg.textContent = 'Salvando…';
      const err = await Rank.save(inp.value, fac);
      if (err) { msg.textContent = err; inp.focus(); } else { sfx.ready(); view(); }
    });
    inp.addEventListener('input', () => { msg.textContent = ''; });
    if (!me && matchMedia('(pointer: fine)').matches) inp.focus();
  };
  const del = () => {
    w.innerHTML = `<div class="panel sheet"><h2>Excluir perfil?</h2><p class="hint">Seu nome, seus pontos e suas partidas saem do ranking para sempre. O progresso da campanha continua neste aparelho.</p><p class="pf-msg" role="alert"></p>
      <div class="btns"><button id="pf-keep" class="go">Manter perfil</button><button id="pf-yes">Excluir perfil</button></div></div>`;
    on(w, '#pf-keep', view);
    on(w, '#pf-yes', async () => { if (await Rank.remove()) close(); else w.querySelector('.pf-msg')!.textContent = 'Sem conexão com o ranking. Tente de novo.'; });
  };
  if (p) view(); else edit();
}

/** ranking da semana e geral; toque num jogador para ver o perfil dele */
export function openRanking(host: HTMLElement, done: () => void) {
  const w = modal(host, 'rank-wrap');
  let week = true, last: Board | null = null;
  const row = (r: Row) => `<li><button data-p="${r.id}" class="${r.me ? 'me' : ''}"><b>${num(r.pos)}</b>${insignia(r.faction)}<span class="rk-n">${nm(r.name)}<small>${rankOf(r.total).name}</small></span><span class="rk-w">${r.wins} V, ${r.losses} D</span><strong>${num(r.points)}</strong></button></li>`;
  const draw = (body: string) => {
    w.innerHTML = `<div class="panel sheet rank"><h2>Ranking</h2>
      <div class="mm-seg"><button data-w="1" class="${week ? 'on' : ''}">Esta semana</button><button data-w="0" class="${week ? '' : 'on'}">Geral</button></div>
      ${body}<div class="btns"><button id="rk-close" class="go">Voltar</button><button id="rk-me">${Rank.me()?.registered ? 'Meu perfil' : 'Criar perfil'}</button></div></div>`;
    on(w, '[data-w]', b => { week = b.dataset.w === '1'; void load(); });
    on(w, '#rk-close', () => { w.remove(); done(); });
    on(w, '#rk-me', () => { w.remove(); openProfile(host, () => openRanking(host, done)); });
    on(w, '#rk-again', () => void load());
    on(w, '[data-p]', b => void player(b.dataset.p!));
  };
  const list = (b: Board) => {
    if (!b.top.length) return `<p class="hint rk-empty">${week ? 'Ninguém pontuou esta semana ainda. Vença uma escaramuça e fique em primeiro.' : 'O ranking ainda está vazio. Vença uma escaramuça e fique em primeiro.'}</p>`;
    const out = b.me && !b.top.some(r => r.me);
    return `<ol class="rk">${b.top.map(row).join('')}</ol>${out ? `<ol class="rk mine">${row(b.me!)}</ol>` : ''}`;
  };
  const load = async () => {
    const mine = week; draw('<p class="hint rk-empty">Carregando…</p>');
    try { await Rank.flush(); const b = await Rank.board(week); if (mine !== week || !w.isConnected) return; last = b; draw(list(b)); }
    catch { if (w.isConnected) draw('<p class="hint rk-empty">Sem conexão com o ranking.</p><button id="rk-again" class="pf-link">Tentar de novo</button>'); }
  };
  const player = async (id: string) => {
    const c = await Rank.player(id).catch(() => null); if (!c) return;
    const mine = Rank.me()?.card?.id === id;
    w.innerHTML = `<div class="panel sheet">${head(c.name, c.faction, c)}${stats(c)}
      ${!mine && Rank.me()?.registered ? '<button id="rk-rep" class="pf-link">Denunciar nome ofensivo</button>' : ''}
      <div class="btns"><button id="rk-back" class="go">Voltar ao ranking</button></div></div>`;
    on(w, '#rk-back', () => (last ? draw(list(last)) : void load()));
    on(w, '#rk-rep', async b => { await Rank.report(id).catch(() => undefined); b.replaceWith(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Denúncia enviada. Obrigado.' })); });
  };
  void load();
}
