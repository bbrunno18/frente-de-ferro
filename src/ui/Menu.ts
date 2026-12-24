import { voice } from '../audio/Voice';
import { DIFFS, FACTIONS, MAPS, Difficulty, Faction, Kind, MatchOpts, Slot, TEAMS, TEAM_COLORS, ALLIANCE_NAMES, MapSize, Team } from '../config';
import { preloadGround } from '../scenes/groundTex';
import { Storage } from '../systems/Storage';
import { sfx } from '../audio/Sfx';
import { NetSession, NetMsg, MAX_PEERS } from '../systems/Net';
import { MenuScene, thumbUrl } from './MenuScene';
import { insignia, LOCK } from './insignia';
import { music } from '../audio/Music';
import { MISSIONS, Mission, missionOpts, CAMPS, campOf, Camp } from '../campaign/missions';
import { DEMO, DEMO_IDS } from '../demo';
import { tr } from '../i18n';
import { ACH, Achievements } from '../systems/Achievements';
import { LORE, BLAMES } from '../campaign/lore';
import { Rank, esc, rankOf } from '../systems/Rank';
import { openProfile, openRanking } from './Profile';
import { openCheck } from './Check';
import { License } from '../premium/License';
import { isFullFaction } from '../premium/catalogo';
import { openFull, openSaves, canSell } from './Full';
import { SaveGames, type SavedGame } from '../premium/SaveGame';

type Screen = 'home' | 'skirmish';
const DIFF_NAMES = Object.keys(DIFFS) as Difficulty[];
const FACS = Object.keys(FACTIONS) as Faction[];
/** exércitos que este jogador pode usar */
const mine = () => FACS.filter(f => License.full || !isFullFaction(f));
/** mostra o que é pago? Nos apps das lojas o item trancado nem aparece: lá não se pode levar a pessoa a pagar por fora */
const teaser = () => License.full || canSell();
/** nome curto da nação, para caber embaixo do emblema */
const NATION: Record<Faction, string> = { solar: 'EUA', ferro: 'Alemanha', boreal: 'URSS', viboras: 'Japão', uk: 'Reino Unido', italia: 'Itália' };
/** regras que vêm prontas; "Voltar ao padrão" usa isto */
const RULES0 = { players: 2, enemy: 'auto', slotFac: ['auto', 'auto'], alliances: [0, 1, 2, 3], mapSize: 64, startCredits: 2000, gameSpeed: 1, supers: true, fogOn: true } as const;

/**
 * Menu principal. Tela inicial com três caminhos (campanha, escaramuça, online) e, na escaramuça,
 * só três escolhas: mapa, exército e dificuldade. O resto fica em "Mais regras".
 */
export class Menu {
  private el: HTMLElement;
  private body = document.createElement('div');
  private scene = new MenuScene();
  private screen: Screen = 'home';
  private net: NetSession | null = null;
  private camp: Camp = 'solar';

  constructor(private parent: HTMLElement, private onPlay: (o: Omit<MatchOpts, 'onExit'>) => void) {
    this.el = document.createElement('div');
    this.el.id = 'menu';
    this.body.className = 'mm-body';
    this.el.append(this.scene.el, this.body);
    parent.append(this.el);
    this.render();
    this.scene.preload(['online', Storage.data.mapId]);
    // navegadores só liberam áudio após um gesto: o primeiro toque no menu inicia a trilha
    this.el.addEventListener('pointerdown', () => { sfx.unlock(); if (!this.el.classList.contains('hidden')) music.play('menu'); });
    window.addEventListener('keydown', e => this.onKey(e));
    License.on(() => { if (!this.el.querySelector('.full-wrap')) this.render(); });
    void SaveGames.load().then(l => { if (l.length && this.screen === 'home') this.render(); });
    const code = new URLSearchParams(location.search).get('sala');
    if (code) setTimeout(() => this.lobby('join', code), 50);
  }

  show() { this.el.classList.remove('hidden'); this.render(); music.play('menu'); }
  hide() { this.el.classList.add('hidden'); }
  /** botão voltar do aparelho e tecla Esc; devolve false quando já está na tela inicial */
  back(): boolean {
    if (this.el.classList.contains('hidden')) return false;
    const over = [...this.el.querySelectorAll('.audio-modal')].pop();
    if (over) { if (over.classList.contains('lobby')) { this.net?.close(); this.net = null; } over.remove(); this.render(); return true; }
    if (this.screen === 'home') return false;
    this.go('home'); return true;
  }

  private onKey(e: KeyboardEvent) {
    if (this.el.classList.contains('hidden') || (e.target as HTMLElement).matches?.('input, select')) return;
    if (e.key === 'Escape') { if (this.back()) e.preventDefault(); return; }
    if (this.screen !== 'home' || this.el.querySelector('.audio-modal') || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const all = [...this.body.querySelectorAll<HTMLElement>('.mm-item')], i = all.findIndex(x => x.classList.contains('on'));
    all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); e.preventDefault();
  }

  private go(s: Screen) { sfx.click(); this.screen = s; this.render(); (this.body.querySelector(s === 'home' ? '#m-skirmish' : '#m-play') as HTMLElement | null)?.focus({ preventScroll: true }); }
  private render() { if (this.screen === 'home') this.home(); else this.skirmish(); }
  private on(root: ParentNode, sel: string, f: (b: HTMLButtonElement) => void) { root.querySelectorAll<HTMLButtonElement>(sel).forEach(b => b.addEventListener('click', () => { sfx.unlock(); sfx.click(); f(b); })); }

  // ---------- Edição Completa ----------
  /** abre a tela da Edição Completa; `why` diz o que a pessoa tentou usar */
  openFull(why?: string, extra: { error?: string; justBought?: boolean } = {}) {
    if (extra.justBought || extra.error) { this.net?.close(); this.net = null; this.el.querySelectorAll('.audio-modal').forEach(m => m.remove()); } // veio de um link: fecha o que estiver aberto
    openFull(this.el, () => this.render(), { why, ...extra });
  }
  private resume(s: SavedGame) {
    const mission = s.mission ? MISSIONS.find(m => m.id === s.mission) : undefined;
    this.onPlay({ ...s.base, role: 'solo', mission, resume: s });
  }

