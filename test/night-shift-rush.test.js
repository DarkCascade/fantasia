"use strict";
const test = require("node:test");
const assert = require("node:assert");
const Rush = require("../src/night-shift-courier/rush.js");
const { RushWorld, TUNE } = Rush;

const DT = 1 / 60;

/**
 * Plays a level. `want(world)` returns the lane to press this frame (or undefined).
 * Stops at won / failed (or after maxSecs).
 */
function play(level, want, maxSecs) {
  const w = new RushWorld(level);
  const log = { events: [], minY: 99, maxAbsX: 0 };
  for (let i = 0; i < (maxSecs || 240) / DT; i++) {
    const lane = want(w);
    if (lane !== undefined) w.press(lane);
    w.step(DT);
    for (const e of w.drainEvents()) log.events.push(e);
    log.minY = Math.min(log.minY, w.d.p.y);
    log.maxAbsX = Math.max(log.maxAbsX, Math.abs(w.d.p.x));
    if (w.d.phase === "won" || w.d.phase === "failed") break;
  }
  return { w, log };
}
/** Presses the right key once the prompt's remaining fraction is <= `at`. */
const bot = (at) => (w) => (w.promptUp() && w.d.ratio <= at ? w.d.ring.lane : undefined);

test("four levels, each well formed and deterministic", () => {
  assert.strictEqual(Rush.count(), 4);
  let prevRings = 0;
  for (let i = 0; i < Rush.count(); i++) {
    const L = Rush.build(i);
    assert.strictEqual(L.lanes.length, L.rings);
    assert.strictEqual(L.wins.length, L.rings);
    assert.ok(L.rings > prevRings, "levels get longer");
    prevRings = L.rings;
    for (const l of L.lanes) assert.ok(l === -1 || l === 0 || l === 1);
    for (const lane of [-1, 0, 1]) assert.ok(L.lanes.includes(lane), "level " + i + " uses lane " + lane);
    for (let k = 1; k < L.wins.length; k++) assert.ok(L.wins[k] <= L.wins[k - 1] + 1e-9, "window never grows");
  }
  assert.deepStrictEqual(Rush.makeLanes(30, 5, { sweep: 0.3, pingpong: 0.2, repeat: 0.2 }), Rush.makeLanes(30, 5, { sweep: 0.3, pingpong: 0.2, repeat: 0.2 }));
  assert.deepStrictEqual(Rush.build(0).lanes.slice(0, 4), [0, -1, 1, 0], "level 1 opens W, A, D, W");
  assert.ok(Rush.build(3).wins[0] < Rush.build(0).wins[0], "later levels have shorter windows");
});

test("the first ring appears far away and its prompt is hidden", () => {
  const w = new RushWorld(0);
  const evs = w.drainEvents();
  assert.strictEqual(evs[0].t, "spawn");
  assert.ok(w.d.ring.z - w.d.p.z > 20);
  w.step(DT);
  assert.ok(w.d.ratio > 1, "prompt not up yet");
  assert.strictEqual(w.promptUp(), false);
});

test("early presses are ignored: no crash, no swing", () => {
  const w = new RushWorld(0);
  w.step(DT);
  assert.strictEqual(w.press(0), false);
  assert.strictEqual(w.press(-1), false);
  assert.strictEqual(w.press(1), false);
  assert.strictEqual(w.d.phase, "fly");
  assert.strictEqual(w.d.idx, 0);
});

test("the prompt shows once per ring, and gives the ring's whole window", () => {
  const L = Rush.build(0);
  const w = new RushWorld(L);
  let promptT = null;
  let missT = null;
  for (let i = 0; i < 20 / DT && missT === null; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) {
      if (e.t === "prompt") {
        assert.strictEqual(promptT, null, "one prompt");
        promptT = w.d.t;
        assert.strictEqual(e.key, "W");
      }
      if (e.t === "miss") missT = w.d.t;
    }
  }
  assert.ok(promptT !== null && missT !== null);
  assert.ok(Math.abs(missT - promptT - L.wins[0]) < 0.05, "window " + (missT - promptT) + " vs " + L.wins[0]);
});

test("the right key swings forward and the next ring appears", () => {
  const w = new RushWorld(0);
  while (!w.promptUp()) w.step(DT);
  w.drainEvents();
  const z0 = w.d.p.z;
  const first = w.d.ring;
  assert.strictEqual(w.press(first.lane), true);
  const evs = w.drainEvents();
  assert.ok(evs.some((e) => e.t === "hit"));
  assert.ok(evs.some((e) => e.t === "spawn" && e.i === 1), "next ring appears at once");
  assert.strictEqual(w.d.phase, "swing");
  assert.strictEqual(w.d.ring.i, 1);
  for (let i = 0; i < 4 / DT && w.d.phase === "swing"; i++) w.step(DT);
  assert.strictEqual(w.d.phase, "fly");
  assert.ok(w.d.p.z > first.z, "thrown forward past the first ring");
  assert.ok(w.d.p.z > z0 + 10);
  assert.strictEqual(w.promptUp(), false, "the new ring is not due yet");
  assert.strictEqual(w.d.idx, 1);
});

