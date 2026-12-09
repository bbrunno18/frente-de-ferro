// Duelos de mesmo custo (auditoria de balanceamento): N unidades A contra M unidades B gastando o mesmo orçamento,
// em campo aberto, as duas ordens "atacar-mover" uma contra a outra. Mostra quem vence e quanto valor sobra.
// Uso: npx tsx tools/duel.ts [orçamento=3000] [rodadas=4]
import { World } from '../src/systems/World';
import { Entity } from '../src/entities/Entity';
import { DEFS, Kind, TILE } from '../src/config';

const FAC = (process.env.FAC ?? 'solar') as any; // mesma facção dos dois lados: compara só as unidades
const BUDGET = +(process.argv[2] ?? 3000), ROUNDS = +(process.argv[3] ?? 4);
const PAIRS: [Kind, Kind][] = [
  ['flamer', 'rifle'], ['flamer', 'tank'], ['flamer', 'sniper'], ['flamer', 'buggy'], ['flamer', 'mlrs'],
  ['rifle', 'tank'], ['rocket', 'tank'], ['tank', 'buggy'], ['sniper', 'rifle'], ['raider', 'tank'],
  ['prism', 'tank'], ['cryo', 'tank'], ['artillery', 'tank'], ['heli', 'tank'], ['flak', 'heli'], ['commando', 'rifle'],
];

function duel(a: Kind, b: Kind, seed: number) {
  const w = new World({ mapId: 'planicie', difficulty: 'normal', faction: FAC, enemyFaction: FAC, vsAI: false });
  w.entities = w.entities.filter(e => !e.building || e.kind === 'conyard'); // sem torres no caminho
  const cx = 32 * TILE, cy = 32 * TILE + (seed % 3) * 20;
  const spawn = (k: Kind, team: 0 | 1, x0: number) => {
    const n = Math.max(1, Math.floor(BUDGET / DEFS[k].cost)), out: Entity[] = [];
    for (let i = 0; i < n; i++) {
      const e = new Entity(k, team, x0 + (i % 4) * 26 * (team ? 1 : -1), cy + (Math.floor(i / 4) - 1.5) * 26 + (i % 2) * 6, w.teams[team].faction);
      w.entities.push(e); out.push(e);
    }
    return out;
  };
  const A = spawn(a, 0, cx - 9 * TILE), B = spawn(b, 1, cx + 9 * TILE);
  w.orderAMove(A, cx + 12 * TILE, cy); w.orderAMove(B, cx - 12 * TILE, cy);
  for (let t = 0; t < 120 / 0.05; t++) { w.update(0.05); if (!A.some(e => e.alive) || !B.some(e => e.alive)) break; }
  const left = (l: Entity[]) => l.filter(e => e.alive).reduce((s, e) => s + DEFS[e.kind].cost * e.hp / e.maxHp, 0);
  return { a: left(A), b: left(B), na: A.length, nb: B.length };
}

for (const [a, b] of PAIRS) {
  let wa = 0, wb = 0, va = 0, vb = 0, na = 0, nb = 0;
  for (let r = 0; r < ROUNDS; r++) { const d = duel(a, b, r); na = d.na; nb = d.nb; va += d.a; vb += d.b; if (d.a > d.b) wa++; else if (d.b > d.a) wb++; }
  const tag = va > vb ? a : b, pct = Math.round(Math.max(va, vb) / ROUNDS / BUDGET * 100);
  console.log(`${(na + '× ' + a).padEnd(14)} vs ${(nb + '× ' + b).padEnd(14)} → vence ${tag.padEnd(9)} (${wa}–${wb}), sobra ${pct}% do valor`);
}
