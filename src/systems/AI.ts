import { DEFS, DIFFS, DiffDef, Kind, Team, TILE, MAP_W, MAP_H } from '../config';
import type { World } from './World';
import type { Entity } from '../entities/Entity';

/** IA tática do time inimigo com leitura de ameaças (counter-play) e proteção econômica. */
export class AI {
  private t = 0;
  private attacks = 0;
  private upT = 0;
  private lastTarget: Entity | null = null;
  private retreated = new Set<number>();
  private raidT = 0;
  private engT = 0;
  private fortT = 0;
  private fortStep = -1;
  private lastAttackAt = 0; // instante (tempo de jogo) do último ataque lançado

  constructor(private w: World, private team: Team) {}

  /** contadores que precisam sobreviver a uma partida salva */
  save(): Record<string, number> { const { t, attacks, upT, raidT, engT, fortT, fortStep, lastAttackAt } = this; return { t, attacks, upT, raidT, engT, fortT, fortStep, lastAttackAt }; }
  load(s: Record<string, number>) { Object.assign(this, s); }

  private count(k: Kind) { return this.w.entities.filter(e => e.team === this.team && e.kind === k && e.alive).length; }
  private get ts() { return this.w.teams[this.team]; }
  private army(): Entity[] {
    return this.w.units(this.team).filter(u => u.def.damage > 0 && !u.wounded && !u.rescue);
  }

  update(dt: number) {
    const d = DIFFS[this.w.slots[this.team]?.difficulty ?? this.w.difficulty];
    this.t += dt;
    if (this.w.teams[this.team].out) return;
    if (this.t < d.think) return;
    this.t = 0;
    if (!this.w.hasBuilding(this.team, 'conyard') && this.w.buildings(this.team).length === 0) return;

    const harvs = this.count('harvester');
    const wantHarv = this.count('refinery') >= 2 ? 3 : 2;
    const saving = this.count('factory') > 0 && harvs < wantHarv;

    if (harvs === 0 && this.count('refinery') > 0 && this.count('factory') > 0 && this.ts.credits < DEFS.harvester.cost) {
      const sell = this.w.buildings(this.team).find(b => ['wall', 'bunker', 'turret', 'aa', 'cannon', 'helipad', 'lab', 'fortress', 'hospital', 'workshop', 'depot'].includes(b.kind));
      if (sell) this.w.sellBuilding(this.team, sell);
    }

    this.economy();
    this.buildStructures(saving);
    this.trainUnits(saving, wantHarv, harvs);
    this.upgrades();
    this.useSuper();
    this.attackLogic(d.need + d.growth * this.attacks, d.frac, d);

    const diff = this.w.slots[this.team]?.difficulty ?? this.w.difficulty;
    if (diff !== 'easy') {
      this.retreatAndDefend();
      this.raid();
      this.engineers();
      this.fortify();
    }
  }

  private home(): Entity | null {
    return this.w.entities.find(e => e.team === this.team && e.alive && e.kind === 'conyard') ?? this.w.buildings(this.team)[0] ?? null;
  }

  private fled = new Map<number, number>(); // extrator -> instante da última fuga
  /** há tropa inimiga armada a menos de `r` tiles de (x,y)? */
  private threatNear(x: number, y: number, r: number): boolean {
    const R = r * TILE;
    return this.w.entities.some(e => e.alive && !e.building && e.def.damage > 0 && this.w.isEnemy(this.team, e.team) && Math.hypot(e.x - x, e.y - y) < R);
  }

