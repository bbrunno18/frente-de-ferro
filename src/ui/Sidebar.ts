import { tr } from '../i18n';
import { DEFS, Kind, STRUCTURES, INFANTRY, VEHICLES, AIRCRAFT, Category, FACTIONS, Team, AIR_SLOTS } from '../config';
import { icon } from './sprites';
import { Minimap } from './Minimap';
import { tooltip } from './Tooltip';
import { glyph } from './glyphs';
import type { World } from '../systems/World';

export interface SidebarHandlers {
  onItem(kind: Kind): void;
  onCancel(kind: Kind): void;
  onNav(wx: number, wy: number): void;
  onToggleBox(): boolean;
  onSelectAll(): void;
  onClear(): void;
  onAMove(): boolean;
  onSell(): void;
  onStop(): void;
  onRepair(): void;
  onRally(): boolean;
  onSuper(): boolean;
  onPatrol(): boolean;
  onHold(): void;
  onUnload(): void;
  onMenu(): void;
}

interface ItemRef {
  kind: Kind; el: HTMLButtonElement; shade: HTMLDivElement; tag: HTMLSpanElement; badge: HTMLSpanElement; x: HTMLSpanElement;
}
type TabId = 'structure' | 'infantry' | 'vehicle' | 'air';
const TABS: { id: TabId; label: string; ico: string; kinds: Kind[] }[] = [
  { id: 'structure', label: 'Base', ico: "<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='M3 21V11l5 3v-3l5 3v-3l5 3V4h3v17z'/><path d='M6 17h2v2H6zm5 0h2v2h-2zm5 0h2v2h-2z' fill='#1b1c17'/></svg>", kinds: STRUCTURES },
  { id: 'infantry', label: 'Infantaria', ico: "<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='M4.5 13.5C4 7.5 7.4 4 12 4s8 3.500 7.500 9.500l1.500 1.300v1.200H3v-1.200z'/><path d='M7 17h10l-1.500 4h-7z' opacity='.75'/></svg>", kinds: INFANTRY },
  { id: 'vehicle', label: 'Veículos', ico: "<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='M8 8h7l1.500 3H22v1.600h-5.500V14H6v-3z'/><path d='M3 14.500h17.500a3 3 0 0 1 0 6h-17a3 3 0 0 1 0-6z'/><path d='M6 16.300a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400zm6 0a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400zm6 0a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400z' fill='#1b1c17'/></svg>", kinds: VEHICLES },
  { id: 'air', label: 'Aéreo', ico: "<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='M12 1.500c.9 0 1.400 1.600 1.500 3.500L22 9.500v2.600l-8.600-1.300-.5 6 3 2.200V21L12 20l-3.900 1v-2l3-2.200-.5-6L2 12.100V9.500L10.500 5c.1-1.900.6-3.500 1.500-3.500z'/><path d='M7.500 1.600h9v1h-9z' opacity='.7'/></svg>", kinds: AIRCRAFT },
];

const stat = (k: string, v: string) => `<div class="ts"><span>${k}</span><b>${v}</b></div>`;
export function describe(kind: Kind): string {
  const d = DEFS[kind];
  const rows: string[] = [];
  rows.push(stat('Custo', String(d.cost)));
  rows.push(stat('Vida', String(d.hp)));
  if (kind === 'helipad') rows.push(stat('Vagas', `${AIR_SLOTS.base} aeronaves (+${AIR_SLOTS.perLevel} por evolução)`));
  if (d.damage > 0) {
    rows.push(stat('Dano', `${d.damage}${d.splash ? ' (área)' : ''}`));
    rows.push(stat('Alcance', `${d.range} tiles`));
    rows.push(stat('Alvos', d.targets === 'air' ? 'só aéreos' : d.targets === 'ground' ? 'só terrestres' : 'terra e ar'));
  }
  if (d.damage > 0) {
    const N: Record<string, string> = { inf: 'Infantaria', veh: 'Veículos', bld: 'Construções', air: 'Aéreos' };
    const ok = (Object.keys(d.vs) as (keyof typeof d.vs)[]).filter(k => d.vs[k] >= 1.2 && (k !== 'air' || d.targets !== 'ground')).map(k => N[k]);
    const bad = (Object.keys(d.vs) as (keyof typeof d.vs)[]).filter(k => d.vs[k] <= 0.5 && (k !== 'air' || d.targets !== 'ground')).map(k => N[k]);
    if (ok.length) rows.push(`<div class="tg">▲ Forte contra: ${ok.join(', ')}</div>`);
    if (bad.length) rows.push(`<div class="tb">▼ Fraco contra: ${bad.join(', ')}</div>`);
  }
  if (!d.building) rows.push(stat('Velocidade', `${Math.round(d.speed)}`));
  if (d.power) rows.push(stat('Energia', `${d.power > 0 ? '+' : ''}${d.power}`));
  return `<div class="tn">${d.name}</div><div class="td">${d.desc}</div>${rows.join('')}`;
}

