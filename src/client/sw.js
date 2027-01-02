// Keeps a copy of the site on the phone, so that it opens with no signal instead of a blank page.
// The build fills in its own name and files. See vite.config.ts.
const BUILD = '__BUILD__';
const FILES = ['__FILES__'];
const PATIENCE = 3000;

addEventListener('install', (e) => {
  skipWaiting();
  e.waitUntil(keep());
});

async function keep() {
  const cache = await caches.open(BUILD);
  await Promise.all(['/', ...FILES].map(async (url) => {
    // A file's name changes whenever the file does, so only new ones need fetching.
    const res = (url !== '/' && (await caches.match(url))) || (await fetch(url));
    // Asked for a file it does not have, the server answers with the page.
    const page = res.headers.get('content-type')?.startsWith('text/html');
    if (!res.ok || page !== (url === '/')) throw new Error(`Could not keep ${url}`);
    await cache.put(url, res);
  }));
}

// The map of the zone is not part of any version. The page looks after it. See map/kept.ts.
addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((name) => name !== BUILD && name !== 'map').map((name) => caches.delete(name)))),
));

addEventListener('fetch', (e) => {
  const { pathname, origin } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  // The page itself, at / or at a game code.
  if (e.request.mode === 'navigate' && /^\/[^/.]*$/.test(pathname)) e.respondWith(open(e.request));
  else if (FILES.includes(pathname)) e.respondWith(caches.match(pathname).then((kept) => kept ?? fetch(e.request)));
});

/** The newest page if it comes soon. Otherwise the kept one, which connects as soon as it can. */
async function open(request) {
  const kept = await caches.match('/');
  if (!kept) return fetch(request);
  const late = new Promise((done) => setTimeout(done, PATIENCE, kept));
  return Promise.race([fetch(request).then((res) => (res.status >= 500 ? kept : res)), late]).catch(() => kept);
}

// ---- news of a planned game, for whoever asked for it --------------------------------
// See `Note` in shared/protocol.ts, and remind.ts.

const SITE = '__SITE__';

function told({ kind, at }) {
  const time = at && new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (kind === 'meet') return `Planned for ${new Date(at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')} at ${time}.`;
  if (kind === 'soon') return `It starts at ${time}.`;
  return kind === 'now' ? 'It can start at any moment.' : 'It has begun.';
}

addEventListener('push', (e) => e.waitUntil(tell(e.data.json())));

/** Pages that show this game. Each has to say so itself, as the address here is the one it was opened with. */
async function showing(code) {
  const pages = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  const games = await Promise.all(pages.map((page) => new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => done(e.data);
    // One that is asleep does not answer.
    setTimeout(done, 500);
    page.postMessage('game', [port2]);
  })));
  return pages.filter((_, i) => games[i] === code);
}

async function tell(note) {
  const open = (await showing(note.code)).some((page) => page.visibilityState === 'visible');
  // Safari takes the leave away from websites that are sent something and show nothing.
  const strict = !('userAgentData' in navigator) && /AppleWebKit/.test(navigator.userAgent);
  if (open && !strict) return;
  await registration.showNotification(note.host ? `${SITE} with ${note.host}` : SITE, {
    body: told(note), tag: note.code, renotify: true, silent: open, icon: '/icon-192.png', data: { code: note.code },
  });
}

addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { code } = e.notification.data;
  e.waitUntil(showing(code).then(([page]) => (page ? page.focus() : clients.openWindow(`/${code}`))));
});
