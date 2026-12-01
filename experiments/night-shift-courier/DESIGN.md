# Night Shift Courier — OpenGame Jam #1 design

A rebuild of Night Shift Courier as a third-person, beat-synced grapple runner. It replaces the 2D
side-scroller in `src/night-shift-courier*` as the jam entry (that one was never submitted). Same name:
the night gives the look a lot to work with.

- **Genre track: Platformer** (endless runners count; ~5% of entries, tied for the least crowded genre).
- **Sponsor tracks:** Best use of Meshy AI (likely; **needs a post on X about the workflow**, which Meshy's
  judges score), Best use of the ElevenLabs API (pending the spike below).
- **Deadline:** the final deploy must *begin* before **18 Dec 2026, 11:59 pm PT**; you then have one day
  to confirm and publish it. Winners are announced 30 Dec.

## Pitch

A night courier sprints across rooftops in a chase-cam view, to the beat. Grapple anchors rush toward
the camera one at a time on the beat — left, centre or right — and you hit **A / W / D** to swing across
the gap; rooftop obstacles come on the beat too, and **Space** vaults them. At each drop point time slows
to a crawl and you flick the mouse to land the parcel dead centre on moving targets. The faster you
shoot the less time it costs, but the harder it is to be accurate. Fastest time per level wins.

## How the rules shape it (opengame.io/jam, /rules and docs.opengame.io, read 1 Dec)

- Judged equally on **creativity, depth, fun, performance, visual fidelity** by a 29-person panel who
  nominate; the OpenGame team picks winners. Plays, likes and leaderboard scores don't count.
- Must be a **complete game**, not a prototype or tech demo. The latest version live at the close is judged.
- Desktop browser, mouse + keyboard, no login, no download, static files. Our own servers are allowed,
  but the first frame must draw when they're unreachable.
- Performance targets (warnings): under 50 MB before the first playable frame, playable in under 10 s
  (reported by `og.ready()`), under 1.2 GB peak memory, 45 fps median at 1080p. Hard: a frame within
  30 s. Must fill and follow resizes at 1920x1080, 1366x768, 2560x1440, 3440x1440 and 1024x640.
- **Deploy allowances:** 5 deploys per 24 h, 5 reviews per UTC day, 10 bot playtests per 24 h. A deploy
  goes through automated review (including a GPU bot playtest) before it can be published. So deploy
  early and often, and never plan a run of fixes for the last evening.
- Code made during the jam can be reused, so the old Night Shift Courier's sim/test/bot patterns are fair game.

## Controls

