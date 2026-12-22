import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFS, FACTIONS, Faction, Kind, TILE } from '../config';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import tank2Url from '../assets/models/tank2.glb?url';
import tank3Url from '../assets/models/tank3.glb?url';
import tank4Url from '../assets/models/tank4.glb?url';
import { Storage } from '../systems/Storage';

// ---------- modelos prontos (GLB) com reserva procedural ----------
/** Cada unidade pode ter um modelo .glb (comprimido com gltf-transform/meshopt). Se o arquivo faltar,
 *  falhar ao carregar ou a opção "Modelos detalhados" estiver desligada, usa o modelo procedural abaixo.
 *  len = comprimento final em px do mundo; yaw = giro para a frente apontar para +X. Licenças: src/assets/models/LICENSES.md */
interface GlbSpec { url: string; len: number; yaw: number }
// Modelos prontos (GLB) com reserva procedural: se o arquivo falhar, a unidade usa o modelo desenhado em código
const GLB: Partial<Record<Kind, GlbSpec>> = {
  artillery: { url: tank2Url, len: 50, yaw: Math.PI },
  prism: { url: tank3Url, len: 50, yaw: Math.PI },
  cryo: { url: tank4Url, len: 54, yaw: Math.PI },
};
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
  const P = FACTIONS[f], c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!; x.translate(64, 64);
  x.fillStyle = P.accent; x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 6;
  if (f === 'solar') {
    for (let i = 0; i < 12; i++) { x.save(); x.rotate((i / 12) * 6.2832); x.beginPath(); x.moveTo(-6, -34); x.lineTo(0, -58); x.lineTo(6, -34); x.closePath(); x.stroke(); x.fill(); x.restore(); }
    x.beginPath(); x.arc(0, 0, 28, 0, 7); x.stroke(); x.fill();
    x.fillStyle = P.dark; x.beginPath(); x.arc(0, 0, 14, 0, 7); x.fill();
  } else if (f === 'boreal') {
    for (let i = 0; i < 6; i++) { x.save(); x.rotate((i / 6) * 6.2832); x.beginPath(); x.moveTo(-5, -8); x.lineTo(-5, -50); x.lineTo(0, -60); x.lineTo(5, -50); x.lineTo(5, -8); x.closePath(); x.stroke(); x.fill(); x.restore(); }
    x.beginPath(); x.arc(0, 0, 18, 0, 7); x.stroke(); x.fill(); x.fillStyle = P.dark; x.beginPath(); x.arc(0, 0, 8, 0, 7); x.fill();
  } else if (f === 'viboras') {
    x.beginPath(); x.moveTo(0, -58); x.lineTo(46, 0); x.lineTo(0, 58); x.lineTo(-46, 0); x.closePath(); x.stroke(); x.fill();
    x.fillStyle = P.dark; x.beginPath(); x.moveTo(-24, -6); x.quadraticCurveTo(0, -30, 24, -6); x.quadraticCurveTo(0, 8, -24, -6); x.fill();
    x.fillStyle = P.main; x.fillRect(-3, 6, 6, 30);
  } else {
    for (let i = 0; i < 8; i++) { x.save(); x.rotate((i / 8) * 6.2832); x.beginPath(); x.rect(-9, -56, 18, 22); x.stroke(); x.fill(); x.restore(); }
    x.beginPath(); x.arc(0, 0, 40, 0, 7); x.stroke(); x.fill();
    x.fillStyle = P.dark; x.beginPath(); x.arc(0, 0, 20, 0, 7); x.fill();
    x.fillStyle = P.accent; x.fillRect(-4, -34, 8, 68); x.fillRect(-34, -4, 68, 8);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; emblemCache.set(f, t); return t;
}


/** Desgaste procedural no shader (sem texturas): lama e poeira nas partes baixas e esteiras, manchas de fuligem,
 *  riscos de metal exposto e rugosidade maior onde há sujeira. Usa a posição no mundo, então funciona em qualquer modelo. */
export function weather<T extends THREE.MeshStandardMaterial>(m: T, amt = 1, camo?: { a: string; b: string; s: number }): T {
  const v3 = (h: string) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
  const camoGl = camo ? `
vec3 cBase = max(diffuse, vec3(0.02));
float cm1 = smoothstep(0.50, 0.55, wN(vLPos * ${camo.s.toFixed(3)} + vec3(3.1, 7.7, 1.3)));
float cm2 = smoothstep(0.57, 0.62, wN(vLPos * ${(camo.s * 1.45).toFixed(3)} + vec3(11.0, 2.0, 5.0)));
diffuseColor.rgb *= mix(vec3(1.0), ${v3(camo.a)} / cBase, cm1);
diffuseColor.rgb *= mix(vec3(1.0), ${v3(camo.b)} / cBase, cm2 * (1.0 - cm1));` : '';
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vLPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLPos = transformed;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
varying vec3 vLPos;
float wH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float wN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wH(i), wH(i + vec3(1,0,0)), f.x), mix(wH(i + vec3(0,1,0)), wH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wH(i + vec3(0,0,1)), wH(i + vec3(1,0,1)), f.x), mix(wH(i + vec3(0,1,1)), wH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>${camoGl}
float wn = wN(vWPos * 0.32) * 0.6 + wN(vWPos * 1.4) * 0.4;
float wDirt = smoothstep(10.0, 0.5, vWPos.y) * (0.4 + 0.6 * wn) * ${amt.toFixed(2)};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.24, 0.18), wDirt * 0.65);
diffuseColor.rgb *= 0.78 + 0.34 * wn;
float wScr = step(0.93, wN(vWPos * vec3(2.6, 0.35, 2.6))) * (1.0 - wDirt);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.54, 0.5), wScr * 0.45 * ${amt.toFixed(2)});`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + wDirt * 0.3 - wScr * 0.25, 0.0, 1.0);');
  };
  m.customProgramCacheKey = () => 'weather' + amt + (camo ? camo.a + camo.b + camo.s : '');
  return m;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string | number, o: { metal?: number; rough?: number; emissive?: string | number; ei?: number; opacity?: number; grain?: boolean; camo?: { a: string; b: string; s: number } } = {}): THREE.MeshStandardMaterial {
  const useGrain = o.grain ?? (!o.emissive && (o.opacity ?? 1) >= 1);
  const key = `${color}|${o.metal ?? 0.3}|${o.rough ?? 0.6}|${o.emissive ?? ''}|${o.ei ?? 0}|${o.opacity ?? 1}|${useGrain ? 1 : 0}|${o.camo ? o.camo.a + o.camo.b + o.camo.s : ''}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, metalness: o.metal ?? 0.3, roughness: o.rough ?? 0.6,
      emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 0,
      transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1,
      map: useGrain ? grain() : null,
      roughnessMap: useGrain && (o.metal ?? 0.3) >= 0.3 ? wear() : null,
      bumpMap: useGrain ? wear() : null, bumpScale: 0.6,
      envMapIntensity: 0.55 + (o.metal ?? 0.3) * 0.9,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    if (!o.emissive && (o.opacity ?? 1) >= 1) weather(m, 1, o.camo);
    matCache.set(key, m);
  }
  return m;
}

