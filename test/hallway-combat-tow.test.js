"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { Tow, DEFAULTS, FT } = require("../src/hallway-combat/tow.js");

const DT = 1 / 60;
const HOOK = { x: -0.95, y: 0.78, z: -0.32 }; // where the knight's belt hook is, hallway scroll aside
const WALK = 2.4;

// A walking knight in the floor frame: the hook moves, the floor doesn't.
function rig(cfg) {
  const tow = new Tow(cfg);
  const k = { x: HOOK.x, t: 0 };
  tow.reset({ x: k.x, y: HOOK.y, z: HOOK.z });
  return {
    tow,
    k,
    run(sec, speed, onStep) {
      for (let i = 0; i < Math.round(sec / DT); i++) {
        k.x += (speed || 0) * DT;
        tow.step(DT, { x: k.x, y: HOOK.y, z: HOOK.z });
        if (onStep) onStep(tow, k);
      }
    },
  };
}

const hitchDist = (tow, k) => {
  const h = tow.hitch();
  return Math.hypot(h.x - k.x, h.z - HOOK.z);
};

function chainStats(tow) {
  let max = 0;
  let min = Infinity;
  for (let i = 0; i < tow.n; i++) {
    const a = tow.p[i];
    const b = tow.p[i + 1];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    max = Math.max(max, d / tow.rest);
    min = Math.min(min, d / tow.rest);
  }
  return { max, min };
}

test("the chain is about six feet (a knight's height) and made of links", () => {
  const t = new Tow();
  assert.ok(Math.abs(t.cfg.length - 6 * FT) < 1e-9);
  assert.ok(t.cfg.length > 2.0 && t.cfg.length < 2.4, "six feet is ~2.2 units next to a 2.2-unit knight");
  assert.ok(t.n >= 10);
});

test("walking: the cart is towed along, behind the knight, chain taut but never stretched", () => {
  const r = rig();
  let worst = 0;
  let aheadFrames = 0;
  r.run(10, WALK, (tow, k) => {
    worst = Math.max(worst, chainStats(tow).max);
    if (tow.cart.x > k.x) aheadFrames++;
  });
  assert.strictEqual(aheadFrames, 0, "the cart is never in front of the knight");
  assert.ok(worst < 1.12, "no link stretches more than 12% (got " + worst.toFixed(3) + ")");
  // after ten seconds the cart is still within the chain's reach of him: it has followed
  const d = hitchDist(r.tow, r.k);
  assert.ok(d > 1.4 && d <= r.tow.cfg.length * 1.03, "hitch is a chain's length away (" + d.toFixed(2) + ")");
  assert.ok(r.k.x - r.tow.cart.x < 4.2, "close enough to stay on screen beside him");
  assert.ok(r.tow.cart.z < HOOK.z, "on its own lane toward the back wall, not in his way");
});

test("stopping to fight: the cart coasts up, settles behind him and never reaches him", () => {
  const r = rig();
  r.run(5, WALK);
  let minGap = Infinity;
  r.run(6, 0, (tow, k) => {
    minGap = Math.min(minGap, k.x - tow.cart.x - tow.cfg.hitchX); // tongue tip to hook
  });
  assert.ok(minGap > 0.8, "stopped well short of the knight (" + minGap.toFixed(2) + ")");
  assert.ok(Math.hypot(r.tow.cart.vx, r.tow.cart.vz) < 0.05, "came to rest");
  const g = r.k.x - r.tow.cart.x;
  assert.ok(g > 1.5 && g < 4.2, "still next to and behind him (" + g.toFixed(2) + ")");
});

