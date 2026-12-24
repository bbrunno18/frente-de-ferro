import type { Waypoint } from '../systems/Squad';
import { DEFS, Def, Kind, Team, Faction, FACTIONS, VET_KILLS } from '../config';

export type Order =
  | { t: 'idle' }
  | { t: 'move'; x: number; y: number }
  | { t: 'amove'; x: number; y: number }
  | { t: 'attack'; target: Entity }
  | { t: 'patrol'; x: number; y: number; ox: number; oy: number }
  | { t: 'hold' }
  | { t: 'capture'; target: Entity }
  | { t: 'board'; target: Entity };

export interface Rider { k: Kind; hp: number; kills: number; tech: number; vet: number }

export type HState = 'idle' | 'seek' | 'toCrystal' | 'harvest' | 'toRef' | 'unload';

export class Entity {
  static next = 1;
  id = Entity.next++;
  def: Def;
  alive = true;
  hp = 1;
  maxHp = 1;
  speed = 0;     // px/s
  range = 0;     // tiles
  sight = 0;     // tiles
  dmgMul = 1;
  tech = 1;      // evolução paga (1..3)
  vet = 1;       // veterania por abates (1..3)
  kills = 0;
  angle = 0;
  tx = 0; ty = 0;
  path: { x: number; y: number }[] = [];
  needPath = false;
  order: Order = { t: 'idle' };
  auto: Entity | null = null;
  cooldown = 0;
  scan = Math.random() * 0.3;
  /** anti-engarrafamento: posição há um segundo e tempo restante atravessando os colegas (World.separate) */
  jamX = 0; jamY = 0; ghost = 0;
  repath = 0;
  cargo = 0;
  // ---- pelotão (systems/Squad.ts) ----
  squad = 0;
  /** destinos encadeados com Shift */
  queue: Waypoint[] = [];
  /** lugar que a tropa defende e para onde volta depois de revidar */
  post: { x: number; y: number } | null = null;
  chase: Entity | null = null;
  calmT = 0;
  /** ninguém atira nela por conta própria, só com ordem direta (alvos de captura e hospitais das missões) */
  spare = false;
  /** soldados dentro de um transporte */
  riders: Rider[] = [];
  hs: HState = 'idle';
  hTile = -1;
  bad = new Map<number, number>();
  // ---- tática da infantaria (systems/Tactics.ts) ----
  /** 0 em pé · 1 agachado no abrigo · 2 deitado */
  posture = 0;
  /** segundos restantes deitado depois de mergulhar contra uma explosão */
  proneTime = 0;
  get proneT() { return this.proneTime; }
  set proneT(v: number) { this.proneTime = v; }
  /** ferido no chão, sangrando: não age até ser socorrido */
  wounded = false;
  bleed = 0;
  /** id de quem está arrastando este ferido (0 = ninguém) */
  dragBy = 0;
  /** id do ferido que este soldado está socorrendo (0 = nenhum) */
  rescue = 0;
  dragging = false;
  dragT = 0;
  /** correndo para um abrigo durante o combate */
  seekCover = false;
  coverRun = 0;
  lastFrom: Team = 0;
  lastOwner: Entity | null = null;
  // alvo de interpolação (cliente online)
  nx = 0; ny = 0; na = 0;

  constructor(public kind: Kind, public team: Team, public x: number, public y: number, public faction: Faction) {
    this.def = DEFS[kind];
    this.nx = x; this.ny = y;
    this.recalc(false);
  }

  get building(): boolean { return this.def.building; }
  get radius(): number { return this.def.building ? Math.max(this.def.w, this.def.h) * 16 : this.def.radius; }
  get level(): number { return this.tech; }

  /** Recalcula atributos a partir de facção + evolução (tech) + veterania (vet). */
  recalc(keepRatio = true) {
    const f = FACTIONS[this.faction], d = this.def;
    const tier = 1 + 0.25 * (this.tech - 1) + 0.25 * (this.vet - 1);
    const inf = d.category === 'infantry';
    const base = d.hp * (inf ? 1 : f.hpMul);
    const max = Math.round(base * tier);
    this.hp = keepRatio && this.maxHp > 0 ? (this.hp / this.maxHp) * max : max;
    this.maxHp = max;
    this.speed = d.speed * f.speedMul * (1 + 0.05 * (this.tech - 1));
    this.range = d.range * (inf && d.kind !== 'rocket' ? 1 : d.building ? 1 : f.rangeMul) * (1 + 0.04 * (this.tech + this.vet - 2));
    this.dmgMul = 1 + 0.2 * (this.tech - 1) + 0.2 * (this.vet - 1);
    this.sight = d.sight * (d.kind === 'radar' ? 1 + 0.15 * (this.tech - 1) : 1);
  }

  vetFromKills(): number {
    let v = 1;
    for (let i = 1; i < VET_KILLS.length; i++) if (this.kills >= VET_KILLS[i]) v = i + 1;
    return v;
  }
}

