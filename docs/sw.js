// Arena Royale service worker: caches the whole game so repeat loads and
// offline play are fast.
// Bump CACHE (and the version number) on every release that changes a file in
// FILES or any code file. Old caches are deleted on activate.
// Code and pages (html, js, css) are network-first so a new release reaches
// players right away; models, sounds and vendor files are cache-first.
const CACHE = 'arena-royale-v12';

const FILES = [
  './',
  './index.html',
  './game.js',
  './assets/hud/fire.jpg',
  './assets/hud/gren.jpg',
  './assets/hud/reload.jpg',
  './assets/hud/jump.jpg',
  './assets/hud/crouch.jpg',
  './assets/hud/swap.jpg',
  './assets/hud/joy.jpg',
  './vendor/three/build/three.module.min.js',
  './vendor/three/examples/jsm/loaders/GLTFLoader.js',
  './vendor/three/examples/jsm/utils/BufferGeometryUtils.js',
  './vendor/three/examples/jsm/utils/SkeletonUtils.js',
  './assets/models/hero.glb',
  './assets/models/kenney-characters/bodies/character-small.glb',
  './assets/models/kenney-characters/bodies/character-medium.glb',
  './assets/models/kenney-characters/bodies/character-large.glb',
  './assets/models/kenney-characters/bodies/character-feminine.glb',
  './assets/models/kenney-characters/skins/adventurer.png',
  './assets/models/kenney-characters/skins/criminal-masculine.png',
  './assets/models/kenney-characters/skins/skater-masculine.png',
  './assets/models/kenney-characters/skins/skater-feminine.png',
  './assets/models/building-type-a.glb',
  './assets/models/building-type-b.glb',
  './assets/models/building-type-c.glb',
  './assets/models/building-type-d.glb',
  './assets/models/building-type-e.glb',
  './assets/models/building-type-f.glb',
  './assets/models/building-type-g.glb',
  './assets/models/building-type-h.glb',
  './assets/models/fence_simple.glb',
  './assets/models/log.glb',
  './assets/models/plant_bush.glb',
  './assets/models/plant_bushLarge.glb',
  './assets/models/rock_largeA.glb',
  './assets/models/rock_smallA.glb',
  './assets/models/rock_tallA.glb',
  './assets/models/stone_tallA.glb',
  './assets/models/tent_smallClosed.glb',
  './assets/models/tree-large.glb',
  './assets/models/tree_default.glb',
  './assets/models/tree_fat.glb',
  './assets/models/tree_oak.glb',
  './assets/models/tree_palmTall.glb',
  './assets/models/tree_pineRoundA.glb',
  './assets/models/tree_pineTallA.glb',
  './assets/models/Textures/colormap.png',
  './assets/sounds/wood01.ogg',
  './assets/sounds/stone01.ogg',
  './assets/sounds/gravel.ogg',
  './assets/sounds/leaves01.ogg',
  './assets/sounds/click_001.wav',
  './assets/sounds/confirmation_001.wav',
  './assets/sounds/drop_001.wav',
  './assets/sounds/error_001.wav'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(FILES);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isCode(url) {
  return url.pathname === '/' || /\.(html?|js|css)$/.test(url.pathname) || url.pathname.endsWith('/');
}

function networkFirst(req) {
  return fetch(req).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) {
      if (hit) return hit;
      throw new Error('offline and not cached');
    });
  });
}

function cacheFirst(req) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
      }
      return res;
    });
  });
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || isCode(url)) {
    event.respondWith(networkFirst(req));
  } else {
    event.respondWith(cacheFirst(req));
  }
});
