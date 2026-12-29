// Monta o endereço público inteiro em dist-site/: a página do jogo na raiz e o jogo em /jogar.  Uso: npm run build:site
import { execSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
const run = c => execSync(c, { stdio: 'inherit' });
run('npx vite build'); run('npx vite build --config vite.site.config.ts');
rmSync('dist-site/jogar', { recursive: true, force: true }); cpSync('dist', 'dist-site/jogar', { recursive: true }); for (const p of ['privacidade.html', 'termos.html']) cpSync('public/' + p, 'dist-site/' + p);
