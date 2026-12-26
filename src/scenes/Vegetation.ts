import * as THREE from 'three';
import { TILE, WORLD_H, WORLD_W, type Biome } from '../config';
import copas from '../assets/nature/copas.webp?url';
import capim from '../assets/nature/capim.webp?url';
import pedras from '../assets/nature/pedras.webp?url';
import { withFow } from './FogOfWar';
import { ROCK_MESHES } from './rockMeshes';
import { hash2, vnoise, type Splat } from './Terrain';
import type { Pt2 } from '../ui/sprites';

/** Ajuste fino da vegetação */
export const VEG = {
  /** balanço ao vento (unidades no topo da copa) e velocidade */
  sway: 0.9, swaySpeed: 1.25,
  /** tufos de capim por qualidade gráfica */
  grass: { low: 0, med: 4200, high: 11000 },
  /** recorte da folha (menor = copa mais cheia de longe) */
  alphaTest: 0.36,
  /** quanto a copa se abre quando há tropa atrás dela (0 = nunca, 1 = some) */
  reveal: 0.78,
};

const loader = new THREE.TextureLoader(), texs = new Map<string, THREE.Texture>();
const tex = (u: string, a = 4) => { let t = texs.get(u); if (!t) { t = loader.load(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = a; texs.set(u, t); } return t; };
const time = { value: 0 };
/** relógio do vento (chamado a cada quadro) */
export const windTime = (t: number) => { time.value = t; };

class Cards {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = [];
  /** retângulo com dois lados; a normal vem do volume da copa, então a luz é macia como numa árvore cheia */
  quad(o: THREE.Vector3, ax: THREE.Vector3, ay: THREE.Vector3, uv: [number, number, number, number], nrm: (p: THREE.Vector3) => THREE.Vector3, shade: (p: THREE.Vector3) => number) {
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => o.clone().addScaledVector(ax, a).addScaledVector(ay, b)), T = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    for (const k of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) { const q = P[k], m = nrm(q), s = shade(q); this.p.push(q.x, q.y, q.z); this.n.push(m.x, m.y, m.z); this.u.push(T[k][0], T[k][1]); this.c.push(s, s, s); }
  }
  add(g: THREE.BufferGeometry, uv: [number, number, number, number], s: number) {
    const h = g.index ? g.toNonIndexed() : g, a = h.getAttribute('position'), n = h.getAttribute('normal'), t = h.getAttribute('uv');
    for (let i = 0; i < a.count; i++) { this.p.push(a.getX(i), a.getY(i), a.getZ(i)); this.n.push(n.getX(i), n.getY(i), n.getZ(i)); this.u.push(uv[0] + t.getX(i) * (uv[2] - uv[0]), uv[1] + t.getY(i) * (uv[3] - uv[1])); this.c.push(s, s, s); }
  }
  geo() {
    const g = new THREE.BufferGeometry(), f = (a: number[], k: number) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.u, 2)); g.setAttribute('color', f(this.c, 3)); return g;
  }
}
const BARK: [number, number, number, number] = [0.008, 0.008, 0.046, 0.046], V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const CELL = (i: number): [number, number, number, number] => { const x = (i % 2) * 0.5, y = i < 2 ? 0.5 : 0; return [x + 0.03, y + 0.03, x + 0.47, y + 0.47]; };

