/** Pelotão: o grupo misto chega junto? A tropa parada revida e volta ao posto? A fila de ordens funciona? */
import { World } from '../src/systems/World';
import { Entity } from '../src/entities/Entity';
import { TILE, type Kind } from '../src/config';
const mk = () => new World({ mapId: 'dunas', difficulty: 'normal', faction: 'ferro', enemyFaction: 'ferro', vsAI: false, bare: true, customWin: true, startCredits: 0, enemyCredits: 0 });
const put = (w: World, k: Kind, t: 0 | 1, x: number, y: number) => { const e = new Entity(k, t, x * TILE, y * TILE, 'ferro'); w.entities.push(e); return e; };
{
  const w = mk(), us = (['buggy', 'buggy', 'tank', 'tank', 'rifle', 'rifle', 'rifle', 'rocket', 'artillery'] as Kind[]).map((k, i) => put(w, k, 0, 12 + (i % 3), 30 + Math.floor(i / 3)));
  w.applyCommand(0, { c: 'amove', ids: us.map(u => u.id), x: 45 * TILE, y: 32 * TILE });
  const at = new Map<number, number>(); let spread = 0, n = 0;
  for (let t = 0; t < 1600 && at.size < us.length; t++) { w.update(0.05); for (const u of us) if (!at.has(u.id) && u.order.t === 'idle') at.set(u.id, w.time); if (t % 20 === 0 && t > 60 && !at.size) { const xs = us.map(u => u.x / TILE); spread += Math.max(...xs) - Math.min(...xs); n++; } }
  const ts = [...at.values()]; console.log('marcha: chegaram', at.size, 'de', us.length, '| diferença de chegada', (Math.max(...ts) - Math.min(...ts)).toFixed(1), 's | extensão média da coluna', (spread / n).toFixed(1), 'casas');
}
{
  const w = mk(), a = [0, 1, 2, 3].map(i => put(w, 'rifle', 0, 30 + i, 30)), s = put(w, 'sniper', 1, 36, 30), p0 = a.map(u => [u.x, u.y]);
  for (let t = 0; t < 900; t++) w.update(0.05);
  console.log('revide: atirador', s.alive ? 'vivo (FALHA)' : 'eliminado', '| de volta ao posto', a.filter((u, i) => u.alive && Math.hypot(u.x - p0[i][0], u.y - p0[i][1]) < 2 * TILE).length, 'de', a.filter(u => u.alive).length);
}
{
  const w = mk(), us = [put(w, 'tank', 0, 20, 30), put(w, 'rifle', 0, 21, 31)], ids = us.map(u => u.id), P = [[30, 30], [30, 40], [20, 40]]; const seen = new Set<number>();
  P.forEach(([x, y], i) => w.applyCommand(0, { c: 'move', ids, x: x * TILE, y: y * TILE, q: i > 0 }));
  for (let t = 0; t < 1600; t++) { w.update(0.05); P.forEach(([x, y], i) => { if (Math.hypot(us[0].x - x * TILE, us[0].y - y * TILE) < 1.5 * TILE) seen.add(i); }); }
  console.log('fila: pontos visitados', seen.size, 'de', P.length);
}
