import { tr } from '../i18n';
import { type Biome, MAP_W, MAP_H, TILE, WORLD_W, WORLD_H, TEAM_COLORS, Team } from '../config';
import type { World } from '../systems/World';

/** por quantos segundos o minimapa pulsa no local de um ataque */
export const PING_SECS = 5;
const S_BASE = 6; // pixels por tile no canvas interno (64×64 → 384 px, nítido em tela de celular); mapas maiores usam menos px por tile
/** cores do terreno no mapa: chão, elevação, água */
type RGB = [number, number, number];
const INK: Record<Biome, { land: RGB; rock: RGB; water: RGB }> = {
  grass: { land: [112, 116, 72], rock: [78, 76, 56], water: [62, 88, 96] }, desert: { land: [166, 138, 94], rock: [116, 92, 62], water: [70, 96, 100] },
  snow: { land: [186, 190, 184], rock: [120, 126, 124], water: [84, 112, 126] }, autumn: { land: [138, 108, 62], rock: [92, 72, 48], water: [66, 88, 92] },
};
export class Minimap {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private off: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private img: ImageData;
  private dragging = false;
  private S = 3;

  private ink: (typeof INK)[Biome];
  constructor(private world: World, private me: Team, private onNav: (wx: number, wy: number) => void) {
    this.ink = INK[world.biome];
    this.canvas = document.createElement('canvas');
    this.S = MAP_W > 64 ? (S_BASE * 64) / MAP_W : S_BASE;
    this.canvas.width = MAP_W * this.S; this.canvas.height = MAP_H * this.S;
    this.canvas.className = 'minimap';
    this.ctx = this.canvas.getContext('2d')!;
    this.off = document.createElement('canvas');
    this.off.width = MAP_W; this.off.height = MAP_H;
    this.offCtx = this.off.getContext('2d')!;
    this.img = this.offCtx.createImageData(MAP_W, MAP_H);
    const nav = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      if (!this.world.teams[this.me].low) this.onNav(nx * WORLD_W, ny * WORLD_H);
    };
    this.canvas.addEventListener('pointerdown', e => { this.dragging = true; this.canvas.setPointerCapture(e.pointerId); nav(e); });
    this.canvas.addEventListener('pointermove', e => { if (this.dragging) nav(e); });
    const end = () => { this.dragging = false; };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  draw(cam: { x: number; y: number; w: number; h: number }) {
    const w = this.world, c = this.ctx, S = this.S;
    const W = this.canvas.width, H = this.canvas.height;
    if (w.teams[this.me].low) {
      // sem energia o radar apaga: mapa em branco com o aviso
      c.fillStyle = '#1a1d13'; c.fillRect(0, 0, W, H); c.fillStyle = '#f08a7e'; c.font = "700 34px 'Barlow Semi Condensed', sans-serif"; c.textAlign = 'center'; c.fillText(tr('Radar sem energia'), W / 2, H / 2 + 11);
      return;
    }
    const d = this.img.data;
    for (let i = 0; i < MAP_W * MAP_H; i++) {
      let r = 26, g = 29, b = 19; // área não explorada
      if (w.explored[i]) {
        const t = w.terrain[i], K = this.ink;
        [r, g, b] = t === 1 ? K.rock : t === 2 ? K.water : K.land;
        if (w.crystal[i] > 20) { r = 32; g = 26; b = 20; } else if (w.crystalMax[i] > 0) { r *= 0.8; g *= 0.78; b *= 0.72; }
        const n = 0.95 + 0.1 * (((i * 2654435761) >>> 24) / 255); r *= n; g *= n; b *= n; // textura de papel
        if (!w.visible[i]) { r = r * 0.5 + 13; g = g * 0.5 + 14; b = b * 0.5 + 9; }
      }
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
    this.offCtx.putImageData(this.img, 0, 0);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(this.off, 0, 0, W, H);
    // quadrícula de carta militar
    c.strokeStyle = 'rgba(26,29,19,.22)'; c.lineWidth = 1; c.beginPath(); for (let k = 1; k < 8; k++) { const q = Math.round(W * k / 8) + 0.5; c.moveTo(q, 0); c.lineTo(q, H); c.moveTo(0, q); c.lineTo(W, q); } c.stroke();
    for (const e of w.entities) {
      if (!e.alive || !w.isVisible(e)) continue;
      const mine = e.team === this.me, tc = TEAM_COLORS[e.team];
      c.fillStyle = tc.main;
      if (e.building) { c.fillRect(e.tx * S, e.ty * S, e.def.w * S, e.def.h * S); c.strokeStyle = mine ? '#ece6d4' : tc.light; c.lineWidth = 1.5; c.strokeRect(e.tx * S + 0.5, e.ty * S + 0.5, e.def.w * S - 1, e.def.h * S - 1); }
      else { const x = e.x / WORLD_W * W, y = e.y / WORLD_H * H; c.fillStyle = 'rgba(20,18,12,.7)'; c.beginPath(); c.arc(x, y, 5.4, 0, 6.3); c.fill(); c.fillStyle = tc.main; c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.fill(); }
    }
    // ping de ataque: anéis vermelhos pulsando onde a base/unidade foi atingida (alerta dura PING_SECS)
    const a = w.lastAlert[this.me], age = w.time - Math.max(...w.lastWarn[this.me]);
    if (a && age >= 0 && age < PING_SECS) {
      const px = a.x / WORLD_W * W, py = a.y / WORLD_H * H;
      for (let k = 0; k < 2; k++) {
        const f = ((age * 1.6 + k * 0.5) % 1);
        c.strokeStyle = `rgba(255,70,55,${(1 - f) * 0.95})`; c.lineWidth = 4;
        c.beginPath(); c.arc(px, py, 8 + f * 44, 0, Math.PI * 2); c.stroke();
      }
      c.fillStyle = '#ff4637'; c.beginPath(); c.arc(px, py, 5, 0, Math.PI * 2); c.fill();
    }
    c.strokeStyle = '#ece6d4'; c.lineWidth = 3;
    c.strokeRect(cam.x / WORLD_W * W, cam.y / WORLD_H * H, cam.w / WORLD_W * W, cam.h / WORLD_H * H);
  }
}

