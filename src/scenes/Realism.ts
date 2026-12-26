import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Realismo da imagem: sol baixo, sombra de contato, céu nos reflexos, espelho d'água, poças e bruma.
 * Tudo que se ajusta "no olho" fica neste objeto (como num inspetor); o resto do jogo só encaixa as peças.
 */
export const REALISM = {
  /** direção do sol (x = lado, y = altura, z = para a câmera). Menos altura = sombra mais comprida */
  sun: new THREE.Vector3(-0.8, 0.62, 0.34),
  /** ganho do sol de dia (mais baixo, ele rende menos no chão) */
  sunGain: 1.32,
  /** maciez da borda da sombra (raio do filtro) */
  shadowSoft: 2.4,
  /** céu: força da luz ambiente e dos reflexos vindos dele */
  sky: 0.62,
  /** quanto da luz de preenchimento antiga continua (o céu já ilumina a sombra) */
  fill: 0.36,
  /** sombra de contato: alcance em unidades do mundo (1 tile = 32), força, amostras e resolução */
  ao: { radius: 13, strength: 1.5, samples: 12, scale: 0.5 },
  /** espelho d'água: resolução em relação à tela, largura máxima, força do reflexo e ondulação */
  mirror: { scale: 0.45, maxWidth: 760, strength: 0.62, ripple: 0.022, /** borrão no barro úmido (nível da textura) */ blur: 4 },
  /** bruma rasteira, mais densa junto ao chão: altura em unidades, tamanho dos bancos, vento e passos da caminhada pelo ar */
  mist: { height: 17, size: 1 / 1500, wind: 0.018, steps: 10 },
  /** fogo, tiro e explosão ficam mais claros que o branco; só eles passam do limiar do brilho (bloom) */
  glow: { fire: 2.3, threshold: 1.05 },
  /** verniz fino da pintura dos veículos (umidade e óleo) */
  coat: 0.22,
  /** bisel das peças (fração do lado menor) e teto em unidades */
  bevel: { k: 0.17, max: 0.75 },
};

/** clima de cada mapa: bruma (0 a 0,5) e chão encharcado (0 a 1) */
export const AIR: Record<string, { mist: number; wet: number }> = {
  planicie: { mist: 0.1, wet: 0.55 }, crateras: { mist: 0.14, wet: 0.75 }, rio: { mist: 0.17, wet: 0.95 },
  dunas: { mist: 0.07, wet: 0 }, canions: { mist: 0.08, wet: 0 }, neve: { mist: 0.12, wet: 0 },
  outono: { mist: 0.14, wet: 0.8 }, vilarejo: { mist: 0.07, wet: 0 }, costa: { mist: 0.18, wet: 1 },
  alpes: { mist: 0.16, wet: 0 }, cidade: { mist: 0.16, wet: 0.7 },
};

