import tijolo from '../assets/nature/tijolo.webp?url';
import zinco from '../assets/nature/zinco.webp?url';
import tabua from '../assets/nature/tabua.webp?url';
import { withFow } from '../scenes/FogOfWar';
import { bevelBox } from '../scenes/Realism';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFS, FACTIONS, Faction, Kind, TILE } from '../config';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Storage } from '../systems/Storage';

// ---------- modelos prontos (GLB) com reserva procedural ----------
/** Cada unidade pode ter um modelo .glb (comprimido com gltf-transform/meshopt). Se o arquivo faltar,
 *  falhar ao carregar ou a opção "Modelos detalhados" estiver desligada, usa o modelo procedural abaixo.
 *  len = comprimento final em px do mundo; yaw = giro para a frente apontar para +X. Licenças: src/assets/models/LICENSES.md */
interface GlbSpec { url: string; len: number; yaw: number }
// Modelos prontos (GLB) com reserva procedural: se o arquivo falhar, a unidade usa o modelo desenhado em código
const GLB: Partial<Record<Kind, GlbSpec>> = {}; // os modelos GLB futuristas saíram: tudo é desenhado em código com visual de 1945
const glbTmpl = new Map<Kind, THREE.Group>();
let glbOn = true;
/** o modo gráfico Baixo usa sempre os modelos procedurais (menos vértices no celular) */
export function setGlbEnabled(on: boolean) { glbOn = on; }
export const glbLoaded = (k: Kind) => glbTmpl.has(k);

export async function preloadModels(ms = 5000): Promise<void> {
  const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder);
  const jobs = (Object.keys(GLB) as Kind[]).map(k => L.loadAsync(GLB[k]!.url).then(g => { glbTmpl.set(k, normalizeGlb(g.scene, GLB[k]!)); }).catch(err => console.warn('modelo', k, 'indisponível, usando procedural', err)));
  await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, ms))]);
}

/** achata a cena do GLB em malhas estáticas (esteiras com esqueleto viram malha comum), gira, escala e assenta no chão */
function normalizeGlb(src: THREE.Object3D, sp: GlbSpec): THREE.Group {
  src.updateMatrixWorld(true);
  const inner = new THREE.Group();
  src.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    // a compressão (meshopt/quantização) guarda posições como inteiros normalizados: converte para float antes de transformar
    for (const name of Object.keys(g.attributes)) {
      if (name === 'skinIndex' || name === 'skinWeight') continue;
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      if (a.array instanceof Float32Array && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
      const n = a.count, k = a.itemSize, arr = new Float32Array(n * k);
      for (let i = 0; i < n; i++) { arr[i * k] = a.getX(i); if (k > 1) arr[i * k + 1] = a.getY(i); if (k > 2) arr[i * k + 2] = a.getZ(i); if (k > 3) arr[i * k + 3] = a.getW(i); }
      g.setAttribute(name, new THREE.BufferAttribute(arr, k));
    }
    const sk = m as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) {
      // assa a pose do esqueleto na própria malha: cada vértice vai para onde os ossos o colocam
      sk.skeleton.update();
      const pos = g.getAttribute('position') as THREE.BufferAttribute, v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); sk.applyBoneTransform(i, v); pos.setXYZ(i, v.x, v.y, v.z); }
      g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
      g.applyMatrix4(m.matrixWorld);
      g.computeVertexNormals();
    } else g.applyMatrix4(m.matrixWorld);
    const mesh = new THREE.Mesh(g, m.material); mesh.name = m.name || o.parent?.name || ''; mesh.userData.shared = true;
    inner.add(mesh);
  });
  inner.rotation.y = sp.yaw; inner.updateMatrixWorld(true);
  let bb = new THREE.Box3().setFromObject(inner);
  const sz = bb.getSize(new THREE.Vector3());
  inner.scale.setScalar(sp.len / Math.max(sz.x, sz.z)); inner.updateMatrixWorld(true);
  bb = new THREE.Box3().setFromObject(inner);
  const c = bb.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -bb.min.y, -c.z);
  const out = new THREE.Group(); out.add(inner); return out;
}

const tintCache = new Map<string, THREE.Material>();
/** pinta o modelo com a paleta militar da facção, pelo nome do material (Main, Main_Dark, Main_Light, Main_Details) */
function tintMat(src: THREE.Material, f: Faction): THREE.Material {
  const key = src.uuid + f; const hit = tintCache.get(key); if (hit) return hit;
  const P = FACTIONS[f], m = (src as THREE.MeshStandardMaterial).clone(), nm = src.name.toLowerCase();
  // corpo: tinta militar neutra; "Main_Light" (faixas, escotilhas): cor da facção; detalhes e esteiras: aço escuro
  const col = nm === 'main' ? body(f, 0.18) : nm.includes('dark') ? new THREE.Color(BODY[f]).multiplyScalar(0.5).getStyle() : nm.includes('light') ? mil(P.main, 0.15) : nm.includes('wheel') ? '#24231f' : '#3a3936';
  if (m.color) m.color.set(col);
  (m as THREE.MeshStandardMaterial).vertexColors = false;
  if ('roughness' in m) { const ms = m as THREE.MeshStandardMaterial; ms.roughness = nm.includes('detail') || nm.includes('wheel') ? 0.55 : 0.62; ms.metalness = nm.includes('detail') || nm.includes('wheel') ? 0.85 : 0.6; ms.envMapIntensity = 0.9; weather(ms, 1.2); }
  tintCache.set(key, m); return m;
}

function glbModel(kind: Kind, f: Faction): THREE.Group | null {
  if (!glbOn || Storage.data.detailModels === false) return null;
  const t = glbTmpl.get(kind); if (!t) return null;
  const g = t.clone(true);
  g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(x => tintMat(x, f)) : tintMat(m.material, f); });
  const bb = new THREE.Box3().setFromObject(g);
  const c = palette(f);
  g.add(sph(1.3, c.accent, bb.min.x + 4, bb.max.y * 0.72, 0)); // farol da facção, identificação rápida em campo
  g.userData.h = Math.round(bb.max.y); g.userData.glb = true;
  return g;
}

/** Modelos 3D procedurais (sem arquivos externos). Frente do modelo = +X; origem no centro, base em y=0. */

