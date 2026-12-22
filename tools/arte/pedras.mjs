// Rochas escaneadas (Poly Haven, CC0) → malhas de ~140 triângulos embutidas em src/scenes/rockMeshes.ts
// Uso: node pedras.mjs <pasta com os clones> <pasta node_modules com meshoptimizer> <saída .ts>
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const [, , SRC, NM, OUT] = process.argv;
const { MeshoptSimplifier: S } = await import(pathToFileURL(path.join(NM, 'meshoptimizer/index.js')).href); await S.ready;
const LIST = [['phm-nature-3/namaqualand_boulder_04', 170], ['phm-nature-5/rock_07', 130], ['phm-nature-5/rock_09', 110]];
const out = [];
for (const [d, tris] of LIST) {
  const nm = path.basename(d), dir = `${SRC}/${d}/1k`, j = JSON.parse(fs.readFileSync(`${dir}/${nm}_1k.gltf`)), bin = fs.readFileSync(`${dir}/${j.buffers[0].uri}`);
  const acc = i => { const a = j.accessors[i], b = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array, o = (b.byteOffset || 0) + (a.byteOffset || 0); return new T(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + a.count * n * T.BYTES_PER_ELEMENT)); };
  const P = j.meshes[0].primitives[0], pos = acc(P.attributes.POSITION), nor = acc(P.attributes.NORMAL), uv = acc(P.attributes.TEXCOORD_0), idx = new Uint32Array(acc(P.indices));
  // caixa: centro no chão, maior raio horizontal = 1
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const r = Math.max(hi[0] - lo[0], hi[2] - lo[2]) / 2;
  const [ix, err] = S.simplify(idx, pos, 3, tris * 3, 1);
  const map = new Map(), v = [], id = []; for (const i of ix) { if (!map.has(i)) { map.set(i, map.size); v.push(i); } id.push(map.get(i)); }
  const q = x => Math.round(x * 1000) / 1000;
  out.push({ nm, p: v.flatMap(i => [q((pos[i * 3] - (lo[0] + hi[0]) / 2) / r), q((pos[i * 3 + 1] - lo[1]) / r), q((pos[i * 3 + 2] - (lo[2] + hi[2]) / 2) / r)]), n: v.flatMap(i => [q(nor[i * 3]), q(nor[i * 3 + 1]), q(nor[i * 3 + 2])]), u: v.flatMap(i => [q(uv[i * 2]), q(uv[i * 2 + 1])]), i: id });
  console.log(nm, 'tri', id.length / 3, 'vert', v.length, 'erro', err.toFixed(4), 'altura', ((hi[1] - lo[1]) / r).toFixed(2));
}
fs.writeFileSync(OUT, `/* Gerado por tools/arte/pedras.mjs a partir de rochas escaneadas da Poly Haven (CC0). Raio horizontal 1, base em y=0; u no atlas pedras.webp (3 colunas). */\nexport interface RockMesh { p: number[]; n: number[]; u: number[]; i: number[] }\nexport const ROCK_MESHES: RockMesh[] = [\n${out.map(o => `  { /* ${o.nm} */ p: [${o.p}], n: [${o.n}], u: [${o.u}], i: [${o.i}] },`).join('\n')}\n];\n`);