test("missing a ring crashes into a building on that ring's side, then fails", () => {
  for (const [level, laneIdx] of [[0, 1], [0, 2], [0, 0]]) {
    const L = Rush.build(level);
    const w = new RushWorld(L);
    // Clear the rings before laneIdx perfectly, then ignore the next one.
    let target = null;
    for (let i = 0; i < 120 / DT; i++) {
      if (w.d.ring && w.d.ring.i === laneIdx) {
        target = w.d.ring;
        break;
      }
      if (w.promptUp() && w.d.ratio <= 0.2) w.press(w.d.ring.lane);
      w.step(DT);
    }
    assert.ok(target, "reached ring " + laneIdx);
    let crashed = null;
    for (let i = 0; i < 20 / DT && w.d.phase !== "failed"; i++) {
      w.step(DT);
      for (const e of w.drainEvents()) if (e.t === "crash") crashed = e;
    }
    assert.strictEqual(w.d.phase, "failed");
    assert.strictEqual(w.d.failReason, "miss");
    assert.ok(crashed, "a crash event");
    const side = target.lane !== 0 ? target.lane : target.i % 2 ? 1 : -1;
    assert.strictEqual(crashed.side, side);
    assert.ok(Math.abs(crashed.x) > TUNE.streetHalf - 0.1, "hit the facade plane");
    assert.ok(crashed.y > 2, "above the street");
    assert.strictEqual(w.d.streak, 0);
  }
});

test("hitting the wrong key while the prompt is up crashes (toward the pressed side)", () => {
  const w = new RushWorld(0);
  while (!w.promptUp()) w.step(DT);
  assert.strictEqual(w.d.ring.lane, 0);
  w.press(-1);
  assert.strictEqual(w.d.phase, "crashing");
  assert.strictEqual(w.d.crash.side, -1);
  assert.strictEqual(w.d.failReason, "wrong");
});

test("a perfect-timing bot clears every level, with every rating PERFECT", () => {
  for (let i = 0; i < Rush.count(); i++) {
    const { w, log } = play(i, bot(0.15));
    assert.strictEqual(w.d.phase, "won", "level " + i + " ended " + w.d.phase);
    const r = w.d.result;
    assert.strictEqual(r.total, Rush.build(i).rings);
    assert.strictEqual(r.perfect, r.total);
    assert.strictEqual(r.stars, 3);
    assert.strictEqual(r.bestStreak, r.total);
    assert.strictEqual(log.events.filter((e) => e.t === "hit").length, r.total);
    assert.ok(log.minY > 8, "never swings down toward the street (min y " + log.minY.toFixed(1) + ")");
    assert.ok(log.maxAbsX < TUNE.streetHalf - 2, "stays inside the street");
    assert.ok(r.time < Rush.build(i).par * 1.6, "time " + r.time.toFixed(1) + " near par " + Rush.build(i).par);
  }
});

test("pressing as soon as the prompt appears also works (and scores less)", () => {
  const eager = play(1, bot(1)).w;
  const late = play(1, bot(0.15)).w;
  assert.strictEqual(eager.d.phase, "won");
  assert.strictEqual(eager.d.ok, eager.level.rings);
  assert.strictEqual(eager.d.result.stars, 1);
  assert.ok(late.d.score > eager.d.score * 1.4);
});

test("a swing is smooth from the very start of the window to the very end", () => {
  // Press at every point of the window: the courier must stay above the street and in the canyon,
  // and end the swing about where a cruise would have him (height back at flyY).
  for (const at of [1, 0.8, 0.6, 0.4, 0.2, 0.02]) {
    const { w, log } = play(0, bot(at));
    assert.strictEqual(w.d.phase, "won", "press at " + at);
    assert.ok(log.minY > 8, "press at " + at + " min y " + log.minY.toFixed(2));
    assert.ok(log.maxAbsX < TUNE.streetHalf - 2);
  }
  const w = new RushWorld(0);
  while (!w.promptUp()) w.step(DT);
  const y0 = w.d.p.y;
  w.press(w.d.ring.lane);
  let last = { ...w.d.p };
  let maxJump = 0;
  for (let i = 0; i < 4 / DT && w.d.phase === "swing"; i++) {
    w.step(DT);
    maxJump = Math.max(maxJump, Math.hypot(w.d.p.x - last.x, w.d.p.y - last.y, w.d.p.z - last.z));
    last = { ...w.d.p };
  }
  assert.ok(maxJump < 1.1, "no teleports, biggest per-frame move " + maxJump.toFixed(2));
  assert.ok(Math.abs(w.d.p.y - y0) < 0.5, "height back where it began");
});

test("score: the streak multiplies PERFECT hits, and a crash resets it", () => {
  const w = new RushWorld(0);
  const pts = [];
  while (pts.length < 3) {
    if (w.promptUp() && w.d.ratio <= 0.15) w.press(w.d.ring.lane);
    w.step(DT);
    for (const e of w.drainEvents()) if (e.t === "hit") pts.push(e.pts);
  }
  assert.deepStrictEqual(pts, [150, 165, 180], "100 x 1.5 PERFECT x (1 + 0.1 per streak)");
  assert.strictEqual(w.d.streak, 3);
  while (!w.promptUp()) w.step(DT);
  w.press(w.d.ring.lane === 1 ? -1 : 1); // wrong key
  assert.strictEqual(w.d.streak, 0);
  assert.strictEqual(w.d.bestStreak, 3);
});

test("stars: all clean = 3, mostly late-ish = 2, just clearing = 1", () => {
  assert.strictEqual(play(0, bot(0.15)).w.d.result.stars, 3);
  assert.strictEqual(play(0, bot(0.45)).w.d.result.stars, 2);
  assert.strictEqual(play(0, bot(1)).w.d.result.stars, 1);
});
