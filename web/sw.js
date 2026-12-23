// The editor's service worker: it keeps the editor usable without a network. When it installs, it
// stores every file of its build, the Python engine's runtime included; after that the editor's
// files come from there. The page itself is fetched from the network whenever there is one, so a new
// build is seen at once; its worker replaces this one when no page of the old build is open.
// Until then several builds are about: a page may be of a build newer than this worker, or older than
// the files on the server, so a file is also looked for in what the other builds have stored.
// The build (offline.ts) fills in BUILD: { version, files }, each file with what its content must be.
const BUILD = self.__BUILD__
const CACHE = 'kabelschau-' + BUILD.version

// A file may be used again for ten minutes on GitHub Pages, so of two builds close together the browser, or a
// server between, may still give the page of the first for the second. Kept as it is, it asks for a script this
// build does not have, and offline stays blank. So each file is checked, and asked for past those copies where
// it is not this build's. A build that cannot be had whole is not installed; the next visit tries again.
async function store(cache, [file, integrity]) {
  const res = await fetch(file, { integrity }).then(r => r.ok ? r : Promise.reject(r))
    .catch(() => fetch(file, { integrity, cache: 'reload' }))
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
  await cache.put(file, res)
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => Promise.all(Object.entries(BUILD.files).map(f => store(cache, f)))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // a page opened past the worker (a forced reload) may be of an older build: its files stay until the next time
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const name of open.length ? [] : await caches.keys()) {
      if (name.startsWith('kabelschau-') && name !== CACHE) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  // every file is this site's own, so a Vary: Origin on the stored copy does not matter
  const own = file => caches.match(file, { cacheName: CACHE, ignoreVary: true })
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request.url, { cache: 'no-cache', redirect: 'manual' })
      .catch(async () => (await own('index.html')) ?? Response.error()))
    return
  }
  event.respondWith((async () => (await own(request)) ?? (await caches.match(request, { ignoreVary: true })) ?? fetch(request))())
})
