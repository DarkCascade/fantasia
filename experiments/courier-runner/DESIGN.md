# Courier Runner — OpenGame Jam #1 design (working title)

Replaces Night Shift Courier as the jam entry (NSC was never submitted). Target genre track:
**Platformer** (endless runners count; ~5% of entries, tied for the least crowded genre).
Sponsor tracks to enter: **Best use of Meshy AI** (likely), **Best use of the ElevenLabs API** (pending the spike below).

Deadline: **18 Dec 2026, 11:59 pm PT** (upload must *finish* before then). Winners 30 Dec.

## Pitch

A night courier sprints across rooftops in a third-person chase view. Grapple anchors rush toward the
camera one at a time — left, centre or right — and you hit **A / W / D** in the window to swing across
the gap. At each drop point time slows to a crawl and you flick the mouse to land the parcel as close to
the centre of the target as you can. Fastest time per level wins, accuracy shaves time off.

## How the rules shape it (from opengame.io/jam and /rules, read 1 Dec)

- Judged equally on **creativity, depth, fun, performance, visual fidelity** by a 29-person panel who
  nominate; the OpenGame team picks winners. Plays, likes and leaderboard scores don't count.
- Must be a **complete game**, not a prototype or tech demo. "Publish early, keep shipping": the latest
  version live at the close is judged.
- Desktop browser, mouse + keyboard, no login, no download, static files. Our own servers are allowed,
  but the game must still draw its first frame when they're unreachable.
- Performance targets (warnings, not hard fails): under 50 MB before the first playable frame, playable
  in under 10 s, peak memory under 1.2 GB, median 45 fps at 1080p on an ordinary laptop. Hard: render
  a frame within 30 s. Must fill and follow resizes at 1920x1080, 1366x768, 2560x1440, 3440x1440, 1024x640.
- Code made during the jam can be reused, so Night Shift Courier's sim/test/bot patterns are fair game.

## Core loop

1. **Run.** The courier auto-runs along an authored spline over the rooftops. The player never steers.
2. **Grapple.** Exactly one anchor is live at a time, in one of three lanes. Press its key inside the
   window. The anchor's distance at the press grades the timing:
   - **Perfect**: a tight swing with a speed burst (saves time). This is the skill ceiling.
   - **Good**: a normal swing.
   - **Miss** (no press, too early or too late, or *the wrong key*): fall, respawn at the last
     checkpoint, **+time penalty** (start at +3 s and tune).
3. **Deliver.** At a drop point time slows (about 0.15x) and one or more targets appear. Click each one;
   accuracy is the distance from the target's centre (bullseye = biggest time bonus, rim = none,
   off-target = parcel lost + penalty).
4. **Finish.** Final time = run time + fall penalties − delivery bonuses. The results screen breaks it
   down line by line, and the time goes to that level's leaderboard.

### Delivery shot variants (one new twist per level)
static single → single moving → two static → moving with occluders (signs, steam) → several moving →
finale mix. Moving targets follow simple authored paths (sine, orbit, ping-pong), so they're
deterministic and fair for a leaderboard.

## Levels (5 + finale)

Plan for a **first full playthrough of about 8–10 minutes** including retries: about 60–90 s per level
and about 2 min for the finale. (Average judge time per game isn't published; ask in the Discord and
adjust.) Each level adds one idea:

| # | Idea it introduces |
|---|---|
| 1 | Lanes + timing windows; single static drop target |
| 2 | Faster cadence, alternating lanes; moving target |
| 3 | Moving anchors (cranes) that change lane as they approach; two targets |
| 4 | Weather/wind or neon blackout (reading the anchor late); occluded targets |
| 5 | Long chains with no ground between anchors; several moving targets |
| F | Everything, plus camera-angle set pieces |

Levels are **data**: a spline plus a timeline of events (`anchor{t, lane, kind}`,
`delivery{t, targets[]}`, `checkpoint{t}`, `camera{t, preset}`). Authoring a level means editing a
list, which is what makes six levels in this time realistic.

## Camera

Default: chase cam behind and slightly above. Juice: FOV kick and roll on swings, a pull-in to
over-the-shoulder for deliveries, speed lines on perfect bursts.
**Experiment (time permitting):** authored `camera` events that blend mid-level to side-on or
top-down set pieces, or give each level its own default angle. The lane keys must still read as screen
left/centre/right in any angle, so test that first.

