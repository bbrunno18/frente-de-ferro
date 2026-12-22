import { MAP_W, MAP_H, TILE } from '../config';
import type { Entity } from '../entities/Entity';
import type { World } from './World';

/**
 * PELOTÃO — comportamento de grupo, separado das regras do mundo.
 *  • Formação: blindados à frente, infantaria atrás, artilharia no fundo; o grupo chega junto em vez de em fila.
 *  • Revide: tropa parada que apanha de longe reage, os vizinhos ajudam e depois todos voltam ao posto.
 *  • Fila de ordens: Shift + clique direito encadeia destinos.
 */
export const SQUAD = {
  /** espaço entre unidades na formação (px) */ spaceInf: 20, spaceVeh: 34,
  /** quem está mais de `lead1`/`lead2` casas à frente do grupo anda nestas frações da velocidade */
  lead1: 1.5, slow1: 0.72, lead2: 3.5, slow2: 0.42,
  /** quem ficou mais de `lost` casas para trás não segura o grupo */ lost: 11,
  /** revide: raio do socorro e até onde a tropa se afasta do posto (casas) */ helpRadius: 5, leash: 6.5,
  /** segundos sem inimigo antes de voltar ao posto */ calm: 1.6,
  maxQueue: 8,
};
export interface Waypoint { t: 'move' | 'amove'; x: number; y: number }

const bound = (v: number, n: number) => Math.max(16, Math.min(n * TILE - 16, v));
const air = (e: Entity) => e.def.armor === 'air';

export class Squads {
  private next = 1;
  private t = 0;
  private pace = new Map<number, number>();
  constructor(private w: World) {}

  /** Distribui os destinos de um grupo em volta de (x, y), de frente para a direção da marcha, e cria o pelotão. */
  form(units: Entity[], x: number, y: number, together: boolean): { x: number; y: number }[] {
    const n = units.length, id = together && n > 1 ? this.next++ : 0;
    for (const u of units) u.squad = air(u) ? 0 : id;
    if (n === 1) return [{ x: bound(x, MAP_W), y: bound(y, MAP_H) }];
    const cx = units.reduce((s, u) => s + u.x, 0) / n, cy = units.reduce((s, u) => s + u.y, 0) / n;
    const a = Math.atan2(y - cy, x - cx), cos = Math.cos(a), sin = Math.sin(a);
    const row = (e: Entity) => (e.def.range >= 8 ? 2 : e.def.category === 'infantry' ? 1 : e.def.damage > 0 ? 0 : 2);
    const side = (e: Entity) => -(e.x - cx) * sin + (e.y - cy) * cos; // quem já está à esquerda fica à esquerda: ninguém cruza a frente do outro
    const out = new Map<Entity, { x: number; y: number }>(), cols = Math.max(3, Math.ceil(Math.sqrt(n * 1.8)));
    let depth = 0; const rows: { list: Entity[]; d: number; gap: number }[] = [];
    for (const k of [0, 1, 2]) {
      const g = units.filter(u => row(u) === k); if (!g.length) continue;
      const gap = g.some(u => u.def.category !== 'infantry') ? SQUAD.spaceVeh : SQUAD.spaceInf;
      for (let i = 0; i < g.length; i += cols) { rows.push({ list: g.slice(i, i + cols).sort((p, q) => side(p) - side(q)), d: depth, gap }); depth += gap; }
    }
    const mid = (depth - (rows[rows.length - 1]?.gap ?? 0)) / 2;
    for (const r of rows) r.list.forEach((u, i) => { const lx = mid - r.d, ly = (i - (r.list.length - 1) / 2) * r.gap; out.set(u, { x: bound(x + lx * cos - ly * sin, MAP_W), y: bound(y + lx * sin + ly * cos, MAP_H) }); });
    return units.map(u => out.get(u)!);
  }

  /** fração da velocidade desta unidade para o pelotão andar junto */
  speed(e: Entity): number { return e.squad && e.order.t === 'amove' && !e.auto ? this.pace.get(e.id) ?? 1 : 1; }

