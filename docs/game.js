// Arena Royale: single-player battle royale vs bots. Static site, no server.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/three/examples/jsm/utils/SkeletonUtils.js';

const $ = (id) => document.getElementById(id);
const A = './assets/';
const TAU = Math.PI * 2;
const MAP_R = 194;          // green island radius (about 390 m across)
const BOTS = 19;
const HERO_H = 1.8;         // hero height in metres
const FACE = Math.PI;       // the model is built facing +Z; rig yaw = body yaw + FACE
const MATCH_MAX = 270;      // seconds before the match is called
const ZONE = [
  { at: 60, r: 120, dur: 45 },
  { at: 140, r: 55, dur: 40 },
  { at: 215, r: 18, dur: 40 },
];
// slot = number key. ammo = which reserve pool it uses. pellets > 1 means a spread of shot.
// recoil = how far the aim kicks up per shot (radians). muzzle = barrel tip along +Z of the gun model.
const WEAPONS = {
  pistol: { name: 'Pistol', slot: 1, ammo: 'light', dmg: 22, rate: 0.36, mag: 12, reload: 1.1, spread: 0.018, range: 90, auto: false, pellets: 1, recoil: 0.03, muzzle: 0.22, head: true },
  smg: { name: 'SMG', slot: 2, ammo: 'light', dmg: 10, rate: 0.075, mag: 30, reload: 1.4, spread: 0.03, range: 70, auto: true, pellets: 1, recoil: 0.012, muzzle: 0.4, head: true },
  rifle: { name: 'Assault rifle', slot: 3, ammo: 'heavy', dmg: 15, rate: 0.12, mag: 30, reload: 1.7, spread: 0.03, range: 130, auto: true, pellets: 1, recoil: 0.02, muzzle: 0.72, head: true },
  shotgun: { name: 'Shotgun', slot: 4, ammo: 'shell', dmg: 9, rate: 0.85, mag: 6, reload: 2.2, spread: 0.085, range: 35, auto: false, pellets: 7, recoil: 0.07, muzzle: 0.74, head: true },
  sniper: { name: 'Sniper', slot: 5, ammo: 'heavy', dmg: 70, rate: 1.3, mag: 5, reload: 2.4, spread: 0.004, range: 400, auto: false, pellets: 1, recoil: 0.08, muzzle: 0.95, head: true, scope: true },
};
const WKEYS = Object.keys(WEAPONS);                       // slot order
const AMMO_CAP = { light: 150, heavy: 120, shell: 32 };
const PLAYER_MEDS = 3;                                    // medkits the player can carry
const AMMO_PACK = { light: 30, heavy: 20, shell: 8 };     // one ammo pickup
const GREN_CAP = 3, GREN_FUSE = 1.5, GREN_R = 6.5, GREN_DMG = 100;
// Bot skill levels. react = seconds before a new target is shot at; acc scales spread (lower is better);
// sight = how far a bot can see; cover = health under which it hides; flank = chance it comes from the side;
// memT = seconds it keeps searching where it last saw an enemy; heal = health under which it uses a medkit.
const DIFF = {
  easy: { name: 'Easy', skill: 0.2, react: [0.9, 1.5], acc: 1.7, sight: 30, cover: 25, flank: 0.1, memT: 0, heal: 40 },
  normal: { name: 'Normal', skill: 0.5, react: [0.45, 0.9], acc: 1.25, sight: 42, cover: 40, flank: 0.35, memT: 2, heal: 50 },
  hard: { name: 'Hard', skill: 0.85, react: [0.2, 0.4], acc: 0.85, sight: 56, cover: 55, flank: 0.75, memT: 3, heal: 60 },
};
const BOT_NAMES = ['Ace', 'Blaze', 'Crow', 'Dash', 'Echo', 'Frost', 'Ghost', 'Hawk', 'Ivy', 'Jet', 'Kite', 'Lynx', 'Mako', 'Nova', 'Onyx', 'Pike', 'Quill', 'Rook', 'Sable'];
const WTIER = { pistol: 1, smg: 2, shotgun: 3, sniper: 3, rifle: 4 };   // bots only swap up to a higher tier
// Skins are colour multipliers on the same soldier model. Index 0 is the plain model.
const SKINS = [
  { name: 'Natural', hex: 0xffffff }, { name: 'Orange', hex: 0xff9a3c }, { name: 'Blue', hex: 0x3a9bff }, { name: 'Green', hex: 0x7bd34e },
  { name: 'Purple', hex: 0xb06cff }, { name: 'Red', hex: 0xff5a6b }, { name: 'Teal', hex: 0x2ec4b6 }, { name: 'Gold', hex: 0xf2c14e },
];
let diff = DIFF[localStorage.getItem('arena-diff')] ? localStorage.getItem('arena-diff') : 'normal';
let playerSkin = +(localStorage.getItem('arena-skin') || 0);
if (!(playerSkin >= 0 && playerSkin < SKINS.length)) playerSkin = 0;
// The player's outfit: body, look, hat (+colour), backpack (+colour), shades. Saved in the browser.
function loadOutfit() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem('arena-outfit') || '{}') || {}; } catch (err) { o = {}; }
  const pick = (k, n) => (Number.isInteger(o[k]) && o[k] >= 0 && o[k] < n ? o[k] : 0);
  const char = pick('char', CHARS.length);
  return {
    char, body: CHARS[char].body, look: CHARS[char].look, hat: pick('hat', HAT_LIST.length),
    hatc: pick('hatc', SKINS.length), bag: pick('bag', 2), bagc: pick('bagc', SKINS.length), shades: pick('shades', 2),
  };
}
let playerOutfit = null;              // set after the character lists below
let showcaseOn = false;               // lobby Characters / Dress tab: the player is shown big in the preview box
const previewScene = new THREE.Scene();
previewScene.add(new THREE.HemisphereLight(0xdff3ff, 0x4a6b2f, 1.9));
const previewSun = new THREE.DirectionalLight(0xfff1d6, 1.4);
previewSun.position.set(2, 4, 3);
previewScene.add(previewSun);
const previewCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
let previewR = null, previewSize = '';
let bestScore = +(localStorage.getItem('arena-best') || 0) || 0;
let sens = Math.min(2, Math.max(0.4, (+localStorage.getItem('arena-sens') || 100) / 100));   // look sensitivity from the menu slider
let aimAssist = localStorage.getItem('arena-aim') !== 'off';
let botN = Math.min(BOTS, Math.max(4, +(localStorage.getItem('arena-bots') || BOTS) || BOTS));   // bots in the next match (lobby selector)
let soundOn = localStorage.getItem('arena-sound') !== 'off';
function playerName() { return (localStorage.getItem('arena-name') || '').trim().slice(0, 12) || 'You'; }
function bump(key, by) { localStorage.setItem(key, String((+localStorage.getItem(key) || 0) + by)); }                                 // Easy-mode aim assist (on by default)
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const TINTS = [0xff9a3c, 0x3a9bff, 0x7bd34e, 0xb06cff, 0xff5a6b, 0x2ec4b6, 0xf2c14e, 0x8d99ae, 0xff7ab6, 0x4c6ef5,
  0xa0522d, 0x5e8c31, 0x9b59b6, 0x1abc9c, 0xe67e22, 0x34495e, 0xc0392b, 0x16a085, 0xd35400, 0x2980b9];

// ---------- seeded layout and small helpers
function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LR = mulberry(20261231);
const lr = (a, b) => a + (b - a) * LR();
const rand = (a, b) => a + (b - a) * Math.random();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function lerpAng(a, b, t) { return a + angDiff(a, b) * t; }

// ---------- renderer, scene, camera
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const SKY = 0x9fd3f5;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 150, 380);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 700);
scene.add(new THREE.HemisphereLight(0xdff3ff, 0x4a6b2f, 1.7));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 220 });
sun.shadow.bias = -0.0012;
scene.add(sun, sun.target);
const world = new THREE.Group();
scene.add(world);

let quality = localStorage.getItem('arena-gfx') || (matchMedia('(pointer: coarse)').matches ? 'low' : 'high');
const coarse = matchMedia('(pointer: coarse)').matches;
const touchUI = coarse || navigator.maxTouchPoints > 0;
const dbg = { shots: 0, playerShots: 0, hits: 0, marks: 0, heals: 0, covers: 0, flanks: 0, god: false, frozen: false, cam: null };

function applyQuality() {
  const low = quality === 'low';
  renderer.setPixelRatio(low ? 0.7 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = !low;
  scene.fog.near = low ? 70 : 150;
  scene.fog.far = low ? 240 : 380;
  for (const o of obstacles) {
    if (o.lod) { o.off = low; if (o.obj) o.obj.visible = !low; }
  }
  $('gfx').textContent = 'Graphics: ' + (low ? 'Low' : 'High');
  resize();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------- toon look shared by every model
const gradTex = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
gradTex.minFilter = THREE.NearestFilter;
gradTex.magFilter = THREE.NearestFilter;
gradTex.needsUpdate = true;
const toonCache = new Map();
function toonize(mat) {
  if (toonCache.has(mat.uuid)) return toonCache.get(mat.uuid);
  const m = new THREE.MeshToonMaterial({
    color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
    map: mat.map || null,
    gradientMap: gradTex,
  });
  toonCache.set(mat.uuid, m);
  return m;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPH = new THREE.SphereGeometry(1, 8, 6);
const gunMat = new THREE.MeshToonMaterial({ color: 0x2d343b, gradientMap: gradTex });
const gunAcc = new THREE.MeshToonMaterial({ color: 0xff8a1f, gradientMap: gradTex });
const lootMat = {
  dark: gunMat, orange: gunAcc,
  olive: new THREE.MeshToonMaterial({ color: 0x9aa64a, gradientMap: gradTex }),
  yellow: new THREE.MeshToonMaterial({ color: 0xf2d24e, gradientMap: gradTex }),
  white: new THREE.MeshToonMaterial({ color: 0xf4f4f4, gradientMap: gradTex }),
  red: new THREE.MeshToonMaterial({ color: 0xe0413a, gradientMap: gradTex }),
  blue: new THREE.MeshToonMaterial({ color: 0x3a7bd5, gradientMap: gradTex }),
  light: new THREE.MeshToonMaterial({ color: 0xbfe0ff, gradientMap: gradTex }),
};
const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd35a });
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
const bloodMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });

// ---------- loading
const gltfLoader = new GLTFLoader();
const gltfs = {};
const rawSounds = {};
const MODEL_KEYS = [
  'hero',
  'building-type-a', 'building-type-b', 'building-type-c', 'building-type-d',
  'building-type-e', 'building-type-f', 'building-type-g', 'building-type-h',
  'tree-large', 'tree_default', 'tree_fat', 'tree_oak', 'tree_palmTall', 'tree_pineRoundA', 'tree_pineTallA',
  'rock_largeA', 'rock_smallA', 'rock_tallA', 'stone_tallA',
  'plant_bush', 'plant_bushLarge', 'log', 'fence_simple', 'tent_smallClosed',
];
// Characters: CC0 Kenney bodies (same 45-joint rig as the hero, so the same clips work) and skin textures.
const BODY_LIST = [
  { name: 'Small', key: 'hero' },
  { name: 'Medium', key: 'body-medium', file: 'kenney-characters/bodies/character-medium.glb' },
  { name: 'Large', key: 'body-large', file: 'kenney-characters/bodies/character-large.glb' },
  { name: 'Large F', key: 'body-feminine', file: 'kenney-characters/bodies/character-feminine.glb' },
];
const LOOK_LIST = [
  { name: 'Plain' },
  { name: 'Adventurer', file: 'kenney-characters/skins/adventurer.png' },
  { name: 'Criminal', file: 'kenney-characters/skins/criminal-masculine.png' },
  { name: 'Skater', file: 'kenney-characters/skins/skater-masculine.png' },
  { name: 'Skater F', file: 'kenney-characters/skins/skater-feminine.png' },
];
const HAT_LIST = ['None', 'Cap', 'Beanie', 'Helmet'];
// Character cards: each one is a body plus a look, with a short line for fun.
const CHARS = [
  { name: 'Rookie', fun: 'Fresh off the bus. Small, quick and a bit nervous.', body: 0, look: 0 },
  { name: 'Scout', fun: 'Always climbing something. Adventurer kit.', body: 1, look: 1 },
  { name: 'Bruiser', fun: 'Does not run. Walks in and says hi.', body: 2, look: 2 },
  { name: 'Skater', fun: 'Rolls in, rolls out. Never sits still.', body: 1, look: 3 },
  { name: 'Skate Girl', fun: 'Fast feet, faster ideas.', body: 3, look: 4 },
  { name: 'Plain Joe', fun: 'Nothing fancy. Just here to win.', body: 2, look: 0 },
];
const bodyScale = [];          // per body: scale that makes it HERO_H tall
const lookTex = [];            // per look: texture or null
const EXTRA_LOADS = BODY_LIST.filter((b) => b.file).length + LOOK_LIST.filter((l) => l.file).length;
playerOutfit = loadOutfit();
// ---------- money: coins, wallet and shop. Free in-game currency only; nothing is bought with real money.
const COIN_KILL = 25, COIN_CASH = 10, COIN_BOT_DROP = 20;
const CHAR_PRICE = [0, 100, 150, 100, 120, 0];      // Rookie and Plain Joe are starters
const HAT_PRICE = [0, 60, 80, 150];
const COL_PRICE = 30, GUN_PRICE = 120;
const GUN_PAINTS = [
  { key: 'orange', name: 'Orange', hex: 0xff8a1f, price: 0 },
  { key: 'gold', name: 'Gold', hex: 0xffc53d, price: GUN_PRICE },
  { key: 'red', name: 'Red', hex: 0xe0413a, price: GUN_PRICE },
  { key: 'blue', name: 'Blue', hex: 0x3a7bd5, price: GUN_PRICE },
  { key: 'white', name: 'White', hex: 0xf4f4f4, price: GUN_PRICE },
];
// Items with a price. Price 0 is a starter item (always owned). Anything not listed here is free.
const ITEMS = {};
const addItem = (id, cat, name, price) => { ITEMS[id] = { id, cat, name, price }; };
CHARS.forEach((c, k) => addItem('char:' + k, 'Characters', c.name, CHAR_PRICE[k]));
HAT_LIST.forEach((n, k) => { if (k) addItem('hat:' + k, 'Hats', n, HAT_PRICE[k]); });
addItem('bag:1', 'Accessories', 'Backpack', 90);
addItem('shades:1', 'Accessories', 'Shades', 50);
SKINS.forEach((s, k) => addItem('col:' + k, 'Colours', s.name, k === 0 ? 0 : COL_PRICE));
GUN_PAINTS.forEach((g) => addItem('gun:' + g.key, 'Weapon colours', g.name, g.price));
let wallet = Math.max(0, Math.floor(+localStorage.getItem('arena-coins') || 0));
let ownedSet = new Set();
try { ownedSet = new Set(JSON.parse(localStorage.getItem('arena-owned') || '[]')); } catch (err) { ownedSet = new Set(); }
let gunPaint = localStorage.getItem('arena-gunpaint') || 'orange';
if (!GUN_PAINTS.some((g) => g.key === gunPaint)) gunPaint = 'orange';
let matchCoins = 0;                                  // coins earned in the current round (HUD and summary)
// First run with the shop: what the player already wears and picked is theirs.
if (localStorage.getItem('arena-owned') === null) {
  const o = playerOutfit;
  ['char:' + o.char, 'hat:' + o.hat, 'bag:' + o.bag, 'shades:' + o.shades, 'col:' + o.hatc, 'col:' + o.bagc, 'col:' + playerSkin]
    .forEach((id) => ownedSet.add(id));
  localStorage.setItem('arena-owned', JSON.stringify([...ownedSet]));
}
function owns(id) { const it = ITEMS[id]; return !it || it.price === 0 || ownedSet.has(id); }
function priceOf(id) { return ITEMS[id] ? ITEMS[id].price : 0; }
function outfitId(key, k) {
  if (key === 'char') return 'char:' + k;
  if (key === 'hat' || key === 'bag' || key === 'shades') return key + ':' + k;
  if (key === 'hatc' || key === 'bagc') return 'col:' + k;
  return null;
}
function saveWallet() {
  localStorage.setItem('arena-coins', String(wallet));
  localStorage.setItem('arena-owned', JSON.stringify([...ownedSet]));
}
function addCoins(n) {
  wallet += n; matchCoins += n;
  localStorage.setItem('arena-coins', String(wallet));
}
function paintHex() { return (GUN_PAINTS.find((g) => g.key === gunPaint) || GUN_PAINTS[0]).hex; }
// The player's own gun gets the chosen accent colour (the orange parts). Bots and loot keep the default.
const gunPaintMat = new THREE.MeshToonMaterial({ color: 0xff8a1f, gradientMap: gradTex });
function paintGuns(root) {
  gunPaintMat.color.setHex(paintHex());
  root.traverse((o) => { if (o.isMesh && (o.material === gunAcc || o.material === gunPaintMat)) o.material = gunPaintMat; });
}
function lobbyMsg(t) { const el = document.getElementById('lobbymsg'); if (el) el.textContent = t; }
function isEquipped(id) {
  const [cat, v] = id.split(':'), k = +v;
  if (cat === 'char') return playerOutfit.char === k;
  if (cat === 'hat' || cat === 'bag' || cat === 'shades') return playerOutfit[cat] === k;
  if (cat === 'col') return playerSkin === k;
  if (cat === 'gun') return gunPaint === v;
  return false;
}
// Wear an item you own (no coins spent). Outfit parts go through setOutfit so the character updates at once.
function equipItem(id) {
  const [cat, v] = id.split(':');
  if (cat === 'char' || cat === 'hat' || cat === 'bag' || cat === 'shades') setOutfit({ [cat]: +v });
  else if (cat === 'col') { playerSkin = +v; localStorage.setItem('arena-skin', String(playerSkin)); setSkin(entities[0], SKINS[playerSkin].hex); }
  else if (cat === 'gun') { gunPaint = v; localStorage.setItem('arena-gunpaint', v); paintGuns(entities[0].gunRoot); }
}
// Buy with coins (if not owned yet), then wear it.
function buyItem(id) {
  const it = ITEMS[id];
  if (!it) return;
  if (!owns(id)) {
    if (wallet < it.price) { click(); lobbyMsg('Not enough coins. You need ' + (it.price - wallet) + ' more. Play a round to earn coins.'); return; }
    wallet -= it.price;
    ownedSet.add(id);
    saveWallet();
    playFile('ok', 0.5);
    lobbyMsg('Bought ' + it.name + ' for ' + it.price + ' coins.');
  } else {
    click();
  }
  equipItem(id);
  renderShop();
  renderWallet();
  refreshPicks();
}
// Random picks only choose items the player owns.
function pickOwned(key, n) {
  const ok = [];
  for (let k = 0; k < n; k++) if (owns(outfitId(key, k))) ok.push(k);
  return ok[Math.floor(Math.random() * ok.length)];
}
function renderWallet() {
  const a = document.getElementById('walletlobby');
  if (a) a.textContent = 'Coins: ' + wallet;
  const b = document.getElementById('walletshop');
  if (b) b.textContent = 'Your coins: ' + wallet;
}
const SHOP_ORDER = ['Characters', 'Hats', 'Accessories', 'Colours', 'Weapon colours'];
function renderShop() {
  renderWallet();
  const box = document.getElementById('shoplist');
  if (!box) return;
  box.innerHTML = '';
  for (const cat of SHOP_ORDER) {
    const list = Object.values(ITEMS).filter((it) => it.cat === cat);
    if (!list.length) continue;
    const h = document.createElement('h3');
    h.className = 'shopcat';
    h.textContent = cat;
    box.appendChild(h);
    for (const it of list) {
      const owned = owns(it.id), eq = owned && isEquipped(it.id);
      const row = document.createElement('div');
      row.className = 'shoprow' + (owned ? '' : ' locked');
      const name = document.createElement('span');
      name.innerHTML = '<b></b><small></small>';
      name.querySelector('b').textContent = it.name;
      name.querySelector('small').textContent = it.price === 0 ? 'Free' : owned ? 'Owned' : 'Locked - ' + it.price + ' coins';
      const btn = document.createElement('button');
      btn.className = 'buy' + (eq ? ' on' : '');
      if (eq) { btn.textContent = 'Wearing'; btn.disabled = true; }
      else if (owned) { btn.textContent = 'Wear'; btn.addEventListener('click', () => buyItem(it.id)); }
      else { btn.textContent = 'Buy ' + it.price; btn.addEventListener('click', () => buyItem(it.id)); }
      row.appendChild(name);
      row.appendChild(btn);
      box.appendChild(row);
    }
  }
}
const SOUND_FILES = {
  wood: 'sounds/wood01.ogg', stone: 'sounds/stone01.ogg', gravel: 'sounds/gravel.ogg', leaves: 'sounds/leaves01.ogg',
  click: 'sounds/click_001.wav', ok: 'sounds/confirmation_001.wav', drop: 'sounds/drop_001.wav', err: 'sounds/error_001.wav',
};
let loadDone = 0;
const loadTotal = MODEL_KEYS.length + EXTRA_LOADS + Object.keys(SOUND_FILES).length;
function progress() {
  loadDone++;
  const p = Math.round((100 * loadDone) / loadTotal);
  $('barin').style.width = p + '%';
  $('loadtxt').textContent = 'Loading ' + p + '%';
}
async function loadAll() {
  const models = MODEL_KEYS.map((k) =>
    gltfLoader.loadAsync(A + 'models/' + k + '.glb').then((g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(toonize) : toonize(o.material);
      });
      gltfs[k] = g;
      progress();
    })
  );
  const sounds = Object.entries(SOUND_FILES).map(([k, p]) =>
    fetch(A + p).then((r) => {
      if (!r.ok) throw new Error('asset ' + p);
      return r.arrayBuffer();
    }).then((buf) => { rawSounds[k] = buf; progress(); })
  );
  const bodies = BODY_LIST.filter((b) => b.file).map((b) =>
    gltfLoader.loadAsync(A + 'models/' + b.file).then((g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(toonize) : toonize(o.material);
      });
      gltfs[b.key] = g;
      progress();
    })
  );
  const texLoader = new THREE.TextureLoader();
  const looks = LOOK_LIST.map((l, k) => {
    if (!l.file) { lookTex[k] = null; return null; }
    return texLoader.loadAsync(A + 'models/' + l.file).then((t) => {
      t.flipY = false;                     // glTF UV convention
      t.colorSpace = THREE.SRGBColorSpace;
      lookTex[k] = t;
      progress();
    });
  });
  await Promise.all([...models, ...bodies, ...looks.filter(Boolean), ...sounds]);
}

