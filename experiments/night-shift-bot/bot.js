/*
 * Night Shift Courier — planning bot.
 *
 *   node experiments/night-shift-bot/bot.js [leg|all] [seed] [--upgrades] [--out file.json] [--quiet]
 *
 * A random-shooting receding-horizon planner: at every decision it clones the
 * real sim, rolls N random action scripts (run / jump / air-jump / grapple +
 * release / air-brake / slide) H frames ahead, scores where each ends up, and
 * plays the best script's first K frames on the real world. It is not a human,
 * but "a bot with this little foresight can finish the leg" is the proof that
 * the level is winnable, and its time / integrity set the par numbers.
 *
 * It also records the inputs it played (`--out`) so test/ can replay a win.
 */
"use strict";
const { World, TUNE } = require("../../src/night-shift-courier/sim.js");

// Ablations (set from the CLI): prove a mechanic is actually needed.
const ABLATE = { grapple: false, brake: false, airjump: false };

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One frame of the bot's input, as plain data (so it can be replayed). */
function applyFrame(w, f) {
  w.setInput({ left: !!f.l, right: !!f.r, brake: !!f.b, jumpHeld: !!f.jh });
  if (f.j) w.pressJump();
  if (f.jr) w.releaseJump();
  if (f.g) w.pressGrapple(f.g[0], f.g[1]);
  if (f.gr) w.releaseGrapple();
  if (f.t) w.pressToss();
}

function makeScript(rng, w, H) {
  const d = w.d;
  const S = { H, dir: 1, jumps: [], hold: [], brake: [], g: null };
  const r = rng();
  S.dir = r < 0.82 ? 1 : r < 0.9 ? 0 : r < 0.94 ? -1 : 1;
  // jumps
  const nj = rng() < 0.6 ? 1 : rng() < 0.5 ? 2 : 0;
  for (let i = 0; i < nj; i++) {
    S.jumps.push(Math.floor(rng() * 60) + (i ? 12 : 0));
    S.hold.push(8 + Math.floor(rng() * 24));
  }
  S.jumps.sort((a, b) => a - b);
  // brakes
  const nb = !ABLATE.brake && rng() < 0.25 ? 1 : 0;
  for (let i = 0; i < nb; i++) {
    const a = Math.floor(rng() * 80);
    S.brake.push([a, a + 6 + Math.floor(rng() * 50)]);
  }
  // grapple
  if (!ABLATE.grapple && rng() < 0.55) {
    const vis = w.visibleAnchors().filter((v) => v.inRange);
    // anchors a bit further ahead are also interesting: consider all that will be in range soon
    const all = w.level.anchors.map((a, i) => i).filter((i) => {
      const p = w.anchorPos(i);
      return p.x > d.p.x - 80 && p.x < d.p.x + w.range() * 1.6;
    });
    const pool = vis.length && rng() < 0.7 ? vis.map((v) => v.i) : all;
    if (pool.length) {
      const at = Math.floor(rng() * 70);
      S.g = { ai: pool[Math.floor(rng() * pool.length)], at, rel: at + 10 + Math.floor(rng() * 70), tap: rng() < 0.12 };
      if (S.g.tap) S.g.rel = at + 4;
    }
  }
  return S;
}

/** The frame input a script asks for at relative frame k. `tossOK` = auto-toss policy. */
function scriptFrame(S, k, w) {
  const f = { r: S.dir > 0, l: S.dir < 0, jh: false, b: false };
  for (let i = 0; i < S.jumps.length; i++) {
    if (k === S.jumps[i]) f.j = true;
    if (k >= S.jumps[i] && k < S.jumps[i] + S.hold[i]) f.jh = true;
    if (k === S.jumps[i] + S.hold[i]) f.jr = true;
  }
  for (const [a, b] of S.brake) if (k >= a && k < b) f.b = true;
  if (S.g) {
    if (k === S.g.at) {
      const p = w.anchorPos(S.g.ai);
      f.g = [p.x, p.y];
    }
    if (k === S.g.rel) f.gr = true;
  }
  return f;
}

/** Throw a parcel the moment a chute is close and we're moving (drive-by). */
function tossPolicy(w) {
  const d = w.d;
  if (!d.parcels.length) return false;
  const p = d.p;
  const cx = p.x;
  const cy = p.y - p.h / 2;
  for (let i = 0; i < w.level.chutes.length; i++) {
    if (d.served[i]) continue;
    const c = w.level.chutes[i];
    if (Math.hypot(c.x - cx, c.y - 40 - cy) < 150 && (!p.onGround || Math.abs(p.vx) > 150)) return true;
  }
  return false;
}

function evaluate(w0, S, H, startX) {
  const w = w0.clone();
  w.record = false;
  for (let k = 0; k < H; k++) {
    const f = scriptFrame(S, k, w);
    if (tossPolicy(w)) f.t = true;
    applyFrame(w, f);
    w.step(1 / 60);
    if (w.d.phase !== "play") break;
  }
  const d = w.d;
  if (d.phase === "failed") return -1e9;
  let score = d.p.x - 6 * (100 - d.integrity) + d.tips * 1.5 - 900 * d.stats.falls;
  if (d.phase === "won") score += 1e6 - d.time * 10;
  // Don't hang in the air when something is below: prefer being grounded/roped at the end.
  if (d.p.y > w.level.killY - 60) score -= 5000;
  // Waiting is only good if it makes progress later; slight preference for moving on.
  return score;
}