// ---------- céu para luz ambiente e reflexos ----------
export interface SkyLook { sun: THREE.Vector3; glow: THREE.Color; haze: THREE.Color; zenith: THREE.Color; ground: THREE.Color }
/** mapa de reflexos de céu aberto com nuvens (substitui o estúdio fechado, que deixava faixas de lâmpada no metal) */
export function skyEnvironment(r: THREE.WebGLRenderer, o: SkyLook): THREE.WebGLRenderTarget {
  const sc = new THREE.Scene(), g = new THREE.SphereGeometry(10, 48, 24);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { s: { value: o.sun.clone().normalize() }, gl: { value: o.glow }, hz: { value: o.haze }, zn: { value: o.zenith }, gd: { value: o.ground } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 d; uniform vec3 s, gl, hz, zn, gd;
      float h(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){ vec3 v = normalize(d); float up = max(v.y, 0.0), a = max(dot(v, s), 0.0);
        vec3 c = mix(hz * 1.25, zn, pow(up, 0.5));
        vec3 q = v / (v.y + 0.35) * 2.6; float cl = n(q) * 0.6 + n(q * 2.3 + 7.0) * 0.28 + n(q * 5.1 + 3.0) * 0.12;
        c = mix(c, mix(hz, vec3(1.0), 0.45) * (0.85 + 0.5 * a), smoothstep(0.46, 0.72, cl) * smoothstep(0.0, 0.25, v.y) * 0.8);
        c += gl * (pow(a, 5.0) * 0.55 + pow(a, 60.0) * 3.0);
        c = mix(c, gd * (0.75 + 0.5 * a), smoothstep(0.02, -0.12, v.y));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  sc.add(new THREE.Mesh(g, m));
  const pm = new THREE.PMREMGenerator(r), t = pm.fromScene(sc, 0, 0.1, 100); pm.dispose(); g.dispose(); m.dispose(); return t;
}

// ---------- efeitos a partir da profundidade: sombra de contato e bruma com raios de sol ----------
const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LIN = 'uniform vec4 pj; float lin(float d){ return pj.x * pj.y / (pj.y - d * (pj.y - pj.x)); }';
/** o que a bruma precisa saber do mapa; o GameView preenche e muda ao entardecer */
export interface AirLook { amount: number; sun: THREE.Color; shade: THREE.Color; time: number; fow: Record<'fowMap' | 'fowSize' | 'fowK', THREE.IUniform> | null }
/**
 * 1) sombra de contato (ambient occlusion): cantos, frestas e o encontro das peças com o chão;
 * 2) bruma com volume: caminha pelo ar perto do chão e pergunta ao mapa de sombras onde o sol passa (daí os raios).
 * Os dois em meia resolução e suavizados juntos, respeitando as bordas.
 */
export class DepthFx extends Pass {
  readonly air: AirLook = { amount: 0, sun: new THREE.Color(1, 1, 1), shade: new THREE.Color(0.5, 0.5, 0.5), time: 0, fow: null };
  private rt = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  private rv = this.rt.clone();
  private pj = new THREE.Vector4(); private px = { value: new THREE.Vector2() }; private rad = { value: 1 };
  private a: THREE.ShaderMaterial; private v: THREE.ShaderMaterial; private b: THREE.ShaderMaterial; private q = new FullScreenQuad();
  constructor(private cam: THREE.PerspectiveCamera, private sun: THREE.DirectionalLight) {
    super(); const A = REALISM.ao, M = REALISM.mist, f = (n: number) => n.toFixed(5), base = { depthTest: false, depthWrite: false, fog: false, toneMapped: false, vertexShader: QUAD };
    this.a = new THREE.ShaderMaterial({ ...base,
      uniforms: { tD: { value: null }, pj: { value: this.pj }, px: this.px, rad: this.rad },
      fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tD; uniform vec2 px; uniform float rad; ${LIN}
        vec3 P(vec2 u){ float z = lin(texture2D(tD, u).x); return vec3((u * 2.0 - 1.0) * pj.zw * z, -z); }
        void main(){
          float d0 = texture2D(tD, vUv).x; if (d0 >= 0.99999) { gl_FragColor = vec4(1.0); return; }
          vec3 c = P(vUv), l = P(vUv - vec2(px.x, 0.0)), r = P(vUv + vec2(px.x, 0.0)), b = P(vUv - vec2(0.0, px.y)), t = P(vUv + vec2(0.0, px.y));
          vec3 dx = abs(l.z - c.z) < abs(r.z - c.z) ? c - l : r - c, dy = abs(b.z - c.z) < abs(t.z - c.z) ? c - b : t - c, n = normalize(cross(dx, dy));
          ivec2 k = ivec2(gl_FragCoord.xy) & 3; float rot = float((k.x * 5 + k.y * 11 + k.x * k.y * 3) & 15) / 16.0, R = ${f(A.radius)}, R2 = R * R, s = 0.0;
          float sr = rad / -c.z;
          for (int i = 0; i < ${A.samples}; i++) {
            float a = (float(i) + 0.35 + rot * 0.6) / ${f(A.samples)}, th = float(i) * 2.39996 + rot * 6.28318;
            vec3 v = P(vUv + vec2(cos(th), sin(th)) * a * sr * vec2(px.x / px.y, 1.0)) - c;
            float vv = dot(v, v), vn = dot(v, n), f = max(R2 - vv, 0.0) / R2; s += f * f * max((vn - 0.5) / (vv + 1.5), 0.0) * R;
          }
          float ao = clamp(1.0 - s * ${f(A.strength / A.samples)}, 0.0, 1.0), z = clamp(-c.z / 4096.0, 0.0, 0.9999) * 255.0;
          gl_FragColor = vec4(ao, floor(z) / 255.0, fract(z), 1.0);
        }` });
    this.v = new THREE.ShaderMaterial({ ...base,
      uniforms: { tD: { value: null }, pj: { value: this.pj }, cw: { value: new THREE.Matrix4() }, sm: { value: new THREE.Matrix4() }, sh: { value: null }, tN: { value: rippleTexture() }, amt: { value: 0 }, tm: { value: 0 } },
      fragmentShader: `precision highp float; precision highp sampler2DShadow; varying vec2 vUv; uniform sampler2D tD, tN; uniform sampler2DShadow sh; uniform mat4 cw, sm; uniform float amt, tm; ${LIN}
        void main(){
          float z = lin(texture2D(tD, vUv).x); vec3 o = cw[3].xyz, e = (cw * vec4((vUv * 2.0 - 1.0) * pj.zw * z, -z, 1.0)).xyz, d = e - o;
          float T = ${f(M.height * 3.2)}; if (e.y >= T || d.y >= 0.0) { gl_FragColor = vec4(0.0); return; }
          vec3 a = o + d * clamp((T - o.y) / d.y, 0.0, 1.0); e = o + d * clamp((0.0 - o.y) / d.y, 0.0, 1.0); if (e.y > 0.0 || dot(e - o, e - o) > dot(d, d)) e = o + d;
          float L = distance(a, e), s = 0.0, lit = 0.0; ivec2 k = ivec2(gl_FragCoord.xy) & 3; float j = (float((k.x * 7 + k.y * 13 + k.x * k.y * 5) & 15) + 0.5) / 16.0;
          for (int i = 0; i < ${M.steps}; i++) {
            vec3 p = mix(a, e, (float(i) + j) / ${f(M.steps)});
            float n = texture2D(tN, p.xz * ${f(M.size)} + vec2(tm, -tm * 0.4)).b * 0.6 + texture2D(tN, p.zx * ${f(M.size * 2.7)} + vec2(-tm, tm) * 1.3).b * 0.4;
            float w = exp(-max(p.y, 0.0) / ${f(M.height)}) * smoothstep(0.34, 0.7, n); vec4 c = sm * vec4(p, 1.0); c.xyz /= c.w;
            float l = c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0 ? texture(sh, vec3(c.xy, c.z - 0.0012)) : 1.0;
            s += w; lit += w * l;
          }
          gl_FragColor = vec4(1.0 - exp(-s * L / ${f(M.steps)} * amt), lit / max(s, 0.0001), 0.0, 1.0);
        }` });
    this.b = new THREE.ShaderMaterial({ ...base,
      uniforms: { tD: { value: null }, tA: { value: this.rt.texture }, tV: { value: this.rv.texture }, tC: { value: null }, pj: { value: this.pj }, px: this.px, cw: { value: new THREE.Matrix4() }, sunC: { value: this.air.sun }, shC: { value: this.air.shade }, fowMap: { value: null }, fowSize: { value: null }, fowK: { value: null } },
      fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tD, tA, tV, tC, fowMap; uniform vec2 px, fowSize; uniform vec3 sunC, shC; uniform vec4 fowK; uniform mat4 cw; ${LIN}
        void main(){ vec4 c = texture2D(tC, vUv); float z = lin(texture2D(tD, vUv).x), s = 0.0, w = 0.0001; vec2 vo = vec2(0.0);
          for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 u = vUv + (vec2(x, y) - 1.5) * px;
            vec4 a = texture2D(tA, u); float za = (a.g * 255.0 + a.b) / 255.0 * 4096.0, k = max(0.0002, 1.0 - abs(za - z) * 0.14); s += a.r * k; vo += texture2D(tV, u).rg * k; w += k; }
          float hot = smoothstep(0.9, 2.2, max(c.r, max(c.g, c.b))), ao = mix(s / w, 1.0, hot); vo /= w; // fogo e clarões não escurecem
          c.rgb *= mix(vec3(0.1, 0.085, 0.08), vec3(1.0), ao);
          vec2 g = (cw * vec4((vUv * 2.0 - 1.0) * pj.zw * z, -z, 1.0)).xz; vec2 v = texture2D(fowMap, g / fowSize).rg;
          vec3 m = mix(shC, sunC, vo.y) * mix(fowK.x, 1.0, v.r) * mix(fowK.z, 1.0, v.g);
          gl_FragColor = vec4(mix(c.rgb, m, vo.x * (1.0 - hot * 0.8)), c.a); }` });
  }
  setSize(w: number, h: number) { const k = REALISM.ao.scale, a = Math.max(2, Math.round(w * k)), b = Math.max(2, Math.round(h * k)); this.rt.setSize(a, b); this.rv.setSize(a, b); this.px.value.set(1 / a, 1 / b); }
  render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const c = this.cam, th = Math.tan(THREE.MathUtils.degToRad(c.fov / 2)), A = this.air, V = this.v.uniforms, B = this.b.uniforms, sh = this.sun.shadow, on = A.amount > 0 && !!sh.map?.depthTexture && this.sun.castShadow;
    this.pj.set(c.near, c.far, th * c.aspect, th); this.rad.value = REALISM.ao.radius / (2 * th);
    this.a.uniforms.tD.value = V.tD.value = B.tD.value = read.depthTexture; B.tC.value = read.texture; V.cw.value = B.cw.value = c.matrixWorld;
    if (A.fow) { B.fowMap.value = A.fow.fowMap.value; B.fowSize.value = A.fow.fowSize.value; B.fowK.value = A.fow.fowK.value; }
    this.q.material = this.a; r.setRenderTarget(this.rt); this.q.render(r);
    r.setRenderTarget(this.rv);
    if (on) { V.sm.value = sh.matrix; V.sh.value = sh.map!.depthTexture; V.amt.value = A.amount / (REALISM.mist.height * 1.15); V.tm.value = A.time * REALISM.mist.wind * 0.25; this.q.material = this.v; this.q.render(r); }
    else { const k = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(); r.setClearColor(k, al); }
    this.q.material = this.b; r.setRenderTarget(this.renderToScreen ? null : write); this.q.render(r);
  }
  dispose() { this.rt.dispose(); this.rv.dispose(); this.a.dispose(); this.v.dispose(); this.b.dispose(); this.q.dispose(); }
}

// ---------- espelho d'água (planar reflection) ----------
/** uniformes lidos pelo shader do chão */
export const MIRROR = { /** cor do céu vista nos reflexos */ gSky: { value: new THREE.Color(0.4, 0.5, 0.6) }, gMir: { value: null as THREE.Texture | null }, gMirM: { value: new THREE.Matrix4() }, gMirK: { value: 0 } };
/** desenha a cena vista de baixo do chão, para água e poças; só trabalha quando há onde refletir na tela */
export class WaterMirror {
  private rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); private cam = new THREE.PerspectiveCamera();
  private fr = new THREE.Frustum(); private pm = new THREE.Matrix4(); private v = new THREE.Vector3(); private clear = new THREE.Color();
  constructor(private water: { x: number; z: number }[], private hide: THREE.Object3D[], private puddles: boolean) { MIRROR.gMir.value = this.rt.texture; this.cam.matrixAutoUpdate = false; }
  resize(w: number, h: number) { const k = Math.min(REALISM.mirror.scale, REALISM.mirror.maxWidth / Math.max(1, w)); this.rt.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))); }
  private seen(cam: THREE.PerspectiveCamera) {
    this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const p of this.water) if (this.fr.planes.every(q => q.distanceToPoint(this.v.set(p.x, 0, p.z)) > -34)) return true; return false;
  }
  private n = 0;
  /** quadro sim, quadro não: a matriz guardada mantém o reflexo preso ao chão entre um e outro */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (this.n++ % 2 && MIRROR.gMirK.value > 0) return;
    if (!this.puddles && !this.seen(cam)) { MIRROR.gMirK.value = 0; return; }
    const c = this.cam, e = c.matrix.copy(cam.matrixWorld).elements;
    // espelha no plano do chão (linha Y) e desvira o eixo vertical da câmera para manter as faces do lado certo
    e[1] = -e[1]; e[5] = -e[5]; e[9] = -e[9]; e[13] = -e[13]; e[4] = -e[4]; e[5] = -e[5]; e[6] = -e[6];
    c.matrixWorldNeedsUpdate = true; c.updateMatrixWorld(true); c.near = cam.near; c.far = cam.far; c.projectionMatrix.copy(cam.projectionMatrix); c.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    MIRROR.gMirM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const vis = this.hide.map(o => o.visible), bg = scene.background, sh = r.shadowMap.autoUpdate, al = r.getClearAlpha(), rt = r.getRenderTarget(); r.getClearColor(this.clear);
    this.hide.forEach(o => (o.visible = false)); scene.background = null; r.shadowMap.autoUpdate = false; r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, c); r.setRenderTarget(rt);
    this.hide.forEach((o, i) => (o.visible = vis[i])); scene.background = bg; r.shadowMap.autoUpdate = sh; r.setClearColor(this.clear, al); MIRROR.gMirK.value = REALISM.mirror.strength;
  }
  dispose() { MIRROR.gMir.value = null; MIRROR.gMirK.value = 0; this.rt.dispose(); }
}