// ---------- audio (synthesised gunshots and tones, CC0 files for steps and UI)
let actx = null, master = null, noiseBuf = null;
const decoded = {};
function initAudio() {
  if (actx) { actx.resume && actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  master = actx.createGain();
  master.gain.value = 0.75;
  master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, Math.floor(actx.sampleRate * 0.3), actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  for (const [k, buf] of Object.entries(rawSounds)) {
    actx.decodeAudioData(buf.slice(0)).then((b) => { decoded[k] = b; }).catch(() => {});
  }
}
// Button click sound for the menu handlers that live outside bindInput (characters, dress, tabs).
function click() { playFile('click', 0.4); }
function playFile(key, vol = 0.5, rate = 1) {
  if (!actx || !decoded[key] || !soundOn) return;
  const s = actx.createBufferSource();
  s.buffer = decoded[key];
  s.playbackRate.value = rate;
  const g = actx.createGain();
  g.gain.value = vol;
  s.connect(g).connect(master);
  s.start();
}
function tone(f1, f2, dur, type, vol) {
  if (!actx || !soundOn) return;
  const t0 = actx.currentTime;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f1, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}
// Each weapon has its own bang: brightness (cutoff) and tail length. 'boom' is the grenade.
const SHOT_SOUND = {
  pistol: { f: 1800, tail: 0.11 },
  smg: { f: 2200, tail: 0.07 },
  rifle: { f: 2600, tail: 0.16 },
  shotgun: { f: 1200, tail: 0.25 },
  sniper: { f: 2000, tail: 0.32 },
  boom: { f: 500, tail: 0.6 },
};
function gunSound(kind, vol) {
  if (!actx || !noiseBuf || vol <= 0.01 || !soundOn) return;
  const s = SHOT_SOUND[kind] || SHOT_SOUND.pistol;
  const t0 = actx.currentTime;
  const src = actx.createBufferSource();
  src.buffer = noiseBuf;
  const f = actx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(s.f, t0);
  f.frequency.exponentialRampToValueAtTime(140, t0 + s.tail + 0.03);
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + s.tail);
  src.connect(f).connect(g).connect(master);
  src.start(t0, 0, s.tail + 0.05);
}

// ---------- world layout
const obstacles = [];   // {c:true,x,z,r,h,obj,lod,off} circles, {c:false,minx,maxx,minz,maxz,h,obj,off} boxes
const buildings = [];   // {x,z} centres for loot placement
const loots = [];
const fx = [];
const entities = [];
let heroScale = 1;

function cloneStatic(key) {
  const s = gltfs[key].scene.clone(true);
  s.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return s;
}
function fit(obj, mode, target) {
  obj.scale.setScalar(1);
  const s = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  const base = mode === 'y' ? s.y : Math.max(s.x, s.z);
  const k = target / Math.max(base, 1e-3);
  obj.scale.setScalar(k);
  return { w: s.x * k, d: s.z * k, h: s.y * k };
}
function footprint(b, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
  for (const px of [b.min.x, b.max.x]) for (const pz of [b.min.z, b.max.z]) {
    const rx = px * c + pz * s + x, rz = -px * s + pz * c + z;
    minx = Math.min(minx, rx); maxx = Math.max(maxx, rx);
    minz = Math.min(minz, rz); maxz = Math.max(maxz, rz);
  }
  return { minx, maxx, minz, maxz };
}
function addCircle(obj, x, z, r, h, lod) {
  const o = { c: true, x, z, r, h, obj, lod: !!lod, off: false };
  obstacles.push(o);
  return o;
}
function addBox(f, obj, h, lod) {
  const o = { c: false, minx: f.minx, maxx: f.maxx, minz: f.minz, maxz: f.maxz, miny: 0, maxy: h, h, obj, lod: !!lod, off: false };
  obstacles.push(o);
  return o;
}
function isClear(x, z, pad) {
  for (const o of obstacles) {
    if (o.c) { if (Math.hypot(x - o.x, z - o.z) < o.r + pad) return false; }
    else if (x > o.minx - pad && x < o.maxx + pad && z > o.minz - pad && z < o.maxz + pad) return false;
  }
  return Math.hypot(x, z) < MAP_R - 6;
}
function overlapsFp(f, pad) {
  for (const o of obstacles) {
    if (o.c) {
      const px = clamp(o.x, f.minx - pad, f.maxx + pad), pz = clamp(o.z, f.minz - pad, f.maxz + pad);
      if (Math.hypot(o.x - px, o.z - pz) < o.r) return true;
    } else if (!(o.maxx < f.minx - pad || o.minx > f.maxx + pad || o.maxz < f.minz - pad || o.minz > f.maxz + pad)) return true;
  }
  return false;
}
function randPointIn(r) {
  const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * r;
  return { x: Math.cos(a) * d, z: Math.sin(a) * d };
}