  // ---------- Tela inicial ----------
  /** próxima missão que o jogador pode jogar agora (null = tudo concluído) */
  private nextMission(): Mission | null {
    const done = (m: Mission) => (Storage.data.campaign[m.id] ?? 0) > 0;
    const lists = DEMO ? [MISSIONS.filter(m => DEMO_IDS.includes(m.id))] : [this.camp, ...CAMPS.map(c => c.id).filter(c => c !== this.camp)].map(c => MISSIONS.filter(m => campOf(m) === c));
    for (const l of lists) { const m = l.find(x => !done(x) && (!x.full || License.full)); if (m) return m; }
    return null;
  }

  private home() {
    const s = Storage.data, me = Rank.me(), next = this.nextMission(), begun = Object.values(s.campaign).some(v => v > 0);
    const item = (id: string, scene: string, t: string, sub: string, on = false) => `<button id="${id}" class="mm-item ${on ? 'on' : ''}" data-scene="${scene}"><b>${t}</b><span>${sub}</span></button>`;
    this.body.innerHTML = `
      <div class="mm-shade"></div>
      <main class="mm-home">
        <button id="m-prof" class="mm-prof">${me ? `${insignia(me.faction)}<span><b translate="no">${esc(me.name)}</b>${me.card || License.full ? `<i>${me.card ? rankOf(me.card.points).name : 'Edição Completa'}</i>` : ''}</span>` : '<span><b>Criar perfil</b></span>'}</button>
        <h1 class="mm-logo"><span>Frente de</span> <span>Ferro</span></h1>
        <nav class="mm-nav">
          ${item('m-camp', 'campanha', next ? (begun ? 'Continuar campanha' : 'Começar campanha') : 'Campanha', next ? `Missão ${next.n}: ${next.title}` : 'Ver todas as missões', true)}
          ${item('m-skirmish', 'planicie', 'Escaramuça', 'Uma batalha rápida contra o computador')}
          ${item('m-online', 'online', 'Jogar online', 'Com até 3 amigos, por convite')}
        </nav>
        <div class="mm-foot">
          ${DEMO ? '' : License.full ? `<button id="m-saves">Partidas salvas${SaveGames.all.length ? ` (${SaveGames.all.length})` : ''}</button>` : canSell() ? '<button id="m-full" class="hot">Edição Completa</button>' : ''}
          ${Rank.on ? '<button id="m-rank">Ranking</button>' : ''}
          <button id="m-ach">Conquistas</button>
          <button id="m-audio">Configurações</button>
        </div>
      </main>`;
    this.scene.set('campanha');
    const items = [...this.body.querySelectorAll<HTMLElement>('.mm-item')];
    // uma opção em destaque por vez: ela pinta a placa e troca o cenário
    const light = (b: HTMLElement) => { if (b.classList.contains('on')) return; items.forEach(x => x.classList.toggle('on', x === b)); this.scene.set(b.dataset.scene === 'planicie' ? s.mapId : b.dataset.scene!); };
    items.forEach(b => { b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') light(b); }); b.addEventListener('focus', () => light(b)); });
    this.on(this.body, '#m-camp', () => this.openCampaign(next ?? undefined));
    this.on(this.body, '#m-skirmish', () => this.go('skirmish'));
    this.on(this.body, '#m-online', () => { this.scene.set('online'); this.lobby('menu'); });
    this.on(this.body, '#m-full', () => this.openFull());
    this.on(this.body, '#m-saves', () => openSaves(this.el, () => this.render(), s => this.resume(s)));
    this.on(this.body, '#m-ach', () => this.openAch());
    this.on(this.body, '#m-audio', () => this.openSettings());
    this.on(this.body, '#m-rank', () => openRanking(this.el, () => this.render()));
    this.on(this.body, '#m-prof', () => openProfile(this.el, () => this.render()));
  }

  // ---------- Escaramuça ----------
  private np() { return Math.max(2, Math.min(4, Storage.data.players || 2)); }
  /** com 2 jogadores são sempre inimigos; com mais, vale a equipe escolhida */
  private ally(i: number) { return this.np() === 2 ? i : Storage.data.alliances?.[i] ?? i; }
  private size(): MapSize { const z = Storage.data.mapSize ?? 64; return (this.np() >= 3 ? Math.max(96, z) : z) as MapSize; }
  private teamsOk() { return new Set(Array.from({ length: this.np() }, (_, i) => this.ally(i))).size >= 2; }

  private skirmish() {
    const s = Storage.data, map = MAPS.find(m => m.id === s.mapId && s.wins >= m.unlockWins && (!m.full || License.full)) ?? MAPS[0];
    if (isFullFaction(s.faction) && !License.full) s.faction = 'solar';
    const F = FACTIONS[s.faction], n = this.np();
    s.mapId = map.id;
    preloadGround(map.id === 'cidade' ? 'city' : map.town ? 'town' : map.biome); // o chão fotográfico já fica pronto antes da partida
    this.scene.set(map.id);
    const need = (k: number) => `Vença ${k} ${k > 1 ? 'escaramuças' : 'escaramuça'} para liberar`;
    this.body.innerHTML = `
      <div class="mm-shade wide"></div>
      <main class="mm-skir">
        <header><button id="m-back" class="mm-back">Voltar</button>
          <h1>${map.name}</h1><p>${map.desc}</p></header>
        <div class="mm-maps" role="group" aria-label="Mapa">${MAPS.filter(m => !m.full || teaser()).map(m => { const lock = s.wins < m.unlockWins, pay = !!m.full && !License.full; return `<button ${pay ? `data-pay="${m.name}"` : `data-map="${m.id}"`} class="${m.id === map.id ? 'on' : ''}${pay ? ' pay' : ''}" title="${tr(m.name + (lock ? `. ${need(m.unlockWins)}` : ''))}" aria-label="${m.name}" ${lock ? 'disabled' : ''}><img src="${thumbUrl(m.id)}" alt="">${lock ? `<span>${LOCK}${m.unlockWins} ${m.unlockWins > 1 ? 'vitórias' : 'vitória'}</span>` : pay ? `<span>${LOCK}</span>` : ''}</button>`; }).join('')}</div>
        <section class="mm-army"><h2>Seu exército</h2>
          <div class="mm-facs">${FACS.filter(f => !isFullFaction(f) || teaser()).map(f => { const pay = isFullFaction(f) && !License.full; return `<button ${pay ? `data-pay="${FACTIONS[f].name}"` : `data-fac="${f}"`} class="${f === s.faction ? 'on' : ''}${pay ? ' pay' : ''}" title="${tr(FACTIONS[f].name)}">${insignia(f)}<span>${NATION[f]}</span>${pay ? LOCK : ''}</button>`; }).join('')}</div>
          <p class="mm-perk"><b>${tr(F.perk).replace(' · ', ', ')}</b> <span>${F.excl.split(' · ')[1]}</span></p></section>
        <section class="mm-diff"><h2>Dificuldade</h2>
          <div class="mm-seg lv">${DIFF_NAMES.map(d => `<button data-diff="${d}" class="${s.difficulty === d ? 'on' : ''}"><b>${DIFFS[d].label}</b><span>${DIFFS[d].sub}</span></button>`).join('')}</div></section>
        <footer><button id="m-play" class="mm-go" ${this.teamsOk() ? '' : 'disabled'}>Jogar</button>
          <button id="m-rules" class="mm-more"><b>Mais regras</b><span>${this.teamsOk() ? `${n === 2 ? '1 contra 1' : `${n} jogadores`}, ${(s.startCredits || 2000).toLocaleString('pt-BR')} créditos` : 'Todos estão na mesma equipe'}</span></button></footer>
      </main>`;
    const set = (sel: string, f: (b: HTMLButtonElement) => void) => this.on(this.body, sel, b => { const k = ['map', 'fac', 'diff'].find(x => b.dataset[x])!, v = b.dataset[k]; f(b); Storage.save(); this.render(); (this.body.querySelector(`[data-${k}="${v}"]`) as HTMLElement | null)?.focus({ preventScroll: true }); });
    this.on(this.body, '[data-pay]', b => this.openFull(`<span>${b.dataset.pay}</span> <span>faz parte da Edição Completa. O jogo grátis continua inteiro, e ela soma tudo isto:</span>`));
    set('[data-map]', b => { s.mapId = b.dataset.map!; });
    set('[data-fac]', b => { s.faction = b.dataset.fac as Faction; });
    set('[data-diff]', b => { s.difficulty = b.dataset.diff as Difficulty; });
    this.on(this.body, '#m-back', () => this.go('home'));
    this.on(this.body, '#m-rules', () => this.openRules());
    this.body.querySelector('#m-play')!.addEventListener('click', () => { sfx.unlock(); sfx.ready(); this.playSkirmish(); });
  }

  private playSkirmish() {
    const s = Storage.data, np = this.np();
    if (!this.teamsOk()) return;
    const rnd = (l: Faction[]) => l[Math.floor(Math.random() * l.length)];
    const enemyFaction = s.enemy === 'auto' || !mine().includes(s.enemy) ? rnd(mine().filter(f => f !== s.faction)) : s.enemy;
    const slots: Slot[] = TEAMS.map(t => t >= np
      ? { active: false, type: 'empty', faction: 'solar', alliance: t }
      : t === 0 ? { active: true, type: 'human', faction: s.faction, alliance: this.ally(0) }
      : { active: true, type: 'ai', difficulty: s.difficulty, alliance: this.ally(t),
          faction: t === 1 ? enemyFaction : (!mine().includes(s.slotFac?.[t - 2] as Faction) ? rnd(mine()) : s.slotFac[t - 2] as Faction) });
    this.onPlay({ difficulty: s.difficulty, faction: s.faction, enemyFaction, mapId: s.mapId, role: 'solo', credits: s.startCredits || 2000, noSuper: s.supers === false, noFog: s.fogOn === false, slots, mapSize: this.size(), full: License.full });
  }

  /** tudo o que quase ninguém muda antes de jogar */
  private openRules() {
    const s = Storage.data, w = document.createElement('div'); w.className = 'audio-modal rules-wrap';
    const draw = () => {
      const n = this.np(), z = this.size(), solo = [0, 1, 2, 3].slice(0, n).every(i => this.ally(i) === i), duo = n === 4 && [0, 1, 0, 1].every((v, i) => this.ally(i) === v);
      const seg = (key: string, cur: unknown, opts: [unknown, string, boolean?][]) => `<div class="mm-seg">${opts.map(([v, l, off]) => `<button data-k="${key}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
      const row = (l: string, c: string) => `<div class="mm-row"><h3>${l}</h3>${c}</div>`;
      const top = w.querySelector('.panel')?.scrollTop ?? 0;
      w.innerHTML = `<div class="panel sheet"><h2>Mais regras</h2>
        ${row('Jogadores', seg('players', n, [[2, '1 contra 1'], [3, '3 jogadores'], [4, '4 jogadores']]))}
        <div class="mm-foes">${Array.from({ length: n - 1 }, (_, k) => { const i = k + 1, cur = i === 1 ? s.enemy : s.slotFac?.[i - 2] ?? 'auto'; return `<label style="--c:${TEAM_COLORS[i].main}"><i></i><span>${n === 2 ? 'Inimigo' : `Computador ${i}`}</span><select data-foe="${i}"><option value="auto">Sorteado</option>${mine().map(f => `<option value="${f}" ${cur === f ? 'selected' : ''}>${FACTIONS[f].name}</option>`).join('')}</select></label>`; }).join('')}</div>
        ${n > 2 ? row('Equipes', seg('team', solo ? 'ffa' : duo ? '2v2' : 'own', [['ffa', 'Cada um por si'], ...(n === 4 ? [['2v2', '2 contra 2'] as [string, string]] : []), ['own', 'Montar']])) : ''}
        ${n > 2 && !solo && !duo ? `<div class="mm-foes">${Array.from({ length: n }, (_, i) => `<div style="--c:${TEAM_COLORS[i].main}"><i></i><span>${i ? `Computador ${i}` : 'Você'}</span><div class="mm-seg small">${ALLIANCE_NAMES.map((a, k) => `<button data-al="${i}:${k}" class="${this.ally(i) === k ? 'on' : ''}">${a}</button>`).join('')}</div></div>`).join('')}<p>${this.teamsOk() ? 'Quem tem a mesma letra luta junto.' : 'Escolha ao menos duas letras diferentes.'}</p></div>` : ''}
        ${row('Tamanho do mapa', seg('mapSize', z, [[64, 'Normal', n > 2], [96, 'Grande'], [128, 'Enorme']]))}
        ${row('Créditos iniciais', seg('startCredits', s.startCredits, [2000, 5000, 10000].map(v => [v, v.toLocaleString('pt-BR')] as [number, string])))}
        ${row('Velocidade', seg('gameSpeed', s.gameSpeed || 1, [[0.75, 'Lenta'], [1, 'Normal'], [1.35, 'Rápida']]))}
        ${row('Apoio de fogo', seg('supers', s.supers !== false, [[true, 'Ligado'], [false, 'Desligado']]))}
        ${row('Névoa de guerra', seg('fogOn', s.fogOn !== false, [[true, 'Ligada'], [false, 'Mapa revelado']]))}
        <div class="btns"><button id="ru-reset">Voltar ao padrão</button><button id="ru-ok" class="go">Pronto</button></div></div>`;
      w.querySelector('.panel')!.scrollTop = top;
      this.on(w, '[data-k]', b => {
        const k = b.dataset.k!, v = b.dataset.v!;
        if (k === 'team') s.alliances = v === 'ffa' ? [0, 1, 2, 3] : v === '2v2' ? [0, 1, 0, 1] : [0, 0, 1, 1];
        else (s as unknown as Record<string, unknown>)[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
        if (k === 'players' && v !== '4' && !this.teamsOk()) s.alliances = [0, 1, 2, 3];
        Storage.save(); draw();
      });
      this.on(w, '[data-al]', b => { const [i, k] = b.dataset.al!.split(':').map(Number); s.alliances = [...(s.alliances ?? [0, 1, 2, 3])]; s.alliances[i] = k; Storage.save(); draw(); });
      w.querySelectorAll<HTMLSelectElement>('[data-foe]').forEach(sel => sel.addEventListener('change', () => { const i = Number(sel.dataset.foe), v = sel.value as 'auto' | Faction; if (i === 1) s.enemy = v; else { s.slotFac = [...(s.slotFac ?? ['auto', 'auto'])]; s.slotFac[i - 2] = v; } sfx.click(); Storage.save(); }));
      this.on(w, '#ru-reset', () => { Object.assign(s, RULES0, { slotFac: [...RULES0.slotFac], alliances: [...RULES0.alliances] }); Storage.save(); draw(); });
      this.on(w, '#ru-ok', () => { w.remove(); this.render(); });
    };
    draw(); this.el.append(w);
  }

  // ---------- Configurações ----------
  private openSettings() {
    const s = Storage.data, w = document.createElement('div'); w.className = 'audio-modal';
    const opt = <T extends string>(list: readonly T[], cur: T, names: Record<T, string>) => list.map(v => `<option value="${v}" ${cur === v ? 'selected' : ''}>${names[v]}</option>`).join('');
    w.innerHTML = `<div class="panel sheet"><h2>Configurações</h2>
      <label class="mm-row"><h3>Volume</h3><input id="m-vol" type="range" min="0" max="100" value="${Math.round(s.volume * 100)}"></label>
      <label class="mm-row"><h3>Música</h3><input id="m-mus" type="range" min="0" max="100" value="${Math.round(s.musicVolume * 100)}"></label>
      <label class="mm-row"><h3>Silenciar tudo</h3><input id="m-mute" type="checkbox" ${s.muted ? 'checked' : ''}></label>
      <label class="mm-row"><h3>Tropas falam</h3><select id="m-tl">${opt(['army', 'mine'] as const, s.troopLang, { army: 'A língua do exército', mine: 'Português' })}</select></label>
      <label class="mm-row"><h3>Gráficos</h3><select id="m-qual">${opt(['auto', 'low', 'med', 'high'] as const, s.quality, { auto: 'Automático', low: 'Baixo (economiza bateria)', med: 'Médio', high: 'Alto' })}</select></label>
      <label class="mm-row"><h3>Idioma</h3><select id="m-lang">${opt(['auto', 'pt', 'en'] as const, s.lang, { auto: 'Automático', pt: 'Português', en: 'English' })}</select></label>
      <details class="mm-credits"><summary>Créditos</summary><p>Tiros: The Free Firearm Sound Library, de Ben Jaszczak (CC0). Outros sons: gravações CC0 do Freesound (FSD50K). Orquestra: VSCO 2 Community Edition (CC0). Texturas e rochas: Poly Haven (CC0). Partículas: Kenney (CC0). Vozes: Kokoro (Apache 2.0), Thorsten-Voice e Dmitri (CC0). Letras: Stardos Stencil e Barlow (OFL).</p></details>
      <div class="btns"><button id="m-test">Testar som</button><button id="m-check">Testar aparelho e conexão</button>${DEMO ? '' : `<button id="m-lic">${License.full ? 'Minha Edição Completa' : 'Ativar um código'}</button>`}<button id="m-close" class="go">Pronto</button></div></div>`;
    const q = <T extends HTMLElement>(sel: string) => w.querySelector(sel) as T;
    q<HTMLInputElement>('#m-vol').addEventListener('input', e => { s.volume = Number((e.target as HTMLInputElement).value) / 100; sfx.setVolume(s.volume); Storage.save(); });
    q<HTMLInputElement>('#m-mus').addEventListener('input', e => { s.musicVolume = Number((e.target as HTMLInputElement).value) / 100; music.setVolume(s.musicVolume); Storage.save(); });
    q<HTMLInputElement>('#m-mute').addEventListener('change', e => { s.muted = (e.target as HTMLInputElement).checked; sfx.setMuted(s.muted); music.setVolume(s.muted ? 0 : s.musicVolume); Storage.save(); });
    q<HTMLSelectElement>('#m-lang').addEventListener('change', e => { s.lang = (e.target as HTMLSelectElement).value as typeof s.lang; Storage.save(); setTimeout(() => location.reload(), 150); });
    q<HTMLSelectElement>('#m-tl').addEventListener('change', e => { s.troopLang = (e.target as HTMLSelectElement).value as typeof s.troopLang; Storage.save(); voice.say('selInf', { faction: s.faction, cat: 'infantry' }); });
    q<HTMLSelectElement>('#m-qual').addEventListener('change', e => { s.quality = (e.target as HTMLSelectElement).value as typeof s.quality; Storage.save(); });
    this.on(w, '#m-test', () => { sfx.shoot('bullet'); setTimeout(() => sfx.shoot('rocket'), 300); setTimeout(() => sfx.boom(1.5), 650); setTimeout(() => voice.say('attack'), 1500); });
    this.on(w, '#m-close', () => w.remove());
    this.on(w, '#m-lic', () => { w.remove(); this.openFull(undefined, License.full ? {} : { error: ' ' }); });
    this.on(w, '#m-check', () => { w.remove(); openCheck(this.el, () => { this.render(); this.openSettings(); }); });
    this.el.append(w);
  }

  // ---------- Campanha ----------
  /** `start`: abre direto no resumo dessa missão; "Ver missões" leva à lista */
  openCampaign(start?: Mission) {
    this.el.querySelector('.camp-wrap')?.remove();
    const s = Storage.data;
    const wrap = document.createElement('div');
    wrap.className = 'audio-modal camp-wrap';
    this.scene.set('campanha');
    if (start) this.camp = campOf(start);
    let camp: Camp = this.camp;
    const poolOf = (c: Camp) => DEMO ? MISSIONS.filter(m => DEMO_IDS.includes(m.id)) : MISSIONS.filter(m => campOf(m) === c);
    let pool = poolOf(camp);
    const paid = (m: Mission) => !!m.full && !License.full;
    const unlocked = (m: Mission) => { const i = pool.indexOf(m); return i === 0 || (s.campaign[pool[i - 1].id] ?? 0) > 0; };
    const close = () => { wrap.remove(); this.render(); };
    const list = () => {
      pool = poolOf(camp);
      const tabs = DEMO ? '' : `<div class="ctabs">${CAMPS.filter(x => !isFullFaction(x.id) || teaser()).map(x => { const n = poolOf(x.id), d = n.filter(m => (s.campaign[m.id] ?? 0) > 0).length; return `<button data-camp="${x.id}" class="${x.id === camp ? 'on' : ''}" style="--c:${FACTIONS[x.id].main}"><i></i>${x.name}${isFullFaction(x.id) && !License.full ? LOCK : `<small>${d}/${n.length}</small>`}</button>`; }).join('')}</div>`;
      wrap.innerHTML = `<div class="panel camp"><h2>Campanha</h2>${tabs}
        <div class="camp-sub">${DEMO ? 'Duas missões para você experimentar.' : isFullFaction(camp) && !License.full ? 'Esta campanha faz parte da Edição Completa.' : 'Termine rápido para ganhar até 3 estrelas.'}</div>
        <div class="mgrid">${pool.map(m => {
          const st = s.campaign[m.id] ?? 0, pay = paid(m), lock = !pay && !unlocked(m);
          return `<button class="mcard ${lock ? 'locked' : ''} ${st ? 'done' : ''}" data-m="${m.id}" ${lock ? 'disabled' : ''}>
            <span class="mn">${lock || pay ? LOCK : m.n}</span><b>${m.title}</b><i>${m.sub}</i><span class="st">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span></button>`;
        }).join('')}</div>
        <div class="btns">${isFullFaction(camp) && !License.full ? '<button id="cp-full" class="go">Conhecer a Edição Completa</button>' : ''}<button id="cp-close">Voltar</button><button id="cp-lore">A origem da guerra</button></div></div>`;
      wrap.querySelectorAll<HTMLButtonElement>('[data-camp]').forEach(b => b.addEventListener('click', () => { sfx.click(); camp = this.camp = b.dataset.camp as Camp; list(); }));
      wrap.querySelector('#cp-full')?.addEventListener('click', () => { sfx.click(); wrap.remove(); this.openFull(); });
      wrap.querySelector('#cp-lore')!.addEventListener('click', () => { sfx.click(); this.openLore(() => list()); });
      wrap.querySelector('#cp-close')!.addEventListener('click', () => { sfx.click(); close(); });
      wrap.querySelectorAll<HTMLButtonElement>('[data-m]').forEach(b => b.addEventListener('click', () => { sfx.click(); const m = MISSIONS.find(x => x.id === b.dataset.m)!; if (paid(m)) { wrap.remove(); this.openFull(`<span>${m.title}</span> <span>faz parte da Edição Completa. O jogo grátis continua inteiro, e ela soma tudo isto:</span>`); } else brief(m); }));
    };
    const brief = (m: Mission) => {
      wrap.innerHTML = `<div class="panel camp brief"><h2>Missão ${m.n}: ${m.title}</h2>
        <div class="camp-sub"><span>${m.sub}</span>, <span>nível ${DIFFS[m.difficulty].label}</span></div>
        <p class="bf">${m.briefing}</p>
        <div class="obj-h">Objetivos</div>
        <ul class="obj">${m.objectives.map(o => `<li>${o.text}</li>`).join('')}</ul>
        <div class="btns"><button id="cp-back">Ver missões</button><button id="cp-go" class="go">Iniciar missão</button></div></div>`;
      wrap.querySelector('#cp-back')!.addEventListener('click', () => { sfx.click(); list(); });
      wrap.querySelector('#cp-go')!.addEventListener('click', () => { sfx.unlock(); sfx.ready(); close(); this.onPlay(missionOpts(m)); });
    };
    if (start) brief(start); else list();
    this.el.append(wrap);
    if (!Storage.data.prologue) this.openLore(() => { /* fica onde estava */ });
  }

  // ---------- Conquistas e recordes ----------
  openAch() {
    this.el.querySelector('.ach-wrap')?.remove();
    const w = document.createElement('div'); w.className = 'audio-modal ach-wrap';
    const st = Storage.data.stats ?? {}, fmt = (v: number) => `${Math.floor(v / 60)}m${String(v % 60).padStart(2, '0')}s`;
    const recs = MAPS.flatMap(m => DIFF_NAMES.map(d => ({ m: m.name, d: DIFFS[d].label, v: st[`best_${m.id}_${d}`] }))).filter(r => r.v);
    w.innerHTML = `<div class="panel camp"><h2>Conquistas</h2>
      <div class="achs">${ACH.filter(a => teaser() || !['camp_uk', 'camp_italia'].includes(a.id)).map(a => { const ok = Achievements.has(a.id), p = a.stat && a.goal ? `${Math.min(a.goal, Achievements.stat(a.stat))}/${a.goal}` : ''; return `<div class="ach ${ok ? 'ok' : ''}"><span>${ok ? '★' : LOCK}</span><b>${a.name}</b><i><span>${a.desc}</span>${p && !ok ? ` <span>${p}</span>` : ''}</i></div>`; }).join('')}</div>
      <h3 class="rec-h">Recordes de vitória</h3>
      <div class="recs">${recs.length ? recs.map(r => `<div><b>${r.m}</b><i>${r.d}</i><span>${fmt(r.v!)}</span></div>`).join('') : '<p>Vença escaramuças para registrar seus melhores tempos.</p>'}</div>
      <div class="btns"><button id="ach-close">Voltar</button></div></div>`;
    w.querySelector('#ach-close')!.addEventListener('click', () => { sfx.click(); w.remove(); this.render(); });
    this.el.append(w);
  }

  // ---------- Prólogo: a origem da guerra ----------
  openLore(done?: () => void) {
    this.el.querySelector('.lore-wrap')?.remove();
    const w = document.createElement('div');
    w.className = 'audio-modal lore-wrap';
    this.el.append(w);
    let i = 0;
    const end = () => { Storage.data.prologue = true; Storage.save(); w.remove(); done?.(); };
    const show = () => {
      if (i >= LORE.length) {
        w.innerHTML = `<div class="panel lore end"><h2>O que a guerra ensinou</h2><ul class="blames">${BLAMES.map(b => `<li>${b}</li>`).join('')}</ul>
          <p class="lore-final">A guerra não começou com um tiro. Começou com cada aviso ignorado.</p>
          <div class="btns"><button id="lo-back">Voltar</button><button id="lo-go" class="go">Entrar na campanha</button></div></div>`;
        w.querySelector('#lo-back')!.addEventListener('click', () => { sfx.click(); i = LORE.length - 1; show(); });
        w.querySelector('#lo-go')!.addEventListener('click', () => { sfx.ready(); end(); });
        return;
      }
      const c = LORE[i];
      w.innerHTML = `<div class="panel lore ${c.mood}"><div class="lore-yr">${c.year}</div><h2>${c.title}</h2><p class="lore-tx">${c.text}</p>
        <div class="lore-dots">${LORE.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
        <div class="btns"><button id="lo-skip">Pular</button><button id="lo-next" class="go">${i === LORE.length - 1 ? 'Terminar' : 'Continuar'}</button></div></div>`;
      w.querySelector('#lo-skip')!.addEventListener('click', () => { sfx.click(); end(); });
      w.querySelector('#lo-next')!.addEventListener('click', () => { sfx.click(); i++; show(); });
    };
    show();
  }

  // ---------- Fim da demo ----------
  openDemoEnd() {
    this.el.querySelector('.demo-end')?.remove();
    const s = Storage.data, w = document.createElement('div');
    w.className = 'audio-modal demo-end';
    const rows = DEMO_IDS.map(id => { const m = MISSIONS.find(x => x.id === id)!; const st = s.campaign[id] ?? 0; return `${m.title}: ${'★'.repeat(st)}${'☆'.repeat(3 - st)}`; });
    const report = `Demo Frente de Ferro — ${rows.join(' | ')} | Tela ${innerWidth}x${innerHeight} | ${navigator.userAgent.includes('Mobile') ? 'celular' : 'computador'}`;
    w.innerHTML = `<div class="panel pay"><div class="pay-gem">🏁</div><h2>Fim da demo</h2>
      <div class="camp-sub">Obrigado por testar o Frente de Ferro!</div>
      <ul class="pay-list">${rows.map(r => `<li>${r}</li>`).join('')}
        <li>O jogo completo terá 8+ missões, apoio de fogo, online 1x1 e novas campanhas.</li></ul>
      <div class="pay-msg">Conte ao Brunno: o que foi divertido? O que travou ou confundiu?</div>
      <div class="btns"><button id="de-copy">Copiar meu resultado</button><button id="de-again">Jogar de novo</button><button id="de-close" class="go">Fechar</button></div></div>`;
    this.el.append(w);
    const copy = w.querySelector('#de-copy') as HTMLElement;
    copy.addEventListener('click', async () => { sfx.click(); try { await navigator.clipboard.writeText(report); copy.textContent = '✔ Copiado! Cole no WhatsApp'; } catch { window.prompt('Copie e envie ao Brunno:', report); } });
    w.querySelector('#de-again')!.addEventListener('click', () => { sfx.click(); for (const id of DEMO_IDS) delete s.campaign[id]; Storage.save(); w.remove(); this.openCampaign(); });
    w.querySelector('#de-close')!.addEventListener('click', () => { sfx.click(); w.remove(); });
  }

  // ---------- Lobby online (host + até 3 amigos) ----------
  private lobby(mode: 'menu' | 'join', code = '') {
    this.net?.close(); this.net = null;
    const s = Storage.data;
    const facs = Object.keys(FACTIONS) as Faction[];
    const wrap = document.createElement('div');
    wrap.className = 'audio-modal lobby';
    wrap.innerHTML = `<div class="panel lob">
      <h2>Jogar online</h2>
      <div id="lb-body"></div>
      <div class="btns"><button id="lb-close">Fechar</button></div></div>`;
    this.el.append(wrap);
    const body = wrap.querySelector('#lb-body') as HTMLElement;
    const close = () => { this.net?.close(); this.net = null; wrap.remove(); };
    (wrap.querySelector('#lb-close') as HTMLElement).onclick = close;

    // estado da sala (o host é a fonte da verdade; o convidado só espelha)
    const emptySlot = (i: number): Slot => ({ active: false, type: 'empty', faction: facs[i % facs.length], alliance: i, difficulty: s.difficulty });
    let slots: Slot[] = TEAMS.map(emptySlot);
    slots[0] = { active: true, type: 'human', faction: s.faction, alliance: 0, name: Rank.me()?.name };
    let mapId = s.mapId, mapSize: MapSize = 64, you: Team = 0, isHost = false;
    let stNote = '';

    /** linhas dos 4 slots; `editable(i)` diz se o jogador local pode mexer em facção/aliança daquele slot */
    const rows = () => slots.map((sl, i) => {
      const mine = i === you, canEdit = isHost ? (sl.type !== 'human' || i === 0) && sl.active : mine;
      const label = !sl.active ? 'Vaga aberta' : sl.type === 'ai' ? `IA ${i}` : sl.name ? `<span translate="no">${esc(sl.name)}</span>` : i === 0 ? 'Anfitrião' : `Amigo ${i}`;
      const fac = canEdit
        ? `<select data-lf="${i}">${facs.map(f => `<option value="${f}" ${sl.faction === f ? 'selected' : ''}>${FACTIONS[f].name}</option>`).join('')}</select>`
        : sl.active ? `<span class="sl-fac">${FACTIONS[sl.faction].name}</span>` : '';
      const als = sl.active ? ALLIANCE_NAMES.map((a, k) => `<button data-la="${i}:${k}" class="chip tiny ${sl.alliance === k ? 'on' : ''}" ${canEdit ? '' : 'disabled'}>${a}</button>`).join('') : '';
      const type = isHost && i > 0 && sl.type !== 'human'
        ? `<button data-lt="${i}" class="chip tiny">${sl.active ? '✖ Remover IA' : '＋ Adicionar IA'}</button>` : '';
      return `<div class="slot-row ${mine ? 'me' : ''}" style="--c:${TEAM_COLORS[i].main}"><i></i><span class="sl-name">${label}${mine ? ' (você)' : ''}</span>${fac}<span class="als">${als}</span>${type}</div>`;
    }).join('');

    const actives = () => slots.filter(x => x.active);
    const valid = () => actives().length >= 2 && new Set(actives().map(x => x.alliance)).size >= 2;
    /** tamanho efetivo: com 3–4 jogadores o mínimo é 96 */
    const lsz = (): MapSize => (actives().length >= 3 ? Math.max(96, mapSize) : mapSize) as MapSize;

    const broadcast = () => {
      const net = this.net; if (!net || !isHost) return;
      for (const pid of net.peerIds()) {
        const t = slots.findIndex(x => x.peerId === pid) as Team;
        if (t >= 0) net.sendTo(pid, { t: 'lobby', slots, you: t, mapId, mapSize: lsz(), full: License.full });
      }
    };

    const bindRoom = () => {
      body.querySelectorAll<HTMLSelectElement>('[data-lf]').forEach(el => el.onchange = () => {
        const i = Number(el.dataset.lf); sfx.click();
        slots[i].faction = el.value as Faction;
        if (isHost) { if (i === 0) { s.faction = slots[0].faction; Storage.save(); } broadcast(); } else this.net?.send({ t: 'pick', faction: slots[i].faction, alliance: slots[i].alliance });
        drawRoom();
      });
      body.querySelectorAll<HTMLButtonElement>('[data-la]').forEach(el => el.onclick = () => {
        const [i, k] = el.dataset.la!.split(':').map(Number); sfx.click();
        slots[i].alliance = k;
        if (isHost) broadcast(); else this.net?.send({ t: 'pick', faction: slots[i].faction, alliance: k });
        drawRoom();
      });
      body.querySelectorAll<HTMLButtonElement>('[data-lt]').forEach(el => el.onclick = () => {
        const i = Number(el.dataset.lt); sfx.click();
        if (slots[i].active) slots[i] = emptySlot(i); else slots[i] = { active: true, type: 'ai', faction: facs[(i + 1) % facs.length], alliance: i, difficulty: s.difficulty };
        broadcast(); drawRoom();
      });
      body.querySelectorAll<HTMLButtonElement>('[data-lmap]').forEach(el => el.onclick = () => { sfx.click(); mapId = el.dataset.lmap!; s.mapId = mapId; Storage.save(); broadcast(); drawRoom(); });
      body.querySelectorAll<HTMLButtonElement>('[data-lsz]').forEach(el => el.onclick = () => { sfx.click(); mapSize = Number(el.dataset.lsz) as MapSize; broadcast(); drawRoom(); });
      (body.querySelector('#lb-start') as HTMLElement | null)?.addEventListener('click', startMatch);
    };

    const drawRoom = () => {
      const net = this.net!;
      const sz = lsz(), szName = sz === 128 ? 'Enorme 128×128' : sz === 96 ? 'Grande 96×96' : 'Normal 64×64';
      const mapName = (MAPS.find(m => m.id === mapId) ?? MAPS[0]).name;
      const link = isHost ? net.inviteLink() : '';
      body.innerHTML = `
        ${isHost ? `<p class="hint">Código da sala</p><div class="code">${net.code}</div>
          <div class="menu-actions"><button id="lb-share" class="big">Enviar convite</button><button id="lb-copy">Copiar link</button></div>` : `<p class="hint">Sala <b>${net.code}</b> · escolha sua facção e aliança.</p>`}
        <div class="slots">${rows()}</div>
        <small class="hint">Mesma letra = aliados. Letras diferentes = inimigos.</small>
        ${isHost ? `<h4>Mapa</h4><div class="chips">${MAPS.map(m => `<button data-lmap="${m.id}" class="chip ${m.id === mapId ? 'on' : ''}" ${Storage.data.wins < m.unlockWins ? 'disabled' : ''}>${m.name}</button>`).join('')}</div>
          <div class="chips"><button data-lsz="64" class="chip ${sz === 64 ? 'on' : ''}" ${actives().length >= 3 ? 'disabled' : ''}>Normal 64×64</button><button data-lsz="96" class="chip ${sz === 96 ? 'on' : ''}">Grande 96×96</button><button data-lsz="128" class="chip ${sz === 128 ? 'on' : ''}">Enorme 128×128</button></div>`
        : `<p class="hint">Mapa: <b>${mapName}</b> · ${szName}</p>`}
        <p class="hint" id="lb-st">${stNote || (isHost ? (valid() ? '✔ Pronto para iniciar.' : '⏳ Aguardando amigos (ou adicione IAs) e pelo menos duas alianças diferentes.') : '⏳ Aguardando o anfitrião iniciar…')}</p>
        ${isHost ? `<div class="menu-actions"><button id="lb-start" class="big go" ${valid() ? '' : 'disabled'}>Iniciar Partida</button></div>` : ''}`;
      if (isHost) {
        (body.querySelector('#lb-copy') as HTMLElement).onclick = async () => {
          try { await navigator.clipboard.writeText(link); (body.querySelector('#lb-st') as HTMLElement).textContent = '✔ Link copiado! Cole no WhatsApp ou onde preferir.'; }
          catch { window.prompt('Copie o link do convite:', link); }
        };
        (body.querySelector('#lb-share') as HTMLElement).onclick = async () => {
          const text = `Venha jogar Frente de Ferro comigo! Código da sala: ${net.code}\n${link}`;
          const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
          if (nav.share) { try { await nav.share({ title: 'Frente de Ferro', text, url: link }); return; } catch { /* cancelado */ } }
          window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
        };
      }
      bindRoom();
    };

    const startMatch = () => {
      const net = this.net; if (!net || !isHost || !valid()) return;
      const size: MapSize = lsz(), mid = Rank.newId();
      for (const pid of net.peerIds()) {
        const t = slots.findIndex(x => x.peerId === pid) as Team;
        if (t >= 0) net.sendTo(pid, { t: 'start', mid, mapId, mapSize: size, slots, you: t, full: License.full });
      }
      wrap.remove(); this.hide();
      this.onPlay({ difficulty: s.difficulty, faction: slots[0].faction, mapId, role: 'host', net, mid, slots, mapSize: size, myTeam: 0, full: License.full });
    };

    const showChoice = () => {
      body.innerHTML = `<p class="hint">${License.full || DEMO ? 'Crie uma sala e convide até 3 amigos, ou entre com o código que recebeu.' : 'Recebeu um convite? Entrar é grátis. Para criar salas e chamar amigos, use a Edição Completa.'}</p>
        <div class="menu-actions"><button id="lb-create" class="big">Criar sala e convidar${License.full ? '' : LOCK}</button><button id="lb-check">Testar minha conexão</button></div>
        <div class="row"><label>Tenho um código</label>
          <div class="join"><input id="lb-code" maxlength="5" placeholder="ABCDE" autocapitalize="characters"><button id="lb-join">Entrar</button></div></div>`;
      (body.querySelector('#lb-create') as HTMLElement).onclick = () => { if (License.full) void createRoom(); else { close(); this.openFull('Criar salas faz parte da Edição Completa. Seus amigos entram de graça pelo seu convite.'); } };
      (body.querySelector('#lb-check') as HTMLElement).onclick = () => { sfx.click(); close(); openCheck(this.el, () => this.lobby('menu')); };
      (body.querySelector('#lb-join') as HTMLElement).onclick = () => joinRoom((body.querySelector('#lb-code') as HTMLInputElement).value);
    };

    const createRoom = async () => {
      const net = new NetSession(); this.net = net; isHost = true; you = 0;
      body.innerHTML = '<p class="hint">Criando sala…</p>';
      try {
        await net.host();
        // quem entra ocupa a primeira vaga livre (ou a de uma IA); quem sai libera a vaga
        net.onPeer = (pid, what) => {
          if (what === 'join') {
            const i = slots.findIndex((x, k) => k > 0 && x.type !== 'human');
            if (i < 0 || net.peerIds().length > MAX_PEERS) return;
            const used = new Set(actives().map(x => x.faction));
            slots[i] = { active: true, type: 'human', peerId: pid, faction: facs.find(f => !used.has(f)) ?? facs[i % facs.length], alliance: i };
          } else {
            const i = slots.findIndex(x => x.peerId === pid);
            if (i > 0) slots[i] = emptySlot(i);
          }
          broadcast(); drawRoom();
        };
        net.onMsg = (m, from) => {
          if (m.t === 'hello') {
            const i = slots.findIndex(x => x.peerId === from);
            if (i > 0 && typeof m.name === 'string') { slots[i].name = m.name.slice(0, 16); broadcast(); drawRoom(); }
          } else if (m.t === 'pick') {
            const i = slots.findIndex(x => x.peerId === from);
            if (i > 0 && facs.includes(m.faction)) { slots[i].faction = m.faction; slots[i].alliance = Math.max(0, Math.min(3, m.alliance | 0)); broadcast(); drawRoom(); }
          }
        };
        net.onStatus = st => { if (st === 'error') { stNote = '⚠ Erro de conexão: ' + net.error; drawRoom(); } };
        drawRoom();
      } catch {
        body.innerHTML = `<p class="hint">⚠ Não foi possível criar a sala (${net.error || 'sem conexão'}).</p><div class="menu-actions"><button id="lb-back">Voltar</button></div>`;
        (body.querySelector('#lb-back') as HTMLElement).onclick = showChoice;
      }
    };

    const joinRoom = async (raw: string) => {
      const c = raw.trim().toUpperCase();
      if (c.length < 4) return;
      const net = new NetSession(); this.net = net; isHost = false;
      body.innerHTML = `<p class="hint">Entrando na sala <b>${c}</b>…</p>`;
      net.onMsg = (m: NetMsg) => {
        if (m.t === 'lobby') { slots = m.slots; you = m.you; mapId = m.mapId; mapSize = m.mapSize; drawRoom(); }
        else if (m.t === 'full') { stNote = ''; body.innerHTML = '<p class="hint">⚠ Sala cheia.</p><div class="menu-actions"><button id="lb-back">Voltar</button></div>'; (body.querySelector('#lb-back') as HTMLElement).onclick = showChoice; }
        else if (m.t === 'start') {
          wrap.remove(); this.hide();
          this.onPlay({ difficulty: s.difficulty, faction: m.slots[m.you].faction, mapId: m.mapId, role: 'guest', net, mid: m.mid, slots: m.slots, mapSize: m.mapSize, myTeam: m.you, full: m.full });
        } else if (m.t === 'bye') { stNote = '⚠ O anfitrião fechou a sala.'; drawRoom(); }
      };
      try {
        await net.join(c);
        if (Rank.me()) net.send({ t: 'hello', name: Rank.me()!.name });
        body.innerHTML = '<p class="hint">✔ Conectado! Carregando a sala…</p>';
      } catch {
        body.innerHTML = `<p class="hint">⚠ ${net.error}</p><div class="menu-actions"><button id="lb-back">Voltar</button></div>`;
        (body.querySelector('#lb-back') as HTMLElement).onclick = showChoice;
      }
    };

    if (mode === 'join' && code) joinRoom(code); else showChoice();
  }
}

