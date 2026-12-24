// Comportamento tático da infantaria (inspirado em RTS de simulação de soldados):
// cobertura automática, mergulho no chão contra explosões, feridos que sangram e colegas que os arrastam
// para um lugar seguro. O World chama este módulo em poucos pontos (tick, dano, disparo) — nada aqui
// desenha: o GameView só lê `posture`, `wounded` e `dragBy` das entidades.
import { TILE, MAP_W, MAP_H, Team } from '../config';
import type { Entity } from '../entities/Entity';
import type { World } from './World';

/** Parâmetros ajustáveis do comportamento tático (multiplicadores de dano: 1 = sem proteção). */
export const TACTICS = {
  /** dano recebido ao lado de uma rocha */
  coverRock: 0.6,
  /** dano recebido colado a uma construção */
  coverBuilding: 0.65,
  /** dano recebido dentro de uma trincheira */
  coverTrench: 0.35,
  /** dano recebido entre as vigas de um ouriço antitanque */
  coverTrap: 0.75,
  /** dano recebido atrás de ruínas de construção ou carcaça de veículo */
  coverRubble: 0.55,
  /** segundos que ruínas de prédio servem de abrigo */
  rubbleTime: 90,
  /** segundos que a carcaça de um veículo serve de abrigo */
  wreckTime: 60,
  /** a partir deste valor o soldado considera que já está bem abrigado */
  goodCover: 0.7,
  /** raio (tiles) em que o soldado procura abrigo durante o combate */
  coverSearch: 3,
  /** tempo máximo (s) correndo até o abrigo antes de desistir */
  coverRunTime: 3,
  /** chance de se jogar no chão quando um foguete/obus vem na direção dele */
  diveChance: 0.65,
  /** quanto tempo (s) fica deitado depois de mergulhar */
  proneTime: 1.6,
  /** dano de explosão recebido deitado */
  proneSplash: 0.45,
  /** dano de tiro recebido deitado */
  proneBullet: 0.75,
  /** chance de um golpe fatal deixar o soldado ferido em vez de morto */
  woundChance: 0.45,
  /** se o golpe passar desta fração da vida máxima além do zero, ele morre na hora */
  woundOverkill: 0.6,
  /** segundos até o ferido morrer de sangramento se ninguém o socorrer */
  bleedTime: 26,
  /** raio (tiles) em que um colega vai buscar o ferido */
  rescueRange: 7,
  /** velocidade de quem arrasta um ferido (fração da normal) */
  dragSpeed: 0.45,
  /** tempo máximo (s) arrastando; depois disso o ferido se recupera onde estiver */
  dragTime: 7,
  /** vida (fração) que o ferido guarda no chão: aguenta estilhaços leves */
  downedHp: 0.15,
  /** vida (fração) com que o ferido volta à luta */
  reviveHp: 0.35,
};

const inf = (e: Entity) => e.def.category === 'infantry';

export class Tactics {
  /** multiplicador de dano por tile (1 = descoberto) */
  cover: Float32Array = new Float32Array(0);
  /** cobertura vinda de outras fontes (trincheiras, carcaças, árvores): tile → multiplicador */
  extra = new Map<number, number>();
  dirty = true;
  /** cobertura temporária: tile → multiplicador e até quando vale (tempo de jogo) */
  temp = new Map<number, { m: number; until: number }>();
  private coverT = 0;
  private seekT = 0;
  private rescueT = 0;

  constructor(private w: World) {}