  /** tropa atingida: revida, chama os vizinhos parados e guarda o posto para voltar */
  hurt(t: Entity, by: Entity | null) {
    if (!by || !by.alive || t.building || !this.w.isEnemy(t.team, by.team)) return;
    const R = SQUAD.helpRadius * TILE;
    for (const u of this.w.units(t.team)) {
      if (u.order.t !== 'idle' || u.auto || u.wounded || u.rescue || u.seekCover || u.def.damage <= 0 || (u !== t && Math.hypot(u.x - t.x, u.y - t.y) > R) || !this.w.canHit(u, by)) continue;
      const px = u.post?.x ?? u.x, py = u.post?.y ?? u.y;
      if (Math.hypot(by.x - px, by.y - py) > (SQUAD.leash + u.range) * TILE) continue; // longe demais: não cai em provocação
      u.post ??= { x: u.x, y: u.y }; u.chase = by; u.calmT = 0;
    }
  }

  tick(dt: number) {
    this.t += dt; const slow = this.t >= 0.35;
    if (slow) { this.t = 0; this.pace.clear(); }
    const groups = new Map<number, Entity[]>();
    for (const e of this.w.entities) {
      if (e.building || !e.alive) continue;
      if (slow && e.squad && e.order.t === 'amove') { const g = groups.get(e.squad); if (g) g.push(e); else groups.set(e.squad, [e]); }
      if (e.order.t !== 'idle') { if (e.post) { e.post = null; e.chase = null; } continue; }
      if (e.queue.length && !e.auto && !e.chase) { this.advance(e); continue; }
      if (e.auto && !e.post) e.post = { x: e.x, y: e.y }; // viu o inimigo por conta própria: lembra de onde saiu
      if (e.post) this.guard(e, dt);
    }
    for (const g of groups.values()) this.keep(g);
  }

  private keep(g: Entity[]) {
    if (g.length < 2) return;
    const rem = g.map(e => { const o = e.order as { x: number; y: number }; return Math.hypot(e.x - o.x, e.y - o.y) / TILE; });
    const front = Math.min(...rem), tail = Math.max(...rem.filter(r => r - front < SQUAD.lost));
    g.forEach((e, i) => { const lead = tail - rem[i]; this.pace.set(e.id, lead > SQUAD.lead2 ? SQUAD.slow2 : lead > SQUAD.lead1 ? SQUAD.slow1 : 1); });
  }

  /** persegue o agressor sem passar da coleira; sem inimigo por perto, volta ao posto */
  private guard(e: Entity, dt: number) {
    const p = e.post!;
    if (e.chase) {
      if (!e.chase.alive || e.chase.wounded || Math.hypot(e.x - p.x, e.y - p.y) > SQUAD.leash * TILE) { e.chase = null; e.auto = null; e.path = []; }
      else if (!e.auto) e.auto = e.chase;
      return;
    }
    if (e.auto) { e.calmT = 0; return; }
    e.calmT += dt; if (e.calmT < SQUAD.calm) return;
    if (Math.hypot(e.x - p.x, e.y - p.y) > TILE * 1.2) { e.order = { t: 'move', x: p.x, y: p.y }; e.needPath = true; }
    e.post = null; e.calmT = 0;
  }

  // ---------- fila de ordens ----------
  enqueue(units: Entity[], wp: Waypoint): Entity[] {
    const now: Entity[] = [];
    for (const u of units) { if (u.order.t === 'idle' && !u.queue.length) now.push(u); else if (u.queue.length < SQUAD.maxQueue) u.queue.push({ ...wp }); }
    return now; // quem estava parado sai já
  }
  private advance(e: Entity) {
    // o pelotão inteiro parte junto para o próximo ponto da fila
    const wp = e.queue[0], same = this.w.units(e.team).filter(u => u.queue[0] && u.queue[0].x === wp.x && u.queue[0].y === wp.y);
    if (same.some(u => u.order.t !== 'idle') && same.filter(u => u.order.t === 'idle').length < same.length * 0.6) return;
    const rest = same.map(u => u.queue.slice(1));
    if (wp.t === 'move') this.w.orderMove(same, wp.x, wp.y); else this.w.orderAMove(same, wp.x, wp.y);
    same.forEach((u, i) => { u.queue = rest[i]; });
  }
}
