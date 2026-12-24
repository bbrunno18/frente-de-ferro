/** Cenário do menu: fotos tiradas com o próprio motor do jogo (tools/arte/cenas.mjs), trocadas com fusão suave. */
const URLS = import.meta.glob('../assets/menu/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export type SceneId = 'campanha' | 'online' | string; // ou o id do mapa
export const sceneUrl = (id: SceneId) => URLS[`../assets/menu/${id}.webp`] ?? URLS['../assets/menu/campanha.webp'] ?? '';
/** miniatura do mapa; se ainda não houver foto, usa a cena da campanha */
export const THUMB = (id: string) => thumbUrl(id) || sceneUrl(id);
export const thumbUrl = (id: string) => URLS[`../assets/menu/${id}-mini.webp`] ?? '';

export class MenuScene {
  readonly el = document.createElement('div');
  private cur = ''; private want = '';
  constructor() { this.el.className = 'mm-scene'; this.el.setAttribute('aria-hidden', 'true'); }
  set(id: SceneId) {
    if (id === this.want) return; this.want = id;
    const im = new Image(); im.alt = ''; im.src = sceneUrl(id);
    im.decode().catch(() => undefined).then(() => {
      if (this.want !== id || this.cur === id) return; // o jogador já mudou de ideia
      this.cur = id; this.el.append(im); void im.offsetWidth; im.classList.add('on');
      setTimeout(() => { for (const x of [...this.el.children]) if (x !== im && this.el.lastElementChild === im) x.remove(); }, 700);
    });
  }
  /** adianta as outras cenas quando a rede estiver livre */
  preload(ids: SceneId[]) { setTimeout(() => ids.forEach(i => { new Image().src = sceneUrl(i); }), 1500); }
}