// ---------- texturas ----------
let grainTex: THREE.CanvasTexture | null = null;
function grain(): THREE.CanvasTexture {
  if (grainTex) return grainTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 128, 128);
  const img = x.getImageData(0, 0, 128, 128);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 34; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  x.putImageData(img, 0, 0);
  x.strokeStyle = 'rgba(0,0,0,0.30)'; x.lineWidth = 2; x.strokeRect(2, 2, 124, 124);
  x.strokeStyle = 'rgba(255,255,255,0.20)'; x.lineWidth = 1; x.strokeRect(4.5, 4.5, 119, 119);
  x.fillStyle = 'rgba(0,0,0,0.26)';
  for (const [px, py] of [[10, 10], [118, 10], [10, 118], [118, 118], [64, 10], [64, 118]]) { x.beginPath(); x.arc(px, py, 1.7, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(0,0,0,0.11)'; x.lineWidth = 1;
  for (let i = 0; i < 7; i++) { x.beginPath(); const sx = Math.random() * 128, sy = Math.random() * 128; x.moveTo(sx, sy); x.lineTo(sx + Math.random() * 34 - 17, sy + Math.random() * 34 - 17); x.stroke(); }
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, 'rgba(60,48,30,0.12)'); g.addColorStop(1, 'rgba(50,38,20,0.42)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 22; i++) { const sx = Math.random() * 128, sy = Math.random() * 60; const gg = x.createLinearGradient(0, sy, 0, sy + 30 + Math.random() * 50); gg.addColorStop(0, 'rgba(40,30,20,0.22)'); gg.addColorStop(1, 'rgba(40,30,20,0)'); x.fillStyle = gg; x.fillRect(sx, sy, 1 + Math.random() * 2, 80); }
  for (let i = 0; i < 9; i++) { const rx = Math.random() * 128, ry = Math.random() * 128, rr = 2 + Math.random() * 7; const rg = x.createRadialGradient(rx, ry, 0, rx, ry, rr); rg.addColorStop(0, 'rgba(110,60,25,0.38)'); rg.addColorStop(1, 'rgba(110,60,25,0)'); x.fillStyle = rg; x.fillRect(rx - rr, ry - rr, rr * 2, rr * 2); }
  for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(255,255,255,0.10)'; x.fillRect(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 6, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; grainTex = t; return t;
}

let wearTex: THREE.CanvasTexture | null = null;
/** mapa de rugosidade procedural: arranhões, manchas e desgaste nas quinas (verde = rugosidade) */
function wear(): THREE.CanvasTexture {
  if (wearTex) return wearTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b0b0b0'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 26; i++) { const g = x.createRadialGradient(0, 0, 1, 0, 0, 8 + Math.random() * 22); const v = Math.random() < 0.5 ? 255 : 90; g.addColorStop(0, `rgba(${v},${v},${v},0.32)`); g.addColorStop(1, 'rgba(0,0,0,0)'); x.save(); x.translate(Math.random() * 128, Math.random() * 128); x.fillStyle = g; x.fillRect(-30, -30, 60, 60); x.restore(); }
  x.lineWidth = 1;
  for (let i = 0; i < 40; i++) { x.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '40,40,40'},0.25)`; x.beginPath(); const sx = Math.random() * 128, sy = Math.random() * 128; x.moveTo(sx, sy); x.lineTo(sx + Math.random() * 26 - 13, sy + Math.random() * 6 - 3); x.stroke(); }
  x.strokeStyle = 'rgba(255,255,255,0.55)'; x.lineWidth = 3; x.strokeRect(1, 1, 126, 126);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; wearTex = t; return t;
}

const emblemCache = new Map<Faction, THREE.CanvasTexture>();
function emblem(f: Faction): THREE.CanvasTexture {
  const hit = emblemCache.get(f); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!; x.translate(64, 64);
  const star = (r: number, ri: number) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? ri : r; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); };
  if (f === 'solar') {
    // Estados Unidos: estrela branca em círculo azul (insígnia de veículos e aviões aliados)
    x.fillStyle = '#e9e7dc'; x.beginPath(); x.arc(0, 0, 56, 0, 7); x.fill();
    x.fillStyle = '#26344f'; x.beginPath(); x.arc(0, 0, 50, 0, 7); x.fill();
    x.fillStyle = '#e9e7dc'; star(48, 19); x.fill();
  } else if (f === 'ferro') {
    // Alemanha: Balkenkreuz (cruz de traves preta com bordas brancas) — sem símbolos proibidos
    x.fillStyle = '#e6e6e0'; x.fillRect(-54, -18, 108, 36); x.fillRect(-18, -54, 36, 108);
    x.fillStyle = '#141414'; x.fillRect(-48, -11, 96, 22); x.fillRect(-11, -48, 22, 96);
  } else if (f === 'boreal') {
    // União Soviética: estrela vermelha com contorno claro
    x.fillStyle = '#e8e2cf'; star(60, 25); x.fill();
    x.fillStyle = '#b3261e'; star(52, 21); x.fill();
  } else if (f === 'uk') {
    // Reino Unido: cocar da RAF com aro amarelo
    for (const [r, col] of [[56, '#e0b93c'], [48, '#26344f'], [29, '#ece8dc'], [18, '#b3261e']] as const) { x.fillStyle = col; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); }
  } else if (f === 'italia') {
    // Itália: cocar tricolor (verde, branco e vermelho), sem símbolos proibidos
    for (const [r, col] of [[56, '#ece8dc'], [50, '#3f7a4a'], [34, '#ece8dc'], [18, '#b3261e']] as const) { x.fillStyle = col; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); }
  } else {
    // Japão: Hinomaru (disco vermelho com borda branca)
    x.fillStyle = '#ece8dc'; x.beginPath(); x.arc(0, 0, 54, 0, 7); x.fill();
    x.fillStyle = '#b8241c'; x.beginPath(); x.arc(0, 0, 44, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; emblemCache.set(f, t); return t;
}
const flagCache = new Map<Faction, THREE.CanvasTexture>();
/** bandeira da nação para mastros (Alemanha usa estandarte cinza com Balkenkreuz, sem símbolos proibidos) */
function flagTex(f: Faction): THREE.CanvasTexture {
  const hit = flagCache.get(f); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 128; c.height = 80;
  const x = c.getContext('2d')!;
  if (f === 'solar') {
    for (let i = 0; i < 13; i++) { x.fillStyle = i % 2 ? '#ece9df' : '#a3282b'; x.fillRect(0, (i * 80) / 13, 128, 80 / 13 + 0.5); }
    x.fillStyle = '#2a3560'; x.fillRect(0, 0, 54, 43);
    x.fillStyle = '#ece9df'; for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) x.fillRect(4 + k * 8.4 + (r % 2) * 4, 4 + r * 7.6, 2.4, 2.4);
  } else if (f === 'ferro') {
    x.fillStyle = '#6a6c62'; x.fillRect(0, 0, 128, 80);
    x.fillStyle = '#e6e6e0'; x.fillRect(51, 12, 26, 56); x.fillRect(36, 27, 56, 26);
    x.fillStyle = '#141414'; x.fillRect(56, 16, 16, 48); x.fillRect(40, 32, 48, 16);
  } else if (f === 'boreal') {
    x.fillStyle = '#b3261e'; x.fillRect(0, 0, 128, 80);
    x.fillStyle = '#e8c547'; x.translate(22, 18); x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? 4 : 10; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); x.fill();
  } else if (f === 'uk') {
    // Union Jack
    x.fillStyle = '#26396b'; x.fillRect(0, 0, 128, 80);
    const ray = (w: number, col: string, off = 0) => { x.strokeStyle = col; x.lineWidth = w; for (const [a, b, c2, d2] of [[0, 0, 128, 80], [128, 0, 0, 80]]) { x.beginPath(); x.moveTo(a, b + off); x.lineTo(c2, d2 + off); x.stroke(); } };
    ray(16, '#ece9df'); ray(6, '#b3281e');
    x.fillStyle = '#ece9df'; x.fillRect(51, 0, 26, 80); x.fillRect(0, 27, 128, 26);
    x.fillStyle = '#b3281e'; x.fillRect(56, 0, 16, 80); x.fillRect(0, 32, 128, 16);
  } else if (f === 'italia') {
    ['#3f7a4a', '#ece9df', '#b3281e'].forEach((col, i) => { x.fillStyle = col; x.fillRect(i * 42.7, 0, 43, 80); });
  } else {
    x.fillStyle = '#ece8dc'; x.fillRect(0, 0, 128, 80);
    x.fillStyle = '#b8241c'; x.beginPath(); x.arc(64, 40, 24, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; flagCache.set(f, t); return t;
}


/** Desgaste procedural no shader (sem texturas): lama e poeira nas partes baixas e esteiras, manchas de fuligem,
 *  riscos de metal exposto e rugosidade maior onde há sujeira. Usa a posição no mundo, então funciona em qualquer modelo. */
export type Pattern = 'tijolo' | 'zinco' | 'tabua';
/** tamanho da foto no mundo (unidades) por padrão de parede */
const PAT: Record<Pattern, { url: string; size: number }> = { tijolo: { url: tijolo, size: 24 }, zinco: { url: zinco, size: 40 }, tabua: { url: tabua, size: 26 } };
const patTex = new Map<Pattern, THREE.Texture>();
const pattern = (p: Pattern) => { let t = patTex.get(p); if (!t) { t = new THREE.TextureLoader().load(PAT[p].url); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; patTex.set(p, t); } return t; };
export function weather<T extends THREE.MeshStandardMaterial>(m: T, amt = 1, camo?: { a: string; b: string; s: number }, pat?: Pattern): T {
  // projeção pela face: parede usa (lado, altura); telhado usa as ondas descendo a água
  const patGl = pat ? `
vec3 pN = abs(normalize(cross(dFdx(vWPos), dFdy(vWPos)))); vec2 pU = pN.y > 0.35 ? (pN.x > pN.z ? vWPos.zx : vWPos.xz) : (pN.x > pN.z ? vWPos.zy : vWPos.xy);
vec3 pC = texture2D(pTex, pU / ${PAT[pat].size.toFixed(1)}).rgb * 2.0; diffuseColor.rgb *= mix(vec3(1.0), pC * pC, 0.72);
${pat === 'zinco' ? 'float pW = pU.x * 1.35, pF = 1.0 - smoothstep(0.5, 1.6, fwidth(pW)); diffuseColor.rgb *= 1.0 - 0.32 * pF * (0.5 - 0.5 * sin(pW));' : ''}` : '';
  const v3 = (h: string) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
  const camoGl = camo ? `
vec3 cBase = max(diffuse, vec3(0.02));
float cm1 = smoothstep(0.50, 0.55, wN(vLPos * ${camo.s.toFixed(3)} + vec3(3.1, 7.7, 1.3)));
float cm2 = smoothstep(0.57, 0.62, wN(vLPos * ${(camo.s * 1.45).toFixed(3)} + vec3(11.0, 2.0, 5.0)));
diffuseColor.rgb *= mix(vec3(1.0), ${v3(camo.a)} / cBase, cm1);
diffuseColor.rgb *= mix(vec3(1.0), ${v3(camo.b)} / cBase, cm2 * (1.0 - cm1));` : '';
  m.onBeforeCompile = sh => {
    withFow(sh); if (pat) sh.uniforms.pTex = { value: pattern(pat) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vLPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLPos = transformed;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
varying vec3 vLPos;${pat ? '\nuniform sampler2D pTex;' : ''}
float wH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float wN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wH(i), wH(i + vec3(1,0,0)), f.x), mix(wH(i + vec3(0,1,0)), wH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wH(i + vec3(0,0,1)), wH(i + vec3(1,0,1)), f.x), mix(wH(i + vec3(0,1,1)), wH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>${camoGl}${patGl}
float wn = wN(vWPos * 0.32) * 0.6 + wN(vWPos * 1.4) * 0.4;
float wDirt = smoothstep(10.0, 0.5, vWPos.y) * (0.4 + 0.6 * wn) * ${amt.toFixed(2)};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.24, 0.18), wDirt * 0.65);
diffuseColor.rgb *= ${pat ? '0.78 + 0.34 * wn' : '1.12 + 0.46 * wn'};
float wScr = step(0.93, wN(vWPos * vec3(2.6, 0.35, 2.6))) * (1.0 - wDirt) * (1.0 - smoothstep(0.12, 0.5, length(fwidth(vWPos))));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.54, 0.5), wScr * 0.45 * ${amt.toFixed(2)});`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + wDirt * 0.3 - wScr * 0.25, 0.0, 1.0);');
  };
  m.customProgramCacheKey = () => 'weather' + amt + (pat ?? '') + (camo ? camo.a + camo.b + camo.s : '');
  return m;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string | number, o: { metal?: number; rough?: number; emissive?: string | number; ei?: number; opacity?: number; grain?: boolean; /** verniz por cima da pintura (0 a 1) */ coat?: number; pat?: Pattern; camo?: { a: string; b: string; s: number } } = {}): THREE.MeshStandardMaterial {
  const useGrain = o.grain ?? (!o.emissive && (o.opacity ?? 1) >= 1);
  const key = `${color}|${o.metal ?? 0.3}|${o.rough ?? 0.6}|${o.emissive ?? ''}|${o.ei ?? 0}|${o.opacity ?? 1}|${useGrain ? 1 : 0}|${o.camo ? o.camo.a + o.camo.b + o.camo.s : ''}|${o.pat ?? ''}|${o.coat ?? 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new (o.coat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
      ...(o.coat ? { clearcoat: o.coat, clearcoatRoughness: o.coat < 0.4 ? 0.34 : 0.14 } : {}),
      color, metalness: o.metal ?? 0.3, roughness: o.rough ?? 0.6,
      emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 0,
      transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1,
      map: useGrain ? grain() : null,
      roughnessMap: useGrain && (o.metal ?? 0.3) >= 0.3 ? wear() : null,
      bumpMap: useGrain ? wear() : null, bumpScale: 0.6,
      envMapIntensity: 0.55 + (o.metal ?? 0.3) * 0.9,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    if (!o.emissive && (o.opacity ?? 1) >= 1) weather(m, 1, o.camo, o.pat);
    matCache.set(key, m);
  }
  return m;
}

type M = THREE.Material;
/** acabamento dos modelos, conforme a qualidade escolhida: contorno desenhado, quinas biseladas e força da mancha sob a peça */
export const FINISH = { outline: true, bevel: false, blob: 1, coat: 0 };
const box = (w: number, h: number, d: number, m: M, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(FINISH.bevel ? bevelBox(w, h, d) : new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); return o;
};
const cyl = (rt: number, rb: number, h: number, m: M, x = 0, y = 0, z = 0, seg = FINISH.bevel && rb > 3 ? 24 : 14) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.position.set(x, y + h / 2, z); return o;
};
const sph = (r: number, m: M, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, half = false) => {
  const o = new THREE.Mesh(half ? new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(r, 16, 12), m);
  o.position.set(x, y, z); o.scale.set(sx, sy, sz); return o;
};
const cone = (r: number, h: number, m: M, x = 0, y = 0, z = 0, seg = 5) => {
  const o = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), m); o.position.set(x, y + h / 2, z); return o;
};
const prism = (w: number, h: number, d: number, m: M, x = 0, y = 0, z = 0) => {
  const g = new THREE.CylinderGeometry(1, 1, w, 3).toNonIndexed(); g.computeVertexNormals(); // cada água do telhado é plana
  const o = new THREE.Mesh(g, m);
  o.rotation.z = Math.PI / 2; o.rotation.x = -Math.PI / 2; // cumeeira para cima
  o.scale.set(d / 1.74, 1, h / 1.5);
  o.position.set(x, y + h / 2, z);
  return o;
};
/** cano ao longo de +X, começando em x=0 (r1 = ponta, r2 = culatra) */
const barrel = (r1: number, r2: number, len: number, m: M) => {
  const g = new THREE.CylinderGeometry(r1, r2, len, 10).rotateZ(-Math.PI / 2).translate(len / 2, 0, 0);
  return new THREE.Mesh(g, m);
};
/** cilindro deitado com eixo em Z, centro em (x,y,z) */
const roll = (r: number, len: number, m: M, x: number, y: number, z: number, seg = 12) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2), m); o.position.set(x, y, z); return o;
};
const decal = (f: Faction, size: number, x: number, y: number, z: number, ry = 0, rx = 0) => {
  const o = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: emblem(f), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0xa8a8a0, opacity: 0.85 }));
  o.position.set(x, y, z); o.rotation.set(rx, ry, 0); return o;
};

let runwayTex: THREE.CanvasTexture | null = null;
/** pista de asfalto gasto com faixa central tracejada e números de cabeceira */
function runwayTexture(): THREE.CanvasTexture {
  if (runwayTex) return runwayTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 192;
  const x = c.getContext('2d')!;
  x.fillStyle = '#4a4a44'; x.fillRect(0, 0, 256, 192);
  for (let i = 0; i < 900; i++) { const v = 50 + Math.random() * 40; x.fillStyle = `rgba(${v},${v},${v - 4},0.35)`; x.fillRect(Math.random() * 256, Math.random() * 192, 2 + Math.random() * 3, 1 + Math.random() * 2); }
  x.fillStyle = 'rgba(30,26,20,0.35)'; for (let i = 0; i < 6; i++) { x.beginPath(); x.ellipse(40 + Math.random() * 176, 60 + Math.random() * 72, 14 + Math.random() * 18, 6, Math.random(), 0, 7); x.fill(); }
  x.fillStyle = '#d8d4c4'; for (let i = 0; i < 9; i++) x.fillRect(14 + i * 27, 93, 15, 6);
  for (const y0 of [20, 168]) x.fillRect(8, y0, 240, 3);
  for (let k = 0; k < 6; k++) { x.fillRect(8 + k * 7, 40, 4, 24); x.fillRect(8 + k * 7, 128, 4, 24); x.fillRect(244 - k * 7, 40, 4, 24); x.fillRect(244 - k * 7, 128, 4, 24); }
  runwayTex = new THREE.CanvasTexture(c); runwayTex.colorSpace = THREE.SRGBColorSpace; runwayTex.anisotropy = 4; return runwayTex;
}

export interface ModelInfo { height: number; air: boolean }

/** puxa a cor da facção para tons militares: dessatura e mistura com verde-oliva/cinza */
function mil(hex: string, k: number): string {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * (1 - k * 0.75), hsl.l * (1 - k * 0.15));
  c.lerp(new THREE.Color('#57574a'), k * 0.35);
  return '#' + c.getHexString();
}
/** Materiais PBR (ajuste fino): aço pesado em vez de plástico colorido. */
export const PBR = {
  armor: { metal: 0.18, rough: 0.5 },                         // blindagem pintada: tinta não é metal; o brilho vem do verniz por cima
  darkSteel: { color: '#1e2226', metal: 0.85, rough: 0.35 },  // esteiras, canos de canhão, estruturas internas
  glow: { ei: 1.8 },                                          // faróis, visores e núcleos de energia
};

/** pintura de 1945 por nação: base, manchas (a, b), equipamento, uniforme e capacete
 *  EUA verde-oliva liso · Alemanha dunkelgelb com olivgrün e rotbraun · URSS verde 4BO com cal de inverno · Japão cáqui em três tons */
const CAMO: Record<Faction, { base: string; a: string; b: string; gear: string; uni: string; helm: string }> = {
  solar: { base: '#4d5132', a: '#42452b', b: '#595c3b', gear: '#8a7d58', uni: '#5e5839', helm: '#4a4d31' },
  ferro: { base: '#a6935c', a: '#4c5434', b: '#6b4731', gear: '#4f4d3c', uni: '#565a4b', helm: '#4d5145' },
  boreal: { base: '#4a5533', a: '#58643f', b: '#b9bcb0', gear: '#6f6a4c', uni: '#7a7551', helm: '#4b5534' },
  viboras: { base: '#867449', a: '#4f5636', b: '#6b4d31', gear: '#7a6a47', uni: '#8a7b51', helm: '#6e6440' },
  // Reino Unido: SCC 15 verde-oliva com manchas escuras · Itália: amarelo-saariano com verde e castanho
  uk: { base: '#565436', a: '#34362a', b: '#66623f', gear: '#8b8055', uni: '#6b5f3f', helm: '#55563a' },
  italia: { base: '#9c8a58', a: '#5d6a3e', b: '#754f33', gear: '#6d6a48', uni: '#6f7560', helm: '#5f6549' },
};
const BODY: Record<Faction, string> = { solar: CAMO.solar.base, ferro: CAMO.ferro.base, boreal: CAMO.boreal.base, viboras: CAMO.viboras.base, uk: CAMO.uk.base, italia: CAMO.italia.base };
function body(f: Faction, k = 0.1): string { return '#' + new THREE.Color(BODY[f]).lerp(new THREE.Color(mil(FACTIONS[f].main, 0.45)), k).getHexString(); }
const shade = (h: string, k: number) => '#' + new THREE.Color(h).multiplyScalar(k).getHexString();
/** vidro das janelas: de dia reflete o céu e quase não brilha; ao entardecer acende */
const LIT = new THREE.MeshStandardMaterial();
export function setLampLight(on: boolean) {
  LIT.color.set(on ? '#d9c48a' : '#5f6a68'); LIT.emissive.set(on ? '#c99a45' : '#1c2422'); LIT.emissiveIntensity = on ? 0.95 : 0.25; LIT.metalness = on ? 0 : 0.5; LIT.roughness = on ? 0.4 : 0.22;
}
setLampLight(false);
function palette(f: Faction) {
  const P = FACTIONS[f], C = CAMO[f];
  return {
    main: mat(body(f), { metal: PBR.armor.metal, rough: PBR.armor.rough, coat: FINISH.coat, camo: { a: C.a, b: C.b, s: 0.11 } }), // blindagem pintada com desgaste metálico
    light: mat(mil(P.main, 0.35), { metal: 0.3, rough: 0.7 }),
    dark: mat(new THREE.Color(BODY[f]).multiplyScalar(0.55).getStyle(), { metal: 0.45, rough: 0.7 }),
    accent: mat(P.accent, { metal: 0.1, rough: 0.6 }),
    mark: mat(mil(P.main, 0.25), { metal: 0.1, rough: 0.8 }),
    steel: mat('#5d6064', { metal: 0.8, rough: 0.5 }),
    steelD: mat(PBR.darkSteel.color, { metal: PBR.darkSteel.metal, rough: PBR.darkSteel.rough }), // esteiras, canos, estrutura interna
    black: mat('#17191b', { metal: 0.45, rough: 0.75 }),
    concrete: mat('#7a7a72', { metal: 0.05, rough: 0.95 }),
    sand: mat('#6d5f45', { metal: 0, rough: 1 }),
    hazard: mat('#9c8636', { metal: 0.25, rough: 0.75 }),
    lit: LIT, // janelas: vidro escuro de dia, lampião aceso ao entardecer
    slab: mat('#3d3a30', { metal: 0, rough: 1 }), // piso de concreto sujo de terra
    rust: mat('#7d5a43', { metal: 0.3, rough: 0.85, pat: 'zinco' }), // chapa enferrujada
    lamp: mat('#e8dcb4', { metal: 0.2, rough: 0.25, emissive: '#d9b46a', ei: 0.5 }), // faróis de blecaute (pouca luz) // faróis e visores acesos (pegam o bloom)
    red: mat('#b8392c', { metal: 0, rough: 0.5, emissive: '#5a120a', ei: 0.5 }),
    glass: mat('#3c4a50', { metal: 0.85, rough: 0.12, emissive: '#0c1a1f', ei: 0.2, opacity: 0.9, coat: 1 }),
    crystal: mat('#16130f', { metal: 0.3, rough: 0.12 }), // petróleo cru
    skin: mat('#a88a6c', { metal: 0, rough: 0.85 }),
    // materiais de época: madeira, tijolo, zinco corrugado, lona, latão e tambores de combustível
    frame: mat('#a39a82', { metal: 0, rough: 0.9 }), // caixilho pintado
    wood: mat('#5b4631', { metal: 0, rough: 0.92 }),
    brick: mat('#8a4d38', { metal: 0, rough: 0.95, pat: 'tijolo' }),
    plank: mat('#6e573e', { metal: 0, rough: 0.92, pat: 'tabua' }), // parede de tábua (só prédio: o padrão é preso ao mundo)
    zinc: mat('#8b8d85', { metal: 0.45, rough: 0.6, pat: 'zinco' }), // telhado ondulado
    tin: mat('#777a72', { metal: 0.6, rough: 0.55 }),
    canvas: mat('#6a6748', { metal: 0, rough: 1 }),
    brass: mat('#9a7a3c', { metal: 0.85, rough: 0.4 }),
    drum: mat('#3e4831', { metal: 0.5, rough: 0.6 }),
    drumR: mat('#7a3427', { metal: 0.5, rough: 0.6 }),
    helm: mat(C.helm, { metal: 0.35, rough: 0.7 }),
    // equipamento militar
    cloth: mat(C.uni, { metal: 0, rough: 0.95, camo: { a: shade(C.uni, 0.82), b: shade(C.uni, 1.12), s: 0.42 } }),
    gear: mat(C.gear, { metal: 0, rough: 0.92 }),
    boot: mat('#2b2620', { metal: 0.05, rough: 0.85 }),
    gun: mat(PBR.darkSteel.color, { metal: PBR.darkSteel.metal, rough: 0.4 }),
    tire: mat('#1d1d1c', { metal: 0, rough: 0.95 }),
    P,
  };
}

/** janelas iluminadas em fileira: face +Z/-Z (axis 'z') ou +X/-X (axis 'x') */
/** janelas com moldura de madeira e travessa */
function windows(g: THREE.Group, c: ReturnType<typeof palette>, n: number, span: number, y: number, face: number, axis: 'x' | 'z', w = 4.5, h = 3.6) {
  for (let i = 0; i < n; i++) {
    const p = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
    const o = Math.sign(face) * 0.25;
    if (axis === 'z') g.add(box(w + 1.2, h + 1.2, 0.8, c.frame, p, y - 0.6, face - o), box(w, h, 0.8, c.lit, p, y, face), box(0.5, h, 0.9, c.frame, p, y, face + o * 0.4), box(w + 2, 0.7, 1.8, c.frame, p, y - 1, face));
    else g.add(box(0.8, h + 1.2, w + 1.2, c.frame, face - o, y - 0.6, p), box(0.8, h, w, c.lit, face, y, p), box(0.9, h, 0.5, c.frame, face + o * 0.4, y, p), box(1.8, 0.7, w + 2, c.frame, face, y - 1, p));
  }
}

function buildStructure(kind: Kind, f: Faction): THREE.Group {
  const d = DEFS[kind], g = new THREE.Group();
  const W = d.w * TILE, D = d.h * TILE, c = palette(f);
  if (kind === 'wall') {
    g.add(box(TILE - 3, 14, TILE - 3, c.concrete, 0, 0, 0), box(TILE - 1, 3, TILE - 1, c.main, 0, 14, 0), box(TILE - 6, 2, 3, c.steelD, 0, 17, 0));
    g.add(box(TILE - 2, 1.4, 2, c.hazard, 0, 5, (TILE - 3) / 2), box(TILE - 2, 1.4, 2, c.hazard, 0, 5, -(TILE - 3) / 2));
    g.userData.h = 18; return g;
  }
  // ---- defesas de campo (estilo guerra de trincheiras) ----
  if (kind === 'trench') {
    const mud = mat('#2a2219', { metal: 0, rough: 1 }), earth = mat('#4d3f2c', { metal: 0, rough: 1 }), wood = mat('#5b4632', { metal: 0, rough: 0.9 });
    g.add(box(TILE, 0.7, TILE, mud, 0, 0, 0));
    for (let i = -1; i <= 1; i++) g.add(box(TILE - 12, 0.6, 3, wood, 0, 0.7, i * 8)); // estrado de madeira no fundo
    // bordas: barranco de terra com fileira de sacos de areia; as que encostam em outra trincheira somem (vala contínua)
    const side = (rot: number) => {
      const s = new THREE.Group(); s.rotation.y = rot;
      s.add(box(TILE + 2, 3.2, 5, earth, 0, 0, TILE / 2 - 1));
      for (let k = 0; k < 5; k++) s.add(sph(3.4, c.sand, -12 + k * 6, 4.4, TILE / 2 - 1.5, 1, 0.62, 0.8));
      for (let k = 0; k < 4; k++) s.add(sph(3.2, c.sand, -9 + k * 6, 7.4, TILE / 2 - 1.5, 1, 0.6, 0.8));
      g.add(s); return s;
    };
    g.userData.sides = { s: side(0), n: side(Math.PI), e: side(Math.PI / 2), w: side(-Math.PI / 2) };
    g.userData.h = 8; return g;
  }
  if (kind === 'wire') {
    const wood = mat('#4d3b29', { metal: 0, rough: 0.9 }), steel = mat('#5a5852', { metal: 0.8, rough: 0.5 });
    for (const x of [-11, 11]) for (const s0 of [-1, 1]) { const p = box(1.6, 11, 1.6, wood, x, 0, 0); p.rotation.z = s0 * 0.45; g.add(p); }
    for (let k = 0; k < 5; k++) { const t = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.28, 4, 14), steel); t.position.set(-12 + k * 6, 5, 0); t.rotation.y = Math.PI / 2 + (k % 2 ? 0.25 : -0.25); g.add(t); }
    g.add(box(TILE, 0.3, 0.4, steel, 0, 8.5, 0), box(TILE, 0.3, 0.4, steel, 0, 2.2, 0));
    g.userData.h = 9; return g;
  }
  if (kind === 'tanktrap') {
    const rust = mat('#5c4a3b', { metal: 0.7, rough: 0.75 });
    const h = new THREE.Group();
    const beam = (rx: number, ry: number, rz: number) => { const b = box(2.4, 26, 2.4, rust, 0, -13, 0); const p = new THREE.Group(); p.add(b); p.rotation.set(rx, ry, rz); h.add(p); };
    beam(0.95, 0, 0); beam(0, 0, 0.95); beam(0.6, 0.8, -0.6);
    h.position.y = 9; g.add(h);
    g.userData.h = 16; return g;
  }
  if (kind === 'mine') {
    const olive = mat('#3c4231', { metal: 0.4, rough: 0.7 });
    g.add(cyl(6, 6.5, 1.6, olive, 0, 0, 0, 14), cyl(2.2, 2.2, 1, c.steelD, 0, 1.6, 0, 10), cyl(6.8, 6.8, 0.5, mat('#3b3125', { metal: 0, rough: 1 }), 0, 0, 0, 14));
    for (let k = 0; k < 3; k++) { const a = k * 2.09; g.add(box(0.5, 2.2, 0.5, c.steelD, Math.cos(a) * 1.4, 2.4, Math.sin(a) * 1.4)); }
    g.userData.h = 3; return g;
  }
  if (kind === 'bunker') {
    g.add(cyl(14, 16, 4, c.concrete, 0, 0, 0, 6), cyl(12.5, 14, 8, c.concrete, 0, 4, 0, 6), cyl(13.2, 13.2, 1.2, c.black, 0, 7.5, 0, 6), cyl(9, 12.5, 3, c.dark, 0, 12, 0, 6));
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28; g.add(box(6, 3.4, 3.2, c.sand, Math.cos(a) * 17, 0, Math.sin(a) * 17).rotateY(-a + Math.PI / 2)); }
    const head = new THREE.Group(); head.position.y = 15;
    head.add(box(7, 4, 7, c.steelD, 0, 0, 0), box(4, 1.2, 8, c.dark, -2, 4, 0));
    const bar = new THREE.Group(); bar.position.set(3, 2.2, 0); bar.add(barrel(0.9, 1.3, 15, c.black), box(4, 2.4, 3, c.steel, 2, -1.2, 0)); head.add(bar);
    g.add(head); g.userData.head = head; g.userData.barrel = bar; g.userData.h = 22; return g;
  }
  if (kind === 'cannon') {
    g.add(cyl(14, 16, 5, c.concrete, 0, 0, 0, 10), cyl(11, 12, 3, c.steelD, 0, 5, 0, 12), box(TILE - 2, 1.2, 2, c.hazard, 0, 1, TILE / 2 - 2));
    for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.28 + 0.78; g.add(box(4, 6, 4, c.dark, Math.cos(a) * 14, 0, Math.sin(a) * 14)); }
    const head = new THREE.Group(); head.position.y = 9;
    head.add(box(16, 10, 16, c.main, -2, 0, 0), box(10, 2, 14, c.dark, -4, 10, 0), box(5, 6, 17, c.steelD, -11, 2, 0), sph(1.3, c.red, -8, 12.6, 5));
    const bar = new THREE.Group(); bar.position.set(5, 6, 0); bar.rotation.z = 0.22;
    bar.add(barrel(2.6, 3.4, 34, c.steelD), cyl(4, 4, 4, c.black, 30, -2, 0, 10).rotateZ(Math.PI / 2), cyl(4.2, 4.2, 10, c.steel, 4, -2, 0, 10).rotateZ(Math.PI / 2));
    (bar.children[1] as THREE.Object3D).position.set(32, 0, 0); (bar.children[2] as THREE.Object3D).position.set(5, 0, 0);
    head.add(bar); g.add(head); g.userData.head = head; g.userData.barrel = bar; g.userData.h = 30; return g;
  }
  if (kind === 'fortress') {
    // fortaleza costeira: casamata de concreto em degraus, viseira grossa, dois canhões de 152 mm e posto de observação
    const S = TILE * 2;
    g.add(box(S - 2, 5, S - 2, c.concrete, 0, 0, 0), cyl(S * 0.47, S * 0.5, 9, c.concrete, 0, 5, 0, 8), cyl(S * 0.44, S * 0.44, 1.4, c.black, 0, 13.4, 0, 8));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832 + 0.39; g.add(box(7, 10, 5, c.concrete, Math.cos(a) * S * 0.45, 3, Math.sin(a) * S * 0.45).rotateY(-a)); }
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832; g.add(sph(3.1, c.sand, Math.cos(a) * S * 0.56, 1.8, Math.sin(a) * S * 0.56, 1.35, 0.62, 1)); }
    const head = new THREE.Group(); head.position.y = 14.4;
    head.add(cyl(21, 24, 9, c.concrete, -2, 0, 0, 10), cyl(16, 21, 4.6, c.concrete, -2, 9, 0, 10), box(12, 8.4, 27, c.concrete, 13, 0.6, 0), box(1.2, 5.2, 21, c.black, 19.2, 2, 0));
    head.add(cyl(4.4, 5, 5, c.concrete, -8, 13.4, 0, 8), cyl(4.6, 4.6, 1.2, c.black, -8, 16.2, 0, 8), cyl(5.2, 5.2, 1.6, c.concrete, -8, 18.2, 0, 8), decal(f, 9, -2, 13.8, 0, 0, -Math.PI / 2), limb([-14, 12, 6], [-15, 34, 6.6], 0.2, c.black, 4));
    const bar = new THREE.Group(); bar.position.set(15, 5, 0); bar.rotation.z = 0.12;
    for (const z of [-5.6, 5.6]) bar.add(tube(1.9, 2.6, 34, c.gun, 0, 0, z, 12), tube(3.2, 3.4, 9, c.steelD, 1, 0, z, 12), tube(2.5, 2.5, 3, c.black, 33, 0, z, 12));
    head.add(bar); g.add(head); g.userData.head = head; g.userData.barrel = bar; g.userData.h = 40; return g;
  }
  if (kind === 'turret' || kind === 'aa') {
    // posição de canhão cercada de sacos de areia, com caixas de munição
    g.add(cyl(14, 15, 1.6, c.concrete, 0, 0, 0, 14));
    for (let l = 0; l < 2; l++) for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28 + l * 0.26; if (kind === 'turret' && Math.abs(Math.sin(a)) < 0.35 && Math.cos(a) > 0) continue; g.add(sph(3.2, c.sand, Math.cos(a) * 15, 1.8 + l * 2.6, Math.sin(a) * 15, 1.3, 0.55, 0.9).rotateY(-a + Math.PI / 2)); }
    for (const z of [-9, 9]) g.add(box(4, 2.6, 3, c.wood, -10, 1.6, z), box(4.2, 0.4, 3.2, c.drum, -10, 4.2, z));
    const head = new THREE.Group(), bar = new THREE.Group();
    if (kind === 'turret') {
      // canhão antitanque: escudo duplo inclinado, rodas, flechas da carreta abertas para trás
      head.position.y = 1.6;
      head.add(box(10, 2.4, 6, c.main, -1, 3, 0));
      for (const z of [-5.2, 5.2]) head.add(roll(3.6, 1.6, c.tire, 0, 3.6, z, 14), roll(1.4, 1.8, c.steelD, 0, 3.6, z, 8));
      for (const s of [-1, 1]) head.add(limb([-2, 2.6, s * 1.6], [-16, 0.6, s * 7], 0.75, c.main, 6), box(2.4, 0.8, 1.6, c.steelD, -16.4, 0.2, s * 7.2));
      for (const s of [-1, 1]) { const sh = box(1.1, 8.5, 7.4, c.main, 4.2, 2.4, s * 3.4); sh.rotation.set(0, s * 0.22, -0.18); head.add(sh); }
      head.add(box(1.0, 3.2, 3.0, c.main, 4.6, 7.8, 0).rotateZ(-0.18), decal(f, 3.4, 4.8, 6.4, 6.2, Math.PI / 2 - 0.2));
      bar.position.set(3.5, 6.6, 0);
      bar.add(tube(0.75, 0.95, 22, c.gun, 0, 0, 0, 10), tube(1.3, 1.3, 2.4, c.steelD, 21, 0, 0, 10), tube(0.6, 0.6, 8, c.steelD, -1, 1.4, 0, 8), box(5, 2.4, 2.6, c.main, -2, -1.2, 0));
      g.userData.h = 18;
    } else {
      // bateria antiaérea: canhão duplo sobre reparo giratório, assentos dos serventes e carregadores
      head.position.y = 1.6;
      head.add(cyl(5.5, 6.5, 2.2, c.main, 0, 0, 0, 14), cyl(1.8, 2.4, 6, c.steelD, 0, 2.2, 0, 10), box(6, 4, 7, c.main, 0, 7, 0));
      for (const z of [-4.6, 4.6]) head.add(box(2.2, 0.6, 2.2, c.black, -3, 6, z), limb([-3, 2.2, z], [-3, 6, z], 0.35, c.steelD, 4));
      head.add(box(2, 3, 1.2, c.main, 3, 9, 5.6), decal(f, 3, 0, 9.2, 3.6));
      bar.position.set(1, 9.2, 0); bar.rotation.z = 0.75;
      for (const z of [-1.8, 1.8]) bar.add(tube(0.45, 0.55, 18, c.gun, 0, 0, z, 8), tube(0.8, 0.7, 2.2, c.black, 18, 0, z, 8), box(5, 1.4, 1.6, c.steelD, 1, 1.6, z));
      bar.add(box(7, 2.6, 5.4, c.main, -2, -1.3, 0));
      g.userData.h = 22;
    }
    head.add(bar); g.add(head); g.userData.head = head; g.userData.barrel = bar; return g;
  }
  // base de concreto, sacos de areia nos cantos da frente, poste de luz e antena de rádio
  g.add(box(W - 2, 3, D - 2, c.slab, 0, 0, 0), box(W - 4, 0.6, 2, c.dark, 0, 3, D / 2 - 3));
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) for (let l = 0; l < 2; l++) g.add(sph(2.5, c.sand, sx * (W / 2 - 3 - i * 4.6) + (l ? sx * 2.3 : 0), 1.6 + l * 2.6, D / 2 + 3, 1.25, 0.6, 1));
  g.add(cyl(0.6, 0.8, 20, c.wood, -W / 2 + 3, 0, -D / 2 + 3, 6), box(1.6, 0.6, 3.4, c.steelD, -W / 2 + 3, 20, -D / 2 + 3), sph(0.9, c.lit, -W / 2 + 3, 19.8, -D / 2 + 4.4));
  g.add(cyl(0.25, 0.3, 26, c.black, W / 2 - 4, 3, -D / 2 + 4, 4));
  /** bandeira da nação num mastro de madeira */
  const flag = (x: number, z: number, hgt: number) => {
    g.add(cyl(0.6, 0.8, hgt, c.wood, x, 3, z, 6), sph(0.9, c.brass, x, 3 + hgt, z));
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(13, 8), new THREE.MeshStandardMaterial({ map: flagTex(f), side: THREE.DoubleSide, roughness: 0.9 }));
    fl.position.set(x + 7, 3 + hgt - 5, z); g.add(fl);
  };
  /** telhado de duas águas de zinco corrugado */
  const roof = (w: number, h: number, d0: number, x: number, y: number, z: number, m = c.zinc) => {
    g.add(prism(w, h, d0, m, x, y, z), box(w + 0.6, 1, 2.6, c.tin, x, y + h * 7 / 6 - 0.7, z)); // cumeeira
    // chapas remendadas e respiros: cada prédio com os seus, sempre no mesmo lugar
    const tilt = Math.atan2(h, d0 / 2), n = Math.max(2, Math.round(w / 26));
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1, k = 0.35 + 0.3 * ((i * 7 + d.w * 3) % 5) / 5, sheet = box(9 + (i * 5) % 7, 0.5, d0 * 0.2, (i + d.h) % 3 ? c.rust : c.tin);
      sheet.rotation.x = s * tilt; sheet.position.set(x - w / 2 + (i + 0.6) * (w / n) - 3, y + h * (7 / 6 - k) + 0.1, z + s * k * d0 / 2); g.add(sheet);
    }
    g.add(cyl(1.3, 1.3, 5, c.steelD, x + w * 0.31, y + h * 0.55, z + d0 * 0.16, 8), cyl(2.1, 1.5, 1.2, c.dark, x + w * 0.31, y + h * 0.55 + 5, z + d0 * 0.16, 8));
  };
  switch (kind) {
    case 'conyard': {
      // Quartel-General: casarão de tijolo de dois andares, telhado de zinco, varanda, bandeira, rádio e caminhão
      g.add(box(W - 22, 22, D - 30, c.brick, -4, 3, -2), box(W - 20, 1.4, D - 28, c.concrete, -4, 14, -2));
      roof(W - 18, 12, D - 26, -4, 25, -2);
      const bz = (D - 30) / 2 - 2, bx = (W - 22) / 2;
      windows(g, c, 5, W - 44, 7, bz + 0.3, 'z', 4, 5); windows(g, c, 5, W - 44, 17, bz + 0.3, 'z', 4, 5);
      windows(g, c, 3, D - 50, 12, bx - 4 + 0.3, 'x', 4, 5);
      g.add(box(12, 9, 1.2, c.wood, -4, 3, bz + 0.6), box(W - 30, 1, 8, c.wood, -4, 12, bz + 4));
      for (let i = 0; i < 4; i++) g.add(cyl(0.6, 0.6, 9, c.wood, -4 - (W - 34) / 2 + i * (W - 34) / 3, 3, bz + 7.5, 6));
      g.add(decal(f, 12, -4, 14.5, bz + 0.9));
      flag(W / 2 - 14, -D / 2 + 12, 34);
      // torre de rádio treliçada
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) g.add(limb([-W / 2 + 14 + dx * 2, 3, D / 2 - 14 + dz * 2], [-W / 2 + 14, 52, D / 2 - 14], 0.35, c.steelD, 4));
      g.add(limb([-W / 2 + 8, 26, D / 2 - 14], [-W / 2 + 20, 26, D / 2 - 14], 0.3, c.steelD, 4), sph(1, c.red, -W / 2 + 14, 52.5, D / 2 - 14));
      // caminhão de suprimentos com lona
      const tk = new THREE.Group(); tk.position.set(W / 2 - 18, 3, D / 2 - 12);
      tk.add(box(22, 3, 9, c.dark, 0, 1.5, 0), box(6, 6, 9, c.main, 7, 3, 0), box(14, 8, 9.4, c.canvas, -4, 4.5, 0));
      for (const x of [-7, 7]) for (const z of [-4.6, 4.6]) tk.add(roll(2.4, 2, c.tire, x, 2.4, z, 12));
      g.add(tk);
      g.userData.h = 50; break;
    }
    case 'power': {
      // gerador a diesel: casa de máquinas de tijolo, duas chaminés, transformador e tanques de óleo
      g.add(box(W - 26, 16, D - 26, c.brick, -4, 3, 0)); roof(W - 22, 8, D - 22, -4, 19, 0);
      windows(g, c, 3, W - 46, 9, (D - 26) / 2 + 0.3, 'z', 3.6, 4);
      for (const z of [-8, 8]) g.add(cyl(3, 3.6, 30, c.brick, W / 2 - 16, 3, z, 10), cyl(3.4, 3.4, 1.6, c.black, W / 2 - 16, 33, z, 10));
      g.add(box(10, 9, 8, c.steelD, -W / 2 + 12, 3, D / 2 - 12));
      for (let i = 0; i < 3; i++) g.add(cyl(0.7, 0.7, 4, c.brass, -W / 2 + 9 + i * 3, 12, D / 2 - 12, 6));
      for (const z of [-1, 1]) g.add(roll(4, 12, c.dark, -W / 2 + 12, 7, -D / 2 + 14 + z * 9, 14).rotateY(Math.PI / 2));
      g.add(decal(f, 9, -4, 12, (D - 26) / 2 + 0.6));
      g.userData.h = 38; break;
    }
    case 'refinery': {
      // refinaria: galpão de tijolo, torre de destilação, tanques de armazenamento, tocha e barris de petróleo
      g.add(box(46, 16, 34, c.brick, 18, 3, 4)); roof(48, 9, 36, 18, 19, 4);
      windows(g, c, 4, 32, 9, 4 + 17.3, 'z', 4, 4); windows(g, c, 4, 32, 9, 4 - 17.3, 'z', 4, 4);
      for (const z of [-17, 17]) g.add(cyl(13, 13, 22, c.tin, -28, 3, z, 18), cyl(13.4, 13.4, 1.4, c.dark, -28, 25, z, 18), cyl(13.3, 13.3, 1.2, c.dark, -28, 12, z, 18));
      g.add(cyl(4, 4.4, 44, c.steelD, 0, 3, -20, 12));
      for (let k = 0; k < 5; k++) g.add(cyl(4.8, 4.8, 1, c.dark, 0, 10 + k * 8, -20, 12));
      g.add(limb([0, 45, -20], [-28, 25, -17], 0.9, c.steelD, 6), roll(1.6, 34, c.steelD, -28, 28, 0, 8));
      g.add(cyl(1.2, 1.6, 40, c.dark, 36, 3, -12, 8), sph(1.6, c.lamp, 36, 44, -12));
      for (let i = 0; i < 8; i++) g.add(cyl(2.4, 2.4, 6, i % 3 ? c.drum : c.drumR, 4 + (i % 4) * 5.4, 3 + Math.floor(i / 4) * 6, 28, 10));
      g.add(decal(f, 12, 18, 12, 4 + 17.6));
      g.userData.h = 48; break;
    }
    case 'barracks': {
      // quartel: alojamento comprido de madeira com telhado de zinco, varal de equipamento e sacos de areia
      g.add(box(W - 12, 13, D - 24, c.plank, 0, 3, 0)); roof(W - 8, 9, D - 18, 0, 16, 0);
      const fz = (D - 24) / 2;
      for (let i = 0; i < 7; i++) g.add(box(0.5, 13, 0.6, c.dark, -(W - 12) / 2 + 4 + i * (W - 20) / 6, 3, fz + 0.4));
      g.add(box(10, 10, 1, c.dark, 0, 3, fz + 0.6));
      windows(g, c, 4, W - 32, 8, fz + 0.3, 'z', 4, 3.6); windows(g, c, 4, W - 32, 8, -fz - 0.3, 'z', 4, 3.6);
      g.add(decal(f, 10, -(W - 12) / 2 + 10, 10, fz + 0.9));
      for (let i = 0; i < 4; i++) g.add(cyl(2.6, 2.6, 8, c.sand, -14 + i * 9, 0, fz + 7, 8).rotateZ(Math.PI / 2));
      flag(W / 2 - 8, -D / 2 + 8, 30);
      g.userData.h = 32; break;
    }
    case 'factory': {
      // fábrica de blindados: galpão industrial de tijolo com telhado em dente de serra, portão de aço e chaminés
      g.add(box(W - 10, 20, D - 14, c.brick, 0, 3, 0));
      for (let i = 0; i < 3; i++) g.add(prism(24, 9, D - 14, c.tin, -28 + i * 28, 23, 0), box(22, 0.8, D - 18, c.glass, -28 + i * 28, 27, 0));
      g.add(box(3, 16, D - 28, c.steelD, W / 2 - 4, 3, 0));
      for (let i = 0; i < 6; i++) g.add(box(3.2, 0.6, D - 28, c.black, W / 2 - 4, 4 + i * 2.6, 0));
      for (const z of [-14, 14]) g.add(cyl(3.2, 4, 34, c.brick, -W / 2 + 12, 3, z, 10), cyl(3.6, 3.6, 1.6, c.black, -W / 2 + 12, 37, z, 10));
      windows(g, c, 5, W - 40, 12, (D - 14) / 2 + 0.3, 'z', 5, 5); windows(g, c, 5, W - 40, 12, -(D - 14) / 2 - 0.3, 'z', 5, 5);
      g.add(decal(f, 12, 0, 14, (D - 14) / 2 + 0.6));
      const arm = box(30, 2, 2, c.steelD, -2, 0, 0); arm.position.set(-14, 40, D / 2 - 10); g.add(arm, box(2, 12, 2, c.steelD, -28, 30, D / 2 - 10));
      g.userData.h = 48; break;
    }
    case 'radar': {
      // estação de radar dos anos 40: abrigo de madeira com antena parabólica de grade sobre torre de aço
      g.add(box(W - 26, 10, D - 26, c.plank, -6, 3, 0)); roof(W - 22, 6, D - 22, -6, 13, 0);
      windows(g, c, 2, 16, 7, (D - 26) / 2 + 0.3, 'z', 4, 3);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(limb([12 + dx * 6, 3, dz * 6], [12, 24, 0], 0.5, c.steelD, 4));
      const spin = new THREE.Group(); spin.position.set(12, 26, 0);
      spin.add(cyl(2, 2.4, 3, c.steelD, 0, -2, 0, 8));
      const dish = sph(15, c.steel, 0, 6, 0, 1, 0.42, 1, true); dish.rotation.z = -1.15; spin.add(dish);
      spin.add(limb([0, 6, 0], [10, 10, 0], 0.4, c.black, 4));
      g.add(spin); g.userData.spin = spin; g.userData.spinSpeed = 0.9;
      g.add(cyl(0.3, 0.3, 22, c.black, -W / 2 + 12, 3, D / 2 - 12, 4));
      g.userData.h = 44; break;
    }
    case 'lab': {
      // centro de pesquisa: prédio de tijolo com oficina, caixa-d'água sobre torre e antenas
      g.add(box(W - 16, 18, D - 22, c.brick, -2, 3, -2)); roof(W - 12, 8, D - 18, -2, 21, -2);
      windows(g, c, 5, W - 36, 10, (D - 22) / 2 - 2 + 0.3, 'z', 4, 5);
      windows(g, c, 3, D - 40, 10, (W - 16) / 2 - 2 + 0.3, 'x', 4, 5);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(cyl(0.6, 0.6, 26, c.steelD, -W / 2 + 14 + dx * 5, 3, D / 2 - 12 + dz * 5, 6));
      g.add(cyl(7, 7, 10, c.wood, -W / 2 + 14, 29, D / 2 - 12, 14), cone(7.6, 5, c.tin, -W / 2 + 14, 39, D / 2 - 12, 14));
      g.add(cyl(0.3, 0.3, 30, c.black, W / 2 - 10, 21, -D / 2 + 12, 4), decal(f, 11, -2, 14, (D - 22) / 2 - 2 + 0.6));
      g.userData.h = 46; break;
    }
    case 'hospital': {
      // hospital de campanha: duas barracas de lona com cruz verde, macas, caixotes e bandeira
      const wh = mat('#e9e4d2', { rough: 0.95 }), gr = mat('#2f7d4a', { rough: 0.9 });
      const cross = (x: number, y: number, z: number, s: number, flat = false) => { const q = new THREE.Group(); q.add(box(s * 1.5, 0.3, s * 1.5, wh, 0, 0, 0), box(s * 1.15, 0.34, s * 0.4, gr, 0, 0.06, 0), box(s * 0.4, 0.34, s * 1.15, gr, 0, 0.06, 0)); q.position.set(x, y, z); if (!flat) q.rotation.x = Math.PI / 2; g.add(q); };
      for (const [x, L] of [[-13, 42], [14, 34]] as const) {
        const t = new THREE.Group(); t.position.set(x, 3, -2);
        t.add(box(21, 6, L, c.canvas, 0, 0, 0)); const rf = new THREE.Group(); rf.rotation.y = Math.PI / 2; rf.add(prism(L + 2, 11, 24, c.canvas, 0, 6, 0)); t.add(rf, box(8, 9, 0.6, c.dark, 0, 0, L / 2 + 0.2));
        for (const s of [-1, 1]) for (let i = -1; i <= 1; i++) t.add(limb([s * 11.5, 6, i * L * 0.4], [s * 15, 0, i * L * 0.4], 0.16, c.wood, 4));
        g.add(t);
      }
      const rx = Math.atan2(11, 12); for (const [x, z] of [[-13, -4], [14, -2]] as const) for (const s of [-1, 1]) { const q = new THREE.Group(); q.add(box(11, 0.3, 11, wh, 0, 0, 0), box(8.4, 0.36, 2.9, gr, 0, 0.05, 0), box(2.9, 0.36, 8.4, gr, 0, 0.05, 0)); q.position.set(x + s * 6.6, 16.6, z); q.rotation.z = -s * rx; g.add(q); }
      cross(-13, 14, 19.6, 4); cross(14, 14, 15.6, 4);
      for (const z of [0, 8]) g.add(box(10, 0.6, 4, wh, 1, 5, 22 + z * 0.5), box(10, 0.5, 0.5, c.wood, 1, 4.6, 20.2 + z * 0.5), box(3, 0.9, 3.4, wh, -3, 5.6, 22 + z * 0.5));
      for (let i = 0; i < 3; i++) g.add(box(5, 4, 4, c.wood, 26, 3 + (i === 2 ? 4 : 0), 20 + (i % 2) * 5));
      flag(-W / 2 + 6, D / 2 - 6, 26); g.userData.h = 32; break;
    }
    case 'workshop': {
      // oficina: galpão aberto de zinco, fosso, guindaste com motor pendurado, pneus, tambores e bancada
      for (const x of [-25, 0, 25]) for (const z of [-24, 4]) g.add(cyl(0.9, 1.1, 20, c.steelD, x, 3, z, 8));
      g.add(box(54, 17, 1, c.zinc, 0, 3, -25)); const rf = box(58, 1, 33, c.zinc, 0, 22, -10); rf.rotation.x = 0.12; g.add(rf, box(56, 1.4, 1.4, c.steelD, 0, 21.4, 4));
      g.add(box(40, 0.4, 9, c.black, 0, 3.05, -9)); for (const z of [-14, -4]) g.add(box(42, 0.9, 1.2, c.hazard, 0, 3, z));
      g.add(box(22, 5, 5, c.wood, -14, 3, -21), box(5, 3, 3, c.steelD, -18, 8, -21), box(3, 4, 3, c.drumR, -9, 8, -21));
      // chassi de tanque em reparo
      for (const z of [-14.6, -3.4]) g.add(box(24, 5, 4, c.black, 4, 3.6, z)); g.add(box(22, 5, 9, c.main, 4, 5.6, -9), box(14, 2.4, 13, c.main, 2, 10, -9));
      // guindaste
      g.add(limb([22, 3, 20], [22, 34, 20], 1.4, c.steelD, 8), limb([22, 32, 20], [-6, 37, 12], 1.0, c.steelD, 6), limb([22, 22, 20], [6, 34.6, 15.5], 0.6, c.steelD, 5), limb([-6, 37, 12], [-6, 19, 12], 0.2, c.black, 4));
      g.add(box(7, 5, 5, c.steelD, -6, 13.6, 12), cyl(1.2, 1.2, 4, c.steel, -6, 18, 12, 8));
      for (let k = 0; k < 4; k++) g.add(cyl(3.6, 3.6, 2.4, c.tire, -24, 3 + k * 2.5, 20, 14)); for (let k = 0; k < 2; k++) g.add(cyl(3.6, 3.6, 2.4, c.tire, -16.4, 3 + k * 2.5, 22, 14));
      for (let i = 0; i < 4; i++) g.add(cyl(2.3, 2.3, 6, i % 2 ? c.drum : c.drumR, 8 + i * 5, 3, 26, 10));
      g.add(decal(f, 9, -16, 13, -24.3)); g.userData.h = 40; break;
    }
    case 'depot': {
      // depósito: galpão de madeira com doca, pilhas de caixotes e sacos sob lona, tambores e caminhão descarregando
      g.add(box(40, 13, 26, c.plank, -9, 3, -14)); roof(44, 9, 32, -9, 16, -14);
      windows(g, c, 3, 24, 9, -0.7, 'z', 4, 3.4); g.add(box(42, 3, 7, c.wood, -9, 3, 2.4), box(11, 9, 0.8, c.dark, -9, 5, -0.6), decal(f, 8, -23, 11, -0.4));
      const crate = (x: number, y: number, z: number, s = 6, r = 0) => { const q = box(s, s * 0.8, s, c.wood, 0, 0, 0); q.position.set(x, y, z); q.rotation.y = r; g.add(q); const st = box(s + 0.3, 0.7, s + 0.3, c.dark, 0, 0, 0); st.position.set(x, y + s * 0.3, z); st.rotation.y = r; g.add(st); };
      for (let i = 0; i < 4; i++) crate(20 + (i % 2) * 6.6, 3, -24 + Math.floor(i / 2) * 6.8); crate(20, 7.8, -24, 6, 0.2); crate(26.4, 7.8, -20, 6, -0.1);
      g.add(box(15, 6, 12, c.canvas, 21, 3, -4), box(15.4, 1, 12.4, c.canvas, 21, 8.6, -4)); for (let i = 0; i < 6; i++) g.add(sph(2.7, c.sand, -28 + i * 4.4, 4.6, 12, 1.3, 0.6, 1));
      const tk = new THREE.Group(); tk.position.set(4, 3, 20); tk.rotation.y = Math.PI;
      tk.add(box(27, 2, 9, c.dark, 0, 3, 0), box(7, 5, 9.6, c.main, 10, 4.6, 0), box(6, 8, 10.4, c.main, 5, 4.6, 0), box(0.3, 3, 8.4, c.glass, 8.2, 8.6, 0), box(18, 2.4, 11, c.main, -6, 5, 0));
      for (const x of [-10, -3, 10]) for (const z of [-5, 5]) tk.add(roll(3, 2.2, c.tire, x, 3, z, 12)); for (let i = 0; i < 4; i++) tk.add(box(4, 3.4, 4, c.wood, -12 + (i % 2) * 5, 7.4, -2.4 + Math.floor(i / 2) * 5));
      g.add(tk); for (let i = 0; i < 6; i++) g.add(cyl(2.3, 2.3, 6, i % 3 ? c.drum : c.drumR, -28 + (i % 3) * 5, 3, 20 + Math.floor(i / 3) * 5, 10));
      flag(W / 2 - 5, D / 2 - 6, 24); g.userData.h = 32; break;
    }
    case 'helipad': {
      // aeródromo: pista de asfalto com faixas, hangar semicircular de zinco, biruta e barris de combustível
      const top = new THREE.Mesh(new THREE.PlaneGeometry(W - 8, D - 14), new THREE.MeshStandardMaterial({ map: runwayTexture(), roughness: 0.9 }));
      top.rotation.x = -Math.PI / 2; top.position.set(0, 3.3, 3); g.add(top);
      const hang = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 30, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), c.tin);
      hang.position.set(-W / 2 + 20, 3, -D / 2 + 13); g.add(hang, box(1, 10, 20, c.dark, -W / 2 + 35.2, 3, -D / 2 + 13));
      g.add(cyl(0.4, 0.5, 16, c.steel, W / 2 - 6, 3, -D / 2 + 6, 6));
      const sock = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 8, 1, true).rotateZ(Math.PI / 2), mat('#d9772f', { rough: 0.9 }));
      sock.position.set(W / 2 - 2.5, 18, -D / 2 + 6); g.add(sock);
      for (let i = 0; i < 6; i++) g.add(cyl(2.2, 2.2, 5.4, i % 2 ? c.drum : c.drumR, W / 2 - 8 - (i % 3) * 4.8, 3, D / 2 - 8 - Math.floor(i / 3) * 4.8, 10));
      g.userData.h = 24; break;
    }
    default: break;
  }
  return g;
}

/** cilindro ligando dois pontos (braços, pernas, mangueiras, antenas) */
const limb = (a: [number, number, number], b: [number, number, number], r: number, m: M, seg = 6, r2 = r) => {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length();
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, L, seg), m);
  o.position.copy(A).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
};
/** cano ao longo de +X posicionado */
const tube = (r1: number, r2: number, len: number, m: M, x: number, y: number, z: number, seg = 10) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg).rotateZ(-Math.PI / 2).translate(len / 2, 0, 0), m);
  o.position.set(x, y, z); return o;
};

function buildUnit(kind: Kind, f: Faction): THREE.Group {
  const g = new THREE.Group(), c = palette(f);
  if (DEFS[kind].armor === 'air') c.main = mat(body(f), { metal: 0.35, rough: 0.55, coat: 0.45, camo: { a: CAMO[f].a, b: CAMO[f].b, s: 0.11 } }); // pintura de avião leva verniz
  /** esteiras: correia, 6 rodas de apoio, roda motriz, roda guia e roletes de retorno */
  const tracks = (L: number, Wd: number, skirt = true) => {
    for (const z of [-Wd / 2, Wd / 2]) {
      g.add(box(L - 3, 6.4, 5.4, c.black, 0, 0.6, z), box(L - 1, 1.2, 5.4, c.black, 0, 7, z));
      const n = 6, step = (L - 10) / (n - 1);
      for (let i = 0; i < n; i++) g.add(roll(2.7, 4.6, c.steelD, -L / 2 + 5 + i * step, 3.3, z, 12), roll(1.1, 4.8, c.steel, -L / 2 + 5 + i * step, 3.3, z, 8));
      g.add(roll(3.1, 4.9, c.steel, -L / 2 + 1.8, 4.6, z, 12), roll(2.7, 4.9, c.steel, L / 2 - 1.8, 4.8, z, 12));
      for (const k of [-0.25, 0.25]) g.add(roll(0.9, 4.2, c.steelD, k * L, 7.2, z, 8));
      if (skirt) g.add(box(L - 2, 3.6, 0.7, c.main, 0, 6.2, z + Math.sign(z) * 3));
    }
  };
  const wheel = (x: number, y: number, z: number, r: number, w: number) => {
    g.add(roll(r, w, c.tire, x, y, z, 16), roll(r * 0.5, w + 0.3, c.steelD, x, y, z, 10), roll(r * 0.2, w + 0.6, c.black, x, y, z, 6));
  };
  const lampF = (x: number, y: number, z: number) => g.add(sph(0.9, c.lamp, x, y, z, 0.6, 1, 1));
  /** hélice de n pás girando no eixo X, com disco translúcido de borrão de movimento */
  const props: THREE.Object3D[] = [];
  const prop = (x: number, y: number, z: number, r: number, n = 3) => {
    const p = new THREE.Group(); p.position.set(x, y, z);
    for (let i = 0; i < n; i++) { const b = new THREE.Group(); b.rotation.x = (i / n) * 6.2832; b.add(box(0.5, r, 1.3, c.black, 0, 0, 0)); p.add(b); }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 20).rotateY(Math.PI / 2), propMat()); p.add(disc);
    g.add(p); props.push(p);
  };
  switch (kind) {
    case 'rifle': case 'rocket': case 'sniper': case 'engineer': case 'flamer': case 'commando': case 'mortar': case 'medic': {
      const cl = c.cloth, vest = kind === 'commando' ? c.black : c.gear, glove = kind === 'commando' ? c.black : c.boot;
      const legs: THREE.Group[] = [];
      for (const z of [-1.5, 1.5]) {
        const lg = new THREE.Group(); lg.position.set(0, 8, z);
        lg.add(cyl(1.0, 1.3, 4.4, cl, 0, -4.4, 0, 7), cyl(0.85, 1.05, 4.2, cl, 0, -7.6, 0, 7));
        lg.add(box(3.2, 1.5, 2.1, c.boot, 0.6, -8, 0), box(0.8, 1.5, 1.9, vest, 1.0, -4.9, 0));
        g.add(lg); legs.push(lg);
      }
      g.userData.legs = legs;
      // tronco: uniforme, colete com bolsos, cinto
      g.add(box(3.2, 2.2, 5, cl, 0, 6.9, 0), box(3.4, 0.7, 5.3, c.gear, 0, 8.2, 0));
      g.add(box(3.4, 5.4, 5.6, cl, 0.1, 8.6, 0), box(4.1, 4.2, 6.0, vest, 0.15, 9.3, 0));
      for (const z of [-1.8, 0, 1.8]) g.add(box(1.0, 1.7, 1.5, vest, 2.55, 9.5, z));
      g.add(box(1.1, 1.2, 1.4, c.mark, 0.1, 12.0, -3.25));                         // insígnia da facção no ombro
      // cabeça e capacete (ou boina/touca)
      g.add(cyl(0.85, 0.95, 1.2, c.skin, 0.2, 13.5, 0, 8), sph(1.7, kind === 'commando' ? c.black : c.skin, 0.35, 15.6, 0, 1.05, 1.12, 0.95));
      if (kind === 'commando') g.add(cyl(2.0, 2.0, 0.7, c.black, 0.1, 16.6, 0, 12), sph(1.9, c.black, -0.3, 17.2, 0, 1.1, 0.45, 1.05, true)); // gorro de lã
      else if (kind === 'sniper') g.add(cyl(3.6, 3.6, 0.35, cl, 0.1, 16.5, 0, 14), sph(2.0, cl, 0.1, 16.7, 0, 1, 0.75, 1, true));
      else {
        // capacete de cada nação: M1 (EUA), Stahlhelm (Alemanha), SSh-40 (URSS), Tipo 90 com cortina de nuca (Japão)
        const H = c.helm;
        if (f === 'ferro') g.add(sph(2.15, H, 0.1, 16.1, 0, 1.05, 0.95, 1.05, true), cyl(2.3, 2.75, 1.2, H, 0.0, 15.0, 0, 14));
        else if (f === 'viboras') g.add(sph(2.15, H, 0.15, 16.0, 0, 1, 0.85, 1, true), cyl(2.3, 2.3, 0.3, H, 0.15, 15.8, 0, 14), box(0.3, 2.4, 3.8, cl, -2.1, 13.4, 0), box(2.2, 2.2, 0.3, cl, -1.0, 13.6, 2.0), box(2.2, 2.2, 0.3, cl, -1.0, 13.6, -2.0));
        else if (f === 'uk') g.add(sph(2.0, H, 0.15, 16.2, 0, 1.05, 0.62, 1.05, true), cyl(3.3, 3.5, 0.3, H, 0.15, 16.0, 0, 16)); // capacete Brodie
        else if (f === 'italia') g.add(sph(2.2, H, 0.15, 16.0, 0, 1.02, 1.0, 1.02, true), cyl(2.25, 2.4, 0.5, H, 0.15, 15.6, 0, 14), box(3.6, 0.5, 0.4, H, 0, 18.0, 0)); // M33
        else if (f === 'boreal') g.add(sph(2.25, H, 0.15, 16.0, 0, 1.05, 0.92, 1.05, true), cyl(2.45, 2.55, 0.4, H, 0.15, 15.7, 0, 14));
        else g.add(sph(2.3, H, 0.15, 16.0, 0, 1.05, 0.9, 1.05, true), cyl(2.6, 2.6, 0.35, H, 0.15, 15.75, 0, 14));
        if (kind === 'engineer') g.add(box(0.5, 0.9, 0.5, c.hazard, 2.3, 16.2, 0));
      }
      // mochila / rádio / tanques
      if (kind === 'flamer') {
        for (const z of [-1.3, 1.3]) g.add(cyl(1.25, 1.25, 5.8, c.steelD, -3.0, 7.8, z, 12), sph(1.25, c.steelD, -3.0, 13.6, z));
        g.add(cyl(0.7, 0.7, 1.4, c.hazard, -3.0, 14.4, 0, 8));
      } else if (kind !== 'commando') {
        g.add(box(2.4, 4.6, 4.6, c.gear, -2.9, 8.8, 0), box(1.4, 1.4, 4.0, c.gear, -2.7, 13.5, 0));
        if (kind === 'rifle' || kind === 'engineer') g.add(box(1.3, 3.0, 1.5, c.gun, -4.3, 9.6, -1.6), limb([-4.3, 12.4, -1.6], [-5.6, 21, -2.4], 0.12, c.black, 4));
      }
      // arma (ao longo de +X, na altura do ombro) + braços até as empunhaduras
      const wy = kind === 'rocket' ? 13.8 : 11.6, wz = kind === 'rocket' ? 2.7 : 1.0;
      let rh: [number, number, number] = [3.4, wy - 1.0, wz + 0.4], lh: [number, number, number] = [7.0, wy - 0.4, wz - 0.2];
      const rifle = (len: number, scope = false, supp = false) => {
        g.add(box(3.0, 1.5, 0.9, c.gun, 0.9, wy - 0.9, wz), box(4.6, 1.6, 1.1, c.gun, 4.6, wy - 0.7, wz));
        g.add(box(1.0, 2.5, 0.8, c.gun, 5.0, wy - 3.0, wz).rotateZ(-0.25), box(0.7, 1.7, 0.7, c.gun, 3.4, wy - 2.3, wz).rotateZ(-0.3));
        g.add(box(3.6, 1.2, 1.0, c.gun, 8.6, wy - 0.5, wz), tube(0.28, 0.32, len, c.gun, 10.3, wy + 0.1, wz, 8));
        if (scope) g.add(tube(0.55, 0.6, 4.2, c.black, 3.4, wy + 1.4, wz, 10), box(0.5, 0.8, 0.5, c.black, 5.4, wy + 0.7, wz));
        else g.add(box(1.6, 0.7, 0.6, c.gun, 5.0, wy + 0.9, wz));
        if (supp) g.add(tube(0.55, 0.55, 3.0, c.black, 10.3 + len, wy + 0.1, wz, 10));
      };
      if (kind === 'medic') {
        // braçadeira branca com cruz verde, bolsa de curativos e maca enrolada nas costas (sem arma)
        const wh = mat('#e9e4d2', { rough: 0.95 }), gr = mat('#2f7d4a', { rough: 0.9 });
        for (const z of [-3.2, 3.2]) g.add(box(2.1, 1.7, 1.5, wh, 0.2, 11.2, z), box(1.3, 0.45, 1.7, gr, 0.2, 11.8, z), box(0.45, 1.3, 1.7, gr, 0.2, 11.4, z));
        g.add(box(3.6, 3.2, 1.6, wh, 0.6, 6.0, -3.6), box(2.2, 0.7, 1.8, gr, 0.6, 7.2, -3.6), box(0.7, 2.2, 1.8, gr, 0.6, 6.5, -3.6), tube(1.1, 1.1, 1, c.canvas, -4.6, 12, 0, 8), limb([-4.4, 11, -5.5], [-4.4, 13.5, 5.5], 0.9, c.canvas, 8));
        g.add(cyl(2.34, 2.34, 1.0, wh, 0.15, 16.3, 0, 14), box(0.3, 0.9, 0.3, gr, 2.5, 16.4, 0));
        rh = [3.0, 9.0, 2.4]; lh = [3.0, 9.0, -2.4];
      } else if (kind === 'mortar') {
        // morteiro de 81 mm armado na frente: placa-base, tubo, bipé e granadas na mochila
        g.add(cyl(2.6, 3.0, 0.8, c.gun, 5.4, 0, 0.6, 10), limb([5.4, 0.8, 0.6], [10.4, 12.4, 0.6], 1.15, c.gun, 10), limb([10.1, 11.8, 0.6], [10.7, 13.1, 0.6], 1.3, c.black, 10));
        for (const s of [-1, 1]) g.add(limb([9.2, 9.6, 0.6], [12.6, 0.2, 0.6 + s * 3.4], 0.32, c.steelD, 5)); g.add(limb([10.8, 5.2, -1.2], [10.8, 5.2, 2.4], 0.25, c.steelD, 4));
        for (const z of [-1.2, 1.2]) g.add(cyl(0.7, 0.4, 3.4, c.gear, -4.6, 11.6, z, 8), cone(0.7, 1.2, c.brass, -4.6, 15, z, 8));
        rh = [6.4, 6.2, 2.0]; lh = [7.6, 9.2, -0.6];
      } else if (kind === 'rifle') rifle(4.5);
      else if (kind === 'engineer') { rifle(2.5); g.add(box(2.6, 2.2, 1.4, c.hazard, -1.0, 6.4, -3.2)); }
      else if (kind === 'commando') { rifle(3.5, true, true); g.add(box(0.4, 2.6, 0.5, c.steel, 1.7, 9.2, 2.9).rotateZ(0.2)); }
      else if (kind === 'sniper') { rifle(10, true); g.add(limb([12.5, wy, wz], [13.6, wy - 3.6, wz + 1.0], 0.15, c.gun, 4), limb([12.5, wy, wz], [13.6, wy - 3.6, wz - 1.0], 0.15, c.gun, 4)); lh = [8.6, wy - 0.4, wz - 0.2]; }
      else if (kind === 'flamer') {
        g.add(box(5.5, 1.6, 1.2, c.gun, 4.6, wy - 0.8, wz), tube(0.55, 0.65, 4.5, c.steelD, 7.3, wy, wz, 10), tube(0.85, 0.85, 1.1, c.black, 11.6, wy, wz, 10));
        g.add(box(0.8, 1.8, 0.8, c.gun, 3.6, wy - 2.4, wz).rotateZ(-0.3), limb([-3.0, 9.0, 1.3], [4.0, wy - 1.6, wz], 0.35, c.black, 6));
      } else {
        g.add(tube(1.0, 1.0, 13, c.cloth, -5.5, wy, wz, 12), tube(1.5, 0.7, 2.6, c.gear, 7.5, wy, wz, 10), tube(0.25, 1.5, 2.8, c.gear, 10.1, wy, wz, 10));
        g.add(tube(1.15, 1.0, 1.2, c.black, -6.6, wy, wz, 12), box(0.7, 1.8, 0.7, c.gun, 2.0, wy - 2.4, wz), box(0.7, 1.6, 0.7, c.gun, 5.0, wy - 2.2, wz), box(1.6, 1.0, 0.6, c.black, 1.6, wy + 1.0, wz - 1.2));
        rh = [2.0, wy - 1.7, wz]; lh = [5.0, wy - 1.6, wz];
      }
      const sR: [number, number, number] = [0.2, 12.9, 3.0], sL: [number, number, number] = [0.2, 12.9, -3.0];
      const eR: [number, number, number] = [1.0, 10.2, 3.5], eL: [number, number, number] = [(sL[0] + lh[0]) / 2, Math.min(sL[1], lh[1]) - 1.4, -2.4];
      g.add(limb(sR, eR, 0.85, c.cloth), limb(eR, rh, 0.75, c.cloth), limb(sL, eL, 0.85, c.cloth), limb(eL, lh, 0.75, c.cloth));
      g.add(sph(0.65, glove, ...rh), sph(0.65, glove, ...lh));
      g.userData.h = 20; break;
    }
    case 'apc': {
      // meia-lagarta: rodas dianteiras, esteiras atrás, compartimento aberto com bancos e metralhadora com escudo
      for (const z of [-8.2, 8.2]) wheel(13, 4.0, z, 4.0, 2.8);
      for (const z of [-7.2, 7.2]) {
        g.add(box(21, 5.4, 4.2, c.black, -6.5, 0.8, z), box(22, 1.0, 4.2, c.black, -6.5, 6.0, z));
        for (let i = 0; i < 4; i++) g.add(roll(2.6, 3.8, c.steelD, -15 + i * 5.6, 3.4, z, 12));
        g.add(roll(2.8, 4.0, c.steel, 3.4, 4.2, z, 10));
      }
      g.add(box(10, 6, 11.5, c.main, 12, 4.6, 0), box(0.6, 5.2, 8.6, c.dark, 17.2, 4.8, 0));
      for (let i = 0; i < 5; i++) g.add(box(0.7, 4.4, 0.4, c.black, 17.5, 5.2, -3.4 + i * 1.7));
      for (const z of [-1, 1]) g.add(box(9, 0.6, 3.4, c.main, 12.5, 8.4, z * 7.4), box(3, 0.6, 3.4, c.main, 15.4, 7.0, z * 7.4).rotateZ(-0.5));
      g.add(box(26, 3, 15, c.main, -5, 3.4, 0), box(24.4, 0.6, 13.4, c.dark, -5, 6.2, 0));
      for (const z of [-7.3, 7.3]) g.add(box(26, 6.6, 0.8, c.main, -5, 6.2, z));
      g.add(box(0.8, 6.6, 15, c.main, -17.6, 6.2, 0), box(1.0, 7.4, 15, c.main, 7.8, 5.6, 0).rotateZ(0.2));
      for (const z of [-3, 3]) g.add(box(0.3, 0.7, 3, c.black, 8.6, 11.0, z));
      for (const z of [-5, 5]) g.add(box(18, 1.6, 2.4, c.gear, -7, 6.8, z));
      g.add(box(2, 2.2, 1.6, c.drum, -15, 6.8, -5.6), box(3, 2, 2.4, c.canvas, -12, 12.4, 6));
      g.add(limb([4.6, 6.8, 0], [4.6, 13.2, 0], 0.3, c.steelD, 6), box(0.5, 3.2, 4.4, c.main, 6.6, 12.4, 0), box(4.2, 1.1, 1.1, c.gun, 4.6, 13.8, 0), tube(0.25, 0.3, 5, c.gun, 6.6, 14.3, 0, 8));
      lampF(17.4, 8.8, -4.6); lampF(17.4, 8.8, 4.6);
      g.add(decal(f, 5, -5, 9.0, 7.75), decal(f, 5, -5, 9.0, -7.75, Math.PI), limb([-16, 12.8, 6], [-17, 26, 6.6], 0.12, c.black, 4));
      g.userData.h = 18; break;
    }
    case 'cryo': {
      // caça-tanques de casamata fixa (canhão de 100 mm no casco, sem torre giratória)
      tracks(40, 24, false);
      g.add(box(36, 7, 18, c.main, 0, 3.2, 0), box(34, 3.6, 24, c.main, -1, 9.2, 0), roll(3.4, 17, c.main, 17.2, 5.4, 0, 12));
      g.add(box(17, 6.8, 20, c.main, 4, 12.6, 0), box(9.6, 1.5, 20, c.main, 13.6, 12.2, 0).rotateZ(-0.95));
      g.add(box(14, 0.5, 16, c.dark, -10, 12.8, 0), cyl(2.3, 2.5, 2.2, c.main, 0, 19.4, -5.4, 12), cyl(2.4, 2.4, 0.4, c.dark, 0, 21.6, -5.4, 12));
      for (const z of [-6, 6]) g.add(roll(2.4, 8, c.drum, -15.6, 14.6, z, 12).rotateY(Math.PI / 2));
      for (const z of [-11.4, 11.4]) g.add(box(10, 1.2, 1.2, c.black, -2, 12.4, z), box(3.4, 2.4, 0.9, c.gear, -10, 13, z * 1.04));
      g.add(decal(f, 5.4, 3, 15.8, 10.05), decal(f, 5.4, 3, 15.8, -10.05, Math.PI));
      lampF(18.2, 9.6, -8); g.add(limb([-6, 19, 6], [-7.4, 32, 6.6], 0.12, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(14.4, 14.4, 0);
      bar.add(sph(3.2, c.main, 0, 0, 0, 1, 1, 1.15), tube(0.95, 1.2, 26, c.main, 0, 0, 0, 12), tube(1.25, 1.25, 1.4, c.dark, 25.4, 0, 0, 12));
      g.add(bar); g.userData.barrel = bar; g.userData.h = 26; break;
    }
    case 'artillery': {
      // obuseiro autopropulsado: chassi de tanque com compartimento aberto atrás e obus de 150 mm elevado
      tracks(42, 25, false);
      g.add(box(38, 7, 18, c.main, 0, 3.2, 0), box(34, 3.4, 25, c.main, -1, 9, 0), roll(3.4, 17, c.main, 18.4, 5.4, 0, 12));
      g.add(box(8, 4.4, 10, c.main, 12.4, 12.4, -5), box(0.3, 0.6, 3, c.black, 16.5, 15.4, -5));
      g.add(box(20, 0.6, 22, c.dark, -6, 12.4, 0), box(1.0, 8.4, 23, c.main, 4.4, 12.4, 0).rotateZ(-0.12), box(0.9, 6, 23, c.main, -16, 12.4, 0));
      for (const z of [-11.6, 11.6]) g.add(box(21, 7.6, 0.9, c.main, -6, 12.4, z));
      for (let i = 0; i < 3; i++) g.add(box(2.4, 2.2, 3.4, c.wood, -14 + i * 3, 13, 8.4));
      g.add(decal(f, 5.4, -6, 16.2, 12.1), decal(f, 5.4, -6, 16.2, -12.1, Math.PI));
      const bar = new THREE.Group(); bar.position.set(-2, 17.4, 0); bar.rotation.z = 0.32;
      bar.add(box(9, 3.4, 4.6, c.main, -2, -1.8, 0), tube(1.35, 1.7, 26, c.main, 0, 0, 0, 12), tube(2.1, 2.1, 2.6, c.dark, 25, 0, 0, 12), tube(0.7, 0.7, 12, c.steelD, 0, 2.0, 0, 8));
      g.add(bar); g.userData.barrel = bar; g.userData.h = 28; break;
    }
    case 'prism': {
      // tanque pesado: casco longo, torre fundida larga e canhão de 90 mm com freio de boca
      tracks(44, 26, false);
      g.add(box(40, 7.6, 19, c.main, 0, 3.2, 0), box(34, 4.4, 27, c.main, -3, 10, 0), roll(3.8, 19, c.main, 19.6, 5.6, 0, 12));
      g.add(box(11, 1.5, 24, c.main, 16, 8.6, 0).rotateZ(-0.58), sph(1.1, c.main, 17.2, 12.2, -6), tube(0.3, 0.35, 2.6, c.gun, 17.6, 12.2, -6, 8));
      for (const z of [-5.5, 5.5]) g.add(box(4, 0.5, 4, c.dark, 11.4, 14.4, z));
      g.add(box(12, 0.5, 16, c.dark, -14, 14.4, 0), cyl(1.1, 1.1, 4, c.steelD, -21, 8, 6, 8));
      for (const z of [-12.4, 12.4]) g.add(box(4, 3.6, 1.6, c.drum, -16, 14.4, z), box(16, 1, 1.4, c.black, 2, 14.4, z));
      lampF(20.6, 11, -10.5); lampF(20.6, 11, 10.5);
      const t = new THREE.Group(); t.position.set(-2, 14.4, 0);
      const tb = cyl(8.6, 9.4, 4.6, c.main, 0, 0, 0, 18); tb.scale.x = 1.22; const td = sph(8.6, c.main, 0, 4.6, 0, 1.22, 0.36, 1, true);
      t.add(tb, td, box(6.5, 4.4, 13, c.main, -12, 0.8, 0), box(3.8, 5.2, 9.4, c.main, 10.6, 0.8, 0));
      t.add(cyl(2.4, 2.6, 2.4, c.main, -4, 6.4, 4, 12), cyl(2.5, 2.5, 0.4, c.dark, -4, 8.8, 4, 12), box(3.2, 0.4, 3.2, c.dark, -3, 7.4, -4));
      t.add(box(4.4, 0.9, 0.9, c.gun, -4, 9.6, 4), tube(0.28, 0.32, 6, c.gun, -1.8, 10.0, 4, 8), limb([-12, 5, -5], [-13, 19, -5.4], 0.12, c.black, 4));
      t.add(decal(f, 5.6, -1, 2.4, 9.5), decal(f, 5.6, -1, 2.4, -9.5, Math.PI), decal(f, 6.4, -2, 6.35, 0, 0, -Math.PI / 2));
      const bar = new THREE.Group(); bar.position.set(12.4, 3.4, 0);
      bar.add(tube(1.0, 1.25, 30, c.main, 0, 0, 0, 12), tube(1.45, 1.45, 2.6, c.main, 17, 0, 0, 12), tube(1.6, 1.6, 2.2, c.dark, 29.6, 0, 0, 12));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 30; break;
    }
    case 'jet': {
      // caça a hélice: fuselagem fina, asas retas, cabine em bolha, entrada de ar ventral
      g.add(tube(3.0, 1.2, 30, c.main, -16, 0, 0, 12), tube(3.0, 3.0, 3, c.main, 11, 0, 0, 12));
      const sp = cone(1.6, 3.4, c.dark, 15.6, -1.7, 0, 10).rotateZ(-Math.PI / 2); g.add(sp);
      prop(14.4, 0, 0, 6.2, f === 'solar' ? 4 : 3);
      g.add(sph(2.0, c.glass, 3.6, 2.4, 0, 2.4, 1.1, 0.9), box(6, 1.6, 2.4, c.main, -2, -3.6, 0));
      for (const z of [-1, 1]) {
        g.add(box(8, 0.7, 15, c.main, 1, -1.6, z * 8.6).rotateX(-z * 0.07), tube(0.22, 0.22, 2.8, c.gun, 4.8, -1.4, z * 6, 6));
        g.add(decal(f, 4.4, 1, -0.75, z * 11.2, 0, -Math.PI / 2), decal(f, 3, -8, 0.2, z * 1.78, z > 0 ? 0 : Math.PI));
      }
      g.add(box(4.2, 5, 0.6, c.main, -14.6, 0.4, 0).rotateZ(0.2), box(4, 0.5, 10, c.main, -14.6, 0.2, 0));
      g.userData.h = 12; break;
    }
    case 'bomber': {
      // bombardeiro quadrimotor: nariz envidraçado, torres de metralhadora, quatro motores com hélices
      g.add(tube(4.6, 2.2, 52, c.main, -28, 0, 0, 14), sph(4.6, c.glass, 24, 0, 0, 1.5, 1, 1), sph(3, c.glass, 16, 3.6, 0, 2, 0.8, 1));
      g.add(sph(2.2, c.glass, 9, 4.6, 0), sph(2.2, c.dark, -4, -4.6, 0), sph(1.8, c.glass, -28.2, 0.4, 0));
      for (const z of [-1, 1]) {
        g.add(box(14, 1.2, 34, c.main, 4, -0.8, z * 19).rotateX(-z * 0.04));
        for (const zz of [10, 22]) { g.add(tube(2.4, 2.1, 9, c.main, 5, -0.4, z * zz, 12), tube(2.5, 2.5, 1.4, c.dark, 13.6, -0.4, z * zz, 12)); prop(15.4, -0.4, z * zz, 5, 3); }
        g.add(decal(f, 7, 4, 0.5, z * 28, 0, -Math.PI / 2), decal(f, 5, -12, 0.3, z * 3.5, z > 0 ? 0 : Math.PI));
      }
      g.add(box(9, 11, 0.9, c.main, -25, 1.5, 0).rotateZ(0.3), box(8, 0.8, 20, c.main, -25, 0.6, 0));
      g.userData.h = 18; break;
    }
    case 'raider': {
      // carro blindado de seis rodas, chapas rebitadas, torreta com metralhadora e foguetes nas laterais
      for (const x of [-9, -1, 10]) for (const z of [-7.6, 7.6]) wheel(x, 3.8, z, 3.8, 2.8);
      g.add(box(30, 6, 13, c.main, 0, 3.8, 0), box(24, 4, 12.4, c.main, -1, 9.8, 0), box(6.4, 1.4, 12.4, c.main, 13, 8.6, 0).rotateZ(-0.6));
      for (const z of [-1, 1]) g.add(box(8, 0.5, 3, c.main, 10, 7.8, z * 7.6), box(8, 0.5, 3, c.main, -5, 7.8, z * 7.6), box(0.3, 0.6, 3, c.black, 15.6, 9.0, z * 3));
      for (let i = 0; i < 9; i++) for (const z of [-6.55, 6.55]) g.add(sph(0.35, c.dark, -12 + i * 3, 8.6, z));
      lampF(15.3, 7.2, -4); lampF(15.3, 7.2, 4);
      g.add(decal(f, 4.6, -4, 6.6, 6.55), decal(f, 4.6, -4, 6.6, -6.55, Math.PI), box(3, 2, 2, c.drum, -14, 9.8, 4));
      const t = new THREE.Group(); t.position.set(-2, 13.8, 0);
      t.add(cyl(4.5, 5, 4, c.main, 0, 0, 0, 12), sph(4.5, c.main, 0, 4, 0, 1, 0.4, 1, true), box(0.3, 0.6, 2.4, c.black, 4.6, 2.4, 0), tube(0.28, 0.32, 5, c.gun, 4.4, 1.6, 1.6, 8));
      const bar = new THREE.Group(); bar.position.set(0, 2.4, 0);
      for (const z of [-5.6, 5.6]) bar.add(box(9, 1.2, 2.4, c.main, -2, -0.6, z), tube(0.85, 0.85, 10, c.steelD, -5, 0.6, z * 0.96, 10), tube(0.9, 0.9, 0.5, c.black, 5, 0.6, z * 0.96, 10));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 22; break;
    }
    case 'moto': {
      // motocicleta com carro lateral: motor boxer, tanque em gota, metralhadora no sidecar e piloto
      const cl = c.cloth;
      wheel(-9, 3.4, -3, 3.4, 1.5); wheel(9.4, 3.4, -3, 3.4, 1.5); wheel(-3, 3.4, 8.6, 3.4, 1.5);
      g.add(limb([-9, 3.4, -3], [-2, 6, -3], 0.5, c.dark, 6), limb([-2, 3, -3], [5.6, 7.4, -3], 0.5, c.dark, 6), limb([9.4, 3.4, -3.9], [6.2, 10.6, -3.9], 0.4, c.steelD, 6), limb([9.4, 3.4, -2.1], [6.2, 10.6, -2.1], 0.4, c.steelD, 6));
      g.add(roll(1.7, 6.4, c.steelD, 0.4, 4, -3, 10), box(4, 3, 2.6, c.gun, -0.4, 2.6, -3), sph(2.3, c.main, 2.6, 8.2, -3, 1.7, 0.85, 0.8), box(4, 1, 2.8, c.black, -3.4, 7.6, -3), box(3, 0.9, 2.6, c.black, -7.4, 7.4, -3));
      g.add(limb([6.0, 11, -6.4], [6.0, 11, 0.4], 0.3, c.black, 5), sph(1.2, c.steel, 8.2, 9.2, -3), sph(0.9, c.lamp, 9.1, 9.2, -3, 0.5, 1, 1), limb([-8, 3, -4.6], [0, 3, -4.6], 0.5, c.steelD, 6));
      for (const x of [-9, 9.4]) g.add(box(6, 0.4, 2, c.main, x, 7, -3));
      // carro lateral com metralhadora
      g.add(tube(2.6, 3.2, 9, c.main, -5, 5.2, 5, 12), sph(2.6, c.main, 4, 5.2, 5, 1.7, 1, 1), sph(3.2, c.main, -5, 5.2, 5, 0.8, 1, 1), box(6, 0.8, 4.4, c.dark, -1.4, 7.6, 5), limb([-3, 3.4, -1.6], [-3, 3.4, 8.6], 0.4, c.dark, 5), box(6, 0.4, 2.2, c.main, -3, 7.0, 8.6));
      g.add(roll(3.0, 1.2, c.tire, -8.4, 7.2, 5, 14).rotateY(Math.PI / 2), decal(f, 3.4, 0, 5.4, 8.1), box(2.6, 2.4, 1.4, c.drum, -6, 8.4, -5));
      g.add(limb([3.4, 7, 5], [3.4, 10.2, 5], 0.3, c.steelD, 5), box(4.2, 1.1, 1.0, c.gun, 3.2, 10.2, 5), tube(0.28, 0.32, 5, c.gun, 5, 10.8, 5, 8), cyl(1.1, 1.1, 0.9, c.drum, 3, 11.3, 5, 10));
      // tripulação: piloto e metralhador
      for (const [x, z, y] of [[-3, -3, 8.4], [-2.6, 5, 7.6]] as const) {
        g.add(box(2.6, 5, 4.6, cl, x, y, z), sph(1.6, c.skin, x + 0.4, y + 7, z), sph(2.1, c.helm, x + 0.2, y + 7.3, z, 1.05, 0.9, 1.05, true), cyl(2.2, 2.4, 0.4, c.helm, x + 0.2, y + 7.0, z, 12));
        g.add(limb([x + 0.4, y + 4.2, z - 2.4], [z < 0 ? 5.8 : 2, z < 0 ? 11 : 10.6, z - (z < 0 ? 2.4 : 0.6)], 0.7, cl), limb([x + 0.4, y + 4.2, z + 2.4], [z < 0 ? 5.8 : 2, z < 0 ? 11 : 10.6, z + (z < 0 ? 2.4 : 0.6)], 0.7, cl));
      }
      for (const z of [-4.8, -1.2]) g.add(limb([-3, 8.6, z], [1.6, 6.6, z], 0.9, cl), limb([1.6, 6.6, z], [0.6, 3, z], 0.8, c.boot));
      g.userData.h = 18; break;
    }
    case 'titan': {
      // superpesado: casco de placas grossas, saias laterais, torre-caixa enorme e canhão de 128 mm com metralhadora em cima
      tracks(54, 33, false);
      g.add(box(50, 9, 25, c.main, 0, 3.2, 0), box(46, 6.4, 36, c.main, -2, 11, 0), roll(4.4, 25, c.main, 24, 6, 0, 12), box(16, 1.9, 32, c.main, 20.6, 10.6, 0).rotateZ(-0.62));
      for (const z of [-19, 19]) for (let i = 0; i < 6; i++) g.add(box(8, 7.4, 0.9, i % 3 === 1 ? c.dark : c.main, -21 + i * 8.6, 4.6, z));
      for (const z of [-6, 6]) g.add(box(5, 0.6, 5, c.dark, 13, 17.4, z)); g.add(box(15, 0.6, 24, c.dark, -17, 17.4, 0), box(3, 1.4, 10, c.black, -17, 17.8, -6), box(3, 1.4, 10, c.black, -17, 17.8, 6));
      for (const z of [-9, 9]) g.add(cyl(1.5, 1.5, 7, c.steelD, -26, 8, z, 10).rotateZ(0.2)); for (const z of [-16, 16]) g.add(box(9, 3.4, 2.4, c.drum, -14, 17.4, z), box(17, 1, 1.4, c.black, 4, 17.4, z));
      lampF(25, 13.6, -13); lampF(25, 13.6, 13); g.add(limb([-24, 14, 12], [-28, 11, 0], 0.5, c.black, 5), limb([-24, 14, -12], [-28, 11, 0], 0.5, c.black, 5));
      const t = new THREE.Group(); t.position.set(-3, 17.4, 0);
      t.add(cyl(11.6, 12, 1.4, c.dark, 0, 0, 0, 18), box(25, 9.6, 21, c.main, -2, 1.2, 0), box(9, 8, 17, c.main, -17, 2, 0), box(4, 8.6, 17, c.main, 11.6, 1.7, 0), box(26, 0.7, 19, c.dark, -3, 10.8, 0));
      for (const z of [-11.2, 11.2]) { t.add(decal(f, 7.4, -5, 6, z, z > 0 ? 0 : Math.PI)); for (let i = 0; i < 4; i++) t.add(box(3.4, 5.4, 1, c.steelD, 5 - i * 4.4 + 2, 3, z * 0.99)); }
      t.add(cyl(3.2, 3.5, 3, c.main, -7, 11.4, 5, 12), cyl(3.4, 3.4, 0.5, c.dark, -7, 14.4, 5, 12), box(4, 0.5, 4, c.dark, -6, 11.6, -5), decal(f, 7.4, 3, 11.65, 0, 0, -Math.PI / 2));
      t.add(box(4.6, 1.1, 1.1, c.gun, -5.6, 15.6, 5), tube(0.3, 0.36, 6.4, c.gun, -3.2, 16.1, 5, 8), limb([-20, 9, -7], [-21, 27, -7.6], 0.14, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(13.6, 6, 0);
      bar.add(tube(4.2, 4.6, 4, c.main, -0.6, 0, 0, 14), tube(1.7, 2.3, 34, c.main, 2, 0, 0, 14), tube(2.5, 2.5, 3, c.main, 18, 0, 0, 14), tube(2.7, 2.7, 4.4, c.dark, 34, 0, 0, 14), tube(0.6, 0.7, 9, c.gun, 2, 1, 5, 8));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 40; break;
    }
    case 'croc': {
      // tanque de infantaria com lança-chamas: casco longo e reto, esteiras que envolvem o casco, projetor no lugar da metralhadora e reboque de combustível
      for (const z of [-11, 11]) {
        g.add(box(41, 9.4, 6, c.black, 0, 1.4, z), box(43, 1.2, 6.4, c.main, 0, 10.8, z)); for (const x of [-20.4, 20.4]) g.add(roll(4.6, 6, c.black, x, 6, z, 14), roll(2.6, 6.4, c.steelD, x, 6, z, 10));
        for (let i = 0; i < 9; i++) g.add(roll(1.9, 6.3, c.steelD, -16 + i * 4, 2.6, z, 10)); g.add(box(26, 5, 0.8, c.main, 0, 5.2, z + Math.sign(z) * 3.4), box(6, 5.6, 1, c.dark, 0, 4.8, z + Math.sign(z) * 3.5));
      }
      g.add(box(38, 8, 17, c.main, 0, 3.4, 0), box(1.4, 8, 17, c.main, 18, 4, 0), box(30, 2.2, 21, c.main, -2, 11.4, 0), box(12, 0.5, 15, c.dark, -13, 13.6, 0));
      g.add(cyl(1.6, 1.8, 2.4, c.main, 18.4, 7.4, -4.6, 10).rotateZ(-Math.PI / 2), tube(0.6, 0.8, 6, c.steelD, 19.4, 7.6, -4.6, 10), tube(1.0, 1.0, 1.6, c.black, 25, 7.6, -4.6, 10)); lampF(19, 11, 6);
      const t = new THREE.Group(); t.position.set(1, 13.6, 0);
      t.add(cyl(8.4, 8.8, 0.9, c.dark, 0, 0, 0, 16), box(15, 7.5, 14, c.main, -1, 0, 0), box(5, 6.2, 9, c.main, 7.6, 0.6, 0), box(5, 5.6, 11, c.main, -9.4, 1, 0), cyl(2.3, 2.5, 2.2, c.main, -3, 7.4, 3.4, 12), cyl(2.4, 2.4, 0.4, c.dark, -3, 9.6, 3.4, 12), box(3, 0.4, 3, c.dark, -2, 7.6, -3.4));
      t.add(decal(f, 5, -1.4, 4.2, 7.2), decal(f, 5, -1.4, 4.2, -7.2, Math.PI), limb([-10, 6, -4], [-11, 21, -4.4], 0.12, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(9.6, 4, 0); bar.add(tube(0.9, 1.1, 14, c.main, 0, 0, 0, 12), tube(1.3, 1.3, 1.8, c.dark, 13.6, 0, 0, 10)); t.add(bar); g.add(t);
      // reboque blindado de combustível
      g.add(limb([-20, 5, 0], [-25, 5, 0], 0.8, c.steelD, 6), box(13, 8, 13, c.main, -31.5, 3.6, 0), box(12, 1.4, 11, c.main, -31.5, 11.6, 0)); for (const z of [-7.4, 7.4]) g.add(roll(3.8, 2.4, c.tire, -31.5, 3.8, z, 14), roll(1.7, 2.7, c.steelD, -31.5, 3.8, z, 10)); g.add(cyl(1.4, 1.4, 1.4, c.hazard, -31.5, 12.8, 0, 10));
      g.userData.barrel = bar; g.userData.h = 26; break;
    }
    case 'semovente': {
      // canhão de assalto baixo: casamata rebitada larga, obus curto de 75 mm descentrado e trem de rodas pequenas
      tracks(35, 22, false);
      g.add(box(32, 6, 16.5, c.main, 0, 3.2, 0), roll(3.2, 15.5, c.main, 15.4, 5, 0, 12), box(9, 1.2, 21, c.main, 13.4, 7.4, 0).rotateZ(-0.4));
      g.add(box(19, 7, 22, c.main, 1, 9, 0), box(18, 0.8, 21, c.dark, 1, 16, 0), box(12, 3, 18, c.main, -12, 9, 0), box(9, 0.4, 13, c.dark, -12, 12, 0));
      for (let i = 0; i < 7; i++) for (const z of [-11.15, 11.15]) g.add(sph(0.38, c.dark, -7 + i * 2.7, 14.8, z), sph(0.38, c.dark, -7 + i * 2.7, 10, z)); for (let i = 0; i < 7; i++) g.add(sph(0.38, c.dark, 10.7, 14.8, -9 + i * 3));
      g.add(box(0.4, 0.9, 4, c.black, 10.8, 13.6, 6), box(4, 0.4, 4, c.dark, -1, 16.6, 5), box(4, 0.4, 4, c.dark, -1, 16.6, -5), decal(f, 5, 0, 12.6, 11.3), decal(f, 5, 0, 12.6, -11.3, Math.PI), decal(f, 6, 4, 16.95, 0, 0, -Math.PI / 2));
      for (const z of [-9, 9]) g.add(box(3, 3.4, 1.6, c.drum, -14, 12.2, z)); for (let i = 0; i < 4; i++) g.add(sph(1.9, c.sand, -9 + i * 1.2, 13, -4 + i * 2.8, 1.3, 0.6, 1)); lampF(16, 9.4, -8.6);
      g.add(box(3.4, 1, 1, c.gun, -1, 18.2, 5), tube(0.26, 0.3, 5, c.gun, 0.6, 18.6, 5, 8), limb([-6, 16, -9], [-7, 30, -9.4], 0.12, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(10.2, 12.4, -1.6); bar.add(sph(3.6, c.main, 0, 0, 0, 1, 1, 1.2), tube(1.3, 1.6, 14, c.main, 0, 0, 0, 12), tube(1.7, 1.7, 2.6, c.dark, 13.6, 0, 0, 12)); g.add(bar);
      g.userData.barrel = bar; g.userData.h = 22; break;
    }
    case 'buggy': {
      // jipe 4x4 aberto: capô baixo, para-brisa rebatível, banco de lona, estepe atrás e metralhadora .50 no pedestal
      for (const [x, z] of [[-8, -6.4], [8, -6.4], [-8, 6.4], [8, 6.4]]) wheel(x, 3.4, z, 3.4, 2.4);
      g.add(box(20, 1.6, 8, c.dark, 0, 2.4, 0), box(17, 4, 11, c.main, -1.5, 3.6, 0), box(6.5, 2.4, 10.4, c.main, 8.8, 5.2, 0));
      g.add(box(0.5, 4.4, 8, c.dark, 12.3, 3.4, 0));
      for (let i = 0; i < 7; i++) g.add(box(0.6, 3.4, 0.4, c.black, 12.6, 3.8, -3 + i));
      for (const z of [-6.6, 6.6]) g.add(box(7.4, 0.5, 3, c.main, 8.6, 6.4, z), box(6, 0.5, 3, c.main, -8, 6.4, z));
      g.add(box(0.4, 0.5, 10.6, c.main, 5.4, 11.4, 0), box(0.25, 3.6, 9.6, c.glass, 5.4, 7.8, 0));
      for (const z of [-5.1, 5.1]) g.add(box(0.4, 4, 0.5, c.main, 5.4, 7.6, z));
      for (const z of [-2.6, 2.6]) g.add(box(3, 2.0, 3.4, c.canvas, 0, 7.6, z), box(0.8, 3, 3.4, c.canvas, -1.6, 8.6, z));
      g.add(box(4, 1.4, 9, c.canvas, -6, 7.6, 0), limb([3.4, 7.6, -2.6], [2.4, 10.4, -2.6], 0.3, c.black, 4));
      g.add(roll(3.1, 1.6, c.tire, -11.1, 6.8, 0, 14).rotateY(Math.PI / 2), box(1.4, 3, 2.4, c.drum, -10.4, 4.4, -4));
      g.add(limb([-4, 7.6, 0], [-4, 13.0, 0], 0.35, c.steelD, 6), box(5, 1.4, 1.4, c.gun, -3, 13.4, 0), tube(0.3, 0.36, 6, c.gun, -0.5, 14.0, 0, 8), box(1.6, 1.6, 1.4, c.drum, -3, 12.2, 1.5));
      for (const z of [-3.4, 3.4]) lampF(12.4, 5.8, z);
      g.add(limb([-9.4, 6, 5], [-10.4, 20, 5.4], 0.12, c.black, 4), decal(f, 4.2, 8.8, 7.65, 0, 0, -Math.PI / 2));
      g.userData.h = 16; break;
    }
    case 'tank': {
      // tanque médio dos anos 40: casco rebitado, glacis inclinado, torre arredondada e canhão curto
      tracks(36, 22, f === 'ferro');
      g.add(box(32, 7, 17, c.main, 0, 3.2, 0), box(26, 4.2, 24, c.main, -3, 9.4, 0), roll(3.4, 16, c.main, 15.6, 5, 0, 12));
      g.add(box(10, 1.4, 22, c.main, 13.2, 7.6, 0).rotateZ(-0.55), sph(1, c.main, 14.6, 11.6, -5), tube(0.3, 0.35, 2.6, c.gun, 15, 11.6, -5, 8));
      g.add(box(1.4, 0.8, 9, c.black, 11.6, 12.4, 3).rotateZ(-0.55));
      for (const z of [-5, 5]) g.add(box(4, 0.5, 4, c.dark, 8.6, 13.6, z));
      g.add(box(10, 0.4, 14, c.dark, -10, 13.6, 0));
      for (const z of [-5, 5]) g.add(cyl(1, 1, 4, c.steelD, -16.5, 6.4, z, 8));
      for (const z of [-10, 10]) g.add(box(2.5, 3.4, 1.4, c.drum, -14, 13.6, z));
      lampF(16.4, 11.4, -9.4); lampF(16.4, 11.4, 9.4);
      const t = new THREE.Group(); t.position.y = 13.6;
      t.add(cyl(7.2, 8.2, 5.6, c.main, -1, 0, 0, 16), sph(7.2, c.main, -1, 5.6, 0, 1, 0.32, 1, true), box(5, 4, 10, c.main, -8.5, 0.8, 0), box(3.2, 4.4, 7, c.main, 6.4, 1, 0));
      t.add(cyl(2.2, 2.4, 2.2, c.main, -3, 6.2, 3.2, 12), cyl(2.3, 2.3, 0.4, c.dark, -3, 8.4, 3.2, 12), box(3, 0.4, 3, c.dark, -2, 7.4, -3.4));
      if (f === 'solar') t.add(box(4, 0.8, 0.8, c.gun, -3.4, 9.4, 3.2), tube(0.25, 0.3, 5, c.gun, -1.4, 9.8, 3.2, 8));
      t.add(decal(f, 5, -1, 3, 8.3), decal(f, 5, -1, 3, -8.3, Math.PI), decal(f, 6, -1, 7.45, 0, 0, -Math.PI / 2), limb([-8, 4.8, -4], [-9, 18, -4.4], 0.12, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(7.8, 2.9, 0);
      bar.add(tube(0.85, 1.05, 20, c.main, 0, 0, 0, 12), f === 'ferro' ? tube(1.3, 1.3, 1.8, c.dark, 19.6, 0, 0, 10) : tube(1.0, 1.0, 1.0, c.dark, 19.8, 0, 0, 10));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 26; break;
    }
    case 'harvester': {
      // caminhão-tanque 6x6: cabine com capô e para-lamas, tanque de combustível cilíndrico com cintas
      for (const x of [-12, -5, 11]) for (const z of [-7.4, 7.4]) wheel(x, 4.0, z, 4.0, 3.0);
      g.add(box(34, 2, 10, c.dark, 0, 3.6, 0), box(8, 5.5, 10, c.main, 13, 5.4, 0), box(0.5, 5, 8, c.dark, 17.2, 5.4, 0));
      for (let i = 0; i < 6; i++) g.add(box(0.6, 4.2, 0.4, c.black, 17.5, 5.8, -2.6 + i * 1.04));
      for (const z of [-6.6, 6.6]) g.add(box(8, 0.6, 3.4, c.main, 11, 8.6, z));
      g.add(box(7, 8, 13, c.main, 5.5, 5.4, 0), box(0.3, 3, 10, c.glass, 9.1, 9.4, 0), box(7.4, 0.6, 13.4, c.main, 5.5, 13.4, 0));
      for (const z of [-6.6, 6.6]) g.add(box(4, 3, 0.3, c.glass, 5.5, 9.4, z));
      g.add(tube(6, 6, 19.5, c.main, -18, 12, 0, 16), cyl(2, 2, 1.4, c.dark, -8, 17.4, 0, 10));
      for (let i = 0; i < 4; i++) g.add(tube(6.25, 6.25, 0.8, c.dark, -16 + i * 5.4, 12, 0, 16));
      g.add(box(1, 4, 1, c.steelD, -18.4, 3, 2), roll(0.8, 6, c.black, -18.6, 5, 0, 8), decal(f, 4.6, -8, 12, 6.1), decal(f, 4.6, -8, 12, -6.1, Math.PI));
      for (const z of [-4, 4]) lampF(17.4, 7, z);
      g.userData.h = 20; break;
    }
    case 'flak': {
      // antiaéreo autopropulsado: chassi de tanque com torre aberta de chapas e canhão quádruplo de 20 mm
      tracks(34, 21, false);
      g.add(box(31, 6.5, 16.5, c.main, 0, 3.2, 0), box(27, 3, 23, c.main, -2, 9.4, 0), box(8, 1.4, 21, c.main, 13.4, 8.2, 0).rotateZ(-0.5));
      lampF(16.4, 9.6, -8.4); lampF(16.4, 9.6, 8.4);
      for (const z of [-10, 10]) g.add(box(2.4, 3.2, 1.4, c.drum, -12, 12.4, z));
      const t = new THREE.Group(); t.position.y = 12.4;
      t.add(cyl(7.2, 7.2, 0.8, c.dark, 0, 0, 0, 16));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832 + 0.39; t.add(box(5.8, 6, 0.8, c.main, Math.cos(a) * 6.6, 0, Math.sin(a) * 6.6).rotateY(-a + Math.PI / 2)); }
      t.add(decal(f, 4.4, 0, 3, 6.75));
      const bar = new THREE.Group(); bar.position.set(0, 4.4, 0); bar.rotation.z = 0.6;
      bar.add(box(5, 5, 6, c.main, -1, -2.5, 0), box(0.6, 5, 8, c.main, 3, -2.5, 0));
      for (const y of [-1.2, 1.2]) for (const z of [-2, 2]) bar.add(tube(0.35, 0.42, 13, c.gun, 1, y, z, 8), tube(0.6, 0.5, 1.4, c.black, 14, y, z, 8));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 24; break;
    }
    case 'mlrs': {
      // caminhão lança-foguetes 6x6: trilhos inclinados com foguetes de 132 mm
      for (const x of [-13, -5, 11]) for (const z of [-7.6, 7.6]) wheel(x, 4.0, z, 4.0, 3.0);
      g.add(box(38, 2, 10, c.dark, 0, 3.8, 0), box(8, 5, 9.6, c.main, 14.5, 5.6, 0), box(0.5, 4.6, 7.4, c.dark, 18.7, 5.8, 0));
      for (const z of [-6.6, 6.6]) g.add(box(8, 0.6, 3.6, c.main, 12.5, 9, z));
      g.add(box(7, 7.5, 12, c.main, 7, 5.6, 0), box(0.3, 3, 9.6, c.glass, 10.6, 9.4, 0), box(7.4, 0.6, 12.4, c.main, 7, 13.1, 0));
      for (const z of [-6.1, 6.1]) g.add(box(3.6, 2.8, 0.3, c.glass, 7, 9.4, z));
      g.add(box(24, 1.6, 13, c.main, -7, 5.8, 0), decal(f, 4.4, 7, 8.6, 6.15), decal(f, 4.4, 7, 8.6, -6.15, Math.PI));
      for (const z of [-5, 5]) g.add(limb([-14, 7.4, z], [-9, 10.6, z], 0.6, c.steelD, 6), limb([2, 7.4, z], [-1, 12.2, z], 0.6, c.steelD, 6));
      lampF(18.8, 8.4, -3.4); lampF(18.8, 8.4, 3.4);
      const pod = new THREE.Group(); pod.position.set(-5, 11.2, 0); pod.rotation.z = 0.28;
      for (const z of [-7.2, 7.2]) pod.add(box(26, 1.2, 0.6, c.main, 0, -0.8, z));
      for (let j = 0; j < 8; j++) { const z = -6.3 + j * 1.8; pod.add(box(24, 0.5, 0.6, c.steelD, 0, 0, z), tube(0.55, 0.55, 18, c.drum, -9, 1.0, z, 8), cone(0.55, 1.6, c.gear, 9.8, 0.2, z, 8).rotateZ(-Math.PI / 2)); }
      g.add(pod); g.userData.barrel = pod; g.userData.h = 22; break;
    }
    case 'heli': {
      // avião de ataque ao solo: motor radial na frente, asas baixas com bombas e foguetes, cabine blindada
      g.add(tube(3.4, 1.4, 26, c.main, -14, 0, 0, 12), tube(3.6, 3.6, 4, c.dark, 12, 0, 0, 14));
      const sp = cone(1.4, 2.8, c.dark, 17.4, -1.4, 0, 10).rotateZ(-Math.PI / 2); g.add(sp);
      prop(16.6, 0, 0, 6.6, 3);
      g.add(sph(2.2, c.glass, 5, 3, 0, 2.2, 1, 0.9));
      for (const z of [-1, 1]) {
        g.add(box(9, 0.8, 17, c.main, 2, -2.6, z * 9.5).rotateX(-z * 0.08), tube(0.25, 0.25, 3, c.gun, 6.4, -2.2, z * 7, 6));
        g.add(tube(0.9, 0.9, 6, c.drum, -2, -4.4, z * 5, 8), cone(0.9, 1.4, c.drum, 4.7, -5.1, z * 5, 8).rotateZ(-Math.PI / 2));
        for (const dz of [11.4, 13]) g.add(tube(0.35, 0.35, 5, c.gear, -1, -3.6, z * dz, 6));
        g.add(decal(f, 5, 1, -1.65, z * 12, 0, -Math.PI / 2), decal(f, 3.2, -6, 0.4, z * 2.3, z > 0 ? 0 : Math.PI));
      }
      g.add(box(5, 6, 0.6, c.main, -12.5, 0.6, 0).rotateZ(0.25), box(4.5, 0.5, 12, c.main, -12.5, 0.4, 0));
      g.userData.h = 14; break;
    }
    default: break;
  }
  if (props.length) g.userData.props = props;
  return g;
}
let propM: THREE.MeshBasicMaterial | null = null;
/** borrão de movimento da hélice: rastro das pás e o anel amarelo das pontas */
const propMat = () => {
  if (propM) return propM;
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d')!, im = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = (i + 0.5) / S * 2 - 1, v = (j + 0.5) / S * 2 - 1, r = Math.hypot(u, v), p = (j * S + i) * 4, tip = r > 0.87 && r < 0.97, k = Math.abs(Math.cos(Math.atan2(v, u) * 1.5)) ** 10;
    im.data[p] = tip ? 196 : 22; im.data[p + 1] = tip ? 158 : 22; im.data[p + 2] = tip ? 58 : 20; im.data[p + 3] = r > 0.98 ? 0 : 255 * (tip ? 0.3 : 0.1 + 0.26 * k * (1 - r * 0.5));
  }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return propM = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });
};

// ---------- otimização: funde malhas por material e desenha contornos ----------
const edgeMats = new Map<THREE.Material, THREE.LineBasicMaterial>();
function edgeMat(m: THREE.MeshStandardMaterial): THREE.LineBasicMaterial {
  let e = edgeMats.get(m);
  if (!e) { e = new THREE.LineBasicMaterial({ color: m.color.clone().multiplyScalar(0.3), transparent: true, opacity: 0.4 }); edgeMats.set(m, e); }
  return e;
}
function optimize(root: THREE.Object3D, edges = true) {
  const groups: THREE.Object3D[] = [];
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) return; groups.push(o); });
  for (const grp of groups) {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const rm: THREE.Object3D[] = [];
    for (const ch of grp.children) {
      const m = ch as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) continue;
      m.updateMatrix();
      let geo = m.geometry.clone();
      if (geo.index) geo = geo.toNonIndexed();
      geo.applyMatrix4(m.matrix);
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
      let list = byMat.get(m.material); if (!list) { list = []; byMat.set(m.material, list); }
      list.push(geo); rm.push(ch);
    }
    for (const ch of rm) { grp.remove(ch); (ch as THREE.Mesh).geometry.dispose(); }
    for (const [mt, list] of byMat) {
      const merged = mergeGeometries(list, false);
      for (const l of list) l.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mt); grp.add(mesh);
      const sm = mt as THREE.MeshStandardMaterial;
      if (edges && sm.isMeshStandardMaterial && !sm.transparent && sm.emissiveIntensity < 0.3) {
        const ln = new THREE.LineSegments(new THREE.EdgesGeometry(merged, 32), edgeMat(sm));
        ln.raycast = () => { /* contornos não participam da seleção */ };
        grp.add(ln);
      }
    }
  }
}

let aoTex: THREE.CanvasTexture | null = null;
let aoMat: THREE.MeshBasicMaterial | null = null;
/** sombra de contato suave sob a peça (oclusão ambiente barata, sem custo por quadro) */
function aoBlob(w: number, d: number, strength: number): THREE.Mesh {
  if (!aoTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    aoTex = new THREE.CanvasTexture(c);
    aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), aoMat!.clone());
  (m.material as THREE.MeshBasicMaterial).opacity = strength;
  m.rotation.x = -Math.PI / 2; m.position.y = 0.35; m.renderOrder = 1;
  return m;
}

export function buildModel(kind: Kind, f: Faction, ao = false): THREE.Group {
  const glb = DEFS[kind].building ? null : glbModel(kind, f);
  const g = glb ?? (DEFS[kind].building ? buildStructure(kind, f) : buildUnit(kind, f));
  if (!glb) optimize(g, FINISH.outline && (DEFS[kind].building || DEFS[kind].category !== 'infantry'));
  if (ao && DEFS[kind].armor !== 'air') {
    const bb = new THREE.Box3().setFromObject(g), sz = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const b = aoBlob(sz.x * 1.55 + 6, sz.z * 1.55 + 6, (DEFS[kind].building ? 0.62 : 0.5) * FINISH.blob);
    b.position.x = c.x; b.position.z = c.z; g.add(b);
  }
  g.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { const mt = m.material as THREE.Material; o.castShadow = !mt.transparent; o.receiveShadow = true; }
  });
  g.userData.kind = kind;
  return g;
}

export function dispose(g: THREE.Object3D) {
  g.traverse(o => { const m = o as THREE.Mesh; if (m.geometry && !m.userData.shared) m.geometry.dispose(); });
}

// ---------- Ícones 3D para a barra lateral ----------
let iconR: THREE.WebGLRenderer | null = null;
let iconScene: THREE.Scene | null = null;
let iconCam: THREE.PerspectiveCamera | null = null;
const iconCache = new Map<string, HTMLCanvasElement>();
export function modelIcon(kind: Kind, f: Faction, w: number, h: number, opts: { bg?: boolean; rot?: number } = {}): HTMLCanvasElement | null {
  const bgOn = opts.bg ?? true;
  const key = `${kind}|${f}|${w}|${h}|${bgOn ? 1 : 0}|${opts.rot ?? ''}|${glbLoaded(kind) && glbOn && Storage.data.detailModels !== false ? 'g' : 'p'}`;
  const hit = iconCache.get(key);
  if (hit) { const c = document.createElement('canvas'); c.width = hit.width; c.height = hit.height; c.getContext('2d')!.drawImage(hit, 0, 0); return c; }
  try {
    const R = 2;
    if (!iconR) {
      iconR = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      iconR.outputColorSpace = THREE.SRGBColorSpace; iconR.toneMapping = THREE.ACESFilmicToneMapping; iconR.toneMappingExposure = 1.05;
      iconScene = new THREE.Scene();
      iconScene.add(new THREE.HemisphereLight(0xe8ecdf, 0x6a6650, 2.1));
      const dl = new THREE.DirectionalLight(0xfff0d8, 4.2); dl.position.set(-50, 110, 120); iconScene.add(dl);
      iconCam = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    }
    iconR.setSize(w * R, h * R, false);
    iconCam!.aspect = w / h; iconCam!.updateProjectionMatrix();
    const m = buildModel(kind, f);
    m.rotation.y = opts.rot ?? (DEFS[kind].building ? 0 : 0.4); m.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(m), size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
    const rad = Math.max(size.x, size.z * 1.1, size.y * 1.4);
    const dist = rad * (DEFS[kind].building ? 2.25 : 2.05);
    iconCam!.position.set(ctr.x - dist * 0.55, ctr.y + dist * 0.62, ctr.z + dist * 0.75);
    iconCam!.lookAt(ctr.x, ctr.y - size.y * 0.1, ctr.z);
    iconScene!.add(m);
    iconR.render(iconScene!, iconCam!);
    iconScene!.remove(m); dispose(m);
    const out = document.createElement('canvas'); out.width = w * R; out.height = h * R;
    const x = out.getContext('2d')!;
    if (bgOn) {
      const g = x.createRadialGradient(out.width / 2, out.height / 2, 4, out.width / 2, out.height / 2, out.width * 0.7);
      g.addColorStop(0, '#6b6f4e'); g.addColorStop(1, '#383c28');
      x.fillStyle = g; x.fillRect(0, 0, out.width, out.height);
    }
    x.drawImage(iconR.domElement, 0, 0);
    iconCache.set(key, out);
    const c2 = document.createElement('canvas'); c2.width = out.width; c2.height = out.height; c2.getContext('2d')!.drawImage(out, 0, 0);
    return c2;
  } catch { return null; }
}