// ---------- houses: walls with a door gap, windows, furniture and loot inside. Same flat toon look, built from boxes.
const houses = [];   // {x,z,hw,hd,big,roof,roofMat}
const HOUSE_COL = { wall: 0xeadfc6, trim: 0x9c8a6a, floor: 0xb98a52, roof: 0xb7382f, glass: 0x9fd8ff, table: 0x8b5a2b, bed: 0xb33a3a, cab: 0x6f7780, crate: 0x6b7a3a };
const houseMats = {};
function houseMat(col) {
  if (!houseMats[col]) houseMats[col] = new THREE.MeshToonMaterial({ color: col, gradientMap: gradTex });
  return houseMats[col];
}
const HOUSE_T = 0.3, HOUSE_H = 3.2, DOOR_W = 1.4;
function insideHouse(h, x, z, pad = 0) {
  return Math.abs(x - h.x) < h.hw - HOUSE_T - pad && Math.abs(z - h.z) < h.hd - HOUSE_T - pad;
}
// Merge many boxes into one mesh per colour (few draw calls per house).
function mergeBoxes(list, matFor) {
  const grp = new THREE.Group();
  const byCol = new Map();
  for (const b of list) {
    if (!byCol.has(b.col)) byCol.set(b.col, []);
    byCol.get(b.col).push(b);
  }
  for (const [col, items] of byCol) {
    const pos = [], nor = [];
    for (const b of items) {
      const g = new THREE.BoxGeometry(b.w, b.h, b.d).toNonIndexed();
      g.translate(b.x, b.y, b.z);
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const mesh = new THREE.Mesh(geo, matFor(col));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
  }
  return grp;
}
// Walls (solid, returned as footprints), and the visual pieces: floor, windows, door lintel, partition.
function housePlan(x, z, hw, hd, big, vis) {
  const T = HOUSE_T, H = HOUSE_H, solid = [];
  const wall = (x0, x1, z0, z1) => {
    solid.push({ minx: x0, maxx: x1, minz: z0, maxz: z1 });
    vis.push({ x: (x0 + x1) / 2, y: H / 2, z: (z0 + z1) / 2, w: x1 - x0, h: H, d: z1 - z0, col: HOUSE_COL.wall });
  };
  wall(x - hw, x + hw, z - hd, z - hd + T);                          // back wall
  wall(x - hw, x - DOOR_W / 2, z + hd - T, z + hd);                  // front wall, left of the door
  wall(x + DOOR_W / 2, x + hw, z + hd - T, z + hd);                  // front wall, right of the door
  wall(x - hw, x - hw + T, z - hd + T, z + hd - T);                  // west wall
  wall(x + hw - T, x + hw, z - hd + T, z + hd - T);                  // east wall
  vis.push({ x, y: 2.75, z: z + hd - T / 2, w: DOOR_W + 0.3, h: 0.9, d: T + 0.06, col: HOUSE_COL.trim }); // door lintel
  // windows: glass set into the walls (the wall stays solid behind them)
  const wins = hw > 4.5 ? [-0.55, 0.55] : [0];
  for (const f of wins) {
    vis.push({ x: x + f * hw, y: 1.9, z: z - hd + T / 2, w: 0.95, h: 0.9, d: T + 0.06, col: HOUSE_COL.glass });
    vis.push({ x: x - hw + T / 2, y: 1.9, z: z + f * hd * 0.7, w: T + 0.06, h: 0.9, d: 0.95, col: HOUSE_COL.glass });
    vis.push({ x: x + hw - T / 2, y: 1.9, z: z + f * hd * 0.7, w: T + 0.06, h: 0.9, d: 0.95, col: HOUSE_COL.glass });
  }
  vis.push({ x, y: 0.05, z, w: 2 * hw - 2 * T, h: 0.1, d: 2 * hd - 2 * T, col: HOUSE_COL.floor });
  if (big) {
    // a partition with a doorway makes two rooms
    const gx = x + hw * 0.35;
    wall(x - hw + T, gx - DOOR_W / 2, z - T / 2, z + T / 2);
    wall(gx + DOOR_W / 2, x + hw - T, z - T / 2, z + T / 2);
  }
  return solid;
}
const FURN = [
  { k: 'table', w: 1.2, d: 0.8, h: 0.8, col: HOUSE_COL.table },
  { k: 'bed', w: 1.0, d: 2.0, h: 0.55, col: HOUSE_COL.bed },
  { k: 'cab', w: 0.8, d: 0.5, h: 1.6, col: HOUSE_COL.cab },
  { k: 'crate', w: 0.7, d: 0.7, h: 0.7, col: HOUSE_COL.crate },
];
function furnishHouse(h, vis, n) {
  for (let i = 0, placed = 0; placed < n && i < 60; i++) {
    const f = FURN[Math.floor(Math.random() * FURN.length)];
    const x = h.x + rand(-(h.hw - HOUSE_T - 0.9), h.hw - HOUSE_T - 0.9);
    const z = h.z + rand(-(h.hd - HOUSE_T - 0.9), h.hd - HOUSE_T - 0.9);
    if (Math.abs(x - h.x) < DOOR_W / 2 + 0.9 && z > h.z + h.hd - 2.4) continue;   // keep the doorway clear
    if (!isClear(x, z, Math.max(f.w, f.d) / 2 + 0.3)) continue;
    const box = { minx: x - f.w / 2, maxx: x + f.w / 2, minz: z - f.d / 2, maxz: z + f.d / 2 };
    addBox(box, h.grp, f.h);
    vis.push({ x, y: f.h / 2, z, w: f.w, h: f.h, d: f.d, col: f.col });
    placed++;
  }
}
function buildHouses() {
  const plans = [[3.4, 2.8, false], [3.1, 2.6, false], [3.6, 3.0, false], [3.0, 2.5, false], [5.6, 4.4, true], [5.2, 4.2, true]];
  for (const [hw, hd, big] of plans) {
    for (let tries = 0; tries < 500; tries++) {
      const a = LR() * TAU, rad = 26 + LR() * 125;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (Math.hypot(x, z) > MAP_R - 18) continue;
      const fp = { minx: x - hw - 0.3, maxx: x + hw + 0.3, minz: z - hd - 0.3, maxz: z + hd + 0.3 };
      if (overlapsFp(fp, 2.5)) continue;
      const h = { x, z, hw, hd, big, roof: null, roofMat: null, grp: null };
      const vis = [];
      const solid = housePlan(x, z, hw, hd, big, vis);
      h.grp = new THREE.Group();
      for (const s of solid) addBox(s, h.grp, HOUSE_H);
      furnishHouse(h, vis, big ? 5 : 3);
      const body = mergeBoxes(vis, (c) => houseMat(c));
      h.grp.add(body);
      world.add(h.grp);
      h.roofMat = new THREE.MeshToonMaterial({ color: HOUSE_COL.roof, gradientMap: gradTex, transparent: true, opacity: 1 });
      h.roof = mergeBoxes([{ x, y: HOUSE_H + 0.15, z, w: 2 * hw + 0.4, h: 0.3, d: 2 * hd + 0.4, col: HOUSE_COL.roof }], () => h.roofMat);
      world.add(h.roof);
      houses.push(h);
      buildings.push({ x, z });
      break;
    }
  }
}
// Roofs fade to see-through while the player is inside that house.
function updateRoofs(dt) {
  const P = entities[0];
  if (!P) return;
  for (const h of houses) {
    const want = insideHouse(h, P.x, P.z, 0.2) ? 0.12 : 1;
    h.roofMat.opacity += (want - h.roofMat.opacity) * Math.min(1, dt * 8);
    h.roof.visible = h.roofMat.opacity > 0.03;
  }
}
// Walking route for bots: a goal inside a house is reached through its door (and back out).
function houseRoute(e, gx, gz) {
  for (const h of houses) {
    const inE = insideHouse(h, e.x, e.z, 0.05), inG = insideHouse(h, gx, gz, 0.05);
    if (inE === inG) continue;
    const out = { x: h.x, z: h.z + h.hd + 0.7 }, inn = { x: h.x, z: h.z + h.hd - 0.8 };
    if (inE) return e.z > h.z + h.hd - 1.4 ? out : inn;            // leaving: walk to the door, then out
    return e.z < h.z + h.hd + 1.0 ? inn : out;                      // entering: line up outside, then in
  }
  return { x: gx, z: gz };
}

function buildMap() {
  const grass = new THREE.MeshToonMaterial({ color: 0x7cbb55, gradientMap: gradTex });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(MAP_R, 72), grass);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  world.add(ground);
  const patchMat = new THREE.MeshToonMaterial({ color: 0x66a845, gradientMap: gradTex });
  const pGeo = new THREE.CircleGeometry(1, 18);
  for (let i = 0; i < 40; i++) {
    const p = new THREE.Mesh(pGeo, patchMat);
    const a = LR() * TAU, r = Math.sqrt(LR()) * (MAP_R - 10);
    p.rotation.x = -Math.PI / 2;
    p.scale.setScalar(lr(6, 14));
    p.position.set(Math.cos(a) * r, 0.03, Math.sin(a) * r);
    world.add(p);
  }
  const sand = new THREE.Mesh(new THREE.RingGeometry(MAP_R, MAP_R + 9, 72),
    new THREE.MeshToonMaterial({ color: 0xecd9a0, gradientMap: gradTex }));
  sand.rotation.x = -Math.PI / 2;
  sand.position.y = 0.02;
  world.add(sand);
  const water = new THREE.Mesh(new THREE.CircleGeometry(520, 48), new THREE.MeshBasicMaterial({ color: 0x3f93d8 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.4;
  scene.add(water);

  // buildings
  const bKeys = ['building-type-a', 'building-type-b', 'building-type-c', 'building-type-d',
    'building-type-e', 'building-type-f', 'building-type-g', 'building-type-h'];
  let nb = 0;
  for (let tries = 0; nb < 14 && tries < 4000; tries++) {
    const a = LR() * TAU, rad = 24 + LR() * 150;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const ry = Math.floor(LR() * 4) * (Math.PI / 2);
    const obj = cloneStatic(bKeys[Math.floor(LR() * bKeys.length)]);
    const sz = fit(obj, 'y', lr(6, 9));
    const fp = footprint(new THREE.Box3().setFromObject(obj), x, z, ry);
    if (overlapsFp(fp, 2.5) || Math.hypot(x, z) > MAP_R - 14) continue;
    obj.position.set(x, 0, z);
    obj.rotation.y = ry;
    world.add(obj);
    addBox(fp, obj, sz.h);
    buildings.push({ x, z });
    nb++;
  }

  buildHouses();

  // trees (every other one is a far LOD that Low quality hides)
  const tKeys = ['tree_default', 'tree_fat', 'tree_oak', 'tree_palmTall', 'tree_pineRoundA', 'tree_pineTallA', 'tree-large'];
  for (let n = 0, i = 0; n < 95 && i < 5000; i++) {
    const a = LR() * TAU, r = Math.sqrt(LR()) * (MAP_R - 6);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!isClear(x, z, 1.0)) continue;
    const obj = cloneStatic(tKeys[Math.floor(LR() * tKeys.length)]);
    const sz = fit(obj, 'y', lr(4.5, 7));
    obj.position.set(x, 0, z);
    obj.rotation.y = LR() * TAU;
    world.add(obj);
    addCircle(obj, x, z, 0.45, sz.h, n % 5 < 2);
    n++;
  }
  // rocks
  const rKeys = [['rock_largeA', 1.8], ['rock_smallA', 0.8], ['rock_tallA', 2.4], ['stone_tallA', 2.0]];
  for (let n = 0, i = 0; n < 26 && i < 3000; i++) {
    const [key, th] = rKeys[Math.floor(LR() * rKeys.length)];
    const p = randPointIn(MAP_R - 8);
    const obj = cloneStatic(key);
    const sz = fit(obj, 'y', th);
    const r = Math.max(sz.w, sz.d) * 0.42;
    if (!isClear(p.x, p.z, r + 0.6)) continue;
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = LR() * TAU;
    world.add(obj);
    addCircle(obj, p.x, p.z, r, sz.h, false);
    n++;
  }
  // logs and fences and tents are solid cover
  const pieces = [['log', 2.2, 'circle', 10], ['fence_simple', 2.0, 'box', 10], ['tent_smallClosed', 2.8, 'box', 6]];
  for (const [key, dim, kind, count] of pieces) {
    for (let n = 0, i = 0; n < count && i < 2000; i++) {
      const p = randPointIn(MAP_R - 10);
      const obj = cloneStatic(key);
      const sz = fit(obj, 'max', dim);
      const ry = LR() * TAU;
      const fp = footprint(new THREE.Box3().setFromObject(obj), p.x, p.z, ry);
      if (kind === 'circle') {
        if (!isClear(p.x, p.z, 1.2)) continue;
        obj.position.set(p.x, 0, p.z); obj.rotation.y = ry; world.add(obj);
        addCircle(obj, p.x, p.z, 0.5, sz.h, false);
      } else {
        if (overlapsFp(fp, 1.0) || Math.hypot(p.x, p.z) > MAP_R - 8) continue;
        obj.position.set(p.x, 0, p.z); obj.rotation.y = ry; world.add(obj);
        addBox(fp, obj, key === 'tent_smallClosed' ? 2.2 : 1.1, false);
      }
      n++;
    }
  }
  // decorative bushes (no collision)
  for (let n = 0, i = 0; n < 40 && i < 3000; i++) {
    const p = randPointIn(MAP_R - 6);
    if (!isClear(p.x, p.z, 0.8)) continue;
    const obj = cloneStatic(LR() < 0.5 ? 'plant_bush' : 'plant_bushLarge');
    fit(obj, 'y', lr(0.9, 1.4));
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = LR() * TAU;
    world.add(obj);
    n++;
  }

  // zone visuals
  zoneRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128),
    new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  zoneRing.rotation.x = -Math.PI / 2;
  zoneRing.position.y = 0.4;
  scene.add(zoneRing);
  zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 14, 96, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x3f7fe0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  zoneWall.position.y = 7;
  scene.add(zoneWall);
}
let zoneRing = null, zoneWall = null;

// ---------- loot
const BEAM_MAT = new THREE.MeshBasicMaterial({ color: 0xffc53d, transparent: true, opacity: 0.6, depthWrite: false });
function lootMesh(type, kind) {
  const g = new THREE.Group();
  const add = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(BOX, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  if (WEAPONS[type]) {
    // a small gun model lying on the ground, same shape family as the held gun
    const gun = buildGunModel(type);
    gun.rotation.y = Math.PI / 2;
    gun.scale.setScalar(0.8);
    g.add(gun);
    // yellow marker beam so new players can see where the guns are (hidden later in the match)
    const beam = new THREE.Mesh(BOX, BEAM_MAT);
    beam.scale.set(0.1, 3.4, 0.1);
    beam.position.set(0, 1.7, 0);
    g.add(beam);
    g.userData.beam = beam;
  } else if (type === 'ammo') {
    const mat = kind === 'heavy' ? lootMat.yellow : kind === 'shell' ? lootMat.orange : lootMat.olive;
    add(0.5, 0.3, 0.36, mat, 0, 0, 0);
    add(0.52, 0.06, 0.38, lootMat.dark, 0, 0.1, 0);
  } else if (type === 'grenade') {
    add(0.22, 0.22, 0.22, lootMat.olive, 0, 0.05, 0);
    add(0.08, 0.1, 0.08, lootMat.dark, 0, 0.2, 0);
  } else if (type === 'medkit') {
    add(0.55, 0.3, 0.42, lootMat.white, 0, 0, 0);
    add(0.12, 0.32, 0.44, lootMat.red, 0, 0, 0);
    add(0.44, 0.32, 0.12, lootMat.red, 0, 0, 0);
  } else if (type === 'cash') {
    // a small cash stack with a gold coin on top
    add(0.5, 0.12, 0.32, lootMat.olive, 0, 0, 0);
    add(0.34, 0.05, 0.22, lootMat.light, 0, 0.09, 0);
    add(0.2, 0.08, 0.2, lootMat.yellow, 0, 0.16, 0);
  } else {
    add(0.5, 0.42, 0.36, lootMat.blue, 0, 0, 0);
    add(0.3, 0.1, 0.4, lootMat.light, 0, 0.26, 0);
  }
  return g;
}
function spawnLoot() {
  for (const it of loots) world.remove(it.obj);
  loots.length = 0;
  // [type, count, ammo kind]: weapons, ammo packs by kind, then healing, armour and grenades
  const plan = [
    ['smg', 6], ['rifle', 6], ['shotgun', 4], ['sniper', 3],
    ['ammo', 14, 'light'], ['ammo', 10, 'heavy'], ['ammo', 8, 'shell'],
    ['medkit', 14], ['armour', 12], ['grenade', 8], ['cash', 24],
  ];
  for (const [type, n, kind] of plan) {
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0, tries = 0;
      do {
        if (Math.random() < 0.6 && buildings.length) {
          const b = buildings[Math.floor(Math.random() * buildings.length)];
          const a = Math.random() * TAU, r = rand(4, 9);
          x = b.x + Math.cos(a) * r; z = b.z + Math.sin(a) * r;
        } else {
          const p = randPointIn(MAP_R - 12); x = p.x; z = p.z;
        }
        tries++;
      } while (!isClear(x, z, 0.7) && tries < 80);
      const obj = lootMesh(type, kind);
      obj.position.set(x, 0.25, z);
      world.add(obj);
      loots.push({ type, kind, x, z, obj, taken: false, ph: Math.random() * TAU });
    }
  }
  // loot inside each house: a few guns, medkits, ammo and coins
  const inside = [['medkit'], ['ammo', 'light'], ['cash'], ['smg'], ['shotgun'], ['armour'], ['ammo', 'heavy']];
  for (const h of houses) {
    for (let i = 0, n = h.big ? 4 : 2; i < n; i++) {
      const [type, kind] = inside[Math.floor(Math.random() * inside.length)];
      let x = h.x, z = h.z;
      for (let tries = 0; tries < 40; tries++) {
        x = h.x + rand(-(h.hw - HOUSE_T - 0.7), h.hw - HOUSE_T - 0.7);
        z = h.z + rand(-(h.hd - HOUSE_T - 0.7), h.hd - HOUSE_T - 0.7);
        if (insideHouse(h, x, z, 0.4) && isClear(x, z, 0.35)) break;
      }
      const obj = lootMesh(type, kind);
      obj.position.set(x, 0.25, z);
      world.add(obj);
      loots.push({ type, kind, x, z, obj, taken: false, ph: Math.random() * TAU });
    }
  }
}
// Coins dropped where a bot fell. kind holds the coin value.
function dropCash(x, z, value) {
  const obj = lootMesh('cash', value);
  obj.position.set(x, 0.25, z);
  world.add(obj);
  loots.push({ type: 'cash', kind: value, x, z, obj, taken: false, ph: Math.random() * TAU });
}

// ---------- guns (built from simple shapes, barrel along +Z)
const CYL = new THREE.CylinderGeometry(1, 1, 1, 8);
const gunSteel = new THREE.MeshToonMaterial({ color: 0x7d8790, gradientMap: gradTex });
function gpart(geo, mat, x, y, z, sx, sy, sz, rx = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.x = rx;
  return m;
}
const gbox = (w, h, d, mat, x, y, z) => gpart(BOX, mat, x, y, z, w, h, d);
// a round barrel lying along Z, centred on z, radius r, length L
const gbar = (r, L, mat, x, y, z) => gpart(CYL, mat, x, y, z, r, L, r, Math.PI / 2);
// Each gun is built from the same toon shapes. The barrel points along +Z, the grip is at the origin.
const GUN_BUILD = {
  pistol: () => [
    gbox(0.05, 0.075, 0.2, gunMat, 0, 0, 0.06), gbar(0.012, 0.12, gunSteel, 0, 0.01, 0.16),
    gbox(0.045, 0.13, 0.06, gunAcc, 0, -0.1, -0.02), gbox(0.03, 0.03, 0.06, gunMat, 0, -0.035, 0.0),
  ],
  smg: () => [
    gbox(0.07, 0.11, 0.34, gunMat, 0, 0, 0.05), gbar(0.016, 0.18, gunSteel, 0, 0.01, 0.31),
    gbox(0.05, 0.16, 0.06, gunMat, 0, -0.14, 0.0), gbox(0.05, 0.08, 0.16, gunAcc, 0, 0, -0.22),
    gbox(0.05, 0.14, 0.06, gunMat, 0, -0.1, 0.12),
  ],
  rifle: () => [
    gbox(0.07, 0.1, 0.5, gunMat, 0, 0, 0.12), gbox(0.08, 0.08, 0.22, gunMat, 0, 0, 0.42),
    gbar(0.018, 0.3, gunSteel, 0, 0.01, 0.57), gbox(0.05, 0.16, 0.08, gunMat, 0, -0.13, 0.12),
    gbox(0.06, 0.1, 0.25, gunAcc, 0, -0.01, -0.26), gbox(0.05, 0.14, 0.06, gunMat, 0, -0.1, 0.1),
  ],
  shotgun: () => [
    gbar(0.018, 0.56, gunSteel, -0.013, 0.02, 0.46), gbar(0.018, 0.56, gunSteel, 0.013, 0.02, 0.46),
    gbox(0.07, 0.08, 0.2, gunMat, 0, -0.01, 0.12), gbox(0.06, 0.05, 0.16, gunAcc, 0, -0.04, 0.36),
    gbox(0.06, 0.12, 0.3, gunAcc, 0, -0.02, -0.2), gbox(0.05, 0.14, 0.07, gunMat, 0, -0.1, 0.05),
  ],
  sniper: () => [
    gbar(0.016, 0.7, gunSteel, 0, 0.01, 0.6), gbox(0.06, 0.1, 0.4, gunMat, 0, 0, 0.0),
    gbar(0.03, 0.26, gunMat, 0, 0.11, 0.12), gbox(0.06, 0.13, 0.36, gunAcc, 0, -0.01, -0.36),
    gbox(0.05, 0.14, 0.06, gunMat, 0, -0.1, 0.0),
  ],
};
function buildGunModel(key) {
  const g = new THREE.Group();
  for (const m of GUN_BUILD[key]()) { m.castShadow = true; g.add(m); }
  return g;
}
function buildGun() {
  const root = new THREE.Group();
  const models = {};
  for (const k of WKEYS) {
    models[k] = buildGunModel(k);
    models[k].visible = false;
    root.add(models[k]);
  }
  root.userData = { models };
  return root;
}
function showGun(e) {
  const models = e.gunRoot.userData.models;
  for (const k of WKEYS) models[k].visible = k === e.wpn;
}

// ---------- entities
function resetWeapons(e) {
  e.w = {};
  for (const k of WKEYS) e.w[k] = { mag: 0, owned: false };
  e.w.pistol = { mag: WEAPONS.pistol.mag, owned: true };
  e.ammo = { light: 36, heavy: 0, shell: 0 };
  e.gren = e.isPlayer ? 1 : 0;
  e.wpn = 'pistol';
  e.swapT = 0; e.kick = 0; e.scoped = false;
}
// Skin = colour multiplier on the model's own colour (white keeps the plain model).
function setSkin(e, hex) {
  const c = new THREE.Color(hex);
  for (const m of e.mats) m.color.copy(m.userData.base).multiply(c);
  e.skinHex = hex;
}
// Body (rig + mixer + materials) for an entity. Rebuilt when the player changes body in the lobby.
function buildRig(e, bi) {
  if (e.rig) { e.rig.removeFromParent(); e.mixer.stopAllAction(); }
  const rig = SkeletonUtils.clone(gltfs[BODY_LIST[bi].key].scene);
  rig.scale.setScalar(bodyScale[bi]);
  const mats = [];
  rig.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
      const m = o.material.clone();
      m.userData.plain = o.material.color.clone();   // the model's own colour (plain look)
      m.userData.base = o.material.color.clone();    // colour before the skin tint
      o.material = m;
      mats.push(m);
    }
  });
  (e.isPlayer && showcaseOn ? previewScene : scene).add(rig);
  const mixer = new THREE.AnimationMixer(rig);
  const actions = {};
  for (const c of gltfs.hero.animations) actions[c.name] = mixer.clipAction(c);
  Object.assign(e, { rig, mixer, actions, cur: null, curName: '', hand: rig.getObjectByName('RightHand') || rig, mats, body: bi, rigS: bodyScale[bi] });
  e.dress = buildDress(e);
  setSkin(e, e.skinHex);
}
// Accessories are plain shapes on the head and chest bones (scaled so the sizes are in metres).
const accMats = new Map();
function accMat(hex) {
  if (!accMats.has(hex)) accMats.set(hex, new THREE.MeshToonMaterial({ color: hex, gradientMap: gradTex }));
  return accMats.get(hex);
}
function dressPart(parent, geo, p, s, hex) {
  const m = new THREE.Mesh(geo, accMat(hex));
  m.position.set(p[0], p[1], p[2]);
  m.scale.set(s[0], s[1], s[2]);
  m.castShadow = true;
  m.visible = false;
  parent.add(m);
  return m;
}
function buildDress(e) {
  const headG = new THREE.Group(), chestG = new THREE.Group();
  headG.scale.setScalar(1 / e.rigS);
  chestG.scale.setScalar(1 / e.rigS);
  e.rig.getObjectByName('Head').add(headG);
  (e.rig.getObjectByName('Chest') || e.rig).add(chestG);
  const hat = [[], [], [], []];
  hat[1] = [dressPart(headG, BOX, [0, 0.27, 0], [0.22, 0.09, 0.22], 0xffffff), dressPart(headG, BOX, [0, 0.245, 0.14], [0.2, 0.03, 0.12], 0xffffff)];
  hat[2] = [dressPart(headG, BOX, [0, 0.265, 0], [0.23, 0.13, 0.23], 0xffffff)];
  hat[3] = [dressPart(headG, SPH, [0, 0.25, 0], [0.16, 0.13, 0.16], 0xffffff)];
  return {
    hat,
    shades: [dressPart(headG, BOX, [0, 0.165, 0.12], [0.2, 0.05, 0.03], 0x151515)],
    bag: [dressPart(chestG, BOX, [0, 0.02, -0.18], [0.3, 0.36, 0.14], 0xffffff)],
  };
}
// Outfit: body, look (skin texture), hat and colour, backpack and colour, shades. Bots get a random one.
function randomOutfit(bi) {
  const r = (n) => Math.floor(Math.random() * n);
  return { body: bi, look: r(LOOK_LIST.length), hat: r(HAT_LIST.length), hatc: r(SKINS.length), bag: r(2), bagc: r(SKINS.length), shades: r(2) };
}
function applyOutfit(e, o) {
  e.outfit = { ...o };
  const tex = lookTex[o.look] || null;
  for (const m of e.mats) {
    m.map = tex;
    if (tex) m.userData.base.setRGB(1, 1, 1); else m.userData.base.copy(m.userData.plain);
    m.needsUpdate = true;
  }
  setSkin(e, e.skinHex);
  const d = e.dress;
  if (!d) return;
  const hatHex = SKINS[o.hatc].hex;
  d.hat.forEach((list, k) => list.forEach((m) => { m.visible = k === o.hat; m.material = accMat(hatHex); }));
  d.shades.forEach((m) => { m.visible = o.shades === 1; });
  d.bag.forEach((m) => { m.visible = o.bag === 1; m.material = accMat(SKINS[o.bagc].hex); });
}
function makeEntity(i) {
  const isP = i === 0;
  const gunRoot = buildGun();
  scene.add(gunRoot);
  const e = {
    id: i, isPlayer: isP, name: isP ? 'You' : 'Bot ' + i,
    rig: null, mixer: null, actions: null, cur: null, curName: '', hand: null, gunRoot, mats: [], dress: null, outfit: null, body: 0, rigS: 1,
    x: 0, z: 0, y: 0, vy: 0, face: 0, aim: new THREE.Vector3(0, 0, -1),
    hp: 100, armour: 0, alive: true, kills: 0, corpseT: 0, hitFlash: 0,
    fireCd: 0, reloadT: 0, shootT: 0, trig: false,
    think: 0, engage: null, reactT: 0, cover: null, goal: null, goalItem: null, goalAge: 0,
    strafe: 1, spd: 0, menuAnim: null, rank: 0, lastX: 0, lastZ: 0, stuckT: 0,
    skill: 0.5, acc: 1, sight: 40, seen: false, seenT: -99, lastSeen: null, meds: 0, healT: 0,
    flankOn: false, flankGoal: null, flankT: 0, crouch: false, crouchT: 0, skinHex: 0xffffff,
  };
  if (isP) e.aim = camAim;
  resetWeapons(e);
  e.skinHex = isP ? SKINS[playerSkin].hex : SKINS[1 + ((i - 1) % 7)].hex;
  buildRig(e, isP ? playerOutfit.body : i % BODY_LIST.length);
  applyOutfit(e, isP ? playerOutfit : randomOutfit(e.body));
  return e;
}
function resetEntity(e) {
  e.hp = 100; e.armour = 0; e.alive = true; e.kills = 0; e.corpseT = 0; e.hitFlash = 0;
  e.fireCd = 0; e.reloadT = 0; e.shootT = 0; e.trig = false;
  e.engage = null; e.reactT = 0; e.cover = null; e.goal = null; e.goalItem = null; e.goalAge = 0;
  e.think = Math.random() * 0.3; e.menuAnim = null; e.spd = 0;
  e.lastX = e.x; e.lastZ = e.z; e.stuckT = 0;
  e.seen = false; e.seenT = -99; e.meds = 0; e.healT = 0;
  e.flankOn = false; e.flankGoal = null; e.flankT = 0;
  e.crouch = false; e.crouchT = 0;
  resetWeapons(e);
  playAnim(e, 'Idle', 0.1);
}
// New match: fresh bot names, skills and skins, and a random drop point for everyone.
function spawnAll() {
  const pts = [];
  const D = DIFF[diff];
  const names = shuffle(BOT_NAMES.slice());
  const skins = shuffle(SKINS.map((_, k) => k).filter((k) => k !== 0 && k !== playerSkin));
  for (const e of entities) {
    if (e.isPlayer) {
      e.name = playerName(); e.skill = 1; e.acc = 1; e.sight = 0;
      setSkin(e, SKINS[playerSkin].hex);
      applyOutfit(e, playerOutfit);
    } else {
      e.name = names[(e.id - 1) % names.length];
      e.skill = clamp(D.skill + (Math.random() * 2 - 1) * 0.15, 0, 1);
      e.acc = D.acc * (0.9 + 0.2 * Math.random());
      e.sight = D.sight * (0.85 + 0.3 * e.skill);
      setSkin(e, SKINS[skins[(e.id - 1) % skins.length]].hex);
      applyOutfit(e, randomOutfit(e.body));   // bots: their own look and dress each match
    }
    let x = 0, z = 0, tries = 0;
    do {
      const p = randPointIn(MAP_R - 16);
      x = p.x; z = p.z; tries++;
    } while ((!isClear(x, z, 1.2) || pts.some((q) => Math.hypot(q.x - x, q.z - z) < 10)) && tries < 500);
    pts.push({ x, z });
    e.x = x; e.z = z; e.y = 0; e.vy = 0;
    e.face = Math.random() * TAU;
    e.aim.set(-Math.sin(e.face), 0, -Math.cos(e.face));
    resetEntity(e);
    if (!e.isPlayer && e.id > botN) e.alive = false;   // not in this match (lobby bot count)
  }
}
function playAnim(e, name, fade = 0.2, once = false) {
  const a = e.actions[name];
  if (!a || e.curName === name) return;
  const prev = e.cur;
  a.reset();
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  a.clampWhenFinished = once;
  a.enabled = true;
  a.fadeIn(fade).play();
  if (prev && prev !== a) prev.fadeOut(fade);
  e.cur = a;
  e.curName = name;
}
function aliveCount() {
  let n = 0;
  for (const e of entities) if (e.alive) n++;
  return n;
}