export class Sidebar {
  private credits!: HTMLElement;
  private powerFill!: HTMLElement;
  private powerText!: HTMLElement;
  private items: ItemRef[] = [];
  private tabBtns = new Map<TabId, HTMLButtonElement>();
  private lists = new Map<TabId, HTMLElement>();
  private shownCr = 0;
  private fab!: HTMLElement;
  private selectionSummary!: HTMLElement;
  minimap: Minimap;

  constructor(private root: HTMLElement, private world: World, private me: Team, private h: SidebarHandlers) {
    root.innerHTML = '';
    const f = world.teams[me].faction, P = FACTIONS[f];
    root.style.setProperty('--fac', P.main);
    root.style.setProperty('--fac2', P.accent);
    root.innerHTML = `
      <div class="sb-top">
        <div class="credits" title="Créditos">${glyph('oil')}<span id="sb-cr">0</span></div>
        <button id="sb-menu" class="mini" title="Pausa">${glyph('menu')}</button>
      </div>
      <div class="radar-row"><div class="radar-slot"></div></div>
      <div class="power-row"><div class="power-text" id="sb-pt"></div><div class="power" title="Energia"><div class="power-fill" id="sb-pf"></div></div></div>
      <div class="selection-summary" id="sb-sel">Nenhuma unidade selecionada</div>
      <div class="tabs"></div>
      <div class="lists"></div>
      <div class="actions">
        <button id="sb-box" title="Caixa de seleção">${glyph('box')}<i>Caixa</i></button>
        <button id="sb-all" title="Selecionar todo o exército">${glyph('army')}<i>Exército</i></button>
        <button id="sb-amove" title="Atacar-mover: toque no destino">${glyph('attack')}<i>Atacar</i></button>
        <button id="sb-stop" title="Parar">${glyph('stop')}<i>Parar</i></button>
        <button id="sb-sell" title="Vender construção selecionada (50%)">${glyph('sell')}<i>Vender</i></button>
        <button id="sb-rep" title="Reparar construção selecionada (custa 12% do valor)">${glyph('repair')}<i>Reparar</i></button>
        <button id="sb-rally" title="Ponto de reunião: novas tropas vão para lá">${glyph('rally')}<i>Reunião</i></button>
        <button id="sb-patrol" title="Patrulhar: toque no destino, as tropas vão e voltam atacando">${glyph('patrol')}<i>Patrulha</i></button>
        <button id="sb-hold" title="Guardar posição: não persegue, só atira no que chega perto">${glyph('hold')}<i>Guardar</i></button>
        <button id="sb-unload" title="Descer: desembarca os soldados do transporte selecionado">${glyph('unload')}<i>Descer</i></button>
        <button id="sb-sp" class="sp" title="Apoio de fogo (exige Central de Radar)">${glyph(FACTIONS[f].power)}<i>${FACTIONS[f].power === 'pulse' ? 'Bombardeio' : 'Barragem'}</i></button>
      </div>`;
    this.credits = root.querySelector('#sb-cr')!;
    this.powerFill = root.querySelector('#sb-pf')!;
    this.powerText = root.querySelector('#sb-pt')!;
    this.selectionSummary = root.querySelector('#sb-sel')!;
    this.minimap = new Minimap(world, me, h.onNav);
    root.querySelector('.radar-slot')!.append(this.minimap.canvas);
    root.querySelector('#sb-menu')!.addEventListener('click', () => h.onMenu());
    const box = root.querySelector('#sb-box') as HTMLButtonElement;
    box.addEventListener('click', () => { box.classList.toggle('on', h.onToggleBox()); });
    root.querySelector('#sb-all')!.addEventListener('click', () => h.onSelectAll());
    const am = root.querySelector('#sb-amove') as HTMLButtonElement;
    am.addEventListener('click', () => { am.classList.toggle('on', h.onAMove()); });
    root.querySelector('#sb-stop')!.addEventListener('click', () => h.onStop());
    root.querySelector('#sb-sell')!.addEventListener('click', () => h.onSell());
    root.querySelector('#sb-rep')!.addEventListener('click', () => h.onRepair());
    const ra = root.querySelector('#sb-rally') as HTMLButtonElement;
    ra.addEventListener('click', () => { ra.classList.toggle('on', h.onRally()); });
    const pat = root.querySelector('#sb-patrol') as HTMLButtonElement;
    pat.addEventListener('click', () => { pat.classList.toggle('on', h.onPatrol()); });
    root.querySelector('#sb-hold')!.addEventListener('click', () => h.onHold());
    root.querySelector('#sb-unload')!.addEventListener('click', () => h.onUnload());
    const spb = root.querySelector('#sb-sp') as HTMLButtonElement;
    spb.addEventListener('click', () => { spb.classList.toggle('on', h.onSuper()); });

    // Atalhos de comando: saem da barra e viram botões pequenos sobre o mapa, que só aparecem quando fazem sentido
    this.fab = root.querySelector('.actions') as HTMLElement;
    this.fab.classList.add('fab');
    (document.getElementById('game') ?? document.body).append(this.fab);
    const tabsEl = root.querySelector('.tabs')!, listsEl = root.querySelector('.lists')!;
    for (const t of TABS) {
      const b = document.createElement('button');
      b.innerHTML = `<span>${t.ico}</span><i>${t.label}</i>`; b.title = t.label;
      b.addEventListener('click', () => this.setTab(t.id));
      tabsEl.append(b); this.tabBtns.set(t.id, b);
      const list = document.createElement('div'); list.className = 'items';
      listsEl.append(list); this.lists.set(t.id, list);
      for (const kind of t.kinds) {
        const d = DEFS[kind];
        if ((d.full && !world.full) || (d.only && d.only !== f)) continue;
        const el = document.createElement('button');
        el.className = 'item';
        const ic = icon(kind, f, 76, 56); ic.className = 'icon';
        el.append(ic);
        const shade = document.createElement('div'); shade.className = 'shade'; el.append(shade);
        const tag = document.createElement('span'); tag.className = 'tag'; el.append(tag);
        const badge = document.createElement('span'); badge.className = 'badge'; el.append(badge);
        const x = document.createElement('span'); x.className = 'cancel'; x.innerHTML = glyph('close'); el.append(x);
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d.name; el.append(nm);
        const cost = document.createElement('span'); cost.className = 'cost'; cost.textContent = String(d.cost); el.append(cost);
        el.addEventListener('click', () => h.onItem(kind));
        x.addEventListener('click', ev => { ev.stopPropagation(); h.onCancel(kind); });
        el.addEventListener('pointerenter', ev => {
          if (ev.pointerType === 'touch') return;
          const miss = d.req.filter(r => !world.hasBuilding(me, r)).map(r => DEFS[r].name);
          const r = el.getBoundingClientRect();
          tooltip.show(describe(kind) + (miss.length ? `<div class="tr">Requer: ${miss.join(', ')}</div>` : ''), r.left, r.top + r.height / 2, 'left');
        });
        el.addEventListener('pointerleave', () => tooltip.hide());
        list.append(el);
        this.items.push({ kind, el, shade, tag, badge, x });
      }
    }
    this.setTab('structure');
  }

