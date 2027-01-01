# Arena Royale - Phase 1 plan

## What it is
A small battle royale that runs in the browser. You play a third-person soldier
on a compact island (about 400 m across) against 15-20 bots. Last one standing wins.
Only the player and bots play. There is no server and no login.

## Art style (one style only)
Flat, toon-lit low-poly. Every character, prop, building and gun uses the same
look: solid colours, no photo textures, small or no image files.

Why this style:
- Characters come first. One rigged humanoid family with all the clips we need
  (idle, walk, run, jump, crouch, shoot, death, punch, kick, attack) keeps the
  cast consistent.
- Props and buildings are from the same publisher and the same look, so the
  island does not look like a mix of sources.
- Tiny files: the hero with all clips is about 0.55 MB, and props are 5-20 KB each.
  Fast first load on a phone.

## Chosen assets (all CC0 or public domain)
| Use | Source | Files |
|---|---|---|
| Soldier character and clips | Kenney, Animated Characters Protagonists 1.2 (CC0) | `docs/assets/models/hero.glb` (mesh plus 10 clips merged) |
| Trees, rocks, bushes, logs, fences, tent | Kenney, Nature Kit 2.1 (CC0) | `docs/assets/models/*.glb` (nature files) |
| Houses, trees, fence | Kenney, City Kit Suburban 2.0 (CC0) | `docs/assets/models/building-*.glb`, `tree-*.glb`, `fence-1x3.glb` |
| Footsteps | TinyWorlds, "Different Steps on Wood, Stone, Leaves, Gravel and Mud" (OpenGameArt, CC0) | `docs/assets/sounds/*.ogg` |
| Menu and UI clicks | Kenney, Interface Sounds (CC0) | `docs/assets/sounds/*.wav` |
| Guns, muzzle flash, gunshots, hits, explosions | Built in code (low-poly shapes and synthesised sound) | no files |
| Three.js r160 | three.js project (MIT) | `docs/vendor/three/` |

Not used, on purpose: the realistic PBR texture packs, the KayKit and Quaternius
sets (different style), the Kenney Mini Characters (not animated, different look),
anything noncommercial, and anything under AGPL.

## Gaps and how they are filled
- No CC0 gun model in the same look was found in the sources checked, so the
  guns are self-built low-poly shapes in the same flat colours.
- Gunshot and explosion sounds are synthesised in the browser (no file).

## Phase 2 - guns (done in this release)
- Five weapons: pistol (1), SMG (2), assault rifle (3), shotgun (4), sniper (5).
  Each has its own fire rate, damage, spread, magazine, reload time and range.
- Each gun is a built-in low-poly model in the hand, with muzzle flash, tracer,
  recoil and a headshot bonus. The shotgun fires pellets.
- Keys 1-5 or the mouse wheel switch guns. On touch: SWAP.
- Sniper: F (or SCOPE on touch) zooms in and dims the edges.
- Grenades: G (or GRENADE on touch). Start with one, pick up more.
- Ammo is shared per type (light, heavy, shell). Pick up guns and ammo on the map.

## Phase 2 - bots, skins, feel (done in this release)
- Bots: Easy, Normal and Hard (picker on the start screen, saved on the device).
  Bots have their own names, skill levels, cover when hurt, flanking, medkits
  (two per bot, patch up when nobody is close), and they pick better guns and loot.
- Colour skins: eight colours for the player (picker on the start screen). Bots
  wear the other colours, on the same model.
- Feel: hit marker (head and kill variants), damage-direction arrow, crouch
  (C or CROUCH on touch: slower, lower target), round summary (kills, survival
  time, place), best score saved on the device.

## Phase 3 - easy to learn and play (this release)
- Lobby tabs: Lobby, Characters, Dress, Weapons, Settings, Stats, How to play.
- Controls: left stick ring on touch, look speed and aim assist in Settings,
  weapon bar with five gun slots, PICK UP, HEAL, big FIRE / JUMP / CROUCH / GRENADE / RELOAD / SCOPE.
- Characters: six cards (each is one of the four CC0 bodies with a look skin).
  Dress: hat, hat colour, backpack, backpack colour, shades, with live preview.
  Random and Reset on both tabs. Saved on the device and used in the match.
  Bots get a random look and dress each match. Character bodies are measured at 1.8 m
  (they had been about twice too tall in the match and the preview).
