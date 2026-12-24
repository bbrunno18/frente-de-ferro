import { sfx } from './Sfx';
import { Storage } from '../systems/Storage';
import { currentLang } from '../i18n';
import type { Faction } from '../config';
import { NAT } from './soundbank';
import index from '../assets/voice/indice.json';

/**
 * Locutor de campo e respostas das unidades, só com falas gravadas (src/assets/voice, feitas por tools/som/vozes.py).
 * O locutor fala o idioma do menu. As tropas respondem na língua do próprio exército (inglês, alemão, russo, japonês)
 * ou, se o jogador preferir, em português. Se uma gravação faltar, entra a voz do aparelho.
 * Cada fala tem prioridade e intervalo mínimo para não virar falatório. Um bip de rádio antecede os avisos.
 */
const files = import.meta.glob('../assets/voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const asked = new Set<string>();
/** baixa um pacote de falas (uma vez só): "locutor-pt", "tropas-de"… */
function need(pack: string) {
  if (asked.has(pack)) return; asked.add(pack);
  const url = files[`../assets/voice/${pack}.mp3`], idx = (index as Record<string, Record<string, number[][]>>)[pack];
  if (url && idx) void sfx.loadPack(url, idx, 'v_');
}
/** volume das falas gravadas: avisos do locutor e respostas das tropas */
export const VOICE_MIX = { narrator: 1.1, troops: 0.72 };
type Line = { pt: string[]; en: string[]; prio: number; cd: number; radio?: boolean };
const L: Record<string, Line> = {
  built: { pt: ['Construção concluída.', 'Obra concluída.'], en: ['Construction complete.'], prio: 2, cd: 2, radio: true },
  inf: { pt: ['Unidade pronta.', 'Tropas prontas para o combate.', 'Reforços chegaram.'], en: ['Unit ready.', 'Reinforcements have arrived.'], prio: 1, cd: 4, radio: true },
  veh: { pt: ['Veículo pronto.', 'Blindado pronto para a batalha.'], en: ['Vehicle ready.'], prio: 1, cd: 4, radio: true },
  air: { pt: ['Aeronave pronta.', 'Esquadrão pronto para decolar.'], en: ['Aircraft ready.'], prio: 1, cd: 4, radio: true },
  attack: { pt: ['Nossa base está sob ataque!', 'Base sob ataque!', 'O inimigo atacou a base!'], en: ['Our base is under attack!'], prio: 4, cd: 18, radio: true },
  contact: { pt: ['Tropas sob fogo inimigo!', 'Contato inimigo!'], en: ['Troops under fire!', 'Enemy contact!'], prio: 2, cd: 25, radio: true },
  harv: { pt: ['Caminhão-tanque sob ataque!'], en: ['Fuel truck under attack!'], prio: 3, cd: 14, radio: true },
  lowpower: { pt: ['Energia baixa.'], en: ['Low power.'], prio: 3, cd: 20, radio: true },
  rank: { pt: ['Unidade promovida.'], en: ['Unit promoted.'], prio: 1, cd: 8, radio: true },
  wave: { pt: ['Forças inimigas se aproximando.'], en: ['Enemy forces approaching.'], prio: 3, cd: 10, radio: true },
  spready: { pt: ['Apoio de fogo pronto.'], en: ['Fire support ready.'], prio: 3, cd: 30, radio: true },
  splaunch: { pt: ['Ataque autorizado.'], en: ['Strike authorized.'], prio: 3, cd: 5, radio: true },
  lost: { pt: ['Unidade perdida.', 'Perdemos homens.'], en: ['Unit lost.'], prio: 1, cd: 12, radio: true },
  bldlost: { pt: ['Construção perdida.', 'Perdemos uma construção.'], en: ['Building lost.'], prio: 3, cd: 6, radio: true },
  captured: { pt: ['Construção capturada.'], en: ['Building captured.'], prio: 3, cd: 4, radio: true },
  funds: { pt: ['Créditos insuficientes.'], en: ['Insufficient funds.'], prio: 2, cd: 6, radio: true },
  win: { pt: ['Missão cumprida.', 'Vitória.'], en: ['Mission accomplished.'], prio: 5, cd: 1, radio: true },
  lose: { pt: ['Missão fracassada.'], en: ['Mission failed.'], prio: 5, cd: 1, radio: true },
  airfull: { pt: ['Aeródromo lotado.'], en: ['Airfield full.'], prio: 2, cd: 6, radio: true },
  // respostas das tropas (as falas gravadas ficam em grupos como selInfDE, moveVehSU, atkAirJP)
  selInf: { pt: ['Às ordens!'], en: ['Yes, sir!'], prio: 0, cd: 1.6 }, selVeh: { pt: ['Aguardando ordens.'], en: ['Awaiting orders.'], prio: 0, cd: 1.6 }, selAir: { pt: ['Piloto na escuta.'], en: ['Pilot standing by.'], prio: 0, cd: 1.6 },
  move: { pt: ['Em movimento!'], en: ['Moving out!'], prio: 0, cd: 1.4 }, atk: { pt: ['Atacar!'], en: ['Attack!'], prio: 0, cd: 1.4 },
};

class VoiceImpl {
  private last = new Map<string, number>();
  private busyUntil = 0;
  private curPrio = -1;
  private voice: SpeechSynthesisVoice | null = null;
  private ok = typeof window !== 'undefined' && 'speechSynthesis' in window;

  constructor() {
    if (this.ok) { const pick = () => this.pickVoice(); speechSynthesis.onvoiceschanged = pick; pick(); }
  }
  private pickVoice() {
    const lang = currentLang() === 'en' ? 'en' : 'pt';
    const vs = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(lang));
    // prefere vozes masculinas/graves e de português do Brasil quando houver
    this.voice = vs.find(v => /br/i.test(v.lang) && /(male|masculin|daniel|felipe|ricardo|reed|eddy|rocko)/i.test(v.name))
      ?? vs.find(v => /br|us/i.test(v.lang)) ?? vs[0] ?? null;
  }
  /** deixa prontas as falas do locutor e, na partida, as do exército do jogador */
  prepare(f?: Faction) { need(currentLang() === 'en' ? 'locutor-en' : 'locutor-pt'); if (f) need('tropas-' + this.nat(f).toLowerCase()); }
  private nat(f: Faction) { return Storage.data.troopLang === 'mine' ? (currentLang() === 'en' ? 'US' : 'PT') : NAT[f]; }
  enabled() { return Storage.data.voice !== false && !Storage.data.muted && sfx.volume > 0; }

  /** `who`: tropa que responde (nação e tipo); sem ele, é o locutor */
  say(key: string, who?: { faction: Faction; cat: string }) {
    const ln = L[key]; if (!ln || !this.enabled()) return;
    const now = performance.now() / 1000;
    if (now - (this.last.get(key) ?? -99) < ln.cd) return;
    const speaking = now < this.busyUntil;
    if (speaking && ln.prio <= this.curPrio) return; // não atropela fala mais importante
    if (speaking && this.ok) speechSynthesis.cancel();
    this.last.set(key, now);
    const en = currentLang() === 'en';
    if (ln.radio) sfx.radio();
    const kind = who?.cat === 'infantry' ? 'Inf' : who?.cat === 'air' ? 'Air' : 'Veh', nat = who ? this.nat(who.faction) : '';
    this.prepare(who?.faction);
    const dur = sfx.speak(who ? (key.startsWith('sel') ? 'sel' : key) + kind + nat : en ? key + 'EN' : key, who ? VOICE_MIX.troops : VOICE_MIX.narrator, ln.radio ? 0.14 : 0);
    if (dur > 0) { this.curPrio = ln.prio; this.busyUntil = now + dur; return; }
    if (who) return; // pacote ainda baixando: a tropa responde na próxima ordem
    const opts = currentLang() === 'en' ? ln.en : ln.pt, text = opts[Math.floor(Math.random() * opts.length)];
    if (!this.ok) return;
    const u = new SpeechSynthesisUtterance(text);
    if (!this.voice) this.pickVoice();
    if (this.voice) u.voice = this.voice;
    u.lang = currentLang() === 'en' ? 'en-US' : 'pt-BR';
    u.rate = ln.prio === 0 ? 1.1 : 0.95; u.pitch = ln.prio === 0 ? 0.7 : 0.45; // o mais grave que o aparelho permitir
    u.volume = Math.min(1, sfx.volume * (ln.prio === 0 ? 0.7 : 1));
    this.curPrio = ln.prio; this.busyUntil = now + 0.4 + text.length * 0.065;
    u.onend = () => { this.busyUntil = 0; this.curPrio = -1; };
    setTimeout(() => speechSynthesis.speak(u), ln.radio ? 140 : 0);
  }
}
export const voice = new VoiceImpl();