// ---------- ondinhas da água ----------
let rip: THREE.DataTexture | null = null;
/** textura que se repete sem emenda: R e G = inclinação da onda, B = altura (serve também para espalhar as poças) */
export function rippleTexture(): THREE.DataTexture {
  if (rip) return rip;
  const S = 256, W: number[][] = []; let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 30; i++) { const k = 1.5 + 11 * rnd() ** 1.6, a = rnd() * 6.2832, u = Math.round(Math.cos(a) * k), v = Math.round(Math.sin(a) * k); if (u || v) W.push([u, v, rnd() * 6.2832, 1 / Math.hypot(u, v) ** 1.1]); }
  const H = new Float32Array(S * S), d = new Uint8Array(S * S * 4), T = 6.2832 / S; let mx = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let h = 0; for (const w of W) h += Math.sin((w[0] * x + w[1] * y) * T + w[2]) * w[3]; H[y * S + x] = h; mx = Math.max(mx, Math.abs(h)); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const at = (a: number, b: number) => H[((b + S) % S) * S + ((a + S) % S)] / mx, i = (y * S + x) * 4, c = (n: number) => Math.max(0, Math.min(255, 127.5 + n * 127.5));
    d[i] = c((at(x - 1, y) - at(x + 1, y)) * 7); d[i + 1] = c((at(x, y - 1) - at(x, y + 1)) * 7); d[i + 2] = c(at(x, y)); d[i + 3] = 255;
  }
  rip = new THREE.DataTexture(d, S, S, THREE.RGBAFormat, THREE.UnsignedByteType); rip.wrapS = rip.wrapT = THREE.RepeatWrapping; rip.magFilter = THREE.LinearFilter; rip.minFilter = THREE.LinearMipmapLinearFilter; rip.generateMipmaps = true; rip.anisotropy = 4; rip.needsUpdate = true;
  return rip;
}

