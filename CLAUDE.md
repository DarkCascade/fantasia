# CLAUDE.md

Guidance for Claude when working in this repository.

## TL;DR

- **Work on a branch and open a pull request into `main`.** `main` is the
  default branch and the only branch GitHub Pages deploys from, so a change
  ships when its PR is merged. Name branches after the work (e.g.
  `daily-dungeon/fan-8-daily-helpers`). Several agents may work in parallel,
  so start each branch from an up-to-date `origin/main` and rebase before
  opening or updating a PR.
- After a PR merges, the change is live at
  <https://darkcascade.github.io/fantasia/> in ~30s–1min.

## What this project is

**Fantasia** is a small, self-contained **collection of browser games built with
Phaser 4**. The site opens on the **Fantasia selector menu** (an HTML/CSS overlay
in `index.html`, styled after a 1970s Disney title card); picking a game boots it.

- **Flappy Bird** — a full Flappy Bird clone (all of `src/game.js`). Every sprite
  (bird, pipes, ground, clouds, sky, houses, JUMP button) is **generated at
  runtime from colored primitives** (`Graphics` → `generateTexture`) — no external
  image assets. Phaser is vendored locally, so the site is fully static and works
  offline.
- **Annoyed Avians** (`src/annoyed-avians.js`) — an Angry-Birds-style slingshot
  built on **Matter physics**: a random stack of crates on the right, a draggable
  bird on the left (billiards-style aim + dotted predicted arc); release to launch.
  (A dev-only `boom` prototype — exploding/chain-detonating crates — is still
  reachable via `window.launchAnnoyedAvians({ boom: true })`; no menu toggle.)
- **Star Catcher** (`src/star-catcher.js`) — slide a crescent scoop along the
  bottom to catch falling stars for combo points while dodging meteors; three
  lives, difficulty ramps with score. Mouse / touch / arrow keys.
- **Arrow Rush** (`src/arrow-rush.js`) — a 20-second archery game: press-and-hold
  to tighten an aim reticle (large/red → medium/yellow → small/green), release to
  shoot targets before they expire. Score = 100 × duration multiplier
  (3s→1.5×, 5s→0.75×) × consecutive-hit combo; high score in `localStorage`.
- **Cosmic Dash** (`src/cosmic-dash.js`) — a minimalist endless runner: a gold
  cube auto-runs; tap / click / Space / ↑ to jump (double-jump in mid-air) over
  obstacles; the world speeds up and score is distance travelled; best run in
  `localStorage`.
