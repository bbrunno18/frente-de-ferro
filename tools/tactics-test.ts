// Teste da tática da infantaria: dois pelotões se enfrentam perto de rochas; conta abrigo, mergulhos, feridos e resgates.
import { World } from '../src/systems/World';
import { Entity } from '../src/entities/Entity';
import { TILE } from '../src/config';
const w = new World({ mapId: 'canions', difficulty: 'normal', faction: 'solar', enemyFaction: 'solar', vsAI: false });
w.entities = w.entities.filter(e => e.kind === 'conyard');
w.update(0.01); // monta a grade de cobertura
// centro da luta: a faixa horizontal com mais abrigo do mapa
let bestX = 32, bestY = 32, bs = -1;
for (let y = 6; y < 58; y++) for (let x = 12; x < 52; x++) { let n = 0; for (let dx = -8; dx <= 8; dx++) for (let dy = -2; dy <= 2; dy++) if (w.tactics.cover[(y + dy) * 64 + x + dx] < 1) n++; if (n > bs && !w.blocked(x - 7, y) && !w.blocked(x + 7, y)) { bs = n; bestX = x; bestY = y; } }
const cx = (bestX + 0.5) * TILE, cy = (bestY + 0.5) * TILE;
const sq = (k: any, team: 0 | 1, x0: number, n: number) => { const o: Entity[] = []; for (let i = 0; i < n; i++) { let x = x0 + (i % 3) * 22, y = cy + (Math.floor(i / 3) - 1) * 22; const e = new Entity(k, team, x, y, 'solar'); w.entities.push(e); o.push(e); } return o; };
const A = [...sq('rifle', 0, cx - 7 * TILE, 9), ...sq('rocket', 0, cx - 8 * TILE, 3)], B = [...sq('rifle', 1, cx + 7 * TILE, 9), ...sq('mlrs', 1, cx + 9 * TILE, 1)];
w.orderAMove(A, cx + 10 * TILE, cy); w.orderAMove(B, cx - 10 * TILE, cy);
let maxW = 0, cover = 0, prone = 0, drag = 0, revived = 0, bled = 0; const wasW = new Set<number>();
for (let t = 0; t < 90 / 0.05; t++) {
  w.update(0.05); w.fx.length = 0;
  const all = w.entities.filter(e => e.def.category === 'infantry');
  maxW = Math.max(maxW, all.filter(e => e.wounded).length);
  cover = Math.max(cover, all.filter(e => e.posture === 1).length); prone = Math.max(prone, all.filter(e => e.posture === 2 && !e.wounded).length);
  drag = Math.max(drag, all.filter(e => e.dragging).length);
  for (const e of all) { if (e.wounded && !wasW.has(e.id)) { wasW.add(e.id); if (process.env.DBG) console.log(Math.round(w.time), 'ferido', e.id, e.team); } else if (!e.wounded && wasW.has(e.id)) { revived++; wasW.delete(e.id); if (process.env.DBG) console.log(Math.round(w.time), 'recuperado', e.id); } }
  if (process.env.DBG) for (const id of [...wasW]) { const e = w.entities.find(o => o.id === id); if (!e) { console.log(Math.round(w.time), 'morreu ferido', id); wasW.delete(id); } else { const r = w.entities.find(o => o.rescue === id); if (r && Math.round(w.time * 20) % 20 === 0) console.log('   socorro', id, 'por', r.id, 'arrastando', r.dragging, 'dist', Math.round(Math.hypot(r.x - e.x, r.y - e.y)), 'path', r.path.length, 'bleed', e.bleed.toFixed(1)); } }
  if (!A.some(e => e.alive && !e.wounded) || !B.some(e => e.alive && !e.wounded)) { if (!(w as any).endAt) (w as any).endAt = w.time; if (w.time - (w as any).endAt > 12) break; }
}
for (const id of wasW) if (!w.entities.find(e => e.id === id)) bled++;
console.log(`t=${Math.round(w.time)}s vivos A=${A.filter(e => e.alive).length} B=${B.filter(e => e.alive).length} | max agachados=${cover} deitados=${prone} feridos=${maxW} arrastando=${drag} recuperados=${revived}`);
