import * as THREE from 'three';
import { REALISM } from './Realism';

/**
 * Névoa de guerra dentro da iluminação: cada material escurece o próprio pixel conforme o mapa de visão,
 * então árvores, morros e prédios somem junto com o chão (antes era um plano preto e tudo "flutuava" por cima).
 * Vale para todo material com `fog: true` (padrão do three.js) enquanto a cena tiver neblina.
 */
export const FOW = {
  /** brilho do que já foi explorado mas está fora de visão: [com pós-processamento (luz linear), sem ele (sRGB)] */
  dim: [0.3, 0.5],
  /** quanto da cor sobra fora de visão (0 = cinza) */
  color: 0.5,
  /** nunca visto: multiplica o de cima (penumbra azulada: dá para ler o terreno, não o que há nele) */
  night: [0.4, 0.42],
  /** segundos para a visão abrir ou fechar */
  fade: 0.35,
  /** além da borda do mapa: distância (em unidades) até sumir na escuridão */
  edge: 150,
};

const U = {
  fowMap: { value: null as THREE.Texture | null },
  fowSize: { value: new THREE.Vector2(1, 1) },
  fowK: { value: new THREE.Vector4(1, 1, 1, 0) }, // w = ligado
  /** bruma rasteira: cor · (densidade, altura, tamanho dos bancos, tempo) */
  mistC: { value: new THREE.Color() }, mistK: { value: new THREE.Vector4(0, 1, 1, 0) },
};

const C = THREE.ShaderChunk as unknown as Record<string, string>;
if (!C.fog_vertex.includes('vFow')) {
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n\tvarying vec3 vFow;\n#endif\n';
  C.fog_vertex += '\n#ifdef USE_FOG\n\tvFow = cameraPosition + mvPosition.xyz * mat3(viewMatrix);\n#endif\n';
  C.fog_pars_fragment += '\n#ifdef USE_FOG\n\tvarying vec3 vFow;\n\tuniform sampler2D fowMap;\n\tuniform vec2 fowSize;\n\tuniform vec4 fowK, mistK;\n\tuniform vec3 mistC;\n\tfloat mH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\n\tfloat mN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mH(i), mH(i + vec2(1.0, 0.0)), f.x), mix(mH(i + vec2(0.0, 1.0)), mH(i + vec2(1.0, 1.0)), f.x), f.y); }\n#endif\n';
  C.fog_fragment += `
#ifdef USE_FOG
	if (mistK.x > 0.001) { // bancos de bruma que correm rente ao chão: o alto dos prédios e das copas fica de fora
		vec2 mP = vFow.xz * mistK.z + vec2(mistK.w, mistK.w * -0.45);
		float mV = mN(mP) * 0.62 + mN(mP * 2.6 - vec2(mistK.w * 0.8, 0.0)) * 0.38;
		gl_FragColor.rgb = mix(gl_FragColor.rgb, mistC, mistK.x * exp(-max(vFow.y, 0.0) / mistK.y) * smoothstep(0.3, 0.8, mV));
	}
	if (fowK.w > 0.5) {
		vec2 fowV = texture2D(fowMap, vFow.xz / fowSize).rg;
		vec2 fowE = min(vFow.xz, fowSize - vFow.xz);
		fowV *= smoothstep(${(-FOW.edge).toFixed(1)}, 0.0, min(fowE.x, fowE.y));
		float fowL = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
		gl_FragColor.rgb = mix(mix(vec3(fowL), gl_FragColor.rgb, fowK.y) * fowK.x, gl_FragColor.rgb, fowV.r) * mix(vec3(0.82, 0.94, 1.12) * fowK.z, vec3(1.0), fowV.g);
	}
#endif
`;
  // todo material ganha os uniformes compartilhados; quem tem shader próprio chama withFow()
  THREE.Material.prototype.onBeforeCompile = function fow(sh) { Object.assign(sh.uniforms, U); };
}
/** materiais com onBeforeCompile próprio precisam receber os uniformes da névoa de guerra */
export const withFow = (sh: { uniforms: Record<string, THREE.IUniform> }) => { Object.assign(sh.uniforms, U); };

