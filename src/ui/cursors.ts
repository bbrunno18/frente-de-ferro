/** Cursores de mouse do campo de batalha: o ponteiro já diz o que o clique vai fazer. */
const svg = (body: string, x: number, y: number, fallback: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${body}</svg>`)}") ${x} ${y}, ${fallback}`;
const line = (d: string, c: string, w = 2.4) => `<path d='${d}' fill='none' stroke='#0b0a08' stroke-width='${w + 2.4}' stroke-linecap='round'/><path d='${d}' fill='none' stroke='${c}' stroke-width='${w}' stroke-linecap='round'/>`;
export const CURSORS = {
  normal: svg(`<path d='M4 3 L4 23 L9.5 18 L13 26 L17 24.3 L13.6 16.6 L21 16 Z' fill='#e9e2cc' stroke='#14110c' stroke-width='1.8' stroke-linejoin='round'/>`, 4, 3, 'default'),
  select: svg(line('M5 11 V5 H11 M21 5 H27 V11 M27 21 V27 H21 M11 27 H5 V21', '#9fdc8c'), 16, 16, 'pointer'),
  move: svg(line('M16 4 V11 M16 21 V28 M4 16 H11 M21 16 H28', '#9fdc8c') + `<circle cx='16' cy='16' r='2' fill='#9fdc8c' stroke='#0b0a08'/>`, 16, 16, 'move'),
  attack: svg(line('M16 2 V10 M16 22 V30 M2 16 H10 M22 16 H30', '#ff5a44') + `<circle cx='16' cy='16' r='9' fill='none' stroke='#0b0a08' stroke-width='4.4'/><circle cx='16' cy='16' r='9' fill='none' stroke='#ff5a44' stroke-width='2.2'/>`, 16, 16, 'crosshair'),
  noattack: svg(`<circle cx='16' cy='16' r='10' fill='none' stroke='#0b0a08' stroke-width='5'/><circle cx='16' cy='16' r='10' fill='none' stroke='#b9b2a0' stroke-width='2.4'/>` + line('M9 23 L23 9', '#b9b2a0'), 16, 16, 'not-allowed'),
  board: svg(line('M16 4 V19 M9 13 L16 20 L23 13 M6 27 H26', '#e7c45a'), 16, 16, 'copy'),
  target: svg(line('M16 2 V8 M16 24 V30 M2 16 H8 M24 16 H30', '#ffc24a') + `<circle cx='16' cy='16' r='11' fill='none' stroke='#ffc24a' stroke-width='2'/><circle cx='16' cy='16' r='4' fill='none' stroke='#ffc24a' stroke-width='2'/>`, 16, 16, 'crosshair'),
};
export type CursorName = keyof typeof CURSORS;
