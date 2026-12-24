import * as THREE from 'three';
import type { Biome } from '../config';
// Chão fotográfico: Poly Haven (CC0), preparado por tools/arte/texturas.py
const URL_ = import.meta.glob('../assets/ground/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const url = (n: string) => URL_[`../assets/ground/${n}.webp`];

/** camadas de cada bioma: [base, variação, terra batida, estrada] e a cor média (enquanto a foto carrega) */
export type GroundSet = Biome | 'town' | 'city';
export const LAYERS: Record<GroundSet, string[]> = {
  grass: ['grama', 'grama2', 'terra', 'pedra'],
  autumn: ['folhas', 'folhas2', 'solo', 'trilha'],
  snow: ['neve', 'neve2', 'lama', 'solo'],
  desert: ['areia', 'areia2', 'cascalho', 'estrada'],
  town: ['areia', 'areia2', 'cascalho', 'calcamento'],
  city: ['terra', 'solo', 'pedra', 'calcamento'],
};
const MEAN: Record<string, [number, number, number]> = {
  grama: [98, 97, 61], grama2: [116, 104, 68], terra: [104, 84, 60], pedra: [94, 87, 76], areia: [160, 134, 96], areia2: [142, 120, 90], cascalho: [138, 114, 84], estrada: [126, 106, 80],
  neve: [208, 213, 220], neve2: [172, 177, 186], lama: [86, 78, 68], folhas: [120, 84, 50], folhas2: [118, 98, 54], solo: [86, 70, 52], trilha: [82, 66, 50], calcamento: [124, 108, 86],
};
const imgs = new Map<string, Promise<HTMLImageElement>>();
const load = (n: string) => {
  let p = imgs.get(n);
  if (!p) { p = new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url(n); }); imgs.set(n, p); }
  return p;
};
/** adianta o download do chão enquanto o jogador ainda está no menu */
export const preloadGround = (set: GroundSet) => { for (const n of LAYERS[set]) { load(n).catch(() => {}); load(n + '_n').catch(() => {}); } };

export interface GroundTex { col: THREE.DataArrayTexture; nor: THREE.DataArrayTexture; mean: THREE.Vector3[]; dispose(): void }
/** duas texturas em camadas: cor (sRGB) e relevo (normal X, normal Y, altura) */
export function groundTextures(set: GroundSet, low: boolean, aniso: number): GroundTex {
  const names = LAYERS[set], S = low ? 512 : 768, N = low ? 256 : 512;
  const mk = (s: number, srgb: boolean) => {
    const d = new Uint8Array(s * s * 4 * 4), t = new THREE.DataArrayTexture(d, s, s, 4);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return { d, t };
  };
  const col = mk(S, true), nor = mk(N, false);
  names.forEach((n, k) => {
    const m = MEAN[n]; for (let i = S * S * 4 * k, e = i + S * S * 4; i < e; i += 4) { col.d[i] = m[0]; col.d[i + 1] = m[1]; col.d[i + 2] = m[2]; col.d[i + 3] = 255; }
  });
  nor.d.fill(128); col.t.needsUpdate = nor.t.needsUpdate = true;
  let dead = false;
  const px = (im: HTMLImageElement, w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  Promise.all(names.map(async (n, k) => {
    const [a, b] = await Promise.all([load(n), load(n + '_n')]); if (dead) return;
    col.d.set(px(a, S, S), S * S * 4 * k);
    const p = px(b, N * 3, N), o = N * N * 4 * k;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = o + (y * N + x) * 4, r = y * N * 3; nor.d[i] = p[(r + x) * 4]; nor.d[i + 1] = p[(r + x + N) * 4]; nor.d[i + 2] = p[(r + x + N * 2) * 4]; }
  })).then(() => { if (!dead) col.t.needsUpdate = nor.t.needsUpdate = true; }).catch(e => console.warn('chão: textura não carregou', e));
  const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return { col: col.t, nor: nor.t, mean: names.map(n => new THREE.Vector3(...MEAN[n].map(lin) as [number, number, number])), dispose() { dead = true; col.t.dispose(); nor.t.dispose(); } };
}