/** árvore de folha larga: tronco, galhos e uma copa feita de vários lóbulos de folhagem (silhueta irregular) */
export function leafTree(seed: number, cards = 26, R = 12, H = 19, trunk = 12): THREE.BufferGeometry {
  const k = new Cards(), r = (i: number) => hash2(seed, i, 77), mid = V(0, H, 0);
  k.add(new THREE.CylinderGeometry(0.8, 1.7, trunk, 6).translate(0, trunk / 2, 0), BARK, 0.8);
  for (let i = 0; i < 3; i++) k.add(new THREE.CylinderGeometry(0.35, 0.75, 9, 4).translate(0, 4.5, 0).rotateZ(0.75).rotateY(i * 2.1 + r(i) * 1.2).translate(0, trunk * 0.72, 0), BARK, 0.7);
  const lobes = [0, 1, 2, 3, 4].map(i => { const a = i * 1.72 + r(i + 30) * 0.9, d = i ? R * (0.42 + r(i + 40) * 0.24) : 0; return { c: V(Math.cos(a) * d, H + (i ? (r(i + 60) - 0.62) * R * 0.75 : R * 0.3), Math.sin(a) * d), s: R * (i ? 0.36 + r(i + 70) * 0.2 : 0.5) }; });
  for (let i = 0; i < cards; i++) {
    const L = lobes[i % lobes.length], j = Math.floor(i / lobes.length), per = Math.ceil(cards / lobes.length);
    const y = 1 - (j + 0.4) / per * 1.35, ph = j * 2.39996 + i * 1.3, q = Math.sqrt(Math.max(0, 1 - y * y)), d = V(Math.cos(ph) * q, y, Math.sin(ph) * q);
    const o = L.c.clone().addScaledVector(d, L.s * 0.55), s = L.s * (0.92 + r(i + 80) * 0.4);
    const face = d.clone().add(V((r(i + 110) - 0.5) * 0.8, 0.45, (r(i + 140) - 0.5) * 0.8)).normalize(), ax = V(0, 1, 0).cross(face); if (ax.lengthSq() < 0.01) ax.set(1, 0, 0); ax.normalize();
    const ay = face.clone().cross(ax), rot = r(i + 170) * 6.28, c = Math.cos(rot) * s, z = Math.sin(rot) * s, tone = (r(i + 200) - 0.5) * 0.16;
    k.quad(o, ax.clone().multiplyScalar(c).addScaledVector(ay, z), ay.clone().multiplyScalar(c).addScaledVector(ax, -z), CELL(i % 3), p => p.clone().sub(L.c).normalize().multiplyScalar(0.75).add(p.clone().sub(mid).normalize().multiplyScalar(0.4)).add(V(0, 0.5, 0)).normalize(),
      p => 0.5 + tone + 0.62 * Math.min(1, Math.max(0, (p.y - (H - R * 0.7)) / (R * 1.5))) + 0.38 * Math.min(1, Math.max(0, p.clone().sub(L.c).dot(d) / L.s)));
  }
  return k.geo();
}
/** pinheiro: andares de galhos caídos, cada galho um cartão com raminhos fotografados */
export function pineTree(seed: number, tiers = 6, per = 7): THREE.BufferGeometry {
  const k = new Cards(), r = (i: number) => hash2(seed, i, 99), H = 31;
  k.add(new THREE.CylinderGeometry(0.35, 1.5, H * 0.94, 6).translate(0, H * 0.47, 0), BARK, 0.62);
  for (let t = 0; t < tiers; t++) for (let i = 0; i < per; i++) {
    const f = t / (tiers - 1), L = (10.6 - f * 7.6) * (0.85 + r(t * 9 + i) * 0.3), a = (i + t * 0.5 + (r(t * 7 + i + 60) - 0.5) * 0.35) / per * 6.283, y = 6.5 + f * (H - 9.5);
    const dir = V(Math.cos(a), -0.42 + f * 0.5, Math.sin(a)).normalize(), side = V(-Math.sin(a), 0, Math.cos(a)), o = V(0, y, 0).addScaledVector(dir, L * 0.5);
    k.quad(o, side.multiplyScalar(L * 0.44), dir.clone().multiplyScalar(L * 0.54), CELL(3), p => V(p.x, 5.5, p.z).normalize(), p => 0.55 + 0.75 * Math.min(1, Math.hypot(p.x, p.z) / (L + 0.01)) * (0.75 + f * 0.35));
  }
  for (let i = 0; i < 2; i++) k.quad(V(0, H - 2.4, 0), V(Math.cos(i * 1.57) * 2.6, 0, Math.sin(i * 1.57) * 2.6), V(0, 4.4, 0), CELL(3), p => V(p.x, 3, p.z).normalize(), () => 1.15);
  return k.geo();
}
/** moita baixa */
export function bush(seed: number): THREE.BufferGeometry {
  const k = new Cards(), r = (i: number) => hash2(seed, i, 55);
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + r(i), s = 0.62 + r(i + 9) * 0.25, lay = i > 3; k.quad(V(Math.cos(a) * 0.32, lay ? 0.62 : 0.42, Math.sin(a) * 0.32), V(Math.cos(a + 1.5) * s, 0, Math.sin(a + 1.5) * s), lay ? V(Math.cos(a) * s, 0.25, Math.sin(a) * s) : V(0, s * 0.85, 0), CELL(i % 3), p => V(p.x, 0.7, p.z).normalize(), p => 0.55 + 0.6 * Math.max(0, p.y)); }
  return k.geo();
}
function tuft(cell: number): THREE.BufferGeometry {
  // touceira irregular: folhas espalhadas e inclinadas para a câmera do jogo (que olha sempre do sul)
  const k = new Cards();
  for (let i = 0; i < 6; i++) {
    const r = (n: number) => hash2(cell * 7 + i, n, 66), c = Math.floor(r(1) * 4), uv: [number, number, number, number] = [c * 0.25 + 0.004, 0.004, c * 0.25 + 0.246, 0.98];
    const a = (r(2) - 0.5) * 1.3, h = 0.36 + r(3) * 0.2, wd = 0.42 + r(4) * 0.22, up = V(-Math.sin(a) * 0.35, 0.8, -Math.cos(a) * 0.55 - 0.1).normalize();
    k.quad(V((r(5) - 0.5) * 1.9, 0, (r(6) - 0.5) * 1.7).addScaledVector(up, h), V(Math.cos(a) * wd, 0, Math.sin(a) * wd), up.multiplyScalar(h), uv, () => V(0, 1, 0), p => 0.8 + 0.55 * Math.max(0, p.y));
  }
  return k.geo();
}

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** folhagem com vento; `snow` cobre a parte de cima de cada galho */
export function leafMaterial(kind: 'copa' | 'capim', snow = 0): THREE.MeshStandardMaterial {
  const key = kind + snow; let m = mats.get(key); if (m) return m;
  m = new THREE.MeshStandardMaterial({ map: tex(kind === 'copa' ? copas : capim), alphaTest: VEG.alphaTest, vertexColors: true, roughness: 0.88, metalness: 0, envMapIntensity: 0.35 });
  const hgt = kind === 'copa' ? 'position.y / 24.0' : 'position.y * 0.6';
  m.onBeforeCompile = sh => {
    withFow(sh); sh.uniforms.vTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float vTime; varying float vUp;${kind === 'copa' ? ' varying float vHide; uniform sampler2D fowMap; uniform vec2 fowSize;' : ''}`).replace('#include <project_vertex>', `
vUp = normal.y;
${kind === 'copa' ? 'vHide = 0.0;' : ''}
#ifdef USE_INSTANCING
{ vec3 ip = instanceMatrix[3].xyz;${kind === 'copa' ? ' vHide = texture2D(fowMap, ip.xz / fowSize).b * smoothstep(3.0, 11.0, position.y);' : ''} float ph = ip.x * 0.021 + ip.z * 0.017, wh = ${hgt};
  float gust = 0.55 + 0.45 * sin(vTime * 0.37 + ph * 0.6), w = wh * wh * ${VEG.sway.toFixed(2)} * gust / length(instanceMatrix[0].xyz)${kind === 'capim' ? ' * 1.6' : ''};
  transformed.x += sin(vTime * ${VEG.swaySpeed.toFixed(2)} + ph + position.z * 0.12) * w; transformed.z += cos(vTime * ${(VEG.swaySpeed * 0.83).toFixed(2)} + ph * 1.3 + position.x * 0.12) * w * 0.7; }
#endif
#include <project_vertex>`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vUp;${kind === 'copa' ? ' varying float vHide;' : ''}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>${kind === 'copa' ? `
if (vHide * ${VEG.reveal.toFixed(2)} > fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;` : ''}${snow ? `\nfloat sn = smoothstep(0.3, 0.75, vUp + (diffuseColor.g - 0.16) * 2.2) * ${snow.toFixed(2)}; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.86), sn);` : ''}`);
  };
  m.customProgramCacheKey = () => 'folha' + key; mats.set(key, m); return m;
}
let rockMat: THREE.MeshStandardMaterial | null = null;
export const rockMaterial = () => (rockMat ??= new THREE.MeshStandardMaterial({ map: tex(pedras), bumpMap: tex(pedras), bumpScale: 2.2, roughness: 0.86, metalness: 0, envMapIntensity: 0.4 }));
export function rockGeometry(i: number): THREE.BufferGeometry {
  const r = ROCK_MESHES[i], g = new THREE.BufferGeometry(), u = r.u.map((v, k) => (k % 2 ? 1 - v : (i + Math.min(0.998, Math.max(0.002, v))) / 3));
  g.setAttribute('position', new THREE.Float32BufferAttribute(r.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(r.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(r.i); return g;
}

/** pedrisco: 20 triângulos bastam para o tamanho na tela */
export function pebbleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position'), u = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) { const k = 0.8 + hash2(p.getX(i), p.getZ(i), p.getY(i)) * 0.4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7 + 0.4, p.getZ(i) * k); u.setXY(i, 0.4 + u.getX(i) * 0.2, 0.2 + u.getY(i) * 0.6); }
  g.computeVertexNormals(); return g;
}

/** malhas instanciadas em blocos do mapa: a câmera só desenha os blocos à vista */
export function scatter(geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cols: THREE.Color[] | null, shadow: boolean, blocks = 4): THREE.InstancedMesh[] {
  const cell = new Map<number, number[]>(); const bw = WORLD_W / blocks, bh = WORLD_H / blocks;
  list.forEach((m, i) => { const k = Math.min(blocks - 1, Math.max(0, Math.floor(m.elements[14] / bh))) * blocks + Math.min(blocks - 1, Math.max(0, Math.floor(m.elements[12] / bw))); const a = cell.get(k); if (a) a.push(i); else cell.set(k, [i]); });
  return [...cell.values()].map(ids => {
    const im = new THREE.InstancedMesh(geo, mat, ids.length); ids.forEach((i, k) => { im.setMatrixAt(k, list[i]); if (cols) im.setColorAt(k, cols[i]); });
    im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); return im;
  });
}

const GRASS_TINT: Record<Biome, string[]> = { grass: ['#e6e0a8', '#d2d69a', '#f0dfae', '#c4cc92'], autumn: ['#ffc886', '#f0b070', '#e0a060', '#f0d090'], snow: ['#a89a88', '#b8a890', '#8f8474'], desert: ['#ffe4b0', '#ffd89c', '#f0d0a0'] };
/** capim: nasce em manchas onde o solo é bom, some em estrada, base, água e pedra */
export function growGrass(sp: Splat, biome: Biome, count: number, bases: Pt2[], blocked: (x: number, z: number) => boolean): THREE.InstancedMesh[] {
  if (!count) return [];
  const thin = biome === 'desert' ? 0.22 : biome === 'snow' ? 0.13 : 1, n = Math.round(count * thin * Math.min(1, (WORLD_W / (128 * TILE)) ** 2 + 0.25)), out: THREE.Matrix4[][] = [[], [], [], []], cols: THREE.Color[][] = [[], [], [], []], tint = GRASS_TINT[biome].map(c => new THREE.Color(c));
  const Y = V(0, 1, 0);
  for (let k = 0, made = 0; k < n * 5 && made < n; k++) {
    const x = hash2(k, 1, 301) * WORLD_W, z = hash2(k, 2, 301) * WORLD_H, w = sp.at(x, z), patch = vnoise(x / 95, z / 95, 88) * 0.7 + vnoise(x / 30, z / 30, 89) * 0.3;
    if (w[1] > 0.4 || w[2] > 0.05 || w[3] > 0.08 || patch < 0.46 + (biome === 'grass' ? 0 : 0.06) || blocked(x, z)) continue;
    if (bases.some(b => Math.hypot(b.x - x, b.y - z) < 210)) continue;
    const t = k % 4, s = (4.4 + hash2(k, 3, 301) * 3.6) * (0.75 + patch * 0.5);
    out[t].push(new THREE.Matrix4().compose(V(x, -0.3, z), new THREE.Quaternion().setFromAxisAngle(Y, hash2(k, 4, 301) * 6.28), V(s * 1.15, s * (0.75 + hash2(k, 5, 301) * 0.5), s * 1.15)));
    cols[t].push(tint[Math.floor(hash2(k, 6, 301) * tint.length)].clone().multiplyScalar(0.9 + hash2(k, 7, 301) * 0.35)); made++;
  }
  return out.flatMap((l, t) => (l.length ? scatter(tuft(t), leafMaterial('capim'), l, cols[t], false, 5) : []));
}
