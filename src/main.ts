import { initDevice } from './device';
import { DEMO, DEMO_IDS } from './demo';
import { Rank } from './systems/Rank';
import './style.css';
import './menu.css';
import './hud.css';
import { Capacitor } from '@capacitor/core';
import { setupNative } from './native';
import { MatchOpts } from './config';
import { GameView } from './scenes/GameView';
import { Menu } from './ui/Menu';
import { music } from './audio/Music';
import { initI18n } from './i18n';
import { preloadModels } from './ui/models';
import { missionOpts } from './campaign/missions';
import { Storage } from './systems/Storage';
import { sfx } from './audio/Sfx';
import { voice } from './audio/Voice';
import { License, check } from './premium/License';

let game: GameView | null = null;
let menu: Menu;

function startMatch(o: Omit<MatchOpts, 'onExit'>) {
  if (o.net) Rank.startOnline(o);
  menu.hide();
  document.getElementById('app')!.classList.add('playing');
  // tela cheia no navegador (no app nativo o Capacitor já cuida disso)
  if (!Capacitor.isNativePlatform()) document.documentElement.requestFullscreen?.().catch(() => undefined);
  const opts: MatchOpts = {
    ...o,
    onExit: () => {
      const g = game; game = null;
      setTimeout(() => { g?.destroy(); document.getElementById('app')!.classList.remove('playing'); menu.show(); if (DEMO && DEMO_IDS.every(id => (Storage.data.campaign[id] ?? 0) > 0) && o.mission) menu.openDemoEnd(); else if (o.mission) menu.openCampaign(); }, 0);
    },
    onNext: m => {
      const g = game; game = null;
      setTimeout(() => {
        g?.destroy();
        startMatch(missionOpts(m));
      }, 0);
    },
  };
  game = new GameView(opts, document.getElementById('game')!);
}

async function boot() {
  initDevice();
  await Storage.load();
  License.init();
  initI18n(Storage.data.lang);
  await preloadModels(); // modelos .glb (se falhar, o jogo usa os procedurais)
  sfx.setVolume(Storage.data.volume);
  music.setVolume(Storage.data.muted ? 0 : Storage.data.musicVolume);
  sfx.setMuted(Storage.data.muted);
  voice.prepare();
  menu = new Menu(document.getElementById('app')!, startMatch);
  // link de ativação recebido depois do pagamento: …/jogar/#ativar=FF1…
  const activate = () => {
    const m = location.hash.match(/^#ativar=(.*)$/); if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (check(m[1])) { License.activate(m[1]); menu.openFull(undefined, { justBought: true }); }
    else menu.openFull(undefined, { error: 'O link veio incompleto. Copie o código inteiro da mensagem e cole aqui.' });
  };
  activate(); window.addEventListener('hashchange', activate);
  requestAnimationFrame(() => document.getElementById('boot-screen')?.classList.add('gone'));
  void Rank.flush(); // resultados de partidas jogadas sem internet
  await setupNative({
    game: () => game,
    closeTop: () => menu.back(),
    toast: t => { const d = document.createElement('div'); d.className = 'os-toast'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 1900); },
  });
  // bloqueia gestos de zoom/menu do navegador
  for (const ev of ['gesturestart', 'gesturechange', 'contextmenu']) document.addEventListener(ev, e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  if (!DEMO && import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

void boot();
