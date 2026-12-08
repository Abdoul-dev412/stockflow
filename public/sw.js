// Service Worker de StockFlow : enveloppe de l'application hors ligne.
// Il ne met en cache que l'enveloppe publique « /app », les fichiers compilés, les icônes et le manifeste.
// Il n'intercepte jamais /sync/, ni les requêtes non GET, et ne conserve aucune page authentifiée.
// À modifier : incrémenter VERSION pour que les navigateurs renouvellent le cache.

const VERSION = 'v2';
const CACHE = `stockflow-shell-${VERSION}`;
const SHELL = '/app';
const STATIC_PATTERN = /^\/(build\/|icons\/|manifest\.json$)/;

self.addEventListener('install', (event) => {
    event.waitUntil(precacheShell());
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();

        await Promise.all(
            names
                .filter((name) => name.startsWith('stockflow-shell-') && name !== CACHE)
                .map((name) => caches.delete(name)),
        );

        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const { request } = event;

    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);

    if (url.origin !== self.location.origin || url.pathname.startsWith('/sync/')) {
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request, url));

        return;
    }

    if (STATIC_PATTERN.test(url.pathname)) {
        event.respondWith(cacheFirst(request));
    }
});

/** Télécharge l'enveloppe et les fichiers compilés qu'elle référence, pour être prêt hors ligne dès l'installation. */
async function precacheShell() {
    const cache = await caches.open(CACHE);
    const response = await fetch(SHELL, { cache: 'reload', credentials: 'same-origin' });

    if (!response.ok) {
        throw new Error('Enveloppe indisponible');
    }

    const html = await response.clone().text();
    await cache.put(SHELL, response);

    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => new URL(match[1], self.location.origin))
        .filter((url) => url.origin === self.location.origin && STATIC_PATTERN.test(url.pathname))
        .map((url) => url.pathname + url.search);

    await Promise.allSettled([...new Set(assets)].map((asset) => cache.add(asset)));
}

/** Réseau d'abord ; si le réseau est coupé, on renvoie l'enveloppe de l'application hors ligne. */
async function handleNavigation(request, url) {
    try {
        const response = await fetch(request);

        if (url.pathname === SHELL && response.ok) {
            const cache = await caches.open(CACHE);
            cache.put(SHELL, response.clone());
        }

        return response;
    } catch {
        const cache = await caches.open(CACHE);

        return (await cache.match(SHELL)) ?? Response.error();
    }
}

/** Les fichiers compilés ont des noms à empreinte : on peut les servir depuis le cache en priorité. */
async function cacheFirst(request) {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);

    if (cached) {
        return cached;
    }

    const response = await fetch(request);

    if (response.ok) {
        cache.put(request, response.clone());
    }

    return response;
}