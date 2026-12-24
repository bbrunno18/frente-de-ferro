/** Partida salva: joga 6 min, guarda, retoma e confere que nada se perdeu; depois as duas seguem rodando. */
import { World } from '../src/systems/World';
import { MISSIONS, MissionRunner } from '../src/campaign/missions';
const mk = (id?: string) => { const m = MISSIONS.find(x => x.id === id); const w = m ? new World({ mapId: m.mapId, difficulty: m.difficulty, faction: m.faction, enemyFaction: m.enemy, vsAI: m.ai, bare: m.bare, customWin: m.custom, startCredits: m.credits, enemyCredits: m.enemyCredits, full: m.full }) : new World({ mapId: 'cidade', difficulty: 'hard', faction: 'uk', enemyFaction: 'italia', mapSize: 96, full: true }); m?.setup(w); return { w, r: m && new MissionRunner(m, w) }; };
const sum = (w: World) => { w.entities = w.entities.filter(e => e.alive); return JSON.stringify({ t: +w.time.toFixed(1), n: w.entities.length, hp: Math.round(w.entities.reduce((s, e) => s + e.hp, 0)), cr: w.teams.map(t => Math.floor(t.credits)), oil: Math.round(w.crystal.reduce((a, b) => a + b, 0) / 50), occ: w.occ.reduce((a, b) => a + b, 0), field: w.fieldAt.size, spare: w.entities.filter(e => e.spare).length, ord: w.entities.filter(e => e.order.t !== 'idle').length }); };
let bad = 0;
for (const id of [undefined, 'm4', 'u3', 'i2', 'i4']) {
  const a = mk(id); for (let i = 0; i < (id === 'i2' ? 1200 : 7200); i++) { a.w.update(0.05); a.r?.update(0.05); if (a.w.winner !== null) break; }
  if (a.w.winner !== null) { a.w.winner = null; }
  const txt = JSON.stringify(a.w.save()), b = mk(id); b.w.load(JSON.parse(txt));
  const s1 = sum(a.w), s2 = sum(b.w), ok = s1 === s2; if (!ok) bad++;
  console.log(id ?? 'escaramuça', ok ? 'igual' : 'DIFERENTE', `${Math.round(txt.length / 1024)} KB`, ok ? s1 : `\n  ${s1}\n  ${s2}`);
  if (JSON.stringify(b.w.save()).length !== txt.length) console.log('   (segunda gravação com outro tamanho)', JSON.stringify(b.w.save()).length, txt.length);
  for (let i = 0; i < 2400; i++) { b.w.update(0.05); b.r?.update(0.05); } console.log('   segue até', b.w.time.toFixed(0), 's, unidades', b.w.entities.filter(e => !e.building).length);
}
console.log(bad ? 'FALHOU' : 'ok');
