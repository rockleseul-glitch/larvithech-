// Service worker de LARVITECH : met l'application en cache pour qu'elle s'ouvre sans connexion.
// Le nom du cache contient une empreinte du contenu des fichiers : dès qu'un fichier change,
// un nouveau cache est créé et l'ancien est supprimé. Les données de l'utilisateur (IndexedDB)
// ne sont jamais touchées par ce fichier.
const VERSION = '0.6.0';
const EMPREINTE = 'c908aad16c';
const CACHE = `larvitech-${VERSION}-${EMPREINTE}`;

const FICHIERS = [
  './',
  './index.html',
  './app.js',
  './app.css',
  './manifest.webmanifest',
  './assets/images/accueil-600.webp',
  './assets/images/accueil-960.webp',
  './assets/images/logo-320.webp',
  './assets/images/logo-640.webp',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-64.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  // Tout ou rien : si un fichier manque, cette version n'est pas installée.
  // `cache: 'reload'` oblige à télécharger la version actuelle sur le serveur, sans réutiliser
  // une copie ancienne gardée par le navigateur (sinon une mise à jour pourrait mélanger
  // des fichiers de deux versions).
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(FICHIERS.map(async (fichier) => {
      const reponse = await fetch(new Request(fichier, { cache: 'reload' }));
      if (!reponse.ok) throw new Error(`Fichier indisponible : ${fichier} (${reponse.status})`);
      await cache.put(fichier, reponse);
    })))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((noms) => Promise.all(noms.filter((n) => n.startsWith('larvitech-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// La nouvelle version s'active seulement quand l'utilisateur le décide (bouton « Mettre à jour »),
// pour ne jamais changer le code en plein milieu d'une saisie.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET') return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const enCache = await cache.match(requete, { ignoreSearch: true });
      if (enCache) return enCache;
      try {
        return await fetch(requete);
      } catch (e) {
        if (requete.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
        return Response.error();
      }
    })
  );
});
