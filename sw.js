// WebAfiliados — Service Worker v2
const CACHE_NAME = 'webafiliados-pwa-v2';

const ASSETS = [
  './sw.js',
];

// O app pode ficar numa subpasta (GitHub Pages), então os caminhos partem do escopo do SW
const ICON  = new URL('icons/icon-192x192.png', self.registration.scope).href;
const BADGE = new URL('icons/badge-72x72.png', self.registration.scope).href;

function notifyClients(msg) {
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
    clientList.forEach((client) => client.postMessage(msg));
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.hostname.includes('railway.app') || url.hostname.includes('webafliados.shop')) {
    event.respondWith(fetch(event.request));
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

// ── Push: recebe notificação do servidor ─────────────────────────────────
// IMPORTANTE (iOS): showNotification() precisa ser a PRIMEIRA coisa a rodar
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'WebAfiliados', body: event.data ? event.data.text() : 'Nova notificação!' };
  }

  const title = data.title || 'WebAfiliados';
  const body  = data.body  || 'Você tem uma nova notificação!';

  const options = {
    body,
    icon: ICON,
    badge: BADGE,
    tag: data.tag || 'webafiliados',
    data: { url: data.data?.url || self.registration.scope },
    actions: data.actions || [],
  };

  event.waitUntil(
    self.registration.showNotification(title, options).catch(() => {})
  );

  notifyClients({ type: 'push', title, body });
});

// ── Clique na notificação: reaproveita a janela do app se já estiver aberta
// (navegando ela para a URL do push), ou abre uma nova se não existir.
// Importante para PWA instalado: quando o app está apenas minimizado (não
// fechado), o sistema tende a reaproveitar a janela existente ao clicar na
// notificação — se só chamarmos clients.openWindow(), o app volta pra
// frente mas continua na tela antiga, sem navegar para o prompt do push.
// Navegando explicitamente a janela existente resolve isso.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = (event.notification.data && event.notification.data.url)
    ? event.notification.data.url
    : self.registration.scope;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('navigate' in client) {
          return client.navigate(targetUrl).then((navigatedClient) => {
            return navigatedClient ? navigatedClient.focus() : client.focus();
          }).catch(() => client.focus());
        }
        return client.focus();
      }
      return clients.openWindow(targetUrl);
    })
  );
});
