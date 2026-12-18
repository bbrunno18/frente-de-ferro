import { MAP_W, MAP_H } from '../config';

export interface Pt { x: number; y: number }

// Buffers pré-alocados para o maior mapa (128×128): nenhuma alocação por chamada de findPath (zero pressão no GC).
const MAX_N = 128 * 128;
const gScore = new Float32Array(MAX_N);
const parentArr = new Int32Array(MAX_N);
const closedArr = new Uint8Array(MAX_N);
// Heap binário com remoção preguiçosa: o mesmo nó pode entrar várias vezes (até 8 vizinhos por nó) ⇒ capacidade 8×N
const HEAP_CAP = MAX_N * 8;
const heapF = new Float32Array(HEAP_CAP);
const heapI = new Int32Array(HEAP_CAP);
let heapSize = 0;

function heapPush(f: number, idx: number) {
  let n = heapSize++;
  while (n > 0) {
    const p = (n - 1) >> 1;
    if (heapF[p] <= f) break;
    heapF[n] = heapF[p]; heapI[n] = heapI[p]; n = p;
  }
  heapF[n] = f; heapI[n] = idx;
}
function heapPop(): number {
  const top = heapI[0], len = --heapSize;
  if (len > 0) {
    const lf = heapF[len], li = heapI[len];
    let n = 0;
    for (;;) {
      let c = (n << 1) + 1;
      if (c >= len) break;
      if (c + 1 < len && heapF[c + 1] < heapF[c]) c++;
      if (heapF[c] >= lf) break;
      heapF[n] = heapF[c]; heapI[n] = heapI[c]; n = c;
    }
    heapF[n] = lf; heapI[n] = li;
  }
  return top;
}

export type BlockedFn = (x: number, y: number) => boolean;

export function nearestFree(gx: number, gy: number, blocked: BlockedFn, maxR: number, sx: number, sy: number): Pt | null {
  let best: Pt | null = null;
  let bd = Infinity;
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx, y = gy + dy;
        if (blocked(x, y)) continue;
        const d = dx * dx + dy * dy + 0.05 * ((x - sx) ** 2 + (y - sy) ** 2);
        if (d < bd) { bd = d; best = { x, y }; }
      }
    }
    if (best) return best;
  }
  return null;
}

// direções em arrays planos (sem desestruturação de tuplas no laço quente)
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, 1.4142, 1.4142, 1.4142, 1.4142];

/** A* 8-direcional. Retorna lista de tiles (sem o inicial) ou null se inalcançável. */
export function findPath(sx: number, sy: number, gx: number, gy: number, blocked: BlockedFn, maxIterations = Infinity): Pt[] | null {
  if (sx === gx && sy === gy) return [];
  if (blocked(gx, gy)) {
    const g = nearestFree(gx, gy, blocked, 8, sx, sy);
    if (!g) return null;
    gx = g.x; gy = g.y;
    if (sx === gx && sy === gy) return [];
  }
  const N = MAP_W * MAP_H; // o mapa pode ser 64×64 ou 96×96 (MAP_W/MAP_H são live bindings)
  gScore.fill(Infinity, 0, N); parentArr.fill(-1, 0, N); closedArr.fill(0, 0, N);
  heapSize = 0;
  const s = sy * MAP_W + sx;
  const goal = gy * MAP_W + gx;
  gScore[s] = 0;
  heapPush(0, s);
  let found = false, iter = 0;
  while (heapSize > 0 && iter++ < maxIterations) {
    const cur = heapPop();
    if (closedArr[cur]) continue;
    closedArr[cur] = 1;
    if (cur === goal) { found = true; break; }
    const cx = cur % MAP_W, cy = (cur / MAP_W) | 0;
    for (let i = 0; i < 8; i++) {
      const dx = DX[i], dy = DY[i];
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (blocked(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (blocked(cx + dx, cy) || blocked(cx, cy + dy))) continue;
      const ni = ny * MAP_W + nx;
      if (closedArr[ni]) continue;
      const ng = gScore[cur] + DC[i];
      if (ng < gScore[ni]) {
        gScore[ni] = ng; parentArr[ni] = cur;
        const hx = Math.abs(nx - gx), hy = Math.abs(ny - gy);
        heapPush(ng + hx + hy - 0.5858 * Math.min(hx, hy), ni);
      }
    }
  }
  if (!found) return null;
  const out: Pt[] = [];
  let c = goal;
  while (c !== s && c >= 0) {
    out.push({ x: c % MAP_W, y: (c / MAP_W) | 0 });
    c = parentArr[c];
  }
  out.reverse();
  return out;
}