// ---------- obstacle queries
function rayCyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1) {
  const fx0 = ox - cx, fz0 = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return Infinity;
  const b = 2 * (fx0 * dx + fz0 * dz), c = fx0 * fx0 + fz0 * fz0 - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  let t = (-b - sq) / (2 * a);
  if (t < 0) { t = (-b + sq) / (2 * a); if (t < 0) return Infinity; }
  const y = oy + dy * t;
  if (y < y0 || y > y1) return Infinity;
  return t;
}
function rayBox(ox, oy, oz, dx, dy, dz, b) {
  let t0 = 0, t1 = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  const mn = [b.minx, b.miny, b.minz], mx = [b.maxx, b.maxy, b.maxz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return Infinity; continue; }
    let ta = (mn[i] - o[i]) / d[i], tb = (mx[i] - o[i]) / d[i];
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return Infinity;
  }
  return t0;
}
function obstT(ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT;
  for (const o of obstacles) {
    if (o.off) continue;
    const t = o.c ? rayCyl(ox, oy, oz, dx, dy, dz, o.x, o.z, o.r, 0, o.h) : rayBox(ox, oy, oz, dx, dy, dz, o);
    if (t < best) best = t;
  }
  return best;
}
function los(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  if (L < 0.01) return true;
  const t = obstT(ax, 1.4, az, dx / L, 0, dz / L, L);
  return t >= L - 0.001;
}
function resolve(e, R = 0.4) {
  for (let it = 0; it < 2; it++) {
    for (const o of obstacles) {
      if (o.off) continue;
      if (o.c) {
        const dx = e.x - o.x, dz = e.z - o.z, m = o.r + R, d2 = dx * dx + dz * dz;
        if (d2 < m * m) {
          const d = Math.sqrt(d2) || 0.0001, p = m - d;
          e.x += (dx / d) * p; e.z += (dz / d) * p;
        }
      } else {
        const px = clamp(e.x, o.minx, o.maxx), pz = clamp(e.z, o.minz, o.maxz);
        const dx = e.x - px, dz = e.z - pz, d2 = dx * dx + dz * dz;
        if (d2 < R * R) {
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2), p = R - d;
            e.x += (dx / d) * p; e.z += (dz / d) * p;
          } else {
            const cands = [[e.x - o.minx, -1, 0], [o.maxx - e.x, 1, 0], [e.z - o.minz, 0, -1], [o.maxz - e.z, 0, 1]];
            cands.sort((a, b) => a[0] - b[0]);
            const c = cands[0];
            e.x += c[1] * (c[0] + R); e.z += c[2] * (c[0] + R);
          }
        }
      }
    }
    const lim = MAP_R - 2, dd = Math.hypot(e.x, e.z);
    if (dd > lim) { e.x *= lim / dd; e.z *= lim / dd; }
  }
}

// ---------- zone
function zoneR(t) {
  let r = MAP_R, from = MAP_R;
  for (const p of ZONE) {
    if (t < p.at) return r;
    if (t < p.at + p.dur) return from + (p.r - from) * ((t - p.at) / p.dur);
    from = p.r; r = p.r;
  }
  return ZONE[ZONE.length - 1].r;
}
function zoneText() {
  const first = ZONE[0].at;
  if (matchT < first) return `Ring closes in ${Math.ceil(first - matchT)}s`;
  for (const p of ZONE) if (matchT >= p.at && matchT < p.at + p.dur) return `Ring closing, ${Math.ceil(p.at + p.dur - matchT)}s`;
  const nx = ZONE.find((p) => p.at > matchT);
  return nx ? `Next ring in ${Math.ceil(nx.at - matchT)}s` : 'Final ring';
}
function zoneDamage(dt) {
  const r = zoneR(matchT);
  const stage = ZONE.filter((p) => matchT >= p.at).length;
  const dps = 1 + stage * 1.2;
  for (const e of entities) {
    if (!e.alive || Math.hypot(e.x, e.z) <= r) continue;
    e.hp -= dps * dt;
    if (e.isPlayer) {
      hurtA = Math.min(1, hurtA + dt * 2);
      if (Math.random() < dt * 0.5) toast('Outside the ring!', 1.2);
    }
    if (e.hp <= 0) kill(e, null);
  }
}

// ---------- combat
let camEye = new THREE.Vector3(), camTarget = new THREE.Vector3();
const camAim = new THREE.Vector3(0, 0, -1);
let camYaw = 0, camPitch = 0.3;
let recoilOff = 0;   // extra upward kick from the player's last shots, settles back down
function perturb(dir, s) {
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  right.normalize();
  const u = new THREE.Vector3().crossVectors(right, dir).normalize();
  const a = (Math.random() * 2 - 1) * s, b = (Math.random() * 2 - 1) * s;
  return dir.clone().addScaledVector(right, a).addScaledVector(u, b).normalize();
}
function traceShot(shooter, o, d, range) {
  let bestT = range, ent = null;
  for (const t of entities) {
    if (!t.alive || t === shooter) continue;
    const tt = rayCyl(o.x, o.y, o.z, d.x, d.y, d.z, t.x, t.z, 0.42, 0, t.crouch ? 1.3 : 1.9);
    if (tt < bestT) { bestT = tt; ent = t; }
  }
  const ot = obstT(o.x, o.y, o.z, d.x, d.y, d.z, bestT);
  if (ot < bestT) return { t: ot, ent: null };
  return { t: bestT, ent };
}
function gunTip(e) {
  return new THREE.Vector3(0, 0, WEAPONS[e.wpn].muzzle).applyMatrix4(e.gunRoot.matrixWorld);
}
function tracer(from, to, col = 0xffe9a0) {
  const tl = new THREE.BufferGeometry().setFromPoints([from, to]);
  fxAdd(new THREE.Line(tl, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9 })), 0.06);
}
function fxAdd(obj, life) {
  scene.add(obj);
  fx.push({ obj, t: life });
}
function fxUpdate(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t -= dt;
    if (f.t <= 0) {
      scene.remove(f.obj);
      if (f.obj.material && f.obj.material.dispose && f.obj.material !== flashMat && f.obj.material !== sparkMat && f.obj.material !== bloodMat) f.obj.material.dispose();
      if (f.obj.geometry && f.obj.geometry !== SPH) f.obj.geometry.dispose();
      fx.splice(i, 1);
    }
  }
}
// One trigger pull. Shotguns send several pellets; each pellet is traced on its own.
function tryFire(e, origin, dir, spread) {
  const key = e.wpn, w = WEAPONS[key], st = e.w[key];
  if (!e.alive || e.reloadT > 0 || e.fireCd > 0 || e.swapT > 0) return false;
  if (st.mag <= 0) { startReload(e); return false; }
  st.mag--;
  dbg.shots++;
  if (e.isPlayer) dbg.playerShots++;
  e.fireCd = w.rate;
  e.shootT = 0.35;
  e.kick = 1;
  if (e.isPlayer) recoilOff = Math.min(0.14, recoilOff + w.recoil);
  const tip = gunTip(e);
  const P = entities[0];
  const dist = Math.hypot(e.x - P.x, e.z - P.z);
  gunSound(key, e.isPlayer ? 0.5 : Math.max(0, 1 - dist / 90) * 0.35);
  const mf = new THREE.Mesh(SPH, flashMat);
  mf.position.copy(tip);
  mf.scale.setScalar(key === 'shotgun' || key === 'sniper' ? 0.14 : 0.09);
  fxAdd(mf, 0.05);
  let hitAny = false, headAny = false;
  for (let p = 0; p < w.pellets; p++) {
    const d = perturb(dir, spread);
    const tr = traceShot(e, origin, d, w.range);
    const endP = origin.clone().addScaledVector(d, Math.min(tr.t, w.range));
    if (p < 3) tracer(tip, endP);
    if (tr.ent) {
      // a hit above about 1.5 m is a head shot: double damage, if this weapon allows it
      const hs = w.head && origin.y + d.y * tr.t > 1.5;
      const sp = new THREE.Mesh(SPH, bloodMat);
      sp.position.copy(endP);
      sp.scale.setScalar(hs ? 0.24 : 0.18);
      fxAdd(sp, 0.12);
      dbg.hits++;
      hitAny = true; headAny = headAny || hs;
      applyDamage(tr.ent, hs ? w.dmg * 2 : w.dmg, e);
      if (e.isPlayer) { hitMarkT = 0.22; hitMarkHead = hs; hitMarkKill = !tr.ent.alive; dbg.marks++; }
    } else if (tr.t < w.range) {
      const sp = new THREE.Mesh(SPH, sparkMat);
      sp.position.copy(endP);
      sp.scale.setScalar(0.12);
      fxAdd(sp, 0.1);
    }
  }
  if (hitAny && e.isPlayer) {
    crossT = 0.18;
    tone(900, 500, 0.08, 'square', 0.07);
    if (headAny) toast('Headshot!', 0.8);
  }
  return true;
}
function startReload(e) {
  const key = e.wpn, st = e.w[key], w = WEAPONS[key];
  if (e.reloadT > 0 || e.swapT > 0 || st.mag >= w.mag || e.ammo[w.ammo] <= 0) return;
  e.reloadT = w.reload;
  if (e.isPlayer) toast('Reloading', 0.8);
}
function finishReload(e) {
  const key = e.wpn, st = e.w[key], w = WEAPONS[key];
  const take = Math.min(w.mag - st.mag, e.ammo[w.ammo]);
  st.mag += take;
  e.ammo[w.ammo] -= take;
}
// Switch to another weapon the entity owns. Drawing the gun takes a moment, so firing waits for it.
function switchTo(e, key) {
  if (!e.alive || key === e.wpn || !e.w[key] || !e.w[key].owned) return false;
  e.wpn = key;
  e.reloadT = 0;
  e.swapT = 0.35;
  e.scoped = false;
  e.lastSwitchT = matchT;
  showGun(e);
  if (e.isPlayer) toast(WEAPONS[key].name, 0.9);
  return true;
}
function cycleWeapon(e, dir) {
  const owned = WKEYS.filter((k) => e.w[k].owned);
  const i = owned.indexOf(e.wpn);
  switchTo(e, owned[(i + dir + owned.length) % owned.length]);
}
function toggleScope(e) {
  if (!e.alive || !WEAPONS[e.wpn].scope) return;
  e.scoped = !e.scoped;
}

