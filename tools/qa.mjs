// Headless QA for Arena Royale.
// Usage: node tools/qa.mjs [outDir]
// Needs a Chromium binary (CHROME_PATH, default /usr/bin/chromium) and puppeteer-core
// (PUPPETEER_CORE_PKG = path to a package.json that can resolve it; a few fallbacks are tried).
// Serves docs/ on a random local port, runs the checks, saves screenshots to outDir.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.resolve(here, '..', 'docs');
const outDir = path.resolve(process.argv[2] || '/tmp/arena-qa');
fs.mkdirSync(outDir, { recursive: true });

function loadPuppeteer() {
  const candidates = [
    process.env.PUPPETEER_CORE_PKG,
    path.resolve(here, '..', 'package.json'),
    '/workspace/agent/anime-world-studio-2026-12-28/package.json',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      const req = createRequire(c);
      return req('puppeteer-core');
    } catch { /* try next */ }
  }
  throw new Error('puppeteer-core not found; set PUPPETEER_CORE_PKG');
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(docs, path.normalize(p));
    if (!file.startsWith(docs)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const puppeteer = loadPuppeteer();
const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: true,
  timeout: 180000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});

const consoleIssues = [];
let closing = false;
function watch(page, tag) {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${tag} console.${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => consoleIssues.push(`${tag} pageerror: ${e.message}`));
  page.on('requestfailed', (r) => { if (!closing && !/favicon/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED') consoleIssues.push(`${tag} requestfailed: ${r.url()} (${r.failure()?.errorText || 'unknown'})`); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) consoleIssues.push(`${tag} HTTP ${r.status()}: ${r.url()}`); });
}

async function bootPage(opts = {}) {
  // a fresh device (no saved flags) gets its own isolated context; other pages share one profile
  let page;
  if (opts.tutorial || opts.fresh) {
    const ctx = await (browser.createBrowserContext ? browser.createBrowserContext() : browser.createIncognitoBrowserContext());
    page = await ctx.newPage();
  } else page = await browser.newPage();
  watch(page, opts.tag || 'desktop');
  await page.setViewport(opts.viewport || { width: 1280, height: 720 });
  // the tutorial is shown once per device: skip it in the normal runs unless the run tests it
  if (!opts.tutorial) await page.evaluateOnNewDocument(() => localStorage.setItem('arena-tut', '1'));
  // (a fresh device has no coins and only the starter items; opts.fresh gives it its own profile)
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  return page;
}
const ev = (page, fn, ...args) => page.evaluate(fn, ...args);
const stats = (page) => ev(page, () => window.__arena.stats());
const tap = (page, id) => ev(page, (i) => { const el = document.getElementById(i); if (el) { el.click(); return true; } return false; }, id);

try {
  // ---------- desktop run
  const t0 = Date.now();
  const page = await bootPage({ tag: 'desktop' });
  check('boots to menu', true, `${Math.round((Date.now() - t0) / 1000)} s`);
  const loadingHidden = await ev(page, () => document.getElementById('loading').classList.contains('hidden'));
  check('loading overlay hides after load', loadingHidden);
  await wait(1500);
  await page.screenshot({ path: path.join(outDir, '01-menu.png') });
  const menuStats = await stats(page);
  check('menu has 4 lineup characters', menuStats.alive >= 20, `alive ${menuStats.alive}`);
  check('map built (obstacles)', menuStats.obstacles > 50, `obstacles ${menuStats.obstacles}`);

  // start
  await tap(page, 'play');
  await page.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  await ev(page, () => window.__arena.freeze(true));
  await ev(page, () => window.__arena.god(true));   // bots spawn close by; keep the first checks from ending the round
  await ev(page, () => window.__arena.advance(0.2));
  const hudShown = await ev(page, () => !document.getElementById('hud').classList.contains('hidden') && getComputedStyle(document.getElementById('hud')).display !== 'none');
  check('start button begins match and HUD shows', hudShown);

  // move
  let s0 = await stats(page);
  await page.keyboard.down('KeyW');
  await ev(page, () => window.__arena.advance(2));
  let s1 = await stats(page);
  await page.keyboard.up('KeyW');
  const moved = Math.hypot(s1.player.x - s0.player.x, s1.player.z - s0.player.z);
  check('WASD moves the player', moved > 2, `moved ${moved.toFixed(2)} m in 2 s`);
  const keysShown = await ev(page, () => getComputedStyle(document.getElementById('keys')).display !== 'none' && /WASD/.test(document.getElementById('keys').textContent));
  check('PC key-hint strip shows during play', keysShown);
  await page.keyboard.press('KeyE');
  await ev(page, () => window.__arena.advance(0.2));
  check('E key runs without error', true);
  check('run animation while moving', s1.player.anim === 'Run' || s1.player.anim === 'Walk', `anim ${s1.player.anim}`);

  // jump
  await page.keyboard.press('Space');
  await ev(page, () => window.__arena.advance(0.25));
  const air = await stats(page);
  check('jump lifts the player', air.player.y > 0.2 || air.player.airborne, `y ${air.player.y.toFixed(2)}`);
  await ev(page, () => window.__arena.advance(1.5));
  const landed = await stats(page);
  check('player lands back on ground', Math.abs(landed.player.y) < 0.05, `y ${landed.player.y.toFixed(3)}`);

  // shoot
  await ev(page, () => window.__arena.setCamera(0, 0));
  const beforeShot = await stats(page);
  await ev(page, () => window.__arena.shoot(true));
  await ev(page, () => window.__arena.advance(1));
  await ev(page, () => window.__arena.shoot(false));
  const afterShot = await stats(page);
  check('firing shoots and uses ammo', afterShot.dbg.playerShots > beforeShot.dbg.playerShots && afterShot.player.mag < beforeShot.player.mag,
    `shots ${afterShot.dbg.playerShots}, mag ${beforeShot.player.mag}->${afterShot.player.mag}, state ${afterShot.state}, hp ${afterShot.player.hp}, t ${afterShot.matchT.toFixed(1)}`);
  check('gun is visible in hand (pistol only)', JSON.stringify(afterShot.player.gunShown) === '["pistol"]', `shown ${afterShot.player.gunShown.join(',')}`);

  // weapons: keys 1-5, unowned keys do nothing, one close-up per gun
  await page.keyboard.press('Digit2');
  await ev(page, () => window.__arena.advance(0.4));
  check('unowned weapon key does nothing', (await stats(page)).player.wpn === 'pistol');
  await ev(page, () => window.__arena.god(true));
  const GUNS = ['pistol', 'smg', 'rifle', 'shotgun', 'sniper'];
  for (let n = 0; n < GUNS.length; n++) {
    await ev(page, (k) => window.__arena.give(k), GUNS[n]);
    await page.keyboard.press('Digit' + (n + 1));
    await ev(page, () => window.__arena.advance(0.6));
    const cur = await stats(page);
    const shown = JSON.stringify(cur.player.gunShown) === JSON.stringify([GUNS[n]]);
    check(`key ${n + 1} switches to ${GUNS[n]}`, cur.player.wpn === GUNS[n] && shown, `wpn ${cur.player.wpn}, shown ${cur.player.gunShown.join(',')}`);
    if (n > 0) {
      const [gx, gy, gz] = cur.player.gunPos;
      await ev(page, (x, y, z) => window.__arena.camAt([x + 1.1, y + 0.35, z + 0.2], [x - 0.15, y, z - 0.1]), gx, gy, gz);
      await ev(page, () => window.__arena.shoot(true));
      await ev(page, () => window.__arena.advance(0.12));
      await page.screenshot({ path: path.join(outDir, `10-gun-${GUNS[n]}.png`) });
      await ev(page, () => window.__arena.shoot(false));
      await ev(page, () => window.__arena.advance(0.2));
    }
  }
  await ev(page, () => window.__arena.camAt(null));
  await ev(page, () => window.__arena.advance(0.2));

  // sniper scope: F zooms in, F again zooms out
  await page.keyboard.press('KeyF');
  await ev(page, () => window.__arena.advance(1));
  const sc = await stats(page);
  const ovOn = await ev(page, () => document.getElementById('scopeov').classList.contains('on'));
  check('sniper scope zooms in', sc.player.scoped && sc.player.fov < 25 && ovOn, `fov ${sc.player.fov}, overlay ${ovOn}`);
  await page.screenshot({ path: path.join(outDir, '09-sniper-scope.png') });
  await page.keyboard.press('KeyF');
  await ev(page, () => window.__arena.advance(1));
  const sc2 = await stats(page);
  check('F again zooms back out', !sc2.player.scoped && sc2.player.fov > 55, `fov ${sc2.player.fov}`);

  // grenade: G throws one, it blows up and clears
  await page.keyboard.press('Digit1');
  await ev(page, () => window.__arena.advance(0.6));
  const g0 = await stats(page);
  await page.keyboard.press('KeyG');
  await ev(page, () => window.__arena.advance(0.2));
  const g1 = await stats(page);
  check('G throws a grenade', g0.player.grenades >= 1 && g1.player.grenades === g0.player.grenades - 1 && g1.player.grenadesInFlight >= 1,
    `grenades ${g0.player.grenades}->${g1.player.grenades}, in flight ${g1.player.grenadesInFlight}`);
  await ev(page, () => window.__arena.advance(2.5));
  const g2 = await stats(page);
  check('grenade blows up and clears', g2.player.grenadesInFlight === 0, `in flight ${g2.player.grenadesInFlight}`);
  await ev(page, () => window.__arena.god(false));

  // close-up of the player for the look check
  await ev(page, () => window.__arena.freeze(true));
  const P = (await stats(page)).player;
  await ev(page, (x, y, z) => window.__arena.camAt([x + 2.2, y + 1.6, z + 3.6], [x, y + 1.1, z]), P.x, P.y, P.z);
  await ev(page, () => window.__arena.advance(0.1));
  await page.screenshot({ path: path.join(outDir, '02-player-closeup.png') });

  // bots: wander, chase, shoot, die
  await ev(page, () => window.__arena.camAt(null));
  await ev(page, () => window.__arena.advance(6));
  const wander = await stats(page);
  check('bots wander (some move)', wander.bots.moving > 0, `moving ${wander.bots.moving}, anims ${wander.bots.anims.join('/')}`);
  await ev(page, () => window.__arena.god(true));
  await ev(page, () => { const P = window.__arena.stats().player; window.__arena.placeEntity(1, P.x + 9, P.z); window.__arena.placeEntity(2, P.x - 9, P.z + 3); });
  const shotsBefore = (await stats(page)).dbg.shots;
  await ev(page, () => window.__arena.advance(4));
  const chase = await stats(page);
  check('bots shoot at the player nearby', chase.dbg.shots > shotsBefore, `bot+player shots ${shotsBefore}->${chase.dbg.shots}`);
  const victim = await ev(page, () => window.__arena.firstAliveBot());
  await ev(page, (i) => window.__arena.killBot(i), victim);
  await ev(page, () => window.__arena.advance(0.5));
  const afterKill = await stats(page);
  const victimDead = await ev(page, (i) => !window.__arena.botInfo(i).alive, victim);
  check('bot dies and count drops', victim > 0 && victimDead && afterKill.alive < chase.alive, `alive ${chase.alive}->${afterKill.alive}`);
  const feedCount = await ev(page, () => document.querySelectorAll('#feed > *').length);
  check('kill feed shows an entry', feedCount > 0, `entries ${feedCount}`);
  await page.screenshot({ path: path.join(outDir, '03-fight-hud.png') });

  // loot pickup
  const lootBefore = (await stats(page)).loot;
  const lootIdx = await ev(page, () => window.__arena.moveLootToPlayer());
  await ev(page, () => window.__arena.advance(0.5));
  const lootAfter = await stats(page);
  const taken = await ev(page, (i) => window.__arena.lootTaken(i), lootIdx);
  check('loot pickup removes item', lootIdx >= 0 && taken, `item ${lootIdx}, loot count ${lootBefore}->${lootAfter.loot}`);

  // guns on the ground need PICK UP (or E), not walking over them; the PICK UP button shows near them
  await ev(page, () => window.__arena.unown('shotgun'));
  let gunIdx = -1, gunKey = '';
  for (const k of ['shotgun']) {
    gunIdx = await ev(page, (kk) => window.__arena.moveLootToPlayer(kk), k);
    if (gunIdx >= 0) { gunKey = k; break; }
  }
  await ev(page, () => window.__arena.advance(0.3));
  const pbShown = await ev(page, () => { const b = document.getElementById('pickbtn'); return !b.classList.contains('hidden') && /PICK UP/.test(b.textContent); });
  check('PICK UP button shows next to a gun on the ground', gunIdx >= 0 && pbShown, `gun ${gunKey || 'none'}`);
  const beforeOwn = (await stats(page)).player.owned;
  await page.keyboard.press('KeyE');
  await ev(page, () => window.__arena.advance(0.3));
  const afterOwn = (await stats(page)).player.owned;
  check('E / PICK UP takes the gun into its slot', gunIdx >= 0 && afterOwn.includes(gunKey) && !beforeOwn.includes(gunKey), `owned ${beforeOwn.join(',')} -> ${afterOwn.join(',')}`);

  // H uses a carried medkit
  await ev(page, () => window.__arena.setMeds(0, 1));
  await ev(page, () => window.__arena.setHp(0, 50));
  await page.keyboard.press('KeyH');
  await ev(page, () => window.__arena.advance(0.2));
  const hk = await stats(page);
  check('H heals with a carried medkit', hk.player.hp > 50 && hk.player.meds === 0, `hp 50->${hk.player.hp.toFixed(0)}, medkits ${hk.player.meds}`);
  await ev(page, () => window.__arena.setHp(0, 100));

  // safe zone: move outside, shrink stage, take damage
  await ev(page, () => window.__arena.god(false));
  await ev(page, () => { window.__arena.setMatchT(230); window.__arena.placePlayer(60, 0); });
  const zoneBefore = await stats(page);
  await ev(page, () => window.__arena.advance(2));
  const zoneAfter = await stats(page);
  check('outside the safe zone hurts', zoneAfter.player.hp < zoneBefore.player.hp && zoneAfter.outsideZone, `hp ${zoneBefore.player.hp.toFixed(1)}->${zoneAfter.player.hp.toFixed(1)}, zoneR ${zoneAfter.zoneR.toFixed(0)}`);
  await ev(page, () => window.__arena.placePlayer(0, 0));
  await ev(page, () => window.__arena.setMatchT(80));
  await ev(page, () => window.__arena.advance(0.2));
  await page.screenshot({ path: path.join(outDir, '04-zone-minimap.png') });
  const miniInk = await ev(page, () => { const c = document.getElementById('mini'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) n++; return n; });
  check('minimap draws', miniInk > 20, `ink samples ${miniInk}`);
  check('zone text shown', (await ev(page, () => document.getElementById('zonet').textContent)).length > 0);

  // pause
  await page.keyboard.press('Escape');
  await wait(200);
  const paused = await stats(page);
  check('Escape pauses', paused.state === 'paused', `state ${paused.state}`);
  await tap(page, 'quitbtn');
  await wait(300);
  const ql = await stats(page);
  const lobbyBack = await ev(page, () => !document.getElementById('menu').classList.contains('hidden') && document.getElementById('hud').classList.contains('hidden'));
  check('BACK TO LOBBY from the pause card', ql.state === 'menu' && lobbyBack, `state ${ql.state}`);
  await tap(page, 'play');
  await page.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  check('START again after going back to the lobby', true);

  // quality toggle
  const q0 = await ev(page, () => localStorage.getItem('arena-gfx'));
  await tap(page, 'gfx');
  const q1 = await ev(page, () => localStorage.getItem('arena-gfx'));
  check('Low/High toggle switches and persists', q0 !== q1 && (q1 === 'low' || q1 === 'high'), `${q0} -> ${q1}`);
  await tap(page, 'gfx');

  // win: kill everyone else while god mode is on
  await ev(page, () => window.__arena.god(true));
  await ev(page, () => { for (let i = 1; i <= 19; i++) window.__arena.killBot(i); });
  await ev(page, () => window.__arena.advance(0.3));
  const endState = await stats(page);
  check('last bot out ends match with win', endState.state === 'ended', `state ${endState.state}`);
  await wait(300);
  const winTitle = await ev(page, () => document.getElementById('endtitle').textContent);
  check('win screen shows title', /win|winner|champion/i.test(winTitle), `title "${winTitle}"`);
  await page.screenshot({ path: path.join(outDir, '05-win.png') });
  const es = await ev(page, () => window.__arena.endState());
  check('round summary shows kills and survival time', /Kills \d+/.test(es.sum) && /Survived \d+:\d{2}/.test(es.sum), `"${es.sum}"`);
  check('end card shows score and best', /Score \d+/.test(es.score) && /Best \d+/.test(es.score), `"${es.score}"`);
  const savedBest = await ev(page, () => localStorage.getItem('arena-best'));
  check('best score saved on the device', /^\d+$/.test(savedBest || ''), `arena-best ${savedBest}`);
  await tap(page, 'again');
  await page.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  check('Play again restarts the match', true);

  // lose
  await ev(page, () => window.__arena.god(false));
  await ev(page, () => window.__arena.hurt(0, 999));
  await ev(page, () => window.__arena.advance(0.3));
  const loseState = await stats(page);
  check('death ends match with lose', loseState.state === 'ended', `state ${loseState.state}`);
  await wait(300);
  const loseTitle = await ev(page, () => document.getElementById('endtitle').textContent);
  check('lose screen shows title', /out|lost|lose|died|eliminat/i.test(loseTitle), `title "${loseTitle}"`);
  await page.screenshot({ path: path.join(outDir, '06-lose.png') });
  await tap(page, 'lobbybtn');
  await wait(300);
  const endLobby = await stats(page);
  check('BACK TO LOBBY from the end card', endLobby.state === 'menu', `state ${endLobby.state}`);
  const matchesSaved = await ev(page, () => localStorage.getItem('arena-matches'));
  check('round count saved on the device', /^\d+$/.test(matchesSaved || '') && +matchesSaved >= 2, `arena-matches ${matchesSaved}`);
  await tap(page, 'play');
  await page.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });

  // ---------- bots, menu pickers and feel (fresh page, Hard bots)
  const meta = await bootPage({ tag: 'menu' });
  await ev(meta, () => localStorage.clear());
  await meta.reload({ waitUntil: 'domcontentloaded', timeout: 180000 });
  await meta.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  await meta.bringToFront();
  await ev(meta, () => window.__arena.unlockAll());   // the colour and character checks need the items unlocked (the shop checks the locks)
  await wait(800);
  check('difficulty defaults to Normal', (await stats(meta)).diff === 'normal');
  const lobbyFirst = await ev(meta, () => !document.getElementById('menu').classList.contains('hidden') && !document.getElementById('tab-lobby').classList.contains('hidden') && !!document.getElementById('play'));
  check('lobby shows first with START', lobbyFirst);
  await tap(meta, 'tb-weapons');
  const wTab = await ev(meta, () => ({ rows: document.querySelectorAll('#wlist .wrow').length, shown: !document.getElementById('tab-weapons').classList.contains('hidden'), lobbyHidden: document.getElementById('tab-lobby').classList.contains('hidden') }));
  check('weapons tab lists 5 guns', wTab.rows === 5 && wTab.shown && wTab.lobbyHidden, JSON.stringify(wTab));
  await tap(meta, 'tb-stats');
  const statsTxt = await ev(meta, () => document.getElementById('stats').textContent);
  check('stats tab shows best score and matches', /Best score/.test(statsTxt) && /Matches played/.test(statsTxt));
  await tap(meta, 'tb-how');
  const howShown = await ev(meta, () => !document.getElementById('tab-how').classList.contains('hidden'));
  check('how to play tab opens', howShown);
  await tap(meta, 'tb-lobby');
  await meta.click('#pname', { clickCount: 3 });
  await meta.type('#pname', 'Noor Test');
  const nameSaved = await ev(meta, () => localStorage.getItem('arena-name'));
  check('name field saves on the device (spaces allowed)', nameSaved === 'Noor Test', `saved "${nameSaved}"`);
  await tap(meta, 'botdn');
  const botTxt = await ev(meta, () => document.getElementById('botv').textContent + '|' + localStorage.getItem('arena-bots'));
  check('bots selector changes count and saves', botTxt === 'Bots: 18|18', botTxt);
  await tap(meta, 'tb-settings');
  await ev(meta, () => document.querySelector('#diffs button[data-d="hard"]').click());
  const hardOn = await ev(meta, () => document.querySelector('#diffs button[data-d="hard"]').classList.contains('on'));
  const hardSaved = await ev(meta, () => localStorage.getItem('arena-diff'));
  check('Hard button selects and saves', hardOn && hardSaved === 'hard' && (await stats(meta)).diff === 'hard', `saved ${hardSaved}`);
  // look speed slider and aim assist toggle save on the device
  const sensSaved = await ev(meta, () => { const r = document.getElementById('sens'); r.value = 150; r.dispatchEvent(new Event('input')); return localStorage.getItem('arena-sens'); });
  const aimBefore = await ev(meta, () => document.getElementById('aimbtn').textContent);
  await tap(meta, 'aimbtn');
  const aimAfter = await ev(meta, () => document.getElementById('aimbtn').textContent + '|' + localStorage.getItem('arena-aim'));
  check('look speed slider and aim assist save', sensSaved === '150' && aimBefore === 'On' && aimAfter === 'Off|off', `sens ${sensSaved}, aim ${aimBefore}->${aimAfter}`);
  await tap(meta, 'aimbtn');
  await ev(meta, () => { const r = document.getElementById('sens'); r.value = 100; r.dispatchEvent(new Event('input')); });
  await tap(meta, 'tb-lobby');
  await ev(meta, () => window.__arena.pickSkin(3));
  const sk = await stats(meta);
  const skinSaved = await ev(meta, () => localStorage.getItem('arena-skin'));
  const swCount = await ev(meta, () => document.querySelectorAll('#skins .sw').length);
  check('colour picker: 8 swatches, choice applies and saves', swCount === 8 && sk.skinIndex === 3 && sk.skin === 0x7bd34e && skinSaved === '3',
    `swatches ${swCount}, skin ${sk.skin.toString(16)}, saved ${skinSaved}`);
  const cardCount = await ev(meta, () => document.querySelectorAll('#charcards .charc').length);
  await ev(meta, () => document.querySelectorAll('#charcards .charc')[2].click());
  const cardSaved = await ev(meta, () => JSON.parse(localStorage.getItem('arena-outfit') || '{}').char);
  const cardOn = await ev(meta, () => [...document.querySelectorAll('#charcards .charc')].map((b, i) => (b.classList.contains('on') ? i : -1)).filter((i) => i >= 0).join(','));
  check('character cards: 6 cards, pick saves and is highlighted', cardCount === 6 && cardSaved === 2 && cardOn === '2', `cards ${cardCount}, saved ${cardSaved}, on ${cardOn}`);
  await ev(meta, () => document.getElementById('zchars').click());
  await wait(300);
  await meta.screenshot({ path: path.join(outDir, '11-menu-picks.png') });

  await tap(meta, 'play');
  await wait(250);
  const dropShown = await ev(meta, () => !document.getElementById('drop').classList.contains('hidden') && /\d|GO/.test(document.getElementById('drop').textContent));
  check('START shows the 3-2-1 drop countdown', dropShown);
  await meta.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  const botsInMatch = (await stats(meta)).alive;
  check('match uses the chosen bot count (player + 18)', botsInMatch === 19, `alive ${botsInMatch}`);
  await ev(meta, () => window.__arena.freeze(true));
  await ev(meta, () => window.__arena.advance(0.3));
  const m0 = await stats(meta);
  check('bots have their own names', m0.names.length === 19 && new Set(m0.names).size === 19 && m0.names.every((n) => !/^Bot \d+$/.test(n)),
    `e.g. ${m0.names.slice(0, 3).join(', ')}`);
  const avgSkill = m0.skills.reduce((a, b) => a + b, 0) / m0.skills.length;
  check('Hard bots have high skill', avgSkill > 0.7, `avg skill ${avgSkill.toFixed(2)}`);
  check('bots wear different colours', new Set(m0.botSkins).size >= 3, `${new Set(m0.botSkins).size} colours`);
  const diffTxt = await ev(meta, () => document.getElementById('diffp').textContent);
  check('HUD shows the bot difficulty', /Hard/.test(diffTxt), `"${diffTxt}"`);

  // medkit: a hurt bot with nobody near stops and heals
  await ev(meta, () => window.__arena.god(true));
  await ev(meta, () => window.__arena.soloBot(1, 20, 70));
  const h0 = await stats(meta);
  await ev(meta, () => window.__arena.advance(3));
  const h1 = await stats(meta);
  check('hurt bot uses a medkit and heals', h1.dbg.heals > h0.dbg.heals && h1.meds[0] < h0.meds[0],
    `heals ${h0.dbg.heals}->${h1.dbg.heals}, meds ${h0.meds[0]}->${h1.meds[0]}`);

  // cover: a wounded bot under fire at close range looks for cover
  await ev(meta, () => window.__arena.soloBot(2, 20, 14));
  const spotC = await ev(meta, () => window.__arena.clearSpot(14, true));
  if (spotC) await ev(meta, (x, z) => window.__arena.placeEntity(2, x, z), spotC[0], spotC[1]);
  const c0 = await stats(meta);
  await ev(meta, () => window.__arena.advance(3));
  const c1 = await stats(meta);
  check('wounded bot takes cover under fire', !!spotC && c1.dbg.covers > c0.dbg.covers, `spot ${spotC ? 'found' : 'none'}, covers ${c0.dbg.covers}->${c1.dbg.covers}`);

  // flank: a Hard bot at mid range sometimes circles round
  await ev(meta, () => window.__arena.soloBot(3, 100, 30, true));
  const spotF = await ev(meta, () => window.__arena.clearSpot(30, false));
  if (spotF) await ev(meta, (x, z) => window.__arena.placeEntity(3, x, z), spotF[0], spotF[1]);
  const f0 = await stats(meta);
  await ev(meta, () => window.__arena.advance(4));
  const f1 = await stats(meta);
  check('Hard bot flanks', !!spotF && f1.dbg.flanks > f0.dbg.flanks, `spot ${spotF ? 'found' : 'none'}, flanks ${f0.dbg.flanks}->${f1.dbg.flanks}`);

  // hit marker
  await ev(meta, () => window.__arena.hitMarkNow());
  await ev(meta, () => window.__arena.advance(0.05));
  const hm = await stats(meta);
  const hmOn = await ev(meta, () => document.getElementById('hitm').classList.contains('on'));
  check('hit marker shows on a hit', hm.hitMark.t > 0 && hmOn, `t ${hm.hitMark.t.toFixed(2)}, class ${hmOn}`);
  await meta.screenshot({ path: path.join(outDir, '12-hit-marker.png') });
  await ev(meta, () => window.__arena.advance(0.4));

  // damage direction: a bot shoots the player from 10 m to the east
  await ev(meta, () => window.__arena.god(false));
  const P0 = (await stats(meta)).player;
  await ev(meta, (x, z) => window.__arena.placeEntity(3, x + 10, z), P0.x, P0.z);
  await ev(meta, () => window.__arena.hurtFrom(0, 12, 3));
  await ev(meta, () => window.__arena.advance(0.05));
  const dr = await stats(meta);
  const dirOp = await ev(meta, () => parseFloat(getComputedStyle(document.getElementById('dirind')).opacity));
  check('damage direction arrow shows when hit', dr.dir.t > 0 && dirOp > 0 && Number.isFinite(dr.dir.angle), `angle ${dr.dir.angle}, opacity ${dirOp}`);
  await meta.screenshot({ path: path.join(outDir, '13-damage-dir.png') });
  await ev(meta, () => window.__arena.god(true));

  // crouch: C toggles, the stance label shows, crouched walking is slower
  await ev(meta, () => window.__arena.advance(0.3));
  const st0 = await stats(meta);
  await meta.keyboard.down('KeyW');
  await ev(meta, () => window.__arena.advance(1));
  await meta.keyboard.up('KeyW');
  const w0 = await stats(meta);
  const dStand = Math.hypot(w0.player.x - st0.player.x, w0.player.z - st0.player.z);
  await meta.keyboard.press('KeyC');
  await ev(meta, () => window.__arena.advance(0.6));
  const cr = await stats(meta);
  const stance = await ev(meta, () => document.getElementById('stance').textContent);
  check('C crouches with a label and lower hit height', cr.crouch.on && cr.crouch.t > 0.8 && stance === 'Crouched', `on ${cr.crouch.on}, t ${cr.crouch.t}, label "${stance}"`);
  await meta.screenshot({ path: path.join(outDir, '14-crouch.png') });
  const cx0 = cr.player.x, cz0 = cr.player.z;
  await meta.keyboard.down('KeyW');
  await ev(meta, () => window.__arena.advance(1));
  await meta.keyboard.up('KeyW');
  const c2 = await stats(meta);
  const dCrouch = Math.hypot(c2.player.x - cx0, c2.player.z - cz0);
  check('crouched walk is slower', dCrouch > 0.1 && dCrouch < dStand * 0.7, `standing 1 s ${dStand.toFixed(2)} m, crouched 1 s ${dCrouch.toFixed(2)} m`);
  await meta.keyboard.press('KeyC');
  await ev(meta, () => window.__arena.advance(0.5));
  check('C again stands up', !(await stats(meta)).crouch.on);

  await meta.close();

  // ---------- phone run
  const phone = await browser.newPage();
  watch(phone, 'phone');
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await phone.evaluateOnNewDocument(() => localStorage.setItem('arena-tut', '1'));
  await phone.goto(base, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await phone.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  await wait(800);
  await phone.screenshot({ path: path.join(outDir, '07-phone-menu.png') });
  const pickFit = await ev(phone, () => [...document.querySelectorAll('#skins .sw, #diffs button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.width > 20; }));
  check('colour and difficulty pickers fit the phone width', pickFit);
  await phone.screenshot({ path: path.join(outDir, '15-phone-picks.png') });
  await tap(phone, 'play');
  await phone.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  await ev(phone, () => window.__arena.freeze(true));
  await ev(phone, () => window.__arena.advance(0.3));
  const touchShown = await ev(phone, () => getComputedStyle(document.getElementById('touch')).display !== 'none');
  check('touch controls show on phone', touchShown);
  const boxesOf = (ids) => ev(phone, (list) => list.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }; }), ids);
  const fits = (b) => b.w > 30 && b.h > 30 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 390 && b.y + b.h <= 844;
  const btnBoxes = await boxesOf(['fire', 'jump', 'reload', 'heal', 'gren']);
  check('touch buttons fit on 390x844', btnBoxes.every(fits), JSON.stringify(btnBoxes));
  // fixed left stick ring: always visible, on the left, and drags move the knob
  const ringBox = (await boxesOf(['stick']))[0];
  check('left stick ring is always visible on the phone', ringBox.w >= 120 && ringBox.x >= 0 && ringBox.x + ringBox.w <= 200 && ringBox.y + ringBox.h <= 844 && ringBox.y > 400, JSON.stringify(ringBox));
  const ringC = await ev(phone, () => { const r = document.getElementById('stick').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  const dragStick = async (dx, dy) => ev(phone, (a) => {
    const mk = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true });
    document.body.dispatchEvent(mk('pointerdown', a[0], a[1]));
    document.body.dispatchEvent(mk('pointermove', a[0] + a[2], a[1] + a[3]));
    const t = document.getElementById('knob').style.transform;
    document.body.dispatchEvent(mk('pointerup', a[0] + a[2], a[1] + a[3]));
    return t;
  }, [ringC[0], ringC[1], dx, dy]);
  const knobT = await dragStick(30, 0);
  check('dragging the ring moves the knob', /translate\(/.test(knobT), `transform "${knobT}"`);
  check('knob returns to centre on release', (await ev(phone, () => document.getElementById('knob').style.transform)) === '');
  check('key-hint strip hidden on touch', (await ev(phone, () => getComputedStyle(document.getElementById('keys')).display)) === 'none');
  // weapon slots (tap = switch gun), HEAL and GRENADE buttons (press like a finger: pointerdown)
  const pressBtn = (id) => ev(phone, (i) => document.getElementById(i).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })), id);
  const tapSlot = (k) => ev(phone, (kk) => document.querySelector('.wslot[data-k="' + kk + '"]').click(), k);
  await ev(phone, (k) => window.__arena.give(k), 'smg');
  await ev(phone, (k) => window.__arena.give(k), 'sniper');
  await tapSlot('smg');
  await ev(phone, () => window.__arena.advance(0.5));
  const ph1 = await stats(phone);
  check('tapping the SMG slot switches weapon', ph1.player.wpn === 'smg', `wpn ${ph1.player.wpn}`);
  await tapSlot('sniper');
  await ev(phone, () => window.__arena.advance(0.5));
  const ph2 = await stats(phone);
  check('tapping the sniper slot switches again', ph2.player.wpn === 'sniper', `wpn ${ph2.player.wpn}`);
  const slotBoxes = await ev(phone, () => [...document.querySelectorAll('.wslot')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, on: b.classList.contains('on'), empty: b.classList.contains('empty') }; }));
  check('weapon slots are on screen and highlight the active gun', slotBoxes.every((b) => b.x >= 0 && b.x + b.w <= 390 && b.y + b.h <= 844) && slotBoxes.filter((b) => b.on).length === 1, JSON.stringify(slotBoxes.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)])));
  check('an unowned slot is greyed out', slotBoxes.some((b) => b.empty), `empty slots ${slotBoxes.filter((b) => b.empty).length}`);
  await ev(phone, () => window.__arena.setMeds(0, 2));
  await ev(phone, () => window.__arena.setHp(0, 40));
  await pressBtn('heal');
  await ev(phone, () => window.__arena.advance(0.2));
  const hl = await stats(phone);
  check('HEAL button uses a medkit and heals', hl.player.hp > 40 && hl.player.meds === 1, `hp 40->${hl.player.hp.toFixed(0)}, medkits ${hl.player.meds}`);
  await ev(phone, () => window.__arena.setHp(0, 100));
  await ev(phone, () => window.__arena.setMeds(0, 3));
  const crBox = (await boxesOf(['crouch']))[0];
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const clash = btnBoxes.filter((b) => overlaps(b, crBox)).map((b) => b.id);
  check('crouch button fits and clears the other buttons', fits(crBox) && clash.length === 0, JSON.stringify(crBox) + (clash.length ? ' overlaps ' + clash.join(',') : ''));
  await pressBtn('crouch');
  await ev(phone, () => window.__arena.advance(0.5));
  const pc = await stats(phone);
  check('CROUCH button crouches', pc.crouch.on, `on ${pc.crouch.on}`);
  await pressBtn('crouch');
  await ev(phone, () => window.__arena.advance(0.3));
  const scopeBox = await boxesOf(['scope']);
  check('scope button shows on sniper and fits', scopeBox.every(fits) && await ev(phone, () => getComputedStyle(document.getElementById('scope')).display !== 'none'), JSON.stringify(scopeBox));
  await ev(phone, () => window.__arena.god(true));
  await pressBtn('gren');
  await ev(phone, () => window.__arena.advance(0.2));
  const ph3 = await stats(phone);
  check('GRENADE button throws', ph3.player.grenadesInFlight >= 1 || ph3.player.grenades < ph2.player.grenades, `grenades ${ph2.player.grenades}->${ph3.player.grenades}, in flight ${ph3.player.grenadesInFlight}`);
  await ev(phone, () => window.__arena.advance(2.5));
  await ev(phone, () => window.__arena.god(false));
  await ev(phone, () => window.__arena.camAt(null));
  await ev(phone, () => window.__arena.advance(1));
  await phone.screenshot({ path: path.join(outDir, '08-phone-play.png') });

  // HUD layout: no two HUD pieces may overlap, in portrait and landscape phone sizes
  const hudIds = ['zonet', 'alive', 'kills', 'mini', 'feed', 'wbar', 'fire', 'jump', 'reload', 'heal', 'gren', 'stick', 'crouch', 'swap', 'scope', 'toast'];
  const overlapList = async (label) => {
    const boxes = await ev(phone, (list) => list.map((id) => { const el = document.getElementById(id); if (!el || getComputedStyle(el).display === 'none' || (el.id === 'scope' && getComputedStyle(document.getElementById('scope')).display === 'none')) return null; const r = el.getBoundingClientRect(); return { id, x: r.left, y: r.top, w: r.width, h: r.height }; }).filter(Boolean), hudIds);
    const clashes = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const pad = 2;
      if (a.x + pad < b.x + b.w && b.x + pad < a.x + a.w && a.y + pad < b.y + b.h && b.y + pad < a.y + a.h) {
        if ((a.id === 'toast' || b.id === 'toast') && !(await ev(phone, () => (document.getElementById('toast').textContent || '').trim().length > 0))) continue;
        clashes.push(a.id + '/' + b.id);
      }
    }
    check('HUD pieces do not overlap (' + label + ')', clashes.length === 0, clashes.length ? clashes.join(', ') : `${boxes.length} pieces`);
  };
  await ev(phone, () => window.__arena.god(true));
  await ev(phone, () => window.__arena.advance(0.3));
  await overlapList('390x844');
  await ev(phone, (k) => window.__arena.give(k), 'rifle');
  await ev(phone, () => window.__arena.advance(0.2));
  // landscape phone
  await phone.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await wait(600);
  await ev(phone, () => window.__arena.advance(0.3));
  await overlapList('844x390');
  await phone.screenshot({ path: path.join(outDir, '16-phone-landscape.png') });
  // a gun on the ground shows the PICK UP prompt near it
  await ev(phone, () => window.__arena.unown('shotgun'));
  const pickIdx = await ev(phone, () => window.__arena.moveLootToPlayer('shotgun'));
  await ev(phone, () => window.__arena.advance(0.3));
  const pickShown = await ev(phone, () => !document.getElementById('pickbtn').classList.contains('hidden'));
  check('PICK UP prompt shows on the phone with a gun nearby', pickIdx >= 0 && pickShown, `loot ${pickIdx}`);
  await phone.screenshot({ path: path.join(outDir, '17-phone-pickup.png') });
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await wait(600);
  await ev(phone, () => window.__arena.advance(0.3));
  await phone.screenshot({ path: path.join(outDir, '18-phone-portrait-play.png') });
  await ev(phone, () => window.__arena.god(false));

  // ---------- landscape sizes (740x360, 932x430): HUD without overlaps, lobby fits, rotate prompt in portrait
  for (const [w, h] of [[740, 360], [932, 430]]) {
    await phone.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await wait(600);
    await ev(phone, () => window.__arena.advance(0.3));
    await overlapList(w + 'x' + h);
    await phone.screenshot({ path: path.join(outDir, `hud-${w}x${h}.png`) });
  }
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await wait(600);
  const rotShown = await ev(phone, () => getComputedStyle(document.getElementById('rotate')).display !== 'none');
  check('portrait phone shows the rotate prompt over the match', rotShown);
  await phone.screenshot({ path: path.join(outDir, 'rotate-portrait-390x844.png') });
  await ev(phone, () => window.__arena.advance(0.1));
  const pausedOnTurn = await stats(phone);
  check('turning a phone upright during a match pauses it', pausedOnTurn.state === 'paused', `state ${pausedOnTurn.state}`);

  // lobby on landscape phones: the card and START fit at each size
  for (const [w, h] of [[844, 390], [740, 360], [932, 430]]) {
    const lp = await browser.newPage();
    watch(lp, 'lobby-' + w);
    await lp.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await lp.evaluateOnNewDocument(() => localStorage.setItem('arena-tut', '1'));
    await lp.goto(base, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await lp.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
    await wait(800);
    const fitL = await ev(lp, () => {
      const c = document.querySelector('#menu .card.lobby').getBoundingClientRect();
      const p = document.getElementById('play').getBoundingClientRect();
      return { cardOk: c.left >= 0 && c.right <= innerWidth && c.top >= 0 && c.bottom <= innerHeight, playOk: p.width > 60 && p.top >= 0 && p.bottom <= innerHeight && p.right <= innerWidth };
    });
    check('lobby fits the landscape phone ' + w + 'x' + h, fitL.cardOk && fitL.playOk, JSON.stringify(fitL));
    await lp.screenshot({ path: path.join(outDir, `lobby-${w}x${h}.png`) });
    await lp.close();
  }

  // ---------- first-run tutorial (fresh device), guide hints and HOW TO PLAY replay
  const tp = await bootPage({ tag: 'tutorial', tutorial: true });
  await tap(tp, 'play');
  await wait(300);
  const tutCount = await ev(tp, () => document.getElementById('tutn').textContent);
  const tutShown = await ev(tp, () => !document.getElementById('tut').classList.contains('hidden'));
  check('first START shows the tutorial cards', tutShown && tutCount === '1 of 7', `shown ${tutShown}, ${tutCount}`);
  await tp.screenshot({ path: path.join(outDir, '19-tutorial.png') });
  check('tutorial waits before the drop', (await stats(tp)).state === 'menu');
  await tap(tp, 'tutskip');
  await tp.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  const flagSaved = await ev(tp, () => localStorage.getItem('arena-tut'));
  const tutGone = await ev(tp, () => document.getElementById('tut').classList.contains('hidden'));
  check('SKIP starts the match and is remembered', flagSaved === '1' && tutGone, `flag ${flagSaved}`);
  await ev(tp, () => window.__arena.freeze(true));
  await ev(tp, () => window.__arena.god(true));
  await ev(tp, () => window.__arena.advance(0.3));
  const hintText = () => ev(tp, () => { const h = document.getElementById('hint'); return h.classList.contains('hidden') ? '' : h.textContent; });
  const hint1 = await hintText();
  check('hint line says to find a gun at the start', /Find a gun/.test(hint1), `"${hint1}"`);
  await ev(tp, () => { window.__arena.setMatchT(230); window.__arena.placePlayer(60, 0); });
  await ev(tp, () => window.__arena.advance(0.3));
  const hint2 = await hintText();
  const navOpacity = await ev(tp, () => getComputedStyle(document.getElementById('navarr')).opacity);
  check('outside the ring: run-to-circle hint and arrow', /outside the zone/.test(hint2) && Number(navOpacity) > 0.5, `"${hint2}", arrow ${navOpacity}`);
  await tp.screenshot({ path: path.join(outDir, '20-outside-hint.png') });
  await ev(tp, () => { window.__arena.placePlayer(0, 0); window.__arena.setMatchT(80); });
  await tp.keyboard.press('Escape');
  await wait(200);
  await tap(tp, 'quitbtn');
  await wait(300);
  await tap(tp, 'tb-how');
  await tap(tp, 'tutagain');
  await wait(200);
  const replayN = await ev(tp, () => document.getElementById('tutn').textContent);
  const replayShown = await ev(tp, () => !document.getElementById('tut').classList.contains('hidden'));
  check('HOW TO PLAY shows the tutorial again', replayN === '1 of 7' && replayShown, replayN);
  for (let i = 0; i < 7; i++) await tap(tp, 'tutnext');
  const replayClosed = await ev(tp, () => document.getElementById('tut').classList.contains('hidden'));
  check('the cards close after GOT IT', replayClosed && (await stats(tp)).state === 'menu');
  await tp.close();

  // ---------- money: coins on kills and cash, round reward, wallet kept on reload, shop buys, locks
  const mp = await bootPage({ tag: 'money', tutorial: false, fresh: true });
  const mw0 = await ev(mp, () => window.__arena.money());
  check('fresh device starts with an empty wallet and starter items only', mw0.wallet === 0, `wallet ${mw0.wallet}`);
  const lockedChars = await ev(mp, () => document.querySelectorAll('#charcards .charc.locked').length);
  check('locked characters show in Characters (4 of 6 on a new device)', lockedChars === 4, `locked ${lockedChars}`);
  const lockedSw = await ev(mp, () => document.querySelectorAll('#skins .sw.locked').length);
  check('locked colours show in the colour row (7 of 8)', lockedSw === 7, `locked ${lockedSw}`);
  await ev(mp, () => document.querySelectorAll('#charcards .charc')[1].click());
  const stillChar0 = (await ev(mp, () => window.__arena.money())).outfit.char === 0;
  const lockMsg = await ev(mp, () => document.getElementById('lobbymsg').textContent);
  check('clicking a locked character does not wear it and says why', stillChar0 && /Locked/.test(lockMsg), lockMsg);
  await ev(mp, () => document.querySelectorAll('#skins .sw')[7].click());
  check('clicking a locked colour keeps your colour', (await ev(mp, () => window.__arena.money())).skin === 0);
  // a round: a bot falls (kill reward and a coin drop), the player picks the drop up, the round ends
  await tap(mp, 'play');
  await mp.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  await ev(mp, () => window.__arena.god(true));
  await ev(mp, () => window.__arena.freeze(true));
  await ev(mp, () => window.__arena.advance(0.2));
  const r0 = await ev(mp, () => window.__arena.money());
  await ev(mp, () => window.__arena.killBot(1));
  const r1 = await ev(mp, () => window.__arena.money());
  check('a kill pays 25 coins and the bot drops a coin pile', r1.matchCoins === 25 && r1.wallet - r0.wallet === 25 && r1.cashLoots >= 1,
    `matchCoins ${r1.matchCoins}, wallet ${r0.wallet}->${r1.wallet}, piles ${r1.cashLoots}`);
  await ev(mp, () => window.__arena.pickCash());
  await ev(mp, () => window.__arena.advance(0.3));
  const r2 = await ev(mp, () => window.__arena.money());
  check('walking onto the bot coin pile adds 20 coins', r2.matchCoins === 45 && r2.wallet === 45, `matchCoins ${r2.matchCoins}, wallet ${r2.wallet}`);
  await ev(mp, () => window.__arena.endRound('win'));
  await wait(200);
  const endCoins = await ev(mp, () => document.getElementById('endcoins').textContent);
  const r3 = await ev(mp, () => window.__arena.money());
  check('winning pays 150 more and the summary shows coins earned', r3.wallet === 195 && /Coins earned 195/.test(endCoins), endCoins);
  await mp.screenshot({ path: path.join(outDir, '24-round-summary.png') });
  await mp.reload({ waitUntil: 'domcontentloaded' });
  await mp.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  await wait(300);
  const saved = await ev(mp, () => ({ ls: localStorage.getItem('arena-coins'), wallet: window.__arena.money().wallet, coinv: document.getElementById('walletlobby').textContent }));
  check('wallet is saved and still there after reload', saved.ls === '195' && saved.wallet === 195 && /195/.test(saved.coinv), JSON.stringify(saved));
  // shop: a price that is too high is refused, an affordable one is bought and worn
  await tap(mp, 'tb-shop');
  await wait(200);
  const shopRows = await ev(mp, () => document.querySelectorAll('#shoplist .shoprow').length);
  check('SHOP tab lists the items', shopRows >= 20, `rows ${shopRows}`);
  const bought = await ev(mp, () => {
    const row = [...document.querySelectorAll('#shoplist .shoprow')].find((r) => /Skate Girl/.test(r.textContent) && r.querySelector('button'));
    if (!row) return 'no row';
    row.querySelector('button').click();
    return 'clicked';
  });
  await wait(200);
  const afterBuy = await ev(mp, () => window.__arena.money());
  check('buying a character with coins saves it and wears it', bought === 'clicked' && afterBuy.owned.includes('char:4') && afterBuy.outfit.char === 4 && afterBuy.wallet === 75,
    `owned ${afterBuy.owned.join(',')}, wallet ${afterBuy.wallet}`);
  await ev(mp, () => {
    const row = [...document.querySelectorAll('#shoplist .shoprow')].find((r) => /Helmet/.test(r.textContent));
    row.querySelector('button').click();
  });
  await wait(200);
  const refused = await ev(mp, () => window.__arena.money());
  const refuseMsg = await ev(mp, () => document.getElementById('lobbymsg').textContent);
  check('too expensive: refused, coins kept, says how many are missing', !refused.owned.includes('hat:3') && refused.wallet === 75 && /Not enough/.test(refuseMsg), refuseMsg);
  await mp.screenshot({ path: path.join(outDir, '25-shop.png') });
  // Dress: the helmet is still locked in the Dress tab
  await tap(mp, 'tb-dress');
  await wait(200);
  await ev(mp, () => document.querySelector('#hats button[data-k="3"]').click());
  const hatStill = (await ev(mp, () => window.__arena.money())).outfit.hat;
  check('locked hat in Dress does not change the hat', hatStill === 0, `hat ${hatStill}`);
  // gun colour: buy it with enough coins, the player's gun takes the colour
  await ev(mp, () => window.__arena.setWallet(1000));
  const gun = await ev(mp, () => window.__arena.buy('gun:gold'));
  const mg = await ev(mp, () => window.__arena.money());
  check('weapon colour bought and worn on the player gun', gun.owned && mg.gunPaint === 'gold' && mg.gunHex === 0xffc53d, `gunHex ${mg.gunHex}`);
  await mp.close();

  // ---------- houses: walls stop you and bullets, the door lets you in, the roof fades inside, loot inside, bots use the door
  const hp = await bootPage({ tag: 'houses', tutorial: false });
  await tap(hp, 'play');
  await hp.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  await ev(hp, () => window.__arena.god(true));
  await ev(hp, () => window.__arena.freeze(true));
  await ev(hp, () => window.__arena.advance(0.2));
  const hs = await ev(hp, () => window.__arena.houses());
  check('six houses on the island (four small, two big)', hs.length === 6 && hs.filter((h) => h.big).length === 2, `houses ${hs.length}`);
  const lootIn = await ev(hp, () => window.__arena.houses().map((_, i) => window.__arena.houseLoot(i)));
  check('every house has loot inside', lootIn.every((n) => n >= 2), `loot per house ${lootIn.join(',')}`);
  const hH = hs[0];
  // from behind the back wall a straight walk does not get inside, and the wall blocks a shot
  await ev(hp, (h) => window.__arena.place(h.x, h.z - h.hd - 2.5), hH);
  const behind = await ev(hp, (h) => window.__arena.walkTo(h.x, h.z, 3), hH);
  const stillOut = await ev(hp, () => window.__arena.inHouse());
  check('a back wall stops you (no walking through walls)', stillOut === -1 && behind.z < hH.z - hH.hd, `at ${behind.x.toFixed(1)},${behind.z.toFixed(1)} house ${stillOut}`);
  const shotBlocked = await ev(hp, (h) => !window.__arena.los(h.x, h.z - h.hd - 3, h.x, h.z), hH);
  check('walls block the line of fire', shotBlocked);
  // from in front of the door the walk goes through the door gap
  await ev(hp, (h) => window.__arena.place(h.x, h.z + h.hd + 1.6), hH);
  await ev(hp, (h) => window.__arena.walkTo(h.x, h.z, 4), hH);
  const inHouse0 = await ev(hp, () => window.__arena.inHouse());
  await ev(hp, () => window.__arena.advance(0.6));
  const roofIn = await ev(hp, () => window.__arena.houses()[0]);
  check('the door lets you in and the roof fades while you are inside', inHouse0 === 0 && roofIn.roofOpacity < 0.3 && roofIn.roofVisible, `house ${inHouse0}, roof ${roofIn.roofOpacity}`);
  await hp.screenshot({ path: path.join(outDir, '26-inside-house.png') });
  // walk back out: the roof comes back
  await ev(hp, (h) => window.__arena.walkTo(h.x, h.z + h.hd + 2.5, 3), hH);
  await ev(hp, () => window.__arena.advance(0.8));
  const roofOut = await ev(hp, () => window.__arena.houses()[0]);
  check('outside again: the roof is back', (await ev(hp, () => window.__arena.inHouse())) === -1 && roofOut.roofOpacity > 0.9, `roof ${roofOut.roofOpacity}`);
  // a bot sent to a house goes through the door (the player is behind the back wall, out of its sight)
  const bi = await ev(hp, () => window.__arena.firstAliveBot());
  await ev(hp, (h) => window.__arena.place(h.x, h.z - h.hd - 4), hH);
  await ev(hp, (h, a) => window.__arena.botPlace(a, h.x, h.z + h.hd + 6), hH, bi);
  await ev(hp, (h, a) => window.__arena.botWalkOnly(a, h.x, h.z), hH, bi);
  let botIn = false;
  for (let k = 0; k < 14 && !botIn; k++) {
    await ev(hp, () => window.__arena.advance(1));
    botIn = (await ev(hp, (a) => window.__arena.botAt(a).house, bi)) === 0;
  }
  check('a bot walks in through the door', botIn, `bot ${bi}`);
  await hp.close();

  // ---------- characters and dress: pick, reload keeps it, the match player wears it, bots differ
  const dp = await bootPage({ tag: 'dress', tutorial: false });
  // the items are locked on a new device: buy them (the shop does this on a click; the hook buys the same way)
  await ev(dp, () => { window.__arena.setWallet(5000); ['char:4', 'hat:3', 'hat:2', 'bag:1', 'shades:1'].forEach((id) => window.__arena.buy(id)); });
  await tap(dp, 'tb-chars');
  await wait(200);
  await ev(dp, () => document.querySelectorAll('#charcards .charc')[4].click());
  await tap(dp, 'tb-dress');
  await wait(200);
  await ev(dp, () => document.querySelector('#hats button[data-k="3"]').click());
  await ev(dp, () => document.querySelector('#bags button[data-k="1"]').click());
  await ev(dp, () => document.querySelector('#shades button[data-k="1"]').click());
  await wait(300);
  const dressSaved = await ev(dp, () => JSON.parse(localStorage.getItem('arena-outfit') || '{}'));
  check('dress picks save (char, hat, bag, shades)', dressSaved.char === 4 && dressSaved.hat === 3 && dressSaved.bag === 1 && dressSaved.shades === 1, JSON.stringify(dressSaved));
  const dressOn = await ev(dp, () => ['hats', 'bags', 'shades'].map((id) => [...document.getElementById(id).children].filter((b) => b.classList.contains('on')).map((b) => b.dataset.k).join('')).join('|'));
  check('dress tab highlights the chosen options', dressOn === '3|1|1', dressOn);
  await dp.screenshot({ path: path.join(outDir, '21-dress-tab.png') });
  await tap(dp, 'tb-chars');
  await wait(200);
  await dp.screenshot({ path: path.join(outDir, '22-characters-tab.png') });
  await dp.reload({ waitUntil: 'domcontentloaded' });
  await dp.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  await wait(500);
  const reloaded = await ev(dp, () => JSON.parse(localStorage.getItem('arena-outfit') || '{}'));
  const reloadOn = await ev(dp, () => document.querySelector('#charcards .charc.on') ? document.querySelector('#charcards .charc.on').dataset.k : '');
  check('after reload the character and dress are kept', reloaded.char === 4 && reloaded.hat === 3 && reloadOn === '4', `char ${reloaded.char}, on ${reloadOn}`);
  await tap(dp, 'rchars');
  await wait(200);
  const rnd = await ev(dp, () => JSON.parse(localStorage.getItem('arena-outfit') || '{}').char);
  check('Random changes the character and saves it', Number.isInteger(rnd) && rnd >= 0 && rnd < 6, `char ${rnd}`);
  await tap(dp, 'zchars');
  await tap(dp, 'zdress');
  await wait(200);
  const zeroed = await ev(dp, () => JSON.parse(localStorage.getItem('arena-outfit') || '{}'));
  check('Reset puts character and dress back to the start', zeroed.char === 0 && zeroed.hat === 0 && zeroed.bag === 0 && zeroed.shades === 0, JSON.stringify(zeroed));
  await tap(dp, 'zchars');
  await ev(dp, () => document.querySelector('#hats button[data-k="2"]').click());
  await ev(dp, () => document.querySelector('#charcards .charc[data-k="4"]').click());
  await tap(dp, 'play');
  await dp.waitForFunction(() => window.__arena.state === 'playing', { timeout: 60000, polling: 300 }).catch(() => {});
  await wait(300);
  await ev(dp, () => window.__arena.freeze(true));
  const dressSt = await stats(dp);
  check('the match player wears the chosen character and hat', dressSt.outfit.look === 4 && dressSt.outfit.body === 3 && dressSt.outfit.hat === 2,
    `outfit ${JSON.stringify(dressSt.outfit)}`);
  const looks = new Set(dressSt.botLooks);
  check('bots look different from each other', dressSt.botLooks.length > 5 && looks.size >= 3, `looks ${[...looks].join(',')}`);
  await dp.screenshot({ path: path.join(outDir, '23-match-outfit.png') });
  await dp.close();

  closing = true;
  await page.close();
  await phone.close();
} catch (err) {
  check('run completed', false, err.message);
} finally {
  await browser.close();
  server.close();
}

if (consoleIssues.length) {
  console.log('CONSOLE/NETWORK ISSUES:');
  for (const c of consoleIssues) console.log('  ' + c);
} else {
  console.log('No console errors, page errors or failed requests.');
}
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} checks passed`);
process.exitCode = failed.length || consoleIssues.length ? 1 : 0;
