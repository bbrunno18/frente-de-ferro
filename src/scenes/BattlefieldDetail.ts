import * as THREE from 'three';

/**
 * Detalhe tático do chão: granulação de terra/areia, marcas de desgaste e grade sutil,
 * repetidos sobre o terreno pintado de cada mapa (estradas, campos de cristal, bioma).
 * A textura é neutra (cinza médio) e MULTIPLICA a cor do terreno — não substitui o mapa.
 */
export const TERRAIN_DETAIL = {
  size: 512,            // resolução da textura de detalhe
  grains: 18000,        // pontos de granulação
  lightAlpha: 0.035,    // grão claro (areia, pedrisco)
  darkAlpha: 0.06,      // grão escuro (terra úmida, desgaste)
  scuffs: 26,           // marcas de desgaste (rastros, manchas)
  gridAlpha: 0.04,      // grade tática nas bordas
  tilesPerRepeat: 2,    // cada repetição cobre 2×2 tiles do mapa
};

let cache: THREE.CanvasTexture | null = null;

/** textura neutra (cinza 50%): valores acima clareiam, abaixo escurecem o chão */
export function createBattlefieldDetail(): THREE.CanvasTexture {
  if (cache) return cache;
  const D = TERRAIN_DETAIL, S = D.size, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  // granulação (areia, pedras e desgaste)
  for (let i = 0; i < D.grains; i++) {
    g.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${D.lightAlpha})` : `rgba(0,0,0,${D.darkAlpha})`;
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  // marcas de desgaste: manchas e riscos curtos
  for (let i = 0; i < D.scuffs; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 6 + Math.random() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,0.07)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.05)'; g.lineWidth = 1 + Math.random() * 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60); g.stroke();
  }
  // grade tática sutil nas bordas
  g.strokeStyle = `rgba(255,255,255,${D.gridAlpha})`; g.lineWidth = 2; g.strokeRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace; // dado linear: 0,5 × 2 = cor original do terreno
  t.anisotropy = 8;                  // chão nítido com a câmera inclinada
  return (cache = t);
}

/** Liga o detalhe ao material do chão (multiplica a cor do mapa pela textura repetida). */
export function applyBattlefieldDetail(mat: THREE.MeshStandardMaterial, mapTiles: number, renderer?: THREE.WebGLRenderer) {
  const tex = createBattlefieldDetail();
  if (renderer) tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const repeat = mapTiles / TERRAIN_DETAIL.tilesPerRepeat;
  mat.onBeforeCompile = sh => {
    sh.uniforms.detailMap = { value: tex };
    sh.uniforms.detailRepeat = { value: repeat };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nuniform float detailRepeat;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= texture2D(detailMap, vMapUv * detailRepeat).rgb * 2.0;');
  };
  mat.customProgramCacheKey = () => 'battlefield-detail-' + repeat;
  mat.needsUpdate = true;
}
