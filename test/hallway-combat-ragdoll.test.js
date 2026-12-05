"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { Ragdoll, DEFAULTS, corners, mulberry32 } = require("../src/hallway-combat/ragdoll.js");

const DT = 1 / 60;

// A little stand-in for the orc: a core with a head, two arms and two legs,
// every part made of a few meshes ("children") that the burst scatters.
function build(seed, opts) {
  const rd = new Ragdoll({ rng: mulberry32(seed), config: opts && opts.config });
  const g = rd.createGroup();
  const kids = (n, hx, hy) =>
    Array.from({ length: n }, (_, i) => ({ ox: (i - (n - 1) / 2) * 0.1, oy: (i % 2) * 0.1, oz: 0, hx: hx, hy: hy, data: { n: i } }));
  const core = rd.addBody(g, { tag: "core", core: true, x: 0, y: 1.3, z: 0.1, hx: 0.4, hy: 0.7, children: kids(8, 0.3, 0.25) });
  const parts = {
    head: rd.addBody(g, { tag: "head", x: 0.2, y: 2.4, z: 0.1, hx: 0.3, hy: 0.25, children: kids(4, 0.1, 0.1) }),
    armW: rd.addBody(g, { tag: "armW", x: 0.1, y: 1.6, z: -0.6, hx: 0.2, hy: 0.6, children: kids(4, 0.12, 0.2) }),
    armO: rd.addBody(g, { tag: "armO", x: 0.1, y: 1.6, z: 0.8, hx: 0.15, hy: 0.4, children: kids(3, 0.1, 0.2) }),
    legB: rd.addBody(g, { tag: "legB", x: 0, y: 0.45, z: -0.2, hx: 0.2, hy: 0.45, children: kids(2, 0.15, 0.2) }),
    legF: rd.addBody(g, { tag: "legF", x: 0, y: 0.45, z: 0.4, hx: 0.2, hy: 0.45, children: kids(2, 0.15, 0.2) }),
  };
  rd.joint(g, core, parts.head, 0.2, 2.1);
  rd.joint(g, core, parts.armW, 0.1, 1.9);
  rd.joint(g, core, parts.armO, 0.1, 1.9);
  rd.joint(g, core, parts.legB, 0, 0.8);
  rd.joint(g, core, parts.legF, 0, 0.8);
  rd.launch(g, { vx: 3.4, vy: 8, w: -4.5 });
  return { rd, g, core, parts };
}

function simulate(seed, seconds, onStep) {
  const s = build(seed);
  const log = { events: [], t: 0 };
  for (let i = 0; i < seconds / DT && (s.rd.bodies.length || s.rd.groups.length); i++) {
    s.rd.step(DT, 0);
    log.t = (i + 1) * DT;
    for (const e of s.rd.drainEvents()) log.events.push(Object.assign({ t: log.t }, e));
    if (onStep) onStep(s, log);
  }
  return Object.assign(s, { log });
}

const count = (log, type) => log.events.filter((e) => e.type === type).length;

test("the burst fires once, at the fuse (or when the core slams the floor first)", () => {
  const { log } = simulate(1, 8);
  const bursts = log.events.filter((e) => e.type === "burst");
  assert.strictEqual(bursts.length, 1);
  assert.ok(bursts[0].t <= DEFAULTS.fuse + 0.05, "burst at " + bursts[0].t);
  assert.ok(bursts[0].t > 0.2, "too early to have read as a flight: " + bursts[0].t);
});

test("before the burst the parts stay pinned together", () => {
  let worst = 0;
  simulate(2, 8, (s, log) => {
    if (count(log, "burst")) return;
    for (const j of s.rd.joints) {
      const pa = rot(j.la, j.a.ang, j.a);
      const pb = rot(j.lb, j.b.ang, j.b);
      worst = Math.max(worst, Math.hypot(pa.x - pb.x, pa.y - pb.y));
    }
  });
  assert.ok(worst < 0.12, "a joint stretched to " + worst.toFixed(3));
});

function rot(l, ang, b) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: b.x + l.x * c - l.y * s, y: b.y + l.x * s + l.y * c };
}

test("the burst splits every part into its meshes: ~19 pieces from 6 bodies", () => {
  const { log } = simulate(3, 8);
  const splits = log.events.filter((e) => e.type === "split");
  assert.strictEqual(splits.length, 6);
  const chunks = splits.reduce((n, e) => n + e.chunks.length, 0);
  assert.strictEqual(chunks, 8 + 4 + 4 + 3 + 2 + 2);
});