  private setTab(id: TabId) {
    for (const [k, b] of this.tabBtns) b.classList.toggle('active', k === id);
    for (const [k, l] of this.lists) l.classList.toggle('hidden', k !== id);
  }

  /** Faz pulsar o item (e a aba) indicado — usado no tutorial. */
  highlight(kind: Kind | null) {
    for (const it of this.items) it.el.classList.toggle('hl', it.kind === kind);
    TABS.forEach(t => this.tabBtns.get(t.id)?.classList.toggle('hl', !!kind && t.kinds.includes(kind)));
  }
  setMode(rally: boolean, sp: boolean, patrol = false) { this.fab.querySelector('#sb-rally')?.classList.toggle('on', rally); this.fab.querySelector('#sb-sp')?.classList.toggle('on', sp); this.fab.querySelector('#sb-patrol')?.classList.toggle('on', patrol); }
  setAMove(on: boolean) { this.fab.querySelector('#sb-amove')?.classList.toggle('on', on); }

  /** Leitura rápida da força selecionada, sem depender do cartão sobre o mapa. */
  setSelectionSummary(items: { name: string; count: number; order: string }[]) {
    if (!items.length) { this.selectionSummary.textContent = tr('Nenhuma unidade selecionada'); this.selectionSummary.classList.remove('active'); return; }
    const groups = items.slice(0, 3).map(i => `${i.count}× ${tr(i.name)}`).join(' · ');
    const more = items.length > 3 ? ` +${items.length - 3}` : '';
    const order = items.find(i => i.order)?.order || 'Pronta';
    this.selectionSummary.innerHTML = `<b>${groups}${more}</b><span>${tr(order)}</span>`;
    this.selectionSummary.classList.add('active');
  }

