import { sfx } from './Sfx';

/**
 * TRILHA ORQUESTRAL (composição original, tocada com a orquestra de amostras VSCO-2 CE, CC0).
 * Menu: trompa solo sobre cordas que cresce até a orquestra inteira.
 * Batalha: três gravações do mesmo tamanho tocando sincronizadas; a INTENSIDADE do combate abre e fecha as camadas:
 *   calma (cordas e caixa ao longe) → tensão (cordas em ostinato, caixa de marcha, trompas) → combate (metais, tímpanos, pratos).
 */
type Mood = 'menu' | 'battle';
/** Ajuste fino. `from`/`to`: intensidade (0 a 1) em que a camada começa a entrar e em que está cheia. */
export const LAYERS = [
  { file: 'bat_calma', from: -1, to: 0, vol: 1 },
  { file: 'bat_tensao', from: 0.05, to: 0.3, vol: 1 },
  { file: 'bat_combate', from: 0.32, to: 0.62, vol: 1 },
];
/** segundos para uma camada entrar e para sair (sai devagar: a tensão continua depois do último tiro) */
export const FADE = { in: 0.9, out: 3.5 };
const LOOP: Record<Mood, number> = { menu: 16 * 4 * 60 / 70, battle: 32 * 4 * 60 / 108 }; // duração musical exata do laço (s)
const START = 0.2; // as gravações têm 0,5 s a mais: a emenda cai no mesmo ponto da música, sem estalo

const files = import.meta.glob(['../assets/music/menu.mp3', '../assets/music/bat_*.mp3'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const urlOf = (n: string) => files[`../assets/music/${n}.mp3`];

class MusicEngine {
  volume = 0.5;
  private want: Mood | null = null;
  private cur: { mood: Mood; out: GainNode; g: GainNode[]; src: AudioBufferSourceNode[]; lvl: number[] } | null = null;
  private level = 0;
  private t = 0;

  setVolume(v: number) { this.volume = Math.max(0, Math.min(1, v)); if (this.cur) this.cur.out.gain.setTargetAtTime(this.volume, this.cur.out.context.currentTime, 0.1); }
  /** 0..1: chamada a cada quadro com a intensidade do combate */
  setIntensity(v: number) {
    this.level = v; const c = this.cur, now = performance.now();
    if (!c || c.mood !== 'battle' || now - this.t < 200) return; this.t = now;
    LAYERS.forEach((L, i) => {
      const x = Math.max(0, Math.min(1, (this.level - L.from) / (L.to - L.from))), to = x * x * (3 - 2 * x) * L.vol;
      if (Math.abs(to - c.lvl[i]) < 0.02) return;
      c.g[i].gain.setTargetAtTime(to, c.out.context.currentTime, to > c.lvl[i] ? FADE.in : FADE.out); c.lvl[i] = to;
    });
  }
  play(mood: Mood) {
    if (this.want === mood) return;
    if (!sfx.bus) return; // áudio ainda bloqueado: o próximo toque chama de novo
    this.stop(); this.want = mood; void this.start(mood);
  }
  private async start(mood: Mood) {
    const names = mood === 'menu' ? ['menu'] : LAYERS.map(l => l.file);
    const bufs = await Promise.all(names.map(n => sfx.decode(urlOf(n), true))), bus = sfx.bus;
    if (this.want !== mood) return; // trocou de tela enquanto carregava
    if (!bus || bufs.some(b => !b)) { this.want = null; return; }
    const c = bus.ctx, out = c.createGain(); out.gain.value = 0; out.connect(bus.out); out.gain.setTargetAtTime(this.volume, c.currentTime, 0.8);
    const at = c.currentTime + 0.12, g: GainNode[] = [], src: AudioBufferSourceNode[] = [], lvl: number[] = [];
    bufs.forEach((b, i) => {
      const s = c.createBufferSource(), k = c.createGain(); s.buffer = b; s.loop = true; s.loopStart = START; s.loopEnd = START + LOOP[mood];
      lvl[i] = i === 0 ? 1 : 0; k.gain.value = lvl[i]; s.connect(k); k.connect(out); s.start(at, START); g.push(k); src.push(s);
    });
    this.cur = { mood, out, g, src, lvl };
  }
  stop() {
    this.want = null; const c = this.cur; if (!c) return; this.cur = null;
    const t = c.out.context.currentTime; c.out.gain.cancelScheduledValues(t); c.out.gain.setTargetAtTime(0, t, 0.35);
    for (const s of c.src) s.stop(t + 2); c.src[0].onended = () => c.out.disconnect();
  }
  /** para testes */
  state() { return this.cur ? { mood: this.cur.mood, lvl: this.cur.lvl.map(v => +v.toFixed(2)) } : null; }
}
export const music = new MusicEngine();
