/** Ícones da partida, desenhados em estêncil: iguais em todo aparelho (emoji muda de cara em cada um). */
const P: Record<string, string> = {
  oil: '<path d="M5 3.500h14v2.200l-1 .8v3l1 .8v3.400l-1 .8v3l1 .8v2.200H5v-2.200l1-.8v-3l-1-.8v-3.400l1-.8v-3l-1-.8z"/><path d="M12 8c1.900 2.500 2.800 4 2.800 5.300a2.800 2.800 0 0 1-5.600 0C9.200 12 10.100 10.500 12 8z" fill="var(--hole,#1a1d13)"/>',
  menu: '<path d="M4 6h16v2.600H4zm0 5h16v2.600H4zm0 5h16v2.600H4z"/>',
  box: '<path d="M3 3h6v2.500H5.500V9H3zm12 0h6v6h-2.500V5.500H15zM3 15h2.500v3.500H9V21H3zm15.500 0H21v6h-6v-2.500h3.500z"/><path d="M9.500 9.500h5v5h-5z"/>',
  army: '<path d="M4 10.500C4 6 7.500 3.500 12 3.500s8 2.500 8 7l1.500 1V13h-19v-1.500z"/><path d="M6 15h12l-1.500 5.500h-9z"/>',
  attack: '<path d="M12 2l2 3.500V9h-4V5.500zM10 10.500h4V18h-4zM8 19.500h8V22H8z"/><path d="M4 7l2 2.500V16H3V9.500zM20 7l1 2.500V16h-3V9.500z"/>',
  stop: '<path d="M8 2.500h8L21.500 8v8L16 21.500H8L2.500 16V8z"/><path d="M7 10.500h10v3H7z" fill="var(--hole,#1a1d13)"/>',
  sell: '<path d="M4 3h16v5l-2 2 2 2v9H4v-9l2-2-2-2z"/><path d="M7.500 10.700h9v2.600h-9z" fill="var(--hole,#1a1d13)"/>',
  repair: '<path d="M20.500 7.200l-3.300 3.300-2.700-.9-.8-2.600L17 3.700a5.500 5.500 0 0 0-7.200 7L3 17.500 6.500 21l6.800-6.800a5.500 5.500 0 0 0 7.200-7z"/>',
  rally: '<path d="M5 2h2.600v20H5z"/><path d="M9 3.500h11l-3 4 3 4H9z"/>',
  patrol: '<path d="M7.500 3v3.500H18V9H7.500v3.500L2.500 7.700zM16.500 11.500v3.500H6v2.500h10.500V21l5-4.800z"/>',
  hold: '<path d="M12 2l8.500 3v6.500c0 5-3.500 8.500-8.500 10.500-5-2-8.500-5.500-8.500-10.500V5z"/><path d="M10.700 7h2.600v10h-2.600z" fill="var(--hole,#1a1d13)"/>',
  unload: '<path d="M10.500 2h3v8.500H18L12 17l-6-6.500h4.500zM3.500 18.500h17V22h-17z"/>',
  pulse: '<path d="M12 1.500c.9 0 1.400 1.600 1.500 3.500L22 9.500v2.600l-8.600-1.300-.5 6 3 2.200V21L12 20l-3.900 1v-2l3-2.200-.5-6L2 12.100V9.500L10.500 5c.1-1.900.6-3.500 1.500-3.500z"/>',
  barrage: '<path d="M12 1l2.200 6.300L20 4l-2.600 6L23 12l-5.600 2 2.600 6-5.800-3.300L12 23l-2.200-6.300L4 20l2.600-6L1 12l5.600-2L4 4l5.800 3.300z"/>',
  power: '<path d="M13.500 1.500L4 13.500h6l-1.500 9L19 9.500h-6.500z"/>',
  lock: '<path d="M7 10V7a5 5 0 0 1 10 0v3h2v11H5V10zm2.400 0h5.200V7a2.600 2.600 0 0 0-5.200 0z"/>',
  close: '<path d="M5.500 3.500L12 10l6.500-6.500 2 2L14 12l6.500 6.500-2 2L12 14l-6.500 6.500-2-2L10 12 3.500 5.500z"/>',
  up: '<path d="M12 3l8 8h-4.500v4h-7v-4H4zM8.500 17h7v3.500h-7z"/>',
};
export const glyph = (k: string) => `<svg class="gl" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${P[k] ?? ''}</svg>`;
/** tira o símbolo do começo de um texto ("▶ Continuar" → "Continuar") */
export const plain = (s: string) => s.replace(/^(?:[\p{Extended_Pictographic}\u2190-\u21ff\u2300-\u23ff\u2500-\u27bf\u27f0-\u27ff\u2b00-\u2bff]\ufe0f?\s*)+/u, '');
