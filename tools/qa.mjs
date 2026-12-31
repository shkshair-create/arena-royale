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
  page.on('requestfailed', (r) => { if (!closing && !/favicon/.test(r.url())) consoleIssues.push(`${tag} requestfailed: ${r.url()} (${r.failure()?.errorText || 'unknown'})`); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) consoleIssues.push(`${tag} HTTP ${r.status()}: ${r.url()}`); });
}

async function bootPage(opts = {}) {
  const page = await browser.newPage();
  watch(page, opts.tag || 'desktop');
  await page.setViewport(opts.viewport || { width: 1280, height: 720 });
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
  check('bot dies and count drops', victim > 0 && afterKill.alive === chase.alive - 1, `alive ${chase.alive}->${afterKill.alive}`);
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
  await page.keyboard.press('Escape');
  await wait(200);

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
  await tap(page, 'again');
  await page.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });

  // ---------- phone run
  const phone = await browser.newPage();
  watch(phone, 'phone');
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await phone.goto(base, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await phone.waitForFunction(() => window.__arena && window.__arena.state === 'menu', { timeout: 300000, polling: 500 });
  await wait(800);
  await phone.screenshot({ path: path.join(outDir, '07-phone-menu.png') });
  await tap(phone, 'play');
  await phone.waitForFunction(() => window.__arena.state === 'playing', { timeout: 30000 });
  await ev(phone, () => window.__arena.freeze(true));
  await ev(phone, () => window.__arena.advance(0.3));
  const touchShown = await ev(phone, () => getComputedStyle(document.getElementById('touch')).display !== 'none');
  check('touch controls show on phone', touchShown);
  const boxesOf = (ids) => ev(phone, (list) => list.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }; }), ids);
  const fits = (b) => b.w > 30 && b.h > 30 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 390 && b.y + b.h <= 844;
  const btnBoxes = await boxesOf(['fire', 'jump', 'reload', 'swap', 'gren']);
  check('touch buttons fit on 390x844', btnBoxes.every(fits), JSON.stringify(btnBoxes));
  // SWAP and GRENADE buttons (press like a finger: pointerdown)
  const pressBtn = (id) => ev(phone, (i) => document.getElementById(i).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })), id);
  await ev(phone, (k) => window.__arena.give(k), 'smg');
  await ev(phone, (k) => window.__arena.give(k), 'sniper');
  await pressBtn('swap');
  await ev(phone, () => window.__arena.advance(0.5));
  const ph1 = await stats(phone);
  check('SWAP button switches weapon', ph1.player.wpn === 'smg', `wpn ${ph1.player.wpn}`);
  await pressBtn('swap');
  await ev(phone, () => window.__arena.advance(0.5));
  const ph2 = await stats(phone);
  check('SWAP again goes to sniper', ph2.player.wpn === 'sniper', `wpn ${ph2.player.wpn}`);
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
