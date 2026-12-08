// Live requires internet. Remove v1 cached local-only app.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('treningscup-')).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));

// HSK Arena v4.6.1: network-first page; no local app cache.