## Tech

- three.js (WebGL2, no WebGPU: no judge benefit and more risk). Vendored r160 unless a newer feature
  is needed.
- **Pure sim + view split**, as in Night Shift Courier / Aurora Barrage: a deterministic sim at a fixed
  1/60 s (timing grades, falls, timer, delivery scoring) that is unit-tested, plus a bot that replays
  perfect and sloppy runs so level edits can't silently break a level.
- Buildings procedural and instanced; Meshy for the courier (rigged: run, swing, fall, throw), parcel,
  rooftop props and anchors. Bloom, neon emissives, rain particles.
- Audio: WebAudio synth placeholders now, then either ElevenLabs output or synth for the final mix.
- **Leaderboards: the OpenGame SDK** (`api.opengame.gg` is explicitly allowed). docs.opengame.io is
  blocked from the build sandbox, so add it to the environment's allowed hosts to read the SDK docs.
- Cloudflare/Railway: only for stretch features (ghost replay of the #1 time). **First to cut.**

## ElevenLabs spike (half a day, around day 7)

Goal: decide whether the sponsor track is worth a paid month. The track rewards "voice, sound design or
a soundtrack that changes how the game feels to play"; the free Creator-month offer for entrants is
**all claimed**.

Try:
1. **Music**: generate one track per level at a fixed BPM, then check whether anchors can be placed on
   the beat. A beat-synced rhythm platformer is the strongest claim for "changes how the game feels".
2. **SFX**: grapple zip, swing whoosh, slow-mo drop, bullseye ding, fall, parcel thunk.
3. **Voice**: a dispatcher in your ear (level intros, "perfect!", "parcel lost").

Check: which of these the free tier allows, and its licence/attribution terms for a published game; the
cost of the cheapest tier that covers music; whether results can be baked into static files
(they can, so there are no runtime API calls or keys in the build). **Decision rule:** pay for one month
only if beat-synced music clearly lifts the game. Otherwise ship synth audio and skip the track.

## Schedule (today = 1 Dec)

| Days | Dates | Deliverable |
|---|---|---|
| 1–2 | Dec 1–2 | Project skeleton; **deploy a hello build with the OpenGame CLI** (prove the pipeline early); sim: spline runner, anchor events, timing grades, fall/respawn |
| 3–4 | Dec 3–4 | Grapple feel: swing, camera, perfect burst; level data format; greybox level 1; sim tests + bot |
| 5–6 | Dec 5–6 | Delivery shot: slow-mo, static + moving targets, accuracy scoring, results breakdown; start Meshy courier/props in the background |
| 7 | Dec 7 | First public build on OpenGame; playtest; **ElevenLabs spike** and decision |
| 8–10 | Dec 8–10 | Levels 1–5 (one new idea each) |
| 11–12 | Dec 11–12 | Finale; camera-angle experiments |
| 13–14 | Dec 13–14 | Art pass: city, lighting, bloom, rain, speed lines; Meshy models in; audio pass |
| 15 | Dec 15 | SDK leaderboards, menus, level select, saved progress |
| 16 | Dec 16 | Performance + window-size checks against the review list; medals if time |
| 17 | Dec 17 | Feature freeze, bug fixes, final deploy |
| 18 | Dec 18 | Buffer only (close is 11:59 pm PT) |

**Cut order if behind:** server ghosts → medal tiers → camera set pieces → occluders and 3+ target
deliveries → ElevenLabs.

## Stretch goals
Medal tiers (bronze/silver/gold/dev time) per level; ghost of your best (local) or the #1 time (server);
per-level camera styles.

## Open decisions
1. **Beat sync**: place anchors on the music's beat (rhythm platformer) or keep free timing?
2. **Ground stretches**: purely passive running, or one more input (e.g. Space to vault obstacles)?
   Passive stretches risk dead air, so keep them short either way.
3. **Timer during slow-mo**: run in game time (slow-mo is nearly free) or charge a fixed delivery cost?
   It decides whether rushing the shot saves time.
4. **Wrong key = miss** (proposed) vs no penalty for a wrong key inside the window.
5. **Name**, and where it lives: a new folder in Fantasia, deployed to OpenGame with their CLI.