function runLeg(legIndex, seed, opts) {
  opts = opts || {};
  const rng = mulberry(seed);
  const w = new World(legIndex, { upgrades: opts.upgrades || {}, record: false });
  const H = opts.H || 110;
  const K = opts.K || 14;
  const N = opts.N || 140;
  const maxFrames = (opts.maxSec || 240) * 60;
  const log = [];
  let frames = 0;
  let best = null;
  let stuck = 0;
  let lastX = w.d.p.x;
  while (w.d.phase === "play" && frames < maxFrames) {
    let bestS = null;
    let bestV = -Infinity;
    // Carry the previous plan's tail forward.
    const cand = [];
    for (let i = 0; i < N; i++) cand.push(makeScript(rng, w, H));
    if (best) cand.push(best);
    for (const S of cand) {
      const v = evaluate(w, S, H, w.d.p.x);
      if (v > bestV) {
        bestV = v;
        bestS = S;
      }
    }
    for (let k = 0; k < K && w.d.phase === "play"; k++) {
      const f = scriptFrame(bestS, k, w);
      if (tossPolicy(w)) f.t = true;
      applyFrame(w, f);
      log.push(f);
      w.step(1 / 60);
      frames++;
    }
    // Shift the plan by K frames for the next decision.
    best = shiftScript(bestS, K);
    if (frames % 600 === 0 && !opts.quiet) {
      const p = w.d.p;
      console.log(`  leg ${legIndex + 1}  t=${(frames / 60).toFixed(0)}s x=${p.x.toFixed(0)} y=${p.y.toFixed(0)} integrity=${w.d.integrity.toFixed(0)} delivered=${w.d.delivered}`);
    }
    if (Math.abs(w.d.p.x - lastX) < 30) stuck++;
    else stuck = 0;
    lastX = w.d.p.x;
  }
  return { world: w, frames, log, won: w.d.phase === "won" };
}

function shiftScript(S, K) {
  const T = Object.assign({}, S);
  T.jumps = S.jumps.map((j) => j - K);
  T.brake = S.brake.map(([a, b]) => [a - K, b - K]);
  T.g = S.g ? Object.assign({}, S.g, { at: S.g.at - K, rel: S.g.rel - K }) : null;
  const keep = [];
  T.jumps.forEach((j, i) => {
    if (j + S.hold[i] >= 0) keep.push(i);
  });
  T.hold = keep.map((i) => S.hold[i]);
  T.jumps = keep.map((i) => T.jumps[i]);
  if (T.g && T.g.rel < 0) T.g = null;
  return T;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(n);
  const val = (n) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
  const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--out", "--max", "--replays"].includes(args[i - 1])));
  const legArg = pos[0] || "all";
  const seed = Number(pos[1] || 1);
  if (flag("--no-grapple")) ABLATE.grapple = true;
  if (flag("--no-brake")) ABLATE.brake = true;
  const upgrades = flag("--upgrades") ? { harness: true, coil: true, reel: true } : {};
  const Levels = require("../../src/night-shift-courier/levels.js");
  const legs = legArg === "all" ? [...Array(Levels.count()).keys()] : [Number(legArg) - 1];
  const out = {};
  for (const L of legs) {
    const t0 = Date.now();
    const r = runLeg(L, seed, { upgrades, quiet: flag("--quiet"), maxSec: Number(val("--max") || 200) });
    const d = r.world.d;
    console.log(
      `leg ${L + 1}: ${r.won ? "WON" : d.phase.toUpperCase()}  game-time ${d.time.toFixed(1)}s (par ${r.world.level.par})  ` +
        `integrity ${d.integrity.toFixed(0)}  delivered ${d.delivered}/${r.world.level.cargo.length}  falls ${d.stats.falls}  ` +
        `swings ${d.stats.swings}  [${((Date.now() - t0) / 1000).toFixed(0)}s wall]`
    );
    out[L] = { won: r.won, log: r.log };
  }
  if (val("--out")) require("fs").writeFileSync(val("--out"), JSON.stringify(out));
  if (val("--replays")) {
    // Merge each won leg's compact replay into one file the unit tests replay.
    const fs = require("fs");
    const file = val("--replays");
    const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    for (const L of Object.keys(out)) if (out[L].won) all[L] = { upgrades, runs: encode(out[L].log) };
    fs.writeFileSync(file, JSON.stringify(all));
  }
}

/** Compact run-length encoding of a played log, for test/night-shift-replays.json. */
function encode(log) {
  const runs = [];
  let last = null;
  for (const f of log) {
    const mask = (f.l ? 1 : 0) | (f.r ? 2 : 0) | (f.b ? 4 : 0) | (f.jh ? 8 : 0) | (f.j ? 16 : 0) | (f.jr ? 32 : 0) | (f.g ? 64 : 0) | (f.gr ? 128 : 0) | (f.t ? 256 : 0);
    const gx = f.g ? Math.round(f.g[0] * 100) / 100 : 0;
    const gy = f.g ? Math.round(f.g[1] * 100) / 100 : 0;
    if (last && last[0] === mask && last[1] === gx && last[2] === gy && !(mask & (16 | 32 | 64 | 128 | 256))) last[3]++;
    else {
      last = [mask, gx, gy, 1];
      runs.push(last);
    }
  }
  return runs;
}
function decode(runs) {
  const out = [];
  for (const [m, gx, gy, n] of runs) {
    for (let i = 0; i < n; i++) {
      const f = { l: !!(m & 1), r: !!(m & 2), b: !!(m & 4), jh: !!(m & 8) };
      if (m & 16) f.j = true;
      if (m & 32) f.jr = true;
      if (m & 64) f.g = [gx, gy];
      if (m & 128) f.gr = true;
      if (m & 256) f.t = true;
      out.push(f);
    }
  }
  return out;
}

module.exports = { runLeg, applyFrame, encode, decode };