// Grenades: thrown on a short arc, bounce off the ground, blow up after the fuse.
const grenades = [];
const grenMat = new THREE.MeshToonMaterial({ color: 0x4f5d2e, gradientMap: gradTex });
function throwGrenade(e) {
  if (!e.alive || e.gren <= 0) return;
  e.gren--;
  const from = new THREE.Vector3(e.x, 1.5 + e.y, e.z).addScaledVector(e.aim, 0.5);
  const v = e.aim.clone().multiplyScalar(14);
  v.y += 5;
  const obj = new THREE.Mesh(SPH, grenMat);
  obj.scale.setScalar(0.11);
  obj.position.copy(from);
  scene.add(obj);
  grenades.push({ obj, owner: e, t: GREN_FUSE, x: from.x, y: from.y, z: from.z, vx: v.x, vy: v.y, vz: v.z });
  if (e.isPlayer) toast('Grenade out, ' + e.gren + ' left', 0.9);
}
function updateGrenades(dt) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    if (!g) continue;                 // the list can be cleared while a blast ends the match
    g.t -= dt;
    g.vy -= 18 * dt;
    const nx = g.x + g.vx * dt, nz = g.z + g.vz * dt;
    if (isClear(nx, nz, 0.12)) { g.x = nx; g.z = nz; }
    else { g.vx *= -0.4; g.vz *= -0.4; }
    g.y += g.vy * dt;
    if (g.y < 0.12) { g.y = 0.12; g.vy = Math.abs(g.vy) > 2 ? -g.vy * 0.35 : 0; g.vx *= 0.7; g.vz *= 0.7; }
    g.obj.position.set(g.x, g.y, g.z);
    g.obj.rotation.x += dt * 9;
    if (g.t <= 0) {
      explode(g);
      const k = grenades.indexOf(g);
      if (k >= 0) { scene.remove(g.obj); grenades.splice(k, 1); }
    }
  }
}
function explode(g) {
  const boom = new THREE.Mesh(SPH, flashMat);
  boom.position.set(g.x, 0.8, g.z);
  boom.scale.setScalar(GREN_R * 0.5);
  fxAdd(boom, 0.22);
  const P = entities[0];
  const pd = Math.hypot(g.x - P.x, g.z - P.z);
  gunSound('boom', Math.max(0.12, 0.7 - pd / 60));
  for (const t of entities) {
    if (!t.alive) continue;
    const d = Math.hypot(t.x - g.x, t.z - g.z);
    if (d > GREN_R) continue;
    if (d > 1.5 && !los(g.x, g.z, t.x, t.z)) continue;
    applyDamage(t, GREN_DMG * (1 - d / GREN_R), g.owner);
  }
}
function clearGrenades() {
  for (const g of grenades) scene.remove(g.obj);
  grenades.length = 0;
}
// Points the red arrow at whoever hit the player, measured from where the camera looks.
function showDir(src) {
  const P = entities[0];
  const dx = src.x - P.x, dz = src.z - P.z;
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  dirAng = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz) * 180 / Math.PI;
  dirT = 1.2;
}
function applyDamage(t, dmg, src) {
  if (!t.alive) return;
  if (t.isPlayer && dbg.god) return;
  let rem = dmg;
  if (t.armour > 0) {
    const a = Math.min(t.armour, dmg * 0.5);
    t.armour -= a;
    rem -= a;
  }
  t.hp -= rem;
  t.hitFlash = 0.25;
  if (t.healT > 0) { t.healT = 0; t.meds++; }     // a bot shot while patching up loses the medkit use
  if (t.isPlayer) {
    hurtA = Math.min(1, hurtA + 0.6);
    tone(180, 60, 0.25, 'sawtooth', 0.14);
    if (src && src !== t) showDir(src);
  }
  if (t.hp <= 0) kill(t, src);
}
function addFeed(text) {
  feed.unshift({ text, t: matchT });
  feed = feed.slice(0, 5);
  renderFeed();
}
function renderFeed() {
  const box = $('feed');
  box.textContent = '';
  for (const f of feed.slice(0, 4)) {
    const d = document.createElement('div');
    d.textContent = f.text;
    box.appendChild(d);
  }
}
function kill(t, src) {
  if (!t.alive) return;
  t.alive = false;
  t.hp = 0;
  t.engage = null;
  t.goal = null;
  t.goalItem = null;
  t.corpseT = 3.5;
  t.rank = aliveCount() + 1;
  if (src && src !== t) src.kills++;
  if (src && src !== t) addFeed(`${src.name} eliminated ${t.name}`);
  else if (src === t) addFeed(`${t.name} blew up`);
  else addFeed(`${t.name} was caught by the ring`);
  playAnim(t, 'Death', 0.1, true);
  if (src && src.isPlayer) tone(520, 1040, 0.22, 'triangle', 0.18);
  if (src && src.isPlayer && src !== t) { addCoins(COIN_KILL); toast('+' + COIN_KILL + ' coins for the kill', 1.4); }
  if (!t.isPlayer) dropCash(t.x, t.z, COIN_BOT_DROP);                        // a bot drops coins where it fell
  if (t.isPlayer) { endMatch('lose', t.rank); return; }
  if (entities[0].alive && aliveCount() === 1) endMatch('win');
}

// ---------- player
const keys = {};
let stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let look = { id: null, px: 0, py: 0 };
let jumpReq = false, reloadReq = false, swapReq = false, grenReq = false, scopeReq = false, crouchReq = false, pickReq = false, healReq = false;
let mouseFire = false, touchFire = false, dragLook = false;
let crossT = 0, hurtA = 0, toastT = 0, stepT = 0;
let hitMarkT = 0, hitMarkHead = false, hitMarkKill = false, dirAng = 0, dirT = 0;
let state = 'loading';
let matchT = 0;
let feed = [];

function camUpdate() {
  const P = entities[0];
  const pit = camPitch + recoilOff;
  const cp = Math.cos(pit), sp = Math.sin(pit);
  camAim.set(-Math.sin(camYaw) * cp, -sp, -Math.cos(camYaw) * cp);
  const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
  const pivot = new THREE.Vector3(P.x, P.y + 1.5 - 0.55 * P.crouchT, P.z);
  // inside a house the camera rises and backs off so the room reads; the roof has already faded
  const indoors = houses.some((h) => insideHouse(h, P.x, P.z, 0));
  const eyeWant = indoors
    ? pivot.clone().addScaledVector(camAim, -3.0).addScaledVector(right, 0.4).add(new THREE.Vector3(0, 1.3, 0))
    : pivot.clone().addScaledVector(camAim, -3.4).addScaledVector(right, 0.6);
  const back = eyeWant.clone().sub(pivot);
  const L = back.length();
  back.divideScalar(L || 1);
  const t = indoors ? L : obstT(pivot.x, pivot.y, pivot.z, back.x, back.y, back.z, L);
  const dist = t < L ? Math.max(0.6, t - 0.25) : L;
  camEye = pivot.clone().addScaledVector(back, dist);
  camTarget = pivot.clone().addScaledVector(camAim, 60);
}
function updatePlayer(dt) {
  const P = entities[0];
  if (!P.alive) return;
  let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
  let iz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stick.y;
  const il = Math.hypot(ix, iz);
  if (il > 1) { ix /= il; iz /= il; }
  const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
  const mx = -sy * iz + cy * ix, mz = -cy * iz - sy * ix;
  const moving = il > 0.05;
  if (crouchReq) { P.crouch = !P.crouch; crouchReq = false; toast(P.crouch ? 'Crouched' : 'Standing up', 0.6); }
  P.crouchT += ((P.crouch ? 1 : 0) - P.crouchT) * (1 - Math.exp(-12 * dt));
  if (moving) {
    const sp = 6.2 * Math.min(1, il) * (P.crouch ? 0.5 : 1);
    P.x += mx * sp * dt;
    P.z += mz * sp * dt;
    P.face = lerpAng(P.face, Math.atan2(-mx, -mz), 1 - Math.exp(-10 * dt));
    stepT -= dt;
    if (stepT <= 0 && P.y === 0) {
      playFile(['wood', 'stone', 'gravel', 'leaves'][Math.floor(Math.random() * 4)], 0.35, rand(0.92, 1.1));
      stepT = 0.36;
    }
  } else {
    P.face = lerpAng(P.face, camYaw, 1 - Math.exp(-10 * dt));
    stepT = 0;
  }
  P.spd = moving ? 6.2 * Math.min(1, il) : 0;
  if (jumpReq && P.y <= 0.001 && !P.crouch) P.vy = 7.2;
  jumpReq = false;
  if (P.y > 0 || P.vy > 0) {
    P.vy -= 22 * dt;
    P.y += P.vy * dt;
    if (P.y <= 0) { P.y = 0; P.vy = 0; }
  }
  P.airborne = P.y > 0.01;
  resolve(P);
  if (reloadReq) { startReload(P); reloadReq = false; }
  if (swapReq) { cycleWeapon(P, 1); swapReq = false; }
  if (grenReq) { throwGrenade(P); grenReq = false; }
  if (pickReq) { pickReq = false; grabNearest(P); }
  if (healReq) { healReq = false; useMed(P); }
  if (scopeReq) { toggleScope(P); scopeReq = false; }
  const wantFire = mouseFire || touchFire;
  const w = WEAPONS[P.wpn];
  if (wantFire && (w.auto || !P.trig)) {
    if (P.fireCd <= 0 && P.reloadT <= 0 && P.swapT <= 0) {
      // hip-fired sniper is much less accurate than a scoped one
      let spread = w.scope && !P.scoped ? w.spread * 6 : w.spread;
      let dir = camTarget.clone().sub(camEye).normalize();
      if (aimAssist && diff === 'easy') {
        const t = assistDir(P, dir);
        if (t) { dir = t; spread *= 0.25; }
      }
      if (tryFire(P, camEye, dir, spread)) P.trig = true;
    }
  }
  if (!wantFire) P.trig = false;
}

