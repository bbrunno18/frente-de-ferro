import { Preferences } from '@capacitor/preferences';
import type { Difficulty, Faction } from '../config';

export interface SaveData {
  volume: number;
  muted: boolean;
  difficulty: Difficulty;
  faction: Faction;
  mapId: string;
  wins: number;
  losses: number;
  winsByDiff: Record<Difficulty, number>;
  musicVolume: number;
  /** perfil do ranking (ausente = ainda não criou) */
  prof?: import('./Rank').Prof;
  /** código da Edição Completa (src/premium/License.ts) */
  license?: string;
  /** último dia em que a loja confirmou o código */
  licenseSeen?: string;
  prologue: boolean;
  gameSpeed: number;
  lang: 'auto' | 'pt' | 'en';
  quality: 'auto' | 'low' | 'med' | 'high';
  enemy: 'auto' | Faction;
  startCredits: number; supers: boolean; fogOn: boolean; hpBars: 'hurt' | 'always' | 'sel'; shake: boolean; dusk: boolean; detailModels: boolean; voice: boolean; /** tropas falam a língua do exército ou a do menu */ troopLang: 'army' | 'mine'; ach: Record<string, number>; stats: Record<string, number>;
  campaign: Record<string, number>; // id da missão -> estrelas (0 = não concluída)
  /** escaramuça multijogador: nº de jogadores (2–4), tamanho do mapa, aliança de cada slot (mesma letra = aliados) e facção das IAs dos slots 2 e 3 */
  players: number; mapSize: 64 | 96 | 128; alliances: number[]; slotFac: ('auto' | Faction)[];
}

const KEY = 'frente-de-ferro-save-v1';
const DEFAULT: SaveData = {
  volume: 0.7, muted: false, difficulty: 'normal', faction: 'solar', mapId: 'planicie',
  wins: 0, losses: 0, winsByDiff: { easy: 0, normal: 0, hard: 0, death: 0 },
  musicVolume: 0.5, prologue: false, gameSpeed: 1, lang: 'auto', quality: 'auto', enemy: 'auto', startCredits: 2000, supers: true, fogOn: true, hpBars: 'hurt', players: 2, mapSize: 64, alliances: [0, 1, 2, 3], slotFac: ['auto', 'auto'], shake: true, dusk: false, detailModels: true, voice: true, troopLang: 'army', ach: {}, stats: {}, campaign: {},
};

/** Persistência via Capacitor Preferences (nativo) com fallback automático para localStorage (web). */
class StorageImpl {
  data: SaveData = { ...DEFAULT, winsByDiff: { ...DEFAULT.winsByDiff } };

  async load() {
    try {
      const { value } = await Preferences.get({ key: KEY });
      if (value) { const j = JSON.parse(value); this.data = { ...DEFAULT, ...j, winsByDiff: { ...DEFAULT.winsByDiff, ...(j.winsByDiff ?? {}) }, campaign: { ...(j.campaign ?? {}) } }; }
    } catch {
      try {
        const v = localStorage.getItem(KEY);
        if (v) this.data = { ...DEFAULT, ...JSON.parse(v) };
      } catch { /* ignora */ }
    }
  }

  save() {
    const v = JSON.stringify(this.data);
    Preferences.set({ key: KEY, value: v }).catch(() => {
      try { localStorage.setItem(KEY, v); } catch { /* ignora */ }
    });
  }

  completeMission(id: string, stars: number) {
    this.data.campaign[id] = Math.max(this.data.campaign[id] ?? 0, stars);
    this.save();
  }

  recordResult(win: boolean, diff: Difficulty) {
    if (win) { this.data.wins++; this.data.winsByDiff[diff]++; } else this.data.losses++;
    this.save();
  }
}

export const Storage = new StorageImpl();