test("every piece poofs, exactly once, and nothing is left lingering", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const s = simulate(seed, 12);
    const splits = s.log.events.filter((e) => e.type === "split");
    const chunks = splits.reduce((n, e) => n + e.chunks.length, 0);
    assert.strictEqual(count(s.log, "poof"), chunks, "seed " + seed);
    assert.strictEqual(count(s.log, "done"), 1, "seed " + seed);
    assert.strictEqual(s.rd.bodies.length, 0);
    assert.strictEqual(s.rd.groups.length, 0);
    const ids = s.log.events.filter((e) => e.type === "poof").map((e) => e.id);
    assert.strictEqual(new Set(ids).size, ids.length, "a piece poofed twice");
    assert.ok(s.log.t < 5.5, "seed " + seed + " took " + s.log.t.toFixed(2) + "s to clear");
  }
});

test("pieces really land before they poof, and the whole thing reads in about two seconds", () => {
  const s = simulate(4, 12);
  const poofed = s.log.events.filter((e) => e.type === "poof");
  const landed = new Set(s.log.events.filter((e) => e.type === "land").map((e) => e.id));
  const landedFirst = poofed.filter((e) => landed.has(e.id)).length;
  assert.ok(landedFirst >= poofed.length * 0.85, landedFirst + " of " + poofed.length + " landed before poofing");
  const last = Math.max(...poofed.map((e) => e.t));
  assert.ok(last > 1.2 && last < 4.2, "last poof at " + last.toFixed(2));
});

test("nothing sinks through the floor or leaves the slab", () => {
  let lowest = Infinity;
  let zmin = Infinity;
  let zmax = -Infinity;
  simulate(5, 12, (s) => {
    for (const b of s.rd.bodies) {
      for (const k of corners(b)) lowest = Math.min(lowest, b.y + k.ry);
      zmin = Math.min(zmin, b.z);
      zmax = Math.max(zmax, b.z);
    }
  });
  assert.ok(lowest > -0.05, "a corner reached y=" + lowest.toFixed(3));
  assert.ok(zmin >= DEFAULTS.zMin - 1e-9 && zmax <= DEFAULTS.zMax + 1e-9, "z range " + zmin + ".." + zmax);
});

test("the burst scatters: pieces end up spread over a wide patch of floor", () => {
  const s = simulate(6, 12);
  const xs = s.log.events.filter((e) => e.type === "poof").map((e) => e.x);
  const zs = s.log.events.filter((e) => e.type === "poof").map((e) => e.z);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 2, "x spread " + (Math.max(...xs) - Math.min(...xs)).toFixed(2));
  assert.ok(Math.max(...zs) - Math.min(...zs) > 1, "z spread " + (Math.max(...zs) - Math.min(...zs)).toFixed(2));
});

test("the orc is flung backward: the core travels in +x and ends well past where it stood", () => {
  const s = simulate(7, 12);
  const bursts = s.log.events.filter((e) => e.type === "burst");
  assert.ok(bursts[0].x > 1.0, "burst at x=" + bursts[0].x.toFixed(2));
  assert.ok(bursts[0].y > 1.3, "burst should happen in the air, y=" + bursts[0].y.toFixed(2));
});

test("gold: a worthwhile haul, mostly from the bigger pieces, tallied in the done event", () => {
  const s = simulate(8, 12);
  const done = s.log.events.find((e) => e.type === "done");
  const sum = s.log.events.filter((e) => e.type === "poof").reduce((n, e) => n + e.value, 0);
  assert.strictEqual(done.gold, sum);
  assert.ok(sum >= 15 && sum <= 120, "gold per orc " + sum);
});

test("the hallway scroll carries debris with it (shiftX)", () => {
  const a = build(9);
  const b = build(9);
  for (let i = 0; i < 30; i++) {
    a.rd.step(DT, 0);
    b.rd.step(DT, 0.04); // still before the burst, so the core is a single live body
  }
  assert.strictEqual(a.rd.bodies.length, 6);
  assert.ok(Math.abs(a.core.x - b.core.x - 30 * 0.04) < 0.02, "debris should shift by the scrolled distance");
});

test("determinism: the same seed gives the same shower", () => {
  const a = simulate(11, 12);
  const b = simulate(11, 12);
  assert.deepStrictEqual(a.log.events, b.log.events);
});
