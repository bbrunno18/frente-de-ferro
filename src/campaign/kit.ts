// Peças para montar missões: tipos e utilidades de cenário usados por missions.ts e premium.ts
import type { World } from '../systems/World';
import type { Difficulty, Faction, Kind } from '../config';

/** Contexto avaliado pelas missões a cada instante. */
export interface Ctx { w: World; t: number; ev: Set<string>; done: Set<string>; flags: Record<string, number> }
export interface Objective {
  id: string;
  text: string;
  done: (c: Ctx) => boolean;
  /** progresso mostrado ao lado do texto, ex.: "1200/3500" */
  prog?: (c: Ctx) => string;
  /** dica didática (tutorial) */
  tip?: string;
  /** item da barra lateral que deve pulsar */
  hl?: Kind;
}
export type Camp = Faction;
export interface Mission {
  /** campanha (facção do jogador) */ camp?: Camp;
  /** faz parte da Edição Completa */ full?: boolean;
  id: string; n: number; title: string; sub: string; briefing: string;
  mapId: string; faction: Faction; enemy: Faction; difficulty: Difficulty;
  credits: number; enemyCredits?: number;
  /** IA inimiga ativa (comportamento de escaramuça) */
  ai: boolean;
  /** não cria as bases padrão; o setup monta o cenário */
  bare: boolean;
  /** vitória/derrota decididas pelos objetivos */
  custom: boolean;
  /** objetivos em sequência (tutorial) */
  sequential?: boolean;
  /** tempo de referência (s) para 3 estrelas */
  par: number;
  objectives: Objective[];
  setup: (w: World) => void;
  tick?: (c: Ctx, dt: number) => void;
  lose?: (c: Ctx) => string | null;
  timer?: (c: Ctx) => string | null;
}

// ---------- utilidades de cenário ----------
export const squad = (w: World, team: 0 | 1, kind: Kind, n: number, tx: number, ty: number) => {
  for (let i = 0; i < n; i++) w.unitAt(team, kind, tx + (i % 4), ty + Math.floor(i / 4));
};
export const count = (w: World, team: 0 | 1, kind: Kind) => w.entities.filter(e => e.team === team && e.alive && e.kind === kind).length;
export const alive = (w: World, team: 0 | 1) => w.entities.filter(e => e.team === team && e.alive).length;
export const enemyBuildings = (w: World) => w.buildings(1).length;
export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

export const has = (w: World, team: 0 | 1, kind: Kind) => w.entities.some(e => e.team === team && e.alive && e.kind === kind);

/** ondas de ataque contra a base do jogador: [tipo, quantidade][] por onda */
export function waves(list: [Kind, number][][], first: number, gap: number, from: [number, number] = [52, 8]) {
  return {
    tick: (c: Ctx) => {
      const w = c.w, n = c.flags.wave ?? 0;
      if (n < list.length && c.t >= first + n * gap) {
        c.flags.wave = n + 1;
        const ids: number[] = []; let i = 0;
        for (const [k, q] of list[n]) for (let j = 0; j < q; j++) { const u = w.unitAt(1, k, from[0] + (i % 5), from[1] + Math.floor(i / 5)); if (u) ids.push(u.id); i++; }
        const cy = w.entities.find(e => e.team === 0 && e.kind === 'conyard') ?? w.buildings(0)[0];
        if (cy && ids.length) w.applyCommand(1, { c: 'amove', ids, x: cy.x, y: cy.y });
        w.msg(`Onda ${n + 1} de ${list.length} a caminho!`, 0); w.sound('wave', 0);
      }
    },
    timer: (c: Ctx) => ((c.flags.wave ?? 0) >= list.length ? 'Última onda!' : `Onda ${(c.flags.wave ?? 0) + 1}/${list.length} em ${fmt(first + (c.flags.wave ?? 0) * gap - c.t)}`),
    done: (c: Ctx) => (c.flags.wave ?? 0) >= list.length && alive(c.w, 1) === 0,
    prog: (c: Ctx) => `onda ${c.flags.wave ?? 0}/${list.length}`,
  };
}
/** construção que as tropas não atacam sozinhas: alvo de captura ou hospital */
export const spared = (w: World, team: 0 | 1, kind: Kind, tx: number, ty: number) => { const b = w.buildAt(team, kind, tx, ty); if (b) b.spare = true; return b; };
/** fortaleza inimiga no canto nordeste */
export const fortress = (w: World, kinds: Kind[], tx = 46, ty = 14) => { for (const k of kinds) w.buildAt(1, k, tx, ty); };