- **Gloom Hollow** (`src/gloom-hollow.js`) — a small isometric action RPG in the
  Path of Exile mould: a square 9×9 diamond-grid arena with a wall ring and four
  pillars. The player never aims: an **auto-attack** on a 1.25s cooldown
  (`PLAYER_CD`) flings a homing bolt at the nearest monster inside
  `PLAYER_RANGE` (4.2 tiles), in every control scheme, so the only decision is
  where to stand. Movement is a **virtual stick** anchored bottom-left / WASD
  or arrows, or tap/click the floor to walk (hold to keep walking toward the
  pointer) — tapping a monster is just a move order that closes until it's in
  firing range. Cast the frost nova by tapping the NOVA orb or
  pressing **Space** / right-clicking — fully playable by touch. The life and
  nova orbs stack in the bottom-right so the stick owns the bottom-left; the
  scene adds two touch pointers so stick + nova work as two thumbs at once.
  Walk orders that land off the floor are ignored rather than clamped. The nova
  draws a layered ground shockwave (bloom, thick white-hot wave, trailing ring,
  frost shards) sized to the real blast radius — a grid circle of radius R
  projects to semi-axes `R*TW/sqrt(2)` by `R*TH/sqrt(2)`. PoE-style life /
  skill orbs sit at the bottom.

  A **level is a small random graph of platforms** (`generateLevel`,
  `PLATFORM_MIN`–`PLATFORM_MAX` rooms), not one arena with infinite waves —
  every platform reuses the exact same physical arena (`buildArena()`, built
  once at boot: floor/walls/pillars never change), so hopping between rooms
  only ever swaps their contents (monsters/flasks/portal), never re-lays the
  room out. The graph is grown as a random walk on a lattice (always
  connected, since each new room attaches to one already placed) and four
  **arrow buttons**, one per screen edge (top-center, bottom-center, and
  left/right above the orb column so nothing overlaps the stick or the
  orbs), light up whenever the current platform has a neighbor in that
  direction; tapping one calls `goToPlatform(dir)`, which is instant — no
  fade, just a camera flash — and lands the player by the matching door on
  the far side (`edgeEntryPoint`/`DIR_OPP`: leaving north puts you at the
  south door of the next room). Each platform rolls one **encounter type**
  from `ENCOUNTER_WEIGHTS` when first entered: `battle` (a monster pack,
  same composition/scaling `waveComposition`/`waveStatScale` always used,
  just fed the dungeon level instead of a wave counter), `ambush` (looks
  empty until `AMBUSH_DELAY_MS` after entry, then springs — leaving before
  it fires quietly defuses it), `elite` (a single brute scaled up
  `ELITE_HP_MULT`/`ELITE_DMG_MULT` and tinted/enlarged so it reads as
  dangerous), `empty` (safe, maybe one flask), or `treasure` (2–3 guaranteed
  flasks). The start platform is always forced `empty` — nobody should die
  on their own spawn tile — and the player lands on a random floor tile in
  it (`randomFloorTile`, a `pickSpawnPoint` that doesn't need to know where
  the player is, used anywhere something is placed independent of them: the
  portal, treasure flasks, an empty room's lone flask). A **portal**
  (`hasPortal`/`portalSpot`) spawns on exactly one other random platform;
  walking onto it (`PORTAL_R`) calls `enterNextLevel()`, which heals a
  little, discards the whole map, and generates the next level fresh —
  there's still no clearing your way out, only descending further. Leaving
  a platform isn't free of consequence: `leavePlatform` snapshots every
  monster still alive there (`savedMonsters`/`savedFlasks`, rebuilt via
  `makeMonster` on a revisit so a room is exactly as it was left) and gives
  any monster currently aggroed on the player a `FOLLOW_CHANCE` roll to
  follow through the door instead of being left behind — the one place
  "enemies traverse platforms" actually happens, rather than simulating
  every room at once. On top of that, a roam timer
  (`ROAM_SPAWN_MIN_MS`–`ROAM_SPAWN_MAX_MS`) can drop a fresh monster onto
  any non-empty/treasure platform the player is currently standing on, capped
  at `ROAM_SPAWN_CAP` — the hollow doesn't just wait for you to walk into
  trouble. Kills sometimes drop a life flask, and clearing a platform's
  monsters grants the same small heal the portal does.
- **Gloom Hollow 3D** (`src/gloom-hollow-3d.js`) — the same game rebuilt on
  **three.js** instead of Phaser, on the second blank slot of menu page 2. The
  arena is real geometry on a ground plane under an **orthographic** ARPG
  camera, so grid coords `(gx, gz)` *are* world coords (one tile = one unit)
  and every isometric projection helper the 2D file needs disappears; the depth
  buffer replaces `setDepth(screenY)`. All tuning constants, wave maths and
  combat rules are copied verbatim from the 2D file; the rendering and input
  plumbing are rewritten. Two **gameplay additions** the 2D game doesn't have:
  - **Gold.** A kill drops 0–3 coins on a weighted roll
    (`GOLD_DROP_WEIGHTS = [62, 22, 11, 5]`, so 62% drop nothing and the mean is
    ~0.59), scattered onto walkable ground around the corpse, picked up by
    walking within a deliberately loose `GOLD_PICKUP_R` (0.95 tiles, vs the
    flask's 0.55) and counted in the top-right HUD. Uncollected coins are swept
    at a wave boundary exactly as flasks are — waves repeat forever, so
    anything left on the floor would accumulate for the length of the run.
  - **Between-wave boons.** Clearing a wave opens a picker of `OFFER_SIZE` (3)
    cards **drawn at random from `BOON_POOL`** (9 entries: attack, attack
    speed, defense, max life, move speed, attack range, nova cooldown, nova
    damage, life-per-kill), and **the next wave waits on the pick, not on a
    timer** — `onWaveCleared` only opens the picker; `chooseUpgrade` is what
    schedules `beginWave`. Each pool entry carries its own `apply(player)`,
    a `show(player, n)` that renders the stat as it stands / as it would stand
    (cards print "1.25s → 1.19s", never a bare percentage), a `cls` accent
    (`atk`/`spd`/`def`/`arc`) and an optional `avail(player)` — maxed boons drop
    out of the draw so they can't crowd a slot. Counts live in
    `player.stacks[id]`, which drives the HUD build line, the death summary
    (`boonSummary`) and the multiplicative boons: haste, move speed and nova
    cooldown are recomputed from their stack count (`playerCooldown` /
    `playerSpeed` / `novaCooldown`) rather than scaled in place, so they never
    drift. Three caps matter and are load-bearing, not cosmetic:
    `PLAYER_CD_FLOOR` / `NOVA_CD_FLOOR` (compounding cooldowns), `UP_MOVE_MAX`
    (`stepToward` only tests a step's *destination*, so a long enough step
    could hop a pillar) and `UP_RANGE_MAX` (monsters aggro on distance alone —
    being shot doesn't provoke them — so reach must stay ≤ the grunt's 5.0
    aggro or you'd kill things that never wake up). The picker's three card
    slots are fixed DOM filled per draw, so handlers pick by **slot index**;
    1/2/3 do the same, and `choosing` guards against spending one wave's
    choice twice.

  Notable rendering/plumbing departures: the HUD (orbs, virtual stick,
  banners, damage numbers, death screen) is a **DOM overlay** injected by the
  game file itself (styles included), not drawn objects; a tiny `addFx` /
  `after` pair stands in for Phaser tweens and `delayedCall`; everything a run
  creates lives under a single `world` group so a restart is one sweep; and the
  camera **pitch adapts to the viewport aspect** (flatter on desktop, closer to
  top-down on a portrait phone) because the arena's footprint is otherwise
  twice as wide as it is tall and would shrink to a stamp. Its best run is a
  separate `localStorage` key (`gloom-hollow-3d-best`). three.js is vendored at
  `vendor/three.module.min.js` and **imported on demand** (`import()`, URL
  resolved from `document.currentScript.src`) so the 670 KB module never loads
  for people who don't pick this game. `window.gloom3DGame` is a small handle
  object with `destroy()` (no arguments — unlike the Phaser games'
  `destroy(true)`), and it exists from the moment the button is pressed so
  returning to the menu mid-load cancels the boot.

  **Title screen and modes.** The menu button no longer drops straight into
  the arena: `launchGloomHollow3D()` shows Gloom Hollow 3D's own **mode
  picker** (`TITLE_HTML`, a DOM screen with best lines read from
  `localStorage`) offering **The Hollow** (the arena above) or **Dungeon
  Dive**. The handle grew `showTitle()` / `startMode(mode)` / `stopGame()`;
  every mode start rebuilds the HUD markup from scratch and bumps a `session`
  counter so a load that finishes after the player backed out is thrown away.
  In-game `≡` and the death screen's Menu return to the **picker**
  (`Hollow3D.toMenu()` calls `this.onExit` when the launcher set one); the
  picker's "◂ Fantasia Menu" is the way out to the site menu. The base class
  gained three no-op hooks the arena ignores — `monsterEngaged(m, d)`,
  `chasePoint(m)`, `canShoot(m)` — which is all Dungeon Dive needed to change
  in the shared update loop.
- **Dungeon Dive** (`src/gloom-hollow-3d/dungeon-dive.js`) — the second Gloom
  Hollow 3D mode: find the descent portal on a generated floor built from
  **Kenney's Modular Dungeon Kit** (CC0, `src/gloom-hollow-3d/kit/` — the
  **third exception to the no-external-assets rule**, after Bark Quest's PNGs
  and the Slopeman snowman). It's an **ES module imported on demand** only
  when the mode is picked, and `class DungeonDive extends Hollow3D` — the
  launcher passes its `THREE`, the `Hollow3D` class and a small `api` of
  shared tuning/helpers into `createDungeonDive(ctx)`. Combat, bolts, nova,
  telegraphs, boons, HUD and all input are the arena's code; the subclass
  replaces the world, collision and renderer. Because `super()` calls the
  overridden `setupRenderer`/`startRun` before any subclass field exists,
  per-page state (the loaded kit, generated textures, quality tier) lives in
  module-level variables set before construction, not instance fields.
  - **Layout.** The kit is modelled on a 4-unit grid; `KIT_SCALE = 0.6` makes
    one kit cell `CELL = 2.4` game tiles and a wall ~2.5 tall. The
    `generateFloor(rng, n)` generator (pure; exported) scatters 7–10 rooms of
    3–5 cells on a 22×22 cell map with a one-cell gap, joins them with a Prim
    MST of L-shaped corridors plus a few loops, hangs 2–4 dead-end **spurs**
    off corridors (chest alcoves), puts the exit in the room farthest by
    walking distance and rolls a room type (`battle`/`elite`/`treasure`/
    `empty`; start is always `start`). Kit pieces used: `template-floor`
    (+2 detail variants), `template-wall` (+detail), `template-corner` (the
    rounded piece — used for **any** floor cell with exactly two
    perpendicular void sides, so room corners and corridor turns are
    curved), `template-wall-corner` posts at convex vertices, `template-detail`
    pillars in 5-wide rooms, `gate` arches / `gate-door` (door leaf swings
    open as you or an awake monster approaches) at doorways, and
    `gate-metal-bars` as barred alcoves into black cells. All static kit
    geometry is **InstancedMesh** per piece. Wall orientation: the kit wall
    sits on its local z=0 line and extends toward -z, so `DIRS[].rot` turns
    local -z to face into the cell. Measure new pieces before trusting them.
  - **Collision** is a bitmap at `SUB = 10` samples per cell (0.24 tiles):
    void cells, `WALL_T` strips on void edges, the rounded corner's arc
    (`CORNER_R`), posts, gate pillars, props and chests. `stand` precomputes
    `canStand(BODY_R)` per sample. The exile's walk orders go through **A\***
    (8-connected, lazy-deletion heap — improving a node's f in place broke
    the heap and silently lost paths once; keep it lazy) then string-pulled,
    and may only route through **discovered** cells. Hunting monsters with no
    line of sight follow a BFS **flow field** from the exile. Monsters sleep
    until they have distance + LOS (`monsterEngaged`), wake their whole room,
    and give up past `LEASH`; bolts and the nova need LOS; closed doors block
    sight.
  - **Scoring**: kills, chests (common / rare), a floor bonus, an exploration
    bonus (`PTS.explore` × fraction of floor cells revealed) when you enter
    the portal, and a purge bonus for killing everything — all ×`floorMult()`.
    The portal opens the arena's **boon picker** (retitled "FLOOR n
    CLEARED"); `nextWaveAfterChoice` builds the next floor. A bot that rushes
    each portal clears ~5–6 floors with a handful of kills; exploring pays
    roughly 3× per floor in points, which is the intended trade. Best is
    `{score, floor}` in `localStorage` (`gloom-hollow-3d-dive-best`).
  - **Rendering** (the "go to 11" brief): HDR `EffectComposer` — RenderPass
    (4× MSAA half-float target) → **GTAO** (desktop) → a **sanitize** pass
    (zeroes NaN/Inf, clamps to 10) → **Unreal bloom** (threshold 1.0, so only
    true emitters bloom) → OutputPass (ACES) → a custom **grade** pass
    (chromatic fringe, split-tone grade, vignette, grain, hurt/low-life
    response, the descend fade). One `onBeforeCompile` hook (`shadeHook`,
    feature-flagged per material) adds: **triplanar procedural detail** —
    1024² brick and Voronoi-flagstone height/normal sets generated at runtime
    (`makeBricks`/`makeFlagstones`) layered over the kit's palette albedo with
    whiteout-blended normals, grout darkening, damp wall bases and **puddles**
    (flattened normals, roughness 0.2 — not lower: a near-mirror puddle
    reflects the exile's light as a pinpoint thousands of times white that
    bloom turns into a glowing square); the **wall cutaway** (walls in front
    of the exile dissolve in a noisy, rimmed screen-space circle); the
    **fog-of-war mask** (`exploreTex`, R = revealed, G = floor; revealed by
    walking distance so nothing shows through walls); and a fresnel **rim**
    on bodies. Lights are a **fixed pool** (exile's shadow-casting light,
    `torchLights` handed to the nearest discovered torches, portal, one
    reusable flash light) so the light count — and so every shader — never
    changes. Also: noise-driven fire billboards and halos, loot beams, a
    swirling portal disc with a canvas rune ring, moonlight shafts with dust,
    floor mist, and CPU point-sprite particle pools (`Particles`, additive +
    smoke). Keep lights well clear of surfaces — inverse-square light a few
    cm from a mesh blows it to a bloom square (the exile's light rides a
    metre above the head for that reason).
  - **Quality tiers**: coarse-pointer devices get `QUALITY.low` (no MSAA,
    shadows or GTAO, 3 torch lights, 512² detail textures, pixel ratio ≤1.25,
    `powerPreference: "default"`); everyone gets **adaptive resolution**
    (`trackPerf`: drop GTAO first, then pixel ratio). A null WebGL context
    throws (the launcher shows the message) and `webglcontextlost` shows a
    fatal panel, per the Slopeman lessons. Debug URL params: `?gh3q=low|high`
    (force a tier and fix resolution), `?gh3seed=N` (reproducible floors),
    `?gh3ao=0` (no GTAO).
- **Aurora Barrage** (`src/aurora-barrage.js` + `src/aurora-barrage/sim.js`) — a
  portrait **vertical arcade shooter** on Phaser 4 (the Arcade shelf; 540x960 FIT-scaled,
  built for thumbs). Drag anywhere to fly (relative drag, 1.3x; WASD/arrows too), the ship
  fires itself. Defeated enemies spill **XP orbs** that drift off the bottom (92 px/s) unless
  you fly into them (tight magnet: `magnetR` 56 + level, capped +100). **Weapon level = beams per
  volley**: level 1 fires one laser, level 2 two, level 60 sixty (`volley(level)`: a symmetric fan
  topping out at +-40 degrees from a ~120 px muzzle line; `fireInterval` speeds up to a 0.1 s floor;
  `boltDamage` is `1 + floor(level/30)`; max level 120). The point of the game is that a skilled run
  *overwhelms the screen*. The counterweight is the **hit penalty**: a hit costs 1 hull (start 3, max 5,
  +1 per boss), a fifth of your levels (`levelAfterHit`, at least 1, never below level 1) and your XP bar,
  and half of what you lost spills as recoverable orbs. So a big weapon is earned and defended.
  - **Split for testing/tuning.** `sim.js` is pure, seeded logic (UMD: `window.AuroraBarrageSim` /
    `module.exports`): `World.step(dt)` at a fixed 1/60, `setTarget(x, y)` for the ship, `drainEvents()`
    for the view. The Phaser file only reads the world (pooled sprites per kind) and feeds it a target.
    **Light tests**: `test/aurora-barrage.test.js` (5 tests: beam count == level, XP curve and orb
    splitting, hit penalty, idle determinism, stage flow). **Balance bot**:
    `node experiments/aurora-barrage-balance/bot.js [seeds] [idle|dodge|good|great|all] [maxMin]` plays the
    real sim with a danger-field controller and prints survival, level by minute, boss fight times and what
    killed it. Last measured (16 runs): idle dies in ~1 min at level ~6; a bot that dodges but ignores orbs
    survives a median ~12 min (level ~55, best 71); one that also chases orbs dies ~7 min in at level ~43
    (best 65). Orb-chasing is a *risk*, not a free win, by design. Bots are not humans, treat as relative.
    Findings: more enemy density just fed the bot more danger (the lever that worked was hull that
    accumulates across bosses plus calmer boss spirals); the boss was the killer (80% of hits) until its
    spiral cadence/HP dropped and bullets were cleared at each phase change; orbs drifting slowly let a
    parked ship collect everything for free, hence the faster fall and tighter magnet.
  - **Director.** Stages loop `waves` (52 s +3 s/stage) -> `warn` banner -> `boss` -> `clear` (3.8 s) ->
    next stage. Waves pick patterns (`line`, `stagger`, `vee`, `snake` (a sine path sampled with per-ship lag
    so they follow one curve), `rain`, then `gunships` and `bomber` as stages/time allow); spawn gap shrinks
    with stage and with `density = 1 + level/70`, so XP income grows with the player's own power. HP scales
    +50%/stage (boss +70%), bullet speed up to 1.5x, fire interval down to 0.55x. Enemies: **scout** (dart, a
    few from stage 2 shoot one aimed bullet), **gunship** (hovers, aimed 3/5-way fans, leaves after 11 s),
    **bomber** (hovers, radial rings + aimed triples), **boss** (three HP phases: aimed fan + side cannons,
    then rotating spirals, then denser rings and a 7-way fan; summons scouts; immune while entering; clears
    bullets on each phase change; its death clears the field and refunds a hull). Hurtbox is a tiny 6 px
    circle drawn as a dot on the ship; ramming costs a hull too.
  - **Art.** **Another exception to the no-external-assets rule:** the player ship, three enemy ships,
    the boss and the nebula are **Meshy text-to-image** pictures (`src/aurora-barrage/*.webp`, ~290 KB; pipeline,
    prompts and task ids in `experiments/aurora-barrage-art/`: `gen.py` generates, `bake.py` trims/resizes and
    makes the nebula loop seamlessly after erasing its planet). Everything else is drawn in code at boot with
    canvas textures: tiered laser beams (cyan/green/yellow/orange/magenta/white as the level climbs), enemy
    bullets in four colours, XP orbs in four sizes, engine flame, rings, sparks, two star parallax layers.
    Meshy gotcha: in the cloud sandbox the proxy authenticates `api.meshy.ai`, but the `meshy` CLI sends its own
    bearer header (even with a dummy key) and gets 401, so the scripts use plain REST.
  - **Feel / perf.** Pooled additive sprites (one `Pool` per laser tier / bullet kind / orb size, hidden not
    destroyed); beams get slimmer and dimmer as the count grows so 100 of them read as light, not a white wall
    (and a hit-flash that is a full-white fill on scouts/gunships but only an additive brighten on bombers and
    the boss, because a beam wall hits them every frame and a fill would leave them white forever). If the
    frame rate drops under ~44 with 260+ lasers up, every other laser is simply not drawn (`thin`; the
    simulation is untouched). The fx list is capped at 70 live rings. Boss death: slow-mo, shake, chained
    booms. Synth WebAudio (`Sfx`, created on the first tap; a mute chip next to pause).
  - **Flow.** Title screen (a 46-beam showcase fan behind the logo, best line, "tap to launch") -> play
    (pause chip, mute chip, hint) -> "SHIP LOST" panel (peak weapon, stage, bosses, kills, time, new-best
    star) -> Fly Again / Fantasia Menu. Best `{score, level, stage}` in `localStorage` `aurora-barrage-best`.
    `window.auroraBarrageGame` is a Phaser game (`destroy(true)`); headless handle:
    `game.scene.getScene("AuroraScene")` with `.world` (the sim) and `.startRun()`; step the world yourself
    in `page.evaluate` since SwiftShader renders at a few fps.
- **Eternal Clash** (`src/eternal-clash.js` + `src/eternal-clash/{sim,shader,audio}.js`) — two cosmic gods
  locked in a beam struggle and you are the only one who can tip it; Arcade shelf (art tile
  `src/menu-art/eternalclash.webp`, a crop of real play). **Helion** (sun, the Sunborn, *Suncoin*, orange) fires
  from the left (top on a portrait phone, where the whole field rotates), **Selune** (moon, the Moonkin, *Moonpearl*,
  cyan) from the right. **Tap a beam to sever it**: a gap opens between the stub and the front, the cut remnant is
  eaten at `packetSpeed`, and the beam re-ignites after `severTime` (0.55 s) while the other beam shoves the clash
  point. Chained cuts on the same beam add shove (+30%/tap, cap 2.4x). The round is won at |x| >= `winX` 0.94; the
  winning civilisation pays its currency (swift-win bonus up to x1.5). **Pace is a requirement, not a taste**: ~5 taps
  in ~2 s win, 3 do not, and an idle clash resolves in ~15 s (`test/eternal-clash.test.js` asserts all three, so
  retune `vMax`/`pressureAfter` with it open). No external assets.
  - **Split.** `sim.js` is pure and seeded (UMD `window.EternalClashSim` / `module.exports`): `World.step(dt)`
    at a fixed 1/60, phases `charge -> fire -> clash -> result`, `sever(side, u)`, `skip()`, `buy(side, id)`,
    `shop(side)`, `serialize/load`, `drainEvents()`, and a `demo` autoplayer for the title. **`CFG` is the one place to
    tune.** Sim coordinates are normalised (muzzles at +-1); the view scales by the muzzle half-width `mz`.
  - **Economy (both currencies, always).** Every upgrade costs its own civ's currency **plus the other civ's**
    (34%), so neither side can be fed alone. Per civ: Advance age (Stone, Bronze, Iron, Classical, Medieval,
    Gunpowder, Industrial, Atomic, Stellar; cost `30 * 3.0^age`), Harvest (tithes +25%/lvl, max 10) and Zeal
    (+6% beam power/lvl, max 8); world-level Trade Routes (max 5, after contact). A civ's age and zeal drive its god's
    beam power, so progress is a real edge.
  - **Contact and war.** Both civs >= Iron = contact; `TENSION_ROUNDS` (10) later they go to war. The front moves by
    military strength (age x favour x glory); each round the winner gains favour (+0.22, decaying) so the god who
    keeps winning arms the army that is winning. The war "edge" feeds god power (+25%) and yield (+-35%). A conquest
    drops the loser `CONQUEST_FALL` (2) ages, gives the winner glory (**capped at `MAX_GLORY` 10**; uncapped, a bot farmed
    conquests forever) and a 45 s truce. A lopsided economy stalls the lagging side on purpose and is recoverable by
    feeding it.
  - **Rendering: one WebGL2 fragment shader for the whole battlefield** (`shader.js`), plus a 2D particle canvas
    (sparks, rings, cut slash lines, embers) and a DOM HUD/shop/title. The shader draws the nebula, both gods (eyes,
    orbit rings that multiply with age, sun rays / moon crescent, dissolve when losing), analytic anime beams (plasma
    body, 1-3 helix strands by tier, crawling lightning, streamers, halo, cut seam flare, a comet at the severed
    head), the split-colour clash sphere, lens ripples, ACES tonemap, vignette and grain. Beam heavy work is early-outed
    beyond `r > 2.4`, god far-glow past `4.6R` and the ball past `4.8`, which matters on phones. Tricks that cost
    time to find: use **Gaussian** falloffs for slashes/streaks (Laplacian tails draw full-height lines), mask
    the dissolve `burn` by the god's zone, and damp ball glow as it grows or the win frame floods white. Adaptive
    internal resolution (`scale` 0.4-1.0); `?ecq=low|high` fixes a tier (coarse pointers default low), `?ecseed=N`
    seeds the sim. No WebGL2 or a lost context shows a fatal panel.
  - **Feel.** Trauma shake, hit-stop, slow-mo on wins, chromatic flash, WebAudio synth (`audio.js`: a voice per
    beam, zap, boom, chime, coin, age fanfare; created on the first tap). **Calm mode** (default on under
    `prefers-reduced-motion`) cuts flashes/shake. Keys: A/Left and D/Right cut a beam, Space cuts the winning beam or
    skips the result, Esc opens the shop, M mutes. The sim pauses while the shop is open.
  - **Balance.** `node experiments/eternal-clash-balance/bot.js [seeds] [minutes] [balanced|skewed|greedy|lazy]`
    plays the real sim. Last run (balanced, 6 seeds): first age ~1 min, contact ~4 min, war ~5 min, both civs
    Stellar ~25 min, ~4.8 s a round. Skewed play stalls (feed the other side), greedy play does not progress (both
    currencies are needed by design). Bots are not humans, treat as relative.
  - **Persistence / handle.** `localStorage`: `eternal-clash-save` (the whole world; Continue on the title),
    `-mute`, `-calm`, `-tips`. `window.eternalClashGame = {root, game, destroy()}` with a **plain `destroy()`**;
    `launchEternalClash({manual, seed, skipTitle, continueSave})`. Headless: `game.world` is the sim, so step it
    yourself (`world.step(1/60)`) since SwiftShader renders at a few fps, run with `--use-gl=angle
    --use-angle=swiftshader --enable-unsafe-swiftshader`.
- **Cease & Desist** (`src/cease-desist.js`) — a game-jam build (theme: "whack-a-mole but
  you're a game publisher protecting your IP against copyright abuse and piracy"), tile in the
  Arcade shelf, now a **two-level campaign**. Each level has a **revenue goal** (`LEVELS[].target`)
  that ends it as a win (`checkWin` -> `won`, a `win` event, no `over`); IP Integrity (100) is the
  life bar and the run is lost at 0. Both levels share the threats (pirate 1 hit, knockoff clone 2,
  copyright troll 1), the combo (`1 + 0.5 * floor(combo/5)`, cap x4), the Legal Fund (full = one CLASS
  ACTION that clears every threat, never fans/releases), a +6 brand bonus per 30 s quarter, and the
  rule that hitting something legitimate is a **wrongful takedown** (-12 brand, -$200, combo gone).
  - **Level 1 "Whack Row"** (`Shift`): the original whack-a-mole over nine studio desks; goal **$4,000**.
    A release left alone sells (+$60, +15%/quarter, +1 brand). Escapes cost brand + cash and reset the
    combo; an escaped troll locks its studio 5 s. Clones from Q2, trolls from Q3. Difficulty ramps over
    `DIFF_SECS` (210 s) then a `LATE_SECS` squeeze. **The goal was set so a human clears it in under a
    minute**: bots (one tap per 0.25-0.5 s, 0.3-0.75 s reaction, 1-8% mistakes) reach $4,000 in 23-40 s.
  - **Level 2 "Bar Rush"** (`BarShift`, Root Beer Tapper): each of the nine studios is a **bartop**.
    Customers walk from the door (x=0) to the counter (x=1); the tap handle at the right of a bartop
    (`serve(row)`, `ROW_CD` 0.35 s) slides a mug left at `MUG_SPEED`, which stops at the *first* customer
    it meets. Fan: pays (`FAN_PAY` 70, x combo); pirate/knockoff: "pirated" it (the same leak cost as an
    escape); troll: locks the bartop 4 s. Tapping a customer (`whackCust`) bounces a threat or is a
    wrongful takedown on a fan. Reaching the counter: unserved fan -5 brand, threats leak. Goal **$8,000**
    (bots take 30-65 s). Unlocked when level 1 is cleared (`launchCeaseDesist({level})` skips the gate).
  - **Model/view split.** `Core` (shared state, `checkWin`/`checkOver`, events), `Shift`, `BarShift` are
    pure and exported under Node (optional seeded rng, `opts.target`; no target = never wins).
    `CeaseDesist` is the DOM view (`#cd-root`, `<style id="cd-style">`, WebAudio synth, mute chip): a title
    with level cards, a per-level briefing (legend + goal), the board (`buildBoard` rebuilds it per
    level; level 2 pools customer/mug elements by id), a goal bar, clear / bankrupt panels. Keys: Q W E /
    A S D / Z X C (level 2: serves, Shift = bounce the front customer), Space = class action.
    `window.ceaseDesistGame.destroy()` takes no arguments; `.model` is the live model (a getter, it changes
    per level). Progress `{cleared, best}` (best clear *time*, not score) is in `localStorage`
    `cease-desist-progress`. Tests: `test/cease-desist.test.js`. Retune goals with a throwaway bot (see the
    numbers above) after touching a ramp or a payout. No external assets; the menu tile art is a cropped
    play screenshot.
- **Bark Quest** (`src/bark-quest.js`) — a Puzzle-Quest-style match-3 battler on
  menu page 1. Miles, a red doberman, faces an endless line of
  foes on a repeating three-foe rotation (`FOE_ORDER`): fox, squirrel, wolf,
  with the wolf still anchoring every third fight as the hard one. The
  squirrel is the skirmisher — least Courage and the weakest bark, but the
  fastest fuse. Each foe's `shout` lives in the `FOES` table rather than in
  a ternary in `foeBarks`. Nobody has hit points: each combatant
  has a **Courage** meter, and the only weapon is a bark. The bottom two thirds
  is a 6×6 board of five gem colours; drag or tap-tap a gem onto a neighbour to
  swap. Matching a colour charges one of the four **bark meters** stacked under
  Miles' paws; **gold is wild fuel** — it feeds all four meters and has no meter
  of its own. A meter topping out drops Miles into his barking stance and fires
  an anime energy beam in that colour (`fireBeam`: charge orb → additive
  glow/body/core rectangles rotated along the muzzle→foe axis → impact burst,
  shards and a camera shake). Beyond damage each colour carries a flavour
  effect — green steadies Miles' own Courage, blue shoves the foe's bark fuse
  back, brown resets it, red is pure damage. The foe barks back on a fuse of
  its own; at zero Courage it turns tail and flees. **Nothing in this game dies
  and nobody loses** — when Miles' own Courage runs out he is called in for
  supper (`dinnerTime` → `dinnerPanel`, not a "game over"): he perks up, hops,
  turns around and trots off left, and only then does the panel land, so the dim
  doesn't cover the one bit worth watching. Keep that framing for anything that
  ends a run. Best routed count in `localStorage` (`bark-quest-best`).
  No combatant is drawn from primitives any more — **Bark Quest is the
  exception to the no-external-assets rule**. Miles' two stances are
  hand-authored pixel art at `src/bark-quest/miles-idle.png` and
  `miles-bark.png`; all three foes are cut-out PNGs beside them (`fox.png`,
  `squirrel.png`, `wolf.png`), and every one is loaded in the scene's
  `preload()`. They ship for free because the workflow already does
  `cp -r src _site/`; `buildTextures` now bakes only the backdrop, bowl and
  gems. **Every foe PNG is drawn at its natural size** — nothing scales it —
  and is placed at `GROUND_Y - half`, so a foe canvas must be exactly
  `2 * half` tall with the art bottom-aligned on it or the feet stop meeting
  the ground (wolf 108x88 / `half: 44`, squirrel 84x84 / `half: 42`, fox 96x80
  / `half: 40`). Foes face **left** by default (`setFlipX(true)` is the flee
  turn), so foe art must be authored facing left — mirror the source on export
  if it doesn't. He is a red doberman with **cropped ears and a docked
  tail** — check the tail on any replacement art. Both stances are the same
  112x104 canvas with the paws on the same row (98), which is why `MILES_Y` is
  `GROUND_Y - 46` and why swapping texture mid-bark can neither move nor resize
  him. The current source already faces right so it is **not** mirrored on
  export (an earlier reference faced left and was), and `MUZZLE_X` / `MUZZLE_Y`
  are measured off the barking sprite's open mouth so the beam leaves his jaws
  rather than his chest. Re-cutting the sprites means re-checking all four: paw
  row, `MILES_Y`, mirroring, and the muzzle.
  Its board state machine is worth knowing: `state` is one
  of `intro`/`fight`/`attack`/`flee`/`over` and input needs `fight && !busy`, so
  new effects must return the pair to that state or the board stays locked.
  **Special gems** are a second axis on the cell (`kind`: `PLAIN`/`LINE`/
  `BURST`), not a sixth colour — a run of 4 leaves a LINE that sweeps its whole
  row *and* column, a run of 5 leaves a BURST that clears every tile of one
  colour, and both keep their colour and feed the normal meters. Gold is
  excluded (`canSpecial`): it already feeds all four tubes, so a gold line clear
  would chain a wall of beams. `gemTex(color, kind)` is the single source of
  texture keys — 13 in all, five plain plus two variants for each meter colour.
  Four things here are load-bearing rather than cosmetic:
  - `resolve()` runs **clear-set → detonate → spawn → award**, in that order,
    because a run's spawn cell has to be pulled back out of the clear set
    before anything pops. `expandDetonations` iterates to a fixed point so a
    line sweep that uncovers another special chains, with a `fired` map
    keeping it finite.
  - A burst fired by a swap arrives via `this.forced` and is pre-marked
    `spent`, so it detonates on the colour it was swapped *onto* and not also
    on its own.
  - `hasAnyMove()` returns true whenever a burst is on the board. A burst is
    always a legal move, and without that check a live board reads as dead and
    the reshuffle destroys the gem the player earned.
  - Detonations clear a dozen-plus gems at once, which swamps an economy tuned
    for 3–5. Two ceilings hold it together: `METER_CAP_BARKS` (a tube holds two
    barks, overflow lost — the Puzzle Quest mana rule) stops charge banking up
    forever, and `QUEUE_CAP` limits barks *in flight* while `queueBarks()`
    (called from both `afterResolve` and `processQueue`) releases the rest as
    the queue drains, so nothing under the cap is wasted.
  - **Overflow the queue and you get a MEGA BARK instead.** `trySuper()` (called
    ahead of `queueBarks()` from both release points) fires when the charged
    barks *plus* anything already queued exceed `QUEUE_CAP`: every full tube
    empties to **zero** — the whole bar, not just the barks' worth — and the lot
    goes out as one attack. `fireBeam(parts)`/`applyAttack(parts)` take
    `[{idx, barks}]`, so one code path covers both: an ordinary bark is a single
    entry, a mega gets one coloured band per colour braided into the same beam,
    damage summed as `dmg × barks` across colours and multiplied by
    `1 + SUPER_BONUS × (colours − 1)`, and **every** colour's flavour effect
    applied together (heal + fuse reset + fuse stall at once). The bonus is what
    makes overflowing a reward rather than a consolation — spending the same
    charge as separate barks is strictly worse.
- **Indie Grind** (`src/indie-grind.js`) — an incremental/idle game on the third
  slot of menu page 2, replacing the old Combat Sim. The player is a developer
  trying to break into the games industry, writing **GameObjects** in one of
  four `CATEGORIES` — Gameplay, Audio, Visual, Juice — each a colored card
  with its own base write time and its own **Caliber** bonus (1.75 / 1.3 / 1.4
  / 2.0). Clicking a category's Write button is the only way to start a
  write (`startWrite(catId)` locks all four cards until it resolves — one
  write in flight at a time); `writeTimeFor(catId)` multiplies that
  category's base time by `speedMult()`, so upgrades/Coffee scale all four
  proportionally and each card's displayed time stays live. Once the
  inventory holds at least `SELL_MIN_OBJECTS` (3) across any mix of
  categories, **Create Game!** sells the lot. **Caliber is a flat multiplier
  on the sale**, not a per-object price: `currentCaliber()` sums every banked
  object's category bonus on top of a `BASE_CALIBER` of 1.0, so a batch of
  five Juice objects (Caliber 11.0) is worth far more than five Gameplay
  ones (Caliber 9.75) even at identical `saleValue()`. `sellAll()` rolls a
  **review score** (`reviewRange()`, widened by the QA upgrade track, or a
  guaranteed 95-99 if Lucky Commit is armed), computes
  `baseValue = sold × saleValue() × (score / 70)`, then
  `grossValue = baseValue × caliber`. A flat, currently-unmodifiable
  **`ENTITY_CUT`** (0.9 — "a mysterious entity takes a cut of every sale,"
  no upgrade or buff touches it) is applied on top:
  `finalValue = round(grossValue × PLAYER_SHARE)` where
  `PLAYER_SHARE = 1 - ENTITY_CUT`, i.e. the player only banks 10% of gross —
  a deliberate difficulty-curve experiment, not a normal economy lever, so
  don't "fix" the numbers it produces without being asked. `sellAll()` then
  opens a **modal** (`showSaleModal`, `#ig-modal-backdrop`/`#ig-modal`)
  breaking the whole chain down row by row: Base Value, Base Caliber, one
  colored row per category present, the combined Caliber multiplier, Gross
  Value, "👁️ The Entity's Cut" (−90%), and Final Value, each row staggering
  in on its own `animation-delay` for pop — the pre-sale preview under
  Create Game (`updateCreateSub()`) applies the same `PLAYER_SHARE` factor
  so the estimate isn't misleadingly high. The modal is dismissed by its ×
  or a click directly on the backdrop (`e.target === modalBackdrop`, so
  clicks inside the card don't count as "outside"); nothing else pauses
  while it's open. Four **permanent upgrade tracks** (`TRACKS`), each five tiers of
  increasing cost, are bought with money and never expire: Coding Speed
  (`speedMult()`), Game Polish (`saleValue()`), Team Hires (`autoRate()` —
  auto-writes a **random category** on a `tick()` accumulator, no clicking
  required), and Quality Assurance (`reviewRange()`). Upgrade buttons refresh
  every tick (`updateUpgradeAffordability()`), not just on purchase, so a
  tier that just became affordable from a sale never sits stuck looking
  disabled — the same live-affordability language (glowing green "Buy $X",
  gold "✓ MAX") is shared by the shop panel. The **shop** sells `SHOP_ITEMS`,
  timed buffs bought with money that stack multiplicatively with the
  permanent tracks while active — Coffee (2x speed), Energy Drink (2x auto
  output), Investor Pitch (1.5x sale value) — plus Lucky Commit, which isn't
  timed-effect but timed-*arming*: it consumes on the next sale or expires
  unused. `MILESTONES` fire one-time flavour log lines as lifetime money
  crosses thresholds. Like Gloom Hollow 3D, this is a **DOM overlay** (an
  `#ig-root` div injected into `#game-container`, styled via `<style
  id="ig-style">`), not a Phaser scene — the whole game is numbers, buttons
  and panels, so a canvas buys nothing. `window.indieGrindGame.destroy()`
  takes no arguments (same convention as `gloom3DGame`) since there's no
  Phaser instance to tear down, just a `clearInterval` and a DOM removal. No
  `localStorage` persistence — a run resets when the game is torn down.
- **The Abominable Slopeman** (`src/slopeman.js`) — a downhill dodging game on
  the second slot of menu page 3, built on **three.js** like Gloom Hollow 3D
  (a real 3D scene, DOM HUD overlay, three imported on demand). The snowman is
  fixed at the origin; trees and rocks — built from primitives at runtime,
  same as everything else — spawn at random x offsets and random intervals
  far up the slope and march toward the camera along +z, so "downhill motion"
  is entirely obstacles-approaching-player plus a scrolling snow texture,
  never the player's own z. A big arrow button glued to each bottom corner
  (`.sm-arrow--left` / `--right`) nudges the snowman sideways on hold; arrow
  keys/WASD do the same. Score is just elapsed survival time, shown live and
  saved as a float to `localStorage` (`slopeman-best-seconds`); both the
  forward speed (`BASE_FORWARD_SPEED` → `MAX_FORWARD_SPEED`) and the spawn
  interval (`BASE_SPAWN_MS` → `MIN_SPAWN_MS`) ramp with elapsed time, and past
  `CLUSTER_RAMP_SEC` a spawn sometimes brings a second obstacle offset to the
  far side (`CLUSTER_MIN_GAP`) so a gap always survives. Collision is a flat
  x-distance check once an obstacle's z is within 1.1 units of the player's.
  **The snowman is Fantasia's second exception to the "no external assets"
  rule** (after Bark Quest's PNGs): he's a Meshy-generated `.glb`
  (`src/slopeman/snowman-lowpoly.glb`) from a weekend experiment in
  `experiments/meshy-prototype/`. The file Meshy returns is **not** actually
  low-poly — it came back at ~970K vertices / ~1.94M triangles, which measured
  well under 1 fps in headless software rendering and would still choke real
  mobile GPUs — so it's decimated before shipping (`trimesh` +
  `simplify_quadric_decimation`, `pip install trimesh pygltflib
  fast-simplification`) down to 12,000 faces (~212 KB), which reads as
  visually identical at game scale and measured ~40x faster. Re-running the
  Meshy pipeline for a different model means repeating that decimation step —
  don't ship whatever Meshy returns directly. The mesh also ships with no
  material/UVs/normals (geometry only), so `computeVertexNormals()` is called
  per-mesh and it's rendered in one flat matte snow-white
  `MeshStandardMaterial` — unlike Bark Quest there's no way to recolor parts
  (hat, scarf) separately since it's a single unindexed mesh. Because the
  vendored `GLTFLoader.js` (three r160 examples, same vintage as
  `vendor/three.module.min.js`) does a bare `import ... from "three"`, an
  **import map** mapping `"three"` to `./vendor/three.module.min.js` lives
  in `index.html`'s `<head>` — needed document-wide before any module
  resolves it, even though three itself still only loads on demand. Also
  vendored for this: `vendor/jsm/loaders/GLTFLoader.js`,
  `vendor/jsm/controls/OrbitControls.js` (used by the standalone prototype
  viewer, not the game), and `vendor/jsm/utils/BufferGeometryUtils.js`
  (a GLTFLoader dependency).
  **Mobile WebGL failures are handled, not just hoped away**: touch devices
  (`matchMedia("(pointer: coarse)")`) get `antialias: false`, `powerPreference:
  "default"` instead of `"high-performance"`, a pixel-ratio cap of 1.5 instead
  of 2, and shadow maps skipped entirely — that combination (full-res AA +
  a forced discrete GPU + a shadow map) is what silently fails WebGL context
  creation on some budget/older phones, which Chrome/mobile Safari show as a
  small broken-context glyph on an otherwise blank canvas with **no
  catchable JS error**. `setupRenderer()` throws explicitly if
  `renderer.getContext()` comes back null so that path *is* catchable, and a
  `webglcontextlost` listener on the canvas catches the other failure mode —
  a context that dies asynchronously well after creation (thermal
  throttling, backgrounding the tab) — since that also fires with no
  exception. Both paths land on the same `showFatalError()` dead-end screen
  (a message plus a Menu button) rather than leaving a stuck blank canvas.
  **Obstacles are disposed on removal, not just detached** (`drop()`,
  mirroring Gloom Hollow 3D's `drop()`): `buildTree()`/`buildRock()` allocate
  a fresh geometry + material per obstacle with nothing shared across
  instances, so `world.remove()` alone would silently leak GPU memory for as
  long as a run lasts — obstacles spawn every 260ms-950ms, forever. This was
  a real, confirmed bug (not a browser quirk): a `webgl-check.html` report
  from a real device (Android, Opera GX, a PowerVR mobile GPU) came back
  completely clean — hardware-accelerated renderer, both renderer-option
  branches OK, 117-121fps sustained with no throttling, 82MB of a 3.5GB heap
  used — which ruled out every "browser/GPU can't handle this" theory and
  pointed at something the game does over a longer session than the
  diagnostic's 3-second synthetic test covers. `drop()` disposes geometry and
  material(s) before removal at both sites obstacles leave the scene
  (despawning off-screen, and the full clear in `startRun()`); the full
  scene's ground/mountain/player geometry only needs disposal once, on
  leaving the game entirely, and `forceContextLoss()` (see above) already
  covers that by discarding the whole context.
- **Nova Merge** (`src/nova-merge/nova-merge.js`) — a physics merge/stacking
  arcade game (Suika/2048-style) on page 3 of the menu, the one game here built
  specifically as an answer to "no more idlers": no numbers tick up on their
  own, every point comes from a drag-and-release you make. Drag left/right to
  aim a small falling body, release to drop it into a glass silo (**Matter**
  physics, like Annoyed Avians); two touching bodies of the same tier fuse
  into the next tier up (`TIERS`, 7 of them: Asteroid → Moon → Comet → Ocean
  Planet → Ringed Planet → Gas Giant → Nova), scoring `TIERS[tier].value`.
  Merges landing within `CHAIN_WINDOW` (700ms) of each other chain into a
  rising score multiplier shown as e.g. "COMBO ×1.5" (the label prints the
  real multiplier, not the raw chain count — those diverge since the
  multiplier is `1 + 0.5×(chain−1)`). `SWAP_CHARGES_START` (3) lets the
  player trade the current body for the next one queued; unlike a one-shot
  resource, charges **regenerate** every `SWAP_REGEN_EVERY` (6) merges up to
  `SWAP_CHARGES_MAX` (4), so banking a swap for the right moment stays a live
  decision for the whole run rather than something spent early and forgotten.
  Merging two Nova-tier bodies triggers a supernova instead of a 10th tier:
  it clears everything within `SUPERNOVA_RADIUS` for bonus points. The tier
  ladder is deliberately only 7 deep (not 9) and the silo (`SILO_LEFT/RIGHT`,
  `SILO_TOP`, `FLOOR_Y`) and top-tier radii are sized so **two Nova bodies
  can just barely coexist** — reaching tier *N* costs roughly 2^N small
  bodies merged all the way up, so at 9 tiers a supernova was effectively
  unreachable in a normal run; cutting to 7 (and shrinking the top tiers a
  little) puts it within reach of committed play without making it routine.
  The run ends when a settled body's top stays above the danger line
  (`dangerLineY()`) for `OVER_MS` (1.5s) — and that line is **not** fixed at
  `SILO_TOP`: past `DANGER_CREEP_START` (150) merges it creeps steadily
  toward (and past) the floor. This is load-bearing, not flavor — merging
  two same-tier bodies barely shrinks their combined footprint (the tier
  radii ratio is close to `sqrt(2)`, i.e. area-preserving), so a disciplined
  "always match, never stack tall" strategy keeps the board's occupied area
  roughly constant *forever*; without a floor that eventually rises to meet
  it, a good enough run simply never ends. A capped, partial creep isn't
  enough either — flawless play just finds a new equilibrium at the
  easier-but-still-sustainable line and stalls there indefinitely (confirmed
  by bot-testing during development), which is why `DANGER_CREEP_MAX`
  deliberately exceeds the full `SILO_TOP`-to-`FLOOR_Y` span rather than
  stopping partway. The queue's spawn weights ramp too, over the same
  window (`SPAWN_WEIGHTS_EARLY` → `SPAWN_WEIGHTS_LATE` across
  `SPAWN_RAMP_MERGES`), so a long run also faces less-forgiving incoming
  bodies, not just a lower ceiling. Best score in `localStorage`
  (`nova-merge-best`).
- **Planetary Manufacturing Tycoon** (`src/planetary-tycoon.js`) — an
  incremental factory-builder on the first previously-blank slot of menu
  page 3, from a design note that specified the whole loop up front: buy
  devices into limited, increasingly-expensive slots; devices auto-produce
  on their own timer; a separate market clock — not the player — sells
  whatever's piled up so far, on its own tick; and once the bank crosses a
  threshold the current plot cashes out to fund land on a new, pricier
  planet. `PLANETS` (5 of them) is the whole progression ladder: a
  nondescript starting world (`baseValue` 4, no rare drop) through mining /
  combat / forestry worlds with steadily higher `landCost`, `baseValue` and
  a `rareName` item (Star Crystal, Combat Drone, Ironwood Heart, Auric Core)
  that a produced unit has a `rareChance` shot at instead of the plain
  product, worth `rareMult`× as much — the "planets have unique resources
  that allow production of rare items for more money" and "different types
  offer role items" notes from the source sketch. Every planet reuses the
  same fixed **3×2 pad grid** (`MAX_SLOTS`); `slots[i]` is `null`/locked
  (beyond the planet's `baseSlots`, buyable via `slotCost()`, cost scaling
  `SLOT_COST_GROWTH` per purchase), `false`/unlocked-empty (tap to drop a
  device, `deviceCost()` scaling `DEVICE_COST_GROWTH` per device already
  owned **on this planet**), or a live device counting its own `timer` down
  to `produceTime()`. A finished product doesn't sell itself — it tweens
  from its pad to the crate (`spawnProductTravel`) and increments `pending`,
  and only the independent `sellTimer` (`sellInterval()`) clears the crate,
  rolling every pending unit for the planet's rare chance and paying out in
  one lump (`runMarketTick`) — devices and the market are two clocks on
  purpose, matching "products are sold every so often" rather than "every
  product sells the instant it's made." **Research is the one thing that
  survives a relocation**: three tracks (`RESEARCH_TRACKS` — Automation
  cuts `produceTime()`, Logistics cuts `sellInterval()`, Machining raises
  `qualityMult()` on every sale), five tiers each off a shared cost ladder
  (`RESEARCH_TIER_COSTS`) independent of the current planet, so a maxed
  track stays maxed after a `tryRelocate()` even though `buildFactoryState()`
  wipes `slots`/`devicesOwned`/`pending` back to that planet's starting
  layout. `tryRelocate()` is a hard sell, not a merge — nothing about the
  old plot (devices, in-flight products) carries over, only the money spent
  on land and the money left after paying for it. Best money reached
  persists in `localStorage` (`planetary-tycoon-best-money`) as the one
  cross-run record; the run itself, like Indie Grind, resets when the game
  is torn down. All art is primitives baked once in `buildTextures()`
  (rounded-rect pads, a padlock glyph, a generic machine body, a product
  swatch, a crate) and tinted per-planet at runtime via `setTint()` rather
  than re-baked, so swapping planets never regenerates a texture.
- **Greenlit** (`src/greenlit.js`) — "Reigns, but game development", on the
  last slot of menu page 3. A career from a 1984 garage onward: each project
  opens with a **pitch card** (swipe between two random `GENRES`, each with
  hidden weights over the four quality categories — Audio, Graphics, Story,
  Gameplay — surfaced only as "Fans love X / shrug at Y") and a set budget.
  Then two random cards from the studio's **deck** of decision cards are dealt
  as one Reigns-style swipe card; keep one (drag past the threshold, tap a
  side, or ←/→). Every card is invisibly tied to one category: keeping it
  spends budget and adds its hidden `power` to that category. **The player
  never sees a number until the release** — cards say only "Slightly /
  (plain) / Greatly / Massively improves X" and "Minimal … Very High Cost",
  and the four HUD meters never fill; leaning toward a side drops a
  Reigns-style dot over the meter it moves, sized by the same label tier.
  Keep that contract: no values, fills or percentages mid-project. When
  spending reaches the budget (the last pick may overrun — the card warns
  "⚠ Over budget") or fewer than two cards are left, the project ships:
  pick one of four generated titles (`titleOptions()`: genre word lists ×
  era-flavoured templates, plus a SEQUEL slot after a 70+ hit in that genre),
  then a summary shows the real quality values, the review, and profit
  (`revenue − spent`). Between projects the studio screen sells new cards
  (`shopCards()`) and lets you shelve stale ones (`MIN_ACTIVE_DECK` stay
  active); every release advances the year by `YEARS_PER_RELEASE` and new
  tech unlocks on its card's `year`. Mechanics that are load-bearing:
  - **Card cost is a share of *today's* market** (`cardCost(card, year)` =
    `marketSize(year) × TIER_COST`), not a fixed price, so every project gets
    ~5–7 decisions in every era. With fixed prices, budgets outgrew old
    cards, the pile ran dry, and a never-upgraded deck turned a profit on
    9/100 reviews (confirmed by sweep before the change).
  - **Cards age through power, not cost.** `power` is fixed at the card's
    release; expectations (`EXPECT_GROWTH`) and new-tech power
    (`CARD_POWER_GROWTH`, slightly faster) keep climbing, so an old card's
    labels slide from "Greatly" to "Slightly" (labels are relative to
    brand-new mid-tier tech *now*, `magnitudeIndex`). Shop price is marked
    down to match (`cardPrice`, floored at `PRICE_FLOOR`).
  - **Rival pairs** (`vs`, mutual: 2D Sprites / Wireframe 3D, Chiptune /
    PC Speaker, CD audio / MIDI, Polygons / Pre-rendered, Open World /
    Linear, Orchestra / Licensed, Procgen / Handcrafted) are dealt together
    `RIVAL_PAIR_CHANCE` of the time, and keeping one discards the other for
    the rest of the project. Otherwise pairs are random; the unkept card goes
    back in the pile.
  - **Scoring** (`scoreProject`): Σ quality × genre weight, docked up to
    `BALANCE_WEIGHT` for the category furthest below its genre-proportional
    share, divided by the year's `expectation()`; ratio 1 reviews ≈58.
    `salesMult` breaks even (revenue = a fully spent budget) around 52.
  - **No debt, and a safety net.** Cash floors at 0 (the publisher "eats"
    the rest of a loss, shown on the summary), and if a release leaves the
    studio unable to afford any shop card, `release()` lends it one card of
    the newest tech for free (`gift`). Without the loan ~6% of sensible bot
    careers stayed broke 5+ releases running; with it, ~0%.

  Tuning was done against `experiments/greenlit-balance/sweep.js`, which
  `require`s the game file directly (it exports its model under Node) — rerun
  it after touching any constant above. Like Indie Grind it's a **DOM
  overlay** (`#gl-root`, `<style id="gl-style">`), `window.greenlitGame`'s
  `destroy()` takes no arguments, and `window.greenlitGame.career` exposes
  the model for headless assertions. Only the best single release persists
  (`localStorage` `greenlit-best-hit`); the career resets on teardown.
- **The Button** (`src/the-button.js`) — first slot of menu page 2 (it replaced
  the old "Underfoot" under-construction placeholder, whose modal is gone), and
  a game that is 1% gameplay and 99% juice: press a button, the number goes up
  by **exactly one**, and every system exists only to make that +1 feel
  enormous. A **DOM overlay** (`#bt-root`, `<style id="bt-style">`) with two
  canvases: a background one (hue-cycling sunburst, warp starfield, bokeh, and
  the namesake **juice** — a wavy liquid that rises up both screen edges as
  you push, with bubbles and drips) and a particle one on top (sparks,
  confetti, stars, coins, shockwave rings, fireworks, the floating "+1"s).
  No assets: all sound is **WebAudio-synthesised** (`Sfx`: kick + click + a
  pentatonic note that climbs with the combo, reverb sparkle, tier-up risers,
  milestone arpeggios) and the AudioContext is only created on the first push
  (autoplay policy). Load-bearing ideas:
  - **Combo → `heat`.** Pushes within `COMBO_WINDOW` (0.85s) build a combo;
    `heat = combo / HEAT_FULL` (smoothed, rises fast / decays slow) scales
    *everything* — particle counts, shake, ray speed, embers off the button,
    sound brightness, rainbow rays. `TIERS` (NICE … TRANSCENDENT) fire a
    tier-up banner/flash/hit-stop; a 5% **crit** ("CRITICAL ONE!") is purely
    visual — the number still goes up by one.
  - **Milestones** (`milestoneLevel`): level 1 every 10th, level 2 at 25/50/69/
    100s/250/500, level 3 every 1000 — slow-mo, confetti cannons, coin
    shower, a volley of rockets (`rocket` → `explode` via a particle `die`
    callback), banner, fanfare. The break-reminder toasts are intentional.
  - **Spring physics everywhere** (`Spring`: button cap, score, tier, combo,
    zoom) plus a trauma-model screen shake, hit-stop (`freeze`, real-time) and
    slow-mo (`slowT`/`slowScale`), chromatic RGB split on the score. Timers
    (`after()`) run on real time so slow-mo doesn't stretch fireworks.
  - **Calm mode** (`JUICE: CALM`, default ON under `prefers-reduced-motion`)
    cuts flashes, shake, slow-mo and particle counts to ~40%; there is also a
    mute chip. Keep both when adding effects — gate flashes/shake on `calm`.
  - **Adaptive quality**: `q` (0.35–1) drops when the frame rate EMA falls
    under ~34 fps and scales every spawn count and the particle cap (headless
    SwiftShader sits at 0.35).
  - Layout is computed in JS (`layout()`: portrait/desktop stacks the score
    over the button; phone landscape puts the HUD left, button right) and
    pushed into CSS vars (`--bx/--by/--bs/--hx/--ht/--ns`). Persistence:
    `the-button-count` (lifetime pushes — the number you left at is the number
    you return to), `the-button-best-combo`, `the-button-calm`,
    `the-button-mute`. `window.theButtonGame.destroy()` takes no arguments;
    `.game.push()` is handy for headless tests.
- **Chibi Crawl** (`src/chibi-crawl.js`) — an isometric, cutesy-chibi **party
  auto-battler** on three.js (DOM HUD, three imported on demand like Slopeman),
  formerly the Featured marquee (now Tiny Haulers'; its button is on the last
  page, 5). A first-draft *lab*: it opens on a **world map** (below); tapping a town
  starts a 3-encounter trip, a loop of **run → sight → intro → battle →
  victory/wipe → run** that ends in an arrival beat and back to the map, with
  most design questions
  exposed as live settings (⚙ sheet or hotkeys, persisted in
  `localStorage` `chibi-crawl-settings`; best win streak in
  `chibi-crawl-best-fights`). The party (Knight / Mage / Cleric) jogs a
  **winding, endlessly scrolling path** (`Course`: arenas planned ahead,
  dead-straight through each arena's flat clearing, eased + wiggled between
  them, so the battle axis is always +x); scenery is recycled **chunks**
  (`CHUNK` long: a road ribbon + merged vertex-coloured props from
  `buildProp`, one draw call per prop, plus one merged blob-shadow mesh) and a
  ground plane snapped to its texture period; four **biomes** (Meadow /
  Blossom / Autumn / Frost) blend ground + sky colour and swap prop palettes
  every `BIOME_LEN`. Characters are toon-shaded primitives with inverted-hull
  outlines; every unit owns its own materials (so hit-flash can drive
  `emissive`) and shares unit geometries. `Game.step(dt)` is the simulation
  and is independent of rendering — drive it headlessly (see below).
  - **Experiments.** *Camera view* (Iso/Low/Tactical/Side = pitch/azimuth/
    dist/fov of ONE damped perspective camera, so changing it mid-fight is a
    dolly-zoom; portrait phones swing azimuth toward over-the-shoulder and
    raise pitch, since the battle axis would otherwise need huge width).
    *Battle camera*: **Fixed** (one arena shot from the static slot
    footprint), **Fit** (`fit()` reframes to the live combatants' bounds in
    camera-right/forward space) or **Director** (Fit + `Director` shots).
    *Formations* (Wedge/Line/Column/Stagger via `formationSlot`, separately for
    party and pack; the same slots drive run and fight, so changing it live
    reshuffles everyone), *pack size* (1–6 or random; applies to the next
    encounter, or re-rolls the pending one if the pack hasn't been sighted),
    *UI* (Heads = DOM bars projected over heads / Panel = bottom party cards /
    Both; in Panel mode foes only show a bar for 3s after being hit), *speed*.
    Hotkeys: C B F E G U, 1/2/3, P (pause).
  - **Director** (feasibility findings). Shots have a priority, hold and
    ease in/out; a lower-priority event can't interrupt a holding higher one.
    Routine hero swings only *nudge* (and only if idle, ≥0.5s apart) —
    reacting to every swing made the camera constantly in motion. The big
    ones are crits, kills, heals, the three hero specials (Whirlwind close-up
    with slow-mo, Meteor that pans caster → impact point, Blessing pull-back),
    the king's Body Slam, and a slow-mo **finishing shot** on the last kill.
    Because shots blend *on top of* the Fit frame (strength 0..1), the whole
    fight always stays framed and a shot ending just drifts back. Shots clamp
    to a minimum distance (`3.3/tan(fov/2)`) and are zoomed less on portrait.
    Hit-stop (`hitstopT`) and slow-mo (`slow`) are real-time timers feeding
    `timeScale`; the sim never sees them directly.
  - **Combat.** Units run a small act state machine (`Unit.stepAct`): melee
    = dash → wind-up → strike → recover → return; ranged = cast → projectile.
    Heroes have a special meter (+9 dealt, +7 taken) that auto-fires at 100,
    one special at a time (`specialLock`). The **Special charge** setting
    (hotkey T) is an experiment in *tapping the status cards to charge*:
    `auto` (default, as above), `mix` (taps add `TAP_CHARGE` = 7 on top of the
    damage charge) or `tap` (heroes get no damage charge at all, via
    `passiveCharge`; foes still do, so the king's slam is unchanged). Taps are
    `pointerdown` on `.cc-card` (so several fingers and rapid taps all count),
    only count in `intro`/`battle`, and in the tap modes the party panel is
    forced on even when UI is "Heads". A full tap-charged meter fires the moment
    the hero is free (`endAct` clamps the cooldown), except the Cleric, whose
    Blessing still waits for a hurt ally (`think()`), so she can sit at READY.
    Cards show a pulsing TAP! badge while charging and READY at full. Cleric heals the most-hurt ally
    below 62% and Blessing revives the fallen. Enemies: Slime, Shroom, Bat
    (hunts the weakest hero) and a **King Slime boss every 5th fight**
    (Body Slam). Party levels every `LEVEL_EVERY` wins; foes scale
    `FOE_SCALE_PER_FIGHT` per fight. **KO'd guards are permanent now** (Sir
    Fish; see below): a guard still down when a fight ends is kicked from the
    party for good (`kickFallen`, only a mid-fight Blessing can save one), and
    when every guard is down the foes plunder the wagon instead of a "nap".
  - **Headless testing.** `window.chibiCrawlGame.game` is the live `Game`.
    Step it with `g.step(1/30)` in `page.evaluate` (no rendering needed; call
    `g.renderFrame(dt)` only to refresh HUD/scenery before a screenshot), `g.
    paused = true` to freeze for a shot, `g.camOverride = {x,z,dist,az,pitch,
    fov}` + `g.updateCamera(dt, true)` for close-ups, `?cc=<seed>` for
    reproducible courses. 150 fights run in ~10s headless and the loop stays
    flat on scene objects/geometries/DOM (checked). SwiftShader needs the same
    Chromium flags as the other three.js games.
  - **Level art is Meshy-generated** (the 4th/5th exception to the
    no-external-assets rule — characters are still primitives): tree, pine,
    bush, flowers, rock, mushroom, fence and a new grass tuft come from
    `src/chibi-crawl/props.json`, baked by `experiments/chibi-level-art/`
    (README there has prompts/task ids; `bake.py` is the pipeline). Each prop is
    still ONE merged vertex-coloured mesh (no textures, same `propMat`), so the
    draw-call/chunk model is unchanged; vertices flagged in `mask` hold a grey
    shade that `meshyProp()` multiplies by the biome tint (foliage, petals,
    mushroom cap), the rest keep baked colour. The ground texture, road and arena
    decals stay procedural. The **pond** stays primitive too (its Meshy model was a
    flat disc vertex colour can't hold) but is a real basin now: a raised
    lathe bank with rim stones and lily pads (the ground is a flat plane, so
    the "bowl" is the bank, water sitting just below its crest) plus a **separate
    water mesh** on one shared `ShaderMaterial` (`makeWaterMat`): cel-banded
    depth tint, scrolling ripple lines, wobbling foam ring, sparkles, fog-aware,
    `uTime` ticked from `renderFrame`. Biome tint rides on the vertex `color`
    and Frost ponds (`variant 1`, `aIce`) are still ice. Pond geometries are
    cached with the other props and must be all non-indexed before
    `mergeGeometries` (the ico pieces are non-indexed, lathe/cyl are indexed). The JSON is optional: if the fetch fails `buildProp`
    falls back to the primitive builders. **Budget triangles**: every spawned
    prop is its own mesh and ~200 are alive, so keep props ≤~1k tris (flowers are
    22% of spawns). Meshy gotchas: `meshy-5` is retired (use `meshy-6-lite`),
    output is unwelded (weld before decimating) and often includes a ground slab.
  - **World map** (`WorldMap`, `TOWNS`, `RUN_FIGHTS`). The four biomes are the
    four seasons, so there are four towns in a clockwise wheel of the year:
    **Maybough** (Blossom, NW), **Breezewick** (Meadow, NE, the default start),
    **Oakhaven** (Autumn, SE), **Shiverpine** (Frost, SW). Every area between
    towns is **"The Turning Wilds"** (chosen over "The Equinox": the seasons turn
    there, and an equinox is a moment, not a place). The map is a DOM/SVG overlay
    (`.cc-map`, drawn in code: seasonal lands, the Wilds as the cross between
    them, dotted roads, a red pin) on top of the same renderer; `Game.mode` is
    `"map"` (`tick()` skips the sim *and* the render, and `#cc-root.cc-mapmode`
    hides the run HUD) or `"run"`. Tapping a town calls `beginTownRun(id)`.
    **A trip crosses biomes**: encounter 1 is in the *source* town's biome, the
    last in the *target's*, and the middle one in **a blend of both — The
    Turning Wilds**. `runBiomes = {a, b, x0, x1}` (module level) drives
    `biomeAt(x)`: pure `a` before `x0`, pure `b` after `x1`, smooth between;
    `beginTownRun` plans the course first and centres the blend (`WILDS_HALF` =
    24 each side) on the middle arena. That only keeps the first and last arenas
    pure while `ARENA_GAP_MIN` >= 34 (the gap must be >= WILDS_HALF + ~10), so
    shrink `WILDS_HALF` if that is ever lowered. Inside the blend each prop and
    grass clump picks its biome with probability `f` (`pickBiome`, which takes
    no rng outside the blend, so pure-zone layouts are unchanged), giving a real
    mix (pink trees among green, pines among both) rather than a hard cut. The
    **ground colour is a spatial gradient** too: the ground shader (`blendGround`)
    tints each fragment by world x from `uColA/uColB/uX0/uX1` (kept current by
    `Scenery.syncGround`), so the next biome is visible ahead; only the sky/fog
    colour follows the party (`renderFrame`). (Tapping the town you are in no longer
    starts a trip: it opens that town's trade screen, so `a === b` runs only
    happen if you call `beginTownRun` directly.) The "Entering The Turning Wilds" banner
    fires once `A.x >= x0 + 8`. With `?tex=0` (no ground hook) the ground colour
    falls back to the old party-position lerp; props still mix. `Scenery.reset()`
    drops every chunk so they rebuild with the new biomes, `startRun()` builds a fresh
    course. After `RUN_FIGHTS` (3) finished encounters `finishEncounter` goes to
    the `"arrive"` phase ("Welcome to <town>!"), then `endRun()` saves the town
    (`localStorage` `chibi-crawl-town`) and reopens the map with the pin hopping
    from the old town to the new one. **Plunder counts as an encounter** (the
    foes steal and leave, so the trip carries on). The party level / wins persist across trips within
    a session; the run chip reads "Encounter n/3 · to <town>". The ≡ in a run goes
    to the Fantasia menu, not back to the map (no abort-trip button yet).
    Headless: `g.beginTownRun("oakhaven")`, then `g.step(1/30)` until
    `g.mode === "map"`.
  - **Sir Fish trading (M1 economy + M2 danger are built; M3 art is not).**
    The game is a cargo-trading game starring **Sir Fish**, a knighted fish
    who is never without his bowl. He is the map marker (`SIR_FISH_ICON`, SVG,
    facing left) and rides his **wagon** (`Wagon`, primitives built with the
    unit `Builder`, so outlined toon; his bowl is a glass sphere on the seat,
    the bed's crates show the cargo by home town) trailing the party by
    `WAGON_GAP`. Design (user-confirmed): he carries each town's signature item
    (`TOWNS[].item`: Blossom Honey, Meadow Cheese, Maple Syrup, Frostberry Jam
    — placeholder names) to the other towns; hired guards protect the cargo;
    Sir Fish can neither fight nor be hurt.
    - **Economy (M1).** `TownScreen` (the sell/buy/hire overlay: `ITEM_COST` 20
      at home, wagon capacity 6 to start (`g.cargoCap()`, upgradable below), `START_COINS` 200) opens by tapping the
      town Sir Fish is in and **auto-opens on arrival** after the pin hops over;
      resale is `ITEM_COST * SELL_MULT[ringDist]` (1 town away x1.9 = 38, 2
      away x3.2 = 64, a town never buys its own item): "towns away" is the ring
      distance on the 4-town wheel (`TOWNS` order). The map shows "cargo worth
      N" under every other town (`WorldMap.updateChip`). Money, cargo and the
      hired guards live on `g.coins` / `g.cargo` / `g.guards` and persist in
      `localStorage` `chibi-crawl-save` (`persist()`, on every trade, loss and
      at the end of a run); kills still drop a few coins.
    - **Guards (M2).** Hired in any town for `HIRE_COST` (Knight 50, Cleric 60,
      Mage 100), one of each kind; **you start with none** and 200 coins.
      `startRun` spawns only `guardDefs()`; the status panel is rebuilt
      (`Hud.buildPanel`) for whoever is hired, with a hint card when nobody is.
      Foes only ever target guards (`opponents()`), so "guards first" is free.
      **A guard still down when the fight ends is permanently kicked**
      (`kickFallen`: a Blessing mid-fight can still rescue one) and removed from
      the save. Party level/wins are still per-session, and apply to whoever is
      in the party.
    - **Plunder (M2).** When no guard is alive in a fight (or there never were
      any: the very first battle tick) `beginPlunder` runs instead of the old
      "nap": every surviving foe becomes a thief (`Unit.plunder`, driven by
      `stepPlunder`: wait its turn, sprint to the wagon at `THIEF_SPEED`, grab
      **exactly one** item via `Game.stealOne` (random, weighted by count),
      then flee with the item's emoji overhead and vanish). Thieves are never
      fought or caught. An empty wagon just means "empty!". `endPlunder` ends
      the encounter with a "N items stolen!" banner. The fight camera now
      frames the wagon too (`partyPts(true)`), and handles an empty party.
    - **Travel is neighbours only** (`WorldMap.pick`; the dotted roads only link
      neighbouring towns, and `ringDist(a, b) !== 1` is refused with a hint
      naming the route, `WorldMap.refuse`). It used to allow any town, which made
      opposite-corner trips (x2.6 resale) strictly better than next-door ones
      (x1.9) for the same 3 encounters. Now the 2-towns-away bonus is earned by
      carrying cargo *through* a town without selling it. The map dims far towns
      and tags them "(2 hops)". **Idea for later (the user wants to try it):** a
      harder, riskier diagonal route straight across the Wilds, with more
      encounters and/or tougher foes to justify the bigger payout.
    - **Balance (tuned with data).** `experiments/chibi-balance/harness.js` plays
      bot trips through the real game (real combat, thieves and `TownScreen`
      actions) and reports loss rates and profit; usage is in its header. All
      combat knobs live in the mutable `TUNE` object (`g.tune`), the economy in
      `g.econ`; the harness sweeps them without recompiling. Method notes: measure
      *fixed-party, full-wagon* risk (`risk()`, state restored after every trip,
      rotating round the ring so every biome pair counts), NOT bot bankroll runs,
      which fall into poverty traps that hide the real odds; and capture the
      baseline once per page (`window.__balBase`) so an experiment can't be
      mistaken for it. Findings that drove the numbers: (1) the shipped combat
      was risk-free: Knight + Cleric lost nothing in 60 trips and the party level
      grew without bound while foes barely scaled, so foes now scale with it
      (`perLevel` = `LEVEL_BONUS`; risk stays flat from level 1 to 30, but would be
      zero at level 30 without it); (2) survival is a cliff, because the Mage is
      worth more than the other two together (Knight + Cleric at x2 foe strength
      loses both guards almost every trip, the full party loses ~0.16), so the
      Mage costs 100 and a WIDE pack spread (2-7) softens the cliff; (3) the old
      x2.6 two-towns-away price was a trap (carrying through a town netted 32/trip
      vs 86 for selling at every hop), x3.2 makes it a ~+20% gamble; (4) the first
      trip was a dead end (one Knight dies every time), hence 200 starting coins
      and cheaper Knight/Cleric so a new player can afford both; (5) bandits are
      drawn to a loaded wagon (`loadPack`/`loadStat`: an empty wagon halves
      packs and cuts stats ~40%), which makes cargo size the player's risk dial.
      Shipped results (24 trips, rotating routes): Knight + Cleric + 4 items
      loses nothing, net +103/trip; Knight + Cleric + 6 items loses a guard 71%
      of the time, net -109; full party + 6 items loses a guard 21% (plunder 17%),
      net +67 (+70 over 90 trips); a lone Knight dies every trip. Still open: the
      cliff between 4 and 6 items for a two-guard party is steep.
    - **Coin sinks (upgrades).** Once the guards are hired, coins buy two things
      in the town screen's Upgrades section that pull opposite ways: a **bigger
      wagon** (`WAGON_SLOTS` 6/8/10/12, `WAGON_COST` 150/300/500: more profit per
      trip, but a fuller wagon draws bigger packs) and **guard training**
      (`TRAIN_COST` 100/200/350, `TUNE.trainBonus` +30% HP and attack per tier to
      every guard, via `heroMult`, so the safety to carry more). Tiers live on
      `g.wagonTier` / `g.trainTier`, persist in the save (`wagon`, `train`), and
      `g.cargoCap()` replaces the old fixed capacity everywhere (the wagon's crate
      pool is sized for 12 and stacks in two layers). Bandit danger is now measured
      against the STARTING wagon (`BASE_CARGO` = 6) and saturates at
      `TUNE.loadMax` (1.67 = a 10-item load): without that cap the 12-slot wagon
      netted LESS than the 10-slot one even with full training. Measured
      (rotating routes, full party, full wagon, ~30 trips per row): starting
      wagon net ~70/trip with a 19% chance of losing a guard (90 trips); 8 slots
      + tier 1 ~131; 10 + tier 2 ~161; **12 + tier 3 ~267 with almost no losses**.
      Skipping the training is the trap: 8 items with no training netted -116,
      12 items -438. Total sink cost is 1,600 coins (about 15-20 trips), so the
      sinks run dry; more tiers (or gear per guard) would extend them. Training
      alone (6 items, tier 3) makes trips risk-free again, which is why the
      wagon is the real payoff.
    - **First-run tips (`Tips`, `TIP_TEXT`).** Sir Fish explains things once,
      when they matter, in a speech card with his bowl as the avatar (not a forced
      walkthrough). Seen ids persist in `localStorage` `chibi-crawl-tips`. Toasts
      (`g.tips.show(id, html, {auto, buttons})`, one at a time, queued; a fresh
      auto-dismissing event tip replaces an older one; `skipAuto()` clears them
      when the town screen opens so they never cover it): `map` (how to start,
      with a pulsing ring on the current town until its trade screen has been
      opened once), `run` (guards fight alone, foes hit them first, thieves take
      one item each), `plunder` (items gone: hire more or carry less), `quit` (a
      fallen guard is gone for good). `noguards` is a one-time confirm (Hire
      first / Go anyway) when leaving with cargo and no guards. Inline tips
      inside `TownScreen` (`town`, `upgrades`, `hop2`; at most two per visit)
      count as read when the visit ends or on their x. The map's `?` button
      resets and replays everything; `?tips=0` disables all tips without using
      them up (`mark()` is a no-op then), `?tips=reset` forgets what was seen.
      Test gotcha: the 2-town hop animation runs on `requestAnimationFrame`, so
      in a hidden browser pane the trade screen never auto-opens on arrival; call
      `g.openTown()` yourself in headless runs.
    - **World-map art pass (done; the first art pass).** The map's code-drawn
      houses, trees and pin are replaced by hand-painted Meshy 2D sprites
      (`src/chibi-crawl/map/*.webp`, ~243 KB: Sir Fish, one village per town,
      one tree per biome; provenance and prompts in the art README, source
      script `experiments/chibi-level-art/mapart.py`). `loadMapArt()` loads them
      with the props; it is all-or-nothing (`MAP_ART`), so any failure, or
      `?art=0`, keeps the original vector map (the vector helpers are still the
      fallback, so don't delete them). The lands also get the 3D scene's ground
      textures multiplied over their flat colours (`landTexture`, SVG patterns).
      The painted villages are big, so with art on Sir Fish stands beside his town
      towards the map edge (`pinSpot`) instead of above it. The tip card's avatar
      uses the same painted Sir Fish. Labels, trails, the Wilds ribbon and every
      hit area are unchanged. The painted Sir Fish is also the reference for the
      later 3D art pass.
    - **Hero art pass (done; the second art pass).** The Knight, Mage and
      Cleric are Meshy-generated, auto-rigged characters (`src/chibi-crawl/heroes/
      {knight,mage,cleric}.glb`, ~500 KB each: 10.3k tris, 24 bones, one 512px
      base-colour JPEG; provenance, prompts and task ids in
      `experiments/chibi-hero-art/README.md`, bake script `bake_hero.py`). They are
      loaded with the props by `loadHeroArt()` (GLTFLoader + the vendored
      `vendor/jsm/utils/SkeletonUtils.js`, r160); all-or-nothing, so any failure,
      or `?heroes=0`, keeps the primitive heroes (`buildHuman`, don't delete it).
      **No clips are used: the game's pose vector drives the bones.**
      `buildMeshyHero` gives the unit the same limb interface as the primitive rig
      (virtual `armL/armR/legL/legR/head` groups that `applyPose` rotates as
      always) and `R.sync()` turns those rotations into bone rotations, so every
      attack, cast, cheer and KO animation works unchanged. Meshy's bone axes are
      arbitrary and the rest pose is a T, so each delta is a rotation in the
      character's frame conjugated by the parent's rest orientation
      (`q = Pw^-1 * D * Pw * q0`) and the arms get a fixed hang
      (`HERO_ARM_HANG`) on top; the game's `armR/legR` (+x) are the model's *Left*
      bones. Weapons (sword, shield, both staffs and their glows) are still
      primitives, parented to pivots that follow the hand bones each frame. Look:
      a `MeshToonMaterial` on the baked texture (in `u.toons`, so hit-flash
      works) plus an inverted-hull outline, which for a skinned mesh is a second
      `SkinnedMesh` on the same skeleton whose `onBeforeCompile` pushes vertices
      out along their skinned normals. Gotchas: the concept art must be T-pose
      with empty hands and no cape/weapon (weapons and cloth rig badly); geometry
      is shared by every `SkeletonUtils.clone`, so `Unit.dispose` frees only the
      per-unit materials and the skeleton's bone texture (a leak check over six
      trips holds textures flat); robes get 0.7x leg swing (`legK`) so the skirt
      doesn't stretch; frustum culling is off on the skinned meshes (their bounds
      are the bind pose). There are no eyes to blink (the face is painted).
      **Enemy art pass, step one: the slimes** (`src/chibi-crawl/foes/slime.glb`,
      one 5k-tri, 187 KB model behind all five: plain, Petal, Pumpkin, Ice and the
      King; `loadFoeArt()`, `addMeshySlimeBody`, `?foeart=0` falls back). It is a
      *static* mesh: squash/hop/lean/KO are already transforms on `body`. Its baked
      texture is neutral near-white shading plus a painted face, so the slime's
      colour multiplies in as its real hue; the biome accessories (daisy, stem, ice
      crystals, crown) are the old primitives nudged down onto the lower Meshy
      dome (pumpkin = the same mesh squashed, ice = lightened, not transparent).
      Shrooms and bats are still primitives, so mixed fights mix styles for now.
      The recipe for non-humanoids is NOT the hero one: single-image smart topology
      makes a flat sticker; use a multi-view concept (`--generate-multi-view`) +
      `multi-image-to-3d`, put NO outline in the prompt (it projects as dark
      smears), then weld + decimate + re-bake the texture in Blender
      (`decimate_blender.py`: Meshy's export is unwelded triangle soup, and any
      topology-based UV tool shatters it until it is welded) and pack with
      `bake_static.py --neutral`. Full notes and task ids in
      `experiments/chibi-hero-art/README.md`.
      **Next art passes:** shrooms and bats (rig contract per kind: slimes are done as
      static meshes; shrooms need legs; bats need wing parts), Sir Fish + wagon in 3D, and
      possibly Meshy-made weapons.
    - **M3 (partly built).** Sir Fish + wagon in 3D (generate him without the bowl
      and build the bowl as a glass sphere around him — transparent glass
      confuses image-to-3D; the current fish is a primitive blob) and
      biome-themed foe art; the heroes are done (above). The concept photo is in
      `experiments/chibi-level-art/ref/`.
  - **Biome foes.** Each biome sends its own three foes (`BIOME_FOES`, index =
    `BIOMES` index; `FOE_DEFS` built by `foeVariant`): the three body rigs
    (slime / shroom / bat) re-skinned with colours and accessories drawn in
    `buildSlime` / `buildShroom` / `buildBat` (`def.skin` picks the look;
    `def.kind` stays the base body so rigs, poses and AI are untouched). **Meadow**
    is the baseline (Slime, Shroom, Bat). **Blossom** is quick and fragile: Petal
    Slime (flower on top; `healer: true`, so it heals the most-hurt foe like the
    Cleric does), Bloom Shroom, Bumblebee. **Autumn** hits hard: Pumpkin Slime
    (`pop: true`: `pumpkinPop` bursts on death and hurts guards within 2.6),
    Acorn Shroom, Crow. **Frost** is bulky and slow: Ice Slime, Frost Cap,
    Snow Bat. Each foe in an encounter picks its biome with `pickBiome(arena.x)`,
    the same blend that mixes the scenery, so the middle fight of a trip is a
    mix of both biomes' foes. `beginTownRun` re-spawns encounter 1 once the
    biome plan exists (`startRun` spawns it first). The `king` boss still keys
    off `arena.idx % 5` and so never appears in a 3-encounter trip. These are
    primitive re-skins on purpose: the enemy art pass will replace them.
    `g.foeDefs` is exposed for headless tests (`g.addUnit(g.foeDefs.crow,
    "foe", 0)` etc.).
  - **Grass clumps** (`grass_a/b/c` in `props.json`) come from Meshy *smart
    topology* (`meshy-t2.5`, via the image route — t2/t2.5 can't go through
    text-to-3d refine) at ~2.9k tris, baked down to 243 / 150 / 110 (`grass_a`
    is 30 closed blobs and can't decimate below ~8 tris each, so `GRASS_PICK`
    draws it half as often). The hero path is deliberately **overgrown**: they
    are not individual meshes — `Scenery.buildGrass` scatters up to ~390 per chunk (a
    verge of `GRASS_VERGE` clumps hugging both road edges with a pow(rng, 2.4)
    falloff, `GRASS_PATCHES` looser patches, a few loners; own rng stream;
    arenas stay clear via the same box test props use) and merges them into one
    mesh per chunk, so density costs **triangles, not draw calls**: ~240–290k
    tris in view in a headless iso shot, so touch screens get `GRASS_DENSITY`
    0.5 (override with `?grass=N`, e.g. `?grass=1` / `?grass=0`). If perf bites,
    lower those constants first. See
    `experiments/chibi-level-art/README.md`.
  - **Ground / road / arena textures** are stylised **ambientCG (CC0) 1K maps**
    (the 6th exception to no-external-assets), shipped as small JPGs in
    `src/chibi-crawl/tex/` and loaded with the props (`loadPhoto`; any failure,
    or `?tex=0`, falls back to the old procedural canvas textures, which are still
    there). `experiments/chibi-level-art/tex.py` makes them from the originals
    (kept untracked in `tex-src/`): the three grasses become low-contrast
    *greyscale* centred at ~0.9 so the biome tint (the ground material colour)
    still multiplies cleanly, and the road and sand are re-coloured into the
    game's cream/tan palette. The ground (`Scenery.blendGround`, an
    `onBeforeCompile` hook) mixes the three grasses at unrelated world scales
    (8 / 11 / 6.5 units per tile) by low-frequency world-space noise — a single
    photographic repeat is visible, the old procedural one only hid it by being
    nearly flat — and lifts the result ×1.14 so highlights survive 8-bit. The road
    ribbon keeps its soft edges as a canvas `alphaMap` on the photo, and the
    arena decal is `drawArena(c, w, sand)` (tiled sand under the same ring and
    stones, 1024²). All filtering in `tex.py` wraps, so seamless in = seamless out.
  - **Not done yet** (obvious next steps): audio, player agency (formation
    drag, targeting), loot/gear, more heroes/foes, proper boss intro, a
    colour-blind-safe damage palette.
- **Tiny Haulers** (`src/tiny-haulers.js` + `src/tiny-haulers/sim.js`) — a
  cosy logistics sim on three.js, formerly the **Featured marquee on menu page 1**
  (now Paper Airplane's; its plain button is on page 5). An experiment in whether *managing* a fleet
  is more fun than driving: you never steer. Two small towns joined by a country
  highway — **Maplewood** (3x3 grid, brick cottages, autumn maples, **all-way
  stop signs**) and **Seabright** (back street + curved shore road, pastel beach
  houses, palms, the sea, **traffic lights**). Pick routes off a job board and
  assign them to trucks; drivers do the rest.
  - **Split for testing.** `sim.js` is pure logic (UMD: `window.TinyHaulersSim`
    in the browser, `module.exports` under Node) — road graph, traffic, jobs,
    economy, save/load. `test/tiny-haulers.test.js` drives it with
    `node --test test/` (~0.6s, 15 tests: routing/connectivity, conflict
    geometry, job generation, pay curve, a truck completing a job, queueing,
    buying, signals, a 15-minute traffic soak asserting no collisions and no
    gridlock, and a mid-job save/load round trip). Run it after touching sim.js.
    The renderer file is view + DOM HUD + title + slots only.
  - **Roads.** Nodes + undirected edges (`mapSpec`); each edge has one lane per
    direction keyed `"a>b"`, right-hand traffic, lanes inset from nodes. Crossing
    a node is a **move**: a quadratic curve from the incoming lane's end to the
    outgoing lane's start. Move **conflicts are computed from the curves'
    geometry** (polylines closer than 1.0, or the same exit lane), so any
    layout gets correct crossing rules for free. The map is a shared singleton
    (`getMap`); `World` resets its per-tick traffic state, so only one World may
    be live at a time (the title screen's demo world is discarded on New/Load).
  - **Traffic.** IDM car-following (`lookAhead` walks the route through lanes
    and moves for the nearest vehicle / un-granted stop line / curb target).
    Controlled nodes (degree >= 3) need a **grant**: given only when no
    *reserved* vehicle's move conflicts and the exit lane has room (no blocking
    the box). Stop signs: full stop, then first-come-first-served among
    conflicting waiters (FIFO is waived after 6s so nothing deadlocks). Lights:
    two axes, green/yellow/all-red, **actuated** — a green with nobody coming
    ends early when someone waits at red. Drivers **re-plan at every lane**
    with congestion-weighted costs (`laneCost`), so they route around queues.
    Parking is off-lane at the curb; pulling out waits for a safe gap
    (`tryDepart`). Emotes are sim events: honk when stuck behind someone, wave
    at stop signs, "!" on hard braking, "…" waiting to merge.
  - **Vehicle budget.** 8 ambient cars (3 per town + 2 that travel between
    them) plus 1–5 trucks — kept small on purpose, with towns sized so three
    cars in one feels busy.
  - **Economy.** Board of 5 jobs (`genJob`): one producer's goods (Maplewood:
    bread/lumber/honey; Seabright: fish/ice cream/taffy) to 1–4 consumer stops
    in the same or the other town, ordered greedily. Pay grows faster than
    linearly with stops, plus distance and a cross-town bonus (`jobPay`), paid
    per stop; an **on-time bonus** (30%) needs the route done inside its
    deadline, **measured from pickup** (so a busy or distant truck isn't
    punished). A greedy bot is on time ~60% — traffic is what decides it. Busy
    trucks queue up to 2 jobs. Trucks cost 400/650/900/1250 (max 5), $20/day
    upkeep, fuel per unit driven; a day is 180s (6am–10pm clock).
  - **Saves.** Three `localStorage` slots (`tiny-haulers-slot-1..3`), each a
    `World.serialize()` blob with a `summary` for the slot cards. Trucks resume
    from the curb where they were (mid-job included); ambient cars respawn.
    Title screen: New / Continue (latest slot) / Load / Fantasia menu; in game:
    💾 and ☰ (Resume / Save / Load / Title / Fantasia menu).
  - **Art: Meshy** (another exception to no-external-assets): 24 models in
    `src/tiny-haulers/models/` made as concept image → smart-topology
    image-to-3D → 512px WebP + quantized GLB; pipeline, prompts, task ids and
    credits in `experiments/tiny-haulers-art/README.md`. Vehicles were generated
    **white** and `tintMaterial` recolours only near-white unsaturated texels,
    so each truck/car keeps its colour; materials are swapped for the shared
    toon ramp; trees are InstancedMeshes. Every model is optional (primitive
    fallbacks remain; `?art=0` forces them). `marquee.webp` is the tinted truck
    rendered by `experiments/tiny-haulers-art/marquee.html`.
  - **Headless.** `window.tinyHaulersGame.game` is the `Game`; `.world` the
    sim (`step(dt)`, `acceptJob`, `buyTruck`, `serialize`). SwiftShader runs at
    a few fps, so snap the camera before screenshots
    (`g.cam.x = g.cam.tx; g.cam.z = g.cam.tz; g.cam.zoom = g.cam.tzoom`).
    `destroy()` takes no arguments.
- **Hollow Moon** (`src/hollow-moon.js`) — an artistic **one-fight ARPG** on
  three.js (DOM HUD, three imported on demand), last button on menu page 5. A
  moonlit hilltop of tall wind-blown grass, a lone duelist, one boss ("The
  Antlered Vigil"), and nothing else — the scope is the duel. Built in a
  one-hour sprint, so it is a compact single file.
  - **Controls.** The bottom-left half of the screen is the movement zone: a
    drag there spawns a **floating joystick** at the touch point (the base
    trails the thumb past its radius). Bottom-right: a big circular **attack**
    button (3-hit combo, taps are buffered) and a smaller **skill** button
    (Moonstep: an invulnerable dash-slash on a `HERO.dashCd` cooldown shown as
    a conic sweep). Keys: WASD/arrows, J/Space/Z attack, K/Shift/X skill. The
    camera never rotates, so stick directions are screen directions. Attacks
    auto-face the boss inside 8.5 units (soft lock).
  - **The grass is the UI.** One `InstancedBufferGeometry` draw call (110k
    blades desktop / 46k touch, `?hmgrass=N`) with a custom shader: layered
    wind gusts, blades pushed aside by `uPush` (hero, boss, a transient), a
    128x128 **cut map** (`cut`/`cutArc` write `cutF`, `regrow` restores it;
    slashes mow arcs, the slam flattens a disc, the charge parts a lane), and
    **every boss telegraph is painted into the blade tips** by the shared
    `TELE_GLSL` (`uCirc[8]`, cone, line, ring) — ground decals would be hidden
    by the grass. Grid coords are world coords; `hill(x,z)` is the dome.
  - **Boss** (`updBoss`, a state machine; `bossSet(state)` is the only way to
    change state): **sweep** (cone telegraph; twice in phase 2), **leap** (a
    tracked circle, a slam, then an expanding **shockwave ring** you dash
    through), **charge** (line telegraph, then a rush), and at half health a
    **roar** into phase 2 (wind and moon turn, shorter cooldowns, **moonfall**
    beam strikes). Hits build **posture** (the thin bar under the Souls-style
    boss bar with its delayed damage ghost); full posture = a stagger window
    with x1.5 damage. Dashing *through* a hit is a **perfect dodge**: slow-mo,
    cooldown refund, +8 life and 4.5s of x1.6 empowered hits. Feel comes from hit-stop
    (`hitstop`), slow-mo (`slow`), a trauma shake, sparks, clippings and
    synthesised WebAudio (`Sfx`).
  - **Art is Meshy** (another exception to no-external-assets): the hero and
    boss are text-to-3D, auto-rigged GLBs in `src/hollow-moon/` (`hero.glb`,
    `foe.glb`, ~1.6 MB each) plus one tiny animation-only GLB per clip
    (`hero-slash1.glb`, `foe-leap.glb`, ...; only quaternion tracks are kept,
    so clips never move the root — all motion is code). Clips are timed to the
    code's attack timings with `play(name, {dur})`, never the reverse.
    Weapons (moon blade, scythe), the antlers and eyes are glowing primitives
    that follow the hand/head bones. Any missing file, or `?art=0`, falls back
    to primitive capsules. Pipeline, prompts and task ids:
    `experiments/hollow-moon-art/README.md` (`bake.py` strips Meshy's GLBs).
  - **Look.** `EffectComposer` bloom (`?hmbloom=0` off) over HDR-coloured
    emitters; a shader sky with a giant low moon; `rage` (phase 2) blends sky,
    moon, light and grass toward blood-red. Touch devices get the low tier
    (no AA, pixel ratio <= 1.25, fewer blades); `?hmq=low|high` forces one.
  - **Headless.** `window.hollowMoonGame.game` is the `Game`; set
    `g.paused = true` and drive `g.step(1/30)` then `g.render(0.03)`;
    `g.snapCam = true` snaps the camera; `g.begin()` starts the intro,
    `g.bossSet("leap")` stages an attack. `destroy()` takes no arguments.
- **Riffle & Raid** (formerly **Hall of Blows**; the files and ids keep the old `hallway-combat` /
  `hallwaycombat` names, and so does the `hall-of-blows-best` storage key so existing bests survive the
  rename) (`src/hallway-combat.js` + `src/hallway-combat/{sim,ragdoll}.js`) — **step one** of a
  diorama-style action RPG, in the Action & RPG shelf. Deliberately the minimum viable loop: a knight
  (Sir Cleave) walks down a torch-lit hallway, an orc **fades in** far down the corridor, the two close to
  melee reach, and they trade **in-place swings on their own timers** with floating damage numbers; the knight is
  overpowered, and when the orc falls it is **hurled backward, ragdolls, bursts into its individual meshes and
  each piece poofs into gold and magic dust** (below); then he walks on and it repeats. No gap-closing or dashing by attacks, ever:
  a swing only starts when the target is inside `range` (walking is the only thing that closes distance).
  - **Split for testing.** `sim.js` is pure logic (UMD: `window.HallwayCombatSim` / `module.exports`;
    `test/hallway-combat.test.js`, 8 tests: loop repeats, knight never near death, orc still lands hits, swings
    only in range, dead orc never hits, `death` carries `x`/`dir`/`dmg`, a killed orc is gone at once and the
    beat lasts `dyingTime`, determinism). `World.step(dt)` at a fixed 1/60, phases
    `walk -> fight -> dying -> walk`, `drainEvents()` (`spawn`/`engage`/`swing`/`hit`/`heal`/`death`/`resume`)
    for the view; `death` carries `{x, dir, dmg}` so the view knows where and how hard to throw the pieces, and a
    killed orc has `alpha = 0` at once (the old topple/fade is gone; the sim only holds `dyingTime` 1.3s while
    the pieces fly, then `walk` resumes). **`CONFIG` is the one place to tune** (knight 100 hp, 14-22 dmg, 0.8s swings; orc 80 hp, 5-11
    dmg, 1.5s swings; no heal on kills: Sir Fish's rescue, below, is the knight's only healing). The test asserts the knight's hp stays > 40, so if you
    toughen the orc, rerun it. The knight never moves in x: the sim scrolls the hallway (`scroll`) and walks the
    standing orc toward him.
  - **View** (three.js, imported on demand like Slopeman; DOM HUD: orc count + best in `localStorage`
    `hall-of-blows-best`, health bars projected over heads, floating numbers = CSS-animated divs). The diorama is
    a **cutaway slab**: thick stone floor with a brick front edge, back wall, no ceiling and no front wall, on a
    dark tabletop under a camera yawed `CAM_AZIMUTH_DEG` (42) degrees so the corridor runs diagonally and recedes to the right. Floor/wall textures are canvas
    drawn (running-bond blocks + a red runner) and scrolled via `texture.offset`; pillars, torches, banners and
    ceiling beams are 8 recycled props wrapped with `world.scroll`. Torch glow is a flat additive plane on the
    wall, **not a billboard sprite** (a sprite slices into the wall at the camera angle and leaves a hard
    diagonal edge). The camera frames a fixed width of hallway (so the orc's fade-in spot is on screen) and
    tilts up to 26 degrees on a portrait phone.
  - **Placeholder art, built to be swapped for Kenney models.** `buildKnight()` / `buildOrc()` are boxes,
    spheres and cones behind one rig interface: `root`, `body` (pivot at the feet), `legs[2]`, `armW` (the
    weapon arm, with the weapon parented to it), `armO`, `head`, `mats[]`. **`pose()` only touches those
    pivots** (walk cycle, a three-part swing: raise, strike, recover, body lean, hit flash/recoil), so a
    real model with the same handful of pivots drops in without touching the animation or the sim. Local frame:
    +x is facing, +y up; the orc is yawed pi to face -x, which is why its weapon arm sits on local -z (so it
    ends up on the camera's side and the swing reads). Fading uses per-rig material `opacity`
    (`setRigAlpha`, `transparent` only while < 1).
  - **The explosive ragdoll** (`ragdoll.js`, pure: UMD `window.HallwayCombatRagdoll` / `module.exports`,
    `test/hallway-combat-ragdoll.test.js`, 11 tests). A **hand-rolled integrator, no physics engine**: the rigid-body
    physics runs in the (x, y) fight plane and `z` is just a drift reflected off the slab's edges (that is the
    2.5D). Bodies are boxes with four floor-contact corners (sequential-impulse contacts with friction and
    restitution); parts are joined by **pin joints** (Box2D-lite 2x2 solve, Baumgarte bias, no angle limits, so
    limbs flop). Timeline: `launch` (every part gets the rigid velocity of a throw about the core: backward,
    up, a backflip) -> `burst` after `fuse` 0.62s **or the instant the core hits the floor** -> every joint
    breaks and each part is replaced by its `children` (one chunk per mesh, ~40 from the orc), kicked radially
    (small pieces fly farther; the blast keeps only `burstKeep` 0.5 of the flight's momentum and
    `burstBack` 0.4 of its pull toward the fight, or everything lands on the knight or off the right edge) ->
    a chunk that has landed lingers 0.08-0.5s, pops (scale overshoot, then to 0) and emits `poof`
    (anything that never lands is popped after `maxLife` 2.4s, so nothing lingers). Events: `burst`, `split`,
    `land`, `poof`, `done` (with the group's gold). `step(dt, shiftX)` takes the hallway scroll so debris rides
    the floor when the knight walks on. Gold per chunk = `ceil(size * goldPerSize)` (none under `goldMinSize`),
    ~100 per orc. Tuned with a throwaway sweep (burst x, landing-x percentiles over 40 seeds): launch speed
    the throw is `LAUNCH_TOTAL` 8.7 at `LAUNCH_ANGLE_DEG` 20 (flat and far; it used to be a ~70 degree lob, vx 3.4 / vy 8) + `burstPower` 2-5, which puts the burst low (y~0.3-0.7, usually on the core's first landing) at x~3.5-4.7 and pieces between ~2.3 and `xMax` 6.6; the whole world runs at `GAME_SPEED` 1.5 (one multiplier on the scaled dt in `tick`, so sim, ragdoll, tow and fx all speed up together while hit-stop/shake stay real time);
    the visible hallway is about x -7.4..7.6 (the 42-degree yaw foreshortens x by cos 42).
  - **How the view wires it** (`blowUpOrc`, `handleRagdollEvents`, `syncGibs` in `hallway-combat.js`). On the
    `death` event `rigParts()` gathers everything under `body` that isn't a limb into one `core` group, every
    part is `scene.attach()`ed out of the rig (keeps the world transform), `measure()` takes its Box3 / origin /
    world quaternion / scale, and each part becomes one body (box = bounds x `SHAPE_FIT` 0.82) whose
    `children` are its meshes. The pose is `Rz(ang) * Rx(tilt) * Ry(yaw) * q0` with the mesh origin offset
    rotated by the same, so a body can be driven from physics with no knowledge of how the rig was built; at
    `split` the meshes are `attach`ed to the scene, at `poof` each is removed and its geometry disposed, and at
    `done` the rig's shared materials are disposed. A **fresh orc rig** (`buildOrc()`) replaces the dead one at once
    (the old materials now belong to the pieces). Feel: 85ms hit-stop on the kill, slow-mo (x0.42 easing back
    over 0.5s), a second hit-stop + camera shake + white flash + fight-light kick + sparks at the burst, a white-hot
    emissive on the parts that fades, one `InstancedMesh` of blob shadows for every piece (shrinking with height),
    and per-poof glow sprite, 5-19 magic-dust motes and up to 4 hopping gold coins (`fx` list, capped at
    `MAX_FX`). Gold is counted in the HUD (`hc-gold`, pops on every addition) with a "+N gold" float when the
    shower ends. `prefers-reduced-motion` (`this.calm`) drops hit-stop, slow-mo, shake and the flash. The logic
    was split out of `frame()` so headless runs can drive it: `g.tick(dt)` (all logic, hit-stop/slow-mo applied)
    then `g.render()`. Soak-tested over 18 kills: scene children, geometries and textures stay flat.
  - **The Ghost Skeleton** (second enemy, same slot). Each spawn rolls a monster `kind` from
    `CONFIG.enemyMix` (`[["orc",1],["skeleton",1]]`; the opponent is still `world.orc` and events still say
    `"orc"`, but `spawn`/`hit`/`death` events and the fighter carry `kind`). `CONFIG.skeleton`: 55 hp, 4-9 dmg,
    1.2s swings, so frailer/quicker than the orc but about the same damage per second; the "knight never near
    death" test covers a skeleton-only mix too. **Art is Meshy** (another exception to no-external-assets):
    six text-to-3D bone pieces baked by `experiments/ghost-skeleton-art/bake.py` into one
    `src/hallway-combat/skeleton/bones.glb` (README there has prompts, task ids, 120 credits, gotchas). The bake
    cuts every piece into k-means **chunks** because the burst splits per mesh: ~42 meshes means ~42 flying
    bones. `buildSkeleton()` parents them to the standard rig pivots (layout constants `SK_*` mirror the bake's),
    so `pose()`, the ragdoll and the HUD are untouched. `ghostMat` is translucent teal-white with a fresnel rim
    (`onBeforeCompile`), still on the `mats[]` contract (`baseEmissive` for the flash, `baseOpacity` so
    `setRigAlpha` can fade it without going solid). The rig is built at the `spawn` event
    (`setEnemyKind` swaps it, and retitles/recolours the bar); `blowUpOrc` builds the replacement of the same
    kind. A ghost's pieces poof into **soul-light** instead of warm dust: cool motes that rise (negative
    gravity), teal sparks and glow; gold still drops (the economy is unchanged). The GLB is optional and loaded
    on demand (`ensureBones`, GLTFLoader via the page's import map): if it fails, or with `?foe=orc`, the mix
    falls back to orcs only; `?foe=skeleton` forces ghosts (handy for screenshots).
  - **Sir Fish and his tow** (`src/hallway-combat/tow.js`, pure: UMD `window.HallwayCombatTow` /
    `module.exports`, `test/hallway-combat-tow.test.js`, 7 tests). A goldfish in a glass bowl sits on a tall thin rod
    on a wheeled cart (`buildCart`), towed by a ~six-foot metal chain clipped to a hook on Sir Cleave's belt
    (`knightRig.hook`, back-wall side). **Sizing:** Sir Cleave is ~2.2 units tall without his plume, call that six
    feet, so one foot is `FT` = 0.37 units and the chain is `6 * FT` = 2.2 units, 14 segments. **The sim runs in the
    floor frame**: the knight never moves in x (the hallway scrolls), so the view feeds `knight.x + scroll + hookOff`
    and draws everything at `x - scroll`; `stepTow()` runs inside the 1/60 loop in `tick` (so hit-stop and slow-mo
    freeze/slow it with everything else) and `measureHook()` (after `pose()`) reads the hook's real world position for
    the next steps and the first drawn link. The chain is position-based dynamics (predict, 7 constraint passes x 4
    substeps) with gravity, floor drag, and a push-out from the cart's chassis box; link 0 is the kinematic hook, the
    last point is the hitch ring on the tongue. The cart is one heavy particle (mass 28 links) with rolling
    resistance (so when the knight stops to fight it coasts ~0.6 units and settles with the chain draped, never
    reaching him), a weak lane spring toward `laneZ` -1.05 (beside the knight, on the back-wall side, clear of the
    pillars and of the orc) and caster-style steering (the tongue swings to face the way it is being dragged).
    Chain links are one `InstancedMesh` of oval tori, alternate links turned a quarter; wheels roll off
    `cart.wheel`.
    **Sir Fish cannot fall, by construction, not tuning:** the cart has no pitch/roll degrees of freedom and is
    pinned to the floor (the hitch's y is reset every constraint pass, so the chain's vertical pull is discarded and
    nothing can lift or flip it); the only thing that leans is the rod, a cosmetic damped spring pushed by the cart's
    acceleration and **hard-clamped to `swayMax` 0.1 rad (~5.7 degrees)** in any direction; the bowl is rigidly on
    the mast; a teleported anchor (`resetDist`) re-lays the tow instead of dragging the cart across the map and NaN
    input is ignored. The test throws 4,000 random yanks (up into the rafters, backwards, sideways), a 10,000-unit
    teleport and NaN/Infinity at it and asserts the hitch height, finiteness and the lean cap. Keep it that way: any
    new force goes in as horizontal-only or as sway, never as a cart rotation. The fish orbits and sloshes against the
    cart's lurches; the plaque ("SIR FISH", `.hc-plate`, projected over the bowl and clamped to the screen edge) is
    its own nameplate with no health bar (he is never a target). **The rescue** (`stepRescue` in sim.js, `rescueAt` / `rescueHeal` /
    `rescueCast` / `rescueCooldown` in `CONFIG`) is the knight's only healing: when a blow leaves Sir Cleave at or below
    40% of his max life, Sir Fish casts for 0.5 s (`rescueCast` event: the bowl glows green, a "Sir Fish!" callout) and
    then restores 60% of max (`rescue` event: a flash, a stream of green motes bowl -> knight, "+N"), at most once per 8 s.
    It replaced the old heal-on-kill, so the knight now genuinely bleeds between rescues: over 180 two-minute sim runs
    his lowest hp was 30 (the tests assert > 20, not the old > 40, because he can dip below 40 for the half-second cast). On a portrait phone the camera slides 0.8 units left
    and frames a bit wider (`resize()`) so the trailing cart stays on screen. Soak: 20+ kills leave scene children
    flat; the lean cap held.
  - **The town level** (`src/hallway-combat/town.js` + the "town" half of `hallway-combat.js`). A second
    environment, picked with the **chip at the top-left** (`Hallway ⇄` / `Town ⇄`, or the **L** key,
    or `?level=town|hall`; the last choice persists in `localStorage` `riffle-raid-level`, default hallway). It
    swaps only the *scenery, lighting and camera*: the hallway slab lives in `hallGroup`, the town in
    its own group, and the fighters, tow, ragdoll, sim and every effect are shared and untouched (the fight
    plane is still `z = FIGHT_Z`, +x is still the way the knight faces). Camera: dead **side-on** (`az` 0,
    pitch 5 deg / 11 on a portrait phone), framed ~6.8 units half-width (3.0 half-height, so the fighters fill the frame; portrait 4.6) so the street, the shopfronts and a
    sliver of sky all fit; `camera.far` is 2600 in town (the sky is 900 away).
    - **Parallax is real perspective, not faked offsets.** Layers are groups at `z = -k * dist` scaled by
      `1 + k` (`TOWN_LAYERS`: far k 7.2, mid 2.4, near 0.55; `CURB_LAYER` 0.28 = lamps/trees/benches
      on the pavement; `FORE_LAYER` -0.27 = barrels/crates *in front of* the lane). The scale keeps a design-size
      building design-size on screen, and all layers scroll by the same `world.scroll`, so each moves at
      `1/(1+k)` of the street (measured: near 0.65, mid 0.29, far 0.12, fore 1.37). Because depth is a multiple of
      the camera distance, parallax and fog are the same in portrait (dist ~34) as landscape (~15.6); `layoutTown()`
      re-places everything on `resize()`. Each layer is **one seamless period** cloned `-J..J` times
      (`fillLayer`) and scrolled by `-(scroll mod (s*P))`, so the wrap is exactly one period: the periods
      are 36 / 53 / 71 / 30 / 29 (different primes-ish so layers never repeat in step).
    - **Procedural generator** (`town.js`, pure, UMD `HallwayCombatTown`, `test/hallway-combat-town.test.js`,
      7 tests): `generateLayer(seed, PRESETS.near|mid|far)` lays out buildings (style shop/house/tavern/tower,
      roof flat/gable/hip/spire/shed, storeys, window grid with a per-window `lit` flag, door column, awning,
      shutters, brick, clock, chimneys, shop name) so widths + gaps add up to `period` *exactly* (a slender tower
      returns its spare width as gap); `generateProps` spaces street furniture on a jittered grid. The test
      asserts determinism, the exact tiling, spec consistency, sign/awning rules and the lit fraction.
    - **View** (`drawFacade`, `buildBuilding`, `buildProp`): every facade is a canvas texture painted from its spec
      (plaster or brick, string courses, quoins, windows with lit/dark gradient glass, shutters, a head-and-shoulders
      silhouette in ~20% of lit windows, shop fronts with signboard text + goods on the shelf, doors with steps, a
      clock face). The near row also gets an **emissive map** (lit glass only, half res) so windows glow under the
      dusk light; mid/far use `MeshBasicMaterial` with the walls pre-dimmed toward `TOWN_DIM` and let **fog**
      (`TOWN_FOG`, scaled to the camera distance) do the haze. Roofs are boxes, `ExtrudeGeometry` gables/sheds and 4-sided
      cones. Lamps flicker via two shared glow/pool materials in antiphase. Street = cobble + paving-slab canvases
      scrolled by `offset.x = scroll / ROAD_TILE_X`, the ground group's z is scaled by `dist / REF_DIST`.
    - **Sky** rides the camera: an 8x512 canvas gradient painted per resize *by world elevation* (`skyColor`), so the
      horizon glow sits on the real horizon whatever the pitch; a low sun (two additive sprites) and 8 drifting cloud
      sprites; `depthTest false` for the gradient so it is always behind, sprites depth-test so rooftops cover the sun.
    - **Cost** (1280x720): ~345 draw calls, 68k triangles, 35 textures; near facades are 76 px/unit (56 on touch).
      Everything is built lazily on first entry, and a build failure falls back to the hallway.
    - Tuning notes: near row is 2-3 storeys so the mid and far skylines show above it; a building taller than ~6 puts the
      whole frame in facade. Headless: `?level=town`, `g.tick(1/30)` then `g.render()`, `g.world.scroll = N` to scrub
      parallax, `g.townLayers` to inspect layers.
  - **Next steps the user has in mind:** swap in Kenney models (the ragdoll needs nothing from the model except
    the same limb pivots and `mats[]`), then grow the game one step at a time.
    `window.hallwayCombatGame` is a handle whose `destroy()` takes no arguments; `.game` is the live `Hall`
    (`.world` is the sim, `.rd` the ragdoll). Headless: set `g.frame = () => {}` and call `g.tick(1/60)` then
    `g.render()` (SwiftShader is a few fps); to see a death, `tick` until `g.world.phase === "fight"`, set
    `g.world.orc.hp = 1`, and keep ticking.
- **Night Shift Courier** (`src/night-shift-courier.js` + `src/night-shift-courier/{levels,sim}.js`) — a
  side-scrolling **action platformer** built for **OpenGame Game Jam #1** (Action & RPG shelf, art tile
  `src/menu-art/nightshiftcourier.webp`). You are a rooftop courier on the night shift: run, jump, swing on a
  **snap-tether grapple**, air-brake, and toss parcels into drop chutes mid-run; **five legs** with a waystation
  between each. It follows the jam brief's design note closely, so check that text before changing a rule.
  - **Controls.** A/D or ←/→ run + air-steer; **Space** jump (a second press in the air = double jump; releasing early
    cuts the jump); **mouse aim + LMB** fires the tether at the ring nearest the cursor (inside `aimTol` 150 px and
    the grapple range 380 px, with line of sight): **hold** = swing on a fixed-radius pendulum and **release to
    launch**, **tap** (release inside `tapT` 0.2 s) **or Space mid-swing** = reel in fast (`reelSpeed` 860) and pop off
    at the ring; **Shift / RMB / S** = air-brake in the air (bleeds horizontal speed, caps the fall at `brakeFall`)
    and a **slide** on the ground (lower hitbox, keeps momentum, gains speed down awnings, and **crawls** on
    (`crawl` 130 px/s) if a beam roofs you in so a slide can never strand you); **E / F** tosses a parcel at a chute
    in range (`tossR` 210); **Q** is a keyboard grapple at the best ring ahead; Esc/P pauses, R restarts the leg.
    Touch: ◀ ▶ + JUMP + BRAKE + TOSS buttons, and **touching the field fires the grapple** at that point (hold to
    swing, quick tap to reel). Hints have a phone wording (`hint(x, text, touchText)`).
    **Wall-kick was deliberately cut** (the brief says "double-jump (or wall-kick)"): the bot used unlimited
    wall-kicks to climb the face of a skybridge and walk over the top of it.
  - **Split for testing.** `levels.js` (course data, UMD) and `sim.js` (the rules, UMD) are pure; the view is
    `night-shift-courier.js`. `World` keeps *all* mutable state in `world.d` so `clone()` is a `structuredClone`
    (the bot plans by cloning); the level is immutable and shared. `TUNE` in sim.js is the one place for numbers.
    Step at a fixed 1/60 (3 substeps, so nothing tunnels); input is `setInput` (held), `pressJump/pressGrapple/
    releaseGrapple/pressToss` (edges), `aim(x,y)`; `drainEvents()` feeds sounds/particles. `aimTarget()` is the
    side-effect-free preview of what a click would grab (the view draws it as the green reticle line).
    `Campaign` is the 5-leg run: `complete(result)` banks tips into `cash` and lifetime `score`, `buy(id)` spends
    cash only (score is never spent).
  - **Cargo drives the physics** (`CARGO`): `standard`; `heavy` (gravity ×1.22, so swings drop lower/faster; vents lift
    it ×0.45; wind ×0.7); `light` (gravity ×0.88, vents lift ×1.9, wind ×1.35); `fragile` (×1.8 damage, worth 1.5×).
    The carried kind is the **head of `d.parcels`** (one parcel per chute, delivered in order), so leg 5 mixes kinds.
    **Integrity** (100%) is the life bar: a landing faster than `safeLand` 640 px/s, a wall hit above `wallSafe` 380
    px/s and a ceiling bump cost `damage × dmgMul()`; hitting 0 fails the leg (retry). Water (or a broken skylight
    over the pit) **respawns at the last checkpoint**: +5 s, −12%. Tips per parcel = 100 × cargo value × (0.5 + 0.5 ×
    integrity) × **1.5 if drive-by** (airborne or > 220 px/s) × a combo of consecutive clean deliveries (+10% each,
    max +50%, reset by any damage). Finishing adds a time bonus (6 $/s under `par`) and a condition bonus; stars:
    all parcels + ≥50% = 2, + ≥75% and on par = 3. Costs: Harness $350, Coil $450, Reel $550 (income is ~$700-1000
    per leg, so you can't buy everything at once).
  - **Upgrades** (`UPGRADES`): **Gyro-Stabilized Harness** halves landing/wall/ceiling damage; **Extended Coil**
    ×1.25 range and rings glow from `coilSeeMul` 1.5× the range; **Kinetic Reel** — releasing a swing at ≥ 90% of its
    peak speed (and ≥ `kineticMin` 470) gives a 1.4 s speed burst (×1.35 run, ×1.1 kick) and refills the air jump.
    *The brief says it "refills air-dash"; there is no dash (Shift is the brake), so it refills the air jump.*
  - **Levels are composed, not drawn.** `levels.js` has a `Builder` with a cursor and templates: `roof`, `hop`, `span`
    (rings over a gap), `crane` (moving hooks, sinusoidal `move`), `awning` (sloped one-way segment), `tunnel` (beam
    26 px above the floor: slide), `glassDrop` (skylight 70 px below the roofs that **shatters if landed on faster
    than `glassSafe` 380 px/s**, with a skybridge overhead so you can't jump it; you air-brake onto it or time a
    double jump to soften the landing), `dropAlley` (a 240-280 px pit under a skybridge: drop in, air-brake or pay for
    it, then climb an odd number of zig-zag ledges), `vent` (updraft zone + a far roof `rise` higher), `crosswind`,
    `gate` (timed, never crushes you: it stays open while you stand in it), `finish` (the depot door + spire).
    Legs: 1 Lower Docks (standard), 2 Mid-Rise Cranes (heavy; moving rings, awnings, a tunnel), 3 Neon Market
    (fragile; skylights, alleys, tunnels), 4 Wind Tunnel Spires (light; vents, crosswinds, 700-780 px spans that need
    rings), 5 Skybridge Express (mixed cargo; everything, ~17,700 px, par 90 s). **Keep roof y between ~150 and
    ~670** (the camera and water assume it) and balance vent rises with drops or a leg drifts off the top.
  - **The bot proves every leg is winnable and found most of the design bugs.**
    `node experiments/night-shift-bot/bot.js [leg|all] [seed] [--upgrades] [--no-grapple] [--no-brake] [--replays FILE]`
    is a random-shooting receding-horizon planner (clones the sim, rolls 140 random action scripts 110 frames ahead,
    plays the best one's first 14). Last run: legs 1-5 won in 22 / 31 / 35 / 26 / 54 s of game time (pars 45 / 65 /
    70 / 60 / 90), 0 falls, with and without upgrades (all three: 19 / 30 / 34 / 22 / 49 s); `--no-grapple` fails **all
    five** legs (8-9 falls each; leg 4's spans had to be widened to 700+ px to get there); a bot is not a human, so pars
    are generous. What it caught, so don't reintroduce
    them: (1) **no air drag** let a swing's 900 px/s carry forever (leg 1 took 12 s) → `excessDrag` bleeds speed above
    a run and `swingMax` is 760; (2) `probeGround()` snapped a falling courier to the floor with zero impact, so
    **nothing ever shattered and fall damage never applied** → the probe only runs for a resting or slow courier and
    fast falls must land through `moveY`; (3) the spatial-query stamp (`QID`) must be **module-global** (it is
    written onto the shared level surfaces, so per-World counters skipped surfaces when several worlds were live);
    (4) a 300 px skylight could simply be double-jumped over (now 440 px + a skybridge); (5) a slide only carries
    ~100 px so a 240 px tunnel stranded you (crawl, above); (6) wall-kicking (above). `test/night-shift-courier.test.js`
    (40 tests) covers every mechanic and **replays the bot's recorded wins** (`test/night-shift-replays.json`,
    run-length encoded inputs, ~11 KB) so any physics or level change that breaks a leg fails CI. **After touching
    `TUNE`, a level or the sim, regenerate them**: `echo '{}' > test/night-shift-replays.json && for L in 1 2 3 4 5; do
    node experiments/night-shift-bot/bot.js $L 1 --quiet --replays test/night-shift-replays.json; done` (~20 s).
  - **View.** 2D canvas + a DOM HUD and screens (`#ns-root`, `<style id="ns-style">`), no assets: every sprite is
    drawn from primitives, sound is WebAudio-synthesised (`Sfx`, created on the first input; mute chip), a skyline is
    pre-rendered per palette (5 palettes, one mood per leg) and parallaxed, buildings draw windows only inside the
    view, glass/vents/winds/gates/chutes have their own `draw*`. The camera leads the courier's velocity and, while
    tethered, frames the courier and the ring together. The field of view is ≥ 860×500 world px (≥ 640 wide on a
    portrait phone, with the toast and progress bar moved clear of the touch buttons). Flow: title (practice any
    unlocked leg, no upgrades) → briefing → play → result (stars + tip breakdown) → waystation → … → "Shift complete".
    Persistence: `night-shift-courier-best` `{score}` (only full runs from leg 1 set it), `-progress`
    `{unlocked, stars}`, `-mute`. `launchNightShiftCourier({leg?, upgrades?})` (leg is 1-based and skips the title);
    `window.nightShiftCourierGame` is `{root, game, destroy()}` (a plain `destroy()`); `.game.world` is the live sim
    `World`, `.game.tick()` runs one 1/60 of logic, `.game.frame(dt)` renders, so headless checks can drive it without
    waiting on real time (replay a bot log into `game.world`, then call `tick()` once to trigger the win screen).
- **Hourglass Smash** (`games/hourglass-smash/`, launcher `src/hourglass-smash.js`) — drag back, let go, and
  fling a heavy red cube at a stack of cubes built as an **hourglass**; the coral two-cube **neck** is the
  keystone, and knocking it out drops the whole top bulb onto the bottom half. Score = hourglass cubes
  knocked more than 0.6 of a cube from where they started (of 68), five throws a round, best in
  `localStorage` `hourglass-smash-best`. Puzzle & Physics shelf (art tile `src/menu-art/hourglasssmash.webp`).
  **It is the first non-JavaScript game here: Go compiled to WebAssembly with Ebitengine v2.10 and the
  `jakecoffman/cp` physics engine (a Go port of Chipmunk2D).** Written as a trial of "what tech can the
  branch -> PR -> Pages workflow carry?": anything that compiles to static files can, if the build runs in CI.
  - **Layout.** `sim/` is the pure physics + rules (`package sim`: no Ebitengine import, so plain
    `go test` works natively); `main.go` / `gfx.go` are input, drawing and effects; `host_js.go` (build tag
    `js`: `parent.returnToMenu()`, `localStorage`, and a `window.hourglassSmash` debug API) with a no-op
    `host_other.go`; `index.html` is the committed loader page; `go.mod` pins Go 1.25.
    **`main.wasm` and `wasm_exec.js` are build output and git-ignored** (see Deployment).
  - **Run it locally**: `cd games/hourglass-smash && GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o
    main.wasm . && cp -f "$(go env GOROOT)/lib/wasm/wasm_exec.js" .` (~20 s; the Go proxy works from the
    sandbox, `go.dev`/`github.com` do not, and a Go older than 1.25 fetches the 1.25 toolchain itself), then
    serve the repo root and open the menu tile, or `games/hourglass-smash/index.html` directly.
    (A native `go run .` is untested here; the sandbox has no display.) **`go get` x/image at `@latest` raised the
    `go` line to 1.26; keep it pinned at v0.45.0, which is what Ebitengine requires.**
  - **Embedding.** The game runs in an **iframe** inside `#game-container` (`window.hourglassSmashGame =
    {frame, destroy()}`, a plain `destroy()`), because a Go wasm instance can't be unloaded: navigating the
    iframe away discards it. The in-game MENU chip is drawn by Go and calls `window.parent.returnToMenu()`.
    The `.wasm` is ~19.7 MB raw, ~4.6 MB gzipped. A bare Ebitengine hello-world was ~14.5 MB before
    `-ldflags="-s -w"`, so the engine is most of it; the text/v2 shaper is the likeliest thing to trim
    (unmeasured) if load time ever matters.
  - **The hourglass can't stand as loose cubes.** An inverted pyramid of grid-aligned cubes overhangs half a
    cube per row, so each end cube's weight sits exactly on its support's edge and the whole top collapses
    in about a second (measured: 434 px of drift; an upright pyramid is rock solid). So the six rows of the
    top bulb are **glued into planks**: neighbouring cubes get a `PivotJoint` + `GearJoint` weld (`glue`),
    and a weld **snaps** when its joint impulse passes `BreakImpulse` (300; the same joints carry at most
    ~77 at rest), so the bulb stands, then bursts into loose cubes (with sparks) when it hits something. Rows
    below the neck are unglued. **Test every tuning change on a settled stack** (`run(w, 2)` first): an
    awake stack at t=0 behaves very differently from a sleeping one and the first sweeps lied.
  - **Feel and numbers.** The launch cube weighs `ShotMass` 7 against 1 per sand cube (at 2.2 it just
    bounced off 68 cubes of friction); speed = drag length x `PullGain` (max 150 px -> 1350 px/s); physics is
    `Substeps` 2 x 1/60 s with 40 solver iterations and sleeping. Taking out the neck needs roughly 85-100%
    power and a nearly flat shot: ~9% of the sweep grid does it, toppling ~31 cubes on average versus ~7 for
    any other aim (`TestAimSweep` asserts the ratio). The aim preview (`Preview`) integrates like the real step
    (position, then velocity) and matches the flight to ~2 px (`TestPreviewMatchesFlight`). Press anywhere,
    drag, release; the cube flies opposite the drag, like Paper Airplane.
  - **Rendering.** `LayoutF` returns the *device-pixel* size and `Game.vs/vox/voy` map the 540x960 world into
    it, so text and vectors stay crisp on retina screens (a fixed 540x960 logical size is upscaled and blurry);
    every draw goes through `canvas`, which applies that transform. The cube is one baked white sprite tinted per
    cube. Go fonts (`gofont`) via `text/v2`. The backdrop is baked once at 2x.
  - **Tests**: `cd games/hourglass-smash && go test ./sim` (~10 s; `-short` skips the aim sweep). Headless
    browser: serve the repo root, open the page with the SwiftShader flags, then use
    `window.hourglassSmash.{state,launch,advance,reset,layout}` (`advance(n)` runs n sim ticks without waiting
    for software-rendered frames; settle with `advance(150)` before a launch). A neck shot that works on a
    settled stack: `launch(1300, 0)` (toppled 41). Touch was verified by CDP `Input.dispatchTouchEvent`.
  - **Not done**: sound (Ebitengine `audio` would do it), more levels/shapes, a smaller wasm.
- **Ashen Spire museum** (`museum/`) — a separate **Godot/WebAssembly** export
  (entry `too-much-for-web.html`), NOT a Phaser game and NOT in the menu. It
  deploys as a subdirectory and is reached directly at `/museum/`. Unlike the
  games it ships large binary assets (`.wasm` / `.pck`), so it is the one
  exception to the "all art generated at runtime / no external assets" rule.
- **Paper Airplane** (`src/paper-airplane.js`) — a "Kinda Hard Golf"-style
  flick game on Phaser, the **Featured marquee** (and a tile in the Arcade shelf). **Portrait 450×800 sheet** (`W`/`H`), FIT-scaled: phone is the priority target (sheet fills the width, desk-brown bars top/bottom), iPad second (fills the height, desk margins at the sides). Drag
  anywhere to pull back, release to launch a paper plane (slingshot, `LAUNCH_POWER`
  × pull up to `MAX_PULL`); clicking mid-flight resets to the last safe spot. Three
  office levels defined in `this.levels` (start, goal bin, `solids`, `fans`,
  `hazards`): **cork** sticks and resets, **glass** bounces (0.78), **desk**
  slides/settles (0.35), coffee/spill **hazards** reset, **fans** add force in a
  rect. Physics is hand-rolled — no Matter — on a **fixed 1/60 s step** (`STEP`,
  accumulated in `update`, so it is identical on 60/120 Hz displays): gravity, drag,
  wing lift **linear** in forward speed (`LIFT_COEFF`; it used to be speed², which
  looped fast throws), nose weathervane, 3 sub-steps for collisions. The forces live
  in ONE method, `applyForces()`, shared by the real flight (`stepFlight`) and the
  **aim preview** (`predictPath`): while dragging, a dotted arc shows the first
  `PREVIEW_SECONDS` (1s) of the throw and stops with a ring at the first contact
  (ink = solid/edge, red = hazard, green = bin). It matches the real flight to
  ~1e-13 px — keep it that way: any new force goes in `applyForces`, and anything
  `stepFlight` collides with must be mirrored in `contactAt`. Ghost trails show past
  throws; **sound**: 20 small CC0 sample files in `src/paper-airplane/sfx/` (OpenGameArt; sources and
  licences in `sfx/CREDITS.md`; total ~72 KB) loaded once in `LevelSelectScene.preload`. `playSound(type, freq)`
  tries `playSample` first (random variant from `SFX_VARIANTS`, ±4% pitch jitter, whoosh pitch follows pull
  strength, loudness per sound in `SFX_VOLUME`), and falls back to the original Web Audio synth for any sound
  whose file is missing; `?sfx=0` forces the synth. `ting` at freq 760 means a bumper (plays `bump`). UI taps use
  `playUi` (`click` on level cards, `back` on the Levels chip / Fantasia Menu). To swap a sound, replace the
  mp3 (mono, ~64 kbps, peak ~-3 dB) and update CREDITS.md; to add a variant, add the file and its name to
  `SFX_VARIANTS`. Handle:
  `window.paperAirplaneGame`; the in-game **≡ Menu** chip calls `returnToMenu()`.
  **Art direction: "ink on notebook paper", hand-doodled.** Colours live in `PALETTE`, one
  `INK_W` outline weight, one `draw*()` method per object type (desk/cork/glass/hazard/goal/
  plane/wind/pull indicator) in `PaperAirplaneScene`. All strokes go through
  `src/paper-airplane/doodle.js` (`window.PaperAirplaneDoodle`): wobbly double-stroked lines,
  jittered fills, blobs, stars, 45° hatch shading — all **seeded** (deterministic), so static art
  never shimmers and a level always looks the same (use `D.hash(...)` of an object's rect as
  the seed). Static art is drawn once per level (`drawStaticEnvironment`); only the plane,
  pencil-dash trails, wind streaks and particles redraw each frame. Extras: a canvas
  **paper-grain** texture (speckle, fibres, vignette, stains; one `pa-grain` texture, overlaid at
  depth 100), punched holes + ruled page (`drawPaperBackground`), **desk-doodle props**
  (`D.placeDecor`: mug, plant, clip, pencil, sticky note, lamp, stapler, coffee ring — placed
  only in free areas, never over gameplay objects, no repeats per level), a fluttering plane
  with a centre fold, and **particles** (`spawnFx`/`stepFx`/`drawFx`: crash scraps, coffee
  drops, puffs, win confetti). Hazard labels use `DOODLE_FONT` (a handwriting font stack that
  falls back to a generic cursive). **No image assets**: CC0 packs weren't reachable from the
  build sandbox (kenney.nl 403, OpenGameArt blocked), so everything is code-drawn; owned/CC0
  images can be dropped under `src/paper-airplane/` and loaded in a `preload()`.
  The launcher also paints `#game-container` desk-brown and adds a canvas shadow
  (reverted on `destroy`) so the sheet doesn't sit in a harsh letterbox. Keep the
  top ~90px (HUD band: name, throws, hint, Menu chip) free of level geometry.
  Plane leaves the sheet (sides, bottom **and top**) = reset.
  **Level tuning is measured, not eyeballed:** a headless sweep of launches (angle
  × power through the real `update()`, with `playSound`/`drawDynamicFrame`/
  `handleWin` stubbed) gives each level's single-throw success rate — currently
  ~1.0% / ~0.4% / ~1.8% for levels 1–3 (grid up to full pull). Re-run it after moving anything.
  **Thumb ergonomics (phone-first):** you pull BACK, so a full-power throw needs
  `MAX_PULL` px of finger travel opposite the launch direction — keep it short
  (110 game px ≈ 95 CSS px on a phone; `LAUNCH_POWER` is raised to keep top speed)
  and keep each level's start ≥ ~110 px from the left edge and well above the
  bottom edge, or a finger pressed on the plane runs off-screen (pointer events
  outside the window never arrive and the throw silently doesn't fire). Levels 1–2
  therefore use a thick raised floor desk and a start at x≈115. Test with real
  pointer events (press on the plane, pull to full) and check the finger's end point.
  **Flights can't run forever:** `stepFlight` resets a throw (crumple sound + a brief
  "ran out of puff" note in the hint slot) if the plane stays within `STALL_RADIUS` (40 px)
  for `STALL_SECONDS` (2 s) or any flight passes `MAX_FLIGHT_SECONDS` (10 s). Found because
  a throw into level 2's updraft could hover at the vent's top edge indefinitely (6% of a
  throw sweep never ended). These are generic, so new levels get them for free; real
  flights last <= ~5 s, so they never cut off a legitimate throw. When tuning a level,
  also sweep flight durations (same headless sweep; check max duration and that
  "never ended" is 0).
  **Level data and screens:** levels are pure data in `src/paper-airplane/levels.js` (UMD, so
  Node can `require` it; loaded before `paper-airplane.js`). The game has two scenes:
  `LevelSelectScene` (a card per level: number, name, par, best, ★ when best <= par; "◂ Fantasia
  Menu" returns to the site menu) and `PaperAirplaneScene` (a `≡ Levels` chip returns to the
  select; a win auto-advances to the next level, and winning the last one shows the "Course
  complete" card only if every level was played in one sitting). `launchPaperAirplane({ level })`
  skips the select screen (used by tests/tools). Adding a level = append to `LEVELS`, then run
  the checker below. All levels are open from the start (no unlock gating).
  **Mechanics (levels 4-10)**, all in the shared force/contact code so the preview stays exact
  (`springKick`, `bumperBounce`, `tubeStep`, `solidOverlap`/`minSide`, `contactAt`): **spring**
  (`type: "spring"` solid; landing on top kicks the plane up at `SPRING_SPEED` 700 px/s, more than any
  throw — it reaches heights you can't; other sides act like a desk; it never absorbs energy, so a
  plane dropped straight on it bounces in place until the stall guard resets it); **one-way shelf**
  (`type: "shelf"`; passes through from below/the side, catches a *falling* plane within
  `SHELF_DEPTH` 12 px of its top — so the bin can sit on it and a spring/updraft rise passes up
  through); **bumpers** (`bumpers: [{x,y,r}]`; pinball rebounders that KICK: restitution
  `BUMPER_BOUNCE` 1.35, speed clamped 300-820); **mail tubes** (`tubes: [{a:{x,y,dir}, b:{x,y,dir}}]`;
  enter one mouth, leave the other along its `dir` degrees at >= `TUBE_MIN_SPEED` 380 px/s; a
  `tubeLock` stops instant re-entry; trails skip the hop via `jump` points); winds are any-direction
  `fans` (downdrafts and crosswinds work). The preview follows springs, bumpers and tubes exactly and
  stops at the first other contact. Levels: 1 Cubicle Hop, 2 Updraft Atrium, 3 Corner Office Bank
  Shot, 4 Spring Break (spring -> one-way shelf), 5 Pinball Desk (bumpers; par 4, the fiddliest),
  6 Paper Stairs (two one-way shelves; min 2 throws by design), 7 Mail Room (tube past a wall),
  8 Draft Day (updraft -> crosswind -> downdraft funnel), 9 Switchboard (two chained tubes),
  10 The Boss's Desk (spring -> shelf -> tube).
  **Scrolling levels (level 11, Thermal Express — the experiment).** A level may set `width`
  (> 450, here 1800 = four taped-together sheets): `worldW` replaces `W` for the edge-reset tests
  (`stepFlight`, `contactAt`) and the paper/decor draw across the whole strip (tape seams every
  450 px). The main camera scrolls in x only (`updateCamera`/`cameraTarget`): resting, the plane sits
  `CAM_LEAD` (150) from the left edge so the pull-back keeps its finger room; in flight and after a
  win the camera leads it (`CAM_AHEAD` 0.36 of the screen, eased at `CAM_RATE`); a reset eases it back
  to the safe spot. All HUD objects and the grain overlay are `setScrollFactor(0)`; the pull indicator
  needs no change because the drag is a screen-space *vector*. Planning aids, since a scrolled shot is
  hard to plan: a fly-over to the bin and back when the level loads (`introT`, cut short by any
  touch) and a pencil **progress ruler** under the HUD (`drawProgressRuler`: strip, on-screen window,
  plane dot, bin flag). **Lesson: a vertical updraft just stacks the plane in a column** (drag kills
  its forward speed at ~0.66x per second), so "thermals that keep it aloft across the level" must be
  *tilted* fans (`forceX` 170, `forceY` -640, 120 wide, 330 apart, tops at y=200) — `drawWind` draws
  tilted streaks for them. Measured: ~0.3-1.3% single-throw success, winning flights 6-9 s (the 10 s
  cap leaves little slack: don't lengthen it without raising `MAX_FLIGHT_SECONDS`), no stalls. Floor
  rests still checkpoint (`safePos`), so a short throw is not wasted. `check-levels.js` lints against
  `lvl.width`. Tuning a long level: sweep fan params through the real physics (see git history of
  this entry for the loop: vary `forceX/forceY/gap/width/top`, count wins, `timeout`, max duration).
  **Pinball Desk tuning + per-level `preview`.** A level may set `preview` (seconds the aim dots
  show, default `PREVIEW_SECONDS` 1; `predictPath` reads `lvl.preview`; `check-preview.js` compares
  that many seconds, max error ~1e-12 px at 3.5 s). Pinball Desk's winning flights last 1.1-3.2 s
  (high power, -48..-61 deg), so the 1 s preview hid every bounce after the first: it now shows 3.5 s
  and ends at the bin. Its bumpers were hill-climbed (mutate bumper x/y/r, shelf/goal; keep bumpers
  required = zero wins with them removed; fine grid -90..0 deg step 1, pw 20-110 step 5): 10 -> 15
  winning throws, two big bumpers (r 30) close together. NOTE the `check-levels.js` grid (2 deg x 5 pw
  over 360) is too coarse to see this (still 0.23%); judge bumper layouts on the fine grid.
  **Designing levels (lessons):** windows are narrow in this physics (~0.1-2% of a fine grid; level 2's
  0.4% "feels good" with the arc) — aim for >= 0.15% single-throw success, or a multi-throw design.
  A mechanic is only worth a level if removing it leaves ZERO wins (otherwise lobs skip it): a spring
  must out-reach a lob (apex ~330 above start), a ledge must be one-way or the rising plane hits its
  underside, bumpers must kick, and winds need a funnel (a crosswind must stop above the downdraft or
  the plane flies off the edge; a too-strong updraft carries it out the top). Two tools help:
  `explore-level.js --level N` (closest misses + which mechanics each throw touched) and
  `search-level.js --level N` (randomly samples layouts from per-level generators, keeps those with
  moderate wins, the mechanic required, and few stuck flights; use `--angstep 2 --pws 20,...,110` for
  a fine grid, and sample AROUND a layout that already works — wide random sampling mostly finds
  nothing). `check-preview.js` re-verifies the preview/flight invariant (max error ~1e-13 px) and
  counts how many flights used each mechanic; run it after touching physics or adding a mechanic.
  **Level checker:** `node experiments/paper-airplane/check-levels.js [--url http://localhost:8130]
  [--level N] [--quick]` (serve the repo first). It lints the data (phone finger-room rule,
  HUD band, sheet bounds) and runs the real physics headless to report each level's fewest
  throws, single-throw success %, flight durations and stall/timeout counts, then prints
  FAIL/WARN lines and exits 1 on FAIL. Run it after touching any level or the physics.
  **Par scores:** each level has a `par` (2 / 3 / 3 — starting guesses; every level has a
  1-throw solution, so par is set at what a player using the arc should manage, not the
  minimum). The HUD shows `Throws · Par · Best`; a win shows a golf label (Hole in one /
  Eagle / Birdie / Par / Bogey / Double bogey / +n) and "★ best" for a new personal best
  (`localStorage` `paper-airplane-best`, `{levelIndex: fewest throws}`); after the last
  level a "Course complete! N throws, par P" card shows, then it restarts at level 1.
  No level-select screen yet.
  **Planned / ideas:** (1) **done:** aim preview arc + linear lift/slower launch (more legibility ideas:
  a lift tick on the plane, faster wind marks where the push is stronger); (2) **done:** par per
  level (tune the numbers after real play; maybe a level-select screen);
  (3) try tall **scrolling** levels (camera follows the plane) later.

```
index.html             Fantasia selector menu, page shell, mobile styles
src/game.js            Flappy Bird logic + procedural textures; window.launchFlappyBird()
src/annoyed-avians.js  Annoyed Avians slingshot (Matter physics); window.launchAnnoyedAvians()
src/star-catcher.js    Star Catcher catch/dodge arcade; window.launchStarCatcher()
src/arrow-rush.js      Arrow Rush archery game; window.launchArrowRush()
src/aurora-barrage.js  Aurora Barrage vertical shooter, Phaser view/HUD/FX/audio; window.launchAuroraBarrage()
src/aurora-barrage/    sim.js (pure seeded game logic, UMD, unit-tested) + the six Meshy-generated WebPs
src/cosmic-dash.js     Cosmic Dash endless runner; window.launchCosmicDash()
src/indie-grind.js     Indie Grind incremental dev-studio game; window.launchIndieGrind()
src/gloom-hollow.js    Gloom Hollow isometric action RPG; window.launchGloomHollow()
src/gloom-hollow-3d.js Gloom Hollow 3D (three.js) + its mode picker; window.launchGloomHollow3D()
src/gloom-hollow-3d/dungeon-dive.js  Dungeon Dive mode (ES module, imported on demand; extends Hollow3D)
src/gloom-hollow-3d/kit/  Kenney Modular Dungeon Kit pieces (CC0 .glb + palette PNGs, License.txt)
src/bark-quest.js      Bark Quest match-3 battler; window.launchBarkQuest()
src/bark-quest/         Miles' two stances + the three foe cut-outs (art not drawn at runtime)
src/slopeman.js        The Abominable Slopeman downhill dodger (three.js); window.launchSlopeman()
src/slopeman/          Decimated snowman .glb (art not drawn at runtime)
src/nova-merge/nova-merge.js  Nova Merge physics merge game; window.launchNovaMerge()
src/planetary-tycoon.js  Planetary Manufacturing Tycoon incremental factory game; window.launchPlanetaryTycoon()
src/greenlit.js        Greenlit Reigns-style game-dev card game (DOM overlay); window.launchGreenlit()
src/cease-desist.js    Cease & Desist two-level IP-defence game (DOM overlay, pure Shift/BarShift models); window.launchCeaseDesist({level?})
src/eternal-clash.js   Eternal Clash two-god beam-struggle game (one WebGL2 shader + particle canvas + DOM HUD); window.launchEternalClash()
src/eternal-clash/     sim.js (pure seeded rules, UMD, unit-tested), shader.js (the whole battlefield fragment shader), audio.js (WebAudio synth)
src/the-button.js      The Button — all-juice button pusher (DOM + 2 canvases, WebAudio); window.launchTheButton()
src/chibi-crawl.js     Chibi Crawl isometric chibi party auto-battler (three.js, DOM HUD); window.launchChibiCrawl()
src/tiny-haulers.js    Tiny Haulers logistics sim view/HUD/title/saves (three.js); window.launchTinyHaulers()
src/tiny-haulers/sim.js  Tiny Haulers simulation core (no rendering; also require()-able from Node)
src/tiny-haulers/models/ Meshy GLBs for Tiny Haulers (art not drawn at runtime)
src/hollow-moon.js      Hollow Moon one-fight artistic ARPG (three.js, DOM HUD); window.launchHollowMoon()
src/paper-airplane.js  Paper Airplane flick game (Phaser); window.launchPaperAirplane({level?})
src/paper-airplane/    levels.js (10 levels' data, UMD), doodle.js (hand-drawn line/shape/paper helpers), marquee.svg (Featured card art), sfx/ (20 CC0 mp3s + CREDITS.md)
experiments/aurora-barrage-art/  Meshy text-to-image gen.py + bake.py (trim/resize, seamless nebula loop), prompts and task ids
experiments/eternal-clash-balance/  bot.js: plays the real Eternal Clash sim at several economy styles (age/contact/war timings, rounds, conquests)
experiments/aurora-barrage-balance/  bot.js: danger-field bot that plays the real sim at several skill levels (survival, level by minute, boss times)
experiments/night-shift-bot/  bot.js: random-shooting planner that plays the real sim (proves legs winnable, ablations, records test replays)
experiments/paper-airplane/  check-levels.js / check-preview.js / explore-level.js / search-level.js: level lint, physics sweeps, preview exactness, design aids (see Paper Airplane entry)
src/hollow-moon/        Meshy hero + boss GLBs and per-clip animation GLBs
src/hallway-combat.js   Riffle & Raid (was Hall of Blows) diorama hallway combat, view/HUD/death effects (three.js); window.launchHallwayCombat()
src/hallway-combat/sim.js  Riffle & Raid combat simulation (pure, also require()-able from Node)
src/hallway-combat/ragdoll.js  Riffle & Raid explosive-ragdoll integrator: launch, pin joints, burst, poof (pure, also require()-able from Node)
src/hallway-combat/tow.js  Riffle & Raid: Sir Fish's chain + cart physics, tip-proof by construction (pure, also require()-able from Node)
src/hallway-combat/town.js  Riffle & Raid: procedural town generator (building specs per parallax layer, street props; pure, also require()-able from Node)
src/hallway-combat/skeleton/  bones.glb: the Ghost Skeleton's Meshy bones, baked into chunks (art not drawn at runtime)
src/night-shift-courier.js  Night Shift Courier action platformer view/HUD/screens (canvas); window.launchNightShiftCourier({leg?})
src/night-shift-courier/  levels.js (leg builder + the five legs, UMD) and sim.js (pure rules, UMD, unit-tested)
src/hourglass-smash.js  Hourglass Smash launcher (iframes games/hourglass-smash/); window.launchHourglassSmash()
games/hourglass-smash/  Hourglass Smash: Go + Ebitengine -> WebAssembly (sim/ physics+tests, main.go view, index.html loader; main.wasm built in CI)
test/                  Node unit tests (node --test test/*.test.js); night-shift-replays.json holds the bot's recorded wins; not deployed
museum/                Ashen Spire (Godot/WASM export); served at /museum/
vendor/phaser.min.js   Phaser 4.1.0 (vendored)
vendor/three.module.min.js  three.js r160 ES module (vendored; imported on demand)
vendor/jsm/            three.js r160 examples/jsm addons (GLTFLoader, OrbitControls, BufferGeometryUtils, SkeletonUtils,
                       postprocessing: EffectComposer/RenderPass/ShaderPass/UnrealBloomPass/OutputPass/GTAOPass + their shaders)
experiments/           Scratch prototypes kept out of the deploy's copy step; never shipped
experiments/neon-ledger/  NEON//LEDGER: local-only Python/Streamlit personal-finance analyser (not a game; ./run.sh; see its README)
experiments/glimmerdark/  GLIMMERDARK: tabletop game for a standard deck (rules sim + balance sweeps, printable PDFs in dist/, Meshy mini prompts); not deployed
experiments/chibi-level-art/  Meshy generate + bake pipeline and prop viewer for Chibi Crawl's level art
experiments/tiny-haulers-art/  Meshy concept->3D pipeline, prompts, task ids and model viewer for Tiny Haulers
experiments/chibi-hero-art/  Chibi Crawl's rigged Meshy heroes: prompts, task ids, bake_hero.py (GLBs ship in src/chibi-crawl/heroes/)
experiments/hollow-moon-art/  Hollow Moon's Meshy prompts, task ids, credit tally and bake.py
experiments/ghost-skeleton-art/  Ghost Skeleton's Meshy prompts, task ids, gen.py, bake.py (chunking into bones.glb), viewer.html
experiments/greenlit-balance/  Node balance sweep that drives Greenlit's real model (node experiments/greenlit-balance/sweep.js)
experiments/starship-ui/  Starship UI: nine mockups (Hologlass / Atomic Age / Pixel Bridge x ship / trade hub / exploration) for a sci-fi crew+trade+exploration management game; shared state, SVG + canvas skins, shoot.js regenerates shots; not deployed
experiments/orb-cascade/  Orb Cascade: single-file three.js prototype of a glowing glass-orb spray with flame tails (see its README); not deployed
.github/workflows/deploy.yml   Build + deploy to GitHub Pages
```

## Deployment (read before changing the workflow)

- **`main` is the sole deploy branch.** `.github/workflows/deploy.yml` triggers
  only on `push` to `main` (plus manual `workflow_dispatch`). Feature branches
  do **not** auto-publish — merge their PR into `main` to ship.
- The "build" assembles `index.html`, `src/`, `vendor/`, `museum/` (and a few other
  top-level folders, see the workflow) into `_site/`; there is no bundler for the JS
  games. **The one compiled thing is `games/<name>/`**: the "Build Go games" step runs
  `go build` for every folder there that has a `go.mod` (`GOOS=js GOARCH=wasm`), copies
  Go's `wasm_exec.js` beside the `main.wasm`, and "Assemble site" ships only
  `index.html` + those two files per game (not the Go source). A new Go game is a new
  `games/<name>/` plus its "Verify required files" lines. If you add a new top-level asset the site needs,
  add it to the "Assemble site" copy step (e.g. the museum ships via
  `cp -r museum _site/`) **and**, for core files, the "Verify required files"
  check.
- **Verifying a deploy is live:** every deploy stamps
  [`/version.json`](https://darkcascade.github.io/fantasia/version.json) with
  the commit, branch, timestamp, and a `note` describing what changed (the
  latest commit's subject line, or a manual note typed into a
  `workflow_dispatch` run). After pushing, confirm `shortCommit` matches your
  latest commit (defeats CDN caching doubt). The live URL, deployed commit, and
  note are also printed in the workflow run summary.
- **One-time setup already done:** Pages source is "GitHub Actions"; the
  `github-pages` environment allows deploys from `main`.

## Session lessons / environment gotchas

- **Mobile WebGL bugs can't be diagnosed from this sandbox** — there's no real
  device or GPU driver here, and mobile Chromium forks (Opera GX, Samsung
  Internet, etc.) routinely lock their `about:`/`opera://` internal pages, so
  asking a user to open `chrome://gpu` equivalent is often a dead end.
  `webgl-check.html` (repo root, shipped to the live site, not linked from the
  menu) is the workaround: a self-contained page with no dependency on
  internal browser UI that reports environment info, WEBGL_debug_renderer_info
  (renderer/vendor strings — reveals a device silently falling back to
  software rendering, e.g. "SwiftShader"), the exact renderer options
  `slopeman.js` requests (both the high-power and low-power/coarse-pointer
  branches), an end-to-end GLTFLoader load of the real shipped snowman
  `.glb`, and a 3-second render loop that compares first-second vs
  last-second fps to catch throttling (a phone's RAM/CPU limiter, battery
  saver, or thermal throttling kicking in mid-run rather than failing
  outright). A "Copy report" button dumps it all as plain text the user can
  paste back — this is the only channel to a real device's diagnostics
  from here, so don't rely on remote debugging (`chrome://inspect`) as the
  only option; it needs a computer and USB access the user may not have handy.
- **Headless Chromium on SwiftShader renders the heavier three.js scenes at
  ~3 fps**, and the game clamps each frame to 50 ms, so "wait N seconds and
  check" tests barely move anything. For Dungeon Dive, step the sim yourself
  inside `page.evaluate` (`g.now += 50; g.update(0.05); g.runFx();` in a
  loop) and screenshot afterwards — but expect the next *real* frame to
  rewind `now`, so effects mid-flight look wrong for a frame. Useful probes:
  `window.gloom3DGame.game` is the live `DungeonDive`; `g.findPath`,
  `g.buildFloor(n)`, `g.gen` (the generator output) and `g.stand`/`g.solid`
  (collision) are all reachable for assertions.
- **Asset hosts and the sandbox allowlist.** The environment's allowed hosts are set in
  the cloud environment settings and must list the *exact* hostnames: `opengameart.org`
  (not `.io`!) works and is how the Paper Airplane sounds were fetched; `kenney.nl` and
  `www.kenney.nl` are separate entries (www 301-redirects to the apex, so both are needed),
  and as of Nov 2026 Kenney's own server answered **403 Forbidden** to the sandbox even with the
  tunnel open (site-side refusal, not fixable here — don't spoof a browser to get around it).
  OpenGameArt mirrors several Kenney packs (e.g. *Interface Sounds*, *63 Digital sound effects*), so
  prefer that. Check licences by looking for `publicdomain/zero` in a content page's licence block.
  (The Dungeon Dive kit was fetched earlier from `kenney.nl/media/pages/assets/<name>/…zip`.)
- **The live `*.github.io` site is NOT reachable from the sandbox** (network
  policy blocks it). Do **not** verify deploys by curling the live URL — it will
  hang/000. Instead check the **GitHub Actions run** (status/conclusion) via the
  API, and rely on `version.json` semantics.
- **Local visual verification** works well before pushing:
  - `python3 -m http.server <port>` from the repo root.
  - Drive it with Playwright. Chromium is at `/opt/pw-browsers/chromium`; do
    **not** run `playwright install`. Import the global module by absolute path
    (`/opt/node22/lib/node_modules/playwright/index.js`, CommonJS default
    export) if a local `node_modules` isn't present.
  - The Phaser game is created on demand: click **Flappy Bird** on the menu (or
    call `window.launchFlappyBird()`) first, then `window.game` exposes the
    instance. Get the scene with `window.game.scene.getScene('GameScene')` for
    headless assertions (e.g. inspecting `pipeColumns`, calling
    `spawnPipeColumn()`/`addScore()`).
- **The working tree can change under you mid-session.** Parallel automation (or
  a resync) may reset `HEAD`, switch branches, or land new commits (e.g. another
  agent adding a game). Before editing, `git fetch origin main` and check
  `git status`; if your branch is behind, rebase it onto `origin/main`. Re-`Read` a file right before you `Edit` it rather
  than trusting what you last wrote to disk — an `Edit` will fail loudly if the
  content drifted.
- **Don't `pkill` the local server from a Bash call** — pattern matches can kill
  the tool's own shell (it returns exit 144 and any command chained after it never
  runs). Leave `python3 -m http.server` running (it's session-scoped) or kill it
  by explicit PID in its own step.
- **Vendoring a new library:** CDNs (unpkg, jsdelivr) are blocked by the sandbox's
  proxy (`CONNECT tunnel failed, response 403`), but `registry.npmjs.org` is on
  the no-proxy list and works — `curl -O https://registry.npmjs.org/<pkg>/-/<pkg>-<ver>.tgz`
  then untar the build file you want. That's how `vendor/three.module.min.js` got here.
- **WebGL in headless Chromium** needs explicit flags, or three.js fails to make a
  context: launch Playwright with
  `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
  Gloom Hollow 3D's HUD *is* DOM, so unlike the Phaser games its buttons can be
  clicked by selector (`[data-gh3="menu"]`), and `window.gloom3DGame.game` exposes
  the scene object for headless assertions.
- **Canvas-drawn (Phaser) buttons are not DOM**, so Playwright can't select them
  by text — click them by game-space coordinate. And `mcp__github__actions_list`
  output is large: past the token limit it is saved to a file, so parse that JSON
  with python instead of reading it inline.
- **Branch deletion is not possible from this environment.** The git proxy
  silently ignores delete refspecs (`git push --delete` → "Everything
  up-to-date"), and there is no GitHub API tool for deleting a ref. Delete
  branches from the GitHub UI (Branches page). GitHub also refuses to delete the
  **default** branch until the default is switched.
- **Repo-level settings can't be changed via the available tools** — default
  branch and Pages "Source" are manual (Settings → Branches / Settings → Pages).

## Game architecture notes

- **Menu layout: marquee + genre shelves (no pages).** The selector is one
  scrolling screen (`#menu-screen` is `overflow-y: auto`; `.menu-inner` uses
  `margin: auto 0` so it centres when short and scrolls when tall). At the top
  is the **Featured marquee** (`#btn-featured` in `.menu-feature`): a carnival /
  old-Vegas sign — striped scalloped awning, a board ringed with chasing bulbs
  (dim set + two lit sets blinking in antiphase, all CSS gradients with
  `background-repeat: round` so bulbs never clip), neon title, a Play Now pill;
  `prefers-reduced-motion` freezes it. It currently features **Paper Airplane**
  (image: `src/paper-airplane/marquee.svg`; Tiny Haulers and, before it, Chibi
  Crawl held the spot); to feature another game, change the button's copy,
  image and click handler (the game keeps its tile on its shelf too). Below it,
  `.menu-shelves` holds one `<section class="shelf">` per genre (Arcade,
  Action & RPG, Puzzle & Physics, Management & Idle), each a heading over a
  `.shelf-grid` (`auto-fill, minmax(148px, 1fr)`: 2 columns on phones, 4 on
  desktop) of coloured **title cards**: `<button id="btn-…" class="tile"
  style="--a:#…;--b:#…">Name<small>tagline</small></button>`. **Adding a game =
  one tile in the right shelf** (pick two gradient colours, keep the `btn-…` id
  the click handler binds to) plus the usual launcher/teardown wiring below.
  The Arcade and Action & RPG tiles (12 so far) are `tile tile--art` with `--img:url(src/menu-art/<game>.webp)`:
  560x300 WebP stills (1-7 KB each) captured from real play in headless
  Chromium (autopilots for Flappy / Cosmic Dash, a held aim for Arrow Rush, a
  pulled-back throw on Paper Airplane's Pinball Desk, the Slopeman HUD hidden;
  Action & RPG (the old Godot Sir Fish build was removed): Gloom Hollow on a battle platform mid-nova, Dungeon Dive via
  `?gh3q=low`, Hollow Moon with `?hmq=low&hmgrass=20000&hmbloom=0` + `bossSet("charge")`,
  Chibi Crawl with `g.guards=['knight','mage','cleric']` stepped into a fight —
  SwiftShader chokes on the full-quality
  grass/GTAO, so use those low flags and 90s screenshot timeouts),
  cropped so the subject sits in the top half and colour-boosted. The tile
  overlays a bottom-up dark + `--b` fade so the title and tagline stay readable
  and keeps the `--a/--b` gradient as the fallback. Management & Idle and most of Puzzle & Physics are still
  plain colour cards (Hourglass Smash is the one art tile in Puzzle & Physics); to art-ify one, add the WebP and the `tile--art`/`--img`.
  Bark Quest's `#btn-barkquest` rule still overrides the tile background with
  its drifting bones. The old paged carousel (`--cur`/`data-page`/arrows) is
  gone, so "menu page N" in the game entries above is historical.
- **The Fantasia menu is plain HTML/CSS** in `index.html` (not a Phaser scene), so
  the decorative title font renders well; it is the first screen. No game
  auto-boots — each game file defines a `window.launch<Game>()`
  (`launchFlappyBird`, `launchAnnoyedAvians`, `launchStarCatcher`,
  `launchArrowRush`, `launchCosmicDash`, `launchIndieGrind`, `launchGloomHollow`,
  `launchGloomHollow3D`, `launchAuroraBarrage`, `launchBarkQuest`, `launchSlopeman`, `launchNovaMerge`,
  `launchPlanetaryTycoon`, `launchGreenlit`, `launchTheButton`, `launchChibiCrawl`,
  `launchTinyHaulers`, `launchHollowMoon`, `launchHallwayCombat`, `launchCeaseDesist`,
  `launchHourglassSmash`, `launchNightShiftCourier`, `launchEternalClash`);
  the menu buttons
  call these to
  create the chosen game (once) into `#game-container`, and
  `window.returnToMenu()` tears down whichever game is running (`window.game` /
  `aviansGame` / `starCatcherGame` / `arrowGame` / `cosmicDashGame` /
  `gloomGame` / `gloom3DGame` / `auroraBarrageGame` / `barkQuestGame` / `indieGrindGame` /
  `slopemanGame` / `novaMergeGame` / `tycoonGame` / `greenlitGame` / `theButtonGame` /
  `chibiCrawlGame` / `tinyHaulersGame` / `hollowMoonGame` / `hallwayCombatGame` / `ceaseDesistGame` / `hourglassSmashGame` / `nightShiftCourierGame` / `eternalClashGame`) and
  re-shows the menu. (Gloom Hollow 3D opens on its own mode picker first;
  see its entry above.) All of those are Phaser
  instances torn down with `destroy(true)` except `gloom3DGame`,
  `indieGrindGame`, `slopemanGame`, `greenlitGame`, `theButtonGame`,
  `chibiCrawlGame`, `tinyHaulersGame`, `hollowMoonGame`, `hallwayCombatGame`, `ceaseDesistGame`, `hourglassSmashGame`, `nightShiftCourierGame` and `eternalClashGame`, whose handles take a plain `destroy()`.
- **Adding a game** = a new `src/<game>.js` that exposes `window.launch<Game>()`
  and stores its instance on a `window.*Game` global, a menu button + click
  handler in `index.html`, and a matching teardown line in `returnToMenu()`. The
  deploy copies `src/` wholesale (`cp -r src`), so new game files ship without
  touching the workflow.
- **Annoyed Avians uses Matter physics** (its own `Phaser.Game`, separate from
  Flappy's Arcade one): a random crate stack, a slingshot bird you drag to aim
  (pull-back vector, launched with `setVelocity`), all from runtime-generated
  textures. Low `frictionAir` keeps the flight a clean parabola that matches the
  drawn guide arc.
- **The bird stays at a fixed x** (`GAME_WIDTH * 0.28`); the world scrolls left
  to fake forward flight. Scroll speed is `currentPipeSpeed()` =
  `PIPE_SPEED * speedScale`, where `speedScale` starts at 1 and permanently
  ratchets up by `SPEED_INCREASE_PER_PIPE` (+1%) each time a pipe is passed. The
  ground (`tileSprite`), pipes (`body.setVelocityX(-currentPipeSpeed())`,
  re-applied to already-spawned pipes via `updatePipeSpeeds()`), and background
  houses all move at this scaled speed; the pipe-spawn cadence uses it too, so
  on-screen spacing stays constant as the world speeds up. Clouds drift
  independently for parallax.
- **All textures are baked once** in `generateTextures()` at boot (BootScene),
  then reused. New art = add a `build*` helper + a `generateTexture(key, …)`.
- **Pipes:** columns alternate green/purple (`PIPE_PALETTES`, indexed by
  `pipesSpawned`), with a random **red** variant (`RED_PIPE_PALETTE`,
  `RED_PIPE_CHANCE`). Red columns are worth double (`RED_PIPE_POINTS`); the
  per-column `points` rides on the scorer object in `pipeColumns` and is passed
  to `addScore(points)`.
- **Background houses:** three recycled sprites on a layer behind the pipes
  (depth `-8`), resting on `FLOOR_Y`, scrolling at `PIPE_SPEED` and respawning
  off the left edge as a random variant.
- **Tuning constants** live at the top of `src/game.js` (`FLAP_VELOCITY`,
  `GRAVITY`, `PIPE_SPEED`, `SPEED_INCREASE_PER_PIPE`, `PIPE_GAP`,
  `PIPE_SPACING`, …).

## Before you push

- `node --check src/game.js` (syntax) and, for workflow edits,
  validate the YAML.
- `node --test test/*.test.js` (unit tests; currently Tiny Haulers' simulation, Daily Dungeon, Aurora Barrage's sim, Riffle & Raid's combat sim, ragdoll, tow and town generator, Cease & Desist's model, Night Shift Courier's sim + bot replays and Eternal Clash's sim; the bare `node --test test/` form fails on Node 22).
- If you touched `games/hourglass-smash/`: `cd games/hourglass-smash && go vet ./sim && go test ./sim` (and rebuild the wasm per its entry to check it still compiles for `js/wasm`).
- Prefer a quick headless render to confirm no runtime errors when you touch
  `src/game.js`.
