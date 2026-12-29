// Service worker mínimo: cache do app shell (stale-while-revalidate) para uso offline como PWA.
const CACHE = 'ffr-jogar-v3';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './manifest.webmanifest', './icon-192.png']).catch(() => undefined))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith('ffr-jogar-')).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin) || new URL(req.url).pathname.includes('/api/')) return; // a loja nunca vem do cache
  // a página vem sempre da rede, para a versão nova aparecer na hora; sem internet, usa a guardada
  if (req.mode === 'navigate') { e.respondWith(fetch(req).then(r => { if (r.ok) { const k = r.clone(); caches.open(CACHE).then(c => c.put(req, k)); } return r; }).catch(() => caches.match(req).then(h => h || caches.match('./')))); return; }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req);
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