// Easy aim assist: if an enemy sits close to the crosshair and a clear line, aim at its chest.
function assistDir(P, dir) {
  let best = null, bestDot = Math.cos(7 * Math.PI / 180);
  for (const e of entities) {
    if (e === P || !e.alive) continue;
    const to = new THREE.Vector3(e.x - camEye.x, 1.1 + e.y - camEye.y, e.z - camEye.z);
    const d = to.length();
    if (d > 45 || d < 0.5) continue;
    to.divideScalar(d);
    const dot = to.dot(dir);
    if (dot > bestDot && los(P.x, P.z, e.x, e.z)) { bestDot = dot; best = to; }
  }
  return best;
}
// E: pick up the nearest item within reach (walking over items also picks them up).
function grabNearest(P) {
  const best = nearestGrab(P);
  if (best) pickup(P, best);
  else toast('Nothing to pick up here', 0.9);
}
// The nearest loot within reach that the player can take now (drives the PICK UP button).
function nearestGrab(P) {
  if (!P.alive) return null;
  let best = null, bd = 2.2;
  for (const it of loots) {
    if (it.taken || !grabbable(P, it)) continue;
    const d = Math.hypot(it.x - P.x, it.z - P.z);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

// Guns the player has not picked up are never taken by walking over them: the PICK UP button (or E) takes them.
function grabbable(e, it) {
  if (WEAPONS[it.type] && e.isPlayer && !e.w[it.type].owned) return true;
  return wantsLoot(e, it);
}
// H or HEAL: use one carried medkit (+45 health, up to 100).
function useMed(e) {
  if (!e.alive) return;
  if (e.meds <= 0) { toast('No medkit left', 0.9); return; }
  if (e.hp >= 100) { toast('Health is full', 0.9); return; }
  e.meds--;
  e.hp = Math.min(100, e.hp + 45);
  toast('Healed', 0.9);
  playFile('ok', 0.5);
}

// ---------- bots
function canSeeEnt(a, b) { return los(a.x, a.z, b.x, b.z); }
function findCover(e, en) {
  let best = null, bd = 1e9;
  for (const o of obstacles) {
    if (o.off) continue;
    let cx, cz, rr;
    if (o.c) { cx = o.x; cz = o.z; rr = o.r; }
    else { cx = (o.minx + o.maxx) / 2; cz = (o.minz + o.maxz) / 2; rr = Math.max(o.maxx - o.minx, o.maxz - o.minz) / 2; }
    const dx = cx - en.x, dz = cz - en.z, dl = Math.hypot(dx, dz) || 1;
    if (dl > 60) continue;
    const px = cx + (dx / dl) * (rr + 0.9), pz = cz + (dz / dl) * (rr + 0.9);
    const d = Math.hypot(px - e.x, pz - e.z);
    if (d > 18 || d >= bd) continue;
    if (!isClear(px, pz, 0.4)) continue;
    if (los(en.x, en.z, px, pz)) continue;
    bd = d;
    best = { x: px, z: pz };
  }
  return best;
}
// A spot about 12 m out to one side of the target, so the bot can shoot from the flank.
function flankSpot(e, tgt) {
  const dx = e.x - tgt.x, dz = e.z - tgt.z, dl = Math.hypot(dx, dz) || 1;
  const ux = dx / dl, uz = dz / dl;
  const side = Math.random() < 0.5 ? -1 : 1;
  for (const s of [side, -side]) {
    const x = tgt.x - uz * s * 12 + ux * 4, z = tgt.z + ux * s * 12 + uz * 4;
    if (isClear(x, z, 0.8) && los(x, z, tgt.x, tgt.z)) return { x, z };
  }
  return null;
}
function pickLootGoal(e) {
  let best = null, bs = 55;
  const need = e.hp < 60 ? 'medkit' : e.armour < 30 ? 'armour' : null;
  for (const it of loots) {
    if (it.taken) continue;
    if (it.type === 'grenade') continue;          // bots do not throw grenades yet
    if (it.type === 'medkit' && e.meds >= 2) continue;
    let s = Math.hypot(it.x - e.x, it.z - e.z);
    if (need && it.type === need) s *= 0.5;
    if (WEAPONS[it.type]) {
      if (e.w[it.type].owned) s *= 2.5;                         // already owned: no pull
      else s *= WTIER[it.type] > WTIER[e.wpn] ? 0.5 : 1.6;     // a better gun is a strong pull
    } else if (it.type === 'ammo') {
      s *= e.ammo[it.kind] < AMMO_CAP[it.kind] / 3 ? 0.6 : 1.5;
    }
    if (s < bs) { bs = s; best = it; }
  }
  if (best) { e.goal = { x: best.x, z: best.z }; e.goalItem = best; e.goalAge = 0; return true; }
  return false;
}
function botThink(e) {
  const D = DIFF[diff];
  let best = null, bd = e.sight;
  for (const o of entities) {
    if (o === e || !o.alive) continue;
    const d = Math.hypot(o.x - e.x, o.z - e.z);
    if (d < bd && canSeeEnt(e, o)) { best = o; bd = d; }
  }
  if (best) { e.seen = true; e.seenT = matchT; e.lastSeen = { x: best.x, z: best.z }; }
  if (best !== e.engage) {
    e.engage = best;
    if (best) {
      e.reactT = rand(D.react[0], D.react[1]);
      e.strafe = Math.random() < 0.5 ? -1 : 1;
      e.flankOn = bd > 14 && (e.flankForce || Math.random() < D.flank);
      e.flankGoal = null; e.flankT = 0;
      if (e.flankOn) dbg.flanks++;
    } else {
      e.flankOn = false; e.flankGoal = null;
    }
  }
  const hadCover = !!e.cover;
  e.cover = best && e.hp < D.cover ? findCover(e, best) : null;
  if (e.cover && !hadCover) dbg.covers++;
  e.goalAge += 0.27;
  if (!best) {
    const r = zoneR(matchT);
    const memo = e.seen && matchT - e.seenT < D.memT && Math.hypot(e.lastSeen.x - e.x, e.lastSeen.z - e.z) > 2;
    if (memo) {
      e.goal = e.lastSeen; e.goalItem = null; e.goalAge = 0;     // search where the enemy was last seen
    } else if (Math.hypot(e.x, e.z) > r - 1) {
      const p = randPointIn(Math.max(10, r * 0.6));
      e.goal = p; e.goalItem = null; e.goalAge = 0;
    } else if (!e.goal || e.goalAge > 10 || Math.hypot(e.goal.x - e.x, e.goal.z - e.z) < 1.2 || (e.goalItem && e.goalItem.taken)) {
      if (!pickLootGoal(e)) {
        let p = null;
        for (let k = 0; k < 12 && !p; k++) {
          const q = randPointIn(140);
          if (isClear(q.x, q.z, 0.6)) p = q;
        }
        e.goal = p || { x: 0, z: 0 };
        e.goalItem = null;
        e.goalAge = 0;
      }
    }
    const st = e.w[e.wpn], w = WEAPONS[e.wpn];
    if (st.mag < w.mag / 2 && e.ammo[w.ammo] > 0) startReload(e);
  } else if (e.swapT <= 0 && e.reloadT <= 0) {
    // pick the gun that suits the range: shotgun up close, sniper far away
    const want = pickWeaponFor(e, bd);
    const cur = WEAPONS[e.wpn];
    const empty = e.w[e.wpn].mag <= 0 && e.ammo[cur.ammo] <= 0;
    if (want !== e.wpn && (empty || matchT - (e.lastSwitchT || 0) > 2)) { switchTo(e, want); e.lastSwitchT = matchT; }
  }
}
function pickWeaponFor(e, d) {
  const pref = d < 12 ? ['shotgun', 'smg', 'pistol', 'rifle', 'sniper']
    : d < 28 ? ['smg', 'rifle', 'pistol', 'shotgun', 'sniper']
    : d < 60 ? ['rifle', 'sniper', 'smg', 'pistol', 'shotgun']
    : ['sniper', 'rifle', 'smg', 'pistol', 'shotgun'];
  for (const k of pref) {
    const st = e.w[k];
    if (st.owned && (st.mag > 0 || e.ammo[WEAPONS[k].ammo] > 0)) return k;
  }
  return e.wpn;
}
function botUpdate(e, dt) {
  const D = DIFF[diff];
  if (e.healT > 0) {                        // standing still with a medkit in hand
    e.healT -= dt; e.spd = 0;
    if (e.healT <= 0) { e.healT = 0; e.hp = Math.min(100, e.hp + 45); dbg.heals++; }
    return;
  }
  e.think -= dt;
  if (e.think <= 0) { e.think = rand(0.22, 0.35); botThink(e); }
  if (e.engage) e.reactT = Math.max(0, e.reactT - dt);
  const tgt = e.engage && e.engage.alive ? e.engage : null;
  const td = tgt ? Math.hypot(tgt.x - e.x, tgt.z - e.z) : 0;
  if ((!tgt || td > 25) && e.meds > 0 && e.hp < D.heal) {   // hurt and nobody close: patch up
    e.healT = 1.6; e.meds--; e.spd = 0;
    return;
  }
  let gx = null, gz = null, spd = 5;
  if (tgt) {
    const dx = tgt.x - e.x, dz = tgt.z - e.z, d = td || 0.01;
    if (e.flankOn && !e.cover) {
      if (!e.flankGoal) e.flankGoal = flankSpot(e, tgt);
      e.flankT += dt;
      if (!e.flankGoal || e.flankT > 9 || Math.hypot(e.flankGoal.x - e.x, e.flankGoal.z - e.z) < 1.5) e.flankOn = false;
      else { gx = e.flankGoal.x; gz = e.flankGoal.z; spd = 5.2; }
    }
    if (gx === null) {
      if (e.cover) { gx = e.cover.x; gz = e.cover.z; spd = 5.6; }
      else if (d > 26) { gx = tgt.x; gz = tgt.z; spd = 5.4; }
      else if (d < 11) { gx = e.x - (dx / d) * 6; gz = e.z - (dz / d) * 6; spd = 4.4; }
      else { const sa = 4 * (0.5 + 0.5 * e.skill); gx = e.x + (-dz / d) * e.strafe * sa; gz = e.z + (dx / d) * e.strafe * sa; spd = 3.4; }
    }
    e.face = lerpAng(e.face, Math.atan2(-dx, -dz), 1 - Math.exp(-8 * dt));
  } else if (e.goal) {
    const rt = houseRoute(e, e.goal.x, e.goal.z);
    gx = rt.x; gz = rt.z; spd = 5.2;
  }
  let mvx = 0, mvz = 0;
  if (gx !== null) {
    const dx = gx - e.x, dz = gz - e.z, d = Math.hypot(dx, dz);
    if (d > 0.25) {
      const s = Math.min(d, spd * dt);
      mvx = (dx / d) * s; mvz = (dz / d) * s;
    }
  }
  e.x += mvx; e.z += mvz;
  resolve(e);
  e.spd = Math.hypot(mvx, mvz) / Math.max(dt, 1e-4);
  if (!tgt && e.spd > 0.3) e.face = lerpAng(e.face, Math.atan2(-mvx, -mvz), 1 - Math.exp(-10 * dt));
  // stuck check: pick a new goal if barely moving
  e.stuckT += dt;
  if (e.stuckT > 1.5) {
    if (!tgt && Math.hypot(e.x - e.lastX, e.z - e.lastZ) < 0.5) e.goal = null;
    e.lastX = e.x; e.lastZ = e.z; e.stuckT = 0;
  }
  if (tgt) {
    const cx = tgt.x - e.x, cy = 1.2 - 1.4, cz = tgt.z - e.z;
    const cl = Math.hypot(cx, cy, cz) || 1;
    e.aim.set(cx / cl, cy / cl, cz / cl);
    if (e.reactT <= 0 && e.fireCd <= 0 && e.reloadT <= 0 && canSeeEnt(e, tgt)) {
      const origin = new THREE.Vector3(e.x, 1.4, e.z).addScaledVector(e.aim, 0.4);
      const dist = Math.hypot(tgt.x - e.x, tgt.z - e.z);
      const toT = new THREE.Vector3(tgt.x - origin.x, 1.1 - origin.y, tgt.z - origin.z).normalize();
      const spread = (WEAPONS[e.wpn].spread + 0.02 + dist * 0.0035) * e.acc;
      tryFire(e, origin, toT, spread);
    }
  } else {
    e.aim.set(-Math.sin(e.face), 0, -Math.cos(e.face));
  }
}

// ---------- pickups
function pickup(e, it) {
  it.taken = true;
  it.obj.visible = false;
  let msg;
  if (WEAPONS[it.type]) {
    const w = WEAPONS[it.type], st = e.w[it.type];
    if (!st.owned) {
      st.owned = true; st.mag = w.mag;
      msg = w.name;
      if (e.isPlayer || WTIER[it.type] > WTIER[e.wpn]) switchTo(e, it.type);   // grab a new gun straight away; bots only swap up to a better one
    } else {
      e.ammo[w.ammo] = Math.min(AMMO_CAP[w.ammo], e.ammo[w.ammo] + AMMO_PACK[w.ammo]);
      msg = w.name + ' ammo';
    }
  } else if (it.type === 'ammo') {
    e.ammo[it.kind] = Math.min(AMMO_CAP[it.kind], e.ammo[it.kind] + AMMO_PACK[it.kind]);
    msg = 'Ammo';
  } else if (it.type === 'grenade') {
    e.gren = Math.min(GREN_CAP, e.gren + 1);
    msg = 'Grenade';
  } else if (it.type === 'medkit') {
    e.meds = Math.min(e.isPlayer ? PLAYER_MEDS : 2, e.meds + 1);   // the player and bots carry medkits to use later
    msg = 'Medkit';
  } else if (it.type === 'cash') {
    const v = it.kind || COIN_CASH;
    addCoins(v);
    msg = v + ' coins';
  } else {
    e.armour = Math.min(100, e.armour + 50);
    msg = 'Armour';
  }
  if (e.isPlayer) {
    toast('Picked up ' + msg, 1.2);
    playFile('ok', 0.5);
  }
}
// Bots leave grenades alone for now. The player only takes one when there is room.
function wantsLoot(e, it) {
  if (it.type === 'cash') return e.isPlayer;                                  // coins are the player's money only
  if (WEAPONS[it.type] && e.isPlayer && !e.w[it.type].owned) return false;   // the player picks up new guns with PICK UP or E
  if (it.type === 'grenade') return e.isPlayer && e.gren < GREN_CAP;
  if (it.type === 'medkit') return e.meds < (e.isPlayer ? PLAYER_MEDS : 2);
  return true;
}
function pickups() {
  for (const e of entities) {
    if (!e.alive) continue;
    for (const it of loots) {
      if (it.taken) continue;
      if (Math.hypot(it.x - e.x, it.z - e.z) < 1.3 && wantsLoot(e, it)) pickup(e, it);
    }
  }
}

// ---------- match flow
function step(dt) {
  matchT += dt;
  updatePlayer(dt);
  for (const e of entities) {
    if (!e.isPlayer && e.alive) botUpdate(e, dt);
  }
  for (const e of entities) {
    e.kick *= Math.exp(-14 * dt);
    e.swapT = Math.max(0, e.swapT - dt);
    if (!e.alive) continue;
    e.fireCd = Math.max(0, e.fireCd - dt);
    e.shootT = Math.max(0, e.shootT - dt);
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { e.reloadT = 0; finishReload(e); } }
  }
  recoilOff *= Math.exp(-9 * dt);
  updateGrenades(dt);
  zoneDamage(dt);
  pickups();
  if (state === 'playing' && entities[0].alive && matchT >= MATCH_MAX) endMatch('time');
}
function toast(msg, sec = 1.6) {
  const el = $('toast');
  el.textContent = msg;
  el.style.opacity = '1';
  toastT = sec;
}
function lockPointer() {
  if (coarse) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (err) { /* pointer lock not available: keyboard and mouse still work */ }
}
function startMatch() {
  initAudio();
  spawnLoot();
  spawnAll();
  clearGrenades();
  recoilOff = 0; mouseFire = false; touchFire = false;
  matchT = 0; crossT = 0; hurtA = 0; toastT = 0; feed = []; renderFeed();
  hitMarkT = 0; dirT = 0; crouchReq = false;
  matchCoins = 0;
  paintGuns(entities[0].gunRoot);
  state = 'playing';
  $('menu').classList.add('hidden');
  $('end').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (touchUI) $('touch').style.display = 'block';
  toast('Drop in and loot up!', 2.2);
  lockPointer();
}
function endMatch(kind, rank) {
  if (state !== 'playing') return;
  state = 'ended';
  mouseFire = false; touchFire = false; dragLook = false;
  clearGrenades();
  if (document.pointerLockElement) document.exitPointerLock();
  const P = entities[0];
  const placeTxt = kind === 'win' ? 'Place #1 of ' + (botN + 1) : kind === 'lose' ? 'Place #' + rank + ' of ' + (botN + 1) : 'Still alive at time up';
  const score = P.kills * 100 + Math.floor(matchT) + (kind === 'win' ? 300 : 0);
  const isBest = score > bestScore;
  if (isBest) { bestScore = score; localStorage.setItem('arena-best', String(score)); }
  // placement coins: winning pays most, then the higher finishes, time-up alive pays a middle amount
  const placeCoins = kind === 'win' ? 150 : kind === 'lose' ? (rank <= 3 ? 60 : rank <= 10 ? 25 : 10) : 40;
  addCoins(placeCoins);
  bump('arena-matches', 1);
  if (kind === 'win') bump('arena-wins', 1);
  bump('arena-kills', P.kills);
  let title, sub;
  if (kind === 'win') { title = 'WINNER WINNER'; sub = 'Last one standing.'; }
  else if (kind === 'lose') { title = 'ELIMINATED'; sub = `You finished #${rank} of ${botN + 1}.`; }
  else { title = "TIME'S UP"; sub = `${aliveCount()} still alive when the clock ran out.`; }
  $('endtitle').textContent = title;
  $('endsub').textContent = sub;
  $('endsum').textContent = `Kills ${P.kills}   Survived ${fmtTime(matchT)}   ${placeTxt}`;
  $('endscore').textContent = `Score ${score}   Best ${bestScore}` + (isBest ? '  (new best!)' : '');
  $('endcoins').textContent = `Coins earned ${matchCoins}   (kills, loot and place)   Wallet ${wallet}`;
  $('bestmenu').textContent = 'Best score: ' + bestScore;
  $('end').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('touch').style.display = 'none';
}
function fmtTime(s) {
  const t = Math.floor(s), m = Math.floor(t / 60), r = t % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}
function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  mouseFire = false; touchFire = false; dragLook = false;
  $('pause').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function resume() {
  if (state !== 'paused') return;
  state = 'playing';
  $('pause').classList.add('hidden');
  lockPointer();
}

// ---------- animation and pose per frame
function animateEntity(e, dt) {
  e.mixer.update(dt);
  const inMenu = state === 'menu' || state === 'loading';
  if (!e.alive && e.corpseT > 0) e.corpseT -= dt;
  const show = inMenu ? (showcaseOn ? e.isPlayer : e.id < 4) : (e.alive || e.corpseT > 0);
  e.rig.visible = show;
  e.gunRoot.visible = show && !showcaseOn;
  if (!show) return;
  if (e.alive) {
    let name;
    if (e.menuAnim) name = e.menuAnim;
    else if (e.healT > 0 || (e.crouch && e.spd < 0.4)) name = 'Crouch';
    else if (e.shootT > 0) name = 'Shoot';
    else if (e.airborne) name = 'Jump';
    else name = e.spd > 5.4 ? 'Run' : e.spd > 0.4 ? 'Walk' : 'Idle';
    playAnim(e, name, 0.15);
  }
  e.rig.position.set(e.x, e.y, e.z);
  e.rig.rotation.y = e.face + FACE;
  e.rig.updateMatrixWorld(true);
  const hp = new THREE.Vector3();
  e.hand.getWorldPosition(hp);
  // the gun is pulled back toward the body for a moment after each shot
  e.gunRoot.position.copy(hp).addScaledVector(e.aim, 0.08 - e.kick * 0.07);
  e.gunRoot.lookAt(hp.x + e.aim.x, hp.y + e.aim.y, hp.z + e.aim.z);
  showGun(e);
  e.gunRoot.updateMatrixWorld(true);
  e.hitFlash = Math.max(0, e.hitFlash - dt);
  const glow = Math.min(1, e.hitFlash * 5) * 0.6;
  for (const m of e.mats) m.emissive.setRGB(glow, 0, 0);
}
function camPlace() {
  camera.position.copy(camEye);
  camera.lookAt(camTarget);
}
function menuCamera(now) {
  const tall = camera.aspect < 1;
  camera.position.set(Math.sin(now * 0.00015) * 0.6, 1.7, tall ? 12 : 7.6);
  camera.lookAt(0, 2.25, 0);
}
function setText(id, v) {
  const el = $(id);
  if (el.textContent !== String(v)) el.textContent = v;
}
// Simple flat icon for each gun, drawn in the weapon slot (50 x 26 box).
const WICON = {
  pistol: '<rect x="4" y="6" width="28" height="7" rx="2"/><rect x="21" y="13" width="6" height="10" rx="1"/>',
  smg: '<rect x="2" y="8" width="34" height="6" rx="2"/><rect x="14" y="14" width="5" height="10"/><rect x="34" y="9" width="12" height="4"/>',
  rifle: '<rect x="2" y="9" width="40" height="5" rx="2"/><rect x="10" y="14" width="5" height="9"/><rect x="36" y="7" width="12" height="3"/>',
  shotgun: '<rect x="2" y="8" width="44" height="4" rx="2"/><rect x="2" y="12.5" width="44" height="4" rx="2"/><rect x="14" y="16" width="6" height="8"/>',
  sniper: '<rect x="2" y="10" width="46" height="4" rx="2"/><rect x="18" y="5" width="14" height="5" rx="2"/><rect x="18" y="14" width="5" height="8"/>',
};
let wslots = [];
function buildWeaponBar() {
  const bar = $('wbar');
  bar.innerHTML = WKEYS.map((k, i) =>
    `<button class="wslot" data-k="${k}"><span class="sn">${i + 1}</span><span class="am"></span>` +
    `<svg class="ic" viewBox="0 0 50 26">${WICON[k]}</svg><span class="nm">${WEAPONS[k].name}</span></button>`).join('');
  wslots = [...bar.querySelectorAll('.wslot')];
  wslots.forEach((b) => b.addEventListener('click', () => {
    if (state !== 'playing') return;
    const P = entities[0], k = b.dataset.k;
    if (!P.alive) return;
    if (!P.w[k].owned) { toast('Not picked up yet. Find a ' + WEAPONS[k].name + ' and press PICK UP', 1.6); return; }
    switchTo(P, k);
  }));
}
function updateWeaponBar(P) {
  WKEYS.forEach((k, i) => {
    const el = wslots[i];
    if (!el) return;
    const owned = P.w[k].owned;
    el.classList.toggle('on', owned && k === P.wpn);
    el.classList.toggle('empty', !owned);
    const am = owned ? `${P.w[k].mag}/${P.ammo[WEAPONS[k].ammo]}` : 'Empty';
    const amEl = el.querySelector('.am');
    if (amEl.textContent !== am) amEl.textContent = am;
  });
}
function itemLabel(it) {
  if (WEAPONS[it.type]) return WEAPONS[it.type].name;
  return { ammo: 'Ammo', grenade: 'Grenade', medkit: 'Medkit' }[it.type] || 'Armour';
}
function updateHud(dt) {
  $('keys').style.display = state === 'playing' && !touchUI ? 'block' : 'none';
  if (state === 'playing' || state === 'paused' || state === 'ended') {
    const P = entities[0];
    setText('alive', aliveCount() + ' alive');
    setText('kills', 'Kills ' + P.kills);
    setText('coinv', wallet);
    setText('zonet', zoneText());
    $('zonet').classList.toggle('warn', ZONE.some((p) => matchT >= p.at && matchT < p.at + p.dur));
    $('hpbar').style.width = clamp(P.hp, 0, 100) + '%';
    setText('hpnum', Math.max(0, Math.round(P.hp)));
    $('armbar').style.width = clamp(P.armour, 0, 100) + '%';
    const w = WEAPONS[P.wpn];
    updateWeaponBar(P);
    setText('grencnt', 'Grenades ' + P.gren);
    setText('grb', P.gren);
    setText('healn', P.meds);
    setText('healb', P.meds);
    $('reload').classList.toggle('busy', P.reloadT > 0);
    if (P.reloadT > 0) $('rc').style.strokeDashoffset = String(100 * P.reloadT / w.reload);
    if (state === 'playing') updateGuide(P, dt);
    const near = nearestGrab(P);
    const pb = $('pickbtn');
    pb.classList.toggle('hidden', !near);
    if (near) setText('pickbtn', 'PICK UP: ' + itemLabel(near));
    setText('diffp', 'Bots: ' + DIFF[diff].name);
    setText('stance', P.crouch ? 'Crouched' : '');
    hitMarkT = Math.max(0, hitMarkT - dt);
    const hm = $('hitm');
    const hmc = hitMarkT > 0 ? (hitMarkKill ? 'on kill' : hitMarkHead ? 'on head' : 'on') : '';
    if (hm.className !== hmc) hm.className = hmc;
    dirT = Math.max(0, dirT - dt);
    const dEl = $('dirind');
    dEl.style.transform = 'rotate(' + dirAng.toFixed(1) + 'deg)';
    dEl.style.opacity = String(Math.min(1, dirT / 0.4));
    const sb = w.scope ? 'flex' : 'none';
    if ($('scope').style.display !== sb) $('scope').style.display = sb;
    updateScope(dt);
    hurtA = Math.max(0, hurtA - dt * 1.6);
    $('hurt').style.opacity = String(hurtA * 0.9);
    crossT = Math.max(0, crossT - dt);
    $('cross').classList.toggle('hit', crossT > 0);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = '0'; }
    if (feed.length && matchT - feed[feed.length - 1].t > 6) { feed = feed.filter((f) => matchT - f.t < 6); renderFeed(); }
    drawMiniAccum += dt;
    if (drawMiniAccum > 0.2) { drawMiniAccum = 0; drawMini(); }
  }
}
// Guide for new players: one hint line, a yellow arrow to the target, and the gun markers early on.
const GUN_KEYS = ['smg', 'rifle', 'shotgun', 'sniper'];
function nearestLooseGun(P) {
  let best = null, bd = Infinity;
  for (const it of loots) {
    if (it.taken || !WEAPONS[it.type] || it.type === 'pistol') continue;
    if (P.w[it.type] && P.w[it.type].owned) continue;
    const d = Math.hypot(it.x - P.x, it.z - P.z);
    if (d < bd) { bd = d; best = it; }
  }
  return best ? { it: best, d: bd } : null;
}
function updateGuide(P, dt) {
  const hasGun = GUN_KEYS.some((k) => P.w[k] && P.w[k].owned);
  const early = matchT < 90;
  for (const it of loots) {
    if (it.obj.userData.beam) it.obj.userData.beam.visible = !it.taken && (early || !hasGun);
  }
  const outside = P.alive && Math.hypot(P.x, P.z) > zoneR(matchT);
  const near = P.alive ? nearestGrab(P) : null;
  let hint = '', target = null;
  if (outside) { hint = 'You are outside the zone - run to the circle!'; target = { x: 0, z: 0 }; }
  else if (near) { hint = touchUI ? 'Tap PICK UP to take it' : 'Tap PICK UP (or press E) to take it'; }
  else if (!hasGun && P.alive) {
    hint = 'Find a gun - go to the yellow markers';
    const g = nearestLooseGun(P);
    if (g && g.d > 6) target = g.it;
  }
  const hEl = $('hint');
  if (hEl.textContent !== hint) hEl.textContent = hint;
  hEl.classList.toggle('hidden', !hint);
  const nEl = $('navarr');
  if (target) {
    const dx = target.x - P.x, dz = target.z - P.z;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz) * 180 / Math.PI;
    nEl.style.transform = 'rotate(' + ang.toFixed(1) + 'deg)';
    nEl.style.opacity = '1';
  } else nEl.style.opacity = '0';
}
// First-run tutorial: skippable cards, shown once before the first drop, and again from HOW TO PLAY.
const TUT = [
  ['Move', 'Use WASD, or the ring on the left of the screen on a phone.'],
  ['Look', 'Move the mouse to look around. On a phone, drag on the right side.'],
  ['Fire', 'Click, or tap FIRE, to shoot. The ammo count is on the gun slot at the bottom right.'],
  ['Swap guns', 'Press 1 to 5, or tap a gun slot, to swap guns.'],
  ['Pick up', 'Walk up to a gun, then tap PICK UP or press E. Walking over a gun does not take it.'],
  ['Stay in the safe circle', 'The blue ring shrinks. Outside it the zone hurts you, so run back in.'],
  ['Last one alive wins', 'Find a gun, stay alive and be the last one standing. Good luck!'],
];
let tutStep = 0, tutAfter = null;
function renderTut() {
  const [title, body] = TUT[tutStep];
  setText('tutn', (tutStep + 1) + ' of ' + TUT.length);
  setText('tuttitle', title);
  setText('tuttext', body);
  setText('tutnext', tutStep === TUT.length - 1 ? 'GOT IT' : 'NEXT');
}
function openTutorial(after) {
  tutStep = 0; tutAfter = after || null;
  renderTut();
  $('tut').classList.remove('hidden');
}
function closeTutorial() {
  $('tut').classList.add('hidden');
  localStorage.setItem('arena-tut', '1');
  const f = tutAfter; tutAfter = null;
  if (f) f();
}
// Scope: the sniper zooms the camera in while the player holds the scope on.
function updateScope(dt) {
  const P = entities[0];
  const on = state === 'playing' && P.alive && P.scoped && WEAPONS[P.wpn].scope;
  const want = on ? 18 : 62;
  const f = camera.fov + (want - camera.fov) * (1 - Math.exp(-12 * Math.max(dt, 0)));
  const next = Math.abs(f - want) < 0.05 ? want : f;
  if (next !== camera.fov) { camera.fov = next; camera.updateProjectionMatrix(); }
  const zoomed = on && camera.fov < 40;
  $('scopeov').classList.toggle('on', zoomed);
  $('cross').style.visibility = zoomed ? 'hidden' : '';
}
let drawMiniAccum = 0;
const mini = $('mini'), mctx = mini.getContext('2d');
function drawMini() {
  const W = 300, c = W / 2, S = (W / 2) / (MAP_R + 14);
  mctx.clearRect(0, 0, W, W);
  mctx.fillStyle = 'rgba(20,40,60,0.6)';
  mctx.beginPath(); mctx.arc(c, c, c, 0, TAU); mctx.fill();
  mctx.fillStyle = '#e9d8a0';
  mctx.beginPath(); mctx.arc(c, c, MAP_R * S, 0, TAU); mctx.fill();
  mctx.fillStyle = '#7cbb55';
  mctx.beginPath(); mctx.arc(c, c, (MAP_R - 9) * S, 0, TAU); mctx.fill();
  mctx.fillStyle = '#5b6470';
  for (const b of buildings) mctx.fillRect(c + b.x * S - 3, c + b.z * S - 3, 6, 6);
  const r = zoneR(matchT) * S;
  mctx.strokeStyle = '#59b8ff'; mctx.lineWidth = 2.5;
  mctx.beginPath(); mctx.arc(c, c, r, 0, TAU); mctx.stroke();
  const P = entities[0];
  const px = c + P.x * S, pz = c + P.z * S;
  const fx0 = -Math.sin(camYaw), fz0 = -Math.cos(camYaw);
  mctx.fillStyle = '#ff8a1f';
  mctx.beginPath();
  mctx.moveTo(px + fx0 * 13, pz + fz0 * 13);
  mctx.lineTo(px - fz0 * 6, pz + fx0 * 6);
  mctx.lineTo(px + fz0 * 6, pz - fx0 * 6);
  mctx.closePath(); mctx.fill();
  mctx.beginPath(); mctx.arc(px, pz, 4, 0, TAU); mctx.fill();
}