  private retreatAndDefend() {
    const h = this.home();
    if (!h) return;

    const hurt = this.army().filter(u => u.def.category === 'vehicle' && u.hp < u.maxHp * 0.30 && !this.retreated.has(u.id) && this.w.distTo(u, h) > 10 * TILE);
    if (hurt.length) {
      for (const u of hurt) this.retreated.add(u.id);
      this.w.orderMove(hurt, h.x + (Math.random() - 0.5) * 120, h.y + (Math.random() - 0.5) * 120);
    }

    // Extrator ferido longe da base só foge com inimigo armado por perto e no máximo a cada 12 s
    // (sem isso, um Extrator abaixo de 80% — que não se regenera — fugiria para sempre e a economia pararia)
    const now = this.w.time;
    const harvsHurt = this.w.entities.filter(e => e.alive && e.team === this.team && e.kind === 'harvester' && e.hp < e.maxHp * 0.8 && e.order.t !== 'move' && this.w.distTo(e, h) > 7 * TILE
      && now - (this.fled.get(e.id) ?? -99) > 12 && this.threatNear(e.x, e.y, 9));
    if (harvsHurt.length) {
      for (const e of harvsHurt) this.fled.set(e.id, now);
      this.w.orderMove(harvsHurt, h.x, h.y);
      const idle = this.army().filter(u => u.order.t === 'idle');
      if (idle.length) this.w.orderAMove(idle.slice(0, 4), harvsHurt[0].x, harvsHurt[0].y);
    }
  }

