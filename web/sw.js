// The editor's service worker: it keeps the editor usable without a network. When it installs, it
// stores every file of its build, the Python engine's runtime included; after that the editor's
// files come from there. The page itself is fetched from the network whenever there is one, so a new
// build is seen at once; its worker replaces this one when no page of the old build is open.
// The build (offline.ts) fills in BUILD: { version, files }.
const BUILD = self.__BUILD__
const CACHE = 'kabelschau-' + BUILD.version

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(BUILD.files)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('kabelschau-') && name !== CACHE) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match('index.html', { cacheName: CACHE, ignoreVary: true })) ?? Response.error()))
    return
  }
  // every file is this site's own, so a Vary: Origin on the stored copy does not matter
  event.respondWith(caches.match(request, { cacheName: CACHE, ignoreVary: true }).then(hit => hit ?? fetch(request)))
})