// ---------- menu, input
function setupLineup() {
  entities.forEach((e, i) => {
    if (i >= 4) return;
    e.x = -3.3 + i * 2.2; e.z = 0; e.y = 0;
    e.face = Math.PI;
    e.aim.set(0, 0, 1);
    e.menuAnim = ['Idle', 'Walk', 'Run', 'Shoot'][i];
    e.wpn = i < 2 ? 'pistol' : 'rifle';
    e.alive = true;
    playAnim(e, e.menuAnim, 0.1);
  });
}
// ---------- landscape and full screen (phones). Fullscreen and the orientation lock need a tap first.
function fullscreenOn() { return !!document.fullscreenElement; }
function goFullscreen() {
  const de = document.documentElement;
  if (!de.requestFullscreen || !document.fullscreenEnabled) return Promise.reject(new Error('no fullscreen'));
  return de.requestFullscreen({ navigationUI: 'hide' });
}
function lockLandscape() {
  try {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  } catch (err) { /* this browser cannot lock the screen: the rotate prompt covers it */ }
}
// the first tap on a phone tries fullscreen, then the landscape lock (both ignored if refused)
function firstTapLandscape() {
  if (!coarse || fullscreenOn()) return;
  goFullscreen().then(lockLandscape).catch(() => {});
}
function syncFullscreenButtons() {
  const on = fullscreenOn();
  document.querySelectorAll('.fsbtn').forEach((b) => {
    b.textContent = on ? 'EXIT FULL SCREEN' : 'FULL SCREEN';
    b.style.display = document.fullscreenEnabled && coarse ? 'block' : 'none';
  });
}
function toggleFullscreen() {
  if (fullscreenOn()) { document.exitFullscreen().catch(() => {}); return; }
  goFullscreen().then(lockLandscape).catch(() => {});
}
window.addEventListener('pointerdown', firstTapLandscape);
document.addEventListener('fullscreenchange', syncFullscreenButtons);
// a phone turned upright during a match pauses it (the rotate prompt covers the game)
matchMedia('(orientation: portrait)').addEventListener('change', (ev) => {
  if (ev.matches && coarse && state === 'playing') pause();
});

function bindInput() {
  window.addEventListener('keydown', (ev) => {
    if (ev.target && ev.target.tagName === 'INPUT') return;   // typing a name in the lobby
    keys[ev.code] = true;
    if (ev.code === 'Space') { ev.preventDefault(); if (!ev.repeat) jumpReq = true; }
    if (ev.code === 'KeyR' && !ev.repeat) reloadReq = true;
    if (state === 'playing' && !ev.repeat) {
      const d = /^Digit([1-5])$/.exec(ev.code);
      if (d) switchTo(entities[0], WKEYS[+d[1] - 1]);
      if (ev.code === 'KeyG') grenReq = true;
      if (ev.code === 'KeyF') scopeReq = true;
      if (ev.code === 'KeyC') crouchReq = true;
      if (ev.code === 'KeyE') pickReq = true;
      if (ev.code === 'KeyH') healReq = true;
    }
    if (ev.code === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
  });
  window.addEventListener('keyup', (ev) => { keys[ev.code] = false; });
  window.addEventListener('wheel', (ev) => {
    if (state === 'playing') cycleWeapon(entities[0], ev.deltaY > 0 ? 1 : -1);
  }, { passive: true });
  window.addEventListener('contextmenu', (ev) => ev.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && state === 'playing') pause();
  });
  window.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest && ev.target.closest('button')) return;
    if (ev.pointerType === 'mouse') {
      if (ev.button === 0) mouseFire = true;
      if (ev.button === 2) dragLook = true;
      if (state === 'playing' && !document.pointerLockElement) lockPointer();
      return;
    }
    if (state !== 'playing') return;
    if (ev.target.closest && ev.target.closest('.tbtn')) return;
    if (ev.clientX < window.innerWidth * 0.5) {
      // the stick is a fixed ring: a press starts it only near the ring, and the ring centre is its zero
      const r = $('stick').getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (stick.id === null && Math.hypot(ev.clientX - cx, ev.clientY - cy) < 110) {
        stick.id = ev.pointerId; stick.ox = cx; stick.oy = cy; stick.x = 0; stick.y = 0;
      }
    } else if (look.id === null) {
      look.id = ev.pointerId; look.px = ev.clientX; look.py = ev.clientY;
    }
  });
  window.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'mouse') {
      if (document.pointerLockElement || dragLook) {
        const zs = entities[0].scoped ? 0.5 : 1;   // slower aim while looking down the scope
        camYaw -= ev.movementX * 0.0022 * zs * sens;
        camPitch = clamp(camPitch + ev.movementY * 0.0018 * zs * sens, -0.2, 0.7);
      }
      return;
    }
    if (ev.pointerId === look.id) {
      const zs = entities[0].scoped ? 0.5 : 1;
      camYaw -= (ev.clientX - look.px) * 0.005 * zs * sens;
      camPitch = clamp(camPitch + (ev.clientY - look.py) * 0.004 * zs * sens, -0.2, 0.7);
      look.px = ev.clientX; look.py = ev.clientY;
    } else if (ev.pointerId === stick.id) {
      const dx = ev.clientX - stick.ox, dy = ev.clientY - stick.oy;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, len / 50);
      stick.x = (dx / len) * k;
      stick.y = (dy / len) * k;
      $('knob').style.transform = `translate(${stick.x * 45}px, ${stick.y * 45}px)`;
    }
  });
  const endPtr = (ev) => {
    if (ev.pointerType === 'mouse') { if (ev.button === 0) mouseFire = false; if (ev.button === 2) dragLook = false; return; }
    if (ev.pointerId === look.id) look.id = null;
    if (ev.pointerId === stick.id) {
      stick.id = null; stick.x = 0; stick.y = 0;
      $('knob').style.transform = '';
    }
  };
  window.addEventListener('pointerup', endPtr);
  window.addEventListener('pointercancel', endPtr);
  const holdBtn = (id, onDown, onUp) => {
    const el = $(id);
    el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); onDown(); });
    const up = (ev) => { ev.preventDefault(); if (onUp) onUp(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  };
  holdBtn('fire', () => { touchFire = true; }, () => { touchFire = false; });
  holdBtn('jump', () => { jumpReq = true; });
  holdBtn('reload', () => { reloadReq = true; });
  holdBtn('heal', () => { healReq = true; });
  holdBtn('gren', () => { grenReq = true; });
  holdBtn('scope', () => { scopeReq = true; });
  holdBtn('crouch', () => { crouchReq = true; });
  holdBtn('swap', () => { swapReq = true; });

  const click = () => playFile('click', 0.4);
  $('pickbtn').addEventListener('click', () => { click(); if (state === 'playing') grabNearest(entities[0]); });
  $('play').addEventListener('click', () => { click(); firstStart(); });
  $('again').addEventListener('click', () => { click(); startWithCountdown(); });
  $('tutnext').addEventListener('click', () => { click(); if (tutStep >= TUT.length - 1) closeTutorial(); else { tutStep++; renderTut(); } });
  $('tutskip').addEventListener('click', () => { click(); closeTutorial(); });
  $('tutagain').addEventListener('click', () => { click(); openTutorial(null); });
  $('lobbybtn').addEventListener('click', () => { click(); backToLobby(); });
  $('quitbtn').addEventListener('click', () => { click(); backToLobby(); });
  for (const id of ['fsbtn', 'fsbtn2']) $(id).addEventListener('click', () => { click(); toggleFullscreen(); });
  syncFullscreenButtons();
  $('resume').addEventListener('click', () => { click(); resume(); });
  $('gfx').addEventListener('click', () => {
    click();
    quality = quality === 'low' ? 'high' : 'low';
    localStorage.setItem('arena-gfx', quality);
    applyQuality();
  });
  // skin swatches and difficulty buttons on the start screen
  SKINS.forEach((s, k) => {
    const b = document.createElement('button');
    b.className = 'sw';
    b.style.background = '#' + s.hex.toString(16).padStart(6, '0');
    b.title = s.name;
    b.setAttribute('aria-label', 'Skin: ' + s.name);
    b.addEventListener('click', () => {
      if (!owns('col:' + k)) { click(); lobbyMsg('Locked. Buy it in the SHOP for ' + priceOf('col:' + k) + ' coins.'); return; }
      click();
      playerSkin = k;
      localStorage.setItem('arena-skin', String(k));
      setSkin(entities[0], s.hex);
      refreshPicks();
    });
    $('skins').appendChild(b);
  });
  // characters and dress
  buildCharCards();
  buildOptRow('hats', HAT_LIST, 'hat');
  buildOptRow('hatcs', SKINS.map((c) => c.name), 'hatc', true);
  buildOptRow('bags', ['None', 'Backpack'], 'bag');
  buildOptRow('bagcs', SKINS.map((c) => c.name), 'bagc', true);
  buildOptRow('shades', ['Off', 'On'], 'shades');
  $('rchars').addEventListener('click', () => { click(); setOutfit({ char: pickOwned('char', CHARS.length) }); });
  $('zchars').addEventListener('click', () => { click(); setOutfit({ char: 0 }); });
  $('rdress').addEventListener('click', () => { click(); setOutfit({ hat: pickOwned('hat', HAT_LIST.length), hatc: pickOwned('hatc', SKINS.length), bag: pickOwned('bag', 2), bagc: pickOwned('bagc', SKINS.length), shades: pickOwned('shades', 2) }); });
  $('zdress').addEventListener('click', () => { click(); setOutfit({ hat: 0, hatc: 0, bag: 0, bagc: 0, shades: 0 }); });
  for (const b of $('diffs').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      click();
      diff = b.dataset.d;
      localStorage.setItem('arena-diff', diff);
      refreshPicks();
    });
  }
  refreshPicks();
  $('bestmenu').textContent = 'Best score: ' + bestScore;
  const sensIn = $('sens');
  sensIn.value = Math.round(sens * 100);
  const showSens = () => { $('sensv').textContent = sensIn.value + '%'; };
  showSens();
  sensIn.addEventListener('input', () => {
    sens = +sensIn.value / 100;
    localStorage.setItem('arena-sens', sensIn.value);
    showSens();
  });
  const aimBtn = $('aimbtn');
  const showAim = () => { aimBtn.textContent = aimAssist ? 'On' : 'Off'; };
  showAim();
  aimBtn.addEventListener('click', () => {
    click();
    aimAssist = !aimAssist;
    localStorage.setItem('arena-aim', aimAssist ? 'on' : 'off');
    showAim();
  });
  // lobby tabs, name, bot count, sound
  for (const b of $('tabs').querySelectorAll('button')) {
    b.addEventListener('click', () => { click(); showTab(b.dataset.t); });
  }
  const pn = $('pname');
  pn.value = localStorage.getItem('arena-name') || '';
  pn.addEventListener('input', () => {
    localStorage.setItem('arena-name', pn.value.trim().slice(0, 12));
    entities[0].name = playerName();
  });
  setBots(botN);
  $('botdn').addEventListener('click', () => { click(); setBots(botN - 1); });
  $('botup').addEventListener('click', () => { click(); setBots(botN + 1); });
  const sndBtn = $('sndbtn');
  const showSnd = () => { sndBtn.textContent = soundOn ? 'On' : 'Off'; };
  showSnd();
  sndBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    localStorage.setItem('arena-sound', soundOn ? 'on' : 'off');
    showSnd();
    click();
  });
  showTab('lobby');
}
function setBots(n) {
  botN = clamp(Math.round(n), 4, BOTS);
  localStorage.setItem('arena-bots', String(botN));
  $('botv').textContent = 'Bots: ' + botN;
}

