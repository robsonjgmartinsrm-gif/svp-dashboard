// Network first, without a site cache: never intercept confirmation links,
// third-party SDKs, Supabase responses or participant data.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      url.origin !== self.location.origin || url.pathname !== '/' || url.search) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bolão dos Amigos</title><style>body{font:1rem system-ui,sans-serif;color:#211631;background:#f5f3f9;padding:2rem}</style><main><h1>Você está sem conexão</h1><p>Conecte-se à internet para acessar o Bolão dos Amigos.</p><a href="/">Tentar novamente</a></main>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )));
});

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let game;
  try { game = event.data?.json()?.game; } catch { return; }
  if (typeof game !== 'string' || !/^[a-f0-9-]{36}$/i.test(game)) return;
  event.waitUntil(self.registration.showNotification('Jogo efetivado', {
    body: 'Um novo jogo foi registrado no seu bolão. Toque para conferir.',
    icon: '/bolao-192.png',
    tag: 'bolao-jogo-' + game,
    renotify: false
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/', self.location.origin).href;
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const home = tabs.find(client => client.url === target);
    if (home) return home.focus();
    return self.clients.openWindow(target);
  })());
});
