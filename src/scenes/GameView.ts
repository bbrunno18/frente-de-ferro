import { fxTex, pick } from '../ui/fxTex';
import { LIGHTING, BLOOM, setupCinematicLighting } from './Lighting';
import { AIR, DepthFx, MIRROR, REALISM, skyEnvironment, WaterMirror } from './Realism';
import { FogOfWar } from './FogOfWar';
import { buildGround, craterMaterial, CRATER_KINDS, oldCraters, vnoise, type Ground } from './Terrain';
import { bush, growGrass, leafMaterial, leafTree, pebbleGeometry, pineTree, rockGeometry, rockMaterial, scatter, VEG, windTime } from './Vegetation';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  MAPS, DEFS, Kind, MatchOpts, TEAM_COLORS, TILE, MAP_W, MAP_H, WORLD_W, WORLD_H, COMBAT, FACTIONS, DIFFS, MAX_TECH, VET_NAMES, Team, Role, type Biome } from '../config';
import { World, Cmd, Fx, TeamMsg, TeamSound } from '../systems/World';
import { Entity } from '../entities/Entity';
import { Input3D } from './Input3D';
import { Sidebar } from '../ui/Sidebar';
import { Hud } from '../ui/Hud';
import { CAMERA, CameraMotion } from './CameraMotion';
import { CURSORS, type CursorName } from '../ui/cursors';
import { tooltip } from '../ui/Tooltip';
import { roadPoints } from '../ui/sprites';
import { plain } from '../ui/glyphs';
import { buildModel, setLampLight, dispose, mat, setGlbEnabled, weather, FINISH } from '../ui/models';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sfx, type EngineMix, type Spatial } from '../audio/Sfx';
import type { Loop } from '../audio/soundbank';
import { Storage } from '../systems/Storage';
import { music } from '../audio/Music';
import { voice } from '../audio/Voice';
import { Achievements } from '../systems/Achievements';
import { haptic } from '../native';
import { DEMO } from '../demo';
import { Rank } from '../systems/Rank';
import { SP_RADIUS } from '../systems/World';
import { TACTICS } from '../systems/Tactics';
import { License } from '../premium/License';
import { SaveGames, AUTO_EVERY, describe, type SavedGame } from '../premium/SaveGame';
import { canSell, openSite } from '../ui/Full';
import { MissionRunner, nextMission } from '../campaign/missions';
import type { NetMsg } from '../systems/Net';
import { tr } from '../i18n';

const LINE_ICON: Partial<Record<Kind, string>> = { wall: '🧱', trench: '⛏', wire: '〰', tanktrap: '✳', mine: '💣' };

interface Rec { tsx?: number; tsz?: number; e?: Entity; fx?: number; fz?: number; hd?: number; bank?: number; ph?: number; tm: number; fc: string; g: THREE.Group; t0: number; lx: number; ly: number; dust: number; h: number; head?: THREE.Object3D; spin?: THREE.Object3D; spinSpeed: number; spinObj?: THREE.Object3D; props?: THREE.Object3D[]; axis: 'x' | 'y' | 'z'; legs?: THREE.Object3D[]; barrel?: THREE.Object3D; barrelX: number; kick: number; phase: number; moving: number; pool?: Pool; side?: number; trail?: number }
interface Pool { m: THREE.Mesh; t: number; size: number; max: number }
interface Part { g: number; s: THREE.Sprite; life: number; max: number; vx: number; vy: number; vz: number; s0: number; s1: number; a0: number; add: boolean; spin: number; active: boolean }

/** sangue e corpos persistentes (estilo simulação militar realista) */
const BLOOD = true;
const BODY_LIFE = 90; // segundos que um corpo fica no campo
const BODY_MAX = 70; // corpos ao mesmo tempo (qualidade média/alta)
const POOL_MAX = 140; // poças de sangue ao mesmo tempo
const CRATER_MAX = 45; // crateras com borda 3D ao mesmo tempo
const CHUNK_MAX = 160; // destroços físicos no chão ao mesmo tempo
const PITCH = 0.92; // câmera alta, com leitura clara de bases e rotas
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** poça de óleo: contorno irregular e borda macia */
const oilTex = () => {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, d = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S * 2 - 1, v = y / S * 2 - 1, r = Math.hypot(u, v), n = vnoise(x / 17, y / 17, 4) * 0.6 + vnoise(x / 7, y / 7, 5) * 0.4, a = Math.min(1, Math.max(0, (0.36 + n * 0.55 - r) * 7)) * (r > 0.96 ? 0 : 1), i = (y * S + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = a * 255; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0); return new THREE.CanvasTexture(c);
};
/** tom da folhagem por bioma (multiplica a foto da copa) */
const LEAF: Record<Biome, string[]> = { grass: ['#cfd6b0', '#b9c79a', '#dcd8a8', '#a8b88e', '#e0cf98'], autumn: ['#ff9a4c', '#ffbe58', '#e8683a', '#f0a050', '#d8c070'], snow: ['#c4d4cc', '#aebfb8', '#d0dcd8', '#b8c8c0', '#a4b4ac'], desert: ['#e6d6a0', '#d2c48c', '#c8b87e', '#dccb98', '#bfae7c'] };
const leafTint = (b: Biome, x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453, h = v - Math.floor(v), l = LEAF[b]; return new THREE.Color(l[Math.floor(h * l.length)]).multiplyScalar((b === 'autumn' ? 1.55 : 1.08) * (0.85 + ((h * 97) % 1) * 0.35)); };

