import { TILE, type Faction, type Kind } from '../config';
import { squad, count, has, fmt, waves, fortress, spared, type Camp, type Ctx, type Mission } from './kit';

/** Missões da Edição Completa: Reino Unido (21 a 25) e Itália cobeligerante, que lutou ao lado dos Aliados em 1945 (26 a 30). */
const uk = { faction: 'uk' as Faction, enemy: 'ferro' as Faction, camp: 'uk' as Camp, full: true };
const ita = { faction: 'italia' as Faction, enemy: 'ferro' as Faction, camp: 'italia' as Camp, full: true };
const near = (e: { x: number; y: number }, tx: number, ty: number, r: number) => Math.hypot(e.x - tx * TILE, e.y - ty * TILE) < r * TILE;
/** construções inimigas que contam (trincheiras, arame, minas e ouriços ficam de fora) */
const solid = (c: Ctx) => c.w.buildings(1).filter(b => !b.def.walk && !b.def.vblock);
const strike = (kinds: Kind[]) => ({ prog: (c: Ctx) => `${solid(c).filter(b => kinds.includes(b.kind)).length} restantes`, done: (c: Ctx) => !solid(c).some(b => kinds.includes(b.kind)) });

export const PREMIUM: Mission[] = [
  // ---------- Reino Unido ----------
  {
    id: 'u1', n: 21, title: 'Cabeça de Praia', sub: 'Desembarque', ...uk, mapId: 'costa', difficulty: 'normal',
    briefing: 'Seis de junho de 1944. O primeiro escalão britânico já pisou na areia, mas uma fortaleza costeira ainda atira contra os navios. Você não tem base, só as tropas que desembarcaram. Use os tanques lança-chamas contra as casamatas e cale os canhões.',
    credits: 0, ai: false, bare: true, custom: true, par: 240,
    setup: w => {
      w.buildAt(0, 'hospital', 11, 50);
      squad(w, 0, 'croc', 2, 15, 45); squad(w, 0, 'tank', 4, 18, 47); squad(w, 0, 'commando', 2, 13, 46); squad(w, 0, 'rifle', 8, 14, 49); squad(w, 0, 'mortar', 3, 12, 53); squad(w, 0, 'medic', 2, 14, 53);
      fortress(w, ['fortress'], 47, 13); fortress(w, ['bunker', 'bunker', 'turret', 'turret', 'power', 'barracks'], 42, 20); w.buildAt(1, 'bunker', 30, 32); w.buildAt(1, 'turret', 34, 27);
      for (let i = 0; i < 6; i++) w.buildAt(1, i % 3 ? 'trench' : 'tanktrap', 27 + i, 35 + (i % 2)); fortress(w, ['turret', 'turret', 'cannon', 'bunker', 'bunker'], 45, 17);
      squad(w, 1, 'rifle', 8, 30, 33); squad(w, 1, 'rifle', 8, 39, 23); squad(w, 1, 'rocket', 8, 37, 26); squad(w, 1, 'mortar', 3, 41, 21); squad(w, 1, 'tank', 5, 43, 24); squad(w, 1, 'artillery', 2, 48, 17);
    },
    tick: c => { // a reserva alemã desce em dois contra-ataques
      const n = c.flags.res ?? 0; if (n > 1 || c.t < 50 + n * 60) return; c.flags.res = n + 1;
      const ids: number[] = [], me = c.w.units(0).find(u => u.def.damage > 0); for (const [k, q] of [['tank', 2 + n], ['rifle', 6], ['rocket', 2]] as [Kind, number][]) for (let i = 0; i < q; i++) { const u = c.w.unitAt(1, k, 54 + (i % 4), 8 + (i >> 2)); if (u) ids.push(u.id); }
      if (me && ids.length) c.w.applyCommand(1, { c: 'amove', ids, x: me.x, y: me.y }); c.w.msg('Contra-ataque inimigo a caminho!', 0); c.w.sound('wave', 0);
    },
    objectives: [
      { id: 'cas', text: 'Destrua as casamatas da praia', tip: 'O tanque lança-chamas resolve casamatas em segundos, mas precisa chegar perto. Deixe os médicos logo atrás.', ...strike(['bunker']) },
      { id: 'for', text: 'Destrua a fortaleza costeira', done: c => !has(c.w, 1, 'fortress') },
    ],
    lose: c => (c.w.units(0).some(u => u.def.damage > 0) ? null : 'O desembarque fracassou.'),
  },
  {
    id: 'u2', n: 22, title: 'Ponte sobre o Canal', sub: 'Defesa', ...uk, mapId: 'rio', difficulty: 'normal',
    briefing: 'Os paraquedistas tomaram a ponte e não vão entregá-la. A reserva blindada alemã vem para retomá-la em seis ondas. Cave trincheiras, monte morteiros atrás da linha e segure até o amanhecer.',
    credits: 3800, ai: false, bare: true, custom: true, par: 560,
    setup: w => { w.defaultLayout(0); w.buildAt(0, 'barracks', 15, 53); w.buildAt(0, 'bunker', 17, 46); w.buildAt(0, 'turret', 20, 49); squad(w, 0, 'mortar', 2, 14, 48); squad(w, 0, 'rifle', 4, 18, 44); },
    ...(() => {
      const wv = waves([[['rifle', 6], ['moto', 2]], [['moto', 4], ['rifle', 4]], [['tank', 3], ['mortar', 2]], [['tank', 3], ['rocket', 4], ['flamer', 3]], [['artillery', 2], ['tank', 4]], [['titan', 1], ['tank', 3], ['rifle', 6]]], 60, 78);
      return { tick: wv.tick, timer: wv.timer, objectives: [{ id: 'sur', text: 'Segure a ponte contra 6 ondas', hl: 'mortar' as Kind, prog: wv.prog, done: wv.done }] };
    })(),
    lose: c => (c.w.hasBuilding(0, 'conyard') ? null : 'O Quartel-General caiu.'),
  },
  {
    id: 'u3', n: 23, title: 'Depósitos do Outono', sub: 'Captura', ...uk, mapId: 'outono', difficulty: 'normal',
    briefing: 'O avanço ficou sem combustível e sem munição. O inimigo tem dois depósitos cheios atrás das linhas. Destruir não serve: leve engenheiros, capture os dois e use os suprimentos deles.',
    credits: 1800, ai: false, bare: true, custom: true, par: 480,
    setup: w => {
      w.defaultLayout(0); w.buildAt(0, 'barracks', 15, 53); squad(w, 0, 'engineer', 3, 13, 47); squad(w, 0, 'tank', 4, 16, 45); squad(w, 0, 'rifle', 6, 13, 44); squad(w, 0, 'moto', 2, 20, 46); squad(w, 0, 'medic', 1, 12, 47);
      spared(w, 1, 'depot', 30, 22); spared(w, 1, 'depot', 48, 30); fortress(w, ['conyard', 'power', 'power', 'barracks', 'factory'], 50, 10);
      for (const [x, y] of [[27, 26], [34, 24], [45, 33], [51, 34]]) w.buildAt(1, 'bunker', x, y);
      squad(w, 1, 'rifle', 4, 28, 28); squad(w, 1, 'rifle', 4, 46, 36); squad(w, 1, 'tank', 2, 33, 27); squad(w, 1, 'rocket', 3, 50, 27); squad(w, 1, 'artillery', 1, 47, 26);
    },
    objectives: [{ id: 'cap', text: 'Capture os 2 depósitos inimigos', hl: 'engineer', tip: 'Limpe as casamatas, selecione um engenheiro e toque no depósito.', prog: c => `${count(c.w, 0, 'depot')}/2`, done: c => count(c.w, 0, 'depot') >= 2 }],
    lose: c => (count(c.w, 0, 'depot') + count(c.w, 1, 'depot') < 2 ? 'Um dos depósitos foi destruído.' : null),
  },
  {
    id: 'u4', n: 24, title: 'Céu em Chamas', sub: 'Defesa aérea', ...uk, mapId: 'cidade', difficulty: 'hard',
    briefing: 'A cidade virou o hospital da frente inteira. Sabendo disso, a Luftwaffe juntou o que restou dos seus bombardeiros para um último ataque. Defenda os dois hospitais até o fim das sete ondas.',
    credits: 3600, ai: false, bare: true, custom: true, par: 600,
    setup: w => { w.defaultLayout(0); w.buildAt(0, 'barracks', 15, 54); w.buildAt(0, 'radar', 18, 55); w.buildAt(0, 'hospital', 15, 46); w.buildAt(0, 'hospital', 20, 50); w.buildAt(0, 'aa', 18, 46); squad(w, 0, 'flak', 1, 17, 49); },
    ...(() => {
      const wv = waves([[['heli', 3]], [['jet', 4]], [['bomber', 3]], [['heli', 4], ['jet', 2]], [['bomber', 3], ['jet', 2]], [['jet', 6]], [['bomber', 5], ['heli', 3]]], 55, 68);
      return { tick: wv.tick, timer: wv.timer, objectives: [{ id: 'sur', text: 'Resista às 7 ondas aéreas', hl: 'aa' as Kind, prog: wv.prog, done: wv.done }] };
    })(),
    lose: c => (count(c.w, 0, 'hospital') === 0 ? 'Os hospitais foram destruídos.' : c.w.hasBuilding(0, 'conyard') ? null : 'O Quartel-General caiu.'),
  },
  {
    id: 'u5', n: 25, title: 'Travessia do Reno', sub: 'Batalha final', ...uk, mapId: 'costa', difficulty: 'hard',
    briefing: 'Março de 1945. Do outro lado do rio, duas fortalezas e a última divisão blindada do oeste. Construa, junte forças e atravesse. Quando a segunda fortaleza cair, a estrada até Berlim estará aberta.',
    credits: 4500, enemyCredits: 4000, ai: true, bare: false, custom: false, par: 1300,
    setup: w => { w.buildAt(1, 'fortress', 44, 18); w.buildAt(1, 'fortress', 50, 20); w.buildAt(1, 'power', 54, 14); w.buildAt(1, 'power', 56, 10); w.buildAt(1, 'workshop', 48, 9); },
    objectives: [{ id: 'win', text: 'Destrua todas as construções inimigas', prog: c => `${solid(c).length} restantes`, done: c => c.w.winner === 0 }],
  },

  // ---------- Itália (exército cobeligerante) ----------
  {
    id: 'i1', n: 26, title: 'Estrada para o Norte', sub: 'Economia', ...ita, mapId: 'canions', difficulty: 'normal',
    briefing: 'O novo exército italiano marcha ao lado dos Aliados, mas ninguém marcha com o tanque vazio. Abra a rota de suprimentos com um depósito, junte petróleo e aguente as patrulhas que descem das montanhas.',
    credits: 2200, ai: false, bare: true, custom: true, par: 520,
    setup: w => { w.defaultLayout(0); squad(w, 0, 'moto', 2, 15, 47); },
    tick: c => { // patrulhas a cada 75 s, cada vez maiores
      const n = c.flags.pat ?? 0; if (c.t < 70 + n * 75 || n >= 9) return; c.flags.pat = n + 1;
      const ids: number[] = [], add = (k: Kind, q: number) => { for (let i = 0; i < q; i++) { const u = c.w.unitAt(1, k, 40 + (i % 4), 10 + Math.floor(i / 4)); if (u) ids.push(u.id); } };
      add('rifle', 2 + Math.min(4, n)); add('moto', n % 2 ? 2 : 0); add('tank', n >= 3 ? Math.min(3, n - 2) : 0);
      const t = c.w.entities.find(e => e.team === 0 && e.alive && e.kind === (n % 2 ? 'harvester' : 'refinery')) ?? c.w.buildings(0)[0];
      if (t && ids.length) c.w.applyCommand(1, { c: 'amove', ids, x: t.x, y: t.y }); c.w.sound('wave', 0);
    },
    objectives: [
      { id: 'dep', text: 'Construa um Depósito de Suprimentos', hl: 'depot', tip: 'Precisa de Refinaria e Central de Radar. O depósito rende créditos sozinho.', done: c => c.w.hasBuilding(0, 'depot') },
      { id: 'col', text: 'Colete 4.000 créditos de petróleo', prog: c => `${Math.floor(c.w.harvested[0])}/4000`, done: c => c.w.harvested[0] >= 4000 },
    ],
    lose: c => (c.w.hasBuilding(0, 'conyard') ? null : 'O Quartel-General caiu.'),
  },
  {
    id: 'i2', n: 27, title: 'Passo Gelado', sub: 'Emboscada', ...ita, mapId: 'alpes', difficulty: 'normal',
    briefing: 'Um comboio alemão tenta cruzar o passo dos Alpes com a última reserva de combustível. São oito caminhões-tanque em quatro grupos. Escolha onde esperar, ataque rápido e não deixe três deles escaparem.',
    credits: 0, ai: false, bare: true, custom: true, par: 300,
    setup: w => {
      w.buildAt(0, 'workshop', 28, 42); w.buildAt(0, 'power', 25, 44);
      squad(w, 0, 'semovente', 5, 30, 36); squad(w, 0, 'moto', 3, 33, 40); squad(w, 0, 'rocket', 4, 27, 38); squad(w, 0, 'sniper', 2, 30, 40);
    },
    tick: c => {
      const w = c.w, n = c.flags.grp ?? 0;
      if (n < 4 && c.t >= 25 + n * 55) {
        c.flags.grp = n + 1; const go = (k: Kind, q: number, dx: number) => { for (let i = 0; i < q; i++) { const u = w.unitAt(1, k, 52 + dx, 10 + i); if (u) w.applyCommand(1, { c: k === 'harvester' ? 'move' : 'amove', ids: [u.id], x: 10.5 * TILE, y: 52.5 * TILE }); } };
        go('harvester', 2, 0); go(n % 2 ? 'moto' : 'rifle', 3 + n, -3); if (n > 0) go('tank', n, 3);
        w.msg(`Grupo ${n + 1} de 4 entrou no passo!`, 0); w.sound('wave', 0);
      }
      for (const e of w.entities) if (e.team === 1 && e.alive && e.kind === 'harvester' && near(e, 10.5, 52.5, 4)) { e.alive = false; c.flags.out = (c.flags.out ?? 0) + 1; w.msg(`Um caminhão escapou (${c.flags.out} de 3).`, 0); }
    },
    timer: c => ((c.flags.grp ?? 0) >= 4 ? 'Último grupo!' : `Grupo ${(c.flags.grp ?? 0) + 1}/4 em ${fmt(25 + (c.flags.grp ?? 0) * 55 - c.t)}`),
    objectives: [{ id: 'com', text: 'Destrua os caminhões-tanque do comboio', tip: 'O comboio desce do nordeste para o sudoeste.', prog: c => `${(c.flags.grp ?? 0) * 2 - count(c.w, 1, 'harvester') - (c.flags.out ?? 0)}/8`, done: c => (c.flags.grp ?? 0) >= 4 && !has(c.w, 1, 'harvester') }],
    lose: c => ((c.flags.out ?? 0) >= 3 ? 'O comboio atravessou o passo.' : c.w.units(0).some(u => u.def.damage > 0) ? null : 'A emboscada foi dizimada.'),
  },
  {
    id: 'i3', n: 28, title: 'Linha de Montanha', sub: 'Assalto', ...ita, mapId: 'alpes', difficulty: 'hard',
    briefing: 'A última linha de defesa dos Alpes: trincheiras, arame farpado, morteiros e uma fortaleza no alto. Os canhões de assalto são baixos e rápidos. Aproxime-se por onde o inimigo não espera e não fique parado sob os morteiros.',
    credits: 2600, ai: false, bare: true, custom: true, par: 640,
    setup: w => {
      w.defaultLayout(0); w.buildAt(0, 'factory', 15, 52); w.buildAt(0, 'barracks', 13, 45); w.buildAt(0, 'power', 7, 46); squad(w, 0, 'semovente', 3, 18, 48); squad(w, 0, 'mortar', 2, 17, 45); squad(w, 0, 'medic', 1, 16, 47);
      for (let i = 0; i < 7; i++) { w.buildAt(1, 'trench', 33 + i, 27 + (i % 2)); w.buildAt(1, 'wire', 31 + i, 30 + (i % 2)); }
      fortress(w, ['fortress', 'conyard', 'power', 'power', 'barracks', 'turret', 'turret', 'bunker', 'bunker'], 46, 15); w.buildAt(1, 'bunker', 36, 24); w.buildAt(1, 'bunker', 41, 29);
      squad(w, 1, 'rifle', 8, 34, 25); squad(w, 1, 'mortar', 3, 38, 22); squad(w, 1, 'tank', 3, 43, 23); squad(w, 1, 'artillery', 1, 45, 20);
    },
    objectives: [{ id: 'dst', text: 'Destrua a linha de defesa alemã', prog: c => `${solid(c).length} construções restantes`, done: c => solid(c).length === 0 }],
  },
  {
    id: 'i4', n: 29, title: 'Cidade Aberta', sub: 'Resgate', ...ita, mapId: 'cidade', difficulty: 'normal',
    briefing: 'Há civis e soldados feridos presos no hospital do outro lado da cidade. Os médicos precisam chegar lá, e os atiradores alemães controlam as esquinas. Limpe as ruas primeiro. Pelo menos três médicos têm que chegar.',
    credits: 1200, ai: false, bare: true, custom: true, par: 330,
    setup: w => {
      w.defaultLayout(0); w.buildAt(0, 'barracks', 15, 53); spared(w, 0, 'hospital', 50, 12);
      squad(w, 0, 'medic', 4, 13, 47); squad(w, 0, 'semovente', 3, 16, 45); squad(w, 0, 'rifle', 6, 13, 44); squad(w, 0, 'flamer', 2, 18, 47); squad(w, 0, 'sniper', 2, 12, 49);
      for (const [x, y] of [[24, 38], [31, 33], [38, 26], [43, 19]]) { squad(w, 1, 'sniper', 3, x, y); squad(w, 1, 'rifle', 5, x + 2, y + 1); w.buildAt(1, 'bunker', x + 3, y - 3); } squad(w, 1, 'rocket', 4, 37, 24); squad(w, 1, 'tank', 3, 40, 25); squad(w, 1, 'mortar', 2, 44, 20); squad(w, 1, 'flamer', 3, 33, 31);
    },
    objectives: [{ id: 'med', text: 'Leve 3 médicos até o hospital do nordeste', prog: c => `${c.w.units(0).filter(u => u.kind === 'medic' && near(u, 51, 13, 5)).length}/3 chegaram`, done: c => c.w.units(0).filter(u => u.kind === 'medic' && near(u, 51, 13, 5)).length >= 3 }],
    lose: c => (count(c.w, 0, 'medic') < 3 ? 'Médicos demais ficaram pelo caminho.' : has(c.w, 0, 'hospital') ? null : 'O hospital foi destruído.'),
  },
  {
    id: 'i5', n: 30, title: 'Último Inverno', sub: 'Batalha final', ...ita, mapId: 'alpes', difficulty: 'hard',
    briefing: 'Abril de 1945. Encurralado, o inimigo jogou na mesa seus dois tanques superpesados. Primeiro aguente o golpe, depois suba a montanha e termine a guerra na Itália.',
    credits: 4500, enemyCredits: 3500, ai: true, bare: false, custom: false, par: 1300,
    setup: w => { w.buildAt(1, 'fortress', 45, 17); w.buildAt(1, 'power', 55, 15); w.buildAt(1, 'power', 47, 8); },
    tick: c => {
      if (c.t < 300 || c.flags.tit) return; c.flags.tit = 1;
      const ids: number[] = []; for (const [k, q] of [['titan', 2], ['tank', 3], ['rifle', 5]] as [Kind, number][]) for (let i = 0; i < q; i++) { const u = c.w.unitAt(1, k, 40 + i, 18); if (u) ids.push(u.id); }
      const t = c.w.entities.find(e => e.team === 0 && e.alive && e.kind === 'conyard') ?? c.w.buildings(0)[0]; if (t) c.w.applyCommand(1, { c: 'amove', ids, x: t.x, y: t.y });
      c.w.msg('Tanques superpesados a caminho!', 0); c.w.sound('wave', 0);
    },
    timer: c => (c.t < 300 ? `Assalto pesado em ${fmt(300 - c.t)}` : null),
    objectives: [{ id: 'win', text: 'Destrua todas as construções inimigas', prog: c => `${solid(c).length} restantes`, done: c => c.w.winner === 0 }],
  },
];