test("the chain never goes below the floor or through the cart's chassis", () => {
  const r = rig();
  const c = r.tow.cfg;
  let bad = 0;
  const probe = (tow) => {
    const ch = Math.cos(tow.cart.heading);
    const sh = Math.sin(tow.cart.heading);
    for (let i = 1; i < tow.n - 1; i++) {
      const q = tow.p[i];
      if (q.y < c.linkR - 1e-6) bad++;
      const rx = q.x - tow.cart.x;
      const rz = q.z - tow.cart.z;
      const u = rx * ch + rz * sh;
      const v = -rx * sh + rz * ch;
      if (Math.abs(u) < c.halfU - 0.05 && Math.abs(v) < c.halfV - 0.05 && q.y < c.chassisH - 0.05) bad++;
    }
  };
  for (let cycle = 0; cycle < 5; cycle++) {
    r.run(3, WALK, probe);
    r.run(3, 0, probe);
  }
  assert.strictEqual(bad, 0);
});

test("Sir Fish cannot fall: no force on the chain ever tips, lifts or flips the cart", () => {
  const r = rig();
  const c = r.tow.cfg;
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let maxLean = 0;
  const check = (tow) => {
    const h = tow.hitch();
    assert.strictEqual(h.y, c.hitchY, "the hitch is bolted to the cart: it never leaves its height");
    assert.ok(Number.isFinite(tow.cart.x) && Number.isFinite(tow.cart.z) && Number.isFinite(tow.cart.heading));
    maxLean = Math.max(maxLean, Math.hypot(tow.sway.f, tow.sway.s));
    for (const q of tow.p) assert.ok(Number.isFinite(q.x + q.y + q.z));
  };
  // violent, random, and aimed every which way: straight up, straight down, sideways, backwards
  for (let i = 0; i < 4000; i++) {
    const kick = rnd() < 0.05;
    const mag = kick ? 5 : 0.3;
    r.k.x += (rnd() - 0.5) * mag;
    const a = {
      x: r.k.x,
      y: HOOK.y + (kick ? (rnd() - 0.2) * 40 : (rnd() - 0.5) * 2), // yanked up into the rafters
      z: HOOK.z + (kick ? (rnd() - 0.5) * 5 : (rnd() - 0.5) * 0.4),
    };
    r.tow.step(DT, a);
    check(r.tow);
  }
  // an enormous one-frame yank, a teleport, and nonsense input
  r.tow.step(DT, { x: r.k.x + 1e4, y: 500, z: -300 });
  check(r.tow);
  r.tow.step(DT, { x: NaN, y: 1, z: 1 });
  r.tow.step(DT, { x: Infinity, y: 1, z: 1 });
  r.tow.step(-1, { x: 0, y: 1, z: 1 });
  check(r.tow);
  assert.ok(maxLean <= c.swayMax + 1e-9, "the rod's lean is hard-capped (" + maxLean.toFixed(4) + " <= " + c.swayMax + ")");
  assert.ok(c.swayMax < 0.15, "and the cap is a few degrees, nowhere near tipping");
});

test("a flat out sprint then a dead stop (and back) keeps the rod inside its lean cap", () => {
  const r = rig();
  let maxLean = 0;
  for (let i = 0; i < 6; i++) {
    r.run(1.5, 9, (t) => (maxLean = Math.max(maxLean, Math.hypot(t.sway.f, t.sway.s))));
    r.run(1.5, 0, (t) => (maxLean = Math.max(maxLean, Math.hypot(t.sway.f, t.sway.s))));
  }
  assert.ok(maxLean <= DEFAULTS.swayMax + 1e-9);
  assert.ok(maxLean > 0.005, "it does visibly sway when the cart lurches (" + maxLean.toFixed(3) + ")");
});

test("deterministic, and a re-lay puts the cart back behind the knight", () => {
  const a = rig();
  const b = rig();
  a.run(6, WALK);
  b.run(6, WALK);
  assert.deepStrictEqual(a.tow.cart, b.tow.cart);
  a.tow.reset({ x: 50, y: HOOK.y, z: HOOK.z });
  assert.ok(a.tow.cart.x < 50 && 50 - a.tow.cart.x < 4.2);
  assert.ok(Math.abs(50 - a.tow.hitch().x - a.tow.cfg.length * 0.9) < 0.05, "laid out a touch slack behind the hook");
});