  /** Mostra só os atalhos úteis para o que está selecionado. */
  setContext(c: { units: number; buildings: number; producer: boolean; transport: boolean }) {
    const show = (id: string, on: boolean) => this.fab.querySelector('#sb-' + id)?.classList.toggle('gone', !on);
    show('all', c.units === 0); show('amove', c.units > 0); show('stop', c.units > 0); show('patrol', c.units > 0); show('hold', c.units > 0);
    show('sell', false); show('rep', false); /* vender e reparar ficam no cartão da seleção */ show('rally', c.producer); show('unload', c.transport);
  }

  update(cam: { x: number; y: number; w: number; h: number }) {
    const w = this.world, t = w.teams[this.me];
    this.shownCr += (t.credits - this.shownCr) * 0.35;
    if (Math.abs(t.credits - this.shownCr) < 1) this.shownCr = t.credits;
    this.credits.textContent = String(Math.floor(this.shownCr));
    this.powerFill.style.width = `${Math.min(100, (t.usage / Math.max(1, t.power)) * 100)}%`; // quanto da energia já está em uso
    this.powerFill.classList.toggle('low', t.low);
    const pw = `${t.usage}/${t.power}`; if (this.powerText.dataset.v !== pw) { this.powerText.dataset.v = pw; this.powerText.innerHTML = `<span>${t.low ? 'Falta energia' : 'Energia'}</span> <b>${t.usage}/${t.power}</b>`; }
    this.powerText.classList.toggle('low', t.low);
    const spb = this.fab.querySelector('#sb-sp') as HTMLElement | null;
    if (spb) {
      const hasRadar = w.hasBuilding(this.me, 'radar'), i = spb.querySelector('i')!;
      const txt = !hasRadar ? 'Radar' : t.sp > 0 ? `${Math.ceil(t.sp)}s` : tr(FACTIONS[t.faction].power === 'pulse' ? 'Bombardeio' : 'Barragem');
      if (i.textContent !== txt) i.textContent = txt;
      spb.classList.toggle('ready', hasRadar && t.sp <= 0);
      spb.classList.toggle('off', !hasRadar || t.sp > 0); spb.classList.toggle('gone', !hasRadar); // só aparece com Central de Radar
    }
    const air = w.airSlots(this.me);
    for (const it of this.items) {
      const d = DEFS[it.kind];
      const cat: Category = d.category;
      const q = t.queues[cat];
      const head = q[0];
      const avail = w.canBuild(this.me, it.kind);
      const mine = q.filter(i => i.kind === it.kind).length;
      const active = head && head.kind === it.kind;
      const ready = d.building && active && head.progress >= 1;
      it.el.classList.toggle('locked', !avail);
      it.el.classList.toggle('poor', avail && t.credits < d.cost);
      it.el.classList.toggle('busy', d.building && !d.line && !!head && !active);
      it.el.classList.toggle('ready', !!ready);
      it.shade.style.height = active && !ready ? `${(1 - head.progress) * 100}%` : '0%';
      const full = cat === 'air' && avail && air.used >= air.max;
      if (full) it.el.classList.add('poor');
      const tg = ready ? 'Pronto' : active ? `${Math.floor(head.progress * 100)}%` : !avail ? 'lock' : cat === 'air' ? `${air.used}/${air.max}` : '';
      if (it.tag.dataset.v !== tg) { it.tag.dataset.v = tg; if (tg === 'lock') it.tag.innerHTML = glyph('lock'); else it.tag.textContent = tg; }
      it.badge.textContent = !d.building && mine > 0 ? String(mine) : '';
      it.x.style.display = mine > 0 ? 'block' : 'none';
    }
    this.minimap.draw(cam);
  }

  destroy() { tooltip.hide(); this.fab?.remove(); this.root.innerHTML = ''; }
}