| Input | Action |
|---|---|
| **A / W / D** | Grapple the live anchor (left / centre / right lane) |
| **Space** | Vault a rooftop obstacle |
| **Mouse + click** | Delivery shot (during slow motion only) |
| Esc / P | Pause (also follows the OpenGame host's pause, `og.onPause`) |

## Core loop

1. **Run, to the beat.** The courier auto-runs along an authored spline. Every anchor, obstacle and
   drop point sits on the song's beat grid.
2. **Grapple.** Exactly one anchor is live at a time. Press its lane key on its beat:
   - **Perfect** (tight window around the beat): a speed burst that saves time and builds the combo.
   - **Good**: a normal swing.
   - **Miss** (no press, outside the window, or **the wrong key**): fall, respawn at the last checkpoint,
     **+time penalty** (start at +3 s, then tune).
3. **Vault.** Space on the obstacle's beat. Perfect/Good as above. A missed vault is a **stumble**
   (proposed: +1 s and the combo resets, no fall), so the two input types feel different.
4. **Deliver.** At a drop point the world slows to ~0.15x and one or more targets appear.
   - **The level timer runs at real-time speed while you aim**, so a fast shot costs little and a slow
     one costs a lot. That trade is the delivery skill. (Cap the window at about 3 s real time, then the
     parcel is lost.)
   - Accuracy = distance from the target's centre: bullseye = the biggest time bonus, the rim = none,
     off-target = parcel lost + penalty.
   - **Music during the shot:** the song's position advances at the world's slowed rate (so the beat
     grid stays in sync), heard as a low-passed, tape-slowed bed with a heartbeat pulse. Once the last
     target is hit, it snaps back to full speed on the next beat.
5. **Finish.** Final time = run time (including aiming time) + falls + stumbles − delivery bonuses. The
   results screen breaks it down line by line, and the time goes to that level's leaderboard.

### Delivery shot variants (one twist per level)
static single → single moving → two targets → moving targets behind occluders (signs, steam) → several
moving → finale mix. Targets move on authored, beat-locked paths (sine, orbit, ping-pong), so they're
deterministic and fair for a leaderboard.

## Beat sync (technical)

- Level data is written **in beats**, not seconds: `anchor{beat, lane}`, `vault{beat}`,
  `delivery{beat, targets[]}`, `checkpoint{beat}`, `camera{beat, preset}`, plus the song's BPM and offset.
- The audio clock (`AudioContext.currentTime`) is the master clock for the beat. The deterministic sim
  steps at 1/60 s and reads the beat position from it, and tests can drive a fake clock.
- An **audio latency offset** setting with a short tap-along calibration (rhythm games need it; Bluetooth
  headphones especially).
- **Music source:** a WebAudio synth sequencer per level is the baseline. It's exactly on the grid, has no
  licensing questions and costs no money. ElevenLabs tracks replace it only if the spike says they're
  worth it.

## Levels (5 + finale): one night, one shift

Plan for a **first full playthrough of about 8–10 minutes** including retries: about 60–90 s per level
and about 2 min for the finale. (Average judge time per game isn't published; ask in the OpenGame Discord.)
Each level adds one idea and moves the night along:

| # | Time / district | New idea | BPM (start) |
|---|---|---|---|
| 1 | 9 pm, harbour warehouses | Lanes, timing, vaults; single static target | ~100 |
| 2 | 11 pm, neon market | Faster cadence, alternating lanes; moving target | ~110 |
| 3 | Midnight, crane yards | Moving anchors that change lane as they approach; two targets | ~118 |
| 4 | 2 am, storm over the towers | Rain and lightning: anchors flash into view late; occluded targets | ~124 |
| 5 | 4 am, skybridges | Long chains with no ground between anchors; several moving targets | ~130 |
| F | Dawn, the depot spire | Everything, plus camera set pieces; the shift ends at sunrise | ~136 |

## Visual style: the night motif

- **Palette per hour:** violet dusk → neon magenta/cyan market → sodium-orange yards → storm blue-black
  with lightning → cold pre-dawn → warm gold sunrise for the finale.
- **Light is the readability layer:** anchors are bright emissive rings colour-coded by lane; vault
  obstacles get a hazard strip; drop targets are neon bullseyes. Everything else stays darker, so the
  gameplay reads at speed.
- **Juice:** a glowing tether, wet rooftops reflecting neon, traffic light trails far below, lit windows
  (instanced), rain streaks, searchlights, speed lines on perfect bursts, a city pulse on the beat (signs,
  windows and bloom breathe with the kick drum).
- Bloom and fog do most of the work; keep post-processing to bloom + grade for the 45 fps target.

## Camera

Default: chase cam behind and slightly above. FOV kick and roll on swings, a pull-in to over-the-shoulder
for deliveries.
**Experiment (time permitting):** authored `camera{beat, preset}` events that blend mid-level to side-on
or top-down set pieces (the finale first), or a default angle per level. The lane keys must still read as
screen left/centre/right from any angle, so test that first.

## Tech

- three.js with `WebGLRenderer` (WebGPU needs a manifest flag and buys no judge points).
- **OpenGame SDK** (`@opengamehq/sdk`): `og.init()`, `og.ready()` after the first frame the player can
  control, `og.onPause`, `og.audio.onHostMute`. The SDK has a local mock (scores in `localStorage`), so
  everything works offline and outside OpenGame.
- **Leaderboards** declared in `opengame.json` (up to 25 boards): one board per level, `order: "asc"`,
  `format: "duration_ms"`, with columns for accuracy (`percent`) and falls (`integer`), and sensible
  `min`/`max` bounds. Submit with `submitRun` at the end of a level. Optional: one more board for a
  full-shift time. Scores are the game's claim; prizes ignore them.
- **Pure sim + view split**, as in the old Night Shift Courier and Aurora Barrage: a deterministic sim
  (beat grading, falls, timer, delivery scoring) with unit tests and a bot that plays perfect and sloppy
  runs, so a level edit can't silently break a level.
- Buildings procedural and instanced; Meshy for the courier (rigged: run, vault, swing, fall, throw), the
  parcel, rooftop props, anchors and obstacles.
- **Build/deploy:** the OpenGame three.js starter is Vite-based. Decide on day 1 between a small Vite
  project for the entry (simplest with their CLI) and Fantasia's no-bundler style with a vendored SDK
  bundle (the npm registry is reachable from the sandbox). The CLI's login is a browser code
  (`opengame login` prints a link and a code), so it can run here once you approve it in your browser.
- Cloudflare/Railway: only for stretch features (ghost replay of the #1 time). **First to cut.**

## ElevenLabs spike (half a day, around day 7)

Goal: decide whether the sponsor track is worth one paid month. The track rewards "voice, sound design or
a soundtrack that changes how the game feels to play" (beat sync is a strong answer); the free month for
entrants is **all claimed**.

Try:
1. **Music:** generate one track at a requested BPM, check that its beat is steady enough to place a
   level on (detect the BPM, check for drift), and that a loopable section can be cut.
2. **SFX:** grapple zip, swing whoosh, vault, slow-mo drop, bullseye ding, fall, parcel thunk.
3. **Voice:** a dispatcher on the radio (level intros, "perfect!", "parcel lost", the dawn sign-off).

Check: what the free tier allows and its licence/attribution terms for a published game; the cheapest tier
that covers music; that everything can be baked into static files (no runtime calls or keys in the
build). **Decision rule:** pay for one month only if generated music clearly beats the synth baseline *and*
holds the beat grid; otherwise ship synth audio and skip the track. Entering a sponsor track means listing
that sponsor's model on the entry form and giving the account email.

## Schedule (today = 1 Dec)

| Days | Dates | Deliverable |
|---|---|---|
| 1–2 | Dec 1–2 | Project skeleton; CLI login; **deploy a hello build as a private preview** (prove the pipeline and review early); sim: spline runner, beat clock, anchors, timing grades, fall/respawn |
| 3–4 | Dec 3–4 | Grapple + vault feel: swing, camera, perfect burst, stumble; synth sequencer; level data in beats; greybox level 1; sim tests + bot |
| 5–6 | Dec 5–6 | Delivery shot: slow-mo, real-time aiming cost, static + moving targets, accuracy scoring, results breakdown; latency calibration; start Meshy courier/props in the background |
| 7 | Dec 7 | First published build; playtest; **ElevenLabs spike** and decision |
| 8–10 | Dec 8–10 | Levels 1–5 (one new idea each, songs authored with them) |
| 11–12 | Dec 11–12 | Finale; camera-angle experiments |
| 13–14 | Dec 13–14 | Art pass: night palettes, neon, rain, reflections, beat pulse; Meshy models in; audio pass |
| 15 | Dec 15 | SDK leaderboards, menus, level select, saved progress; Meshy X post |
| 16 | Dec 16 | Performance + window-size checks against the review list; medals if time |
| 17 | Dec 17 | Feature freeze, bug fixes, final deploy through review |
| 18 | Dec 18 | Buffer only (the deploy must begin before 11:59 pm PT) |

**Cut order if behind:** server ghosts → medal tiers → camera set pieces → occluders and 3+ target
deliveries → ElevenLabs.

## Stretch goals
Medal tiers (bronze/silver/gold/dev time) per level; ghost of your best (local) or the #1 time (server);
per-level camera styles.

## Decided (1 Dec)
- Beat sync: yes. Space vaults: yes (four inputs outside the delivery shot).
- Rushing the delivery shot saves time (the timer runs at real-time speed while aiming).
- The wrong lane key is a miss. A miss = fall + respawn + time penalty.
- Name: Night Shift Courier. It replaces the old 2D version as the entry.

## Still open
1. Missed vault: stumble (+1 s, combo reset) as proposed, or fall like a missed grapple?
2. Repo layout: a Vite project for the entry vs Fantasia's no-bundler style (decide on day 1), and whether
   the new version also replaces the old one in the Fantasia menu.
