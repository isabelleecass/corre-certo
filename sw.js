/* Corre Certo — service worker
   A CADA ATUALIZAÇÃO do app, mude a VERSAO (v2 → v3 → ...).
   Sem isso o celular continua usando os arquivos antigos guardados. */
const VERSAO = 'v18';
const CACHE = 'corre-certo-' + VERSAO;
// Biblioteca do Supabase (versão fixa no dados.js): guardada na primeira vez que carrega
const CDN = 'corre-certo-cdn';

// Caminhos relativos ao sw.js, então funciona em usuario.github.io/corre-certo/
const ARQUIVOS = [
  './',
  './index.html',
  './config.js',
  './dados.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './fonts/inter-400.woff2',
  './fonts/inter-500.woff2',
  './fonts/inter-600.woff2',
  './fonts/inter-700.woff2',
  './fonts/space-grotesk-500.woff2',
  './fonts/space-grotesk-600.woff2',
  './fonts/space-grotesk-700.woff2'
];

// Instala: baixa tudo de novo da rede (ignora o cache HTTP do GitHub Pages) e guarda.
// Não chama skipWaiting: a versão nova fica esperando até a pessoa tocar na barra.
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(u => new Request(u, { cache: 'reload' }))))
  );
});

// Ativa: apaga os caches de versões antigas
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('corre-certo-') && k !== CACHE && k !== CDN).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// A página manda isso quando a pessoa toca em "atualizar"
self.addEventListener('message', e => {
  if (e.data === 'ATUALIZAR') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Supabase-js do jsdelivr: cache primeiro (a URL tem versão fixa, nunca muda)
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(CDN).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    }));
    return;
  }

  // Resto de fora (API do Supabase etc.): direto pra rede, sem cache
  if (url.origin !== location.origin) return;

  // Arquivos do app: cache primeiro
  const raiz = new URL('./', self.registration.scope).pathname;
  if (req.mode === 'navigate' && (url.pathname === raiz || url.pathname === raiz + 'index.html')) {
    // Abrir o app (inclusive ./?tab=mes) usa o index.html guardado
    e.respondWith(caches.match('./index.html', { cacheName: CACHE }).then(hit => hit || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req)));
});

/* ===== Lembrete (Web Push) ===== */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Bora lançar o corre de ontem?', {
    body: d.body || 'Toca aqui pra abrir na aba Hoje.',
    icon: './icons/icon-192.png',
    tag: d.tag || 'lembrete',        // um lembrete novo substitui o anterior em vez de empilhar
    renotify: true,
    data: { url: d.url || './?tab=hoje' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const alvo = new URL((e.notification.data && e.notification.data.url) || './?tab=hoje', self.registration.scope).href;
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = janelas.find(c => c.url.startsWith(self.registration.scope));
    if (app) {
      // App já aberto: pede pra ir pra aba da notificação (Hoje ou Contas) e traz pra frente
      app.postMessage({ tipo: 'abrir', tab: new URL(alvo).searchParams.get('tab') || 'hoje' });
      try { await app.focus(); } catch (err) {}
      return;
    }
    await self.clients.openWindow(alvo);
  })());
});