// ---------- peças com quinas biseladas ----------
/** caixa com as 12 arestas chanfradas e brilho contínuo na quina: pega luz como metal de verdade (44 triângulos) */
export function bevelBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const c = Math.min(REALISM.bevel.max, Math.min(w, h, d) * REALISM.bevel.k); if (c < 0.06) return new THREE.BoxGeometry(w, h, d);
  const H = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], uv: number[] = [];
  /** ponto do canto (sx,sy,sz) que pertence à face do eixo `ax` */
  const pt = (s: number[], ax: number) => s.map((v, i) => v * (H[i] - (i === ax ? 0 : c)));
  const nr = (s: number[], ax: number) => [0, 1, 2].map(i => (i === ax ? s[i] : 0));
  const push = (s: number[], ax: number, face: number) => { const p = pt(s, ax), a = (face + 1) % 3, b = (face + 2) % 3; pos.push(...p); nor.push(...nr(s, ax)); const [iu, iv] = face === 1 ? [2, 0] : face === 0 ? [b, a] : [a, b]; uv.push(p[iu] / H[iu] / 2 + 0.5, p[iv] / H[iv] / 2 + 0.5); };
  const tri = (v: [number[], number][], face: number) => {
    const [A, B, C] = v.map(([s, ax]) => pt(s, ax)), n = v.map(([s, ax]) => nr(s, ax)).reduce((t, m) => t.map((x, i) => x + m[i]), [0, 0, 0]);
    const e = B.map((x, i) => x - A[i]), f = C.map((x, i) => x - A[i]), k = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const [s, ax] of k > 0 ? v : [v[0], v[2], v[1]]) push(s, ax, face);
  };
  const S = [-1, 1];
  for (let ax = 0; ax < 3; ax++) for (const s of S) { // faces
    const a = (ax + 1) % 3, b = (ax + 2) % 3, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const r = [0, 0, 0]; r[ax] = s; r[a] = u; r[b] = v; return r; });
    tri([[q[0], ax], [q[1], ax], [q[2], ax]], ax); tri([[q[0], ax], [q[2], ax], [q[3], ax]], ax);
  }
  for (let ax = 0; ax < 3; ax++) for (const s of S) for (const t of S) { // arestas (paralelas ao eixo ax)
    const a = (ax + 1) % 3, b = (ax + 2) % 3, m = (k: number) => { const r = [0, 0, 0]; r[ax] = k; r[a] = s; r[b] = t; return r; };
    tri([[m(-1), a], [m(1), a], [m(1), b]], a); tri([[m(-1), a], [m(1), b], [m(-1), b]], a);
  }
  for (const x of S) for (const y of S) for (const z of S) tri([[[x, y, z], 0], [[x, y, z], 1], [[x, y, z], 2]], 1); // cantos
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}