type M = THREE.Material;
const box = (w: number, h: number, d: number, m: M, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); return o;
};
const cyl = (rt: number, rb: number, h: number, m: M, x = 0, y = 0, z = 0, seg = 14) => {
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
  const g = new THREE.CylinderGeometry(1, 1, w, 3);
  const o = new THREE.Mesh(g, m);
  o.rotation.z = Math.PI / 2; o.rotation.x = Math.PI / 2;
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

function padTexture(P: { main: string }): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#2b323b'; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(255,255,255,0.08)'; x.lineWidth = 2;
  for (let i = 1; i < 8; i++) { x.beginPath(); x.moveTo(i * 32, 0); x.lineTo(i * 32, 256); x.moveTo(0, i * 32); x.lineTo(256, i * 32); x.stroke(); }
  x.strokeStyle = P.main; x.lineWidth = 8; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke();
  x.strokeStyle = '#f2f5f8'; x.lineWidth = 16; x.lineCap = 'round';
  x.beginPath(); x.moveTo(98, 78); x.lineTo(98, 178); x.moveTo(158, 78); x.lineTo(158, 178); x.moveTo(98, 128); x.lineTo(158, 128); x.stroke();
  x.fillStyle = '#ffcc33';
  for (let i = 0; i < 16; i++) { x.fillRect(i * 16 + 2, 2, 8, 6); x.fillRect(i * 16 + 2, 248, 8, 6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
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
  armor: { metal: 0.55, rough: 0.42 },                        // blindagem pintada
  darkSteel: { color: '#1e2226', metal: 0.85, rough: 0.35 },  // esteiras, canos de canhão, estruturas internas
  glow: { ei: 1.8 },                                          // faróis, visores e núcleos de energia
};

/** camuflagem militar por facção: deserto (Vanguarda), verde-oliva (Sindicato), inverno (Guarda Boreal), caqui (Cartel) */
const CAMO: Record<Faction, { base: string; a: string; b: string; gear: string }> = {
  solar: { base: '#97875f', a: '#76653f', b: '#b5a57e', gear: '#7a6c4c' },
  ferro: { base: '#545a38', a: '#383b25', b: '#6d6b46', gear: '#4a4b33' },
  boreal: { base: '#8a9194', a: '#bfc4c5', b: '#5c6366', gear: '#6b7173' },
  viboras: { base: '#6e5f42', a: '#4a3e2a', b: '#8c7b55', gear: '#5c5038' },
};
const BODY: Record<Faction, string> = { solar: CAMO.solar.base, ferro: CAMO.ferro.base, boreal: CAMO.boreal.base, viboras: CAMO.viboras.base };
function body(f: Faction, k = 0.1): string { return '#' + new THREE.Color(BODY[f]).lerp(new THREE.Color(mil(FACTIONS[f].main, 0.45)), k).getHexString(); }
function palette(f: Faction) {
  const P = FACTIONS[f], C = CAMO[f];
  return {
    main: mat(body(f), { metal: PBR.armor.metal, rough: PBR.armor.rough, camo: { a: C.a, b: C.b, s: 0.11 } }), // blindagem pintada com desgaste metálico
    light: mat(mil(P.main, 0.35), { metal: 0.3, rough: 0.7 }),
    dark: mat(new THREE.Color(BODY[f]).multiplyScalar(0.55).getStyle(), { metal: 0.45, rough: 0.7 }),
    accent: mat(P.accent, { metal: 0.2, rough: 0.35, emissive: P.accent, ei: 0.55 }),
    mark: mat(mil(P.main, 0.25), { metal: 0.1, rough: 0.8 }),
    steel: mat('#5d6064', { metal: 0.8, rough: 0.5 }),
    steelD: mat(PBR.darkSteel.color, { metal: PBR.darkSteel.metal, rough: PBR.darkSteel.rough }), // esteiras, canos, estrutura interna
    black: mat('#17191b', { metal: 0.45, rough: 0.75 }),
    concrete: mat('#7a7a72', { metal: 0.05, rough: 0.95 }),
    sand: mat('#857456', { metal: 0, rough: 1 }),
    hazard: mat('#9c8636', { metal: 0.25, rough: 0.75 }),
    lit: mat('#ffe9a8', { metal: 0, rough: 0.4, emissive: '#ffc94d', ei: 2.2 }),
    lamp: mat('#fff1cc', { metal: 0, rough: 0.2, emissive: '#ffd98a', ei: PBR.glow.ei }), // faróis e visores acesos (pegam o bloom)
    red: mat('#b8392c', { metal: 0, rough: 0.5, emissive: '#5a120a', ei: 0.5 }),
    glass: mat('#3c4a50', { metal: 0.85, rough: 0.12, emissive: '#0c1a1f', ei: 0.2, opacity: 0.9 }),
    crystal: mat('#58d6ff', { metal: 0.3, rough: 0.2, emissive: '#2ab8ff', ei: 1.4 }),
    skin: mat('#a88a6c', { metal: 0, rough: 0.85 }),
    solar: mat('#1e3450', { metal: 0.85, rough: 0.28, emissive: '#0a1a33', ei: 0.35, grain: false }),
    // equipamento militar
    cloth: mat(C.base, { metal: 0, rough: 0.95, camo: { a: C.a, b: C.b, s: 0.42 } }),
    gear: mat(C.gear, { metal: 0, rough: 0.92 }),
    boot: mat('#2b2620', { metal: 0.05, rough: 0.85 }),
    gun: mat(PBR.darkSteel.color, { metal: PBR.darkSteel.metal, rough: 0.4 }),
    tire: mat('#1d1d1c', { metal: 0, rough: 0.95 }),
    P,
  };
}

/** janelas iluminadas em fileira: face +Z/-Z (axis 'z') ou +X/-X (axis 'x') */
function windows(g: THREE.Group, c: ReturnType<typeof palette>, n: number, span: number, y: number, face: number, axis: 'x' | 'z', w = 4.5, h = 3.6) {
  for (let i = 0; i < n; i++) {
    const p = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
    g.add(axis === 'z' ? box(w, h, 0.8, c.lit, p, y, face) : box(0.8, h, w, c.lit, face, y, p));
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
  if (kind === 'turret' || kind === 'aa') {
    g.add(cyl(13, 15, 6, c.steelD, 0, 0, 0, 12), cyl(10, 11, 3, c.concrete, 0, 6, 0, 12));
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + 0.4; g.add(box(7, 4, 3.5, c.sand, Math.cos(a) * 15.5, 0, Math.sin(a) * 15.5).rotateY(-a + Math.PI / 2)); }
    const head = new THREE.Group(); head.position.y = 9;
    head.add(box(18, 8, 16, c.main, 0, 0, 0), sph(5, c.light, -2, 8, 0, 1, 0.8, 1), box(6, 2, 10, c.dark, -8, 8, 0), sph(1.4, c.red, -9, 10.8, 4));
    const bar = new THREE.Group();
    if (kind === 'turret') {
      bar.position.set(9, 4, 0);
      bar.add(barrel(2.1, 2.7, 24, c.black), cyl(3.2, 3.2, 4, c.steelD, 14, -2, 0, 8).rotateZ(Math.PI / 2), sph(2.6, c.accent, 25, 0, 0));
      (bar.children[1] as THREE.Object3D).position.set(15, 0, 0);
    } else {
      bar.position.set(8, 3, 0);
      for (const z of [-5, 5]) { bar.add(box(20, 4, 4, c.steel, 0, 0, z)); const t = cone(2.2, 6, c.accent, 0, 0, 0).rotateZ(-Math.PI / 2); t.position.set(23, 2, z); bar.add(t); }
    }
    head.add(bar);
    g.add(head); g.userData.head = head; g.userData.barrel = bar; g.userData.h = 26; return g;
  }
  g.add(box(W - 2, 3, D - 2, c.steelD, 0, 0, 0), box(W - 4, 1.2, 3, c.hazard, 0, 3, D / 2 - 4), box(W - 4, 1.2, 3, c.hazard, 0, 3, -D / 2 + 4));
  // detalhes de base militar: sacos de areia nos cantos da frente, holofote e antena no fundo
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) for (let l = 0; l < 2; l++) g.add(sph(2.5, c.sand, sx * (W / 2 - 3 - i * 4.6) + (l ? sx * 2.3 : 0), 1.6 + l * 2.6, D / 2 + 3, 1.25, 0.6, 1));
  g.add(cyl(0.7, 0.9, 22, c.steelD, -W / 2 + 3, 0, -D / 2 + 3, 6), box(4, 2.6, 3, c.dark, -W / 2 + 3, 22, -D / 2 + 3), box(0.6, 1.8, 2.4, c.lit, -W / 2 + 5.2, 22.4, -D / 2 + 3));
  g.add(cyl(0.3, 0.3, 26, c.black, W / 2 - 4, 3, -D / 2 + 4, 4));
  switch (kind) {
    case 'conyard': {
      g.add(box(W - 14, 18, D - 14, c.steel, 0, 3, 0), box(W - 20, 3, D - 20, c.main, 0, 21, 0));
      const bw = (W - 14) / 2, bd = (D - 14) / 2;
      windows(g, c, 5, W - 36, 11, bd + 0.3, 'z');
      windows(g, c, 5, D - 36, 11, bw + 0.3, 'x');
      g.add(decal(f, 18, 0, 13, bd + 0.9), decal(f, 18, bw + 0.9, 13, 0, Math.PI / 2));

      g.add(cyl(22, 25, 8, c.steelD, -8, 24, -6, 16), sph(16, c.light, -8, 32, -6, 1, 0.75, 1, true));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(18, 1.4, 6, 24), c.accent);
      ring.rotation.x = Math.PI / 2; ring.position.set(-8, 33, -6); g.add(ring);

      // Guindaste articulado estilo C&C Construction Yard
      const crane = new THREE.Group();
      crane.position.set(18, 24, 14);
      crane.add(cyl(6, 7, 10, c.hazard, 0, 0, 0, 10));
      const arm1 = box(5, 32, 5, c.hazard, 0, 8, 0);
      arm1.rotation.z = -0.45; arm1.position.set(7, 20, 0);
      const arm2 = box(4, 26, 4, c.steel, 0, 0, 0);
      arm2.rotation.z = 0.65; arm2.position.set(22, 26, 0);
      const claw = new THREE.Group();
      claw.position.set(30, 17, 0);
      claw.add(cyl(3.5, 2, 4, c.black, 0, 0, 0, 8));
      for (const sd of [-1, 1]) {
        const finger = box(1.4, 7, 2, c.steelD, 0, -4, sd * 2.8);
        finger.rotation.x = sd * 0.35;
        claw.add(finger);
      }
      crane.add(arm1, arm2, claw);
      g.add(crane);
      g.userData.spin = crane; g.userData.spinSpeed = 0.35;

      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = x * (W / 2 - 9), pz = z * (D / 2 - 9);
        g.add(cyl(5.5, 6.5, 30, c.dark, px, 3, pz, 8), cyl(6, 6, 2.2, c.hazard, px, 14, pz, 8), sph(1.6, c.red, px, 35, pz));
      }
      g.userData.h = 56; break;
    }
    case 'power': {
      g.add(box(W - 20, 10, D - 20, c.steel, 0, 3, 0));
      windows(g, c, 3, W - 40, 6, (D - 20) / 2 + 0.3, 'z', 3.4, 2.4);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = box(22, 1.6, 20, c.solar, x * 15, 0, z * 15); p.position.y = 17; p.rotation.z = -x * 0.38; g.add(p);
        const fr = box(23, 0.8, 21, c.steelD, x * 15, 0, z * 15); fr.position.y = 16.4; fr.rotation.z = -x * 0.38; g.add(fr);
        g.add(cyl(1.4, 1.4, 10, c.steelD, x * 15, 8, z * 15, 6));
      }
      g.add(cyl(4, 5, 28, c.steel, 0, 3, 0, 10), cyl(5.2, 5.2, 2, c.hazard, 0, 12, 0, 10), new THREE.Mesh(new THREE.OctahedronGeometry(6), c.accent).translateY(36));
      for (const z of [-1, 1]) g.add(box(8, 8, 6, c.dark, W / 2 - 12, 3, z * 18), box(6, 1.2, 0.8, c.lit, W / 2 - 12, 8, z * 18 + 3.2));
      g.userData.h = 44; break;
    }
    case 'refinery': {
      g.add(box(52, 20, 38, c.steel, 16, 3, 4), box(54, 3, 40, c.main, 16, 23, 4));
      windows(g, c, 4, 36, 14, 4 + 19.3, 'z', 4, 3); windows(g, c, 4, 36, 14, 4 - 19.3, 'z', 4, 3);
      g.add(decal(f, 14, 16, 24.4, 4, 0, -Math.PI / 2));
      for (const z of [-17, 17]) g.add(cyl(13, 13, 28, c.concrete, -28, 3, z, 18), sph(13, c.steel, -28, 31, z, 1, 0.45, 1, true), cyl(13.3, 13.3, 2.4, c.hazard, -28, 10, z, 18), cyl(13.3, 13.3, 2.4, c.hazard, -28, 22, z, 18));
      g.add(roll(2, 34, c.steelD, -28, 36, 0, 8), roll(1.4, 24, c.steel, -10, 8, 8, 8));
      g.add(cyl(3.2, 3.8, 38, c.dark, 34, 23, -10, 10), sph(2, c.red, 34, 62, -10), box(40, 4, 10, c.steelD, -4, 3, -24));
      for (let i = 0; i < 4; i++) g.add(cone(4 + (i % 2), 11 + (i % 3) * 3, c.crystal, 6 + i * 11, 0, 27, 5));
      g.userData.h = 44; break;
    }
    case 'barracks': {
      g.add(box(W - 12, 15, D - 22, c.steel, 0, 3, 0), prism(W - 10, 12, D - 14, c.main, 0, 18, 0));
      const fz = (D - 22) / 2;
      g.add(box(14, 13, 3, c.black, 0, 3, fz + 0.5), box(18, 1.6, 3.6, c.hazard, 0, 16, fz + 0.5));
      windows(g, c, 2, 34, 10, fz + 0.3, 'z', 5, 4); windows(g, c, 2, 40, 10, -fz - 0.3, 'z', 5, 4);
      g.add(decal(f, 12, -(W - 12) / 2 + 12, 13, fz + 0.9));
      for (let i = 0; i < 4; i++) g.add(cyl(2.6, 2.6, 8, c.sand, -14 + i * 9, 0, fz + 7, 8).rotateZ(Math.PI / 2));
      g.add(cyl(0.8, 0.8, 34, c.black, W / 2 - 8, 3, -D / 2 + 8, 6), box(11, 6, 0.8, c.main, W / 2 - 3, 29, -D / 2 + 8), sph(1.2, c.red, W / 2 - 8, 37.5, -D / 2 + 8));
      g.userData.h = 34; break;
    }
    case 'factory': {
      g.add(box(W - 10, 22, D - 14, c.steel, 0, 3, 0));
      for (let i = 0; i < 3; i++) g.add(prism(24, 8, D - 14, c.dark, -28 + i * 28, 25, 0), box(22, 0.8, D - 18, c.glass, -28 + i * 28, 28.6, 0));
      g.add(box(3, 17, D - 28, c.black, W / 2 - 4, 3, 0), box(3, 4, D - 22, c.main, W / 2 - 4, 20, 0));
      for (let i = 0; i < 4; i++) g.add(box(1, 17, 1, c.steelD, W / 2 - 2, 3, -(D - 28) / 2 + i * (D - 28) / 3));
      for (const z of [-14, 14]) g.add(cyl(3, 3.6, 24, c.steelD, -W / 2 + 12, 25, z, 8), cyl(3.4, 3.4, 2, c.hazard, -W / 2 + 12, 40, z, 8), sph(2, c.red, -W / 2 + 12, 51, z));
      windows(g, c, 4, W - 40, 14, (D - 14) / 2 + 0.3, 'z', 6, 3); windows(g, c, 4, W - 40, 14, -(D - 14) / 2 - 0.3, 'z', 6, 3);
      g.add(decal(f, 13, 0, 24.6, 0, 0, -Math.PI / 2).translateX(-W / 2 + 22));
      g.add(box(2, 2, D - 20, c.accent, W / 2 - 3, 24, 0));
      const arm = box(30, 2, 2, c.hazard, -2, 0, 0); arm.position.set(-14, 48, D / 2 - 10); g.add(arm, box(2, 14, 2, c.hazard, -28, 36, D / 2 - 10));
      g.userData.h = 52; break;
    }
    case 'radar': {
      g.add(box(W - 22, 10, D - 22, c.steel, 0, 3, 0), cyl(4, 5, 16, c.steelD, 0, 13, 0, 8), cyl(7, 8, 2, c.hazard, 0, 12, 0, 12));
      windows(g, c, 2, 18, 7, (D - 22) / 2 + 0.3, 'z', 4, 3);
      const spin = new THREE.Group(); spin.position.y = 31;
      const dish = sph(17, c.light, 0, 0, 0, 1, 0.5, 1, true); dish.rotation.z = -0.9; spin.add(dish);
      const rod = cyl(0.9, 0.9, 18, c.black, 6, 0, 0, 6); rod.rotation.z = -0.9; rod.position.set(7, 8, 0); spin.add(rod, sph(2.4, c.red, 12, 16, 0));
      g.add(spin); g.userData.spin = spin; g.userData.spinSpeed = 1.3;
      g.add(cyl(0.5, 0.5, 20, c.black, -W / 2 + 14, 3, D / 2 - 14, 5), sph(1.2, c.red, -W / 2 + 14, 24, D / 2 - 14));
      g.userData.h = 50; break;
    }
    case 'lab': {
      g.add(cyl(26, 29, 8, c.concrete, 0, 3, 0, 8), box(W - 14, 14, D - 14, c.steel, 0, 11, 0));
      windows(g, c, 4, W - 32, 16, (D - 14) / 2 + 0.3, 'z', 4, 3.2);
      windows(g, c, 4, D - 32, 16, (W - 14) / 2 + 0.3, 'x', 4, 3.2);

      g.add(cyl(15, 18, 12, c.main, 0, 25, 0, 12));
      g.add(cyl(11, 11, 14, c.crystal, 0, 37, 0, 12));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        g.add(box(3, 18, 3, c.steelD, Math.cos(a) * 12, 35, Math.sin(a) * 12));
      }
      g.add(sph(11, c.light, 0, 51, 0, 1, 0.7, 1, true));
      g.add(cyl(0.8, 1.2, 18, c.black, 0, 58, 0, 6), sph(2.2, c.accent, 0, 77, 0));
      g.add(decal(f, 12, 0, 17, -(D - 14) / 2 - 0.9, Math.PI));
      g.userData.h = 58; break;
    }
    case 'helipad': {
      g.add(box(W - 8, 2, D - 8, c.concrete, 0, 3, 0));
      const top = new THREE.Mesh(new THREE.PlaneGeometry(W - 12, D - 12), new THREE.MeshStandardMaterial({ map: padTexture(c.P), roughness: 0.8 }));
      top.rotation.x = -Math.PI / 2; top.position.y = 5.2; g.add(top);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(cyl(1.4, 1.4, 5, c.accent, x * (W / 2 - 6), 3, z * (D / 2 - 6), 6));
      g.add(cyl(0.6, 0.6, 18, c.black, W / 2 - 4, 3, 0, 5), sph(1.4, c.red, W / 2 - 4, 21.5, 0));
      g.userData.h = 12; break;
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
  switch (kind) {
    case 'rifle': case 'rocket': case 'sniper': case 'engineer': case 'flamer': case 'commando': {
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
      if (kind === 'commando') g.add(cyl(2.0, 2.0, 0.7, c.black, 0.1, 16.6, 0, 12), sph(1.9, c.black, -0.3, 17.2, 0, 1.1, 0.45, 1.05, true), box(0.4, 0.5, 2.6, c.glass, 2.05, 15.9, 0));
      else if (kind === 'sniper') g.add(cyl(3.6, 3.6, 0.35, cl, 0.1, 16.5, 0, 14), sph(2.0, cl, 0.1, 16.7, 0, 1, 0.75, 1, true));
      else {
        g.add(sph(2.25, cl, 0.15, 16.0, 0, 1.06, 0.86, 1.06, true), cyl(2.4, 2.4, 0.45, cl, 0.15, 15.75, 0, 14));
        if (kind === 'engineer') g.add(cyl(2.42, 2.42, 0.5, c.hazard, 0.15, 16.4, 0, 14));
        g.add(box(0.9, 0.7, 2.6, c.black, 2.1, 17.2, 0).rotateZ(-0.3));             // óculos de proteção no capacete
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
      if (kind === 'rifle') rifle(4.5);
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
      // blindado de transporte 8x8 sobre rodas (desarmado): casco em cunha, escotilhas, periscópios, porta traseira
      for (const x of [-14, -5, 5, 14]) for (const z of [-10.2, 10.2]) wheel(x, 4.2, z, 4.2, 3.4);
      g.add(box(38, 5.5, 17.5, c.dark, 0, 3.2, 0), box(36, 6, 21, c.main, -1, 8.4, 0), box(30, 3.0, 19, c.main, -3, 14.4, 0));
      g.add(box(9, 1.6, 20.5, c.main, 17.8, 8.2, 0).rotateZ(-0.6), box(6, 1.4, 18, c.main, 13.5, 13.4, 0).rotateZ(-0.35));
      for (const z of [-8.5, 8.5]) g.add(box(30, 1.2, 1.2, c.dark, -1, 14.3, z));
      g.add(box(3.4, 1.0, 4.0, c.glass, 12.2, 15.4, -4.5), cyl(2.2, 2.2, 0.8, c.dark, 4, 17.4, -4.5, 10), cyl(2.6, 2.6, 0.8, c.dark, -4, 17.4, 3.5, 10));
      for (const z of [-6, 0, 6]) g.add(box(1.0, 1.0, 1.6, c.glass, 1, 17.4, z));
      g.add(box(1.2, 8.5, 9, c.dark, -19.3, 7, 0), box(1.4, 1.4, 3, c.steel, -20, 9, 3));
      for (const z of [-11, 11]) g.add(box(10, 3.4, 1.6, c.gear, -6, 10.5, z), box(4, 3.8, 1.6, c.main, 7, 10.2, z));
      lampF(19.5, 9.2, -7.5); lampF(19.5, 9.2, 7.5);
      g.add(limb([-14, 17, 8], [-15.5, 31, 8.8], 0.15, c.black, 4), box(14, 0.5, 1.2, c.mark, -3, 17.4, -8.5), decal(f, 6, -9, 17.6, 0, 0, -Math.PI / 2));
      g.userData.h = 24; break;
    }
    case 'cryo': {
      tracks(40, 28); g.add(box(38, 10, 25, c.main, 0, 5, 0), box(34, 2, 21, c.dark, -1, 15, 0), box(8, 3, 29, c.glass, 16, 6, 0));
      const t = new THREE.Group(); t.position.y = 17;
      t.add(box(20, 9, 17, c.light, -2, 0, 0), sph(5.5, c.glass, -3, 12, 0), sph(2, c.accent, -3, 18, 0), box(6, 2, 18, c.dark, -10, 3, 0));
      t.add(decal(f, 7, 2, 9.1, 0, 0, -Math.PI / 2));
      const bar = new THREE.Group(); bar.position.set(8, 5, 0);
      for (const z of [-3, 3]) bar.add(barrel(1.6, 2.2, 18, c.steel).translateZ(z));
      bar.add(sph(3, c.crystal, 18, 0, 0));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 30; break;
    }
    case 'artillery': {
      tracks(42, 26); g.add(box(40, 9, 24, c.main, 0, 5, 0), box(16, 5, 24, c.dark, -12, 14, 0), box(8, 1.4, 26, c.hazard, 14, 5, 0));
      for (const z of [-1, 1]) g.add(box(8, 3, 3, c.steelD, -22, 4, z * 11), cyl(1.6, 1.6, 7, c.steelD, -24, 2, z * 11, 6));
      const t = new THREE.Group(); t.position.set(-2, 14, 0);
      t.add(box(20, 9, 17, c.light, 0, 0, 0), box(10, 1.6, 12, c.dark, -2, 9, 0), sph(2.2, c.red, -6, 11.5, 5));
      const bar = new THREE.Group(); bar.position.set(8, 11, 0); bar.rotation.z = 0.3;
      bar.add(barrel(2.8, 3.4, 36, c.steelD), cyl(4, 4, 3, c.black, 34, -2, 0, 10).rotateZ(Math.PI / 2), cyl(4.4, 4.4, 8, c.steel, 6, -2, 0, 10).rotateZ(Math.PI / 2));
      (bar.children[1] as THREE.Object3D).position.set(35, 0, 0); (bar.children[2] as THREE.Object3D).position.set(10, 0, 0);
      t.add(bar);
      g.add(t); g.userData.barrel = bar; g.userData.h = 32; break;
    }
    case 'prism': {
      tracks(40, 28); g.add(box(38, 10, 24, c.light, 0, 5, 0), box(32, 3, 20, c.dark, 0, 15, 0), box(30, 1, 26, c.accent, 0, 9, 0));
      const t = new THREE.Group(); t.position.y = 18;
      t.add(sph(10, c.main, 0, 0, 0, 1.2, 0.8, 1, true));
      const em = cyl(2, 3.2, 16, c.glass, 0, 0, 0, 8).rotateZ(Math.PI / 2); em.position.set(15, 5, 0);
      const bar = new THREE.Group(); bar.position.set(0, 0, 0); bar.add(em, sph(3.6, c.crystal, 24, 5, 0), roll(4.4, 2, c.steelD, 9, 5, 0, 10).rotateZ(0)); t.add(bar);
      const sp = new THREE.Group(); sp.position.set(-4, 14, 0); const cr = new THREE.Mesh(new THREE.OctahedronGeometry(6), c.crystal); cr.scale.y = 1.6; sp.add(cr); t.add(sp);
      g.userData.spinObj = sp; g.add(t); g.userData.h = 34; break;
    }
    case 'jet': {
      g.add(cyl(3, 4.2, 34, c.main, 0, -17, 0, 10).rotateZ(-Math.PI / 2), cone(3, 9, c.dark, 0, 0, 0, 10).rotateZ(-Math.PI / 2));
      (g.children[g.children.length - 1] as THREE.Object3D).position.set(21, 0, 0);
      g.add(sph(3, c.glass, 8, 3, 0, 2.2, 0.9, 0.9));
      for (const z of [-1, 1]) { g.add(box(14, 1, 18, c.main, -2, -0.5, z * 11).rotateY(z * 0.35), box(7, 0.8, 6, c.dark, -15, 0, z * 5).rotateY(z * 0.3), box(6, 8, 0.8, c.dark, -15, 1, z * 3.2).rotateX(z * 0.25)); g.add(box(8, 1.6, 1.6, c.steel, 0, -2, z * 13), cone(0.9, 2, c.red, 4.6, -2.8, z * 13, 6).rotateZ(-Math.PI / 2)); }
      g.add(sph(2.6, c.lit, -17.5, 0, 0, 0.5, 1, 1), decal(f, 6, -4, 0.8, 12, 0, -Math.PI / 2));
      g.userData.h = 14; break;
    }
    case 'bomber': {
      g.add(cyl(5, 6, 50, c.main, 0, -25, 0, 12).rotateZ(-Math.PI / 2), sph(5, c.dark, 25, 0, 0, 1.6, 1, 1), sph(3.4, c.glass, 27, 2.4, 0, 1.6, 0.8, 1));
      for (const z of [-1, 1]) {
        g.add(box(16, 1.4, 34, c.main, 0, 0, z * 20), box(9, 1, 9, c.dark, -22, 1, z * 7), box(8, 10, 1, c.dark, -22, 1, z * 0.2));
        for (const zz of [12, 24]) g.add(cyl(2.6, 2.6, 11, c.steelD, 2, -7.3, z * zz, 10).rotateZ(-Math.PI / 2), sph(1.8, c.lit, -4, -1.8, z * zz));
      }
      g.add(decal(f, 10, -2, 1.5, 22, 0, -Math.PI / 2), decal(f, 10, -2, 1.5, -22, 0, -Math.PI / 2));
      g.userData.h = 18; break;
    }
    case 'raider': {
      // picape blindada com lançador duplo de mísseis na caçamba
      for (const [x, z] of [[-9, -8], [9.5, -8], [-9, 8], [9.5, 8]]) wheel(x, 4.2, z, 4.2, 3.2);
      g.add(box(28, 2.6, 12, c.dark, 0, 3.4, 0), box(30, 4.4, 15.4, c.main, 0, 5.4, 0));
      g.add(box(9, 1.4, 14.6, c.main, 10.5, 9.8, 0), box(0.6, 3.8, 11, c.black, 15.2, 5.6, 0), box(1.4, 2.6, 15.8, c.steelD, 15.6, 3.4, 0));
      g.add(box(0.5, 4.2, 13.4, c.glass, 5.2, 10.0, 0).rotateZ(-0.35), box(8, 0.9, 14.4, c.main, 1.2, 14.6, 0));
      for (const z of [-7.3, 7.3]) g.add(box(7.4, 3.4, 0.4, c.glass, 1.2, 10.6, z), limb([5.6, 10, z * 0.95], [4.4, 14.8, z * 0.95], 0.35, c.main, 5));
      g.add(box(13, 4, 0.8, c.main, -8.5, 9.8, -7.3), box(13, 4, 0.8, c.main, -8.5, 9.8, 7.3), box(0.8, 4, 15.4, c.main, -14.8, 9.8, 0));
      for (const z of [-5, 5]) lampF(15.4, 8.0, z);
      g.add(box(2, 2.4, 3.6, c.gear, -12, 9.8, -4.5), box(2, 2.4, 3.6, c.gear, -12, 9.8, 4.5), limb([-2, 15, 6], [-3, 26, 6.5], 0.15, c.black, 4));
      const t = new THREE.Group(); t.position.set(-6, 10.6, 0);
      t.add(cyl(1.4, 1.8, 3.4, c.steelD, 0, 0, 0, 8), box(4, 1.6, 8.6, c.dark, 0.5, 3.4, 0), box(0.6, 4.2, 6, c.main, 3.4, 2.6, 0));
      for (const z of [-3.2, 3.2]) t.add(box(10, 2.6, 2.8, c.main, 1.5, 4.4, z), tube(0.9, 0.9, 1.0, c.black, 6.5, 5.7, z, 10), cone(0.75, 1.4, c.gear, 7.6, 5.0, z, 8).rotateZ(-Math.PI / 2));
      g.add(t); g.userData.h = 22; break;
    }
    case 'buggy': {
      // jipe militar 4x4 com metralhadora no teto
      for (const [x, z] of [[-8.5, -7.4], [8.5, -7.4], [-8.5, 7.4], [8.5, 7.4]]) wheel(x, 3.8, z, 3.8, 3.0);
      g.add(box(24, 2.4, 11, c.dark, 0, 3.0, 0), box(25, 4.2, 15.2, c.main, 0, 5.0, 0));
      g.add(box(8.5, 1.6, 14.4, c.main, 8.2, 8.6, 0), box(0.6, 3.4, 10.6, c.black, 12.7, 5.2, 0), box(1.4, 2, 15.6, c.steelD, 13.0, 3.2, 0));
      for (const z of [-5, 5]) lampF(12.9, 7.6, z);
      g.add(box(0.5, 4.2, 13.6, c.glass, 3.6, 9.2, 0).rotateZ(-0.22), box(9.4, 0.8, 14.6, c.main, -0.8, 13.4, 0));
      for (const z of [-7.0, 7.0]) for (const x of [3.4, -5]) g.add(limb([x, 9, z], [x - (x > 0 ? 0.9 : 0), 13.6, z], 0.35, c.main, 5));
      for (const z of [-7.4, 7.4]) g.add(box(7.8, 3.2, 0.4, c.glass, -0.8, 9.6, z));
      g.add(box(7.4, 1.2, 14.4, c.dark, -8.8, 9.0, 0), box(7.4, 2.6, 0.6, c.main, -8.8, 9.0, -7.2), box(7.4, 2.6, 0.6, c.main, -8.8, 9.0, 7.2));
      g.add(roll(3.0, 1.8, c.tire, -13.6, 8.4, 0, 14).rotateY(Math.PI / 2), box(2.6, 2.2, 3.6, c.gear, -9, 10.2, -3.5), box(2.2, 3, 2, c.hazard, -9, 10.2, 3.6));
      g.add(cyl(2.4, 2.4, 1.0, c.dark, -0.8, 14.2, 0, 12), box(0.6, 3.0, 5.4, c.main, 1.6, 15.0, 0), box(4.2, 1.3, 1.2, c.gun, 1.4, 16.4, 0), tube(0.32, 0.36, 6, c.gun, 3.5, 17.0, 0, 8), box(1.4, 1.6, 1.8, c.gear, 0.6, 15.2, 1.4));
      g.add(limb([-12, 9.5, -6.5], [-13, 24, -7], 0.15, c.black, 4), decal(f, 5, 8.2, 10.3, 0, 0, -Math.PI / 2));
      g.userData.h = 20; break;
    }
    case 'tank': {
      // carro de combate principal: casco com glacis inclinado, saias laterais, torre baixa com blindagem em cunha, canhão único com evacuador
      tracks(38, 23);
      g.add(box(34, 6.2, 18, c.main, 0, 3.4, 0), box(30, 3.2, 26.5, c.main, -3, 9.4, 0));
      g.add(box(9.4, 1.6, 25, c.main, 15.6, 8.3, 0).rotateZ(-0.42), box(4, 4.2, 18, c.main, 17.2, 3.6, 0).rotateZ(0.5));
      for (const z of [-11.2, 11.2]) g.add(box(5, 0.8, 4.4, c.main, 16.6, 9.6, z).rotateZ(-0.2));
      lampF(18.8, 9.6, -9.5); lampF(18.8, 9.6, 9.5);
      g.add(box(1.2, 1.0, 4, c.glass, 13.2, 12.5, -4.5), box(6, 0.5, 6, c.black, -12, 12.6, -5), box(6, 0.5, 6, c.black, -12, 12.6, 5));
      g.add(box(3, 3, 5, c.gear, -17.5, 9.4, -9.6), cyl(1.1, 1.1, 3, c.steelD, -18.6, 9.4, 9, 8));
      const t = new THREE.Group(); t.position.y = 12.6;
      t.add(box(16, 5.6, 16, c.main, -3, 0, 0), box(7, 4.4, 13, c.main, -13.5, 0.6, 0), box(4.5, 2.6, 15.4, c.gear, -18.4, 1.6, 0));
      for (const s of [-1, 1]) t.add(box(8.5, 5.2, 7.4, c.main, 6.6, 0.1, s * 4.6).rotateY(s * 0.32));
      t.add(box(3.6, 4.2, 6.4, c.dark, 9.6, 0.6, 0));
      t.add(cyl(2.3, 2.6, 1.8, c.main, -5, 5.6, 4.4, 12), cyl(2.1, 2.1, 0.5, c.dark, -5.3, 7.4, 4.4, 12), box(2.4, 2.4, 2.4, c.dark, 2.2, 5.6, -4.5), box(0.4, 1.4, 1.8, c.glass, 3.5, 6.0, -4.5));
      t.add(box(3.8, 1.0, 1.0, c.gun, -3.4, 8.0, 4.4), tube(0.28, 0.32, 5, c.gun, -1.6, 8.5, 4.4, 8), box(1.2, 1.4, 1.4, c.gear, -4.8, 7.8, 5.4));
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) t.add(tube(0.5, 0.5, 2.2, c.dark, 2.0, 3.6 + i * 0.9, s * 8.8, 8).rotateY(-s * 0.45));
      t.add(box(1.0, 1.2, 16.3, c.mark, -9.5, 2.4, 0), decal(f, 5.5, -7, 5.65, 0, 0, -Math.PI / 2));
      t.add(limb([-14, 5.4, -5], [-15.5, 19, -5.6], 0.15, c.black, 4));
      const bar = new THREE.Group(); bar.position.set(11, 2.9, 0);
      bar.add(tube(1.0, 1.3, 25, c.main, 0, 0, 0, 12), tube(1.6, 1.6, 4, c.main, 10, 0, 0, 12), tube(1.25, 1.25, 1.8, c.dark, 24.4, 0, 0, 12));
      t.add(bar);
      g.add(t); g.userData.barrel = bar; g.userData.h = 30; break;
    }
    case 'harvester': {
      // caminhão minerador sobre esteiras: cabine elevada, caçamba com minério, tambor coletor dianteiro
      tracks(40, 27, false);
      g.add(box(38, 6, 22, c.dark, 0, 4.5, 0), box(36, 1.4, 28, c.hazard, -1, 10.4, 0));
      g.add(box(11, 9, 11, c.main, 12.5, 11.8, -7.5), box(0.6, 4.2, 9, c.glass, 18.1, 15.4, -7.5), box(9, 3.6, 0.5, c.glass, 12.5, 15.6, -13.1));
      g.add(box(11.8, 0.8, 11.8, c.dark, 12.5, 20.8, -7.5), cyl(0.9, 0.9, 1.2, c.lamp, 12.5, 21.6, -7.5, 8), limb([7.5, 11, -12.5], [7.5, 24, -12.5], 0.8, c.steelD, 8));
      g.add(box(24, 1.2, 24, c.steelD, -6, 11.8, 0));
      for (const z of [-11.6, 11.6]) g.add(box(24, 8, 0.9, c.hazard, -6, 12.6, z));
      g.add(box(0.9, 8, 24, c.hazard, -18, 12.6, 0), box(0.9, 8, 24, c.hazard, 5.8, 12.6, 0));
      for (let i = 0; i < 6; i++) g.add(new THREE.Mesh(new THREE.DodecahedronGeometry(2.8 + (i % 3)), c.concrete).translateX(-14 + i * 3.6).translateY(18.5 + (i % 2)).translateZ(-6 + (i * 5) % 12));
      for (let i = 0; i < 4; i++) g.add(cone(2.2, 6 + (i % 2) * 2, c.crystal, -13 + i * 5, 17.5, -5 + (i % 2) * 9, 5));
      g.add(box(3, 1.2, 24, c.steelD, 20, 3, 0), box(2.2, 6, 1.4, c.steelD, 20, 3, -11), box(2.2, 6, 1.4, c.steelD, 20, 3, 11));
      const dr = new THREE.Group(); dr.position.set(22.5, 5.4, 0);
      dr.add(roll(3.6, 20, c.steel, 0, 0, 0, 14));
      for (let i = 0; i < 8; i++) { const pv = new THREE.Group(); pv.rotation.z = (i / 8) * 6.2832; pv.add(box(1.2, 2.2, 20, c.steelD, 0, 3.2, 0)); dr.add(pv); }
      g.add(dr); g.userData.spinObj = dr; g.userData.spinAxis = 'z';
      for (const z of [-9, 9]) lampF(18.3, 10.6, z);
      g.userData.h = 32; break;
    }
    case 'flak': {
      // antiaéreo autopropulsado: canhões duplos nas laterais da torre, radar de busca giratório atrás
      tracks(34, 21);
      g.add(box(31, 6, 16.5, c.main, 0, 3.4, 0), box(27, 3, 24, c.main, -2, 9.2, 0), box(7.5, 1.5, 22, c.main, 13.6, 8.2, 0).rotateZ(-0.45));
      lampF(16.6, 9.0, -8.5); lampF(16.6, 9.0, 8.5);
      const t = new THREE.Group(); t.position.y = 12.2;
      t.add(box(15, 7, 13, c.main, -1.5, 0, 0), box(4, 4, 11, c.dark, 6.8, 1.2, 0), box(1.2, 1.2, 13.3, c.mark, -6, 4, 0), decal(f, 5, -2, 7.05, 0, 0, -Math.PI / 2));
      t.add(box(3, 3, 3, c.dark, 6.5, 5.2, 0), cyl(1.4, 1.4, 0.6, c.black, 8.1, 6.7, 0, 10).rotateZ(Math.PI / 2));
      const mast = new THREE.Group(); mast.position.set(-7, 7, 0);
      mast.add(cyl(0.6, 0.8, 4, c.steelD, 0, 0, 0, 8));
      const dish = new THREE.Group(); dish.position.y = 4.6;
      dish.add(box(1.0, 3.6, 12, c.dark, 0, -1.6, 0).rotateZ(0.25), box(0.8, 0.8, 2, c.steelD, -1, -0.4, 0));
      mast.add(dish); t.add(mast);
      g.userData.spinObj = dish; g.userData.spinAxis = 'y';
      const bar = new THREE.Group(); bar.position.set(2, 3.6, 0); bar.rotation.z = 0.5;
      for (const z of [-8.4, 8.4]) bar.add(box(7, 3.2, 3.0, c.main, -1, -1.6, z), tube(0.55, 0.65, 15, c.gun, 2.5, 0, z, 8), tube(0.9, 0.9, 1.6, c.black, 16.5, 0, z, 8), tube(0.9, 0.9, 3, c.steelD, 2.5, 0, z, 8));
      t.add(bar); g.add(t); g.userData.barrel = bar; g.userData.h = 30; break;
    }
    case 'mlrs': {
      // caminhão 6x6 lançador de foguetes com macacos estabilizadores
      for (const x of [-13, -4, 12]) for (const z of [-8.8, 8.8]) wheel(x, 4.4, z, 4.4, 3.2);
      g.add(box(40, 3, 15, c.dark, 0, 4.4, 0), box(12, 10, 17, c.main, 13.5, 6.8, 0), box(0.5, 4, 14, c.glass, 19.6, 11.6, 0).rotateZ(-0.12), box(12.4, 0.8, 17.2, c.main, 13.5, 16.8, 0));
      for (const z of [-8.6, 8.6]) g.add(box(5, 3.4, 0.4, c.glass, 14.5, 11.8, z), box(8, 2, 1.4, c.main, 13, 9, z * 1.02));
      g.add(box(0.6, 3, 12, c.black, 19.8, 6.8, 0), box(1.4, 2, 17.4, c.steelD, 20.2, 4.4, 0));
      lampF(20.3, 8.8, -6.2); lampF(20.3, 8.8, 6.2);
      g.add(box(26, 1.2, 16, c.main, -6, 7.4, 0), box(4, 4, 15, c.gear, 5.5, 8.6, 0));
      for (const z of [-7.6, 7.6]) g.add(limb([-17, 7, z], [-18.5, 0.4, z * 1.1], 0.6, c.steelD, 6), box(2.4, 0.5, 2.4, c.steelD, -18.5, 0.2, z * 1.1));
      const pod = new THREE.Group(); pod.position.set(-6, 13, 0); pod.rotation.z = 0.35;
      pod.add(box(20, 8, 13.6, c.main, 0, 0, 0), box(0.5, 8.4, 14, c.black, 10, 0, 0), box(20, 0.6, 14, c.dark, 0, 8, 0));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) pod.add(tube(1.25, 1.25, 0.6, c.black, 9.9, 1.4 + i * 2.7, -4.8 + j * 3.2, 8), cone(0.9, 0.8, c.gear, 10.0, 1.4 + i * 2.7 - 0.4, -4.8 + j * 3.2, 8).rotateZ(-Math.PI / 2));
      pod.add(box(0.8, 1.2, 14.2, c.mark, -6, 8.4, 0));
      g.add(pod); g.userData.barrel = pod; g.userData.h = 26; break;
    }
    case 'heli': {
      // helicóptero de ataque: fuselagem estreita, cabine em tandem, asas curtas com casulos de foguetes e mísseis, canhão sob o nariz
      g.add(box(20, 6.4, 6, c.main, 1, -3.6, 0), sph(3.4, c.main, 11, -0.4, 0, 1.6, 0.95, 0.9), box(10, 2.2, 5, c.main, -2, 2.8, 0));
      g.add(box(5, 2.8, 4.2, c.glass, 8.4, 2.4, 0).rotateZ(-0.25), box(5, 3.2, 4.6, c.glass, 3.6, 2.8, 0).rotateZ(-0.15));
      for (const z of [-3.9, 3.9]) g.add(tube(1.7, 2.0, 9, c.main, -7, 3.4, z, 10), tube(1.2, 1.2, 1, c.black, -8, 3.4, z * 1.25, 8));
      g.add(box(5, 0.8, 18, c.main, -1, -0.6, 0));
      for (const z of [-1, 1]) {
        g.add(tube(1.3, 1.3, 5.5, c.dark, -4, -2.8, z * 6.6, 10), tube(1.25, 1.25, 0.3, c.black, 1.5, -2.8, z * 6.6, 10));
        for (const dz of [8.8, 10.2]) g.add(tube(0.45, 0.45, 5, c.gear, -3.5, -2.2, z * dz, 8), cone(0.45, 1, c.gear, 1.5, -2.2, z * dz, 8).rotateZ(-Math.PI / 2));
      }
      g.add(sph(1.4, c.dark, 10, -4.6, 0), tube(0.3, 0.35, 5, c.gun, 10.5, -5.2, 0, 8));
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.6, 22, 10).rotateZ(Math.PI / 2), c.main); boom.position.set(-19, -1, 0); g.add(boom);
      g.add(box(4, 8, 0.7, c.main, -30, -2, 0).rotateZ(0.25), box(3.4, 0.5, 9, c.main, -26, -1.5, 0), box(1, 1, 12, c.mark, -14, 0.6, 0));
      for (const z of [-3.6, 3.6]) g.add(limb([5, -6.6, z], [5, -9, z * 1.4], 0.35, c.steelD, 6), roll(1.2, 0.9, c.tire, 5, -9.4, z * 1.4, 10));
      g.add(roll(0.9, 0.7, c.tire, -28, -6.8, 0, 8), decal(f, 4.5, -1, 3.95, 0, 0, -Math.PI / 2));
      const tr = new THREE.Group(); tr.position.set(-31, 2.5, 1.2); tr.add(box(0.5, 9, 1.4, c.black, 0, -4.5, 0), box(0.5, 1.4, 9, c.black, 0, -0.7, 0)); g.add(tr);
      const rotor = new THREE.Group(); rotor.position.y = 7.2;
      for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = (i / 4) * Math.PI * 2; p.add(box(27, 0.35, 2, c.black, 13.5, 0, 0)); rotor.add(p); }
      rotor.add(cyl(1.6, 1.6, 1.6, c.steelD, 0, -1.6, 0, 10), cyl(0.9, 0.9, 3, c.steelD, 0, -3.6, 0, 8));
      g.add(rotor); g.userData.spin = rotor; g.userData.spinSpeed = 28;
      g.userData.h = 22; break;
    }
    default: break;
  }
  return g;
}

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
  if (!glb) optimize(g, DEFS[kind].building || DEFS[kind].category !== 'infantry');
  if (ao && DEFS[kind].armor !== 'air') {
    const bb = new THREE.Box3().setFromObject(g), sz = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const b = aoBlob(sz.x * 1.55 + 6, sz.z * 1.55 + 6, DEFS[kind].building ? 0.62 : 0.5);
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
      iconScene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a3320, 1.1));
      const dl = new THREE.DirectionalLight(0xfff0d8, 2.6); dl.position.set(-60, 120, 80); iconScene.add(dl);
      iconCam = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    }
    iconR.setSize(w * R, h * R, false);
    iconCam!.aspect = w / h; iconCam!.updateProjectionMatrix();
    const m = buildModel(kind, f);
    m.rotation.y = opts.rot ?? (DEFS[kind].building ? 0 : 0.4); m.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(m), size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
    const rad = Math.max(size.x, size.z * 1.1, size.y * 1.4);
    const dist = rad * 2.6;
    iconCam!.position.set(ctr.x - dist * 0.55, ctr.y + dist * 0.62, ctr.z + dist * 0.75);
    iconCam!.lookAt(ctr.x, ctr.y - size.y * 0.1, ctr.z);
    iconScene!.add(m);
    iconR.render(iconScene!, iconCam!);
    iconScene!.remove(m); dispose(m);
    const out = document.createElement('canvas'); out.width = w * R; out.height = h * R;
    const x = out.getContext('2d')!;
    if (bgOn) {
      const g = x.createRadialGradient(out.width / 2, out.height / 2, 4, out.width / 2, out.height / 2, out.width * 0.7);
      g.addColorStop(0, '#3c3d37'); g.addColorStop(1, '#10110e');
      x.fillStyle = g; x.fillRect(0, 0, out.width, out.height);
    }
    x.drawImage(iconR.domElement, 0, 0);
    iconCache.set(key, out);
    const c2 = document.createElement('canvas'); c2.width = out.width; c2.height = out.height; c2.getContext('2d')!.drawImage(out, 0, 0);
    return c2;
  } catch { return null; }
}
