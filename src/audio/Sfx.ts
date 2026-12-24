import type { Faction, Kind, ProjectileKind } from '../config';
import { BUS, DIST, DUCK, gunFor, LOOPS, LOOP_VOL, sndOf, VOICES, type Cat, type Loop } from './soundbank';

/**
 * MOTOR DE SOM — Web Audio API, só com gravações reais (créditos em src/assets/sfx/CREDITS.md).
 *
 *   combate ─┐
 *   motores ─┤
 *   ambiente ┼─► mestre ─► limitador ─► saída        (combate, motores e vinhetas também mandam sinal para o eco)
 *   interface┤
 *   música ──┤   música e combate abaixam sozinhos quando o locutor fala ("ducking")
 *   voz ─────┘
 *
 * O som de longe perde volume e agudos, chega atrasado e com mais eco. Cada categoria tem um teto de vozes: quando lota,
 * o som mais fraco sai para o mais importante entrar. Os números ficam em soundbank.ts.
 */
export interface Spatial { pan?: number; /** 0 = centro da câmera, 1 = borda da tela */ dist?: number; /** 1 = zoom normal; menor = câmera longe */ zoom?: number }
export interface AudioBus { ctx: AudioContext; out: GainNode; rev: GainNode }
export type EngineMix = Partial<Record<Loop, { g: number; pan: number }>>;
type BusName = 'war' | 'engine' | 'amb' | 'ui' | 'voice' | 'music';
interface Voice { cat: Cat; score: number; g: GainNode; src: AudioBufferSourceNode }
interface LoopNode { src: AudioBufferSourceNode; g: GainNode; p: StereoPannerNode | null }

const rnd = Math.random;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const isLoop = (k: string): k is Loop => (LOOPS as readonly string[]).includes(k);
/** folga periódica no fim dos laços: qualquer janela de tamanho (duração − folga) emenda sem estalo, com o atraso de MP3 que for */
const LOOP_PAD = 0.3;

class SfxEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private revIn: GainNode | null = null;
  private buses: Record<BusName, GainNode> | null = null;
  volume = 0.7;
  muted = false;
  private last: Record<string, number> = {};
  private heat: Record<string, number> = {};
  private bufs: Record<string, AudioBuffer[]> = {};
  private lastPick: Record<string, number> = {};
  private voices: Voice[] = [];
  private loops: Partial<Record<Loop, LoopNode>> = {};
  private noise: AudioBuffer | null = null;
  private mixT = 0;
  private pending: Record<string, string[]> = {};
  private raw = new Map<string, Promise<ArrayBuffer | null>>();

  /** Deve ser chamado dentro de um gesto do usuário (toque/clique). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.setup(this.ctx); this.apply();
      const m = this.pending; this.pending = {}; void this.loadFiles(m);
      for (const p of this.packs.splice(0)) void this.loadPack(...p);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private setup(c: AudioContext) {
    const gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const lim = c.createDynamicsCompressor(); // limitador: só segura os picos, não "respira"
    lim.threshold.value = -5; lim.knee.value = 3; lim.ratio.value = 18; lim.attack.value = 0.002; lim.release.value = 0.12; lim.connect(c.destination);
    const master = gain(0, lim);
    const glue = c.createDynamicsCompressor(); // cola os tiros e explosões num só campo de batalha
    glue.threshold.value = -18; glue.knee.value = 12; glue.ratio.value = 3; glue.attack.value = 0.008; glue.release.value = 0.18; glue.connect(master);
    this.buses = { war: gain(BUS.war, glue), engine: gain(BUS.engine, master), amb: gain(BUS.amb, master), ui: gain(BUS.ui, master), voice: gain(BUS.voice, master), music: gain(BUS.music, master) };
    // eco de campo aberto: poucas reflexões espaçadas (colinas, casas) sobre uma cauda escura de 2 s
    const n = Math.floor(c.sampleRate * 2), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { const t = i / n; lp += ((rnd() * 2 - 1) - lp) * (0.42 - 0.36 * t); d[i] = lp * Math.pow(1 - t, 3.4) * Math.min(1, i / (c.sampleRate * 0.03)); }
      for (const [at, a] of [[0.09, 0.5], [0.17, 0.36], [0.29, 0.26], [0.46, 0.15]]) { const k = Math.floor((at + ch * 0.011) * c.sampleRate); for (let j = 0; j < 420; j++) d[k + j] += (rnd() * 2 - 1) * a * (1 - j / 420); }
    }
    const conv = c.createConvolver(); conv.buffer = ir; conv.connect(gain(0.6, master));
    this.revIn = gain(1, conv); this.master = master;
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;
    this.noise = nb;
  }

  // ---------- carregamento ----------
  /** O download começa antes do primeiro toque; só a decodificação espera o navegador liberar o áudio. */
  fetchRaw(url: string) {
    let p = this.raw.get(url);
    if (!p) { p = fetch(url).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null); this.raw.set(url, p); }
    return p;
  }
  /** Decodifica. Laços e músicas em 32 kHz: gastam um terço a menos de memória no celular, sem perda audível. */
  async decode(url: string, long = false): Promise<AudioBuffer | null> {
    const ab = await this.fetchRaw(url), c = this.ctx; if (!ab || !c) return null;
    this.raw.delete(url);
    try {
      const O = window.OfflineAudioContext;
      return await (long && O ? new O(2, 1, 32000) : c).decodeAudioData(ab);
    } catch { return null; }
  }
  async loadFiles(map: Record<string, string[]>) {
    const rank = (k: string) => (/^(click|select|order|rifle|mg|shell|boom)/.test(k) ? 0 : isLoop(k) || k.startsWith('st_') ? 2 : 1);
    const keys = Object.keys(map).sort((a, b) => rank(a) - rank(b));
    for (const k of keys) for (const u of map[k]) void this.fetchRaw(u);
    if (!this.ctx) { Object.assign(this.pending, map); return; }
    await Promise.all(keys.map(async k => {
      const bs = (await Promise.all(map[k].map(u => this.decode(u, isLoop(k))))).filter((b): b is AudioBuffer => !!b);
      if (!bs.length) return;
      this.bufs[k] = bs; if (isLoop(k)) this.startLoop(k, bs[0]);
    }));
  }
  private packs: [string, Record<string, number[][]>, string][] = [];
  /** pacote: várias gravações coladas num arquivo só; `idx` diz onde começa cada uma e o tamanho dela */
  async loadPack(url: string, idx: Record<string, number[][]>, prefix = '') {
    const c = this.ctx, raw = this.fetchRaw(url); if (!c) { this.packs.push([url, idx, prefix]); return; }
    const ab = await raw; if (!ab) return; this.raw.delete(url);
    await Promise.all(Object.entries(idx).map(async ([k, parts]) => {
      const bs = (await Promise.all(parts.map(([at, n]) => c.decodeAudioData(ab.slice(at, at + n)).catch(() => null)))).filter((b): b is AudioBuffer => !!b);
      if (bs.length) this.bufs[prefix + k] = bs;
    }));
  }
  private startLoop(k: Loop, b: AudioBuffer) {
    const c = this.ctx!, src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : null;
    src.buffer = b; src.loop = true; src.loopStart = LOOP_PAD / 2; src.loopEnd = b.duration - LOOP_PAD / 2; g.gain.value = 0;
    const out = this.buses![k === 'war' || k.startsWith('amb') ? 'amb' : 'engine'];
    src.connect(g); if (p) { g.connect(p); p.connect(out); } else g.connect(out);
    src.start(0, LOOP_PAD / 2); this.loops[k] = { src, g, p };
    if (k === this.ambKey) this.fade(k, 1);
  }

  // ---------- reprodução ----------
  private can(key: string, gap: number): boolean {
    const now = performance.now();
    if (!this.ctx || !this.buses || this.muted || this.volume <= 0 || now - (this.last[key] ?? -1e9) < gap) return false;
    this.last[key] = now; return true;
  }
  /** sorteia uma gravação do grupo sem repetir a anterior */
  private pick(k: string): AudioBuffer | undefined {
    const a = this.bufs[k]; if (!a?.length) return undefined;
    let i = Math.floor(rnd() * a.length); if (a.length > 1 && i === this.lastPick[k]) i = (i + 1) % a.length;
    this.lastPick[k] = i; return a[i];
  }
  /** Toca um grupo do banco. Devolve a duração em segundos (0 = não tocou). */
  private play(group: string, o: Spatial = {}, vol = 1, rate = 1, bus: BusName = 'war'): number {
    const S = sndOf(group); if (!this.can(group, S.gap)) return 0;
    const b = this.pick(group), c = this.ctx!; if (!b) return 0;
    const d = clamp(o.dist ?? 0, 0, 3), near = 1 / (1 + Math.pow(d * DIST.rolloff, 2));
    // muitos sons iguais ao mesmo tempo: cada um entra um pouco mais baixo, para a batalha não virar uma parede de ruído
    const now = c.currentTime, h = Math.max(0, (this.heat[group] ?? 0) - (now - (this.last['h' + group] ?? 0)) * 6); this.heat[group] = h + 1; this.last['h' + group] = now;
    const lvl = vol * S.vol * near * (o.zoom ?? 1) / (1 + h * 0.16), score = S.prio * lvl;
    if (lvl < 0.012) return 0;
    const same = this.voices.filter(v => v.cat === S.cat);
    if (same.length >= VOICES[S.cat]) {
      const w = same.reduce((a, v) => (v.score < a.score ? v : a)); if (w.score >= score) return 0;
      w.g.gain.cancelScheduledValues(now); w.g.gain.setTargetAtTime(0, now, 0.012); w.src.stop(now + 0.06); this.voices.splice(this.voices.indexOf(w), 1);
    }
    const src = c.createBufferSource(), g = c.createGain(); src.buffer = b; src.playbackRate.value = rate * (S.cat === 'ui' ? 1 : 0.95 + rnd() * 0.1);
    g.gain.value = lvl * (S.cat === 'ui' ? 1 : 0.9 + rnd() * 0.2);
    let tail: AudioNode = src;
    if (d > 0.3) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.value = Math.max(DIST.minCut, 17000 * Math.exp(-(d - 0.3) * DIST.air)); tail.connect(f); tail = f; }
    tail.connect(g); tail = g;
    if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1) * 0.8; tail.connect(p); tail = p; }
    tail.connect(this.buses![bus]);
    const wet = S.wet + (S.cat === 'ui' ? 0 : Math.min(1, d) * DIST.wet);
    if (wet > 0) { const w = c.createGain(); w.gain.value = wet; tail.connect(w); w.connect(this.revIn!); }
    const v: Voice = { cat: S.cat, score, g, src }; this.voices.push(v);
    src.onended = () => { const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); tail.disconnect(); };
    src.start(now + d * DIST.delay); return b.duration;
  }
  /** abaixa um canal por `hold` segundos e o devolve suavemente */
  private duck(bus: 'music' | 'war', to: number, hold: number) {
    if (!this.buses || !this.ctx) return;
    const p = this.buses[bus].gain, t = this.ctx.currentTime, full = BUS[bus];
    p.cancelScheduledValues(t); p.setTargetAtTime(full * to, t, 0.05); p.setTargetAtTime(full, t + hold, 0.35);
  }
  private fade(k: Loop, g: number, pan = 0, tau = 0.3) {
    const l = this.loops[k], c = this.ctx; if (!l || !c) return;
    l.g.gain.setTargetAtTime(g * LOOP_VOL[k], c.currentTime, tau); l.p?.pan.setTargetAtTime(clamp(pan, -1, 1) * 0.7, c.currentTime, 0.3);
  }

  // ---------- estado geral ----------
  /** app em segundo plano: silencia tudo sem perder o estado */
  suspend() { if (this.ctx?.state === 'running') void this.ctx.suspend(); }
  resume() { if (this.ctx?.state === 'suspended') void this.ctx.resume(); }
  /** canal da trilha musical (Music.ts) */
  get bus(): AudioBus | null { return this.ctx && this.buses && this.revIn ? { ctx: this.ctx, out: this.buses.music, rev: this.revIn } : null; }
  setVolume(v: number) { this.volume = clamp(v, 0, 1); this.apply(); }
  setMuted(m: boolean) { this.muted = m; this.apply(); }
  private apply() { if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02); }

  private ambKey: Loop | null = null;
  /** Som ambiente do mapa: campo com vento e pássaros, ou vento aberto (deserto e neve). */
  ambience(on: boolean, windy = false) {
    if (this.ambKey) this.fade(this.ambKey, 0, 0, 0.6);
    this.ambKey = on ? (windy ? 'ambwind' : 'ambfield') : null;
    if (this.ambKey) this.fade(this.ambKey, 1, 0, 1.2);
  }
  /** Motores, passos, fogo e frente distante: chamado todo quadro com o que está perto da câmera. */
  mix(e: EngineMix, combat: number) {
    if (!this.ctx) return;
    const now = performance.now(); if (now - this.mixT < 120) return; this.mixT = now;
    for (const k of ['tank', 'truck', 'tracks', 'prop', 'bomber', 'feet', 'fire'] as const) this.fade(k, 1 - Math.exp(-(e[k]?.g ?? 0)), e[k]?.pan ?? 0);
    this.fade('war', 0.16 + 0.84 * clamp(combat, 0, 1), 0, 1.2);
    if (this.ambKey) this.fade(this.ambKey, 1 - 0.75 * clamp(combat * 1.4, 0, 1), 0, 1); // os pássaros se calam na batalha
  }
  /** Silencia os motores (fim de partida / pausa). */
  quiet() { this.mixT = 0; this.mix({}, 0); this.fade('war', 0); this.mixT = 0; }

  // ---------- combate ----------
  /** Disparo: a gravação depende de quem atira e da nação (Mosin e PPSh soviéticos, MG42 alemã, Arisaka japonês…). */
  shoot(kind: ProjectileKind | 'flame', o?: Spatial, unit?: Kind, f?: Faction) {
    const g = gunFor(kind, unit, f), dur = this.play(g, o);
    if (dur && unit === 'artillery' && this.bufs.whistle) setTimeout(() => this.play('whistle', { ...o, dist: (o?.dist ?? 0) + 0.35 }, 0.7), 420);
    if (dur && (o?.dist ?? 0) < 0.35 && /^(mg|rifle|smg)/.test(g) && rnd() < 0.3) setTimeout(() => this.play('case', o), 260);
  }
  boom(size: number, o?: Spatial) {
    const s = size < 0.8 ? 0 : size < 1.4 ? 1 : size < 2.2 ? 2 : 3;
    if (this.play('boom' + s, o) && s >= 2 && (o?.dist ?? 0) < 1) this.duck('music', DUCK.boomMusic, 0.35);
  }
  /** prédio desaba: estrondo, vigas, tijolos caindo */
  collapse(o?: Spatial) { this.play('collapse', o); }
  /** projétil acerta: terra (padrão), chapa de aço ou alvenaria */
  hit(o?: Spatial, m: 'dirt' | 'metal' | 'brick' = 'dirt') { this.play('hit' + m, o); }
  die(o?: Spatial) { this.play('die', o); }
  /** formação de bombardeiros passando sobre o alvo */
  raid(o?: Spatial) { this.play('bomberpass', o); for (const t of [2200, 2600, 3100]) setTimeout(() => { this.last.whistle = 0; this.play('whistle', o, 1, 0.85 + rnd() * 0.3); }, t); }

  // ---------- vinhetas da orquestra (abaixam a música enquanto tocam) ----------
  private sting(k: string, gap: number, vol = 0.8) {
    if (!this.can(k, gap)) return;
    const b = this.pick('st_' + k), c = this.ctx!; if (!b) return;
    this.duck('music', DUCK.stingMusic, b.duration * 0.7);
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(this.buses!.ui); s.start();
  }
  /** sequência de abates: só nas marcas que importam, para não cansar */
  streak(n: number) { if (n === 4 || n === 7 || n === 10 || (n > 10 && n % 5 === 0)) this.sting('streak', 7000, 0.7); }
  objective() { this.sting('objective', 400); }
  /** abertura da missão */
  slam() { this.sting('start', 800, 0.95); }
  /** nova onda inimiga: metais graves e tímpanos */
  wave() { this.sting('wave', 3000, 0.9); }
  rank() { this.sting('rank', 6000, 0.45); }
  win() { this.sting('win', 1500, 1); }
  lose() { this.sting('lose', 1500, 1); }

  // ---------- interface: máquina de escrever, catraca, martelo, sino e registradora de verdade ----------
  private ui(k: string, vol = 1) { this.play(k, {}, vol, 1, 'ui'); }
  click() { this.ui('click'); }
  select() { this.ui('select'); }
  order() { this.ui('order'); }
  error() { this.ui('error'); }
  ready() { this.ui('ready'); }
  built() { this.ui('built'); }
  place() { this.ui('place'); }
  repair() { this.ui('repair'); }
  sell() { this.ui('sell'); }
  upgrade() { this.ui('upgrade'); }
  /** sirene antiaérea de manivela: base sob ataque */
  alert() { this.ui('alert'); }
  /** gerador perdendo força */
  lowPower() { this.ui('lowPower'); }

  // ---------- voz ----------
  private vSrc: AudioBufferSourceNode | null = null;
  /** Fala gravada do locutor/tropas (chave sem o prefixo `v_`). Interrompe a anterior. Devolve a duração, ou 0 se não houver gravação. */
  speak(key: string, vol: number, delay = 0): number {
    const c = this.ctx, b = this.pick('v_' + key); if (!c || !b || !this.buses) return 0;
    try { this.vSrc?.stop(); } catch { /* já terminou */ }
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(this.buses.voice);
    s.start(c.currentTime + delay); this.vSrc = s;
    this.duck('music', DUCK.voiceMusic, b.duration + delay); if (vol > 0.9) this.duck('war', DUCK.voiceWar, b.duration + delay);
    return b.duration + delay;
  }
  /** chiado de rádio de campanha antes do locutor */
  radio() {
    const c = this.ctx; if (!c || !this.buses || this.muted) return;
    for (const [at, dur, v] of [[0, 0.06, 0.1], [0.1, 0.03, 0.14]]) {
      const t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise;
      f.type = 'bandpass'; f.frequency.value = 1700 + rnd() * 500; f.Q.value = 0.9; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.buses.voice); s.start(t, rnd() * 0.8, dur + 0.02);
    }
  }
  /** para testes: quantos grupos estão decodificados e quantas vozes tocam agora */
  stats() { return { groups: Object.keys(this.bufs).length, voices: this.voices.length, loops: Object.keys(this.loops).length, state: this.ctx?.state }; }
}

export const sfx = new SfxEngine();

const files = import.meta.glob(['../assets/sfx/*.mp3', '../assets/music/st_*.mp3'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const groups: Record<string, string[]> = {};
for (const [path, url] of Object.entries(files)) {
  const n = path.split('/').pop()!.replace('.mp3', '');
  (groups[/^boom\d_/.test(n) ? n.slice(0, 5) : n.startsWith('st_') ? n : n.replace(/\d+$/, '')] ??= []).push(url);
}
void sfx.loadFiles(groups);
