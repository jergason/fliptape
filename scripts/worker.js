const prefix = 'fliptape-' + self.registration.scope + '-'
const cacheName = prefix + version
const urls = files.map(file => new URL(file, self.registration.scope).href)

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys
      .filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = request.url === self.registration.scope ? new URL('index.html', self.registration.scope).href : request.url
  if (request.method === 'GET' && urls.includes(url)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url) ?? fetch(request)))
  }
})