// ---------- lobby: tabs, weapon list, stats, 3-2-1 drop, back to lobby
let countT = null, counting = false;
function showTab(name) {
  for (const b of $('tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.t === name);
  for (const p of document.querySelectorAll('.tabp')) p.classList.toggle('hidden', p.id !== 'tab-' + name);
  setShowcase(name === 'chars' || name === 'dress');
  if (name === 'weapons') renderWeapons();
  if (name === 'stats') renderStats();
  if (name === 'shop') renderShop();
  if (name === 'dress' || name === 'chars' || name === 'lobby') lobbyMsg('');
}
// Characters and Dress tabs: the player moves into the preview box and turns slowly there.
function setShowcase(on) {
  if (on === showcaseOn) return;
  showcaseOn = on;
  const P = entities[0];
  if (on) {
    P.x = 0; P.z = 0; P.y = 0; P.face = Math.PI; P.menuAnim = 'Idle';
    previewScene.add(P.rig);
    playAnim(P, 'Idle', 0.1);
    $('pvbox').classList.remove('hidden');
  } else {
    $('pvbox').classList.add('hidden');
    scene.add(P.rig);
    setupLineup();
  }
  refreshOutfitPicks();
}
function renderPreview(now) {
  const cv = $('pv');
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (!previewR) previewR = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  const key = w + 'x' + h;
  if (key !== previewSize) {
    previewSize = key;
    previewR.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    previewR.setSize(w, h, false);
    previewCam.aspect = w / h;
    previewCam.updateProjectionMatrix();
  }
  const a = now * 0.0006;
  previewCam.position.set(Math.sin(a) * 4.3, 1.15, Math.cos(a) * 4.3);
  previewCam.lookAt(0, 0.95, 0);
  previewR.render(previewScene, previewCam);
}
// Change part of the player's outfit: updates the saved outfit and the character at once.
function setOutfit(patch) {
  const old = playerOutfit.body;
  if (patch.char !== undefined) { patch.body = CHARS[patch.char].body; patch.look = CHARS[patch.char].look; }
  Object.assign(playerOutfit, patch);
  localStorage.setItem('arena-outfit', JSON.stringify(playerOutfit));
  const P = entities[0];
  if (playerOutfit.body !== old) buildRig(P, playerOutfit.body);
  applyOutfit(P, playerOutfit);
  refreshOutfitPicks();
}
function buildCharCards() {
  const box = $('charcards');
  box.dataset.key = 'char';
  box.innerHTML = '';
  CHARS.forEach((c, k) => {
    const b = document.createElement('button');
    b.className = 'charc';
    b.dataset.k = String(k);
    b.setAttribute('aria-label', c.name + ': ' + c.fun);
    b.innerHTML = '<b></b><small></small>';
    b.querySelector('b').textContent = c.name;
    b.querySelector('small').textContent = c.fun;
    const id = 'char:' + k;
    if (!owns(id)) { b.classList.add('locked'); b.dataset.price = String(priceOf(id)); }
    b.addEventListener('click', () => {
      if (!owns(id)) { click(); lobbyMsg('Locked. Buy it in the SHOP for ' + priceOf(id) + ' coins.'); return; }
      click(); setOutfit({ char: k });
    });
    box.appendChild(b);
  });
}
function buildOptRow(boxId, items, key, swatch) {
  const box = $(boxId);
  box.dataset.key = key;
  box.innerHTML = '';
  items.forEach((label, k) => {
    const b = document.createElement('button');
    b.dataset.k = String(k);
    if (swatch) {
      b.className = 'sw';
      b.style.background = '#' + SKINS[k].hex.toString(16).padStart(6, '0');
      b.title = label;
      b.setAttribute('aria-label', label);
    } else {
      b.textContent = label;
    }
    b.addEventListener('click', () => {
      const id = outfitId(key, k);
      if (id && !owns(id)) { click(); lobbyMsg('Locked. Buy it in the SHOP for ' + priceOf(id) + ' coins.'); return; }
      click(); setOutfit({ [key]: k });
    });
    box.appendChild(b);
  });
}
// Marks the worn items and the locked ones (locked items show their price).
function refreshOutfitPicks() {
  for (const box of document.querySelectorAll('[data-key]')) {
    for (const b of box.children) {
      b.classList.toggle('on', +b.dataset.k === playerOutfit[box.dataset.key]);
      const id = outfitId(box.dataset.key, +b.dataset.k);
      const locked = !!id && !owns(id);
      b.classList.toggle('locked', locked);
      if (locked) b.dataset.price = String(priceOf(id));
    }
  }
}
function renderWeapons() {
  const box = $('wlist');
  box.innerHTML = '';
  for (const k of WKEYS) {
    const w = WEAPONS[k];
    const d = document.createElement('div');
    d.className = 'wrow';
    const dmg = w.dmg + (w.pellets > 1 ? ' x' + w.pellets + ' pellets' : '');
    d.innerHTML = '<b>' + w.slot + '. ' + w.name + '</b><b>Damage ' + dmg + '</b>' +
      '<small>Magazine ' + w.mag + '  |  Range ' + w.range + ' m  |  ' + (1 / w.rate).toFixed(1) + ' shots/s  |  ' +
      (w.auto ? 'hold to spray' : 'one shot per tap') + (w.scope ? '  |  scope (F)' : '') + '</small>';
    box.appendChild(d);
  }
}
function renderStats() {
  const g = (k) => (+localStorage.getItem(k) || 0);
  $('stats').innerHTML = 'Best score: <b>' + g('arena-best') + '</b><br>Matches played: <b>' + g('arena-matches') +
    '</b><br>Wins: <b>' + g('arena-wins') + '</b><br>Total kills: <b>' + g('arena-kills') +
    '</b><br>Coins in wallet: <b>' + wallet + '</b>';
}
function firstStart() {
  if (counting || state === 'playing') return;
  if (localStorage.getItem('arena-tut') !== '1') openTutorial(() => startWithCountdown());
  else startWithCountdown();
}
function startWithCountdown() {
  if (counting || state === 'playing') return;
  setShowcase(false);
  initAudio();
  counting = true;
  $('menu').classList.add('hidden');
  $('end').classList.add('hidden');
  const drop = $('drop');
  drop.classList.remove('hidden');
  let n = 3;
  const tick = () => {
    if (n > 0) {
      drop.innerHTML = '<div><small style="font-size:18px;letter-spacing:2px">DROPPING IN</small><br>' + n + '</div>';
      playFile('click', 0.5);
      n--;
      countT = setTimeout(tick, 800);
    } else {
      drop.textContent = 'GO!';
      playFile('ok', 0.6);
      countT = setTimeout(() => {
        countT = null; counting = false;
        drop.classList.add('hidden');
        startMatch();
      }, 500);
    }
  };
  tick();
}
function backToLobby() {
  if (countT) { clearTimeout(countT); countT = null; }
  counting = false;
  $('drop').classList.add('hidden');
  state = 'menu';
  mouseFire = false; touchFire = false; dragLook = false; crouchReq = false;
  clearGrenades();
  if (document.pointerLockElement) document.exitPointerLock();
  for (const e of entities) resetEntity(e);
  entities[0].name = playerName();
  setupLineup();
  for (const id of ['end', 'pause', 'hud']) $(id).classList.add('hidden');
  $('touch').style.display = 'none';
  $('menu').classList.remove('hidden');
  $('bestmenu').textContent = 'Best score: ' + bestScore;
  refreshPicks();
  showTab('lobby');
}
function refreshPicks() {
  refreshOutfitPicks();
  [...$('skins').children].forEach((b, k) => { b.classList.toggle('on', k === playerSkin); b.classList.toggle('locked', !owns('col:' + k)); });
  for (const b of $('diffs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.d === diff);
  renderWallet();
}

// ---------- boot and loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
  lastT = now;
  if (state === 'playing' && !dbg.frozen) step(dt);
  camUpdate();
  for (const e of entities) animateEntity(e, dbg.frozen ? 0 : dt);
  fxUpdate(dt);
  for (const it of loots) if (!it.taken) it.obj.position.y = 0.25 + Math.sin(now * 0.003 + it.ph) * 0.05, it.obj.rotation.y += dt * 1.5;
  if (zoneRing) {
    const r = zoneR(matchT);
    zoneRing.scale.setScalar(r);
    zoneWall.scale.set(r, 1, r);
  }
  if (state === 'menu' || state === 'loading') menuCamera(now);
  else camPlace();
  const P = entities[0];
  updateRoofs(dt);
  const focusX = state === 'menu' || state === 'loading' ? 0 : P.x;
  const focusZ = state === 'menu' || state === 'loading' ? 0 : P.z;
  sun.position.set(focusX + 35, 70, focusZ + 25);
  sun.target.position.set(focusX, 0, focusZ);
  sun.target.updateMatrixWorld();
  updateHud(dt);
  if (dbg.cam) { camera.position.fromArray(dbg.cam.pos); camera.lookAt(...dbg.cam.at); }
  renderer.render(scene, camera);
  if (showcaseOn) renderPreview(now);
}

async function boot() {
  try {
    await loadAll();
  } catch (err) {
    $('loadtxt').textContent = 'Could not load everything. Check the connection and reload the page.';
    return;
  }
  // Update world matrices first: before a first render they are identity, so the measured height was wrong (bodies came out about 2x too tall).
  gltfs.hero.scene.updateMatrixWorld(true);
  const hb = new THREE.Box3().setFromObject(gltfs.hero.scene);
  heroScale = HERO_H / Math.max(0.01, hb.max.y - hb.min.y);
  BODY_LIST.forEach((b, k) => {
    gltfs[b.key].scene.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(gltfs[b.key].scene);
    bodyScale[k] = HERO_H / Math.max(0.01, bb.max.y - bb.min.y);
  });
  buildMap();
  for (let i = 0; i <= BOTS; i++) entities.push(makeEntity(i));
  setupLineup();
  bindInput();
  applyQuality();
  if (touchUI) { $('touch').style.display = 'none'; document.body.classList.add('touch'); }
  buildWeaponBar();
  state = 'menu';
  $('loading').classList.add('hidden');
  $('menu').classList.remove('hidden');
  requestAnimationFrame((t) => { lastT = t; frame(t); });
}

// Debug hook used by the automated checks (no effect on play).
function dbgStep(sec) {
  const dt = 1 / 30;
  const n = Math.max(1, Math.round(sec * 30));
  for (let i = 0; i < n; i++) {
    if (state === 'playing') step(dt);
    updateRoofs(dt);
    camUpdate();
    for (const e of entities) animateEntity(e, dt);
    fxUpdate(dt);
    updateScope(dt);
  }
  updateHud(0);
  if (dbg.cam) { camera.position.fromArray(dbg.cam.pos); camera.lookAt(...dbg.cam.at); } else camPlace();
  renderer.render(scene, camera);
}
window.__arena = {
  get state() { return state; },
  start: () => startMatch(),
  quality: (q) => { quality = q; localStorage.setItem('arena-gfx', q); applyQuality(); },
  stats: () => {
    const P = entities[0];
    const bots = entities.slice(1);
    return {
      alive: aliveCount(),
      obstacles: obstacles.length,
      loot: loots.filter((it) => !it.taken).length,
      heroScale,
      matchT,
      zoneR: zoneR(matchT),
      outsideZone: Math.hypot(P.x, P.z) > zoneR(matchT),
      player: { x: P.x, y: P.y, z: P.z, hp: P.hp, armour: P.armour, kills: P.kills, wpn: P.wpn, mag: P.w[P.wpn].mag, reserve: P.ammo[WEAPONS[P.wpn].ammo], ammo: { ...P.ammo }, owned: WKEYS.filter((k) => P.w[k].owned), grenades: P.gren, meds: P.meds, grenadesInFlight: grenades.length, scoped: P.scoped, fov: Math.round(camera.fov * 10) / 10, anim: P.curName, airborne: !!P.airborne, gunPos: P.gunRoot.getWorldPosition(new THREE.Vector3()).toArray(), gunShown: WKEYS.filter((k) => P.gunRoot.userData.models[k].visible), recoil: Math.round(recoilOff * 1000) / 1000 },
      bots: { alive: bots.filter((e) => e.alive).length, moving: bots.filter((e) => e.alive && e.spd > 0.4).length, shooting: bots.filter((e) => e.alive && e.shootT > 0).length, anims: [...new Set(bots.filter((e) => e.alive).map((e) => e.curName))] },
      dbg: { shots: dbg.shots, playerShots: dbg.playerShots, hits: dbg.hits, marks: dbg.marks, heals: dbg.heals, covers: dbg.covers, flanks: dbg.flanks },
      names: bots.map((e) => e.name),
      outfit: { ...P.outfit, body: P.body },
      botLooks: bots.map((e) => (e.outfit ? e.outfit.look : -1)),
      botBodies: bots.map((e) => e.body),
      botSkins: bots.map((e) => e.skinHex),
      skills: bots.map((e) => Math.round(e.skill * 100) / 100),
      diff, bestScore, skin: entities[0].skinHex, skinIndex: playerSkin,
      crouch: { on: !!P.crouch, t: Math.round(P.crouchT * 100) / 100, hitH: P.crouch ? 1.3 : 1.9 },
      hitMark: { t: hitMarkT, head: hitMarkHead, kill: hitMarkKill },
      dir: { angle: Math.round(dirAng), t: dirT },
      meds: bots.map((e) => e.meds),
      healing: bots.filter((e) => e.healT > 0).length,
      flanking: bots.filter((e) => e.flankOn).length,
      state,
    };
  },
  setCamera: (yaw, pitch) => { camYaw = yaw; camPitch = pitch; },
  placePlayer: (x, z) => { entities[0].x = x; entities[0].z = z; },
  placeEntity: (i, x, z) => { entities[i].x = x; entities[i].z = z; },
  botInfo: (i) => { const e = entities[i]; return { alive: e.alive, x: +e.x.toFixed(1), z: +e.z.toFixed(1), engage: e.engage ? entities.indexOf(e.engage) : -1, flankOn: !!e.flankOn, think: +e.think.toFixed(2), spd: +e.spd.toFixed(2), flankGoal: !!e.flankGoal, cover: !!e.cover, sight: e.sight }; },
  shoot: (on) => { mouseFire = !!on; },
  advance: (sec) => dbgStep(sec),
  freeze: (on) => { dbg.frozen = !!on; },
  god: (on) => { dbg.god = !!on; },
  setMatchT: (t) => { matchT = t; },
  moveLootToPlayer: (type) => {
    const P = entities[0];
    const it = loots.find((l) => !l.taken && (type ? l.type === type : !WEAPONS[l.type]));
    if (!it) return -1;
    it.x = P.x; it.z = P.z; it.obj.position.x = P.x; it.obj.position.z = P.z;
    return loots.indexOf(it);
  },
  give: (k) => { const P = entities[0]; if (!P.w[k]) return false; P.w[k] = { mag: WEAPONS[k].mag, owned: true }; P.ammo[WEAPONS[k].ammo] = Math.max(P.ammo[WEAPONS[k].ammo], 40); return true; },
  unown: (k) => { const P = entities[0]; if (P.w[k]) P.w[k] = { mag: 0, owned: false }; if (P.wpn === k) switchTo(P, 'pistol'); },
  firstAliveBot: () => { const b = entities.findIndex((e, i) => i > 0 && e.alive); return b; },
  lootTaken: (i) => !!(loots[i] && loots[i].taken),
  killBot: (i) => kill(entities[i], entities[0]),
  money: () => ({ wallet, matchCoins, owned: [...ownedSet], gunPaint, skin: playerSkin, outfit: { ...playerOutfit }, cashLoots: loots.filter((l) => !l.taken && l.type === 'cash').length, gunHex: gunPaintMat.color.getHex() }),
  addCoins: (n) => addCoins(n),
  setWallet: (n) => { wallet = n; localStorage.setItem('arena-coins', String(n)); },
  buy: (id) => { buyItem(id); return { wallet, owned: owns(id), equipped: isEquipped(id) }; },
  owns: (id) => owns(id),
  unlockAll: () => { Object.keys(ITEMS).forEach((id) => ownedSet.add(id)); saveWallet(); refreshPicks(); renderShop(); },
  pickCash: () => { const P = entities[0]; const it = [...loots].reverse().find((l) => !l.taken && l.type === 'cash'); if (!it) return -1; it.x = P.x; it.z = P.z; it.obj.position.x = P.x; it.obj.position.z = P.z; return loots.indexOf(it); },
  endRound: (kind, rank) => endMatch(kind, rank),
  ids: () => Object.keys(ITEMS),
  houses: () => houses.map((h) => ({ x: h.x, z: h.z, hw: h.hw, hd: h.hd, big: h.big, roofOpacity: +h.roofMat.opacity.toFixed(2), roofVisible: h.roof.visible })),
  houseLoot: (i) => loots.filter((l) => !l.taken && insideHouse(houses[i], l.x, l.z)).length,
  inHouse: () => houses.findIndex((h) => insideHouse(h, entities[0].x, entities[0].z)),
  los: (ax, az, bx, bz) => los(ax, az, bx, bz),
  place: (x, z) => { entities[0].x = x; entities[0].z = z; },
  // walks the player straight at (x,z) for sec seconds, with walls stopping it
  walkTo: (x, z, sec) => {
    const P = entities[0], n = Math.max(1, Math.round(sec * 60)), dt = sec / n;
    for (let i = 0; i < n; i++) {
      const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const st = Math.min(d, 5 * dt);
      P.x += (dx / d) * st; P.z += (dz / d) * st;
      resolve(P);
    }
    return { x: P.x, z: P.z };
  },
  botGoTo: (i, x, z) => { const e = entities[i]; e.goal = { x, z }; e.goalItem = null; e.goalAge = 0; },
  // test only: the bot walks to the goal with its thinking paused (no fights), to check the walking and the doors
  botWalkOnly: (i, x, z) => { const e = entities[i]; e.goal = { x, z }; e.goalItem = null; e.goalAge = 0; e.engage = null; e.cover = null; e.think = 1e9; },
  botPlace: (i, x, z) => { entities[i].x = x; entities[i].z = z; },
  botAt: (i) => { const e = entities[i]; return { x: e.x, z: e.z, house: houses.findIndex((h) => insideHouse(h, e.x, e.z)), goal: e.goal ? [e.goal.x.toFixed(1), e.goal.z.toFixed(1)] : null, engage: e.engage ? e.engage.name : null, cover: !!e.cover, healT: e.healT, goalAge: +e.goalAge.toFixed(1) }; },
  hurt: (i, dmg) => applyDamage(entities[i], dmg, entities[0]),
  camAt: (pos, at) => { dbg.cam = pos ? { pos, at } : null; },
  tap: (id) => { const el = $(id); if (el) el.click(); return !!el; },
  soloBot: (i, hp = 20, dist = 70, forceFlank = false) => {
    const P = entities[0];
    const e = entities[i];
    if (!e.alive) resetEntity(e);
    for (let k = 1; k < entities.length; k++) if (k !== i && entities[k].alive) kill(entities[k], P);
    e.x = P.x + dist; e.z = P.z; e.hp = hp; e.meds = 2; e.healT = 0;
    e.engage = null; e.cover = null; e.goal = null; e.goalItem = null; e.think = 0;
    e.flankForce = forceFlank;
  },
  clearSpot: (dist, needCover) => {        // an open spot a bot can see the player from (test helper)
    const P = entities[0];
    for (let k = 0; k < 90; k++) {
      const a = k * TAU / 90, x = P.x + Math.cos(a) * dist, z = P.z + Math.sin(a) * dist;
      if (Math.hypot(x, z) > MAP_R - 10 || !isClear(x, z, 1.2) || !los(P.x, P.z, x, z)) continue;
      if (needCover && !findCover({ x, z }, P)) continue;
      return [x, z];
    }
    return null;
  },
  hurtFrom: (i, dmg, j) => applyDamage(entities[i], dmg, entities[j]),
  setMeds: (i, n) => { entities[i].meds = n; },
  setHp: (i, hp) => { entities[i].hp = hp; },
  setBotSkill: (i, s) => { entities[i].skill = s; },
  pickSkin: (k) => { const b = $('skins').children[k]; if (b) b.click(); return !!b; },
  endState: () => ({ title: $('endtitle').textContent, sum: $('endsum').textContent, score: $('endscore').textContent }),
  hitMarkNow: () => { hitMarkT = 0.22; hitMarkHead = false; hitMarkKill = false; dbg.marks++; },
};

boot();
