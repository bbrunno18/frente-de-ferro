import type { Faction, Kind, ProjectileKind } from '../config';

/**
 * BANCO DE SONS — só dados, para ajustar o áudio sem mexer no motor (Sfx.ts).
 * As gravações ficam em src/assets/sfx: "rifleUS1.mp3", "rifleUS2.mp3"… formam o grupo "rifleUS" (sorteado sem repetir).
 */

/** Canais da mesa de som (1 = volume normal). O volume geral e o da música ficam no menu. */
export const BUS = { war: 1, ui: 0.85, voice: 1.05, music: 1.1, amb: 0.8, engine: 0.75 };

/** Vozes simultâneas por categoria: quando lota, o som mais fraco dá lugar ao mais importante. */
export const VOICES = { gun: 14, big: 10, hit: 8, ui: 6, misc: 8 };
export type Cat = keyof typeof VOICES;

/** Distância: 0 = centro da câmera, 1 = borda da tela. `air` = perda de agudos no ar; `delay` = atraso do som de longe (s). */
export const DIST = { rolloff: 1.5, air: 2.0, minCut: 700, delay: 0.16, wet: 0.45 };

/** Quanto a música e o combate abaixam quando o locutor fala, quando toca uma vinheta ou numa explosão grande. */
export const DUCK = { voiceMusic: 0.4, voiceWar: 0.6, stingMusic: 0.25, boomMusic: 0.6 };

export interface Snd { cat: Cat; vol: number; prio: number; wet: number; gap: number }
const s = (cat: Cat, vol: number, prio: number, wet: number, gap: number): Snd => ({ cat, vol, prio, wet, gap });
/** Ajuste por grupo. `gap` = intervalo mínimo (ms) entre dois disparos do mesmo grupo. */
export const SND: Record<string, Snd> = {
  rifle: s('gun', 0.5, 1, 0.22, 26), smg: s('gun', 0.5, 1, 0.22, 60), sniper: s('gun', 0.75, 2, 0.45, 40), mg: s('gun', 0.52, 1.2, 0.25, 60), flak: s('gun', 0.6, 1.3, 0.3, 60),
  flame: s('gun', 0.6, 1.2, 0.1, 90), bofors: s('big', 0.65, 1.6, 0.35, 60), shell: s('big', 0.72, 2, 0.35, 40), heavy: s('big', 0.8, 2.4, 0.4, 40), howitzer: s('big', 0.85, 2.6, 0.5, 60),
  rocket: s('big', 0.6, 1.8, 0.3, 50), katyusha: s('big', 0.7, 2.2, 0.35, 70), whistle: s('misc', 0.7, 2, 0.3, 250), bomberpass: s('misc', 0.9, 4, 0.25, 2500),
  boom0: s('big', 0.6, 1.5, 0.25, 35), boom1: s('big', 0.75, 2.2, 0.35, 45), boom2: s('big', 0.9, 3, 0.45, 60), boom3: s('big', 1, 4, 0.5, 90), collapse: s('big', 0.95, 4, 0.4, 200),
  hitdirt: s('hit', 0.6, 0.6, 0.08, 45), hitmetal: s('hit', 0.6, 0.8, 0.18, 45), hitbrick: s('hit', 0.6, 0.6, 0.1, 45), case: s('hit', 0.6, 0.3, 0.05, 120), die: s('misc', 0.5, 1.5, 0.15, 160),
  click: s('ui', 0.9, 5, 0, 30), select: s('ui', 0.8, 5, 0, 50), order: s('ui', 0.85, 5, 0, 60), error: s('ui', 0.8, 5, 0, 220), ready: s('ui', 0.8, 5, 0.05, 400), built: s('ui', 0.8, 5, 0.1, 400),
  place: s('ui', 0.75, 5, 0.06, 120), sell: s('ui', 0.9, 5, 0, 200), upgrade: s('ui', 0.85, 5, 0.06, 300), repair: s('ui', 0.85, 5, 0.06, 300), alert: s('ui', 0.75, 6, 0.3, 9000), lowPower: s('ui', 0.8, 6, 0.1, 9000),
};
export const sndOf = (group: string): Snd => SND[group] ?? SND[group.replace(/(US|DE|SU|JP)$/, '')] ?? s('misc', 0.7, 1, 0.1, 40);

export const NAT: Record<Faction, string> = { solar: 'US', ferro: 'DE', boreal: 'SU', viboras: 'JP', uk: 'UK', italia: 'IT' };
/** chance de um fuzileiro soltar uma rajada de submetralhadora (MP40, PPSh…) em vez do tiro de fuzil */
const SMG_MIX: Record<Faction, number> = { solar: 0.15, ferro: 0.28, boreal: 0.35, viboras: 0.08, uk: 0.2, italia: 0.18 };

/** nações sem gravação própria usam a arma mais parecida: Lee-Enfield, Sten e Bren; Carcano, Beretta e Breda */
const GUNS: Record<string, { rifle: string; smg: string; mg: string }> = { UK: { rifle: 'SU', smg: 'DE', mg: 'JP' }, IT: { rifle: 'JP', smg: 'US', mg: 'DE' } };
/** Que gravação toca quando `unit`, da nação `f`, dispara. */
export function gunFor(k: ProjectileKind | 'flame', unit?: Kind, f: Faction = 'solar'): string {
  const nat = NAT[f], n = (w: 'rifle' | 'smg' | 'mg') => w + (GUNS[nat]?.[w] ?? nat);
  switch (unit) {
    case 'rifle': return n(Math.random() < SMG_MIX[f] ? 'smg' : 'rifle');
    case 'commando': return n('smg');
    case 'sniper': return 'sniper';
    case 'buggy': case 'moto': case 'bunker': case 'heli': return n('mg');
    case 'flak': return 'flak';
    case 'aa': return 'bofors';
    case 'tank': case 'turret': case 'semovente': case 'mortar': return 'shell';
    case 'prism': case 'cryo': case 'titan': return 'heavy';
    case 'artillery': case 'cannon': case 'fortress': return 'howitzer';
    case 'mlrs': return 'katyusha';
    case 'bomber': return 'whistle';
    default: return k === 'bullet' ? n('rifle') : k === 'laser' ? 'shell' : k;
  }
}
export const LOOPS = ['tank', 'truck', 'tracks', 'prop', 'bomber', 'feet', 'fire', 'war', 'ambfield', 'ambwind'] as const;
export type Loop = typeof LOOPS[number];
/** volume cheio de cada laço contínuo */
export const LOOP_VOL: Record<Loop, number> = { tank: 0.5, truck: 0.4, tracks: 0.35, prop: 0.45, bomber: 0.55, feet: 0.4, fire: 0.4, war: 0.5, ambfield: 0.8, ambwind: 0.7 };
