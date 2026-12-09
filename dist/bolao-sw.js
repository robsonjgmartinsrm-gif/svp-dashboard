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
