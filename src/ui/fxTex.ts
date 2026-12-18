import * as THREE from 'three';
// Texturas de partículas do "Particle Pack" de Kenney (CC0 — domínio público, uso comercial livre).
// Embutidas no código (?inline) para funcionar igual na web, no app e na página publicada.
import smoke1 from '../assets/fx/smoke_01.png?inline';
import smoke2 from '../assets/fx/smoke_02.png?inline';
import smoke4 from '../assets/fx/smoke_04.png?inline';
import smoke7 from '../assets/fx/smoke_07.png?inline';
import fire1 from '../assets/fx/fire_01.png?inline';
import fire2 from '../assets/fx/fire_02.png?inline';
import scorch1 from '../assets/fx/scorch_01.png?inline';
import dirt1 from '../assets/fx/dirt_01.png?inline';
import dirt2 from '../assets/fx/dirt_02.png?inline';
import ring1 from '../assets/fx/smoke_10.png?inline';
import flame3 from '../assets/fx/flame_03.png?inline';

const loader = new THREE.TextureLoader();
function tex(url: string): THREE.Texture {
  const t = loader.load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  return t;
}
let cache: FxTex | null = null;
export interface FxTex { smoke: THREE.Texture[]; fire: THREE.Texture[]; flash: THREE.Texture; dirt: THREE.Texture[]; ring: THREE.Texture; flame: THREE.Texture }
export function fxTex(): FxTex {
  if (!cache) cache = {
    smoke: [smoke1, smoke2, smoke4, smoke7].map(tex),
    fire: [fire1, fire2].map(tex),
    flash: tex(scorch1),
    dirt: [dirt1, dirt2].map(tex),
    ring: tex(ring1),
    flame: tex(flame3),
  };
  return cache;
}
export const pick = <T>(a: T[]): T => a[(Math.random() * a.length) | 0];
