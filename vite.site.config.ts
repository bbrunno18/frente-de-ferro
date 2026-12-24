import { defineConfig } from 'vite';
/** Site do jogo (a página de apresentação e venda). O jogo é construído à parte e vai para /jogar: ver scripts/site.mjs */
export default defineConfig({ root: 'site', base: './', publicDir: 'public', server: { host: true, port: 5174 }, build: { outDir: '../dist-site', emptyOutDir: true, assetsInlineLimit: 2048 } });
