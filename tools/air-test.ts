// Vagas de aeronave por Heliponto e quem consegue atingir aeronaves.
import { World } from '../src/systems/World';
import { Entity } from '../src/entities/Entity';
import { DEFS } from '../src/config';
const w = new World({ mapId: 'planicie', difficulty: 'easy', faction: 'solar', enemyFaction: 'ferro', vsAI: false });
const me = w.entities.find(e => e.team === 0 && e.kind === 'conyard')!;
const mk = (k: any, team: 0 | 1, x: number, y: number) => { const e = new Entity(k, team, x, y, w.teams[team].faction); w.entities.push(e); return e; };
for (const k of ['power', 'barracks', 'refinery', 'factory', 'radar', 'helipad'] as const) mk(k, 0, me.x + 300 + Math.random() * 400, me.y + 300);
w.teams[0].credits = 99999;
const pad = w.entities.find(e => e.team === 0 && e.kind === 'helipad')!;
const q = () => { const r = w.startProduction(0, 'heli'); return r.ok ? 'ok' : r.msg; };
console.log('nível 1', w.airSlots(0), q(), q(), q());
w.upgrade(0, pad); console.log('nível 2', w.airSlots(0), q(), q());
w.upgrade(0, pad); console.log('nível 3 (sem lab)', w.airSlots(0));
console.log('atingem aeronaves:', Object.values(DEFS).filter(d => d.damage > 0 && d.targets !== 'ground').map(d => d.kind).join(', '));
