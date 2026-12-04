/* Corre Certo — service worker
   A CADA ATUALIZAÇÃO do app, mude a VERSAO (v2 → v3 → ...).
   Sem isso o celular continua usando os arquivos antigos guardados. */
const VERSAO = 'v6';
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
  if (req.mode === 'navigate') {
    // Qualquer abertura da página (inclusive ./?tab=mes) usa o index.html guardado
    e.respondWith(caches.match('./index.html', { cacheName: CACHE }).then(hit => hit || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req)));
});