  // ---------- cobertura ----------
  private rebuild() {
    const w = this.w, N = MAP_W * MAP_H;
    if (this.cover.length !== N) this.cover = new Float32Array(N);
    this.cover.fill(1);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const i = y * MAP_W + x;
      if (w.terrain[i] !== 0 || w.occ[i] !== 0) continue;
      let m = 1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        const j = ny * MAP_W + nx;
        if (w.terrain[j] === 1) m = Math.min(m, TACTICS.coverRock);
        else if (w.occ[j] !== 0) m = Math.min(m, TACTICS.coverBuilding);
      }
      this.cover[i] = m;
    }
    for (const [i, m] of this.extra) if (i >= 0 && i < N) this.cover[i] = Math.min(this.cover[i], m);
    for (const [i, t] of this.temp) { if (t.until < w.time) { this.temp.delete(i); continue; } if (w.terrain[i] === 0 && w.occ[i] === 0) this.cover[i] = Math.min(this.cover[i], t.m); }
    this.dirty = false;
  }
  /** ruínas/carcaça em (tx,ty) com raio r tiles viram abrigo por `secs` segundos */
  rubble(tx: number, ty: number, w: number, h: number, secs: number) {
    const until = this.w.time + secs;
    for (let y = ty - 1; y <= ty + h; y++) for (let x = tx - 1; x <= tx + w; x++) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      const inside = x >= tx && x < tx + w && y >= ty && y < ty + h;
      this.temp.set(y * MAP_W + x, { m: inside ? TACTICS.coverRubble : Math.min(0.75, TACTICS.coverRubble + 0.15), until });
    }
    this.dirty = true;
  }
  coverAt(x: number, y: number): number {
    if (!this.cover.length) return 1;
    const tx = Math.max(0, Math.min(MAP_W - 1, Math.floor(x / TILE))), ty = Math.max(0, Math.min(MAP_H - 1, Math.floor(y / TILE)));
    return this.cover[ty * MAP_W + tx];
  }

  /** dano efetivo depois de cobertura e postura */
  mitigate(t: Entity, amount: number, splash: boolean): number {
    if (!inf(t)) return amount;
    let m = t.path.length && !t.seekCover ? 1 : this.coverAt(t.x, t.y);
    if (t.proneT > 0 || t.wounded) m *= splash ? TACTICS.proneSplash : TACTICS.proneBullet;
    return amount * m;
  }

  /** golpe fatal: decide se o soldado fica ferido (true) em vez de morrer */
  tryWound(t: Entity, from: Team, owner: Entity | null): boolean {
    if (!inf(t) || t.wounded) return false;
    if (-t.hp > t.maxHp * TACTICS.woundOverkill || Math.random() > TACTICS.woundChance) return false;
    t.wounded = true; t.hp = Math.max(1, t.maxHp * TACTICS.downedHp); t.bleed = TACTICS.bleedTime;
    t.order = { t: 'idle' }; t.path = []; t.auto = null; t.seekCover = false; t.rescue = 0;
    t.posture = 2; t.lastFrom = from; t.lastOwner = owner;
    this.w.fx.push({ t: 'blood', x: t.x, y: t.y, s: 1.4 });
    return true;
  }

  /** um foguete/obus foi disparado contra (x,y): a infantaria inimiga por perto tenta se jogar no chão */
  incoming(team: Team, x: number, y: number, r: number) {
    const R = r + 20;
    for (const e of this.w.entities) {
      if (!e.alive || !inf(e) || e.wounded || !this.w.isEnemy(team, e.team)) continue;
      if (Math.abs(e.x - x) > R || Math.abs(e.y - y) > R || Math.hypot(e.x - x, e.y - y) > R) continue;
      if (Math.random() < TACTICS.diveChance) { e.proneT = Math.max(e.proneT, TACTICS.proneTime); e.posture = 2; }
    }
  }

  // ---------- atualização ----------
  tick(dt: number) {
    const w = this.w;
    this.coverT += dt;
    if (this.dirty || this.coverT > 3) { this.coverT = 0; this.rebuild(); }
    // sangramento e postura
    for (const e of w.entities) {
      if (!e.alive || !inf(e)) continue;
      if (e.wounded) {
        e.bleed -= dt * (e.dragBy ? 0.5 : 1);
        if (e.bleed <= 0) w.kill(e, e.lastFrom, e.lastOwner);
        continue;
      }
      if (e.proneT > 0) { e.proneT -= dt; e.posture = 2; continue; }
      const inCombat = !!(e.auto || e.order.t === 'attack');
      e.posture = e.rescue ? 0 : e.path.length && !e.seekCover ? 0 : inCombat && this.coverAt(e.x, e.y) < 1 ? 1 : 0;
    }
    this.seekT += dt;
    if (this.seekT >= 0.4) { this.seekT = 0; this.seekCover(); }
    this.rescueT += dt;
    if (this.rescueT >= 0.5) { this.rescueT = 0; this.assignRescues(); }
  }

  /** soldados em combate e descobertos correm para o abrigo mais próximo de onde ainda alcançam o alvo */
  private seekCover() {
    const w = this.w, claimed = new Set<number>();
    for (const e of w.entities) if (e.alive && e.seekCover && e.path.length) { const p = e.path[e.path.length - 1]; claimed.add(Math.floor(p.y / TILE) * MAP_W + Math.floor(p.x / TILE)); }
    for (const e of w.entities) {
      if (!e.alive || !inf(e) || e.wounded || e.rescue || e.seekCover || e.def.damage <= 0) continue;
      const o = e.order.t;
      if (o === 'move' || o === 'hold' || o === 'capture' || o === 'board') continue;
      const tgt = e.order.t === 'attack' ? e.order.target : e.auto;
      if (!tgt || !tgt.alive) continue;
      const cur = this.coverAt(e.x, e.y);
      if (cur <= TACTICS.goodCover) continue;
      const tx0 = Math.floor(e.x / TILE), ty0 = Math.floor(e.y / TILE), R = TACTICS.coverSearch, reach = e.range * TILE * 0.95;
      let best = -1, bs = Infinity;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const x = tx0 + dx, y = ty0 + dy;
        if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
        const i = y * MAP_W + x, c = this.cover[i];
        if (c >= cur - 0.1 || claimed.has(i) || w.blocked(x, y)) continue;
        const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
        if (Math.hypot(tgt.x - cx, tgt.y - cy) > reach) continue;
        const s = c * 100 + Math.hypot(dx, dy) * 8;
        if (s < bs) { bs = s; best = i; }
      }
      if (best < 0) continue;
      const p = w.pathTo(e, (best % MAP_W + 0.5) * TILE, (Math.floor(best / MAP_W) + 0.5) * TILE, true);
      if (!p || p.length > R * 2 + 2) continue;
      claimed.add(best); e.path = p; e.seekCover = true; e.coverRun = TACTICS.coverRunTime;
    }
  }

  /** para cada ferido sem socorro, o colega livre mais próximo vai buscá-lo */
  private assignRescues() {
    const w = this.w, busy = new Set<number>();
    for (const e of w.entities) if (e.alive && e.rescue) busy.add(e.rescue);
    for (const wd of w.entities) {
      if (!wd.alive || !wd.wounded || wd.dragBy || busy.has(wd.id)) continue;
      let best: Entity | null = null, bd = TACTICS.rescueRange * TILE;
      for (const r of w.entities) {
        if (!r.alive || r.team !== wd.team || !inf(r) || r.wounded || r.rescue) continue;
        if (r.order.t === 'move' || r.order.t === 'capture' || r.order.t === 'board') continue;
        const d = Math.hypot(r.x - wd.x, r.y - wd.y);
        if (d < bd) { bd = d; best = r; }
      }
      if (best) { best.rescue = wd.id; best.seekCover = false; best.path = []; best.repath = 0; busy.add(wd.id); }
    }
  }

  /** conduz quem está socorrendo: vai até o ferido, arrasta para longe do perigo e o recupera */
  rescueThink(e: Entity, dt: number) {
    const w = this.w, wd = w.entities.find(o => o.id === e.rescue);
    if (!wd || !wd.alive || !wd.wounded || (wd.dragBy && wd.dragBy !== e.id)) { this.release(e, wd); return; }
    if (!e.dragging) {
      if (Math.hypot(e.x - wd.x, e.y - wd.y) > 14) {
        if (e.repath <= 0 || !e.path.length) { e.repath = 0.8; e.path = w.pathTo(e, wd.x, wd.y, true) ?? []; if (!e.path.length) { this.release(e, wd); return; } }
        w.follow(e, dt);
        return;
      }
      e.dragging = true; e.dragT = 0; wd.dragBy = e.id;
      const s = this.safePoint(e);
      e.path = w.pathTo(e, s.x, s.y, true) ?? [];
    }
    e.dragT += dt;
    const sp = e.speed; e.speed = sp * TACTICS.dragSpeed; w.follow(e, dt); e.speed = sp;
    wd.x = e.x - Math.cos(e.angle) * 12; wd.y = e.y - Math.sin(e.angle) * 12; wd.angle = e.angle + Math.PI;
    if (!e.path.length || e.dragT > TACTICS.dragTime) {
      wd.wounded = false; wd.dragBy = 0; wd.posture = 0; wd.hp = Math.max(wd.hp, wd.maxHp * TACTICS.reviveHp); wd.order = { t: 'idle' };
      w.fx.push({ t: 'heal', x: wd.x, y: wd.y });
      this.release(e, null);
    }
  }
  /** o médico alcançou o ferido: levanta na hora */
  standUp(wd: Entity) {
    wd.wounded = false; wd.dragBy = 0; wd.posture = 0; wd.hp = Math.max(wd.hp, wd.maxHp * TACTICS.reviveHp); wd.order = { t: 'idle' };
    this.w.fx.push({ t: 'heal', x: wd.x, y: wd.y });
  }
  /** o jogador deu nova ordem: larga o socorro e sai do abrigo */
  cancel(e: Entity) {
    if (e.rescue) this.release(e, this.w.entities.find(o => o.id === e.rescue));
    e.seekCover = false;
  }
  private release(e: Entity, wd: Entity | null | undefined) {
    if (wd && wd.dragBy === e.id) wd.dragBy = 0;
    e.rescue = 0; e.dragging = false; e.path = [];
  }
  /** construção amiga próxima, ou um ponto 5 tiles longe do inimigo mais próximo */
  private safePoint(e: Entity): { x: number; y: number } {
    const w = this.w;
    let home: Entity | null = null, hd = 12 * TILE;
    for (const b of w.entities) {
      if (!b.alive || !b.building || b.team !== e.team || b.def.damage > 0 || b.kind === 'wall') continue;
      const d = Math.hypot(b.x - e.x, b.y - e.y);
      if (d < hd) { hd = d; home = b; }
    }
    if (home) { const a = Math.atan2(e.y - home.y, e.x - home.x); return { x: home.x + Math.cos(a) * (home.radius + 20), y: home.y + Math.sin(a) * (home.radius + 20) }; }
    let foe: Entity | null = null, fd = 14 * TILE;
    for (const o of w.entities) { if (!o.alive || !w.isEnemy(e.team, o.team) || o.def.damage <= 0) continue; const d = Math.hypot(o.x - e.x, o.y - e.y); if (d < fd) { fd = d; foe = o; } }
    const a = foe ? Math.atan2(e.y - foe.y, e.x - foe.x) : e.angle + Math.PI;
    const x = Math.max(16, Math.min(MAP_W * TILE - 16, e.x + Math.cos(a) * 5 * TILE)), y = Math.max(16, Math.min(MAP_H * TILE - 16, e.y + Math.sin(a) * 5 * TILE));
    return { x, y };
  }
}
