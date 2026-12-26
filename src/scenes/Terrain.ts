import * as THREE from 'three';
import { MAP_H, MAP_W, TILE, WORLD_H, WORLD_W, type Biome } from '../config';
import { withFow } from './FogOfWar';
import { MIRROR, REALISM, rippleTexture } from './Realism';
import { groundTextures } from './groundTex';
import { terrainRuts, type Pt2 } from '../ui/sprites';

/** Ajuste fino do chão */
export const TERRAIN = {
  /** quantas unidades do mundo cada fotografia cobre (1 tile = 32) */
  repeat: 118,
  /** força do relevo das fotografias */
  relief: 0.62,
  /** nitidez da transição entre camadas (maior = borda mais recortada pelas pedras e pelo capim) */
  edge: 0.42,
  /** variação de claro e escuro em escala larga */
  macro: 0.34,
  /** água: cor rasa, cor funda, tamanho e velocidade das ondas */
  shallow: 0x3a4a38, deep: 0x0c1a1a, waves: 0.34, waveSpeed: 0.55,
  /** resolução do mapa de camadas (pixels por lado) */
  splat: 768,
};

export const hash2 = (x: number, y: number, s = 0) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
export const vnoise = (x: number, y: number, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  const p = hash2(xi, yi, s), q = hash2(xi + 1, yi, s), r = hash2(xi, yi + 1, s), t = hash2(xi + 1, yi + 1, s);
  return p + (q - p) * u + (r - p) * v + (p - q - r + t) * u * v;
};
const fbm = (x: number, y: number, s = 0) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.15;
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface Splat { tex: THREE.DataTexture; /** pesos no ponto do mundo: [variação, terra, estrada, água] 0–1 */ at(x: number, z: number): [number, number, number, number] }

/** Mapa de camadas: R = variação do solo, G = terra batida, B = estrada, A = água (0,5 na margem). */
export function buildSplat(terrain: Uint8Array, oil: Uint16Array, bases: Pt2[], road: Pt2[], low: boolean): Splat {
  const S = low ? 512 : TERRAIN.splat, d = new Uint8Array(S * S * 4), k = WORLD_W / S;
  // estrada: traços concêntricos fazem a borda macia (sem ctx.filter, que o Safari não tem)
  const rc = document.createElement('canvas'); rc.width = rc.height = S; const g = rc.getContext('2d', { willReadFrequently: true })!;
  if (road.length) {
    g.scale(S / WORLD_W, S / WORLD_H); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,0.16)';
    for (let i = 0; i < 14; i++) { g.lineWidth = 84 - i * 5; g.beginPath(); road.forEach((p, n) => (n ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); }
  }
  const rd = g.getImageData(0, 0, S, S).data;
  const T = (x: number, y: number, f: (t: number, i: number) => number, out: number) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? out : f(terrain[y * MAP_W + x], y * MAP_W + x));
  const bil = (u: number, v: number, f: (t: number, i: number) => number) => { const x = Math.floor(u - 0.5), y = Math.floor(v - 0.5), a = u - 0.5 - x, b = v - 0.5 - y; return (T(x, y, f, 0) * (1 - a) + T(x + 1, y, f, 0) * a) * (1 - b) + (T(x, y + 1, f, 0) * (1 - a) + T(x + 1, y + 1, f, 0) * a) * b; };
  const isW = (t: number) => (t === 2 ? 1 : 0), isO = (_: number, i: number) => (oil[i] > 0 ? 1 : 0), isR = (t: number) => (t === 1 ? 1 : 0);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, wx = (x + 0.5) * k, wz = (y + 0.5) * k, u = wx / TILE, v = wz / TILE;
    const jit = (vnoise(wx / 34, wz / 34, 3) - 0.5) * 0.9, water = bil(u + jit * 0.5, v + jit * 0.4, isW);
    const n1 = fbm(wx / 360, wz / 360, 11), n2 = fbm(wx / 210, wz / 210, 23), r = rd[i + 3] / 255;
    let earth = sm(0.6, 0.76, n2) * 0.85;
    earth = Math.max(earth, bil(u + jit, v - jit, isO) * 1.25, bil(u, v, isR) * 0.72, sm(0.02, 0.3, water), sm(0.12, 0.55, r) * 0.95);
    for (const b of bases) { const q = Math.hypot(b.x - wx, b.y - wz) + (n2 - 0.5) * 190; earth = Math.max(earth, 1 - sm(120, 265, q)); }
    d[i] = 255 * sm(0.42, 0.66, n1); d[i + 1] = 255 * Math.min(1, earth); d[i + 2] = 255 * sm(0.35, 0.95, r) * (1 - 0.75 * sm(0.55, 0.78, vnoise(wx / 58, wz / 58, 91) * 0.65 + vnoise(wx / 19, wz / 19, 92) * 0.35)); d[i + 3] = 255 * Math.min(1, water);
  }
  const tex = new THREE.DataTexture(d, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, at(x, z) { const i = (Math.min(S - 1, Math.max(0, Math.floor(z / k))) * S + Math.min(S - 1, Math.max(0, Math.floor(x / k)))) * 4; return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, d[i + 3] / 255]; } };
}

