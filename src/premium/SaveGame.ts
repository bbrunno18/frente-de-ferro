import { Preferences } from '@capacitor/preferences';
import type { MatchOpts } from '../config';
import type { WorldState } from '../systems/World';
import { DIFFS, MAPS } from '../config';

/** Partidas salvas (Edição Completa): até MAX_SLOTS guardadas pelo jogador, mais uma automática. */
export const MAX_SLOTS = 5;
/** segundos de jogo entre salvamentos automáticos */
export const AUTO_EVERY = 60;
export type MatchBase = Pick<MatchOpts, 'difficulty' | 'faction' | 'enemyFaction' | 'mapId' | 'credits' | 'noSuper' | 'noFog' | 'slots' | 'mapSize' | 'full'>;
export interface SavedGame {
  v: 1; id: string; auto: boolean; when: number; title: string; sub: string; secs: number;
  base: MatchBase; mission?: string;
  world: WorldState;
  run?: { t: number; ev: string[]; done: string[]; flags: Record<string, number> };
  cam: { x: number; z: number; dist: number };
}
const KEY = 'frente-de-ferro-partidas-v1';
let list: SavedGame[] | null = null;

export const SaveGames = {
  async load(): Promise<SavedGame[]> {
    if (list) return list;
    try { const { value } = await Preferences.get({ key: KEY }); list = value ? (JSON.parse(value) as SavedGame[]).filter(s => s.v === 1) : []; } catch { list = []; }
    return list;
  },
  /** já carregadas (para desenhar o menu sem esperar) */
  get all(): SavedGame[] { return list ?? []; },
  /** guarda; se faltar vaga, a mais antiga sai. Devolve false quando o aparelho não deixa gravar */
  async put(s: SavedGame): Promise<boolean> {
    const cur = await this.load(), rest = cur.filter(x => (s.auto ? !x.auto : x.id !== s.id)).sort((a, b) => b.when - a.when);
    const mine = rest.filter(x => !x.auto).slice(0, s.auto ? MAX_SLOTS : MAX_SLOTS - 1), auto = rest.filter(x => x.auto);
    const next = [s, ...mine, ...auto].sort((a, b) => b.when - a.when);
    try { await Preferences.set({ key: KEY, value: JSON.stringify(next) }); list = next; return true; } catch { return false; }
  },
  async remove(id: string) { const cur = await this.load(); list = cur.filter(x => x.id !== id); try { await Preferences.set({ key: KEY, value: JSON.stringify(list) }); } catch { /* sem espaço: fica só na memória */ } },
};
export const describe = (b: MatchBase, mission?: { n: number; title: string }) => ({
  title: mission ? `Missão ${mission.n}: ${mission.title}` : MAPS.find(m => m.id === b.mapId)?.name ?? 'Escaramuça',
  sub: mission ? 'Campanha' : `Escaramuça, nível ${DIFFS[b.difficulty].label}`,
});
