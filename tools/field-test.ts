// Defesas de campo: trincheira protege, arame atrasa, ouriço bloqueia veículo, mina explode; IA fortifica.
import { World } from '../src/systems/World';
import { Entity } from '../src/entities/Entity';
import { TILE } from '../src/config';
const w = new World({ mapId: 'planicie', difficulty: 'normal', faction: 'solar', enemyFaction: 'ferro', vsAI: false });
const cy0 = w.entities.find(e => e.team === 0 && e.kind === 'conyard')!;
w.teams[0].credits = 99999; w.teams[1].credits = 99999;
w.addBuilding(0, 'barracks', cy0.tx + 4, cy0.ty); w.addBuilding(0, 'factory', cy0.tx, cy0.ty - 4);
const tx = cy0.tx + 6, ty = cy0.ty - 2; // 4 tiles à direita da base
const r = (k: any, x: number) => w.buildWallLine(0, [[x, ty], [x, ty + 1], [x, ty + 2]], k);
console.log('trincheira:', r('trench', tx) ?? 'ok', '| arame:', r('wire', tx + 2) ?? 'ok', '| ouriço:', r('tanktrap', tx + 4) ?? 'ok');
w.update(0.05);
console.log('cobertura na trincheira', w.tactics.coverAt((tx + 0.5) * TILE, (ty + 0.5) * TILE), '| fora', w.tactics.coverAt((tx + 1.5) * TILE, (ty + 8.5) * TILE));
const tank = new Entity('tank', 1, (tx + 8) * TILE, (ty + 1.5) * TILE, 'ferro'); w.entities.push(tank);
console.log('caminho do tanque atravessa o ouriço?', (w.pathTo(tank, (tx - 2) * TILE, (ty + 1.5) * TILE) ?? []).some(p => Math.floor(p.x / TILE) === tx + 4 && Math.floor(p.y / TILE) >= ty && Math.floor(p.y / TILE) <= ty + 2));
const sold = new Entity('rifle', 1, (tx + 2.5) * TILE, (ty - 3) * TILE, 'ferro'); w.entities.push(sold);
const hp0 = sold.hp; w.orderMove([sold], (tx + 2.5) * TILE, (ty + 6) * TILE);
let spot: [number, number] | null = null;
for (let r = 2; r < 9 && !spot; r++) for (let dx = -r; dx <= r && !spot; dx++) for (const dy of [-r, r]) { const x = cy0.tx + 1 + dx, y = cy0.ty + 1 + dy; if (w.canPlace(0, 'mine', x, y, 0) && !w.blocked(x, y + 3)) { spot = [x, y]; break; } }
console.log('mina:', spot ? w.buildWallLine(0, [spot], 'mine') ?? 'ok' : 'sem lugar');
const tankMine = new Entity('buggy', 1, (spot![0] + 0.5) * TILE, (spot![1] + 3.5) * TILE, 'ferro'); w.entities.push(tankMine);
w.orderMove([tankMine], (spot![0] + 0.5) * TILE, (spot![1] + 0.5) * TILE);
const t0 = w.time; let wireT = 0;
for (let i = 0; i < 400; i++) { w.update(0.05); const f = w.fieldAt.get(Math.floor(sold.y / TILE) * 64 + Math.floor(sold.x / TILE)); if (f?.kind === 'wire') wireT += 0.05; }
console.log('soldado preso no arame por', wireT.toFixed(1), 's | buggy na mina: vivo', tankMine.alive, 'hp', Math.round(tankMine.hp), '/', tankMine.maxHp, '| minas restantes', w.entities.filter(e => e.kind === 'mine').length);
// IA fortificando
const w2 = new World({ mapId: 'planicie', difficulty: 'hard', faction: 'solar', enemyFaction: 'ferro', vsAI: true });
for (let i = 0; i < 20 * 60 * 6; i++) { w2.update(0.05); w2.fx.length = 0; }
const n = (k: string) => w2.entities.filter(e => e.team === 1 && e.kind === k).length;
console.log('IA após 6 min: trincheiras', n('trench'), 'arame', n('wire'), 'minas', n('mine'));