/** marcas por cima do chão (cinza 50% = neutro): sulcos de pneu, óleo derramado, fuligem e terra remexida */
function marks(bases: Pt2[], oil: Uint16Array, road: Pt2[], bump: boolean) {
  const c = document.createElement('canvas'), s = Math.min(1, 2048 / WORLD_W); c.width = WORLD_W * s; c.height = WORLD_H * s;
  const g = c.getContext('2d')!; g.scale(s, s); g.fillStyle = '#808080'; g.fillRect(0, 0, WORLD_W, WORLD_H);
  const blot = (x: number, y: number, r: number, col: string, a: number, sq = 1, rot = 0) => { g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, sq); const q = g.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(0.55, `rgba(${col},${a * 0.6})`); q.addColorStop(1, `rgba(${col},0)`); g.fillStyle = q; g.fillRect(-r, -r, r * 2, r * 2); g.restore(); };
  terrainRuts(g, bases, oil, bump ? 'bump' : 'color', 'grass');
  // rodeiras da estrada
  if (road.length) for (const o of [-9, 9]) {
    g.beginPath(); road.forEach((p, i) => { const q = road[Math.min(road.length - 1, i + 1)], b = road[Math.max(0, i - 1)], dx = q.x - b.x, dy = q.y - b.y, L = Math.hypot(dx, dy) || 1, x = p.x - dy / L * o, y = p.y + dx / L * o; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.lineCap = 'round'; g.lineWidth = 7; g.strokeStyle = bump ? 'rgba(0,0,0,0.3)' : 'rgba(58,48,36,0.3)'; g.stroke();
  }
  if (!bump) {
    for (let i = 0; i < oil.length; i++) if (oil[i] > 0) { // óleo encharcando a terra
      const x = (i % MAP_W + 0.5) * TILE, y = (Math.floor(i / MAP_W) + 0.5) * TILE, h = hash2(i % MAP_W, Math.floor(i / MAP_W), 5);
      blot(x, y, 30, '40,34,28', 0.42); for (let k = 0; k < 3; k++) blot(x + (hash2(i, k, 6) - 0.5) * 30, y + (hash2(i, k, 7) - 0.5) * 30, 5 + hash2(i, k, 8) * 10, '14,11,9', 0.7, 0.5 + h * 0.5, h * 6);
    }
    for (const b of bases) for (let k = 0; k < 14; k++) blot(b.x + (hash2(k, b.x, 31) - 0.5) * 330, b.y + (hash2(k, b.x, 32) - 0.5) * 330, 9 + hash2(k, b.x, 33) * 24, k % 3 ? '56,48,38' : '26,23,20', 0.4, 0.6, k);
    for (let k = 0; k < 60; k++) blot(hash2(k, 3, 71) * WORLD_W, hash2(k, 4, 71) * WORLD_H, 24 + hash2(k, 5, 71) * 60, '44,38,32', 0.34, 0.5 + hash2(k, 6, 71) * 0.5, k);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t;
}

export interface Ground { mesh: THREE.Mesh; splat: Splat; tick(t: number): void; dispose(): void }

export function buildGround(o: { terrain: Uint8Array; oil: Uint16Array; biome: Biome; town: boolean; city?: boolean; bases: Pt2[]; road: Pt2[]; low: boolean; aniso: number; sky: THREE.Color; /** chão encharcado: 0 = seco, 1 = cheio de poças */ wet?: number }): Ground {
  const G = groundTextures(o.city ? 'city' : o.town ? 'town' : o.biome, o.low, o.aniso), sp = buildSplat(o.terrain, o.oil, o.bases, o.road, o.low);
  const map = marks(o.bases, o.oil, o.road, false), bump = o.low ? null : marks(o.bases, o.oil, o.road, true);
  const time = { value: 0 };
  const m = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.6, roughness: 0.95, metalness: 0, envMapIntensity: 0.5, color: o.biome === 'snow' ? 0xc4ccd8 : 0xffffff });
  const wetK = o.low ? 0 : o.wet ?? 0, P = TERRAIN, f = (n: number) => n.toFixed(4), v = (c: THREE.Vector3 | THREE.Color) => { const a = c.toArray(); return `vec3(${f(a[0])},${f(a[1])},${f(a[2])})`; };
  m.onBeforeCompile = sh => {
    withFow(sh); Object.assign(sh.uniforms, { gCol: { value: G.col }, gNor: { value: G.nor }, gSplat: { value: sp.tex }, gTime: time, gRip: { value: rippleTexture() } }, MIRROR);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
varying vec2 vG; uniform sampler2DArray gCol, gNor; uniform sampler2D gSplat, gRip, gMir; uniform mat4 gMirM; uniform float gTime, gMirK; uniform vec3 gSky;
float gWater, gRough, gPud = 0.0, gDamp = 0.0; vec3 gN, gRef = vec3(0.0);
float gBlend(float w, float ha, float hb) { return smoothstep(0.5 - ${f(0.5 - P.edge)}, 0.5 + ${f(0.5 - P.edge)}, w + (hb - ha) * ${f(P.edge)} * (1.0 - abs(w * 2.0 - 1.0))); }`)
      .replace('#include <map_fragment>', `
vec2 gU = vG / ${f(P.repeat)}, gU2 = mat2(0.8, 0.6, -0.6, 0.8) * vG / ${f(P.repeat * 1.9)};
vec4 gS = texture2D(gSplat, vG / vec2(${f(WORLD_W)}, ${f(WORLD_H)}));
vec4 n0 = texture(gNor, vec3(gU, 0.0)), n1 = texture(gNor, vec3(gU, 1.0)), n2 = texture(gNor, vec3(gU * 1.15, 2.0)), n3 = texture(gNor, vec3(gU * 1.55, 3.0));
float gMac = texture(gNor, vec3(gU2 * 0.11, 0.0)).b * 0.6 + texture(gNor, vec3(gU * 0.043, 2.0)).b * 0.4;
gS.r = clamp(gS.r + (gMac - 0.5) * 0.7, 0.0, 1.0);
vec3 gC = mix(texture(gCol, vec3(gU, 0.0)).rgb, texture(gCol, vec3(gU2, 0.0)).rgb, 0.38); vec3 gNn = n0.rgb;
float a = gBlend(gS.r, gNn.b, n1.b); gC = mix(gC, texture(gCol, vec3(gU, 1.0)).rgb, a); gNn = mix(gNn, n1.rgb, a);
a = gBlend(clamp(gS.g + (gMac - 0.5) * 0.5 * step(0.02, gS.g), 0.0, 1.0), gNn.b, n2.b); gC = mix(gC, texture(gCol, vec3(gU * 1.15, 2.0)).rgb, a); gNn = mix(gNn, n2.rgb, a);
a = gBlend(gS.b, gNn.b, n3.b); gC = mix(gC, texture(gCol, vec3(gU * 1.55, 3.0)).rgb, a); gNn = mix(gNn, n3.rgb, a);
gC *= 1.0 + (gMac - 0.5) * ${f(P.macro * 2)};
gC *= mix(0.72, 1.08, smoothstep(0.15, 0.6, gNn.b));   // frestas mais escuras
gC *= texture2D(map, vMapUv).rgb * 2.0;
gN = vec3((gNn.r - 0.5) * 2.0, 0.0, -(gNn.g - 0.5) * 2.0) * ${f(P.relief)};
gRough = mix(0.96, 0.7, gS.b * smoothstep(0.42, 0.72, gNn.b));   // topo das pedras do calçamento, polido pelo uso
float wet = smoothstep(0.12, 0.5, gS.a); gC *= mix(1.0, 0.5, wet); gRough = mix(gRough, 0.45, wet);
${wetK > 0 ? `float pB = texture2D(gRip, vG / 690.0).b * 0.62 + texture2D(gRip, vG / 263.0 + 0.37).b * 0.38 + (0.5 - gNn.b) * 0.12;
float pG = max(gS.g * 0.95, gS.b * 0.8) * (1.0 - wet), pH = smoothstep(${f(0.74 - wetK * 0.14)}, ${f(0.83 - wetK * 0.14)}, pB) * pG, pW = smoothstep(${f(0.812 - wetK * 0.14)}, ${f(0.83 - wetK * 0.14)}, pB) * smoothstep(0.3, 0.6, pG);
gC *= mix(1.0, 0.56, pH) * mix(1.0, 0.5, pW); gPud = pW; gDamp = pH; gRough = mix(mix(gRough, 0.2, pH * 0.85), 0.04, pW); gN *= 1.0 - 0.94 * pW;   // barro úmido em volta, poça lisa no meio` : ''}
gWater = smoothstep(0.47, 0.55, gS.a + (gNn.b - 0.5) * 0.05);
if (gWater > 0.001) {
  vec2 w1 = vG / 176.0 + vec2(gTime, gTime * 0.6) * ${f(P.waveSpeed * 0.035)}, w2 = vG / 71.0 - vec2(gTime * 0.7, -gTime) * ${f(P.waveSpeed * 0.05)};
  vec2 wv = ((texture2D(gRip, w1).rg - 0.5) * 1.1 + (texture2D(gRip, w2).rg - 0.5) * 0.9) * ${f(P.waves)};
  float dp = smoothstep(0.5, 0.86, gS.a); vec3 wc = mix(gC * vec3(0.8, 0.95, 0.82) + ${v(new THREE.Color(P.shallow))} * 0.35, ${v(new THREE.Color(P.deep))}, sqrt(dp)); // no raso aparece o fundo
  vec3 vd = normalize(cameraPosition - vec3(vG.x, 0.0, vG.y)); vec3 wn = normalize(vec3(wv.x, 1.0, wv.y));
  float fr = clamp(pow(1.0 - max(dot(vd, wn), 0.0), 3.0) * 1.6 + 0.1, 0.0, 0.8);
  vec4 mq = gMirM * vec4(vG.x, 0.0, vG.y, 1.0), mr = gMirK > 0.0 ? textureLod(gMir, mq.xy / mq.w + wv * ${f(REALISM.mirror.ripple / P.waves)} * vec2(1.0, 1.6), 0.6) : vec4(0.0);
  gRef = gWater * mix(gSky * fr * 0.7, mr.rgb * gMirK, mr.a); wc *= 1.0 - max(fr * 0.6, mr.a * gMirK * 0.8);
  wc += 0.16 * smoothstep(0.62, 0.53, gS.a) * smoothstep(0.42, 0.7, gMac + 0.12 * sin(gTime * 1.4 + vG.x * 0.05 + vG.y * 0.07)); // espuma na margem
  gC = mix(gC, wc, gWater); gN = mix(gN, vec3(wv.x, 0.0, wv.y), gWater); gRough = mix(gRough, 0.09, gWater);
}
${wetK > 0 ? `if (gDamp > 0.01) { // poça espelha nítido; barro úmido espelha borrado
  vec4 mq = gMirM * vec4(vG.x, 0.0, vG.y, 1.0), mr = gMirK > 0.0 ? textureLod(gMir, mq.xy / mq.w, mix(${f(REALISM.mirror.blur)}, 0.0, gPud)) : vec4(0.0);
  float ds = 1.0 - gWater, rk = mix(gDamp * 0.22, 0.85, gPud) * ds; gRef += mix(gSky * 0.2, mr.rgb * gMirK, mr.a) * rk; gC *= 1.0 - rk * mix(0.25, 0.8, mr.a);
}` : ''}
diffuseColor.rgb *= gC;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gRef;')
      .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(normalize(vec3(gN.x, 1.0, gN.z)), 0.0)).xyz);\n${bump ? 'vec3 gFlat = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(normal, gFlat, gWater));' : ''}`);
  };
  m.customProgramCacheKey = () => 'chao' + (bump ? 1 : 0) + wetK + WORLD_W + o.sky.getHexString();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W, WORLD_H), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(WORLD_W / 2, 0, WORLD_H / 2); mesh.receiveShadow = true;
  return { mesh, splat: sp, tick(t) { time.value = t; }, dispose() { G.dispose(); sp.tex.dispose(); map.dispose(); bump?.dispose(); m.dispose(); mesh.geometry.dispose(); } };
}

// ---------- crateras ----------
const craterMats: THREE.MeshStandardMaterial[] = [];
export const CRATER_KINDS = 3;
/** decalque de cratera com relevo de verdade (mapa de normais): cova funda, borda erguida e terra espalhada em raios */
export function craterMaterial(kind: number): THREE.MeshStandardMaterial {
  if (craterMats[kind]) return craterMats[kind];
  const S = 256, H = new Float32Array(S * S), c = document.createElement('canvas'), n = document.createElement('canvas'); c.width = c.height = n.width = n.height = S;
  const cg = c.getContext('2d')!, ng = n.getContext('2d')!, ci = cg.createImageData(S, S), ni = ng.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, th = Math.atan2(v, u), cx = Math.cos(th), sy = Math.sin(th);
    const R = 0.52 * (1 + (fbm(cx * 1.6 + 9 + kind * 7, sy * 1.6 + 9, 40 + kind) - 0.5) * 0.55), r = Math.hypot(u, v), t = r / R;
    const gr = fbm(u * 9 + 20, v * 9 + 20, 50 + kind), ray = fbm(cx * 5 + 30, sy * 5 + 30, 60 + kind);
    const bowl = t < 0.8 ? -1 + (t / 0.8) ** 2 * 1.35 : 0.35 * Math.max(0, 1 - (t - 0.8) / 0.75), i = y * S + x, p = i * 4;
    H[i] = bowl + (gr - 0.5) * 0.34 * sm(1.9, 0.7, t);
    const rim = sm(0.55, 0.85, t) * sm(1.45, 0.95, t), dark = sm(0.85, 0.1, t);
    const L = (0.62 + gr * 0.6) * (1 - dark * 0.62) * (1 + rim * 0.35);
    ci.data[p] = 84 * L; ci.data[p + 1] = 71 * L; ci.data[p + 2] = 56 * L;
    ci.data[p + 3] = 255 * Math.min(1, Math.max(sm(1.28, 0.92, t + (gr - 0.5) * 0.5), sm(1.95, 1.0, t) * sm(0.38, 0.62, ray * 0.6 + gr * 0.4) * 0.85)) * sm(1, 0.86, r);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const at = (a: number, b: number) => H[Math.min(S - 1, Math.max(0, b)) * S + Math.min(S - 1, Math.max(0, a))], dx = (at(x + 1, y) - at(x - 1, y)) * 15, dy = (at(x, y + 1) - at(x, y - 1)) * 15, l = Math.hypot(dx, dy, 1), p = (y * S + x) * 4;
    ni.data[p] = 127.5 - dx / l * 127.5; ni.data[p + 1] = 127.5 + dy / l * 127.5; ni.data[p + 2] = 127.5 + 127.5 / l; ni.data[p + 3] = 255;
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const normalMap = new THREE.CanvasTexture(n); normalMap.anisotropy = 4;
  return (craterMats[kind] = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 0.4 }));
}
/** crateras antigas do mapa (instanciadas), longe das bases, da água e da estrada */
export function oldCraters(sp: Splat, bases: Pt2[], n: number, spots: { x: number; z: number; r: number }[]): THREE.InstancedMesh[] {
  const list: THREE.Matrix4[][] = Array.from({ length: CRATER_KINDS }, () => []);
  for (let k = 0; k < n; k++) {
    const x = 60 + hash2(k, 7, 41) * (WORLD_W - 120), z = 60 + hash2(k, 8, 41) * (WORLD_H - 120), s = (k % 5 === 0 ? 52 + hash2(k, 9, 41) * 46 : 18 + hash2(k, 9, 41) * 26), w = sp.at(x, z);
    if (w[3] > 0.05 || bases.some(b => Math.hypot(b.x - x, b.y - z) < 270)) continue;
    spots.push({ x, z, r: s * 0.8 });
    list[k % CRATER_KINDS].push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.12 + (k % 7) * 0.01, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash2(k, 10, 41) * 6.28), new THREE.Vector3(s, 1, s)));
  }
  const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  return list.map((l, k) => { const im = new THREE.InstancedMesh(geo, craterMaterial(k), Math.max(1, l.length)); l.forEach((m, i) => im.setMatrixAt(i, m)); im.count = l.length; im.receiveShadow = true; im.frustumCulled = false; return im; });
}
