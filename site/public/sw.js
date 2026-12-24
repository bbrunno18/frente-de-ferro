// O jogo morava neste endereço e deixou um service worker instalado. Este só limpa o antigo e se remove; o do jogo agora fica em /jogar/.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('frente-de-ferro-v')) await caches.delete(k);
  await self.registration.unregister();
  // recarrega só a página do site: quem já está jogando não é interrompido
  for (const c of await self.clients.matchAll({ type: 'window' })) if (!c.url.includes('/jogar/')) c.navigate(c.url).catch(() => undefined);
})()));