export class FogOfWar {
  readonly tex: THREE.DataTexture;
  private goal: Uint8Array; private tmp: Uint8Array; private cur: Float32Array; private data: Uint8Array;
  private pg: Uint8Array; private pc: Float32Array;
  private moving = true;
  constructor(private w: number, private h: number, tile: number, linear: boolean) {
    const n = w * h * 2;
    this.goal = new Uint8Array(n); this.tmp = new Uint8Array(n); this.cur = new Float32Array(n); this.data = new Uint8Array(n * 2); this.pg = new Uint8Array(w * h); this.pc = new Float32Array(w * h);
    const t = this.tex = new THREE.DataTexture(this.data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    U.fowMap.value = t; U.fowSize.value.set(w * tile, h * tile);
    this.setOutput(linear);
  }
  /** com pós-processamento a conta é em luz linear; sem ele, já em sRGB (mesmo resultado visual) */
  setOutput(linear: boolean) { this.linear = linear; this.mist(this.mistCol, this.mistAmt); const k = linear ? 0 : 1; U.fowK.value.set(FOW.dim[k], FOW.color, FOW.night[k], 1); }
  /** uniformes da visão, para efeitos de tela que também precisam escurecer fora dela */
  readonly uniforms = U;
  private linear = true; private mistCol = new THREE.Color(); private mistAmt = 0;
  /** liga a bruma do mapa (0 = sem bruma) */
  mist(col: THREE.Color, amt: number) { this.mistCol = col; this.mistAmt = amt; const c = U.mistC.value.copy(col); if (!this.linear) c.convertLinearToSRGB(); U.mistK.value.set(amt, REALISM.mist.height, REALISM.mist.size * 6.5, U.mistK.value.w); }
  /** lê a visão da simulação; duas passadas de borrão 1-2-1 arredondam os quadradinhos */
  update(visible: ArrayLike<number>, explored: ArrayLike<number>, snap = false) {
    const { w, h, goal, tmp } = this;
    for (let i = 0; i < w * h; i++) { goal[i * 2] = visible[i] ? 255 : 0; goal[i * 2 + 1] = explored[i] ? 255 : 0; }
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 2; c++) {
        const i = (y * w + x) * 2 + c, l = x ? i - 2 : i, r = x < w - 1 ? i + 2 : i; tmp[i] = (goal[l] + goal[i] * 2 + goal[r]) >> 2;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 2; c++) {
        const i = (y * w + x) * 2 + c, u = y ? i - w * 2 : i, d = y < h - 1 ? i + w * 2 : i; goal[i] = (tmp[u] + tmp[i] * 2 + tmp[d]) >> 2;
      }
    }
    if (snap) for (let i = 0; i < goal.length; i++) this.cur[i] = goal[i];
    this.moving = true;
  }
  /** onde há tropa à vista: a folhagem que a encobre fica translúcida (canal B; ver leafMaterial) */
  presence(units: { x: number; y: number }[], tile: number) {
    const { w, h, pg } = this; pg.fill(0);
    for (const u of units) {
      const cx = Math.floor(u.x / tile), cy = Math.floor(u.y / tile + 0.35); // a câmera olha do sul: quem tapa é a árvore logo abaixo
      for (let y = Math.max(0, cy - 1); y <= Math.min(h - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(w - 1, cx + 1); x++) pg[y * w + x] = Math.max(pg[y * w + x], x === cx || y === cy ? 255 : 150);
    }
    this.moving = true;
  }
  /** a visão abre e fecha suave, a cada quadro */
  tick(dt: number) {
    U.mistK.value.w = (U.mistK.value.w + dt * REALISM.mist.wind) % 4096;
    if (!this.moving) return;
    const k = 1 - Math.exp(-dt / FOW.fade * 2.2), { cur, goal, data } = this; let far = false;
    for (let i = 0; i < cur.length; i++) { const d = goal[i] - cur[i]; if (d > 1 || d < -1) { cur[i] += d * k; far = true; } else cur[i] = goal[i]; data[(i >> 1) * 4 + (i & 1)] = cur[i]; }
    for (let i = 0; i < this.pc.length; i++) { const d = this.pg[i] - this.pc[i]; if (d > 1 || d < -1) { this.pc[i] += d * k; far = true; } else this.pc[i] = this.pg[i]; data[i * 4 + 2] = this.pc[i]; }
    this.moving = far; this.tex.needsUpdate = true;
  }
  dispose() { U.fowK.value.w = 0; U.mistK.value.x = 0; this.tex.dispose(); }
}