function glowTex(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.45)'): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner); g.addColorStop(0.4, mid); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function smokeTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const px = 32 + rnd(-10, 10), py = 32 + rnd(-10, 10), r = rnd(12, 22), g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** promoção: divisas de sargento (1 a 3), bordadas em cáqui sobre pano escuro */
function chevronTex(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const x = c.getContext('2d')!; x.lineJoin = 'miter';
  for (const [w, col] of [[15, 'rgba(24,22,14,.92)'], [8, '#d8c078']] as const) for (let i = 0; i < n; i++) { const y = 62 + (i - (n - 1) / 2) * -17; x.lineWidth = w; x.strokeStyle = col; x.beginPath(); x.moveTo(20, y + 9); x.lineTo(48, y - 9); x.lineTo(76, y + 9); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** veículos de pneus: rastro fino e som de motor leve */
const WHEELS: Kind[] = ['buggy', 'raider', 'mlrs', 'harvester', 'moto'];
export class GameView {
  world!: World;
  me: Team = 0;
  role: Role = 'solo';
  placing: Kind | null = null;
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  selection: Entity[] = [];
  camDist = 820;

  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private depthFx: DepthFx | null = null;
  private mirror: WaterMirror | null = null;
  private sky: THREE.WebGLRenderTarget | null = null;
  /** desliga sombra de contato, raios de sol e espelho (os mais pesados); a bruma simples assume o lugar */
  private dropHeavyFx() { if (this.composer && this.depthFx) this.composer.removePass(this.depthFx); this.depthFx?.dispose(); this.depthFx = null; this.mirror?.dispose(); this.mirror = null; if (this.fow) this.applyAir(); }
  private scene = new THREE.Scene();
  private cam!: THREE.PerspectiveCamera;
  private sun!: THREE.DirectionalLight;
  private ov!: HTMLCanvasElement;
  private octx!: CanvasRenderingContext2D;
  private input!: Input3D;
  private hintDesel = false;
  private partMax = 640; // mais partículas: fumaça persistente e poeira das explosões
  private ctxLost = false;
  private perf = { t: 0, n: 0, sum: 0, step: 0 };
  /** Qualidade automática: no modo "Automático", mede o FPS real do aparelho e alivia a carga em etapas
   *  (bloom → sombras → resolução → partículas) até a partida ficar fluida. Nunca volta a pesar sozinho. */
  private autoQuality(frame: number) {
    if (Storage.data.quality !== 'auto' || this.paused || frame <= 0 || frame > 1) return;
    const P = this.perf; P.t += frame; P.n++; P.sum += frame;
    if (this.clock < 6 || P.t < 4) return;
    const fps = P.n / P.sum; P.t = 0; P.n = 0; P.sum = 0;
    if (fps >= 40 || P.step >= 4) return;
    if (this.depthFx || this.mirror) { this.dropHeavyFx(); this.hud.toast('Gráficos ajustados automaticamente para manter a fluidez', 2200); return; }
    P.step++;
    if (P.step === 1 && this.composer) { this.composer = null; this.fow.setOutput(false); this.vg!.style.background = 'radial-gradient(ellipse at 50% 46%,rgba(0,0,0,0) 55%,rgba(8,6,2,.34) 100%)'; this.bloom = null; this.renderer.domElement.style.filter = 'saturate(.96) contrast(1.08) brightness(1.03)'; this.renderer.toneMappingExposure = LIGHTING.exposure; }
    else if (P.step <= 2) { this.sun.castShadow = false; P.step = 2; }
    else if (P.step === 3) { this.dpr = Math.max(1, this.dpr * 0.75); this.renderer.setPixelRatio(this.dpr); this.resize(); }
    else { this.partMax = 160; if (this.dust) this.dust.visible = false; }
    this.hud.toast('Gráficos ajustados automaticamente para manter a fluidez', 2200);
  }
  private spPrev = 0;
  wallMode = false;
  /** o que o modo de construção em linha está erguendo (muro, trincheira, arame, ouriço, mina) */
  private lineKind: Kind = 'wall';
  private wallPts: [number, number][] = [];
  private wallBar!: HTMLButtonElement;
  private deselBtn!: HTMLButtonElement;
  private deselN = -1;
  private sidebar!: Sidebar;
  private hud!: Hud;
  private ro?: ResizeObserver;
  private vg?: HTMLElement;
  private raf = 0;
  private lastT = 0;
  private q: 'low' | 'med' | 'high' = 'high';
  private W = 1; private H = 1; private dpr = 1;
  target = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ents = new Map<number, Rec>();
  private fow!: FogOfWar;
  private land!: Ground;
  private crystalInst!: THREE.InstancedMesh;
  private crystalPool!: THREE.InstancedMesh;
  private crystalGlow!: THREE.Points;
  private derricks!: THREE.InstancedMesh;
  private crystalRev = -1;
  private exploredN = -1;
  private ghost: THREE.Group | null = null;
  private ghostKind: Kind | null = null;
  private ghostT = { x: 0, y: 0 };
  private marks: { x: number; y: number; t: number; atk?: boolean }[] = [];
  private amove = false;
  private tgt: 'rally' | 'sp' | 'patrol' | null = null;
  private hoverG: { x: number; y: number } | null = null;
  private lastTap = { t: 0, id: -1 };
  private inspect: Entity | null = null;
  private groups: Entity[][] = [];
  private lastGroupKey = { k: '', t: 0 };
  private runner: MissionRunner | null = null;
  private mEl: HTMLElement | null = null;
  private mT = 0;
  private startTarget = new THREE.Vector3();
  private clock = 0;
  private uiT = 0;
  private fogT = 0;
  private shake = 0;
  private flashA = 0;
  private flashEl!: HTMLElement;
  private dangerA = 0;
  private dangerEl!: HTMLElement;
  private bannerHost!: HTMLElement;
  private texChip!: THREE.CanvasTexture;
  private lights: { l: THREE.PointLight; t: number }[] = [];
  private combat = 0;
  private lastKills = -1; private streak = 0; private streakT = 0;
  private lastEnemyB = -1;
  private myHp = 0; private atkBannerT = 0; private hpT = 0;
  private lastDone = 0;
  private smokeT = 0;
  private wrecks: { x: number; z: number }[] = [];
  private dust: THREE.Points | null = null;
  private weather: 'dust' | 'snow' | 'leaf' = 'dust';
  private hemi!: THREE.HemisphereLight;
  private mood!: { haze: string; sun: number; sunI: number; hemi: number };
  /** posição do sol em relação à câmera: entardecer = sol baixo e sombras longas */
  private sunOff = new THREE.Vector3(-680, 430, 380);
  /** posição do sol de dia (vinda do preset de iluminação) */
  private sunDay = new THREE.Vector3(-680, 430, 380);
  private paused = false;
  private over = false;
  private centered = false;
  private cleaned = false;
  private left = false;
  // partículas / projéteis
  private parts: Part[] = [];
  private texGlow = glowTex();
  private texSmoke = smokeTex();
  private fx = fxTex();
  private texRing!: THREE.CanvasTexture;
  private starCache = new Map<number, THREE.CanvasTexture>();
  private decals: { m: THREE.Mesh; t: number }[] = [];
  // rede
  private snapT = 0;
  private crystalSendT = 0;
  private lastCrystalRev = -1;
  private outFx: Fx[] = [];
  private outMsg: TeamMsg[] = [];
  private outSnd: TeamSound[] = [];

  constructor(private opts: MatchOpts, private host: HTMLElement) {
    (window as unknown as { __ffr: GameView }).__ffr = this;
    this.role = opts.role;
    this.me = opts.myTeam ?? (this.role === 'guest' ? 1 : 0);
    const o = opts;
    const ms = o.mission;
    this.world = ms
      ? new World({ mapId: ms.mapId, difficulty: ms.difficulty, faction: ms.faction, enemyFaction: ms.enemy, vsAI: ms.ai, bare: ms.bare, customWin: ms.custom, startCredits: ms.credits, enemyCredits: ms.enemyCredits, full: ms.full })
      : this.role === 'guest'
      ? new World({ mapId: o.mapId, difficulty: o.difficulty, faction: o.enemyFaction ?? 'ferro', enemyFaction: o.faction, vsAI: false, mirror: true, viewTeam: this.me, slots: o.slots, mapSize: o.mapSize, full: o.full })
      : new World({ mapId: o.mapId, difficulty: o.difficulty, faction: o.faction, enemyFaction: o.enemyFaction, vsAI: this.role === 'solo' || (this.role === 'host' && !!o.slots), startCredits: o.credits, enemyCredits: o.credits, noSuper: o.noSuper, noFog: o.noFog, slots: o.slots, mapSize: o.mapSize, full: o.full });
    if (ms) { ms.setup(this.world); this.world.updatePower(); this.world.updateFog(); this.runner = new MissionRunner(ms, this.world); }
    if (o.resume) { this.world.load(o.resume.world); if (this.runner && o.resume.run) this.runner.restore(o.resume.run); }
    const q = Storage.data.quality, coarse0 = matchMedia('(pointer: coarse)').matches;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4; // GB aproximados; aparelhos fracos começam no modo leve
    this.q = q === 'auto' ? (coarse0 ? (mem <= 3 ? 'low' : 'med') : 'high') : q;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.q === 'high' ? 2 : this.q === 'med' ? 1.5 : 1);
    // Celular: limita os pixels desenhados (~1,3 milhão) para não estourar a memória de vídeo
    if (coarse0) this.dpr = Math.max(0.75, Math.min(this.dpr, Math.sqrt(1.3e6 / Math.max(1, innerWidth * innerHeight))));
    music.play('battle'); sfx.ambience(true, this.windy);
    this.initRenderer();
    this.initScene();
    setLampLight(!!Storage.data.dusk); voice.prepare(this.world.teams[this.me].faction);
    if (Storage.data.dusk) this.applyDusk();
    const w = this.world, me = this.me;
    const base = w.entities.find(e => e.team === me && e.kind === 'conyard');
    if (base) { { const cn = w.corner(me); this.target.set(base.x + (cn.fx ? -90 : 90), 0, base.y + (cn.fy ? 50 : -50)); } this.centered = true; }
    else this.target.set(WORLD_W / 2, 0, WORLD_H / 2);
    if (o.resume) { this.target.set(o.resume.cam.x, 0, o.resume.cam.z); this.setDist(o.resume.cam.dist); this.centered = true; }
    this.startTarget.copy(this.target);
    setGlbEnabled(this.q !== 'low');
    Achievements.onUnlock(t => { this.banner(t, 'gold'); sfx.objective(); });
    this.input = new Input3D(this, this.host);
    this.deselBtn = document.createElement('button'); this.deselBtn.className = 'desel hidden';
    this.deselBtn.addEventListener('click', ev => { ev.stopPropagation(); this.clearSelection(); });
    this.host.append(this.deselBtn);
    this.wallBar = document.createElement('button'); this.wallBar.className = 'wallbar hidden';
    this.wallBar.innerHTML = '🧱 Modo muro: arraste o dedo para desenhar · <b>✖ Sair</b>';
    this.wallBar.addEventListener('click', ev => { ev.stopPropagation(); this.endWallMode(); });
    this.host.append(this.wallBar);
    this.initUi();
    this.setupNet();
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(t => this.frame(t));
    if (import.meta.env.DEV) (window as unknown as { __gv: GameView }).__gv = this; // depuração local
  }

  // ---------- inicialização ----------
  /** hora do dia: entardecer deixa o sol baixo e alaranjado, com sombras longas e céu mais escuro */
  private applyDusk() {
    const dusk = !!Storage.data.dusk, m = this.mood, sc = this.scene;
    setLampLight(dusk);
    if (!m) return;
    const L = LIGHTING;
    if (dusk) this.sunOff.set(-1150, 328, 640); // 14 graus acima do horizonte
    else this.sunOff.copy(this.sunDay);
    if (dusk) this.sun.color.setHex(0xff9a4e); else this.sun.color.setHex(L.sunColor).lerp(new THREE.Color(m.sun), L.sunMoodTint);
    this.sun.intensity = L.sunIntensity * L.sunScale * (dusk ? 1.8 : REALISM.sunGain); // sol rasante ilumina pouco o chão: compensa
    this.hemi.intensity = L.hemiIntensity * (dusk ? 0.38 : 1);
    this.hemi.color.setHex(dusk ? 0x8a80ac : L.hemiSky); // céu de crepúsculo arroxeado
    this.renderer.toneMappingExposure = L.exposure * (this.composer ? 0.93 : 1) * (dusk ? 0.95 : 1) * (this.weather === 'snow' ? 0.8 : 1);
    const haze = new THREE.Color(m.haze).lerp(new THREE.Color(L.fogColor), L.fogTint); if (dusk) haze.lerp(new THREE.Color('#5e3c38'), 0.62);
    sc.background = haze; if (sc.fog) (sc.fog as THREE.FogExp2).color.copy(haze);
    this.applySky(); this.applyAir(); this.applyCam();
  }
  /** céu do mapa nos reflexos e na luz ambiente (muda ao entardecer) */
  private applySky() {
    const dusk = !!Storage.data.dusk, m = this.mood; if (this.q === 'low' || !m) return;
    const haze = new THREE.Color(m.haze), glow = this.sun.color.clone(), snow = this.weather === 'snow';
    const zenith = new THREE.Color(dusk ? '#4a4668' : '#76899a').lerp(haze, 0.35), hz = dusk ? new THREE.Color('#d08a5c').lerp(haze, 0.3) : haze.clone().lerp(new THREE.Color('#dfe4e6'), 0.45);
    try { const t = skyEnvironment(this.renderer, { sun: this.sunOff, glow, haze: hz, zenith, ground: new THREE.Color(snow ? '#aab2ba' : '#5a4f3c') }); this.sky?.dispose(); this.sky = t; this.scene.environment = t.texture; this.scene.environmentIntensity = REALISM.sky * (dusk ? 1.25 : 1); this.hemi.intensity = LIGHTING.hemiIntensity * REALISM.fill * (dusk ? 1.7 : 1); } catch { /* sem reflexos */ }
    MIRROR.gSky.value.copy(zenith).lerp(hz, 0.45).multiplyScalar(dusk ? 0.55 : 0.95);
  }
  /** bruma do mapa: com volume e raios de sol na qualidade alta, simples nas outras */
  private applyAir() {
    const dusk = !!Storage.data.dusk, m = this.mood; if (!m) return;
    const amt = this.q === 'low' ? 0 : (AIR[this.opts.mapId]?.mist ?? 0.15) * (dusk ? 1.25 : 1), haze = new THREE.Color(m.haze), warm = haze.clone().lerp(this.sun.color, dusk ? 0.6 : 0.45);
    this.fow.mist(warm.clone().multiplyScalar(dusk ? 0.45 : 0.8), this.depthFx ? 0 : amt);
    if (this.depthFx) { const A = this.depthFx.air; A.amount = amt; A.sun.copy(warm).multiplyScalar(dusk ? 0.85 : 0.9); A.shade.copy(haze).lerp(new THREE.Color('#5c6b7c'), 0.5).multiplyScalar(dusk ? 0.18 : 0.34); A.fow = this.fow.uniforms; }
  }
  private initRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: this.q !== 'low', powerPreference: this.q === 'low' ? 'low-power' : 'high-performance' });
    r.setPixelRatio(this.dpr);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = LIGHTING.exposure;
    r.shadowMap.enabled = this.q !== 'low'; r.shadowMap.type = THREE.PCFShadowMap; // PCFSoft foi removido do three.js e já caía neste
    r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
    this.host.append(r.domElement);
    // Se o celular perder o gráfico 3D (pouca memória de vídeo), tenta se recuperar no modo leve em vez de ficar tela branca
    r.domElement.addEventListener('webglcontextlost', ev => { ev.preventDefault(); this.ctxLost = true; });
    r.domElement.addEventListener('webglcontextrestored', () => {
      this.ctxLost = false; this.sun.castShadow = false; r.shadowMap.enabled = false; r.shadowMap.needsUpdate = true;
      this.depthFx = null; this.mirror?.dispose(); this.mirror = null; this.composer = null; this.bloom = null; this.fow?.setOutput(false); if (this.fow) this.applyAir(); r.domElement.style.filter = ''; this.dpr = Math.min(this.dpr, 1); r.setPixelRatio(this.dpr); this.resize();
      this.hud.toast('Gráficos reduzidos para economizar memória', 2600);
    });
    if (this.q !== 'low') r.domElement.style.filter = 'saturate(.96) contrast(1.08) brightness(1.03)';
    this.renderer = r;
    this.cam = new THREE.PerspectiveCamera(42, 1, 20, 6000); this.cam.layers.enable(1);
    this.ov = document.createElement('canvas');
    this.ov.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.host.append(this.ov);
    this.octx = this.ov.getContext('2d')!;
    const vg = document.createElement('div');
    vg.style.cssText = `position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 46%,rgba(0,0,0,0) 55%,rgba(8,6,2,${this.q === 'low' || matchMedia('(pointer: coarse)').matches ? '.34' : '0'}) 100%)`;
    this.host.append(vg); this.vg = vg;
    const mk = (css: string) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;' + css; this.host.append(d); return d; };
    this.flashEl = mk('background:radial-gradient(ellipse at 50% 50%,rgba(255,236,190,.9),rgba(255,140,40,.35) 60%,rgba(255,120,30,0) 100%);mix-blend-mode:screen');
    this.dangerEl = mk('background:radial-gradient(ellipse at 50% 50%,rgba(255,0,0,0) 45%,rgba(220,20,20,.55) 100%)');
    this.bannerHost = document.createElement('div'); this.bannerHost.className = 'banners'; this.host.append(this.bannerHost);
    const cc = document.createElement('canvas'); cc.width = cc.height = 16; const cx = cc.getContext('2d')!;
    cx.fillStyle = '#3a3128'; cx.fillRect(0, 0, 16, 16); cx.fillStyle = '#7a5a36'; cx.fillRect(2, 2, 8, 8); cx.fillStyle = '#c9822c'; cx.fillRect(10, 10, 4, 4);
    this.texChip = new THREE.CanvasTexture(cc); this.texChip.colorSpace = THREE.SRGBColorSpace; this.texChip.magFilter = THREE.NearestFilter;
    if (this.q !== 'low') for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xff9a3c, 0, 320, 1.6); l.position.set(0, 30, 0); this.scene.add(l); this.lights.push({ l, t: 0 }); }
    if (this.q !== 'low' && !matchMedia('(pointer: coarse)').matches) {
      try {
        const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.q === 'high' ? 4 : 0 });
        if (this.q === 'high') rt.depthTexture = new THREE.DepthTexture(2, 2);
        const cp = new EffectComposer(r, rt);
        cp.addPass(new RenderPass(this.scene, this.cam));
        this.bloom = new UnrealBloomPass(new THREE.Vector2(this.q === 'high' ? 512 : 256, this.q === 'high' ? 512 : 256), BLOOM.strength * (this.q === 'high' ? 1 : 0.85), BLOOM.radius, BLOOM.threshold); // resolução reduzida: mesmo brilho, bem mais leve que a tela inteira
        cp.addPass(this.bloom); cp.addPass(new OutputPass());
        cp.addPass(new ShaderPass({
          uniforms: { tDiffuse: { value: null } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
            void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
              vec3 g = mix(vec3(l), c.rgb, 0.86);                       // cor de filme antigo, sem apagar o campo
              g = mix(g * vec3(0.93, 0.99, 1.05), g * vec3(1.05, 1.0, 0.92), smoothstep(0.12, 0.8, l)); // sombras frias, luzes quentes
              g = mix(g, g * g * (3.0 - 2.0 * g), 0.32);                 // contraste em curva S (não esmaga o preto)
              float v = smoothstep(0.95, 0.35, length(vUv - 0.5));        // vinheta
              float n = fract(sin(dot(floor(vUv * vec2(960.0, 540.0)), vec2(12.9898, 78.233))) * 43758.5453);
              g += (n - 0.5) * 0.022;                                      // granulação de filme
              gl_FragColor = vec4(g * mix(0.74, 1.0, v), c.a); }`,
        }));
        this.composer = cp; r.domElement.style.filter = ''; r.toneMappingExposure = LIGHTING.exposure * 0.93;
      } catch { this.composer = null; }
    }
  }

  private initScene() {
    const sc = this.scene, w = this.world;
    const mapDef = MAPS.find(m => m.id === this.opts.mapId), biome = mapDef?.biome ?? 'grass';
    const grass = biome !== 'desert', snow = biome === 'snow', autumn = biome === 'autumn', town = !!mapDef?.town, city = mapDef?.id === 'cidade';
    this.weather = snow ? 'snow' : autumn ? 'leaf' : 'dust';
    // clima/hora do dia por mapa
    const MOOD: Record<string, { haze: string; sun: number; sunI: number; hemi: number }> = {
      planicie: { haze: '#9fa3a0', sun: 0xffc890, sunI: 4.0, hemi: 0.55 },   // fim de tarde, sol baixo e quente
      crateras: { haze: '#8f8a80', sun: 0xffc488, sunI: 3.6, hemi: 0.55 },   // poeira de bombardeio
      rio: { haze: '#8e9aa0', sun: 0xffd2a0, sunI: 3.5, hemi: 0.62 },        // úmido, sombras azuladas
      dunas: { haze: '#b8a07e', sun: 0xffbf78, sunI: 4.1, hemi: 0.52 },      // tarde dourada
      canions: { haze: '#a9806a', sun: 0xff9250, sunI: 3.8, hemi: 0.48 },    // pôr do sol alaranjado
      neve: { haze: '#b4bec8', sun: 0xe4ecff, sunI: 3.1, hemi: 0.72 },        // inverno: luz fria e difusa
      outono: { haze: '#a38c6c', sun: 0xffb478, sunI: 3.5, hemi: 0.55 },      // tarde de outono, ar com poeira de folhas
      vilarejo: { haze: '#c0a27c', sun: 0xffc47c, sunI: 4.1, hemi: 0.5 },     // sol forte sobre casas de barro
      costa: { haze: '#9aa6ab', sun: 0xe9dcc4, sunI: 3.2, hemi: 0.74 },       // manhã encoberta do canal
      alpes: { haze: '#a9b4c6', sun: 0xffd9b0, sunI: 3.4, hemi: 0.66 },       // sol baixo entre as montanhas
      cidade: { haze: '#8d857b', sun: 0xffb27a, sunI: 3.3, hemi: 0.56 },      // fumaça e poeira de tijolo
    };
    const mood = MOOD[this.opts.mapId] ?? MOOD.planicie, haze = mood.haze;
    const bases0 = w.entities.filter(e => e.kind === 'conyard').sort((a, b) => a.team - b.team).map(e => ({ x: e.x, y: e.y }));
    const road = roadPoints(bases0);
    // iluminação cinematográfica (parâmetros em Lighting.ts → LIGHTING)
    const coarse = matchMedia('(pointer: coarse)').matches;
    const lit = setupCinematicLighting(sc, this.renderer, MAP_W, { mood, shadows: this.q !== 'low', mobile: coarse || this.q !== 'high', snow });
    this.hemi = lit.hemiLight; this.sun = lit.sunLight; this.sunDay.copy(lit.sunOff); this.sunOff.copy(lit.sunOff); this.mood = mood;
    if (this.composer) this.renderer.toneMappingExposure = LIGHTING.exposure * 0.93; // a gradação de cor do pós-processamento já clareia
    if (this.composer && this.q === 'high') { this.depthFx = new DepthFx(this.cam, this.sun); this.composer.insertPass(this.depthFx, 1); } // logo depois da cena, antes do brilho
    FINISH.outline = this.q === 'low'; FINISH.bevel = this.q !== 'low'; FINISH.coat = this.q === 'high' ? REALISM.coat : 0; FINISH.blob = this.depthFx ? 0.55 : 1;
    this.applySky();

    // terreno
    this.fow = new FogOfWar(MAP_W, MAP_H, TILE, !!this.composer);
    this.land = buildGround({ terrain: w.terrain, oil: w.crystalMax, biome, town, city, bases: bases0, road, wet: AIR[this.opts.mapId]?.wet ?? 0, low: this.q === 'low', aniso: Math.min(this.q === 'high' ? 8 : 4, this.renderer.capabilities.getMaxAnisotropy()), sky: new THREE.Color(haze).lerp(new THREE.Color('#8fa6b4'), 0.5) });
    if (snow) { if (this.bloom) this.bloom.threshold = 1.6; this.renderer.toneMappingExposure *= 0.8; } // neve clara não pode estourar o brilho
    const pits: { x: number; z: number; r: number }[] = [], inPit = (x: number, z: number) => pits.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < p.r * p.r);
    sc.add(this.land.mesh, ...oldCraters(this.land.splat, bases0, this.q === 'low' ? 30 : 84, pits));
    this.initTracks();
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W * 6, WORLD_H * 6), new THREE.MeshStandardMaterial({ color: snow ? '#c3cad1' : autumn ? '#6e5636' : grass ? '#4a4f36' : '#7a6a4e', roughness: 1 }));
    skirt.rotation.x = -Math.PI / 2; skirt.position.set(WORLD_W / 2, -1.2, WORLD_H / 2); sc.add(skirt);
    this.applyAir();
    if (this.depthFx) { const wt: { x: number; z: number }[] = []; for (let i = 0; i < w.terrain.length; i++) if (w.terrain[i] === 2) wt.push({ x: (i % MAP_W + 0.5) * TILE, z: (Math.floor(i / MAP_W) + 0.5) * TILE }); this.mirror = new WaterMirror(wt, [this.land.mesh, skirt], (AIR[this.opts.mapId]?.wet ?? 0) > 0); }

    // rochas e água
    const rocks: THREE.Matrix4[] = [], rockCol: THREE.Color[] = [];
    const fort: THREE.Matrix4[][] = [[], [], [], [], []];
    const trees: THREE.Matrix4[] = [], treeCol: THREE.Color[] = [], houses: THREE.Matrix4[] = [], houseCol: THREE.Color[] = [];
    const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    const solid = this.q !== 'low', dens = this.q === 'high' ? 1 : this.q === 'med' ? 0.8 : 0.55;
    let soft = false; // vegetação de campo aberto: some onde se constrói
    const plant = (list: THREE.Matrix4[], cols: THREE.Color[] | null, geos: THREE.BufferGeometry[], m: THREE.Material, shadow = solid) => geos.forEach((g, v) => {
      const ids = list.map((_, i) => i).filter(i => i % geos.length === v); if (ids.length) { const ims = scatter(g, m, ids.map(i => list[i]), cols && ids.map(i => cols[i]), shadow); sc.add(...ims); if (soft) this.flora.push(...ims); }
    });
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = w.terrain[y * MAP_W + x], cx = (x + 0.5) * TILE, cz = (y + 0.5) * TILE;
      if (t === 1 && (snow || autumn || town)) {
        // obstáculos do bioma: pinheiros com neve, árvores de outono ou casas de barro (bloqueiam e dão abrigo)
        if (town) {
          const hgt = 0.75 + hash(x * 2.1, y * 1.3) * 0.7;
          houses.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, 0, cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.floor(hash(x, y) * 4) * Math.PI / 2, 0)), new THREE.Vector3(1, hgt, 1)));
          houseCol.push(city ? new THREE.Color().setHSL(0.02 + hash(y, x) * 0.045, 0.3 + hash(x * 3, y) * 0.24, 0.045 + hash(x, y * 3) * 0.055) : new THREE.Color().setHSL(0.075 + hash(y, x) * 0.035, 0.26 + hash(x * 3, y) * 0.16, 0.13 + hash(x, y * 3) * 0.1));
        } else {
          const n = 2 + Math.floor(hash(x, y) * 2);
          for (let k = 0; k < n; k++) {
            const sc2 = rnd(0.8, 1.25), m = new THREE.Matrix4().compose(new THREE.Vector3(cx + rnd(-10, 10), 0, cz + rnd(-10, 10)), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.05, 0.05), rnd(0, 6.28), rnd(-0.05, 0.05))), new THREE.Vector3(sc2, sc2 * rnd(0.9, 1.2), sc2));
            trees.push(m);
            treeCol.push(leafTint(biome, x * 5 + k, y));
          }
          if (hash(x * 0.7, y * 1.9) > 0.7) { const s2 = rnd(5, 9); rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(cx + rnd(-10, 10), -s2 * 0.1, cz + rnd(-10, 10)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd(0, 6), 0)), new THREE.Vector3(s2, s2 * 0.6, s2))); const l = snow ? rnd(0.8, 0.95) : rnd(0.55, 0.75); rockCol.push(new THREE.Color(l, l, l * 0.98)); }
        }
      } else if (t === 1 && hash(x * 1.7, y * 2.3) > 0.55) {
        // obstáculo de guerra no lugar das pedras: ouriços antitanque, sacos de areia, arame, tambores ou barreiras
        const kind = Math.floor(hash(y * 3.1, x * 0.7) * 5), rot = hash(x, y * 5) * 6.28;
        fort[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(cx + rnd(-3, 3), 0, cz + rnd(-3, 3)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, 1, 1).multiplyScalar(rnd(0.85, 1.15))));
        const s = rnd(5, 8); rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(cx + rnd(-12, 12), -s * 0.1, cz + rnd(-12, 12)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd(0, 6), 0)), new THREE.Vector3(s, s * 0.6, s)));
        const l = rnd(0.5, 0.75); rockCol.push(new THREE.Color(l * 1.04, l, l * 0.94));
      } else if (t === 1) {
        const n = 2 + Math.floor(hash(x, y) * 2);
        for (let k = 0; k < n; k++) {
          const s = k === 0 ? rnd(11, 15) : rnd(5, 9), sy = s * rnd(0.45, 0.85);
          const m = new THREE.Matrix4().compose(
            new THREE.Vector3(cx + (k ? rnd(-10, 10) : rnd(-3, 3)), -s * 0.12, cz + (k ? rnd(-10, 10) : rnd(-3, 3))),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.12, 0.12), rnd(0, 6.28), rnd(-0.12, 0.12))),
            new THREE.Vector3(s, sy, s * rnd(0.8, 1.15)));
          rocks.push(m); const l = rnd(0.55, 0.85); rockCol.push(new THREE.Color(l * 1.04, l, l * 0.94));
        }
      }
    }
    {
      const mg = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)).map(g => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g; }), false)!;
      const B = (w2: number, h2: number, d2: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w2, h2, d2).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
      // ouriço tcheco: 3 vigas cruzadas em ângulo, 3 por casa
      const hog = (ox: number, oz: number, r: number) => [B(22, 2, 2, 0, 0, 0, 0, 0, 0.62), B(22, 2, 2, 0, 0, 0, 0, Math.PI / 2, 0.62).rotateX(0.0), B(2, 2, 22, 0, 0, 0, 0.62, 0, 0)].map(g => g.rotateY(r).translate(ox, 8, oz));
      const hogG = mg([...hog(-8, -6, 0.3), ...hog(7, -3, 1.2), ...hog(-2, 8, 2.1)]);
      // sacos de areia em "U" com duas camadas
      const bags: THREE.BufferGeometry[] = [];
      for (let l = 0; l < 3; l++) for (let i = 0; i < 7; i++) { const a = -1.3 + i * 0.43, r2 = 14; bags.push(new THREE.SphereGeometry(3, 7, 5).scale(1.5, 0.6, 1).rotateY(-a).translate(Math.cos(a) * r2 + (l % 2) * 0.8, 1.7 + l * 3, Math.sin(a) * r2)); }
      const bagG = mg(bags);
      // arame farpado: estacas e espiras
      const wire: THREE.BufferGeometry[] = [];
      for (let i = -2; i <= 2; i++) wire.push(B(1, 9, 1, i * 7, 4.5, 0, 0, 0, i % 2 ? 0.15 : -0.15));
      for (let i = 0; i < 12; i++) wire.push(new THREE.TorusGeometry(3.6, 0.22, 3, 10).rotateY(Math.PI / 2 + 0.25).translate(-15 + i * 2.7, 4, 0));
      const wireG = mg(wire);
      // tambores de óleo: de pé e deitados
      const drums: THREE.BufferGeometry[] = [];
      for (const [x2, z2] of [[-5, -4], [0, -5], [-2, 1], [4, -1]]) drums.push(new THREE.CylinderGeometry(3, 3, 8, 10).translate(x2, 4, z2));
      drums.push(new THREE.CylinderGeometry(3, 3, 8, 10).rotateZ(Math.PI / 2).rotateY(0.7).translate(8, 3, 8), new THREE.CylinderGeometry(3, 3, 8, 10).rotateZ(Math.PI / 2).translate(-8, 3, 9));
      drums.push(B(9, 7, 9, 10, 3.5, -8, 0, 0.3), B(7, 6, 7, 10, 10, -8, 0, 0.9));
      const drumG = mg(drums);
      // barreiras de concreto (tipo "New Jersey") em linha
      const bar: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 3; i++) bar.push(B(14, 4, 7, -15 + i * 15, 2, 0, 0, i === 2 ? 0.35 : 0), B(14, 6, 3.6, -15 + i * 15, 7, 0, 0, i === 2 ? 0.35 : 0));
      const barG = mg(bar);
      const fm = [
        new THREE.MeshStandardMaterial({ color: '#4a3d33', roughness: 0.75, metalness: 0.55 }),
        new THREE.MeshStandardMaterial({ color: '#7b6c50', roughness: 1, metalness: 0, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: '#3d3b38', roughness: 0.6, metalness: 0.7 }),
        new THREE.MeshStandardMaterial({ color: '#4c5236', roughness: 0.8, metalness: 0.35 }),
        new THREE.MeshStandardMaterial({ color: '#86837a', roughness: 0.95, metalness: 0.02 }),
      ];
      [hogG, bagG, wireG, drumG, barG].forEach((g, k) => {
        if (!fort[k].length) return;
        const im = new THREE.InstancedMesh(g, fm[k], fort[k].length); fort[k].forEach((m, i) => im.setMatrixAt(i, m));
        im.castShadow = this.q !== 'low'; im.receiveShadow = true; sc.add(im);
      });
    }
    {
      const flat = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)).map(g => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g; }), false)!;
      const instC = (geo: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], cols?: THREE.Color[]) => {
        if (!list.length) return; const im = new THREE.InstancedMesh(geo, m, list.length);
        list.forEach((mm, k) => { im.setMatrixAt(k, mm); if (cols) im.setColorAt(k, cols[k]); }); im.castShadow = this.q !== 'low'; im.receiveShadow = true; sc.add(im);
      };
      if (trees.length) plant(trees, treeCol, snow ? [1, 2, 3].map(n => pineTree(n, dens > 0.6 ? 6 : 5, dens > 0.6 ? 7 : 5)) : [1, 2, 3].map(n => leafTree(n, Math.round(26 * dens))), leafMaterial('copa', snow ? 0.72 : 0));
      if (houses.length) {
        // casa de barro: corpo, mureta no telhado; vigas de madeira saindo da parede, porta e janelas escuras
        const Bx = (w2: number, h2: number, d2: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w2, h2, d2).translate(x, y, z);
        if (city) {
          // sobrados bombardeados: paredes de tijolo quebradas, andares pendurados, vigas e entulho na base (3 formas alternadas)
          const wall = (x: number, z: number, along: 'x' | 'z', hs: number[]) => hs.map((h, i) => { const w = 28 / hs.length, o = -14 + w * (i + 0.5); return along === 'x' ? Bx(w, h, 2.4, x + o, h / 2, z) : Bx(2.4, h, w, x, h / 2, z + o); });
          const rub = (seed: number, n: number) => Array.from({ length: n }, (_, i) => { const a = hash(seed, i) * 6.28, r = 5 + hash(i, seed) * 14, s = 2 + hash(i * 3, seed) * 4.5; return new THREE.BoxGeometry(s * 1.5, s * 0.8, s).rotateY(a).rotateZ(0.3 * hash(i, 7)).translate(Math.cos(a) * r, s * 0.3, Math.sin(a) * r); });
          const hole = (pts: [number, number, number, 'x' | 'z'][]) => pts.map(([a, y, c2, d2]) => (d2 === 'x' ? Bx(4, 5.4, 3, a, y, c2) : Bx(3, 5.4, 4, a, y, c2)));
          const S = [
            { b: [...wall(0, -13, 'x', [31, 34, 29, 24, 13]), ...wall(-13, 0, 'z', [33, 27, 19, 22, 9]), ...wall(13, 0, 'z', [16, 9, 5, 3, 2]), ...wall(0, 13, 'x', [8, 4, 2.4, 3, 2]), Bx(17, 1.2, 15, -5, 13, -6), Bx(9, 1.2, 9, -9, 24, -9), ...rub(3, 16)], d: hole([[-8, 8, -13, 'x'], [1, 8, -13, 'x'], [-8, 19, -13, 'x'], [1, 19, -13, 'x'], [-13, 8, -7, 'z'], [-13, 19, -8, 'z'], [-13, 8, 3, 'z']]) },
            { b: [...wall(0, -13, 'x', [12, 21, 36, 36, 30]), ...wall(13, 0, 'z', [34, 30, 25, 14, 7]), ...wall(-13, 0, 'z', [9, 5, 3, 2, 2]), ...wall(0, 13, 'x', [2, 3, 5, 9, 6]), Bx(14, 1.2, 17, 6, 13, -5), Bx(12, 1.2, 8, 7, 24, -9), Bx(5, 42, 5, 10, 21, -10), ...rub(9, 14)], d: hole([[-1, 8, -13, 'x'], [6, 19, -13, 'x'], [-1, 19, -13, 'x'], [13, 8, -5, 'z'], [13, 19, -5, 'z'], [13, 8, 4, 'z']]) },
            { b: [...wall(0, -13, 'x', [18, 25, 25, 25, 20]), ...wall(0, 13, 'x', [22, 25, 11, 6, 14]), ...wall(-13, 0, 'z', [20, 23, 25, 25, 23]), ...wall(13, 0, 'z', [19, 14, 5, 4, 12]), Bx(24, 1.2, 12, 0, 13, -7), new THREE.BoxGeometry(1.6, 1.6, 26).rotateX(0.5).translate(4, 16, 2), new THREE.BoxGeometry(1.6, 1.6, 24).rotateX(0.42).translate(-5, 17, 1), ...rub(5, 12)], d: hole([[-8, 8, 13, 'x'], [-8, 19, 13, 'x'], [-13, 8, -6, 'z'], [-13, 8, 5, 'z'], [-13, 19, -6, 'z'], [-13, 19, 5, 'z'], [0, 8, -13, 'x']]) }];
          const brick = weather(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0.4 }), 0.95), soot = new THREE.MeshStandardMaterial({ color: '#17130f', roughness: 1 });
          S.forEach((sh, k) => { const ids = houses.map((_, i) => i).filter(i => i % 3 === k); instC(flat(sh.b), brick, ids.map(i => houses[i]), ids.map(i => houseCol[i])); instC(flat(sh.d), soot, ids.map(i => houses[i])); });
        } else {
        const body = flat([Bx(28, 18, 28, 0, 9, 0), Bx(29, 2.4, 2, 0, 19.2, 13.5), Bx(29, 2.4, 2, 0, 19.2, -13.5), Bx(2, 2.4, 29, 13.5, 19.2, 0), Bx(2, 2.4, 29, -13.5, 19.2, 0), Bx(9, 6, 9, -7, 21, -7)]);
        const dark = flat([Bx(6, 10, 0.8, -5, 5, 14.2), Bx(4.5, 4.5, 0.8, 7, 11, 14.2), Bx(0.8, 4.5, 4.5, 14.2, 11, -4), Bx(0.8, 4.5, 4.5, 14.2, 11, 6),
          ...[-9, -3, 3, 9].map(z => new THREE.CylinderGeometry(0.8, 0.8, 6, 5).rotateZ(Math.PI / 2).translate(15.5, 16, z)), ...[-8, 0, 8].map(x => new THREE.CylinderGeometry(0.8, 0.8, 6, 5).rotateX(Math.PI / 2).translate(x, 16, -15.5))]);
        instC(body, weather(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0.4 }), 0.9), houses, houseCol);
        instC(dark, new THREE.MeshStandardMaterial({ color: '#2e2218', roughness: 0.9 }), houses);
        }
      }
    }
    if (rocks.length) plant(rocks, rockCol.map(c => c.multiply(new THREE.Color(snow ? '#d4dae2' : biome === 'desert' ? '#d8b88c' : autumn ? '#b3a48e' : '#b0aa9a'))), [0, 1, 2].map(rockGeometry), rockMaterial());

    // vegetação seca e pedras pequenas (instanciadas, longe das bases)
    {
      const bases = w.entities.filter(e => e.kind === 'conyard').map(e => ({ x: e.x / TILE, y: e.y / TILE }));
      const cacti: THREE.Matrix4[] = [], shrubs: THREE.Matrix4[] = [], pebbles: THREE.Matrix4[] = [];
      for (let y = 1; y < MAP_H - 1; y++) for (let x = 1; x < MAP_W - 1; x++) {
        const i = y * MAP_W + x;
        if (w.terrain[i] !== 0 || w.crystalMax[i] > 0) continue;
        if (bases.some(b => Math.hypot(b.x - x, b.y - y) < 14)) continue;
        if (road.some(r => Math.hypot(r.x - (x + 0.5) * TILE, r.y - (y + 0.5) * TILE) < 56)) continue;
        const h1 = hash(x * 3.1, y * 1.7), h2 = hash(y * 5.3, x * 2.9);
        const px = (x + 0.2 + h2 * 0.6) * TILE, pz = (y + 0.2 + h1 * 0.6) * TILE;
        if (inPit(px, pz)) continue;
        if (grass) {
          const clump = hash(Math.floor(x / 5), Math.floor(y / 5)) > 0.55;
          if (clump && h1 > 0.7) { const sc = 0.8 + h2 * 0.9; cacti.push(new THREE.Matrix4().compose(new THREE.Vector3(px, 0, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h2 * 6, 0)), new THREE.Vector3(sc, sc, sc))); }
          else if (h1 > 0.9) { const sc = 4 + h2 * 5; shrubs.push(new THREE.Matrix4().compose(new THREE.Vector3(px, sc * 0.4, pz), new THREE.Quaternion(), new THREE.Vector3(sc, sc * 0.7, sc))); }
          else if (h1 < 0.03) { const sc = 1.5 + h2 * 2.5; pebbles.push(new THREE.Matrix4().compose(new THREE.Vector3(px, sc * 0.3, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(h1 * 40, h2 * 6, 0)), new THREE.Vector3(sc, sc * 0.7, sc))); }
        } else if (h1 > 0.955) { const sc = 0.8 + h2 * 0.7; cacti.push(new THREE.Matrix4().compose(new THREE.Vector3(px, 0, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h2 * 6, 0)), new THREE.Vector3(sc, sc, sc))); }
        else if (h1 > 0.9) { const sc = 4 + h2 * 5; shrubs.push(new THREE.Matrix4().compose(new THREE.Vector3(px, sc * 0.35, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h2 * 6, 0)), new THREE.Vector3(sc, sc * 0.6, sc * 0.9))); }
        else if (h1 < 0.04) { const sc = 1.5 + h2 * 2.5; pebbles.push(new THREE.Matrix4().compose(new THREE.Vector3(px, sc * 0.3, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(h1 * 40, h2 * 6, 0)), new THREE.Vector3(sc, sc * 0.7, sc))); }
      }
      // mata: árvores inteiras; no deserto, arbustos secos e árvores ralas (nada de cacto: é o norte da África, 1943)
      soft = true; const cols = cacti.map((_, k) => leafTint(biome, k * 1.3, 7)), leaf = leafMaterial('copa', snow ? 0.72 : 0);
      if (snow) plant(cacti, cols, [4, 5].map(n => pineTree(n, dens > 0.6 ? 6 : 5, dens > 0.6 ? 7 : 5)), leaf);
      else plant(cacti, cols, [4, 5, 6].map(n => (grass ? leafTree(n, Math.round(26 * dens)) : leafTree(n, Math.round(15 * dens), 9.5, 14, 10))), leaf);
      for (const m of shrubs) { const q = new THREE.Vector3(); q.setFromMatrixPosition(m); m.setPosition(q.x, -0.4, q.z); }
      plant(shrubs, shrubs.map((_, k) => leafTint(biome, k, 21).multiplyScalar(0.85)), [1, 2].map(bush), leaf);
      for (const m of pebbles) { const q = new THREE.Vector3(); q.setFromMatrixPosition(m); m.setPosition(q.x, -0.2, q.z); }
      plant(pebbles, pebbles.map((_, k) => new THREE.Color(snow ? '#c9ced4' : biome === 'desert' ? '#c7a97e' : '#a09a8a').multiplyScalar(0.7 + hash(k, 3) * 0.35)), [pebbleGeometry()], rockMaterial());
      const lawn = growGrass(this.land.splat, biome, VEG.grass[this.q], bases0, (x, z) => w.terrain[Math.floor(z / TILE) * MAP_W + Math.floor(x / TILE)] !== 0 || inPit(x, z)); lawn.forEach(l => l.layers.set(1)); if (lawn.length) { sc.add(...lawn); this.flora.push(...lawn); }
    }

    // cicatrizes da guerra: destroços, torres de mineração caídas, pilares quebrados e postes de energia
    {
      const rust = mat('#5a4636', { rough: 0.95, metal: 0.4 }), dark = mat('#2a2622', { rough: 1 }), steel = mat('#6b7078', { rough: 0.7, metal: 0.5 });
      const mg = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)).map(g => { g.deleteAttribute('uv'); return g; }), false)!;
      const box = (w2: number, h2: number, d2: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w2, h2, d2).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
      const wreckG = mg([box(16, 5, 24, 0, 3, 0, 0.1, 0, 0.12), box(11, 4, 12, 1, 7, -2, 0, 0.3, 0.2), new THREE.CylinderGeometry(1.2, 1.2, 15, 6).rotateZ(1.2).rotateY(0.4).translate(6, 8, 4), box(3, 6, 20, -10, 2, 2, 0.2, 0, 0.5)]);
      const derrickG = mg([box(2, 34, 2, -6, 17, -6, 0, 0, 0.1), box(2, 34, 2, 6, 17, -6, 0, 0, -0.12), box(2, 30, 2, 0, 15, 6, 0.1, 0, 0), box(18, 2, 2, 0, 20, -6), box(14, 2, 2, 0, 30, 0, 0, 0.8, 0), new THREE.CylinderGeometry(6, 6, 3, 8).translate(0, 5, 0)]);
      const pillarG = mg([box(8, 20, 8, 0, 10, 0, 0, 0.3, 0.06), box(7, 7, 7, 8, 3.5, 6, 0.2, 0.5, 0.3), box(5, 4, 9, -8, 2, 5, 0.3, 0.9, 0.1)]);
      const pylonG = mg([box(1.6, 40, 1.6, 0, 20, 0, 0, 0, 0.25), box(16, 1.4, 1.4, 6, 32, 0, 0, 0, 0.25), new THREE.CylinderGeometry(0.3, 0.3, 28, 4).rotateZ(1.5).translate(24, 20, 0)]);
      const spots: { g: THREE.BufferGeometry; m: THREE.Material; list: THREE.Matrix4[] }[] = [
        { g: wreckG, m: rust, list: [] }, { g: derrickG, m: steel, list: [] }, { g: pillarG, m: dark, list: [] }, { g: pylonG, m: steel, list: [] }];
      const bs = w.entities.filter(e => e.kind === 'conyard').map(e => ({ x: e.x, y: e.y }));
      let n = 0;
      for (let y = 6; y < MAP_H - 6 && n < 46; y += 3) for (let x = 6; x < MAP_W - 6 && n < 46; x += 3) {
        const h = hash(x * 7.7, y * 3.3);
        if (h < 0.915) continue;
        let free = true;
        for (let j = -1; j <= 1 && free; j++) for (let i = -1; i <= 1; i++) { const k = (y + j) * MAP_W + (x + i); if (w.terrain[k] !== 0 || w.crystalMax[k] > 0) { free = false; break; } }
        const px = (x + 0.5) * TILE, pz = (y + 0.5) * TILE;
        if (!free || bs.some(b => Math.hypot(b.x - px, b.y - pz) < 22 * TILE) === false && false) continue;
        if (bs.some(b => Math.hypot(b.x - px, b.y - pz) < 12 * TILE)) continue;
        if (road.some(r => Math.hypot(r.x - px, r.y - pz) < 34)) continue;
        const t = Math.floor(hash(y * 1.9, x * 2.3) * 4), sc = 0.75 + hash(x, y * 9) * 0.5;
        spots[t].list.push(new THREE.Matrix4().compose(new THREE.Vector3(px, 0, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, hash(x, y) * 6.28, 0)), new THREE.Vector3(sc, sc, sc)));
        if (t === 0) this.wrecks.push({ x: px, z: pz });
        n++;
      }
      for (const sp of spots) if (sp.list.length) { const im = new THREE.InstancedMesh(sp.g, sp.m, sp.list.length); sp.list.forEach((m2, k) => im.setMatrixAt(k, m2)); im.castShadow = true; im.receiveShadow = true; sc.add(im); }
      // poeira e partículas flutuando no ar
      const N2 = this.q === 'low' ? 0 : this.weather === 'snow' ? 520 : this.weather === 'leaf' ? 220 : 140, pos = new Float32Array(N2 * 3);
      for (let i = 0; i < N2; i++) { pos[i * 3] = Math.random() * WORLD_W; pos[i * 3 + 1] = 8 + Math.random() * 50; pos[i * 3 + 2] = Math.random() * WORLD_H; }
      if (N2) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const wx = this.weather;
        this.dust = new THREE.Points(g, new THREE.PointsMaterial(wx === 'snow' ? { map: this.texGlow, color: 0xffffff, size: 9, transparent: true, opacity: 0.85, depthWrite: false }
          : wx === 'leaf' ? { map: this.texGlow, color: 0xc0662a, size: 6, transparent: true, opacity: 0.8, depthWrite: false }
          : { map: this.texGlow, color: grass ? 0xfff6d0 : 0xffe0a0, size: 7, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
        this.dust.frustumCulled = false; this.dust.layers.set(1); sc.add(this.dust);
      }
    }

    // campos de petróleo: tambores instanciados, poças de óleo e torres de poço nos maiores campos
    const bg: THREE.BufferGeometry[] = [];
    const body = new THREE.CylinderGeometry(0.5, 0.5, 1.2, 12).translate(0, 0.6, 0);
    const rim1 = new THREE.CylinderGeometry(0.53, 0.53, 0.07, 12).translate(0, 0.4, 0), rim2 = rim1.clone().translate(0, 0.4, 0);
    for (const g0 of [body, rim1, rim2]) { const n0 = g0.toNonIndexed(); n0.deleteAttribute('uv'); bg.push(n0); }
    const cMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0.45 });
    this.crystalInst = new THREE.InstancedMesh(mergeGeometries(bg, false)!, cMat, 2400);
    this.crystalPool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b0907, alphaMap: oilTex(), transparent: true, opacity: 0.9, roughness: 0.12, metalness: 0.3, depthWrite: false }), 1200);
    this.crystalPool.count = 0; this.crystalPool.renderOrder = 2; sc.add(this.crystalPool);
    this.crystalInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(2400 * 3).fill(0.3), 3);
    this.crystalInst.castShadow = true; this.crystalInst.count = 0; sc.add(this.crystalInst);
    // torre de poço de madeira (quatro pernas, travessas e roldana no topo)
    const dg: THREE.BufferGeometry[] = [], dleg = (ax: number, az: number) => { const L = new THREE.Vector3(ax * 0.9, -1, az * 0.9).length(); const c0 = new THREE.CylinderGeometry(0.035, 0.05, L, 5); c0.translate(0, L / 2, 0); const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-ax * 0.9, 1, -az * 0.9).normalize()); c0.applyQuaternion(q0); c0.translate(ax * 0.9, 0, az * 0.9); return c0; };
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) dg.push(dleg(ax, az));
    for (const yy of [0.3, 0.6]) { const w0 = 0.9 * (1 - yy) * 2; for (const [rx, rz, ry] of [[0, 1, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1]]) { const bx = new THREE.BoxGeometry(w0, 0.04, 0.04); if (ry) bx.rotateY(Math.PI / 2); bx.translate(rx * 0.9 * (1 - yy), yy, rz * 0.9 * (1 - yy)); dg.push(bx); } }
    dg.push(new THREE.BoxGeometry(0.3, 0.12, 0.3).translate(0, 1.02, 0), new THREE.BoxGeometry(0.55, 0.22, 0.45).translate(1.05, 0.11, 0));
    this.derricks = new THREE.InstancedMesh(mergeGeometries(dg.map(g0 => { const n0 = g0.index ? g0.toNonIndexed() : g0; if (n0.getAttribute('uv')) n0.deleteAttribute('uv'); return n0; }), false)!, new THREE.MeshStandardMaterial({ color: 0x4e3d2b, roughness: 0.9, metalness: 0 }), 60);
    this.derricks.castShadow = true; this.derricks.count = 0; sc.add(this.derricks);
    this.crystalGlow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 1, visible: false }));

    // névoa de guerra (dentro dos materiais: ver FogOfWar.ts)
    this.drawFog(true);

    const rc = document.createElement('canvas'); rc.width = rc.height = 64;
    const rx = rc.getContext('2d')!; rx.strokeStyle = '#fff'; rx.lineWidth = 5; rx.beginPath(); rx.arc(32, 32, 26, 0, 7); rx.stroke();
    this.texRing = new THREE.CanvasTexture(rc); this.texRing.colorSpace = THREE.SRGBColorSpace;
  }

  private initUi() {
    const w = this.world, me = this.me, o = this.opts;
    const sbRoot = document.getElementById('sidebar')!;
    this.sidebar = new Sidebar(sbRoot, w, me, {
      onItem: k => this.onItem(k),
      onCancel: k => { this.cmd({ c: 'cancel', k }); if (this.placing === k) this.cancelPlacement(); sfx.click(); },
      onNav: (x, y) => this.centerOn(x, y),
      onToggleBox: () => { this.input.boxToggle = !this.input.boxToggle; sfx.click(); return this.input.boxToggle; },
      onSelectAll: () => this.selectArmy(),
      onClear: () => { this.selection = []; this.inspect = null; sfx.click(); },
      onAMove: () => this.toggleAMove(),
      onStop: () => { this.cmd({ c: 'stop', ids: this.selIds() }); sfx.order(); },
      onSell: () => this.sellSelected(),
      onRepair: () => this.repairSelected(),
      onRally: () => this.toggleTgt('rally'),
      onSuper: () => this.toggleTgt('sp'),
      onPatrol: () => this.toggleTgt('patrol'),
      onHold: () => this.holdSelected(),
      onUnload: () => this.unloadSelected(),
      onMenu: () => this.pause(),
    });
    if (this.world.noSuper) sbRoot.querySelector('#sb-sp')?.remove();
    this.hud = new Hud(this.host, () => this.confirmPlacement(), () => this.cancelPlacement(), () => this.upgradeSelected(), () => this.sellSelected(), () => this.repairSelected(), () => this.clearSelection());
    if (o.mission) {
      this.mEl = document.createElement('div'); this.mEl.className = 'mission'; this.host.append(this.mEl);
      setTimeout(() => { this.banner(`MISSÃO ${o.mission!.n}`, 'gold big'); this.banner(o.mission!.title.toUpperCase(), 'gold'); sfx.slam(); }, 350);
      this.renderMission();
    } else if (this.role === 'solo') {
      this.hud.toast(`${FACTIONS[o.faction].name} — destrua o ${FACTIONS[w.teams[1].faction].name}!`, 4000);
      this.hud.toast(`Nível ${DIFFS[o.difficulty].label}: o inimigo ataca quando reunir tropas. Fique atento!`, 5000);
    } else this.hud.toast('Partida online 1x1 — destrua a base do seu amigo!', 4500);
    if (!o.mission) this.hud.toast('Clique numa construção/unidade para evoluir ★ · Atalhos: A atacar, S parar, U evoluir, H base, Espaço alerta', 6500);
  }

  private resize() {
    const r = this.host.getBoundingClientRect();
    this.W = Math.max(2, r.width); this.H = Math.max(2, r.height);
    this.renderer.setSize(this.W, this.H, false);
    this.composer?.setPixelRatio(this.dpr); this.composer?.setSize(this.W, this.H); this.mirror?.resize(this.W * this.dpr, this.H * this.dpr);
    this.cam.aspect = this.W / this.H; this.cam.updateProjectionMatrix();
    this.ov.width = Math.round(this.W * this.dpr); this.ov.height = Math.round(this.H * this.dpr);
    this.octx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  // ---------- câmera ----------
  private applyCam() {
    this.target.x = Math.max(60, Math.min(WORLD_W - 60, this.target.x));
    this.target.z = Math.max(60, Math.min(WORLD_H - 60, this.target.z));
    let d = this.camDist;
    const asp = this.W / Math.max(1, this.H), kf = asp < 1.5 ? Math.min(1.9, Math.sqrt(1.5 / asp)) : 1; // telas estreitas (retrato) afastam a câmera
    d *= kf;
    const sk = Storage.data.shake === false ? 0 : this.shake, jx = sk > 0.01 ? (Math.random() - 0.5) * sk * 9 : 0, jz = sk > 0.01 ? (Math.random() - 0.5) * sk * 9 : 0;
    this.cam.position.set(this.target.x + jx, d * Math.sin(PITCH) + jz * 0.6, this.target.z + d * Math.cos(PITCH) + jz);
    this.cam.lookAt(this.target.x, 0, this.target.z);
    this.cam.updateMatrixWorld();
    const s = Math.max(320, Math.min(900, d * 0.95));
    const sh = this.sun.shadow.camera;
    if (Math.abs(sh.right - s) > 8) { sh.left = -s; sh.right = s; sh.top = s; sh.bottom = -s; sh.near = 10; sh.far = 2400; sh.updateProjectionMatrix(); }
    this.sun.target.position.set(this.target.x, 0, this.target.z);
    this.sun.position.set(this.target.x + this.sunOff.x, this.sunOff.y, this.target.z + this.sunOff.z);
  }
  setDist(d: number) { this.camDist = Math.max(CAMERA.near, Math.min(CAMERA.far, d)); }
  readonly motion = new CameraMotion(this);
  /** Mantém o ponto sob o cursor/dedo no mesmo lugar durante o zoom, como nos RTS de PC. */
  setDistAt(d: number, sx: number, sy: number) {
    this.applyCam();
    const before = this.ground(sx, sy);
    this.setDist(d);
    this.applyCam();
    const after = this.ground(sx, sy);
    if (before && after) { this.target.x += before.x - after.x; this.target.z += before.y - after.y; this.applyCam(); }
  }
  zoomBy(f: number, sx = this.W * 0.5, sy = this.H * 0.5) { this.motion.zoom(f, sx, sy); }
  centerOn(x: number, y: number) { this.motion.travel(x, y + 70); }
  ground(sx: number, sy: number): { x: number; y: number } | null {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.W) * 2 - 1, -(sy / this.H) * 2 + 1), this.cam);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? { x: p.x, y: p.z } : null;
  }
  grabPan(px: number, py: number, nx: number, ny: number) {
    this.applyCam();
    const a = this.ground(px, py), b = this.ground(nx, ny);
    if (!a || !b) return;
    const dx = a.x - b.x, dz = a.y - b.y, now = performance.now();
    this.target.x += dx; this.target.z += dz; this.motion.drag(dx, dz, (now - this.dragAt) / 1000); this.dragAt = now;
  }
  private dragAt = 0;
  endPan() { this.motion.release(performance.now() - this.dragAt);
  }
  private proj(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.cam);
    return { x: (v.x * 0.5 + 0.5) * this.W, y: (-v.y * 0.5 + 0.5) * this.H, ok: v.z < 1 };
  }
  private viewRect() {
    const pts = [[0, 0], [this.W, 0], [0, this.H], [this.W, this.H]].map(([x, y]) => this.ground(x, y)).filter(Boolean) as { x: number; y: number }[];
    if (!pts.length) return { x: 0, y: 0, w: 1, h: 1 };
    const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  private ambOn = false;
  /** deserto e neve: só vento; campo e bosque: vento com pássaros */
  private get windy() { const b = MAPS.find(m => m.id === this.opts.mapId)?.biome ?? 'grass'; return b === 'desert' || b === 'snow'; }
  unlockAudio() { sfx.unlock(); if (!this.over) music.play('battle'); if (!this.ambOn && sfx.bus) { this.ambOn = true; sfx.ambience(true, this.windy); } }

  // ---------- rede ----------
  private setupNet() {
    const net = this.opts.net;
    if (!net || this.role === 'solo') return;
    net.onMsg = (m: NetMsg, from?: string) => {
      if (m.t === 'cmd' && this.role === 'host') {
        // o time é decidido pelo host a partir de quem enviou (o convidado não pode comandar outro time)
        const team = this.world.active.find(t => this.world.slots[t].peerId === from);
        if (team === undefined || this.world.teams[team].out) return;
        const err = this.world.applyCommand(team, m.c);
        if (err) this.world.msg(err, team);
      } else if (m.t === 'snap' && this.role === 'guest') {
        this.world.applySnapshot(m.s);
        if (!this.centered) {
          const base = this.world.entities.find(e => e.team === this.me && e.kind === 'conyard');
          if (base) { const cn = this.world.corner(this.me); this.target.set(base.x + (cn.fx ? -90 : 90), 0, base.y + (cn.fy ? 50 : -50)); this.centered = true; }
        }
      } else if (m.t === 'crystal' && this.role === 'guest') this.world.applyCrystal(m.a);
      else if (m.t === 'bye' && this.role === 'guest') this.opponentLeft();
    };
    // host: um amigo saiu => ele se rende (perde as construções); a partida segue para os demais
    net.onPeer = (peerId, what) => {
      if (what !== 'leave' || this.role !== 'host' || this.over) return;
      const team = this.world.active.find(t => this.world.slots[t].peerId === peerId);
      if (team === undefined) return;
      this.world.surrender(team);
      this.hud.toast(`${TEAM_COLORS[team].name} saiu da partida`, 2600);
    };
    // convidado: a conexão com o host caiu => a partida acabou
    net.onStatus = st => { if (this.role === 'guest' && (st === 'closed' || st === 'error')) this.opponentLeft(); };
    if (this.role === 'host') net.send({ t: 'crystal', a: this.world.crystalSnap() });
  }
  private opponentLeft() {
    if (this.over || this.left) return;
    this.left = true; this.over = true; sfx.win();
    this.hud.showPanel('Conexão encerrada', this.role === 'guest' ? 'O anfitrião saiu da partida.' : 'Seu amigo saiu da partida. Você vence por abandono!', [{ label: '⟲ Menu principal', fn: () => this.exit() }]);
  }
  private cmd(c: Cmd) {
    if (this.role === 'guest') { this.opts.net?.send({ t: 'cmd', c }); return; }
    const err = this.world.applyCommand(0, c);
    if (err) { this.hud.toast(err, 1800); sfx.error(); if (/Créditos/.test(err)) voice.say('funds'); }
  }
  private selIds(): number[] { return this.selection.filter(e => e.alive && e.team === this.me).map(e => e.id); }
  private movers(): Entity[] { return this.selection.filter(e => e.alive && !e.building && e.team === this.me); }

  // ---------- construção / UI ----------
  private onItem(kind: Kind) {
    const w = this.world, d = DEFS[kind];
    sfx.unlock();
    if (d.line) {
      if (this.wallMode && this.lineKind === kind) { this.endWallMode(); return; }
      if (!w.canBuild(this.me, kind)) { this.hud.toast('Requisito não atendido', 1800); sfx.error(); return; }
      this.cancelPlacement(); this.tgt = null; this.amove = false; this.sidebar.setAMove(false); this.sidebar.setMode(false, false);
      this.lineKind = kind; this.wallMode = true; this.wallBar.classList.remove('hidden'); sfx.click();
      this.wallBar.innerHTML = `${LINE_ICON[kind] ?? '🧱'} ${tr('Construção em linha: arraste o dedo para desenhar')} · <b>✖ ${tr('Sair')}</b>`;
      this.hud.toast(`${tr(d.name)}: ${d.cost} ${tr('por trecho')}. ${tr('Arraste para desenhar; toque para um trecho só.')}`, 3200);
      return;
    }
    if (d.building) {
      const head = w.teams[this.me].queues.structure[0];
      if (head && head.kind === kind && head.progress >= 1) { this.beginPlacement(kind); return; }
    }
    const err = w.prodError(this.me, kind);
    if (err) { this.hud.toast(err, 1800); sfx.error(); if (/Créditos/.test(err)) voice.say('funds'); else if (/Aeródromo lotado/.test(err)) voice.say('airfull'); return; }
    this.cmd({ c: 'prod', k: kind }); sfx.click();
  }
  private beginPlacement(kind: Kind) {
    const spot = this.world.findPlacement(this.me, kind);
    if (!spot) { this.hud.toast('Sem espaço disponível perto da base', 2000); sfx.error(); return; }
    this.placing = kind; this.ghostT = { x: spot.x, y: spot.y };
    const px = (spot.x + DEFS[kind].w / 2) * TILE, py = (spot.y + DEFS[kind].h / 2) * TILE;
    const p = this.proj(px, 0, py);
    if (!p.ok || p.x < 0 || p.y < 0 || p.x > this.W || p.y > this.H) this.centerOn(px, py);
    this.hud.toast('Toque no mapa para mover; toque no prédio (ou ✔) para construir', 3000);
  }
  private cancelPlacement() { this.placing = null; this.hud.hidePlacement(); this.dropGhost(); }
  private dropGhost() { if (this.ghost) { this.scene.remove(this.ghost); dispose(this.ghost); this.ghost = null; this.ghostKind = null; } }
  private placeValid(): boolean {
    if (!this.placing) return false;
    const d = DEFS[this.placing], { x, y } = this.ghostT;
    for (let j = y; j < y + d.h; j++) for (let i = x; i < x + d.w; i++) {
      if (i < 0 || j < 0 || i >= MAP_W || j >= MAP_H || !this.world.explored[j * MAP_W + i]) return false;
    }
    return this.world.canPlace(this.me, this.placing, x, y, 0);
  }
  private confirmPlacement() {
    if (!this.placing) return;
    if (!this.placeValid()) { this.hud.toast('Local inválido: perto da base e em terreno livre', 1800); sfx.error(); return; }
    this.cmd({ c: 'place', k: this.placing, x: this.ghostT.x, y: this.ghostT.y });
    sfx.place(); this.cancelPlacement();
  }
  private setGhost(wx: number, wy: number) {
    if (!this.placing) return;
    const d = DEFS[this.placing];
    this.ghostT = { x: Math.round(wx / TILE - d.w / 2), y: Math.round(wy / TILE - d.h / 2) };
  }

  private canSee = (e: Entity) => this.world.isVisible(e);

  /** Seleção por raio 3D (modelos) com apoio do ponto no chão (unidades pequenas). */
  private pick(sx: number, sy: number): Entity | null {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.W) * 2 - 1, -(sy / this.H) * 2 + 1), this.cam);
    const objs: THREE.Object3D[] = [];
    for (const [id, r] of this.ents) if (r.g.visible) { r.g.userData.eid = id; objs.push(r.g); }
    const hits = this.ray.intersectObjects(objs, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && o.userData.eid === undefined) o = o.parent;
      if (o) { const e = this.world.entities.find(x => x.id === o!.userData.eid && x.alive); if (e) return e; }
    }
    const g = this.ground(sx, sy);
    return g ? this.world.entityAt(g.x, g.y, this.canSee) : null;
  }

  // ---------- entrada ----------
  onHover(sx: number, sy: number, cx: number, cy: number) {
    this.hoverG = this.tgt ? this.ground(sx, sy) : null; this.hover = null;
    if (this.placing) { const g = this.ground(sx, sy); if (g) this.setGhost(g.x, g.y); tooltip.hide(); this.cursor('normal'); return; }
    const e = this.pick(sx, sy); this.hover = e ?? null; this.cursor(this.cursorFor(e ?? null));
    if (!e) { tooltip.hide(); return; }
    const mine = e.team === this.me;
    const stars = '★'.repeat(e.tech) + '<u>' + '★'.repeat(MAX_TECH - e.tech) + '</u>';
    const rank = !e.building && e.vet > 1 ? `<span class="tv">${VET_NAMES[e.vet - 1]}</span>` : '';
    tooltip.show(`<div class="tn ${mine ? 'ally' : 'foe'}">${e.def.name}</div>
      <div class="ts"><span>${mine ? 'Aliado' : 'Inimigo'} · ${FACTIONS[e.faction].name}</span><b class="stars">${stars}</b></div>
      <div class="ts"><span>Vida</span><b>${Math.ceil(e.hp)}/${e.maxHp}</b></div>${rank}${!e.building && mine ? `<div class="ts"><span>Abates</span><b>${e.kills}</b></div>` : ''}`, cx, cy);
  }
  onLeave() { tooltip.hide(); this.hover = null; }
  private hover: Entity | null = null;
  private curName: CursorName | null = null;
  private cursor(n: CursorName) { if (n !== this.curName) { this.curName = n; this.host.style.cursor = CURSORS[n]; } }
  /** o ponteiro mostra o efeito do clique direito: mover, atacar, embarcar ou "não alcança" */
  private cursorFor(e: Entity | null): CursorName {
    if (this.tgt === 'sp') return 'target'; if (this.amove) return 'attack'; if (this.tgt) return 'move';
    const ms = this.movers(); if (!ms.length) return e && e.team === this.me ? 'select' : 'normal';
    if (!e) return 'move';
    if (this.world.isEnemy(this.me, e.team)) return ms.some(u => (u.def.damage > 0 && this.world.canHit(u, e)) || (u.kind === 'engineer' && e.building)) ? 'attack' : 'noattack';
    return e.kind === 'apc' && ms.some(u => u.def.category === 'infantry') ? 'board' : 'select';
  }
  /** Shift encadeia ordens no mouse */
  private get chain() { return this.input.keys.has('shift'); }
  private mark(x: number, y: number, atk = false) { this.marks.push({ x, y, t: 0, atk }); }

  onTap(sx: number, sy: number, touch: boolean) {
    tooltip.hide();
    const g = this.ground(sx, sy);
    if (!g) return;
    if (this.wallMode) { this.cmd({ c: 'wall', pts: [[Math.floor(g.x / TILE), Math.floor(g.y / TILE)]], k: this.lineKind }); sfx.click(); return; }
    if (this.placing) {
      const d = DEFS[this.placing];
      const inside = g.x >= this.ghostT.x * TILE && g.x <= (this.ghostT.x + d.w) * TILE && g.y >= this.ghostT.y * TILE && g.y <= (this.ghostT.y + d.h) * TILE;
      this.setGhost(g.x, g.y);
      if (!touch || inside) this.confirmPlacement();
      return;
    }
    if (this.tgt) {
      const m = this.tgt; this.tgt = null; this.sidebar.setMode(false, false);
      if (m === 'patrol') { const ids = this.movers().filter(u => u.def.damage > 0).map(u => u.id); if (ids.length) { this.cmd({ c: 'patrol', ids, x: g.x, y: g.y }); sfx.order(); this.hud.toast('Patrulhando: as tropas vão e voltam atacando', 1600); } this.marks.push({ x: g.x, y: g.y, t: 0 }); return; }
      this.cmd(m === 'sp' ? { c: 'sp', x: g.x, y: g.y } : { c: 'rally', x: g.x, y: g.y });
      this.marks.push({ x: g.x, y: g.y, t: 0 }); sfx.order();
      if (m === 'sp') { haptic(true); voice.say('splaunch'); Achievements.unlock('super'); this.shake = Math.min(3.4, this.shake + 0.6); this.banner(FACTIONS[this.world.teams[this.me].faction].power === 'pulse' ? '✈ BOMBARDEIO AÉREO' : '💥 BARRAGEM DE ARTILHARIA', 'gold big'); sfx.slam(); }
      return;
    }
    const hit = this.pick(sx, sy);
    const movers = this.movers();
    if (this.amove && movers.length) {
      this.cmd({ c: 'amove', ids: movers.map(m => m.id), x: g.x, y: g.y, q: this.chain || undefined }); this.mark(g.x, g.y, true);
      if (!this.chain) { this.amove = false; this.sidebar.setAMove(false); } sfx.order(); return;
    }
    if (hit && hit.team === this.me && hit.kind === 'apc' && movers.some(m => m.def.category === 'infantry')) {
      this.cmd({ c: 'board', ids: movers.filter(m => m.def.category === 'infantry').map(m => m.id), t: hit.id }); sfx.order(); this.marks.push({ x: hit.x, y: hit.y, t: 0 }); return;
    }
    if (hit && hit.team === this.me) {
      const now = performance.now();
      this.inspect = null;
      if (!touch && this.input.keys.has('shift') && !hit.building) {
        // Shift+clique: adiciona ou tira a unidade da seleção
        const has = this.selection.includes(hit);
        this.selection = has ? this.selection.filter(x => x !== hit) : [...this.selection.filter(x => !x.building), hit];
        sfx.select(); this.lastTap = { t: now, id: hit.id }; return;
      }
      if (!hit.building && this.lastTap.id === hit.id && now - this.lastTap.t < 380) {
        this.selection = this.world.units(this.me).filter(u => u.kind === hit.kind && this.onScreen(u.x, u.y));
        this.hud.toast(`${this.selection.length}× ${hit.def.name}`, 1200);
      } else if (this.selection.length === 1 && this.selection[0] === hit) {
        // tocar de novo na unidade (ou construção) já marcada desmarca
        this.clearSelection(); this.lastTap = { t: now, id: -1 }; return;
      } else this.selection = [hit];
      this.lastTap = { t: now, id: hit.id };
      sfx.select(); this.ack('sel'); this.runner?.note('select'); return;
    }
    if (!touch && !hit && movers.length) {
      // mouse: clique esquerdo no chão desmarca; mover/atacar é com o botão direito
      this.clearSelection();
      if (!this.hintDesel) { this.hintDesel = true; this.hud.toast('Clique direito para mover ou atacar · clique esquerdo no chão desmarca', 3200); }
      return;
    }
    if (movers.length) {
      if (hit && this.world.isEnemy(this.me, hit.team)) { this.cmd({ c: 'atk', ids: movers.map(m => m.id), t: hit.id }); this.mark(hit.x, hit.y, true); }
      else { this.cmd({ c: 'move', ids: movers.map(m => m.id), x: g.x, y: g.y }); this.marks.push({ x: g.x, y: g.y, t: 0 }); }
      sfx.order(); this.ack(hit && this.world.isEnemy(this.me, hit.team) ? 'atk' : 'move'); this.runner?.note(hit && this.world.isEnemy(this.me, hit.team) ? 'attack' : 'move');
    } else if (hit) { this.inspect = hit; this.selection = []; sfx.select(); }
    else { this.selection = []; this.inspect = null; }
  }

  onRight(sx: number, sy: number) {
    if (this.wallMode) { this.endWallMode(); return; }
    if (this.tgt) { this.tgt = null; this.sidebar.setMode(false, false); return; }
    if (this.placing) { this.cancelPlacement(); return; }
    if (this.amove) { this.amove = false; this.sidebar.setAMove(false); return; }
    const movers = this.movers();
    if (!movers.length) return;
    const g = this.ground(sx, sy); if (!g) return;
    const hit = this.pick(sx, sy), ids = movers.map(m => m.id);
    if (hit && hit.team === this.me && hit.kind === 'apc' && movers.some(m => m.def.category === 'infantry')) this.cmd({ c: 'board', ids: movers.filter(m => m.def.category === 'infantry').map(m => m.id), t: hit.id });
    else if (hit && this.world.isEnemy(this.me, hit.team)) this.cmd({ c: 'atk', ids, t: hit.id }); else this.cmd({ c: 'move', ids, x: g.x, y: g.y, q: this.chain || undefined });
    this.mark(g.x, g.y, !!hit && this.world.isEnemy(this.me, hit.team));
    sfx.order(); this.ack(hit && this.world.isEnemy(this.me, hit.team) ? 'atk' : 'move'); this.runner?.note(hit && this.world.isEnemy(this.me, hit.team) ? 'attack' : 'move');
  }

  onBox(x0: number, y0: number, x1: number, y1: number) {
    const minx = Math.min(x0, x1), maxx = Math.max(x0, x1), miny = Math.min(y0, y1), maxy = Math.max(y0, y1);
    const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 <= b1 && a1 >= b0;
    const own = this.world.entities.filter(e => {
      if (!e.alive || e.team !== this.me) return false;
      if (e.building) {
        // Construções ocupam vários tiles: selecionar pelo centro fazia a caixa parecer inconsistente.
        const ps = [
          this.proj(e.tx * TILE, 0, e.ty * TILE),
          this.proj((e.tx + e.def.w) * TILE, 0, e.ty * TILE),
          this.proj((e.tx + e.def.w) * TILE, 0, (e.ty + e.def.h) * TILE),
          this.proj(e.tx * TILE, 0, (e.ty + e.def.h) * TILE),
        ];
        const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
        return ps.some(p => p.ok) && overlaps(Math.min(...xs), Math.max(...xs), minx, maxx) && overlaps(Math.min(...ys), Math.max(...ys), miny, maxy);
      }
      const p = this.proj(e.x, 8, e.y), rr = Math.max(8, e.radius * 0.35);
      return p.ok && overlaps(p.x - rr, p.x + rr, minx, maxx) && overlaps(p.y - rr, p.y + rr, miny, maxy);
    });
    const units = own.filter(e => !e.building);
    this.selection = units.length ? units : own.filter(e => e.building);
    this.inspect = null;
    if (this.selection.length) { sfx.select(); this.ack('sel'); this.runner?.note('select'); }
  }

  endWallMode() { this.wallMode = false; this.wallPts = []; this.wallBar.classList.add('hidden'); }
  /** linha de casas entre dois pontos, sem buracos na diagonal (cada passo anda só em X ou só em Y) */
  private wallLine(sx0: number, sy0: number, sx1: number, sy1: number): [number, number][] {
    const a = this.ground(sx0, sy0), b = this.ground(sx1, sy1); if (!a || !b) return [];
    let x = Math.floor(a.x / TILE), y = Math.floor(a.y / TILE);
    const x1 = Math.floor(b.x / TILE), y1 = Math.floor(b.y / TILE), dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), sxs = x < x1 ? 1 : -1, sys = y < y1 ? 1 : -1;
    const out: [number, number][] = [[x, y]]; let err = dx - dy;
    while ((x !== x1 || y !== y1) && out.length < 40) {
      if (2 * err > -dy && (x !== x1)) { err -= dy; x += sxs; } else { err += dx; y += sys; }
      out.push([x, y]);
    }
    return out;
  }
  onWallDrag(sx0: number, sy0: number, sx1: number, sy1: number) { this.wallPts = this.wallLine(sx0, sy0, sx1, sy1); }
  onWallEnd() {
    const pts = this.wallPts; this.wallPts = [];
    if (pts.length) { this.cmd({ c: 'wall', pts, k: this.lineKind }); sfx.click(); this.runner?.note('build'); if (this.lineKind === 'wall' && this.world.entities.filter(e => e.team === this.me && e.alive && e.kind === 'wall').length >= 30) Achievements.unlock('wall'); }
  }
  /** prévia: verde = será erguido, vermelho = bloqueado ou sem dinheiro */
  private wallPreview(): boolean[] {
    const w = this.world, me = this.me, own = w.buildings(me), ok: boolean[] = [];
    let money = w.teams[me].credits; const near: [number, number][] = [];
    for (const [tx, ty] of this.wallPts) {
      const explored = tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && w.explored[ty * MAP_W + tx];
      const close = own.some(b => Math.max(b.tx - (tx + 1), tx - (b.tx + b.def.w), 0) <= 6 && Math.max(b.ty - (ty + 1), ty - (b.ty + b.def.h), 0) <= 6) || near.some(([x, y]) => Math.max(Math.abs(x - tx), Math.abs(y - ty)) <= 7);
      const k = this.lineKind, v = !!explored && close && w.wallTileFree(tx, ty, k) && money >= DEFS[k].cost && w.canBuild(me, k);
      if (v) { money -= DEFS[k].cost; near.push([tx, ty]); }
      ok.push(v);
    }
    return ok;
  }
  /** resposta falada da tropa selecionada */
  private ack(kind: 'sel' | 'move' | 'atk') {
    const u = this.selection.find(e => e.alive && !e.building && e.team === this.me); if (!u) return;
    const who = { faction: u.faction, cat: u.def.category };
    if (kind !== 'sel') { voice.say(kind, who); return; }
    voice.say(u.def.category === 'infantry' ? 'selInf' : u.def.category === 'air' ? 'selAir' : 'selVeh', who);
  }
  private clearSelection() { this.selection = []; this.inspect = null; sfx.click(); }

  private onScreen(x: number, y: number) { const p = this.proj(x, 0, y); return p.ok && p.x > 0 && p.y > 0 && p.x < this.W && p.y < this.H; }

  onKey(k: string, e: KeyboardEvent) {
    if (this.over) return;
    if (/^[1-9]$/.test(k)) {
      const i = Number(k) - 1;
      if (e.ctrlKey || e.metaKey) { this.groups[i] = this.selection.filter(x => x.alive && x.team === this.me); this.hud.toast(`Grupo ${k}: ${this.groups[i].length} selecionado(s)`, 1200); e.preventDefault(); return; }
      const grp = (this.groups[i] ?? []).filter(x => x.alive);
      if (grp.length) {
        this.selection = grp; this.inspect = null; sfx.select();
        const now = performance.now();
        if (this.lastGroupKey.k === k && now - this.lastGroupKey.t < 400) this.centerOn(grp[0].x, grp[0].y);
        this.lastGroupKey = { k, t: now };
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) { if (k === 'a') { e.preventDefault(); this.selectArmy(); } return; }
    if (k === 'a') this.sidebar.setAMove(this.toggleAMove());
    else if (k === 's') { this.cmd({ c: 'stop', ids: this.selIds() }); sfx.order(); }
    else if (k === 'u') this.upgradeSelected();
    else if (k === 'delete' || k === 'backspace') this.sellSelected();
    else if (k === 'r') this.repairSelected();
    else if (k === 'p') this.sidebar.setMode(false, false, this.toggleTgt('patrol'));
    else if (k === 'g') this.holdSelected();
    else if (k === 'l') this.unloadSelected();
    else if (k === 'e') this.selectSameType();
    else if (k === 'q') this.sidebar.setMode(false, this.toggleTgt('sp'));
    else if (k === 'h') { const b = this.world.entities.find(x => x.team === this.me && x.kind === 'conyard' && x.alive); if (b) this.centerOn(b.x, b.y); }
    else if (k === ' ') { const a = this.world.lastAlert[this.me]; if (a) this.centerOn(a.x, a.y); e.preventDefault(); }
    else if (k === 'escape') { this.endWallMode(); this.tgt = null; this.sidebar.setMode(false, false); this.cancelPlacement(); this.amove = false; this.sidebar.setAMove(false); this.selection = []; this.inspect = null; }
  }

  private toggleTgt(m: 'rally' | 'sp' | 'patrol'): boolean {
    sfx.click();
    if (this.tgt === m) { this.tgt = null; this.sidebar.setMode(false, false); return false; }
    if (m === 'sp') {
      const t = this.world.teams[this.me];
      if (!this.world.hasBuilding(this.me, 'radar')) { this.hud.toast('O apoio de fogo requer uma Central de Radar', 2200); sfx.error(); this.sidebar.setMode(false, false); return false; }
      if (t.sp > 0) { this.hud.toast(`Apoio de fogo recarregando: ${Math.ceil(t.sp)}s`, 1800); sfx.error(); this.sidebar.setMode(false, false); return false; }
      this.hud.toast(FACTIONS[t.faction].power === 'pulse' ? 'Toque no alvo do Bombardeio Aéreo' : 'Toque no alvo da Barragem de Artilharia', 2400);
    } else if (m === 'patrol') {
      if (!this.movers().some(u => u.def.damage > 0)) { this.hud.toast('Selecione tropas armadas para patrulhar', 2000); sfx.error(); this.sidebar.setMode(false, false); return false; }
      this.hud.toast('Toque no destino: a patrulha vai e volta atacando', 2400);
    } else this.hud.toast('Toque no mapa: ponto de reunião das novas tropas', 2400);
    this.tgt = m; this.amove = false; this.sidebar.setAMove(false);
    this.sidebar.setMode(m === 'rally', m === 'sp', m === 'patrol');
    return true;
  }
  private holdSelected() {
    const ids = this.movers().filter(u => u.def.damage > 0).map(u => u.id);
    if (!ids.length) { this.hud.toast('Selecione tropas armadas', 1600); sfx.error(); return; }
    this.cmd({ c: 'hold', ids }); sfx.order(); this.hud.toast('Guardando posição: só atiram no que chega perto', 1800);
  }
  private unloadSelected() {
    const ids = this.movers().filter(u => u.kind === 'apc').map(u => u.id);
    if (!ids.length) { this.hud.toast('Selecione um Transporte Blindado', 1800); sfx.error(); return; }
    this.cmd({ c: 'unload', ids }); sfx.order();
  }
  private selectSameType() {
    const f = this.selection.find(e => e.alive && !e.building && e.team === this.me);
    if (!f) { sfx.error(); return; }
    this.selection = this.world.units(this.me).filter(u => u.kind === f.kind && this.onScreen(u.x, u.y));
    sfx.select(); this.hud.toast(`${this.selection.length}× ${f.def.name}`, 1200);
  }
  private repairSelected() {
    const bs = this.selection.filter(e => e.alive && e.building && e.team === this.me);
    if (!bs.length) { this.hud.toast('Selecione uma construção para reparar', 2000); sfx.error(); return; }
    this.cmd({ c: 'rep', ids: bs.map(b => b.id) }); sfx.repair();
  }

  private toggleAMove(): boolean {
    this.amove = !this.amove; sfx.click();
    if (this.amove) this.hud.toast('Toque no destino: as tropas atacam tudo pelo caminho', 2200);
    return this.amove;
  }

  private sellSelected() {
    const bs = this.selection.filter(e => e.alive && e.building && e.kind !== 'conyard' && e.team === this.me);
    if (!bs.length) { this.hud.toast('Selecione uma construção (exceto o Centro de Comando)', 2000); sfx.error(); return; }
    const total = bs.reduce((s, b) => s + Math.floor(b.def.cost * 0.5 * (1 + 0.5 * (b.tech - 1))), 0);
    this.cmd({ c: 'sell', ids: bs.map(b => b.id) });
    this.selection = this.selection.filter(e => !bs.includes(e));
    this.hud.toast(`Vendido: +${total} créditos`, 1800); sfx.sell();
  }
  private upgradable(): Entity[] {
    const lab = this.world.hasBuilding(this.me, 'lab');
    const seen = new Set<string>(); // uma por tipo: a evolução vale para todos do mesmo tipo
    return this.selection.filter(e => {
      if (!e.alive || e.team !== this.me || e.tech >= MAX_TECH || (e.tech >= 2 && !lab)) return false;
      const k = e.kind + e.tech; if (seen.has(k)) return false; seen.add(k); return true;
    });
  }
  private upgradeSelected() {
    const list = this.upgradable();
    if (!list.length) { if (this.selection.length) { this.hud.toast(this.selection.some(e => e.tech === 2) ? 'O Nível 3 requer um Laboratório Tecnológico' : 'Nível máximo', 2200); sfx.error(); } return; }
    let budget = this.world.teams[this.me].credits; const ids: number[] = [];
    for (const e of list) { const c = this.world.upgradeCost(e); if (budget >= c) { budget -= c; ids.push(e.id); } }
    if (!ids.length) { this.hud.toast('Créditos insuficientes', 1800); sfx.error(); return; }
    this.cmd({ c: 'up', ids }); sfx.upgrade(); this.runner?.note('upgrade');
    this.hud.toast('Evolução aplicada a todos do mesmo tipo', 1800);
  }
  private selectArmy() {
    const army = this.world.units(this.me).filter(u => COMBAT.includes(u.kind));
    this.selection = army; this.inspect = null; sfx.unlock();
    if (army.length) { sfx.select(); this.hud.toast(`${army.length} unidades de combate selecionadas`, 1500); }
    else { sfx.error(); this.hud.toast('Nenhuma tropa de combate', 1500); }
  }

  private refreshInfo() {
    const w = this.world;
    const sel = this.selection.filter(e => e.alive);
    const n = sel.length + (this.inspect && !sel.length ? 1 : 0);
    if (n !== this.deselN) { this.deselN = n; this.deselBtn.classList.add('hidden'); // desmarcar fica no ✖ do cartão da seleção
 this.deselBtn.textContent = `✖ Desmarcar${sel.length > 1 ? ` (${sel.length})` : ''}`; }
    if (this.inspect && !this.inspect.alive) this.inspect = null;
    { const mine = sel.filter(e => e.team === this.me), ck = mine.map(e => e.kind).join();
      if (ck !== this.ctxKey) { this.ctxKey = ck; this.sidebar.setContext({ units: mine.filter(e => !e.building).length, buildings: mine.filter(e => e.building).length, producer: mine.some(e => e.kind === 'barracks' || e.kind === 'factory' || e.kind === 'helipad' || e.kind === 'conyard'), transport: mine.some(e => e.kind === 'apc') }); } }
    const orderName = (e: Entity) => {
      if (e.building) return e.order.t === 'idle' ? 'Operacional' : 'Em produção';
      switch (e.order.t) {
        case 'move': return 'Movendo';
        case 'amove': return 'Atacando-movendo';
        case 'attack': return 'Atacando';
        case 'patrol': return 'Patrulhando';
        case 'hold': return 'Guardando posição';
        case 'capture': return 'Capturando';
        case 'board': return 'Embarcando';
        default: return '';
      }
    };
    const groups = new Map<string, { name: string; count: number; order: string }>();
    for (const e of sel.filter(x => x.team === this.me)) {
      const key = e.kind, g = groups.get(key) ?? { name: e.def.name, count: 0, order: '' };
      g.count++;
      if (!g.order) g.order = orderName(e);
      groups.set(key, g);
    }
    this.sidebar.setSelectionSummary([...groups.values()]);
    if (!sel.length && !this.inspect) { this.hud.setInfo(null); return; }
    if (this.inspect && !sel.length) {
      const e = this.inspect;
      this.hud.setInfo({ title: e.def.name, stars: e.tech, maxStars: MAX_TECH, rank: !e.building && e.vet > 1 ? VET_NAMES[e.vet - 1] : '', hp: e.hp, maxHp: e.maxHp, sub: 'Inimigo', upLabel: '', canUp: false, upNote: '', canSell: false, enemy: true });
      return;
    }
    const lab = w.hasBuilding(this.me, 'lab'), cr = w.teams[this.me].credits;
    const ups = this.upgradable(), total = ups.reduce((s, e) => s + w.upgradeCost(e), 0);
    const canSell = sel.some(e => e.building && e.kind !== 'conyard');
    if (sel.length === 1) {
      const e = sel[0], max = e.tech >= MAX_TECH, needLab = e.tech === 2 && !lab, cost = w.upgradeCost(e);
      this.hud.setInfo({
        title: e.def.name, stars: e.tech, maxStars: MAX_TECH, rank: !e.building ? VET_NAMES[e.vet - 1] : '', hp: e.hp, maxHp: e.maxHp,
        sub: !e.building ? `${e.kills} abates` : '',
        upLabel: max ? 'Nível máximo' : `Evoluir para nível ${e.tech + 1} por ${cost}`,
        canUp: !max && !needLab && cr >= cost, upNote: needLab ? 'Nível 3 exige Centro de Pesquisa' : !e.building && !max && e.vet < 3 ? 'Mais abates = promoção automática' : '',
        canSell, enemy: false,
      });
    } else {
      const hp = sel.reduce((s, e) => s + e.hp, 0), mhp = sel.reduce((s, e) => s + e.maxHp, 0);
      this.hud.setInfo({
        title: `${sel.length} unidades`, stars: 0, maxStars: 0, rank: '', hp, maxHp: mhp, sub: '',
        upLabel: ups.length ? `Evoluir ${ups.length} ${ups.length > 1 ? 'tipos' : 'tipo'} por ${total}` : 'Nada a evoluir', canUp: ups.length > 0 && cr >= Math.min(...ups.map(e => w.upgradeCost(e))),
        upNote: '', canSell, enemy: false,
      });
    }
  }

  private renderMission() {
    const r = this.runner, m = this.opts.mission;
    if (!r || !m || !this.mEl) return;
    const c = r.c, cur = r.current(), rows = m.objectives.map(o => {
      const done = c.done.has(o.id), active = !done && (!m.sequential || cur === o);
      if (m.sequential && !done && !active) return '';
      const pr = !done && o.prog ? ` <em>${o.prog(c)}</em>` : '';
      return `<li class="${done ? 'ok' : active ? 'cur' : ''}"><i>${done ? '✔' : '◻'}</i><span>${o.text}${pr}</span></li>`;
    }).join('');
    const tm = m.timer?.(c);
    const html = `<div class="mh"><b>Missão ${m.n}</b> · ${m.title}</div>${tm ? `<div class="mtm">⏱ ${tm}</div>` : ''}<ul>${rows}</ul>${m.sequential && cur?.tip ? `<div class="mtip">💡 ${cur.tip}</div>` : ''}`;
    if (html !== this.mEl.dataset.h) { this.mEl.innerHTML = html; this.mEl.dataset.h = html; }
    if (c.done.size > this.lastDone) { if (this.lastDone > 0 || c.done.size > 0) { const last = [...c.done].pop(); const o = m.objectives.find(x => x.id === last); if (o) { this.banner('✔ ' + o.text, 'ok'); sfx.objective(); } } }
    this.lastDone = c.done.size;
    this.sidebar.highlight(m.sequential ? cur?.hl ?? null : null);
  }

  // ---------- pausa / fim ----------
  /** chamado pelo app nativo (botão Voltar, app em segundo plano) */
  get isPaused() { return this.paused; }
  pauseFromOS() { if (!this.paused && !this.over) this.pause(); }
  togglePause() { if (this.over) return; if (this.paused) { this.paused = false; this.hud.hidePanel(); } else this.pause(); }
  // ---------- partida salva (Edição Completa) ----------
  private saveId = '';
  private autoT = 0;
  private saveKey() { return this.opts.resume && !this.opts.resume.auto ? this.opts.resume.id : `s${Date.now().toString(36)}`; }
  private snapshot(auto: boolean): SavedGame {
    const o = this.opts, r = this.runner, base = { difficulty: o.difficulty, faction: o.faction, enemyFaction: o.enemyFaction, mapId: o.mapId, credits: o.credits, noSuper: o.noSuper, noFog: o.noFog, slots: o.slots, mapSize: o.mapSize, full: o.full };
    return { v: 1, id: auto ? 'auto' : (this.saveId ||= this.saveKey()), auto, when: Date.now(), ...describe(base, o.mission), secs: this.world.time, base, mission: o.mission?.id, world: this.world.save(), run: r?.state === 'run' ? { t: r.c.t, ev: [...r.c.ev], done: [...r.c.done], flags: { ...r.c.flags } } : undefined, cam: { x: Math.round(this.target.x), z: Math.round(this.target.z), dist: Math.round(this.camDist) } };
  }
  private async saveMatch() {
    if (!License.full) {
      this.hud.showPanel('Salvar partida', 'Guardar a batalha e continuar depois faz parte da Edição Completa.', [
        { label: 'Voltar ao jogo', fn: () => { this.paused = false; this.hud.hidePanel(); } },
        ...(canSell() ? [{ label: 'Conhecer a Edição Completa', fn: () => openSite() }] : []),
      ]); return;
    }
    const ok = await SaveGames.put(this.snapshot(false));
    this.hud.showPanel(ok ? 'Partida salva' : 'Não deu para salvar', ok ? 'Para continuar outro dia, abra Partidas salvas na tela inicial.' : 'O aparelho está sem espaço para guardar a partida. Apague uma das partidas salvas e tente de novo.', [
      { label: 'Continuar jogando', fn: () => { this.paused = false; this.hud.hidePanel(); } },
      { label: 'Sair da partida', cls: 'danger', fn: () => this.exit() },
    ]);
  }
  private pause() {
    tooltip.hide();
    if (this.role === 'solo') this.paused = true;
    this.hud.showPanel(this.role === 'solo' ? 'Pausado' : 'Menu', this.role === 'solo' ? 'A partida está em pausa.' : 'A partida online continua em andamento.', [
      { label: '▶ Continuar', fn: () => { this.paused = false; this.hud.hidePanel(); } },
      ...(this.role === 'solo' && !DEMO ? [{ label: 'Salvar partida', fn: () => void this.saveMatch() }] : []),
      { label: '⚙ Opções', fn: () => this.options() },
      { label: '⟲ Sair da partida', cls: 'danger', fn: () => this.exit() },
    ]);
  }
  /** opções dentro da partida: cada botão alterna o valor e redesenha o painel */
  private options() {
    const s = Storage.data, save = () => { Storage.save(); this.options(); };
    const SP: [number, string][] = [[0.75, 'Lenta'], [1, 'Normal'], [1.35, 'Rápida'], [1.7, 'Muito rápida']];
    const HB: Record<string, string> = { hurt: 'Só danificados', always: 'Sempre', sel: 'Só seleção' };
    const cur = SP.find(x => x[0] === (s.gameSpeed || 1)) ?? SP[1];
    const btns: { label: string; cls?: string; fn: () => void }[] = [];
    if (this.role === 'solo') btns.push({ label: `⏱ Velocidade: ${cur[1]}`, fn: () => { s.gameSpeed = SP[(SP.indexOf(cur) + 1) % SP.length][0]; save(); } });
    btns.push(
      { label: `❤ Barras de vida: ${HB[s.hpBars] ?? HB.hurt}`, fn: () => { s.hpBars = s.hpBars === 'hurt' ? 'always' : s.hpBars === 'always' ? 'sel' : 'hurt'; save(); } },
      { label: `🧩 Modelos detalhados (teste): ${s.detailModels === false ? 'Desligados' : 'Ligados'} (vale para novas unidades)`, fn: () => { s.detailModels = s.detailModels === false; save(); } },
      { label: `🎙 Locutor e vozes: ${s.voice === false ? 'Desligado' : 'Ligado'}`, fn: () => { s.voice = s.voice === false; save(); } },
      { label: `💥 Tremor de tela: ${s.shake === false ? 'Desligado' : 'Ligado'}`, fn: () => { s.shake = s.shake === false; save(); } },
      { label: `🌅 Hora do dia: ${s.dusk ? 'Entardecer' : 'Dia'}`, fn: () => { s.dusk = !s.dusk; this.applyDusk(); save(); } },
      { label: `🔊 Som: ${s.muted ? 'Mudo' : 'Ligado'}`, fn: () => { s.muted = !s.muted; sfx.setMuted(s.muted); music.setVolume(s.muted ? 0 : s.musicVolume); save(); } },
      { label: `🖥 Gráficos: ${{ auto: 'Automático', low: 'Baixo', med: 'Médio', high: 'Alto' }[s.quality]} (vale na próxima partida)`, fn: () => { const Q = ['auto', 'low', 'med', 'high'] as const; s.quality = Q[(Q.indexOf(s.quality) + 1) % Q.length]; save(); } },
      { label: '◀ Voltar', fn: () => this.pause() },
    );
    this.hud.showPanel('Opções', 'Ajustes valem imediatamente, exceto os gráficos.<br><small>Atalhos: P patrulha · G guardar · L descer · E selecionar iguais · Q poder · R reparar · Ctrl+1–9 grupos</small>', btns);
  }
  private exit() {
    // sair no meio de uma partida online conta como derrota
    if (this.role !== 'solo' && !this.over) this.score('online', this.opts.mid ?? '', false, 0, 0);
    this.opts.onExit();
  }
  /** manda o resultado ao ranking; devolve a linha "+20 pontos no ranking" (vazia quando não há perfil) */
  private score(kind: 'skirmish' | 'mission' | 'online', ref: string, won: boolean, stars: number, best: number): string {
    const secs = this.world.time, pts = Rank.award(kind, ref, won, stars, best, secs);
    Rank.add({ kind, ref, won, stars, secs, kills: this.world.teams[this.me].kills });
    return pts ? `<br><b>+${pts} pontos no ranking</b>` : '';
  }
  private finish() {
    this.over = true;
    if (this.role === 'solo' && License.full) void SaveGames.remove('auto'); // a partida acabou: nada para retomar
    const win = this.world.winner !== null && this.world.isAlly(this.me, this.world.winner);
    voice.say(win ? 'win' : 'lose');
    if (this.role === 'solo' && !this.opts.mission) { Storage.recordResult(win, this.opts.difficulty); Achievements.skirmishEnd(win, this.world.teams[this.me].faction, this.opts.difficulty, this.opts.mapId, this.world.time, this.world.teams[this.me].kills); }
    else Achievements.add('kills', this.world.teams[this.me].kills);
    if (win) sfx.win(); else sfx.lose();
    const t = Math.floor(this.world.time), k = this.world.teams[this.me].kills;
    const ms = this.opts.mission;
    if (ms && this.runner) {
      const stars = win ? this.runner.stars() : 0, nx = nextMission(ms);
      const pts = this.score('mission', ms.id, win, stars, Storage.data.campaign[ms.id] ?? 0);
      if (win) { Storage.completeMission(ms.id, stars); Achievements.campaign(); }
      const why = win ? (nx ? 'Missão cumprida! A próxima já está liberada.' : `Campanha concluída! ${FACTIONS[ms.faction].name} venceu a guerra.`) : (this.runner.reason || 'A missão falhou.');
      const btns = [] as { label: string; cls?: string; fn: () => void }[];
      if (win && nx && this.opts.onNext) btns.push({ label: `▶ Próxima: ${nx.title}`, fn: () => this.opts.onNext!(nx) });
      if (win && !nx && DEMO) btns.push({ label: '🏁 Concluir demo', fn: () => this.exit() });
      if (!win) btns.push({ label: '↻ Tentar de novo', fn: () => this.opts.onNext?.(ms) });
      btns.push({ label: '☰ Campanha', fn: () => this.exit() });
      this.hud.showPanel(win ? 'MISSÃO CUMPRIDA' : 'MISSÃO FALHOU', `${why}<br>${win ? '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' · ' : ''}Tempo: ${Math.floor(t / 60)}m${String(t % 60).padStart(2, '0')}s · Baixas causadas: ${k}${pts}`, btns);
      return;
    }
    const pts = this.role === 'solo' ? this.score('skirmish', this.opts.difficulty, win, 0, 0) : this.score('online', this.opts.mid ?? '', win, 0, 0);
    this.hud.showPanel(win ? 'VITÓRIA!' : 'DERROTA', `${win ? 'Todas as construções inimigas foram destruídas.' : 'Sua base foi destruída.'}<br>Tempo: ${Math.floor(t / 60)}m${String(t % 60).padStart(2, '0')}s · Baixas causadas: ${k}${pts}`, [
      { label: '⟲ Menu principal', fn: () => this.exit() },
    ]);
  }

  destroy() {
    if (this.cleaned) return;
    this.cleaned = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.input.destroy();
    tooltip.hide();
    try { this.opts.net?.close(); } catch { /* ignore */ }
    this.sidebar.destroy(); this.hud.destroy(); this.mEl?.remove(); music.stop(); sfx.ambience(false);
    for (const r of this.ents.values()) dispose(r.g);
    this.depthFx?.dispose(); this.mirror?.dispose(); this.sky?.dispose(); this.fow.dispose(); this.land.dispose(); this.composer?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); this.ov.remove(); this.vg?.remove();
  }

  // ---------- laço principal ----------
  private frame(t: number) {
    if (this.cleaned) return;
    this.raf = requestAnimationFrame(n => this.frame(n));
    const raw = (t - this.lastT) / 1000, dt = Math.max(0, Math.min(raw, 0.05));
    this.lastT = t;
    this.clock += dt;
    this.autoQuality(raw);
    this.update(dt);
    this.applyCam();
    if (this.ctxLost) return;
    if (this.mirror) this.mirror.render(this.renderer, this.scene, this.cam);
    if (this.depthFx) this.depthFx.air.time = this.clock;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.cam);
    this.selN = 0;
    this.drawOverlay(dt);
    if (this.selRings) { this.selRings.count = this.selN; this.selRings.instanceMatrix.needsUpdate = true; if (this.selRings.instanceColor) this.selRings.instanceColor.needsUpdate = true; }
  }

  private update(dt: number) {
    const w = this.world;
    this.keyPan(dt);
    if (this.role === 'guest') w.mirrorTick(dt);
    const sdt = this.role === 'solo' ? dt * (Storage.data.gameSpeed || 1) : dt;
    if (this.role === 'guest') { /* espelho */ }
    else if (!this.paused && !this.over) w.update(sdt);
    if (this.role === 'solo' && License.full && !DEMO && !this.paused && !this.over && (this.autoT += dt) > AUTO_EVERY) { this.autoT = 0; void SaveGames.put(this.snapshot(true)); }
    if (this.runner && !this.paused && !this.over) {
      this.runner.update(sdt);
      if (!this.runner.c.ev.has('pan') && Math.hypot(this.target.x - this.startTarget.x, this.target.z - this.startTarget.z) > 120) this.runner.note('pan');
    }
    this.mT += dt; if (this.mEl && this.mT > 0.25) { this.mT = 0; this.renderMission(); }
    if (this.role === 'host') this.netHost(dt);
    this.syncEntities(dt);
    this.processFx();
    this.updateProjectiles();
    this.updateRaids(dt);
    this.updateParts(dt);
    this.juice(dt);
    this.updateHusks(dt); this.updateScorches(dt); this.updatePools(dt); this.updateChunks(dt); this.updateTracks(dt);
    if (this.crystalRev !== w.crystalRev) { this.crystalRev = w.crystalRev; this.rebuildCrystals(); }
    this.fogT += dt;
    if (this.fogT > 0.2) { this.fogT = 0; this.drawFog(); this.fow.presence(this.world.entities.filter(e => !e.building && e.def.category !== 'air' && e.hp > 0 && (e.team === this.me || this.seesPoint(e.x, e.y))), TILE); }
    this.fow.tick(dt); this.land.tick(this.clock); windTime(this.clock);
    for (const m of w.messages.splice(0)) { if (m.team === this.me) this.hud.toast(m.text); else if (this.role === 'host') this.outMsg.push(m); }
    for (const s of w.sounds.splice(0)) {
      if (s.team !== this.me) { if (this.role === 'host') this.outSnd.push(s); continue; }
      if (s.s === 'alert') sfx.alert(); else if (s.s === 'lowpower') sfx.lowPower(); else if (s.s === 'ready') { if (s.k && DEFS[s.k].building) sfx.built(); else sfx.ready(); } else if (s.s === 'rank') sfx.rank(); else if (s.s === 'wave') sfx.wave();
      if (s.s === 'rank' && w.entities.some(e => e.team === this.me && e.alive && e.vet >= 3)) Achievements.unlock('elite');
      if (s.s === 'ready' && s.k) { const d = DEFS[s.k]; voice.say(d.building ? 'built' : d.category === 'infantry' ? 'inf' : d.category === 'air' ? 'air' : 'veh'); }
      else voice.say(s.s === 'alert' ? 'attack' : s.s);
    }
    { const sp = w.teams[this.me].sp; if (this.spPrev > 0 && sp <= 0 && !w.noSuper && w.hasBuilding(this.me, 'radar')) voice.say('spready'); this.spPrev = sp; }
    this.selection = this.selection.filter(e => e.alive);
    this.uiT += dt;
    if (this.uiT > 0.1) {
      this.uiT = 0;
      this.sidebar.update(this.viewRect());
      this.refreshInfo();
      if (this.placing) this.hud.showPlacement(DEFS[this.placing].name, this.placeValid());
    }
    if (w.winner !== null && !this.over) this.finish();
  }

  private keyPan(dt: number) {
    const k = this.input.keys, m = this.input.mouse, E = CAMERA.edge;
    let dx = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') ? 1 : 0), dz = (k.has('arrowdown') ? 1 : 0) - (k.has('arrowup') || k.has('w') ? 1 : 0);
    if (!m.touch && m.inside && !this.box) { // quanto mais perto da borda, mais rápido
      const f = (d: number) => Math.max(0, Math.min(1, 1 - d / E)) ** 0.6;
      dx += f(this.W - m.x) - f(m.x); dz += f(this.H - m.y) - f(m.y);
    }
    this.motion.update(dt, Math.max(-1, Math.min(1, dx)), Math.max(-1, Math.min(1, dz)));
  }

  private netHost(dt: number) {
    const net = this.opts.net;
    if (!net) return;
    const w = this.world;
    for (const f of w.fx) { if (this.outFx.length < 80) this.outFx.push(f); }
    this.snapT += dt; this.crystalSendT += dt;
    if (this.snapT >= 0.1) {
      this.snapT = 0;
      const s = w.serialize();
      s.fx = this.outFx.splice(0); s.m = this.outMsg.splice(0); s.s = this.outSnd.splice(0);
      net.send({ t: 'snap', s });
    }
    if (this.crystalSendT >= 1.5) {
      this.crystalSendT = 0;
      if (this.lastCrystalRev !== w.crystalRev) { this.lastCrystalRev = w.crystalRev; net.send({ t: 'crystal', a: w.crystalSnap() }); }
    }
  }

  /** voo de aviões: nunca param no ar. Circulam em volta da posição lógica (patrulha) e fecham a curva
   *  em passadas de ataque, com inclinação nas curvas (comportamento de "seek" a um ponto em órbita). */
  private fly(e: Entity, r: Rec, dt: number) {
    // aviões a hélice circulam sobre o ponto da unidade (o avião de ataque voa mais baixo e em círculos menores)
    const bomber = e.kind === 'bomber', atk = e.kind === 'heli', R = bomber ? 85 : atk ? 46 : 60, spd = bomber ? 95 : atk ? 120 : 165, alt = bomber ? 74 : atk ? 46 : 58;
    if (r.fx === undefined) { r.fx = e.x; r.fz = e.y; r.hd = e.angle; r.bank = 0; r.ph = Math.random() * 6.28; }
    const fighting = !!e.auto || e.order.t === 'attack', rad = fighting ? R * 0.55 : R;
    r.ph! += (spd / rad) * dt * 0.9;
    const cx = e.x + Math.cos(r.ph!) * rad, cz = e.y + Math.sin(r.ph!) * rad;
    let d = Math.atan2(cz - r.fz!, cx - r.fx!) - r.hd!;
    while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832;
    const maxT = (bomber ? 1.3 : 2.5) * dt, turn = Math.max(-maxT, Math.min(maxT, d));
    r.hd! += turn;
    const v = spd * (Math.hypot(e.x - r.fx!, e.y - r.fz!) > R * 2.5 ? 1.4 : 1);
    r.fx! += Math.cos(r.hd!) * v * dt; r.fz! += Math.sin(r.hd!) * v * dt;
    const bankT = Math.max(-0.75, Math.min(0.75, (turn / Math.max(dt, 1e-3)) * 0.4));
    r.bank! += (bankT - r.bank!) * Math.min(1, dt * 4);
    r.g.rotation.order = 'YXZ'; r.g.rotation.set(r.bank!, -r.hd!, 0);
    r.g.position.set(r.fx!, alt + Math.sin(this.clock * 1.3 + e.id) * 2, r.fz!);
    if (this.q !== 'low' && Math.random() < dt * 14) this.emit('smoke', r.fx! - Math.cos(r.hd!) * (bomber ? 30 : 16), alt, r.fz! - Math.sin(r.hd!) * (bomber ? 30 : 16), { s0: 3, s1: 9, life: 0.7, a: bomber ? 0.28 : 0.18, color: 0xd8d4cc });
  }

  // ---- marcas de esteira dinâmicas: veículos deixam rastro no chão, que desbota com o tempo ----
  private trackCtx: CanvasRenderingContext2D | null = null;
  private trackTex: THREE.CanvasTexture | null = null;
  private trackT = 0; private trackFade = 0; private trackDirty = false;
  private initTracks() {
    if (this.q === 'low') return;
    const cv = document.createElement('canvas'); cv.width = cv.height = 1024; this.trackCtx = cv.getContext('2d')!;
    this.trackTex = new THREE.CanvasTexture(cv); this.trackTex.colorSpace = THREE.SRGBColorSpace;
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W, WORLD_H), new THREE.MeshBasicMaterial({ map: this.trackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    pl.rotation.x = -Math.PI / 2; pl.position.set(WORLD_W / 2, 0.3, WORLD_H / 2); pl.renderOrder = 0; this.scene.add(pl);
  }
  private stampTrack(e: Entity, r: Rec) {
    const c = this.trackCtx; if (!c) return;
    if (r.tsx === undefined) { r.tsx = e.x; r.tsz = e.y; return; }
    if (Math.hypot(e.x - r.tsx, e.y - r.tsz!) < 7) return;
    r.tsx = e.x; r.tsz = e.y;
    const k = 1024 / WORLD_W, half = e.radius * 0.6, wheels = WHEELS.includes(e.kind);
    c.save(); c.translate(e.x * k, e.y * k); c.rotate(e.angle); c.fillStyle = wheels ? 'rgba(34,28,20,0.16)' : 'rgba(30,24,16,0.24)';
    for (const sd of [-1, 1]) { c.fillRect(-3.5 * k, (sd * half - (wheels ? 1 : 2)) * k, 7 * k, (wheels ? 2 : 4) * k); if (!wheels) { c.fillStyle = 'rgba(18,14,10,0.18)'; c.fillRect(-1 * k, (sd * half - 2) * k, 1.4 * k, 4 * k); c.fillStyle = 'rgba(30,24,16,0.24)'; } }
    c.restore(); this.trackDirty = true;
  }
  private updateTracks(dt: number) {
    const c = this.trackCtx; if (!c || !this.trackTex) return;
    this.trackFade += dt;
    if (this.trackFade > 6) { this.trackFade = 0; c.globalCompositeOperation = 'destination-out'; c.fillStyle = 'rgba(0,0,0,0.07)'; c.fillRect(0, 0, 1024, 1024); c.globalCompositeOperation = 'source-over'; this.trackDirty = true; }
    this.trackT += dt;
    if (this.trackDirty && this.trackT > 0.4) { this.trackT = 0; this.trackDirty = false; this.trackTex.needsUpdate = true; }
  }

  private husks: { g: THREE.Group; t: number; life: number; big: boolean; x: number; z: number; inf?: number; c?: number; sy?: number }[] = [];
  /** soldado abatido: cai de lado, fica alguns segundos e afunda no chão */
  private makeBody(g: THREE.Group) {
    g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = false; });
    // corpos ficam no campo de batalha (estilo simulação militar) e afundam devagar no fim
    const down = Math.abs(g.rotation.x) > 1; // já estava deitado (ferido ou mergulho): não levanta para cair de novo
    this.husks.push({ g, t: down ? 0.35 : 0, life: this.q === 'low' ? 14 : BODY_LIFE, big: false, x: g.position.x, z: g.position.z, inf: down ? Math.sign(g.rotation.x) : Math.random() < 0.5 ? 1 : -1 });
    if (BLOOD) this.pool(g.position.x + rnd(-4, 4), g.position.z + rnd(-4, 4), 10, 24 + rnd(0, 8));
    const cap = this.q === 'low' ? 14 : BODY_MAX;
    while (this.husks.filter(h => h.inf).length > cap) { const i = this.husks.findIndex(h => h.inf); const o = this.husks.splice(i, 1)[0]; this.scene.remove(o.g); dispose(o.g); }
  }
  private charMat = new THREE.MeshStandardMaterial({ color: '#4a433b', roughness: 0.92, metalness: 0.35, emissive: '#3a1404', emissiveIntensity: 0.25 });
  /** o que foi destruído não some: vira carcaça queimada (veículo) ou escombros (prédio), com fogo e fumaça */
  private makeHusk(g: THREE.Group, building: boolean) {
    g.traverse(o => {
      const m = o as THREE.Mesh;
      if ((o as THREE.LineSegments).isLineSegments) { o.visible = false; return; }
      if (m.isMesh) { const mt = m.material as THREE.MeshStandardMaterial; if (mt.transparent || (mt.emissiveIntensity ?? 0) > 0.3) m.visible = false; else m.material = this.charMat; m.castShadow = false; }
    });
    if (!building) { g.rotation.z = rnd(-0.08, 0.08); g.rotation.x = rnd(-0.06, 0.06); g.position.y = 0; }
    // ruínas e carcaças ficam o mesmo tempo que servem de abrigo para a infantaria (Tactics)
    const life = this.q === 'low' ? 20 : building ? TACTICS.rubbleTime : TACTICS.wreckTime;
    const x = g.position.x, z = g.position.z, bb = new THREE.Box3().setFromObject(g), sz = bb.getSize(new THREE.Vector3());
    this.husks.push({ g, t: 0, life, big: building, x, z, c: building ? 0 : 1, sy: g.scale.y });
    // destroços físicos voando
    this.debris(x, z, building ? 14 : 7, building ? 0x6d655a : 0x3a3530, Math.max(sz.x, sz.z) * 0.5);
    if (building) for (let i = 0; i < 10; i++) this.emit('smoke', x + rnd(-sz.x / 2, sz.x / 2), 4, z + rnd(-sz.z / 2, sz.z / 2), { vx: rnd(-30, 30), vy: rnd(4, 14), vz: rnd(-30, 30), s0: 20, s1: 70, life: rnd(2.5, 4), a: 0.55, color: 0x8f8574 });
    if (this.husks.length > (this.q === 'low' ? 10 : 28)) { const o = this.husks.shift()!; this.scene.remove(o.g); dispose(o.g); }
  }
  private updateHusks(dt: number) {
    for (let i = this.husks.length - 1; i >= 0; i--) {
      const h = this.husks[i]; h.t += dt;
      if (h.inf) {
        const k = Math.min(1, h.t / 0.35); h.g.rotation.x = h.inf * k * k * 1.45; h.g.position.y = Math.max(0, 2.5 * (1 - k)) + (h.t > h.life - 2 ? -(h.t - h.life + 2) * 3 : 0);
        if (h.t > h.life) { this.scene.remove(h.g); dispose(h.g); this.husks.splice(i, 1); }
        continue;
      }
      if (h.c !== undefined && h.c < 1) { // prédio desmoronando: afunda, inclina e solta poeira
        h.c = Math.min(1, h.c + dt / 1.4); const k = h.c * h.c * (3 - 2 * h.c);
        h.g.scale.y = (h.sy ?? 1) * (1 - 0.7 * k); h.g.rotation.z = 0.06 * k * (h.x % 2 ? 1 : -1); h.g.rotation.x = 0.04 * k;
        if (Math.random() < dt * 14) this.emit('smoke', h.x + rnd(-24, 24), 6, h.z + rnd(-24, 24), { vx: rnd(-12, 12), vy: rnd(6, 18), vz: rnd(-12, 12), s0: 16, s1: 52, life: 2.4, a: 0.45, color: 0x9a8f7c });
      }
      const fire = h.t < h.life * 0.45, near = this.nearCam(h.x, h.z);
      if (near && Math.random() < dt * (fire ? 6 : 2.5)) this.emit('smoke', h.x + rnd(-8, 8), 12, h.z + rnd(-8, 8), { vx: rnd(-4, 4) + 5, vy: rnd(16, 30), vz: rnd(-4, 4), s0: 10, s1: h.big ? 70 : 44, life: fire ? 4.5 : 3.2, a: fire ? 0.5 : 0.36, color: fire ? 0x1c1a18 : 0x3a3631 }); // coluna de fumaça escura que sobe e deriva com o vento
      if (near && fire && Math.random() < dt * (h.big ? 9 : 5)) this.emit('fire', h.x + rnd(-10, 10), 6 + rnd(0, 6), h.z + rnd(-10, 10), { vy: rnd(10, 22), s0: 9, s1: 3, life: 0.45, a: 0.9, color: Math.random() < 0.5 ? 0xff8a2a : 0xffc060 });
      if (h.t > h.life - 4) h.g.position.y -= dt * (h.big ? 5 : 3);
      if (h.t > h.life) { this.scene.remove(h.g); dispose(h.g); this.husks.splice(i, 1); }
    }
  }

  // ---- sangue: névoa e gotas nos acertos, poças no chão (feridos, mortos, rastro de quem é arrastado) ----
  private pools: Pool[] = [];
  private poolTex: THREE.CanvasTexture | null = null;
  private bloodFx(x: number, z: number, s: number) {
    if (!BLOOD) { this.hitSparks(x, z); return; }
    // jato numa direção só (como sai de um ferimento), névoa fina escura e gotas pesadas que caem; nada brilha
    const dir = rnd(0, 6.28), fx = this.fx;
    this.emit('smoke', x, 10, z, { vx: Math.cos(dir) * 10, vy: rnd(2, 6), vz: Math.sin(dir) * 10, s0: 3 + s * 3, s1: 9 + s * 8, life: 0.35, a: 0.6, color: 0x4a0303 });
    this.emit('smoke', x + Math.cos(dir) * 3, 10, z + Math.sin(dir) * 3, { vx: Math.cos(dir) * 30, vy: rnd(10, 20), vz: Math.sin(dir) * 30, s0: 4 + s * 3, s1: 8 + s * 5, life: 0.45, a: 0.95, color: 0x3d0202, tex: pick(fx.dirt), g: 160, spin: rnd(-2, 2) });
    const n = 4 + Math.round(s * 5);
    for (let i = 0; i < n; i++) { const a = dir + rnd(-0.5, 0.5), v = rnd(25, 70) * (0.6 + s); this.emit('star', x, 10, z, { vx: Math.cos(a) * v, vy: rnd(15, 45), vz: Math.sin(a) * v, s0: rnd(1.2, 2.4), s1: 1, life: rnd(0.3, 0.55), a: 1, color: 0x2e0202, g: 260 }); }
    if (Math.random() < 0.45 + s * 0.3) this.splat(x + Math.cos(dir) * rnd(4, 10), z + Math.sin(dir) * rnd(4, 10), dir, 7 + s * 6);
    if (Math.random() < 0.25 + s * 0.3) this.pool(x + rnd(-5, 5), z + rnd(-5, 5), 3 + s * 3, 5 + s * 7);
  }
  /** textura de sangue procedural: mancha irregular de bordas recortadas, tons de vermelho quase preto no centro;
   *  com `dir`, vira respingo alongado (gotas e riscos espalhados para um lado) */
  private bloodTex(streak: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
    const blob = (px: number, py: number, r: number, a: number) => {
      for (let i = 0; i < 14; i++) { const t = rnd(0, 6.28), d = rnd(0, r * 0.55); g.fillStyle = `rgba(${48 + rnd(0, 26) | 0},${2 + rnd(0, 4) | 0},${2 + rnd(0, 3) | 0},${a})`; g.beginPath(); g.arc(px + Math.cos(t) * d, py + Math.sin(t) * d, r * rnd(0.35, 0.6), 0, 6.28); g.fill(); }
    };
    if (!streak) {
      for (let i = 0; i < 7; i++) blob(128 + rnd(-30, 30), 128 + rnd(-30, 30), rnd(26, 50), 0.55);
      for (let i = 0; i < 30; i++) { const t = rnd(0, 6.28), d = rnd(70, 118); blob(128 + Math.cos(t) * d, 128 + Math.sin(t) * d, rnd(2, 6), 0.8); }
    } else {
      blob(70, 128, 34, 0.6); blob(92, 128, 24, 0.6);
      for (let i = 0; i < 26; i++) { // riscos e gotas voando para +x
        const t = rnd(-0.45, 0.45), d = rnd(40, 175), px = 80 + Math.cos(t) * d, py = 128 + Math.sin(t) * d, len = rnd(4, 18), w = rnd(1.5, 5);
        g.save(); g.translate(px, py); g.rotate(t); g.fillStyle = `rgba(${55 + rnd(0, 25) | 0},3,3,0.85)`; g.beginPath(); g.ellipse(0, 0, len, w, 0, 0, 6.28); g.fill(); g.restore();
        if (Math.random() < 0.5) blob(px + 6, py, w * 1.4, 0.85);
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  private splatTex: THREE.CanvasTexture[] = [];
  /** material molhado: pouca rugosidade para refletir a luz do céu (brilho de líquido), sem emitir luz */
  private wetMat(map: THREE.Texture) {
    return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.16, metalness: 0.15, envMapIntensity: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  }
  private splat(x: number, z: number, dir: number, size: number) {
    if (!this.splatTex.length) this.splatTex = [this.bloodTex(true), this.bloodTex(true), this.bloodTex(true)];
    const o = this.pool(x, z, size, size);
    const m = o.m.material as THREE.MeshStandardMaterial; m.map = pick(this.splatTex); m.needsUpdate = true;
    o.m.rotation.y = -dir; o.m.scale.set(size * 1.6, 1, size);
  }
  private pool(x: number, z: number, size: number, max: number): Pool {
    if (!this.poolTex) this.poolTex = this.bloodTex(false);
    const max0 = this.q === 'low' ? 30 : POOL_MAX;
    let o = this.pools.length < max0 ? null : this.pools.shift()!;
    if (!o) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.wetMat(this.poolTex));
      m.renderOrder = 2; m.receiveShadow = true; this.scene.add(m); o = { m, t: 0, size, max };
    }
    const mt = o.m.material as THREE.MeshStandardMaterial;
    if (mt.map !== this.poolTex) { mt.map = this.poolTex; mt.needsUpdate = true; }
    o.t = 0; o.size = size; o.max = max; o.m.position.set(x, 0.5, z); o.m.rotation.y = rnd(0, 6.28); o.m.scale.set(size, 1, size);
    mt.opacity = 0.95; mt.roughness = 0.16; mt.color.setRGB(1, 1, 1); this.pools.push(o);
    return o;
  }
  private updatePools(dt: number) {
    for (const o of this.pools) {
      o.t += dt;
      if (o.size < o.max) { o.size = Math.min(o.max, o.size + dt * 2.2); o.m.scale.set(o.size, 1, o.size); }
      // seca com o tempo: perde o brilho molhado e escurece para marrom
      const m = o.m.material as THREE.MeshStandardMaterial, k = Math.min(1, o.t / 180);
      m.opacity = Math.max(0.45, 0.95 - o.t / 260); m.roughness = 0.16 + k * 0.7; m.color.setRGB(1 - k * 0.35, 1 - k * 0.2, 1 - k * 0.15);
    }
  }

  // ---- crateras com borda de terra em 3D ----
  private craters: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>[] = [];
  private craterGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  private crater(x: number, z: number, s: number) {
    if (this.land.splat.at(x, z)[3] > 0.4) return; // na água não fica cova
    const max = this.q === 'low' ? 10 : CRATER_MAX;
    let m = this.craters.length < max ? null : this.craters.shift()!;
    if (!m) { m = new THREE.Mesh(this.craterGeo, craterMaterial(0)); m.receiveShadow = true; m.renderOrder = 1; this.scene.add(m); }
    m.material = craterMaterial(Math.floor(rnd(0, CRATER_KINDS)) % CRATER_KINDS);
    const r = 15 + s * 13; m.scale.set(r, 1, r); m.position.set(x, 0.32 + Math.random() * 0.1, z); m.rotation.y = rnd(0, 6.28);
    this.craters.push(m);
  }
  // ---- destroços físicos: voam, quicam uma vez e ficam no chão ----
  private chunks: { m: THREE.Mesh; vx: number; vy: number; vz: number; t: number; rest: boolean; spin: THREE.Vector3 }[] = [];
  private chunkGeo = new THREE.BoxGeometry(1, 1, 1);
  private debris(x: number, z: number, n: number, color: number, spread: number) {
    if (this.q === 'low') n = Math.ceil(n / 3);
    const mt = mat(color, { metal: 0.3, rough: 0.9 });
    for (let i = 0; i < n; i++) {
      let o = this.chunks.length < CHUNK_MAX ? null : this.chunks.shift()!;
      if (!o) { const m = new THREE.Mesh(this.chunkGeo, mt); m.castShadow = true; this.scene.add(m); o = { m, vx: 0, vy: 0, vz: 0, t: 0, rest: false, spin: new THREE.Vector3() }; }
      o.m.material = mt;
      const a = rnd(0, 6.28), v = rnd(25, 90), sz = rnd(2, 6);
      o.m.scale.set(sz, sz * rnd(0.4, 1), sz * rnd(0.5, 1.2));
      o.m.position.set(x + Math.cos(a) * rnd(0, spread * 0.5), rnd(8, 20), z + Math.sin(a) * rnd(0, spread * 0.5));
      o.vx = Math.cos(a) * v; o.vz = Math.sin(a) * v; o.vy = rnd(50, 130); o.t = 0; o.rest = false; o.spin.set(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9));
      this.chunks.push(o);
    }
  }
  private updateChunks(dt: number) {
    for (const o of this.chunks) {
      if (o.rest) continue;
      o.t += dt; o.vy -= 380 * dt;
      o.m.position.x += o.vx * dt; o.m.position.y += o.vy * dt; o.m.position.z += o.vz * dt;
      o.m.rotation.x += o.spin.x * dt; o.m.rotation.y += o.spin.y * dt; o.m.rotation.z += o.spin.z * dt;
      if (o.m.position.y <= o.m.scale.y * 0.5) {
        o.m.position.y = o.m.scale.y * 0.5;
        if (Math.abs(o.vy) > 50) { o.vy = -o.vy * 0.3; o.vx *= 0.45; o.vz *= 0.45; o.spin.multiplyScalar(0.4); }
        else { o.rest = true; o.m.rotation.x = Math.round(o.m.rotation.x / 1.57) * 1.57; o.m.rotation.z = Math.round(o.m.rotation.z / 1.57) * 1.57; }
      }
    }
  }

  // ---- 3) marcas de explosão no chão (decalques reaproveitados) ----
  private scorches: { m: THREE.Mesh; t: number }[] = [];
  private scorchTex: THREE.CanvasTexture | null = null;
  private scorch(x: number, z: number, s: number) {
    if (!this.scorchTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
      const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(8,6,4,0.95)'); r.addColorStop(0.45, 'rgba(22,18,14,0.75)'); r.addColorStop(0.8, 'rgba(40,34,26,0.25)'); r.addColorStop(1, 'rgba(40,34,26,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, l = 30 + Math.random() * 30; g.strokeStyle = 'rgba(10,8,6,0.18)'; g.lineWidth = 3 + Math.random() * 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * l, 64 + Math.sin(a) * l); g.stroke(); }
      this.scorchTex = new THREE.CanvasTexture(c); this.scorchTex.colorSpace = THREE.SRGBColorSpace; // sem isto a fuligem saía cinza-clara
    }
    const max = this.q === 'low' ? 24 : 70;
    let o = this.scorches.length < max ? null : this.scorches.shift()!;
    if (!o) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.renderOrder = 1; this.scene.add(m); o = { m, t: 0 }; }
    const sz = 22 + s * 30; o.m.scale.set(sz, 1, sz); o.m.rotation.y = rnd(0, 6.28); o.m.position.set(x, 0.45, z); o.t = 0;
    (o.m.material as THREE.MeshBasicMaterial).opacity = 0.5; this.scorches.push(o);
  }
  private updateScorches(dt: number) { for (const o of this.scorches) { o.t += dt; (o.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 0.5 - o.t / 160); } }

  // ---------- entidades 3D ----------
  /** marca de time no chão (anel luminoso) e estandarte nos prédios: só quando 3+ times ou facções repetidas */
  private get teamMarks(): boolean {
    const a = this.world.active; if (a.length > 2) return true;
    return new Set(a.map(t => this.world.teams[t].faction)).size < a.length;
  }
  private addTeamMark(g: THREE.Group, e: Entity) {
    const col = TEAM_COLORS[e.team]?.main; if (!col) return;
    const bb = new THREE.Box3().setFromObject(g), sz = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const rad = e.building ? Math.max(sz.x, sz.z) * 0.5 : Math.max(sz.x, sz.z) * 0.5 + 2;
    const ring = new THREE.Mesh(new THREE.RingGeometry(rad, rad + (e.building ? 1.6 : 1.1), 28), mat(col, { emissive: col, ei: 0.45, grain: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, 0.7, c.z); ring.userData.teamMark = true; g.add(ring);
    if (e.building) { // estandarte no canto do telhado
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 14, 6), mat('#222', { grain: false }));
      const flag = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 0.8), mat(col, { emissive: col, ei: 0.5, grain: false }));
      pole.position.set(bb.max.x - 3, bb.max.y + 7, bb.min.z + 3); flag.position.set(bb.max.x + 1.5, bb.max.y + 11, bb.min.z + 3);
      g.add(pole, flag);
    }
  }

  /** postura da infantaria: agachado no abrigo, deitado (mergulho ou ferido), arrastado pelo colega */
  private posture(e: Entity, r: Rec, dt: number) {
    if (r.side === undefined) r.side = e.id % 2 ? 1 : -1;
    const lying = e.posture === 2 || e.wounded;
    const wantX = lying ? r.side * 1.45 : 0, wantS = e.posture === 1 && !lying ? 0.7 : 1;
    r.g.rotation.x += (wantX - r.g.rotation.x) * Math.min(1, dt * 14);
    r.g.scale.y += (wantS - r.g.scale.y) * Math.min(1, dt * 10);
    const inTrench = this.world.fieldAt.get(Math.floor(e.y / TILE) * MAP_W + Math.floor(e.x / TILE))?.kind === 'trench';
    if (inTrench && !e.path.length) r.g.position.y = lying ? -1.5 : -4; // dentro da vala: só a parte de cima aparece
    if (lying && !inTrench) {
      r.g.position.y = 1.2;
      if (r.legs) { const k = e.wounded ? Math.sin(this.clock * 3 + e.id) * 0.35 : 0; r.legs[0].rotation.z = k; r.legs[1].rotation.z = -k; }
    }
    if (e.wounded && BLOOD) {
      if (!r.pool) r.pool = this.pool(e.x, e.y, 6, 26);
      if (e.dragBy) { r.trail = (r.trail ?? 0) - dt; if (r.trail <= 0) { r.trail = 0.35; this.pool(e.x, e.y, 3, 6 + rnd(0, 3)); } }
    } else r.pool = undefined;
  }

  /** trincheiras vizinhas viram uma vala contínua: esconde o barranco do lado que encosta em outra trincheira */
  private trenchT = 0;
  private trenchDirty = false;
  private joinTrenches() {
    const w = this.world;
    for (const r of this.ents.values()) {
      const e = r.e, sides = r.g.userData.sides as Record<'n' | 's' | 'e' | 'w', THREE.Object3D> | undefined;
      if (!e || e.kind !== 'trench' || !sides) continue;
      const at = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && w.fieldAt.get(y * MAP_W + x)?.kind === 'trench';
      sides.n.visible = !at(e.tx, e.ty - 1); sides.s.visible = !at(e.tx, e.ty + 1);
      sides.e.visible = !at(e.tx + 1, e.ty); sides.w.visible = !at(e.tx - 1, e.ty);
    }
  }
  private syncEntities(dt: number) {
    const w = this.world, seen = new Set<number>();
    if (this.trenchDirty || this.clock - this.trenchT > 1) { this.trenchT = this.clock; this.trenchDirty = false; this.joinTrenches(); }
    this.eng = {};
    for (const e of w.entities) {
      if (!e.alive) continue;
      seen.add(e.id);
      let r = this.ents.get(e.id);
      if (r && (r.tm !== e.team || r.fc !== e.faction)) { this.scene.remove(r.g); dispose(r.g); this.ents.delete(e.id); r = undefined; if (e.building) { this.banner(e.team === this.me ? 'CONSTRUÇÃO CAPTURADA' : 'CONSTRUÇÃO PERDIDA', e.team === this.me ? 'gold' : 'red'); sfx.objective(); voice.say(e.team === this.me ? 'captured' : 'bldlost'); if (e.team === this.me) Achievements.unlock('capture'); } }
      if (!r) {
        const g = buildModel(e.kind, e.faction, this.q !== 'low');
        g.userData.eid = e.id;
        if (e.building) this.clearFlora(e.x, e.y, e.def.w * TILE, e.def.h * TILE);
        if (this.teamMarks && !e.def.line) this.addTeamMark(g, e);
        r = { g, t0: this.clock, lx: e.x, ly: e.y, dust: 0, h: g.userData.h ?? 20, head: g.userData.head, spin: g.userData.spin, spinSpeed: g.userData.spinSpeed ?? 0, spinObj: g.userData.spinObj, props: g.userData.props, axis: g.userData.spinAxis ?? 'y', legs: g.userData.legs, barrel: g.userData.barrel, barrelX: g.userData.barrel ? g.userData.barrel.position.x : 0, kick: 0, phase: Math.random() * 6, moving: 0, tm: e.team, fc: e.faction, e };
        this.scene.add(g); this.ents.set(e.id, r);
        if (e.kind === 'trench') this.trenchDirty = true;
        if (e.building && this.clock > 2) { for (let i = 0; i < 6; i++) this.puff(e.x + rnd(-e.def.w * 14, e.def.w * 14), 3, e.y + rnd(-e.def.h * 14, e.def.h * 14), 0xb7a98a); }
      }
      const vis = w.isVisible(e);
      r.g.visible = vis;
      if (!vis) { r.lx = e.x; r.ly = e.y; continue; }
      const air = e.def.armor === 'air';
      r.g.position.set(e.x, air ? 42 + Math.sin(this.clock * 2 + e.id) * 1.6 : 0, e.y);
      if (r.head) r.head.rotation.y = -e.angle;
      else if (!e.building) r.g.rotation.y = -e.angle;
      if (e.kind === 'jet' || e.kind === 'bomber' || e.kind === 'heli') this.fly(e, r, dt);
      if (r.props) for (const p of r.props) p.rotation.x += dt * 38;
      if (e.building) { const k = Math.min(1, (this.clock - r.t0) / 0.7); r.g.scale.y = this.clock - r.t0 < 0.7 && this.clock > 2 ? Math.max(0.05, k * (2 - k)) : 1; }
      if (r.spin) r.spin.rotation.y += dt * r.spinSpeed * (air ? 1 : 1);
      if (r.spinObj) r.spinObj.rotation[r.axis] += dt * (r.axis === 'y' ? 2 : r.moving > 0.5 || e.cargo < 300 ? 5 : 0);
      // movimento: poeira, pernas, balanço e recuo
      const mv = Math.hypot(e.x - r.lx, e.y - r.ly) / Math.max(dt, 0.001);
      r.moving += ((mv > 14 ? 1 : 0) - r.moving) * Math.min(1, dt * 8);
      if (!e.building && e.team >= 0 && r.g.visible && this.nearCam(e.x, e.y)) {
        if (air) this.hum(e.kind === 'bomber' ? 'bomber' : 'prop', r.g.position.x, r.g.position.z, 0.9);
        else if (e.def.category === 'vehicle') {
          const wheels = WHEELS.includes(e.kind), go = 0.22 + 0.78 * r.moving; // parado, o motor fica em marcha lenta
          this.hum(wheels ? 'truck' : 'tank', e.x, e.y, 0.55 * go); if (!wheels && r.moving > 0.4) this.hum('tracks', e.x, e.y, 0.5 * r.moving);
        } else if (r.moving > 0.4) this.hum('feet', e.x, e.y, 0.3);
      }
      if (!e.building && !air && e.def.category === 'vehicle' && r.moving > 0.4) this.stampTrack(e, r);
      if (!e.building && !air) {
        r.phase += dt * Math.min(mv, 70) * 0.22;
        if (r.legs) {
          const sw = Math.sin(r.phase * 2.2) * 0.75 * r.moving;
          r.legs[0].rotation.z = sw; r.legs[1].rotation.z = -sw;
          r.g.position.y = Math.abs(Math.sin(r.phase * 2.2)) * 1.1 * r.moving;
        } else if (e.def.category === 'vehicle') {
          r.g.rotation.z = Math.sin(this.clock * 9 + e.id) * 0.012 * r.moving;
          r.g.position.y = Math.abs(Math.sin(r.phase * 1.3)) * 0.5 * r.moving;
        }
        r.dust -= dt;
        if (mv > 22 && r.dust <= 0 && e.def.category === 'vehicle' && this.nearCam(e.x, e.y)) { r.dust = 0.12; this.puff(e.x - Math.cos(e.angle) * 16, 2, e.y - Math.sin(e.angle) * 16, 0xa89c80, 0.55); }
      }
      if (air) { r.g.rotation.z = THREE.MathUtils.lerp(r.g.rotation.z, mv > 20 ? -0.14 : 0, 0.08); r.g.rotation.x = Math.sin(this.clock * 1.7 + e.id) * 0.02; }
      if (r.barrel) { r.kick = Math.max(0, r.kick - dt * 5); r.barrel.position.x = r.barrelX - r.kick * (e.kind === 'artillery' ? 7 : 4); }
      else if (r.legs) {
        // infantaria: recuo do tiro (inclina para trás) e postura agachada ao disparar parada
        r.kick = Math.max(0, r.kick - dt * 6);
        r.g.rotation.z = r.kick * 0.28 + (r.moving < 0.3 && e.cooldown > 0 ? 0.05 : 0);
        if (r.moving < 0.3) r.g.position.y = -r.kick * 0.8;
      }
      if (r.legs) this.posture(e, r, dt);
      r.lx = e.x; r.ly = e.y;
    }
    for (const [id, r] of this.ents) if (!seen.has(id)) {
      const d = r.e, dead = d && d.hp <= 0 && r.g.visible && d.def.armor !== 'air' && (d.building || d.def.category === 'vehicle') && !d.def.line;
      if (d && d.hp <= 0 && r.g.visible && d.def.category === 'infantry') { this.makeBody(r.g); sfx.die(this.spat(d.x, d.y)); if (d.team === this.me) voice.say('lost'); }
      else if (dead) { this.makeHusk(r.g, d!.building); if (d!.building) sfx.collapse(this.spat(d!.x, d!.y)); if (d!.team === this.me) voice.say(d!.building ? 'bldlost' : 'lost'); } else { this.scene.remove(r.g); dispose(r.g); }
      this.ents.delete(id);
    }
    if (this.dust) {
      const a = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        if (this.weather === 'dust') { a.setX(i, a.getX(i) + dt * 9); a.setY(i, a.getY(i) + Math.sin(this.clock * 0.6 + i) * dt * 2); }
        else { // neve ou folhas caindo, balançando com o vento
          const fall = this.weather === 'snow' ? 22 : 14;
          a.setX(i, a.getX(i) + dt * (10 + Math.sin(this.clock * 0.8 + i) * 8)); a.setY(i, a.getY(i) - dt * fall * (0.7 + (i % 5) * 0.12));
          if (a.getY(i) < 0) { a.setY(i, 55 + Math.random() * 15); a.setZ(i, Math.random() * WORLD_H); }
        }
        if (a.getX(i) > WORLD_W) a.setX(i, 0);
      }
      a.needsUpdate = true;
    }
    // fumaça em construções danificadas
    this.smokeT += dt;
    if (this.smokeT > 0.28) {
      this.smokeT = 0;
      // fumaça contínua nas chaminés de fábricas e refinarias
      if (this.q !== 'low' && Math.random() < 0.35) {
        for (const e of w.entities) {
          if (!e.alive || !e.building || !w.isVisible(e) || !this.nearCam(e.x, e.y)) continue;
          if (e.kind === 'factory' || e.kind === 'refinery') {
            this.emit('smoke', e.x - 16, 46, e.y - 10, {
              vx: rnd(3, 8), vy: rnd(12, 20), vz: rnd(-2, 2),
              s0: 5, s1: 18, life: 2.2, a: 0.25, color: 0xc8c4bc,
            });
          }
        }
      }
      this.fires = this.wrecks.filter(wk => this.nearCam(wk.x, wk.z)).slice(0, 8);
      for (const wk of this.wrecks) if (Math.random() < 0.35 && this.nearCam(wk.x, wk.z) && this.q !== 'low') this.emit('smoke', wk.x + rnd(-4, 4), 12, wk.z + rnd(-4, 4), { vy: rnd(10, 18), vx: rnd(2, 7), s0: 5, s1: 18, life: 2.4, a: 0.3, color: 0x2e2a26 });
      for (const e of w.entities) {
        if (e.alive && !e.building && e.def.category === 'vehicle' && e.hp < e.maxHp * 0.5 && w.isVisible(e) && this.nearCam(e.x, e.y)) {
          this.emit('smoke', e.x + rnd(-4, 4), 14, e.y + rnd(-4, 4), { vx: rnd(-3, 3), vy: rnd(16, 26), vz: rnd(-3, 3), s0: 6, s1: 22, life: 1.6, a: 0.5, color: 0x1e1b18 });
          if (e.hp < e.maxHp * 0.22) this.emit('fire', e.x + rnd(-4, 4), 12, e.y + rnd(-4, 4), { vy: rnd(8, 14), s0: 7, s1: 2, life: 0.35, a: 0.9, color: 0xff7a24 });
          continue;
        }
        if (!e.alive || !e.building || e.hp > e.maxHp * 0.45 || !w.isVisible(e) || !this.nearCam(e.x, e.y)) continue;
        const x = e.x + rnd(-e.def.w * 11, e.def.w * 11), z = e.y + rnd(-e.def.h * 11, e.def.h * 11), crit = e.hp < e.maxHp * 0.22;
        this.emit('smoke', x, 18, z, { vy: rnd(14, 24), vx: rnd(-3, 5), s0: 7, s1: 24, life: 1.8, a: 0.55, color: crit ? 0x1c120c : 0x3a3a3a });
        if (crit) this.emit('fire', x, 14, z, { vy: rnd(8, 16), s0: 9, s1: 3, life: 0.5, a: 0.9, color: 0xff8a2a });
      }
    }
  }
  /** Panorama (esquerda/direita) e volume pela posição na tela: o som de longe é mais baixo. */
  private spat(x: number, y: number): Spatial {
    const dx = x - this.target.x, R = this.camDist * 1.05;
    return { pan: Math.max(-1, Math.min(1, dx / R)), dist: Math.hypot(dx, y - this.target.z) / R, zoom: Math.max(0.55, Math.min(1.1, Math.sqrt(420 / this.camDist))) };
  }
  /** soma um motor/passo/fogo ao laço contínuo correspondente, com peso pela distância da câmera */
  private hum(k: Loop, x: number, y: number, w = 1) {
    const s = this.spat(x, y), g = w * (s.zoom ?? 1) / (1 + (s.dist! * 2) ** 2), a = (this.eng[k] ??= { g: 0, pan: 0 });
    a.pan = (a.pan * a.g + s.pan! * g) / (a.g + g); a.g += g;
  }
  private ctxKey = '\u0000';
  private eng: EngineMix = {}; private fires: { x: number; z: number }[] = [];
  private nearCam(x: number, y: number) { return Math.hypot(x - this.target.x, y - this.target.z) < this.camDist * 1.6; }

  // ---------- cristais / névoa ----------
  private rebuildCrystals() {
    const w = this.world, m = new THREE.Matrix4(), pos: number[] = [];
    let n = 0;
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const tints = [0x3e4a31, 0x6e2f22, 0x3a3a36, 0x5a4a2a];
    for (let i = 0; i < MAP_W * MAP_H && n < 2380; i++) {
      const a = w.crystal[i];
      if (a < 10 || !w.explored[i]) continue;
      const x = (i % MAP_W) * TILE, y = Math.floor(i / MAP_W) * TILE, f = Math.min(1, a / 300), k = f > 0.6 ? 3 : f > 0.25 ? 2 : 1;
      for (let j = 0; j < k; j++) {
        const hx = Math.sin(i * 12.9 + j * 78.2) * 0.5 + 0.5, hy = Math.sin(i * 39.3 + j * 11.1) * 0.5 + 0.5, hz = Math.sin(i * 7.7 + j * 3.1) * 0.5 + 0.5;
        const s0 = 5.4 + hz * 0.8, lying = hz > 0.82;
        p.set(x + 6 + hx * (TILE - 12), lying ? s0 * 0.5 : 0, y + 6 + hy * (TILE - 12));
        q.setFromEuler(new THREE.Euler(lying ? Math.PI / 2 : 0, hx * 6, 0));
        sc.set(s0, s0, s0);
        m.compose(p, q, sc); this.crystalInst.setMatrixAt(n, m);
        this.crystalInst.setColorAt(n++, col.setHex(tints[(i + j) % tints.length]));
      }
      pos.push(x + TILE / 2, 6, y + TILE / 2);
    }
    this.crystalInst.count = n; this.crystalInst.instanceMatrix.needsUpdate = true;
    if (this.crystalInst.instanceColor) this.crystalInst.instanceColor.needsUpdate = true;
    // poças de óleo sob cada casa do campo e torres de poço no centro dos maiores campos
    let g2 = 0; const cells = new Map<number, { x: number; y: number; n: number }>();
    for (let k = 0; k < pos.length && g2 < 1200; k += 3) {
      const h = Math.sin(pos[k] * 0.37 + pos[k + 2] * 0.11) * 0.5 + 0.5;
      m.compose(p.set(pos[k] + (h - 0.5) * 10, 0.6, pos[k + 2] - (h - 0.5) * 8), q.setFromEuler(new THREE.Euler(0, h * 6, 0)), sc.set(TILE * (0.8 + h * 0.6), 1, TILE * (0.7 + h * 0.5))); this.crystalPool.setMatrixAt(g2++, m);
      const key = Math.floor(pos[k] / 320) * 100 + Math.floor(pos[k + 2] / 320), c = cells.get(key) ?? { x: 0, y: 0, n: 0 }; c.x += pos[k]; c.y += pos[k + 2]; c.n++; cells.set(key, c);
    }
    this.crystalPool.count = g2; this.crystalPool.instanceMatrix.needsUpdate = true;
    let d = 0;
    for (const c of cells.values()) {
      if (c.n < 5 || d >= 60) continue;
      m.compose(p.set(c.x / c.n + 14, 0, c.y / c.n - 10), q.identity(), sc.set(30, 46, 30)); this.derricks.setMatrixAt(d++, m);
    }
    this.derricks.count = d; this.derricks.instanceMatrix.needsUpdate = true;
    const geo = this.crystalGlow.geometry;
    const oldAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (oldAttr && oldAttr.array.length >= pos.length) {
      (oldAttr.array as Float32Array).set(pos);
      oldAttr.needsUpdate = true;
      geo.setDrawRange(0, pos.length / 3);
    } else {
      const buf = new Float32Array(Math.max(pos.length, 3600));
      buf.set(pos);
      geo.setAttribute('position', new THREE.BufferAttribute(buf, 3));
      geo.setDrawRange(0, pos.length / 3);
    }
    geo.computeBoundingSphere(); // os pontos mudam de lugar: sem isso o recorte por câmera usaria a esfera antiga
  }

  private flora: THREE.InstancedMesh[] = [];
  /** construção nova: árvores, moitas e capim embaixo dela (e bem na frente) desaparecem */
  private clearFlora(x: number, z: number, w: number, d: number) {
    const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of this.flora) {
      const s = im.boundingSphere; if (s && Math.hypot(s.center.x - x, s.center.z - z) > s.radius + w + d) continue;
      let hit = false;
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; if (e[0] || e[2]) if (Math.abs(e[12] - x) < w / 2 + 9 && Math.abs(e[14] - z) < d / 2 + 11) { im.setMatrixAt(i, zero.setPosition(e[12], -50, e[14])); hit = true; } }
      if (hit) im.instanceMatrix.needsUpdate = true;
    }
  }
  private drawFog(snap = false) {
    const w = this.world; let ex = 0;
    for (let i = 0; i < MAP_W * MAP_H; i++) ex += w.explored[i];
    this.fow.update(w.visible, w.explored, snap);
    if (ex !== this.exploredN) { this.exploredN = ex; this.crystalRev = -1; }
  }

  // ---------- efeitos ----------
  private processFx() {
    const w = this.world;
    for (const f of w.fx.splice(0)) {
      const near = this.nearCam(f.x, f.y);
      if (f.t === 'rank') { this.rankFx(f.x, f.y, f.v); if (near) sfx.rank(); continue; }
      if (!near) continue;
      const seen = this.seesPoint(f.x, f.y);
      if (f.t === 'boom') { sfx.boom(f.s, this.spat(f.x, f.y)); if (seen) this.explosion(f.x, f.y, f.s); this.combat = Math.min(1, this.combat + 0.18 + f.s * 0.08); }
      else if (f.t === 'muzzle') { sfx.shoot(f.k, this.spat(f.x, f.y), f.u, f.f); if (seen) { this.kickNear(f.x, f.y); this.muzzle(f.x, f.y, f.a, f.k); } this.combat = Math.min(1, this.combat + 0.012); }
      else if (f.t === 'blood') { if (seen) this.bloodFx(f.x, f.y, f.s); }
      else if (f.t === 'raid') { this.raid(f.x, f.y, f.f); sfx.raid(this.spat(f.x, f.y)); }
      else if (f.t === 'heal') { for (let i = 0; i < 6; i++) this.emit('star', f.x + rnd(-6, 6), 14, f.y + rnd(-6, 6), { vy: rnd(14, 30), s0: 4, s1: 1, life: 0.9, a: 0.95, color: 0x6dff8a }); }
      else { sfx.hit(this.spat(f.x, f.y), f.m); if (seen) this.hitSparks(f.x, f.y, f.m); this.combat = Math.min(1, this.combat + 0.03); }
    }
  }

  private seesPoint(x: number, y: number) { const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE); return tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H || !!this.world.visible[ty * MAP_W + tx]; }
  private kickNear(x: number, y: number) {
    let best: Rec | null = null, bd = 34 * 34;
    for (const [id, r] of this.ents) {
      if (!r.barrel && !r.legs) continue;
      const dx = r.g.position.x - x, dz = r.g.position.z - y, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = r; void id; }
    }
    if (best) best.kick = 1;
  }

  private emit(kind: 'fire' | 'smoke' | 'ring' | 'star', x: number, y: number, z: number, o: { vx?: number; vy?: number; vz?: number; s0?: number; s1?: number; life?: number; a?: number; color?: number; spin?: number; tex?: THREE.Texture; g?: number; rot?: number } = {}) {
    let p = this.parts.find(q => !q.active);
    if (!p) {
      if (this.parts.length >= this.partMax) return;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      s.visible = false; s.layers.set(1); this.scene.add(s); // camada 1: aparece na câmera, mas não no espelho d'água
      p = { g: 0, s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a0: 1, add: true, spin: 0, active: false };
      this.parts.push(p);
    }
    const m = p.s.material as THREE.SpriteMaterial;
    const add = kind === 'fire' || kind === 'ring';
    m.map = o.tex ?? (kind === 'smoke' ? pick(this.fx.smoke) : kind === 'ring' ? this.texRing : this.texGlow);
    m.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.color.set(o.color ?? 0xffffff); if (kind === 'fire' && this.composer) m.color.multiplyScalar(REALISM.glow.fire); m.needsUpdate = true;
    Object.assign(p, { g: o.g ?? 0, life: 0, max: o.life ?? 1, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, s0: o.s0 ?? 8, s1: o.s1 ?? 8, a0: o.a ?? 1, add, spin: o.spin ?? 0, active: true });
    p.s.position.set(x, y, z); p.s.visible = true; m.opacity = p.a0; p.s.scale.setScalar(p.s0);
    m.rotation = o.rot ?? Math.random() * 6;
  }
  private puff(x: number, y: number, z: number, color = 0xa89c80, a = 0.5) {
    this.emit('smoke', x, y, z, { vx: rnd(-6, 6), vy: rnd(5, 12), vz: rnd(-6, 6), s0: 6, s1: 18, life: 0.9, a, color });
  }
  private updateParts(dt: number) {
    for (const p of this.parts) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.max) { p.active = false; p.s.visible = false; continue; }
      const k = p.life / p.max, m = p.s.material as THREE.SpriteMaterial;
      if (p.g) { p.vy -= p.g * dt; if (p.s.position.y < 1 && p.vy < 0) { p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; p.s.position.y = 1; } }
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      p.s.scale.setScalar(p.s0 + (p.s1 - p.s0) * k);
      m.opacity = p.a0 * (1 - k) * (p.add ? 1 : Math.min(1, k * 8));
      m.rotation += p.spin * dt;
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i]; d.t += dt;
      (d.m.material as THREE.MeshBasicMaterial).opacity = 0.34 * Math.max(0, 1 - d.t / 18);
      if (d.t > 18) { this.scene.remove(d.m); d.m.geometry.dispose(); (d.m.material as THREE.Material).dispose(); this.decals.splice(i, 1); }
    }
  }
  private explosion(x: number, y: number, s: number) {
    if (s >= 1.4 && this.nearCam(x, y)) haptic(s >= 2.2);
    if (s >= 0.6) this.scorch(x, y, s);
    const fx = this.fx, lo = this.q === 'low';
    // 1) clarão curto (um instante) e bola de fogo texturizada que some rápido
    this.emit('fire', x, 10, y, { s0: 22 * s, s1: 46 * s, life: 0.12, a: 1, color: 0xfff2cf, tex: fx.flash });
    for (let i = 0; i < 3 + s * 2; i++) this.emit('fire', x + rnd(-7, 7) * s, 9 + rnd(0, 10) * s, y + rnd(-7, 7) * s, { vx: rnd(-14, 14) * s, vy: rnd(14, 34) * s, vz: rnd(-14, 14) * s, s0: 14 * s, s1: 34 * s, life: rnd(0.28, 0.5), a: 0.95, color: i % 2 ? 0xff7a30 : 0xffa555, tex: pick(fx.fire), spin: rnd(-2, 2) });
    // 2) fumaça preta densa que rola e sobe (substitui o fogo)
    for (let i = 0; i < (lo ? 4 : 6) + s * 3; i++) this.emit('smoke', x + rnd(-9, 9) * s, 10 + rnd(0, 10) * s, y + rnd(-9, 9) * s, { vx: rnd(-12, 12) * s, vy: rnd(16, 34), vz: rnd(-12, 12) * s, s0: 12 * s, s1: 50 * s, life: rnd(1.8, 3.2), a: 0.9, color: i % 3 === 0 ? 0x3a2e24 : 0x161514, spin: rnd(-0.5, 0.5) });
    // 3) terra e torrões arremessados (caem com gravidade)
    if (s >= 0.6) {
      for (let i = 0; i < 5 + s * 4; i++) { const a = rnd(0, 6.28), v = rnd(20, 70) * s; this.emit('smoke', x, 6, y, { vx: Math.cos(a) * v, vy: rnd(80, 160) * Math.min(1.5, s), vz: Math.sin(a) * v, s0: 9 * s, s1: 16 * s, life: rnd(0.9, 1.3), a: 1, color: i % 2 ? 0x3b2d20 : 0x56442f, tex: pick(fx.dirt), g: 240, spin: rnd(-3, 3) }); }
      for (let i = 0; i < 4 + s * 2; i++) this.emit('smoke', x + rnd(-6, 6) * s, 6, y + rnd(-6, 6) * s, { vx: rnd(-10, 10) * s, vy: rnd(50, 100) * s, vz: rnd(-10, 10) * s, s0: 10 * s, s1: 30 * s, life: rnd(1.0, 1.5), a: 0.75, color: i % 2 ? 0x5a4a38 : 0x766650, g: 70 });
      // poeira levantada rente ao chão, espalhando em anel
      this.emit('smoke', x, 3, y, { s0: 14 * s, s1: 70 * s, life: 0.8, a: 0.3, color: 0x6e6252, tex: fx.ring });
      for (let i = 0; i < (lo ? 5 : 9); i++) { const a = (i / 9) * 6.28 + rnd(-0.2, 0.2), v = rnd(60, 100) * Math.min(1.6, s); this.emit('smoke', x, 4, y, { vx: Math.cos(a) * v, vy: rnd(2, 8), vz: Math.sin(a) * v, s0: 10 * s, s1: 36 * s, life: rnd(1.2, 1.8), a: 0.5, color: 0x8a7d68 }); }
      // fumaça que fica pairando e é levada pelo vento
      const n = lo ? 0 : Math.ceil(1 + s);
      for (let i = 0; i < n; i++) this.emit('smoke', x + rnd(-14, 14) * s, 18 + rnd(0, 14) * s, y + rnd(-14, 14) * s, { vx: rnd(3, 8), vy: rnd(1.5, 5), vz: rnd(-3, 3), s0: 30 * s, s1: 110 * s, life: rnd(9, 15), a: 0.32, color: 0x3a3632, spin: rnd(-0.1, 0.1) });
      if (s >= 1) this.crater(x, y, s);
    }
    // 4) poucos estilhaços incandescentes (sem chuva de faíscas de desenho)
    for (let i = 0; i < 3 + s * 2; i++) { const a = rnd(0, 6.28), v = rnd(60, 150) * Math.min(1.8, s); this.emit('fire', x, 10, y, { vx: Math.cos(a) * v, vy: rnd(60, 150), vz: Math.sin(a) * v, s0: 2.2, s1: 0.8, life: rnd(0.35, 0.7), a: 1, color: 0xffb45a, g: 300 }); }
    if (s >= 0.9) for (let i = 0; i < 5 + s * 4; i++) { const a = rnd(0, 6.28), v = rnd(40, 110) * Math.min(1.6, s); this.emit('star', x, 12, y, { vx: Math.cos(a) * v, vy: rnd(70, 170), vz: Math.sin(a) * v, s0: rnd(4, 8), s1: rnd(3, 6), life: rnd(0.9, 1.6), a: 1, tex: this.texChip, g: 300, spin: rnd(-8, 8) }); }
    if (s >= 1.4) this.emit('ring', x, 2, y, { s0: 8 * s, s1: 110 * s, life: 0.35, a: 0.22, color: 0xffe2b8 });
    // tremor e luz proporcionais à distância da câmera
    const k = Math.max(0, 1 - Math.hypot(x - this.target.x, y - this.target.z) / (this.camDist * 1.1));
    this.shake = Math.min(3.2, this.shake + s * 0.45 * k);
    if (s >= 1.4 && k > 0.2) this.flashA = Math.min(0.45, this.flashA + 0.1 * s * k);
    const L = this.lights.find(l => l.t <= 0) ?? this.lights[0];
    if (L) { L.l.position.set(x, 38, y); L.l.intensity = 5 + s * 3; L.t = 0.22; }
    if (this.decals.length < 40) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(30 * s, 30 * s).rotateX(-Math.PI / 2).rotateY(rnd(0, 6.28)), new THREE.MeshBasicMaterial({ map: this.sootTex(), transparent: true, opacity: 0.5, depthWrite: false }));
      m.position.set(x, 0.5, y); m.renderOrder = 1; this.scene.add(m); this.decals.push({ m, t: 0 });
    }
  }
  /** fuligem de explosão: mancha irregular que some nas bordas */
  private soot: THREE.CanvasTexture | null = null;
  private sootTex() {
    if (this.soot) return this.soot;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d')!;
    const dab = (x: number, y: number, r: number, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(16,13,10,${a})`); g.addColorStop(1, 'rgba(16,13,10,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); };
    dab(64, 64, 44, 0.8); for (let i = 0; i < 26; i++) { const a = rnd(0, 6.28), d = rnd(10, 40); dab(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rnd(7, 20), rnd(0.12, 0.4)); }
    this.soot = new THREE.CanvasTexture(cv); this.soot.colorSpace = THREE.SRGBColorSpace; return this.soot;
  }
  /** impacto: faíscas no aço, pó de tijolo na alvenaria, terra no chão */
  private hitSparks(x: number, y: number, m?: 'metal' | 'brick') {
    if (m === 'metal') {
      this.emit('fire', x, 12, y, { s0: 9, s1: 2, life: 0.1, a: 1, color: 0xffffff });
      for (let i = 0; i < 4; i++) { const a = rnd(0, 6.28), v = rnd(30, 90); this.emit('fire', x, 12, y, { vx: Math.cos(a) * v, vy: rnd(20, 70), vz: Math.sin(a) * v, s0: 3, s1: 1, life: rnd(0.2, 0.4), a: 1, color: 0xffe08a, g: 200 }); }
      return;
    }
    const c = m === 'brick' ? 0x9a7a66 : 0x7a6a50, h = m === 'brick' ? 14 : 3;
    for (let i = 0; i < 3; i++) this.emit('smoke', x + rnd(-3, 3), h, y + rnd(-3, 3), { vx: rnd(-8, 8), vy: rnd(18, 42), vz: rnd(-8, 8), s0: 3, s1: 11, life: rnd(0.4, 0.7), a: 0.6, color: c, g: 60 });
  }
  private muzzle(x: number, y: number, ang: number, k: string) {
    if (k === 'flame') {
      for (let i = 0; i < 5; i++) { const d = 6 + i * 9; this.emit('fire', x + Math.cos(ang) * d + rnd(-3, 3), 9 + i * 0.6, y + Math.sin(ang) * d + rnd(-3, 3), { vy: 6, s0: 6 + i * 3, s1: 12 + i * 4, life: 0.3 + i * 0.05, a: 0.9, color: i < 2 ? 0xffd27a : 0xff6a1a, tex: pick(this.fx.fire), spin: rnd(-3, 3) }); }
      this.puff(x + Math.cos(ang) * 40, 14, y + Math.sin(ang) * 40, 0x3a332c, 0.4); return;
    }
    // 'laser' é o tipo interno do disparo de canhão pesado: clarão grande de pólvora e fumaça
    const heavy = k === 'laser' || k === 'shell';
    this.emit('fire', x, 13, y, { s0: heavy ? 16 : 12, s1: 3, life: heavy ? 0.13 : 0.1, a: 1, color: 0xffc46a });
    this.emit('fire', x + Math.cos(ang) * 9, 13, y + Math.sin(ang) * 9, { s0: 8, s1: 2, life: 0.08, a: 1, color: 0xffffff });
    if (heavy || k === 'rocket') this.puff(x + Math.cos(ang) * 6, 12, y + Math.sin(ang) * 6, 0xbdb4a0, heavy ? 0.7 : 0.45);
  }
  /** Flash de tela, brilho de explosões, anúncios de abates e música reativa. */
  private juice(dt: number) {
    const w = this.world, me = this.me;
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 3); this.applyCam(); }
    if (this.flashA > 0.004) { this.flashA = Math.max(0, this.flashA - dt * 2.2); this.flashEl.style.opacity = String(this.flashA); } else if (this.flashEl.style.opacity !== '0') this.flashEl.style.opacity = '0';
    if (this.dangerA > 0.004) { this.dangerA = Math.max(0, this.dangerA - dt * 0.9); this.dangerEl.style.opacity = String(this.dangerA); } else if (this.dangerEl.style.opacity !== '0') this.dangerEl.style.opacity = '0';
    for (const L of this.lights) { if (L.t > 0) { L.t -= dt; L.l.intensity *= Math.pow(0.0008, dt); if (L.t <= 0) L.l.intensity = 0; } }
    this.combat = Math.max(0, this.combat - dt * 0.14);
    music.setIntensity(this.paused || this.over ? 0 : this.combat);
    for (const f of this.fires) this.hum('fire', f.x, f.z, 0.4);
    if (this.paused || this.over) sfx.quiet(); else sfx.mix(this.eng, this.combat);
    if (this.over) return;
    // sequência de abates
    const kills = w.teams[me].kills;
    if (this.lastKills < 0) this.lastKills = kills;
    if (kills > this.lastKills) { this.streak += kills - this.lastKills; this.streakT = 4; this.lastKills = kills; this.streakFx(this.streak); }
    if (this.streakT > 0) { this.streakT -= dt; if (this.streakT <= 0) this.streak = 0; }
    // estrutura inimiga destruída
    const eb = w.active.reduce<number>((n, t) => n + (w.isEnemy(me, t) ? w.buildings(t).length : 0), 0);
    if (this.lastEnemyB < 0) this.lastEnemyB = eb;
    if (eb < this.lastEnemyB && this.lastEnemyB > 0) { this.banner('ESTRUTURA INIMIGA DESTRUÍDA', 'gold'); sfx.streak(4); this.shake = Math.min(3.4, this.shake + 1); this.flashA = Math.min(0.6, this.flashA + 0.25); }
    this.lastEnemyB = eb;
    // base sob ataque
    this.hpT += dt; this.atkBannerT -= dt;
    if (this.hpT > 0.3) {
      this.hpT = 0;
      let hp = 0; for (const b of w.buildings(me)) hp += b.hp;
      if (this.myHp > 0 && hp < this.myHp - 4) { this.dangerA = Math.min(0.9, this.dangerA + 0.35); if (this.atkBannerT <= 0) { this.atkBannerT = 9; this.banner('⚠ BASE SOB ATAQUE!', 'red', () => { const a = this.world.lastAlert[me]; if (a) this.centerOn(a.x, a.y); }); } }
      this.myHp = hp;
    }
  }
  private streakFx(n: number) {
    const t = n === 2 ? 'DUPLA ELIMINAÇÃO' : n === 3 ? 'TRIPLA ELIMINAÇÃO!' : n === 4 ? 'QUÁDRUPLA ELIMINAÇÃO!' : n === 5 ? 'SEQUÊNCIA IMPARÁVEL!' : n === 7 ? 'MASSACRE!' : n === 10 ? 'LENDÁRIO!' : n > 10 && n % 5 === 0 ? `${n} ABATES!` : '';
    if (n >= 2) sfx.streak(n);
    if (t) { this.banner(t, n >= 5 ? 'gold big' : 'gold'); this.flashA = Math.min(0.5, this.flashA + 0.1); }
  }
  /** Faixa de anúncio animada no centro da tela. */
  banner(text: string, cls = 'gold', go?: () => void) {
    const d = document.createElement('div');
    d.className = 'banner ' + cls; d.textContent = plain(tr(text));
    if (go) { d.classList.add('go'); d.addEventListener('pointerdown', ev => { ev.stopPropagation(); go(); d.remove(); }); }
    this.bannerHost.append(d);
    while (this.bannerHost.children.length > 3) this.bannerHost.firstElementChild?.remove();
    setTimeout(() => d.remove(), 2100);
  }
  private rankFx(x: number, y: number, v: number) {
    let t = this.starCache.get(v); if (!t) { t = chevronTex(Math.min(3, v)); this.starCache.set(v, t); }
    this.emit('star', x, 30, y, { vy: 13, s0: 17, s1: 20, life: 1.6, a: 1, tex: t, rot: 0 });
    this.emit('ring', x, 3, y, { s0: 8, s1: 34, life: 0.6, a: 0.35, color: 0xd8c078 });
  }

  /** Bombardeio aéreo: três bombardeiros quadrimotores cruzam o alvo em formação (só visual; o dano vem do mundo). */
  private raids: { g: THREE.Group; t: number; x0: number; z0: number; dx: number; dz: number }[] = [];
  private raid(x: number, y: number, f: Entity['faction']) {
    const a = Math.random() * 6.2832, dx = Math.cos(a), dz = Math.sin(a), L = 900;
    for (let i = 0; i < 3; i++) {
      const g = buildModel('bomber', f); g.scale.setScalar(1.25);
      const side = (i - 1) * 46, back = Math.abs(i - 1) * 40;
      const x0 = x - dx * (L + back) - dz * side, z0 = y - dz * (L + back) + dx * side;
      g.rotation.order = 'YXZ'; g.rotation.y = -a; g.position.set(x0, 96 + i * 4, z0);
      this.scene.add(g); this.raids.push({ g, t: 0, x0, z0, dx, dz });
    }
  }
  private updateRaids(dt: number) {
    for (let i = this.raids.length - 1; i >= 0; i--) {
      const r = this.raids[i]; r.t += dt;
      const d = r.t * 300; r.g.position.x = r.x0 + r.dx * d; r.g.position.z = r.z0 + r.dz * d;
      for (const p of (r.g.userData.props ?? []) as THREE.Object3D[]) p.rotation.x += dt * 38;
      if (this.q !== 'low' && Math.random() < dt * 10) this.emit('smoke', r.g.position.x - r.dx * 40, r.g.position.y, r.g.position.z - r.dz * 40, { s0: 4, s1: 12, life: 0.9, a: 0.22, color: 0xd8d4cc });
      if (r.t > 6.5) { this.scene.remove(r.g); dispose(r.g); this.raids.splice(i, 1); }
    }
  }

  /** Projéteis: um InstancedMesh por tipo (1 draw call por tipo, por mais balas que haja na tela). */
  private projInst = new Map<string, THREE.InstancedMesh>();
  private projM = new THREE.Matrix4();
  private projQ = new THREE.Quaternion();
  private projP = new THREE.Vector3();
  private projS = new THREE.Vector3(1, 1, 1);
  private static readonly PROJ_MAX = 600;
  private updateProjectiles() {
    const used = new Map<string, number>(), up = new THREE.Vector3(0, 1, 0);
    for (const p of this.world.projectiles) {
      const key = p.kind;
      let im = this.projInst.get(key);
      if (!im) {
        const mk = (g: THREE.BufferGeometry, color: number, ei = 2) => { const mt = new THREE.MeshBasicMaterial({ color }); if (this.composer) mt.color.multiplyScalar(ei); const m = new THREE.InstancedMesh(g, mt, GameView.PROJ_MAX); m.frustumCulled = false; m.count = 0; return m; };
        /** borrão de movimento do tiro: ponta acesa e rastro que se apaga para trás */
        const streak = (len: number, w: number, color: number, ei: number) => {
          const g = new THREE.BoxGeometry(len, w, w, 4).translate(-len / 2 + 5, 0, 0), x = g.getAttribute('position'), c = new Float32Array(x.count * 3);
          for (let k = 0; k < x.count; k++) c.fill(Math.max(0, 1 - (5 - x.getX(k)) / len) ** 2.2, k * 3, k * 3 + 3);
          g.setAttribute('color', new THREE.BufferAttribute(c, 3)); const m = mk(g, color, ei), mt = m.material as THREE.MeshBasicMaterial; mt.vertexColors = mt.transparent = true; mt.blending = THREE.AdditiveBlending; mt.depthWrite = mt.fog = false; return m;
        };
        im = key === 'laser' ? streak(38, 1.1, 0xff9a40, 3) // granada perfurante com traçante
          : key === 'bullet' ? streak(26, 0.5, 0xffb050, 2.6)
          : key === 'rocket' ? mk(new THREE.CylinderGeometry(0.85, 0.85, 8, 6).rotateZ(Math.PI / 2), 0x5c5a4c, 1)
          : mk(new THREE.SphereGeometry(1.7, 8, 6), 0xffa850, 1.6);
        this.scene.add(im); this.projInst.set(key, im);
      }
      const i = used.get(key) ?? 0; if (i >= GameView.PROJ_MAX) continue; used.set(key, i + 1);
      this.projQ.setFromAxisAngle(up, -p.angle); this.projP.set(p.x, 13, p.y);
      im.setMatrixAt(i, this.projM.compose(this.projP, this.projQ, this.projS));
      if (key === 'laser') this.emit('fire', p.x - Math.cos(p.angle) * 9, 13, p.y - Math.sin(p.angle) * 9, { s0: 5, s1: 1.5, life: 0.14, a: 0.8, color: 0xff8a2a });
      else if (key === 'bullet' && Math.random() < 0.7) this.emit('fire', p.x - Math.cos(p.angle) * 6, 13, p.y - Math.sin(p.angle) * 6, { s0: 2, s1: 0.6, life: 0.08, a: 0.4, color: 0xffa040 });
      else if (key !== 'rocket' && key !== 'bullet' && Math.random() < 0.7) this.emit('fire', p.x, 13, p.y, { s0: 8, s1: 2, life: 0.2, a: 0.8, color: 0xff7a22 });
      if (key === 'rocket' && Math.random() < 0.6) this.emit('smoke', p.x, 13, p.y, { s0: 4, s1: 10, life: 0.5, a: 0.5, color: 0xdddddd });
      if (key === 'rocket' && Math.random() < 0.5) this.emit('fire', p.x - Math.cos(p.angle) * 6, 13, p.y - Math.sin(p.angle) * 6, { s0: 6, s1: 2, life: 0.12, a: 1, color: 0xff9a3a });
    }
    for (const [k, im] of this.projInst) { im.count = used.get(k) ?? 0; im.instanceMatrix.needsUpdate = true; }
  }

  // ---------- sobreposição 2D (barras, seleção, caixa, marcas) ----------
  private ringPoly(cx: number, cz: number, r: number, n = 24): { x: number; y: number }[] {
    const o: { x: number; y: number }[] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, p = this.proj(cx + Math.cos(a) * r, 0.5, cz + Math.sin(a) * r); o.push(p); }
    return o;
  }
  private poly(pts: { x: number; y: number }[], stroke: string, w = 2, fill?: string) {
    const c = this.octx; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    c.lineWidth = w; c.strokeStyle = stroke; c.stroke();
  }
  private brackets(pts: { x: number; y: number }[], col: string) {
    const c = this.octx; c.fillStyle = 'rgba(124,252,154,.07)'; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); c.fill();
    c.strokeStyle = col; c.lineWidth = 3; c.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], d = pts[(i + 3) % 4];
      c.beginPath(); c.moveTo(a.x + (d.x - a.x) * 0.28, a.y + (d.y - a.y) * 0.28); c.lineTo(a.x, a.y); c.lineTo(a.x + (b.x - a.x) * 0.28, a.y + (b.y - a.y) * 0.28); c.stroke();
    }
    c.lineCap = 'butt';
  }
  private rectPoly(x0: number, z0: number, x1: number, z1: number) {
    return [this.proj(x0, 0.5, z0), this.proj(x1, 0.5, z0), this.proj(x1, 0.5, z1), this.proj(x0, 0.5, z1)];
  }

  /** Anel de seleção 3D: quatro segmentos que giram devagar e pulsam sob as unidades selecionadas (InstancedMesh: 1 draw call). */
  private selRings: THREE.InstancedMesh | null = null;
  private selN = 0;
  private selM = new THREE.Matrix4();
  private selC = new THREE.Color();
  static readonly SEL_RING = { spin: 0.25, pulse: 4, glow: 1.1, size: 1.35, gap: 7, max: 256 };
  private pushSelRing(x: number, z: number, radius: number, mine: boolean) {
    const R = GameView.SEL_RING;
    if (!this.selRings) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
      g.strokeStyle = '#fff'; g.lineCap = 'round';
      g.globalAlpha = 0.35; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1; g.lineWidth = 7;
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.3; g.beginPath(); g.arc(64, 64, 56, a, a + Math.PI / 2 - 0.6); g.stroke(); }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false });
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), m, R.max);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(R.max * 3), 3);
      im.frustumCulled = false; im.count = 0; im.renderOrder = 3; this.scene.add(im); this.selRings = im;
    }
    if (this.selN >= R.max) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * R.pulse), sc = radius * R.size + R.gap + pulse * 1.5, a = this.clock * R.spin;
    this.selM.makeRotationY(a).scale(new THREE.Vector3(sc, 1, sc)).setPosition(x, 0.9, z);
    this.selRings.setMatrixAt(this.selN, this.selM);
    this.selC.setHex(mine ? 0xece6d4 : 0xff6b5e).multiplyScalar(R.glow * (0.7 + 0.3 * pulse)); // >1 → pega o bloom
    this.selRings.setColorAt(this.selN, this.selC);
    this.selN++;
  }

  private drawOverlay(dt: number) {
    const c = this.octx, w = this.world, me = this.me;
    c.clearRect(0, 0, this.W, this.H);
    c.lineJoin = 'round';
    // fantasma de construção
    if (this.placing) {
      if (this.ghostKind !== this.placing) {
        this.dropGhost();
        const g = buildModel(this.placing, w.teams[me].faction);
        g.traverse(o => { if ((o as THREE.Line).isLine) o.visible = false; const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.material = (m.material as THREE.MeshStandardMaterial).clone(); (m.material as THREE.MeshStandardMaterial).transparent = true; (m.material as THREE.MeshStandardMaterial).opacity = 0.55; } });
        this.scene.add(g); this.ghost = g; this.ghostKind = this.placing;
      }
      const d = DEFS[this.placing], ok = this.placeValid();
      this.ghost!.position.set((this.ghostT.x + d.w / 2) * TILE, 0, (this.ghostT.y + d.h / 2) * TILE);
      this.poly(this.rectPoly(this.ghostT.x * TILE, this.ghostT.y * TILE, (this.ghostT.x + d.w) * TILE, (this.ghostT.y + d.h) * TILE), ok ? '#b5c46b' : '#e74c3c', 2.5, ok ? 'rgba(181,196,107,.22)' : 'rgba(231,76,60,.25)');
      if (d.range > 0) this.poly(this.ringPoly((this.ghostT.x + d.w / 2) * TILE, (this.ghostT.y + d.h / 2) * TILE, d.range * TILE, 40), 'rgba(240,205,120,.8)', 1.4);
    }
    if (this.wallMode && this.wallPts.length) {
      const ok = this.wallPreview(); let n = 0;
      this.wallPts.forEach(([tx, ty], i) => { if (ok[i]) n++; this.poly(this.rectPoly(tx * TILE + 1, ty * TILE + 1, (tx + 1) * TILE - 1, (ty + 1) * TILE - 1), ok[i] ? '#b5c46b' : '#e74c3c', 2, ok[i] ? 'rgba(181,196,107,.28)' : 'rgba(231,76,60,.28)'); });
      const [lx, ly] = this.wallPts[this.wallPts.length - 1], p = this.proj((lx + 0.5) * TILE, 20, (ly + 0.5) * TILE);
      if (p.ok) { const c = this.octx, txt = `${n} ${tr(n > 1 ? 'trechos' : 'trecho')}, ${n * DEFS.wall.cost}`; c.font = "700 15px 'Barlow Semi Condensed', sans-serif"; const tw = c.measureText(txt).width; c.fillStyle = 'rgba(0,0,0,.75)'; c.fillRect(p.x - tw / 2 - 6, p.y - 30, tw + 12, 20); c.fillStyle = '#f2e8c8'; c.fillText(txt, p.x - tw / 2, p.y - 15); }
    }
    for (const e of w.entities) {
      if (!e.alive || !w.isVisible(e)) continue;
      const r = this.ents.get(e.id); if (!r) continue;
      const sel = this.selection.includes(e) || this.inspect === e, mine = e.team === me, tcol = TEAM_COLORS[e.team];
      if (sel) {
        const col = mine ? '#ece6d4' : tcol.light;
        if (e.building) this.brackets(this.rectPoly(e.tx * TILE - 1, e.ty * TILE - 1, (e.tx + e.def.w) * TILE + 1, (e.ty + e.def.h) * TILE + 1), col);
        else this.pushSelRing(r.fx ?? e.x, r.fz ?? e.y, e.radius, mine);
      }
      const hurt = e.hp < e.maxHp, hb = Storage.data.hpBars, showBar = hb === 'always' ? (e.building ? hurt || sel : true) : hb === 'sel' ? sel : sel || hurt;
      if (showBar || e.tech > 1 || (!e.building && e.vet > 1)) {
        const air = e.def.armor === 'air';
        const p = this.proj(r.fx ?? e.x, (air ? (r.fx !== undefined ? 62 : 42) : 0) + r.h + 8, r.fz ?? e.y);
        if (!p.ok || p.x < -40 || p.y < -20 || p.x > this.W + 40 || p.y > this.H + 20) continue;
        const bw = e.building ? Math.max(34, e.def.w * 24) : Math.max(24, e.radius * 2.1), bx = p.x - bw / 2, by = p.y - 6, f = e.hp / e.maxHp;
        if (showBar) {
          c.fillStyle = 'rgba(0,0,0,.78)'; c.fillRect(bx - 1.5, by - 1.5, bw + 3, 7);
          c.fillStyle = tcol.main; c.fillRect(bx - 1.5, by - 4, bw + 3, 2.5); // faixa na cor do slot
          c.fillStyle = f > 0.5 ? '#b5c46b' : f > 0.25 ? '#e3a93c' : '#d2422f'; c.fillRect(bx, by, bw * f, 4);
          if (sel && e.kind === 'harvester' && mine) { c.fillStyle = '#d9a441'; c.fillRect(bx, by + 6, bw * (e.cargo / 300), 2.5); }
        }
        for (let k = 1; k < e.tech; k++) { const px = bx + 4 + (k - 1) * 9, py = by - 5; c.fillStyle = '#e0b84a'; c.beginPath(); c.moveTo(px, py - 4); c.lineTo(px + 3.5, py); c.lineTo(px, py + 4); c.lineTo(px - 3.5, py); c.closePath(); c.fill(); }
        if (!e.building) for (let k = 1; k < e.vet; k++) {
          const cx = bx + bw - 5 - (k - 1) * 8, cy = by - 5; c.strokeStyle = '#ffd54a'; c.lineWidth = 2.2;
          c.beginPath(); c.moveTo(cx - 3.5, cy + 2.5); c.lineTo(cx, cy - 1); c.lineTo(cx + 3.5, cy + 2.5); c.stroke();
        }
      }
    }
    // linhas de ordem tática das unidades selecionadas (verde = mover, vermelho = atacar)
    for (const u of this.selection) {
      if (!u.alive || u.building || u.team !== me || u.order.t === 'idle') continue;
      const p0 = this.proj(u.x, 1, u.y);
      if (!p0.ok) continue;
      let tx = u.x, ty = u.y, isAtk = false;
      if (u.order.t === 'move' || u.order.t === 'amove' || u.order.t === 'patrol') {
        tx = u.order.x; ty = u.order.y; isAtk = u.order.t === 'amove';
      } else if ((u.order.t === 'attack' || u.order.t === 'capture') && u.order.target.alive) {
        tx = u.order.target.x; ty = u.order.target.y; isAtk = true;
      } else continue;
      const p1 = this.proj(tx, 1, ty);
      if (!p1.ok) continue;
      c.save();
      c.strokeStyle = isAtk ? 'rgba(255, 90, 70, 0.75)' : 'rgba(236, 230, 212, 0.7)';
      c.lineWidth = 1.6;
      c.setLineDash([6, 5]);
      c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.stroke();
      c.setLineDash([]);
      c.fillStyle = isAtk ? '#ff5a46' : '#ece6d4';
      c.beginPath(); c.arc(p1.x, p1.y, 3.2, 0, Math.PI * 2); c.fill();
      let pq = p1; for (const q of u.queue) { const p2 = this.proj(q.x, 1, q.y); if (!p2.ok) break; c.setLineDash([3, 5]); c.beginPath(); c.moveTo(pq.x, pq.y); c.lineTo(p2.x, p2.y); c.stroke(); c.beginPath(); c.arc(p2.x, p2.y, 2.6, 0, 6.29); c.fill(); pq = p2; }
      c.restore();
    }
    this.marks = this.marks.filter(m => (m.t += dt) < 0.6);
    if (this.tgt === 'sp' && this.hoverG) this.poly(this.ringPoly(this.hoverG.x, this.hoverG.y, SP_RADIUS * TILE), 'rgba(255,200,80,.95)', 3);
    const rl = this.world.teams[this.me].rally;
    if (rl) { this.poly(this.ringPoly(rl.x, rl.y, 9), 'rgba(124,252,154,.7)', 2); this.poly(this.ringPoly(rl.x, rl.y, 3), 'rgba(124,252,154,.9)', 3); }
    // ordem dada: setas que fecham sobre o ponto (verde = ir, vermelho = atacar)
    for (const m of this.marks) {
      const k = 1 - m.t / 0.6, col = m.atk ? `rgba(255,96,72,${k})` : `rgba(150,226,130,${k})`, R = 8 + k * 20;
      this.poly(this.ringPoly(m.x, m.y, 5 + (1 - k) * 12), col, 2);
      for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.785, q = (r: number, o: number) => this.proj(m.x + Math.cos(a + o) * r, 0.5, m.y + Math.sin(a + o) * r); this.poly([q(R, 0), q(R + 9, 0.28), q(R + 9, -0.28)], col, 1, col); }
    }
    // alcance de tiro: defesas selecionadas ou sob o mouse, e a unidade única selecionada
    { const one = this.selection.length === 1 ? this.selection[0] : null, L = new Set<Entity>(this.selection.filter(e => e.building && e.def.range > 0 && e.alive)); if (one?.alive && one.def.range > 0) L.add(one); if (this.hover?.alive && this.hover.building && this.hover.def.range > 0) L.add(this.hover);
      for (const e of L) { const foe = w.isEnemy(me, e.team); this.poly(this.ringPoly(e.x, e.y, e.range * TILE + (e.building ? 0 : e.radius), 48), foe ? 'rgba(255,110,84,.55)' : 'rgba(226,196,110,.45)', 1.4); } }
    // alvo sob o mouse: contorno vermelho em quem pode ser atacado
    if (this.hover?.alive && w.isEnemy(me, this.hover.team) && w.isVisible(this.hover)) { const h = this.hover, hr = this.ents.get(h.id); this.poly(h.building ? this.rectPoly(h.tx * TILE - 2, h.ty * TILE - 2, (h.tx + h.def.w) * TILE + 2, (h.ty + h.def.h) * TILE + 2) : this.ringPoly(hr?.fx ?? h.x, hr?.fz ?? h.y, h.radius + 5), 'rgba(255,96,72,.9)', 2); }
    if (this.box) {
      const b = this.box;
      c.fillStyle = 'rgba(124,252,154,.12)'; c.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      c.strokeStyle = '#ece6d4'; c.lineWidth = 1.5; c.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
    }
  }
}
