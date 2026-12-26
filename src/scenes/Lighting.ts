import * as THREE from 'three';
import { TILE } from '../config';
import { REALISM } from './Realism';

/**
 * Iluminação cinematográfica do campo de batalha.
 * Parâmetros de ajuste fino (como num inspetor). Distâncias do preset original estão em TILES
 * e são convertidas para unidades do mundo (1 tile = TILE unidades) — assim os valores valem
 * para qualquer tamanho de mapa (64, 96 ou 128).
 */
export const LIGHTING = {
  /** exposição do tone mapping ACES (explosões e metais vibrantes sem estourar o branco) */
  exposure: 1.15,
  /** névoa atmosférica: cor fria e densidade por tile (esconde as bordas duras do mapa) */
  fogColor: 0x1b242c,
  fogDensityPerTile: 0.0085,
  /** quanto da cor fria da névoa entra sobre a cor do clima de cada mapa (0 = só o mapa, 1 = só o preset) */
  fogTint: 0.55,
  /** luz de céu e solo (evita sombras 100% pretas) */
  hemiSky: 0x9ec5e5,
  hemiGround: 0x3d352e,
  hemiIntensity: 0.75,
  /** sol principal */
  sunColor: 0xfff1d6,
  sunIntensity: 2.2,
  /** quanto do tom do sol de cada mapa (dourado no deserto, frio na neve) é mantido sobre o preset */
  sunMoodTint: 0.35,
  /** compensa a luz física do three.js na escala deste jogo (1 = valor do preset) */
  sunScale: 1.7,
  /** direção do sol: vem de REALISM.sun (sol baixo, sombra caindo para o lado e à vista do jogador) */
  sunDir: REALISM.sun.clone().normalize(),
  sunDistance: 1000,
  /** sombras: resolução (celular usa a menor), viés contra "shadow acne" e suavidade da borda */
  shadowMapSize: 2048,
  shadowMapSizeMobile: 1024,
  shadowBias: -0.0005,
  shadowNormalBias: 0.6,
  shadowRadius: REALISM.shadowSoft,
};

/** Pós-processamento: brilho (bloom) só no que é bem claro — disparos, explosões, cristais, faróis. */
export const BLOOM = { strength: 0.45, radius: 0.4, threshold: REALISM.glow.threshold };

export interface MapMood { haze: string; sun: number; sunI: number; hemi: number }

/**
 * Monta tone mapping, sombras, névoa, luz de céu/solo e sol. Devolve as luzes e o deslocamento do sol
 * em relação ao alvo da câmera (o GameView move o sol junto com a câmera para a sombra ficar nítida).
 */
export function setupCinematicLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  mapSize = 96,
  opts: { mood?: MapMood; shadows?: boolean; mobile?: boolean; snow?: boolean } = {},
) {
  const L = LIGHTING, mood = opts.mood;

  // 1. Tone mapping e espaço de cor
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = L.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // 2. Sombras suaves (PCFSoftShadowMap foi descontinuado no three.js atual: PCF + raio de suavização dá o mesmo efeito)
  renderer.shadowMap.enabled = opts.shadows !== false;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // 3. Neblina atmosférica: cor fria do preset misturada ao clima do mapa
  const fogColor = new THREE.Color(mood?.haze ?? L.fogColor).lerp(new THREE.Color(L.fogColor), mood ? L.fogTint : 1);
  scene.background = fogColor.clone();
  scene.fog = new THREE.FogExp2(fogColor, L.fogDensityPerTile / TILE);

  // 4. Luz de céu e solo (na neve o solo reflete mais luz)
  const hemiLight = new THREE.HemisphereLight(L.hemiSky, opts.snow ? 0x8f969e : L.hemiGround, L.hemiIntensity);
  hemiLight.position.set(0, 50 * TILE, 0);
  scene.add(hemiLight);

  // 5. Sol principal com sombra
  const sunColor = new THREE.Color(L.sunColor);
  if (mood) sunColor.lerp(new THREE.Color(mood.sun), L.sunMoodTint);
  const sunLight = new THREE.DirectionalLight(sunColor, L.sunIntensity * L.sunScale * REALISM.sunGain);
  sunLight.castShadow = opts.shadows !== false;
  const ms = opts.mobile ? L.shadowMapSizeMobile : L.shadowMapSize;
  sunLight.shadow.mapSize.set(ms, ms);
  sunLight.shadow.bias = L.shadowBias;
  sunLight.shadow.normalBias = L.shadowNormalBias;
  sunLight.shadow.radius = L.shadowRadius;
  // área inicial cobre o mapa todo; depois o GameView aperta o enquadramento em volta da câmera
  const d = mapSize * TILE * 0.65, c = sunLight.shadow.camera;
  c.left = -d; c.right = d; c.top = d; c.bottom = -d; c.near = 10; c.far = 2400; c.updateProjectionMatrix();
  scene.add(sunLight, sunLight.target);

  const sunOff = L.sunDir.clone().multiplyScalar(L.sunDistance);
  return { sunLight, hemiLight, sunOff };
}