  /** fortificação de campo: linha de trincheiras virada para o inimigo, arame farpado à frente e minas no caminho */
  private fortify() {
    if (++this.fortT < 12) return;
    this.fortT = 0;
    const w = this.w, ts = this.ts, h = this.home();
    if (!h || ts.credits < 420 || !w.canBuild(this.team, 'trench')) return;
    const foe = w.entities.filter(e => e.alive && e.building && w.isEnemy(this.team, e.team) && !e.def.walk && !e.def.vblock)
      .sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y))[0];
    if (!foe) return;
    const a = Math.atan2(foe.y - h.y, foe.x - h.x), px = -Math.sin(a), py = Math.cos(a);
    const line = (dist: number, offs: number[]) => {
      const out: [number, number][] = [], seen = new Set<string>();
      for (const o of offs) {
        const tx = Math.floor((h.x + Math.cos(a) * dist * TILE + px * o * TILE) / TILE), ty = Math.floor((h.y + Math.sin(a) * dist * TILE + py * o * TILE) / TILE);
        const k = tx + ',' + ty; if (!seen.has(k)) { seen.add(k); out.push([tx, ty]); }
      }
      return out;
    };
    const span = [-3, -2, -1, 0, 1, 2, 3];
    // cada etapa tenta uma vez; se o terreno não deixar, segue para a próxima
    this.fortStep = (this.fortStep + 1) % 4;
    if (this.fortStep === 0 && this.count('trench') < 12) w.buildWallLine(this.team, line(6, span), 'trench');
    else if (this.fortStep === 1 && this.count('wire') < 8) w.buildWallLine(this.team, line(7.5, span), 'wire');
    else if (this.fortStep === 2 && this.count('mine') < 5 && w.canBuild(this.team, 'mine')) w.buildWallLine(this.team, line(9, [-2, 0, 2]), 'mine');
    else if (this.fortStep === 3 && this.count('trench') < 12) w.buildWallLine(this.team, line(4.5, [-4, -3, 3, 4]), 'trench');
  }

  private raid() {
    this.raidT += 1;
    if (this.raidT < 22) return;
    const fast = this.army().filter(u => (u.kind === 'buggy' || u.kind === 'moto' || u.kind === 'raider' || u.kind === 'heli' || u.kind === 'jet') && u.order.t === 'idle');
    const foeH = this.w.entities.filter(e => e.alive && this.w.isEnemy(this.team, e.team) && e.kind === 'harvester');
    if (fast.length < 2 || !foeH.length) return;
    this.raidT = 0;
    const sq = fast.slice(0, 3), c = sq[0];
    const tgt = foeH.reduce((b, e) => (Math.hypot(e.x - c.x, e.y - c.y) < Math.hypot(b.x - c.x, b.y - c.y) ? e : b));
    this.w.orderAttack(sq, tgt);
  }

  private engineers() {
    const w = this.w, ts = this.ts;
    this.engT += 1;
    if (this.engT > 20 && ts.credits > 420 && w.canBuild(this.team, 'engineer') && this.count('engineer') < 2) {
      this.engT = 0;
      w.startProduction(this.team, 'engineer');
    }
    if (this.engT > 12 && ts.credits > 700 && w.canBuild(this.team, 'apc') && this.count('apc') < 1 && this.count('engineer') > 0) {
      w.startProduction(this.team, 'apc');
    }
    const foeB = w.entities.filter(e => e.alive && w.isEnemy(this.team, e.team) && e.building && e.kind !== 'wall' && !e.def.walk && !e.def.vblock && e.kind !== 'conyard');
    if (!foeB.length) return;

    const engs = w.entities.filter(e => e.alive && e.team === this.team && e.kind === 'engineer' && e.order.t === 'idle');
    const apc = w.entities.find(e => e.alive && e.team === this.team && e.kind === 'apc');
    const near = (u: Entity) => foeB.reduce((b, e) => (Math.hypot(e.x - u.x, e.y - u.y) < Math.hypot(b.x - u.x, b.y - u.y) ? e : b));

    if (apc && apc.riders.length) {
      const t = near(apc);
      if (Math.hypot(t.x - apc.x, t.y - apc.y) < 5 * TILE) w.unload(apc);
      else if (apc.order.t === 'idle') w.orderMove([apc], t.x, t.y);
    }
    for (const e of engs) {
      const t = near(e), far = Math.hypot(t.x - e.x, t.y - e.y) > 10 * TILE;
      if (apc && far && apc.riders.length < 3 && apc.order.t === 'idle') {
        w.applyCommand(this.team, { c: 'board', ids: [e.id], t: apc.id });
      } else {
        w.applyCommand(this.team, { c: 'capture', ids: [e.id], t: t.id });
      }
    }
  }

  private useSuper() {
    if ((this.w.slots[this.team]?.difficulty ?? this.w.difficulty) === 'easy' || this.ts.sp > 0 || !this.w.hasBuilding(this.team, 'radar')) return;
    const foes = this.w.entities.filter(e => e.alive && this.w.isEnemy(this.team, e.team));
    let best: Entity | null = null, bs = 0;
    for (const f of foes) {
      let sc = 0;
      for (const o of foes) if (Math.hypot(o.x - f.x, o.y - f.y) < 5 * TILE) sc += o.building ? 1.5 : 1;
      if (sc > bs) { bs = sc; best = f; }
    }
    if (best && bs >= 5) this.w.superpower(this.team, best.x, best.y);
  }

  private economy() {
    const q = this.ts.queues.structure[0];
    if (q && q.progress >= 1) {
      const p = this.w.findPlacement(this.team, q.kind);
      if (p) this.w.placeBuilding(this.team, q.kind, p.x, p.y, 0);
    }
  }

  private buildStructures(saving: boolean) {
    const ts = this.ts, w = this.w;
    if (ts.queues.structure.length) return;
    const order: Kind[] = [];
    if (ts.low || ts.usage + 40 > ts.power) order.push('power');
    if (this.count('refinery') < 1) order.push('refinery');
    if (this.count('barracks') < 1) order.push('barracks');
    if (this.count('factory') < 1) order.push('factory');
    if (this.count('radar') < 1) order.push('radar');
    if (this.count('refinery') < 2) order.push('refinery');
    if (this.count('turret') < 2) order.push('turret');
    if (this.count('power') < 3) order.push('power');
    if (this.count('barracks') < 2) order.push('barracks');
    if (this.count('aa') < 1 && this.humanHasAir()) order.push('aa');
    if (this.count('factory') < 2) order.push('factory');
    if (w.full && this.count('depot') < 1) order.push('depot'); // Edição Completa: renda que não depende dos poços
    if (this.count('lab') < 1) order.push('lab');
    if (this.count('helipad') < 1) order.push('helipad');
    if (this.count('bunker') < 2) order.push('bunker');
    if (this.count('cannon') < 1 && this.count('turret') >= 2) order.push('cannon');
    if (this.count('turret') < 5) order.push('turret');
    if (this.count('power') < 5) order.push('power');
    if (w.full) { // Edição Completa: apoio, renda extra e a fortaleza no fim do jogo
      if (this.count('depot') < 2) order.push('depot');
      if (this.count('hospital') < 1) order.push('hospital');
      if (this.count('workshop') < 1) order.push('workshop');
      if (this.count('fortress') < 1) order.push('fortress');
      if (this.count('power') < 7) order.push('power');
    }

    for (const k of order) {
      if (saving && !(k === 'power' && ts.low)) continue;
      if (!w.canBuild(this.team, k)) continue;
      if (ts.credits < DEFS[k].cost) continue;
      if (!w.findPlacement(this.team, k)) continue;
      w.startProduction(this.team, k);
      return;
    }
  }

  private humanHasAir(): boolean {
    return this.w.entities.some(e => this.w.isEnemy(this.team, e.team) && e.alive && e.def.armor === 'air');
  }

  private trainUnits(saving: boolean, wantHarv: number, harvs: number) {
    const ts = this.ts, w = this.w;
    const queued = (k: Kind) => ts.queues[DEFS[k].category].filter(i => i.kind === k).length;

    if (w.hasBuilding(this.team, 'factory') && harvs + queued('harvester') < wantHarv && ts.credits >= DEFS.harvester.cost) {
      w.startProduction(this.team, 'harvester');
      return;
    }
    if (saving) return;

    const foes = w.entities.filter(e => e.alive && w.isEnemy(this.team, e.team) && !e.building);
    const foeAir = foes.filter(e => e.def.armor === 'air').length;
    const foeVeh = foes.filter(e => e.def.armor === 'veh').length;
    const foeInf = foes.filter(e => e.def.armor === 'inf').length;

    const tryProd = (k: Kind) => {
      if (!w.canBuild(this.team, k)) return false;
      if (ts.queues[DEFS[k].category].length >= 2) return false;
      if (ts.credits < DEFS[k].cost + 100) return false;
      return w.startProduction(this.team, k).ok;
    };

    if (foeAir > 0 && this.count('flak') + this.count('rocket') < foeAir + 1) {
      if (tryProd('flak') || tryProd('rocket')) return;
    }

    if (foeVeh > foeInf) {
      tryProd('rocket');
    } else if (foeInf >= 4) {
      tryProd(Math.random() < 0.5 ? 'flamer' : 'sniper');
    } else {
      tryProd('rifle');
    }

    const f = ts.faction;
    const elite: Kind = f === 'ferro' ? 'artillery' : f === 'solar' ? 'prism' : f === 'viboras' ? 'raider' : f === 'uk' ? 'croc' : f === 'italia' ? 'semovente' : 'cryo';
    if (w.full) {
      if (this.army().length > 8 && ts.credits > 3200 && tryProd('titan')) return;
      if (this.count('medic') < 2 && this.army().length > 6 && tryProd('medic')) return;
      if (foeInf >= 3 && Math.random() < 0.4) tryProd('mortar');
      if (this.count('moto') < 2 && Math.random() < 0.3) tryProd('moto');
    }
    if (foeVeh >= 2 && tryProd(elite)) return;
    if (!tryProd('tank')) tryProd('buggy');

    if (this.army().length > 6) {
      tryProd(Math.random() < 0.5 ? 'heli' : Math.random() < 0.6 ? 'jet' : 'bomber');
    }
    if (this.army().length > 5 && Math.random() < 0.3) {
      tryProd('mlrs');
    }
  }

  private upgrades() {
    this.upT += 1;
    if (this.upT < 8) return;
    this.upT = 0;
    const ts = this.ts;
    if (ts.credits < 900) return;
    const cands = this.w.entities.filter(e => e.team === this.team && e.alive && e.tech < 2 && (e.kind === 'power' || e.kind === 'refinery' || e.kind === 'tank' || e.kind === 'factory' || e.kind === 'barracks'));
    if (cands.length) this.w.upgrade(this.team, cands[Math.floor(Math.random() * cands.length)]);
  }

  private pickTarget(): Entity | null {
    const foes = this.w.entities.filter(e => this.w.isEnemy(this.team, e.team) && e.alive);
    if (!foes.length) return null;
    const mine = this.army();
    const cx = mine.reduce((s, u) => s + u.x, 0) / Math.max(1, mine.length);
    const cy = mine.reduce((s, u) => s + u.y, 0) / Math.max(1, mine.length);
    const pri = (e: Entity) => (e.kind === 'harvester' ? 0.6 : e.kind === 'refinery' ? 0.8 : e.def.damage > 0 && e.building ? 1.3 : 1);
    let best: Entity | null = null, bs = Infinity;
    for (const e of foes) {
      const s = Math.hypot(e.x - cx, e.y - cy) * pri(e);
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  private attackLogic(need: number, frac: number, d: DiffDef) {
    if (!this.w.customWin && this.w.time < d.grace) return;
    const army = this.army();
    // anti-impasse: se nenhum inimigo tem tropas armadas, ou se esta IA quebrou (sem Extrator e sem
    // dinheiro para comprar um), esperar o exército crescer não leva a nada — ataca com o que tem
    if (!this.w.entities.some(e => e.alive && !e.building && e.def.damage > 0 && this.w.isEnemy(this.team, e.team))) {
      need = Math.min(need, this.w.active.length >= 3 ? 2 : 3);
    }
    if (this.count('harvester') === 0 && this.ts.credits < DEFS.harvester.cost) need = Math.min(need, 2);
    if (this.w.time - this.lastAttackAt > 150) need = Math.min(need, 2); // 150 s sem atacar: sai com o que tem
    const idle = army.filter(u => u.order.t === 'idle');
    if (idle.length >= need) {
      const tgt = this.pickTarget();
      if (!tgt) return;
      const n = d.cap ? Math.ceil(need) : Math.max(need, Math.floor(idle.length * frac));
      const sq = idle.slice(0, n);
      // General: com tropa de sobra, um terço contorna e vai na economia enquanto o resto segura a frente
      if (d.flank && sq.length >= 8) {
        const eco = this.w.entities.filter(e => e.alive && e !== tgt && this.w.isEnemy(this.team, e.team) && (e.kind === 'harvester' || e.kind === 'refinery' || e.kind === 'power'));
        const t2 = eco.sort((a, b) => Math.hypot(b.x - tgt.x, b.y - tgt.y) - Math.hypot(a.x - tgt.x, a.y - tgt.y))[0];
        if (t2) this.w.orderAMove(sq.splice(0, Math.floor(sq.length / 3)), t2.x, t2.y);
      }
      this.w.orderAMove(sq, Math.max(16, Math.min(MAP_W * TILE - 16, tgt.x)), Math.max(16, Math.min(MAP_H * TILE - 16, tgt.y)));
      this.attacks++;
      this.lastAttackAt = this.w.time;
      this.lastTarget = tgt;
      for (const foe of this.w.active) {
        if (this.w.isAlly(foe, tgt.team)) {
          this.w.msg('⚠ Tropas inimigas avançando!', foe);
          this.w.sound('wave', foe);
        }
      }
    }
    if (this.lastTarget && this.lastTarget.alive) {
      const lazy = army.filter(u => u.order.t === 'idle' && this.w.distTo(u, this.lastTarget!) > 12 * TILE);
      if (lazy.length >= 3) this.w.orderAMove(lazy, this.lastTarget.x, this.lastTarget.y);
    }
  }
}