- Guide: first START shows seven skippable tutorial cards once (remembered on the device),
  replay from HOW TO PLAY. Hint line under the crosshair ("Find a gun - go to the
  yellow markers", "You are outside the zone - run to the circle!", "Tap PICK UP ...").
  Yellow beams mark the guns on the map (hidden once you have a gun, after 90 s).
  An arrow points to the nearest gun early on, and to the zone centre when outside the ring.

## Phase 4 - landscape, HUD look (this release)
- Phones play in landscape. In portrait on a touch phone a full-screen "Turn your phone sideways"
  prompt covers the game, and any running match pauses. The first tap asks for full screen and
  tries to lock landscape (ignored where the browser refuses). FULL SCREEN button in the lobby and pause card.
- Lobby and touch HUD are laid out for 844x390, 740x360 and 932x430 (landscape phones). Desktop is unchanged.
- Touch buttons use the reference art (gold ring, red glass): FIRE, GRENADE, RELOAD, JUMP, CROUCH, SWAP, HEAL,
  and the joystick. Weapon slots are a gold pill at the top right.
- Art for these buttons: `docs/assets/hud/*.jpg`, cropped from the reference picture the project owner
  supplied (see Credits).

## Phase 5 - coins, shop, houses (this release)
- Free in-game coins only (no real money). Earned by: a pile of coin on the map (10, lots of them),
  the coin pile a bot drops when it is eliminated (20), 25 per kill, and at the end of a round
  (win 150; lose in top 3 60, top 10 25, else 10; time-up 40). Shown as a gold pill in the match and
  "Coins" in the lobby. Kept on the device (`arena-coins`).
- SHOP tab: characters, hats, accessories (backpack, shades), colours and weapon colours.
  Starter items are free. Owned items are saved (`arena-owned`). Locked items show their price and a lock.
  Dress and Characters only wear what you own; a locked pick says how many coins it costs.
  Round summary shows the coins earned and the wallet.
- Houses: six houses on the island (four small, two big), walls, a door and windows, a furnished room
  with loot inside (two or four items each). Walls block you, bots and bullets. The roof fades when you
  are inside. Bots can walk in through the door. Walls are merged into one mesh per colour to keep frames up.
  Interior furniture is built from boxes in the same flat style (no new files).
- Gold and red on the tabs, cards and summary; the HUD keeps the gold look from Phase 4.
- QA: `node tools/qa.mjs` runs 134 headless checks (money, shop, houses, lobby and HUD sizes, rotate prompt).
  Headless only: no real-phone touch test and no frame-rate test.

## Not done yet
- Title screen with logo text and a loading bar; reactive crosshair; red low-health vignette (planned).
- Lobby FULL SCREEN button sits at the bottom edge at 844x390 (lobby scrolls; tighten the spacing).
- Real phone touch feel and frame rate: checked in headless QA only.
- Map: a bigger zone or a river and bridge.
- A drivable jeep.
- Footstep and gunshot audio beyond the current set.

## Credits
- Kenney (kenney.nl): Animated Characters, Nature Kit, City Kit Suburban,
  Interface Sounds. All CC0. Licence copies are in `docs/assets/`.
  Extra character bodies (4) and clothing skins (4) in `docs/assets/models/kenney-characters/`
  (CC0, see the LICENSE.txt there).
- TinyWorlds, OpenGameArt: Different Steps (CC0).
- three.js (MIT), vendored locally in `docs/vendor/three/`.
- HUD button art in `docs/assets/hud/` (fire, grenade, reload, jump, crouch, swap, joystick): cropped from a
  reference picture supplied by the project owner. Source and licence of that picture are not CC0 and are
  not verified; replace these files with CC0 art if the licence cannot be confirmed.

## How the site is laid out
- `docs/` is the GitHub Pages folder (branch main, folder /docs).
- `docs/index.html` loads the game, `docs/game.js` holds the logic,
  `docs/sw.js` caches files for fast repeat loads and offline play.
- No CDN. Everything the game needs is in this repo.
