/* Sympo home-screen app: keeps the page on this device so it opens without a connection.
 * The page is one self-contained file, so there are no pieces to get out of step: the newest copy that loaded wins.
 * Boards never pass through here; they live in this device's own storage (IndexedDB), as in the Mac app. */
const VERSION = "__VERSION__";
const CACHE = "sympo-app-" + VERSION;
const PAGE = "./";
const SHELL = [PAGE, "manifest.webmanifest", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png"];
const WAIT_MS = 4000;   // on a slow network, open the kept copy rather than a blank screen

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload", credentials: "same-origin" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("sympo-app-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function keep(res) {
  if (res && res.ok && res.type === "basic") { const c = await caches.open(CACHE); await c.put(PAGE, res.clone()); }
  return res;
}

async function openPage(request) {
  const kept = await caches.open(CACHE).then(c => c.match(PAGE));
  const live = fetch(request).then(keep);
  if (!kept) return live;
  // A sign-in page (the login service answers with a redirect) passes straight through, so an expired session asks
  // you to sign in again instead of silently showing an old copy forever. No network or a slow one: the kept copy.
  const timer = new Promise(r => setTimeout(() => r(null), WAIT_MS));
  try {
    const res = await Promise.race([live, timer]);
    return res || kept;
  } catch { return kept; }
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/cdn-cgi/")) return;   // model APIs, sign-in: hands off
  if (req.mode === "navigate") { e.respondWith(openPage(req)); return; }
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
});
