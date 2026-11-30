"use strict";
const test = require("node:test");
const assert = require("node:assert");
const Levels = require("../src/night-shift-courier/levels.js");
const { World, Campaign, TUNE, CARGO, UPGRADES } = require("../src/night-shift-courier/sim.js");
const { decode, applyFrame } = require("../experiments/night-shift-bot/bot.js");
const replays = require("./night-shift-replays.json");

const DT = 1 / 60;

/** A tiny custom level: fn(builder) lays it out, meta overrides the defaults. */
function mk(fn, meta) {
  const B = Levels.Builder("t");
  fn(B);
  return Levels.finalize(B.L, Object.assign({ title: "t", subtitle: "", cargo: ["standard"], par: 30 }, meta || {}));
}
const flat = (meta) => new World(mk((B) => B.start(2000, 500).finish(300), meta));
function run(w, secs, input) {
  if (input) w.setInput(input);
  for (let i = 0; i < Math.round(secs / DT); i++) w.step(DT);
}
function events(w, type) {
  return w.drainEvents().filter((e) => e.t === type);
}

/* ------------------------------------------------------------------ */
/*  The shipped legs                                                    */
/* ------------------------------------------------------------------ */

test("five legs, each well formed", () => {
  assert.strictEqual(Levels.count(), 5);
  for (let i = 0; i < 5; i++) {
    const L = Levels.build(i);
    assert.ok(L.start && L.finish && L.spire, `leg ${i + 1} has a start, a finish and a spire`);
    assert.ok(L.chutes.length >= 4, `leg ${i + 1} has chutes`);
    assert.strictEqual(L.cargo.length, L.chutes.length, "one parcel per chute");
    assert.ok(L.par > 20);
    assert.ok(L.checkpoints.length >= 3, "start + checkpoints");
    assert.strictEqual(L.checkpoints[0].sx, L.start.x, "checkpoint 0 is the start");
    for (let c = 1; c < L.checkpoints.length; c++) assert.ok(L.checkpoints[c].x > L.checkpoints[c - 1].x);
    for (const r of L.solids.filter((s) => s.roof && !s.alley)) assert.ok(r.y > 150 && r.y < L.killY - 150, `roof y ${r.y} in range`);
    for (const c of L.cargo) assert.ok(CARGO[c], "known cargo kind " + c);
    // every anchor is reachable from some roof edge: within grapple range of a rooftop
    for (const a of L.anchors) {
      const near = L.solids.some((s) => s.roof && a.x > s.x - 380 && a.x < s.x + s.w + 380 && s.y - a.y < 520 && s.y - a.y > -200);
      assert.ok(near, "anchor near a roof");
    }
  }
});

test("each leg's cargo and mechanics match its brief", () => {
  const kinds = (i) => new Set(Levels.build(i).cargo);
  assert.deepStrictEqual([...kinds(0)], ["standard"]);
  assert.deepStrictEqual([...kinds(1)], ["heavy"]);
  assert.deepStrictEqual([...kinds(2)], ["fragile"]);
  assert.deepStrictEqual([...kinds(3)], ["light"]);
  assert.ok(kinds(4).size >= 3, "leg 5 mixes cargo");
  assert.ok(Levels.build(1).anchors.some((a) => a.move), "leg 2 has moving crane hooks");
  assert.ok(Levels.build(1).awnings.length > 0, "leg 2 has awnings");
  assert.ok(Levels.build(2).glass.length > 0, "leg 3 has skylights");
  assert.ok(Levels.build(3).vents.length > 0 && Levels.build(3).winds.length > 0, "leg 4 has vents and crosswinds");
  const l5 = Levels.build(4);
  assert.ok(l5.anchors.some((a) => a.move) && l5.glass.length && l5.gates.length, "leg 5 combines moving anchors, glass and gates");
});

test("the bot's recorded runs still win every leg (physics + levels regression)", () => {
  for (let i = 0; i < 5; i++) {
    const rep = replays[i];
    assert.ok(rep, `a replay exists for leg ${i + 1}`);
    const w = new World(i, { upgrades: rep.upgrades || {}, record: false });
    const log = decode(rep.runs);
    for (const f of log) {
      applyFrame(w, f);
      w.step(DT);
      if (w.d.phase !== "play") break;
    }
    assert.strictEqual(w.d.phase, "won", `leg ${i + 1} replay wins (got ${w.d.phase})`);
    assert.strictEqual(w.d.delivered, w.level.cargo.length, "and delivers everything");
    assert.ok(w.d.result.stars >= 2);
  }
});

test("a courier who just stands there delivers nothing and never wins", () => {
  const w = new World(0);
  run(w, 20, {});
  assert.strictEqual(w.d.phase, "play");
  assert.strictEqual(w.d.delivered, 0);
  assert.ok(w.d.p.onGround);
});

test("simulation is deterministic", () => {
  const log = decode(replays[1].runs);
  const a = new World(1, { record: false });
  const b = new World(1, { record: false });
  for (let i = 0; i < 900; i++) {
    applyFrame(a, log[i]);
    applyFrame(b, log[i]);
    a.step(DT);
    b.step(DT);
  }
  assert.deepStrictEqual(a.d.p, b.d.p);
  assert.strictEqual(a.d.integrity, b.d.integrity);
});

test("clone() is independent of the original", () => {
  const w = flat();
  const c = w.clone();
  run(c, 1, { right: true });
  assert.ok(c.d.p.x > w.d.p.x + 100);
  assert.strictEqual(w.d.t, 0);
});

/* ------------------------------------------------------------------ */
/*  Movement                                                            */
/* ------------------------------------------------------------------ */

test("run accelerates to the run speed and stops with friction", () => {
  const w = flat();
  run(w, 1, { right: true });
  assert.ok(Math.abs(w.d.p.vx - TUNE.runMax) < 1);
  run(w, 1, { right: false });
  assert.strictEqual(w.d.p.vx, 0);
});

test("jump height is ~100 px, and a second jump adds more", () => {
  const w = flat();
  const y0 = w.d.p.y;
  w.pressJump();
  let apex = 0;
  for (let i = 0; i < 60; i++) {
    w.step(DT);
    apex = Math.max(apex, y0 - w.d.p.y);
  }
  assert.ok(apex > 90 && apex < 115, "single jump apex " + apex);

  const w2 = flat();
  w2.pressJump();
  run(w2, 0.35);
  w2.pressJump();
  let apex2 = 0;
  for (let i = 0; i < 80; i++) {
    w2.step(DT);
    apex2 = Math.max(apex2, y0 - w2.d.p.y);
  }
  assert.ok(apex2 > apex + 60, "double jump goes higher: " + apex2);
  // ...but only one extra jump per airtime.
  const w3 = flat();
  w3.pressJump();
  run(w3, 0.2);
  w3.pressJump();
  run(w3, 0.2);
  const vy = w3.d.p.vy;
  w3.pressJump();
  run(w3, DT);
  assert.ok(w3.d.p.vy > vy - 100, "a third jump does nothing");
});

test("releasing jump early cuts the jump short", () => {
  const w = flat();
  const y0 = w.d.p.y;
  w.pressJump();
  run(w, 0.05);
  w.releaseJump();
  let apex = 0;
  for (let i = 0; i < 50; i++) {
    w.step(DT);
    apex = Math.max(apex, y0 - w.d.p.y);
  }
  assert.ok(apex < 70, "short hop " + apex);
});

test("heavier cargo falls faster, lanterns float", () => {
  const drop = (kind) => {
    const w = flat({ cargo: [kind] });
    w.d.p.y = 200; // start in the air
    w.d.p.onGround = false;
    run(w, 0.4);
    return w.d.p.y - 200;
  };
  assert.ok(drop("heavy") > drop("standard"));
  assert.ok(drop("light") < drop("standard"));
});

test("sliding fits under a low beam (and crawls on through it); standing does not", () => {
  const lvl = () => new World(mk((B) => B.start(1000, 500).tunnel(300, 240, 400).finish(300)));
  const w = lvl();
  w.d.p.x = 1050;
  run(w, 0.7, { right: true });
  w.setInput({ brake: true });
  run(w, 0.05);
  assert.ok(w.d.p.sliding, "starts a slide at speed");
  assert.strictEqual(w.d.p.h, TUNE.slideH);
  run(w, 4, { right: true, brake: true });
  assert.ok(w.d.p.x > 1545, "slid and crawled under the beam, x=" + w.d.p.x);
  assert.strictEqual(w.d.phase, "play");
  run(w, 0.5, { right: true, brake: false });
  assert.ok(!w.d.p.sliding && w.d.p.h === TUNE.standH, "stands up again once clear");
  // a courier who doesn't slide is stopped by the beam
  const w2 = lvl();
  w2.d.p.x = 1050;
  run(w2, 3.5, { right: true });
  assert.ok(w2.d.p.x < 1300, "walking into the beam stops you, x=" + w2.d.p.x);
  // and never gets stuck: a roofed-in courier can always creep on
  const w3 = lvl();
  w3.d.p.x = 1300;
  w3.startSlide();
  run(w3, 3, { right: true });
  assert.ok(w3.d.p.x > 1545, "crawl works from a standstill, x=" + w3.d.p.x);
});

test("an awning lets a slide pick up speed", () => {
  const mkA = () => new World(mk((B) => B.start(600, 400).awning(400, 160, 200, 40, 600).finish(300)));
  const w = mkA();
  w.d.p.x = 560;
  run(w, 0.1, { right: true });
  run(w, 0.9, { right: true, brake: true });
  const slid = w.d.p.vx;
  const w2 = mkA();
  w2.d.p.x = 560;
  run(w2, 1.0, { right: true });
  assert.ok(slid > w2.d.p.vx || w.d.p.x > w2.d.p.x - 5, "sliding a slope is at least as fast: " + slid + " vs " + w2.d.p.vx);
  assert.ok(w.d.p.onGround === false || w.d.p.y > 400, "we went down the awning");
});

/* ------------------------------------------------------------------ */
/*  Grapple                                                             */
/* ------------------------------------------------------------------ */

const ringLevel = (rx, ry, extra) =>
  mk((B) => {
    B.start(1500, 500);
    B.ring(rx, ry);
    B.finish(300);
    if (extra) extra(B);
  });

test("aimTarget picks the ring nearest the cursor inside range, nothing otherwise", () => {
  const w = new World(ringLevel(300, 300));
  w.aim(300, 300);
  assert.strictEqual(w.aimTarget(), 0);
  w.aim(700, 100); // cursor nowhere near
  assert.strictEqual(w.aimTarget(), -1);
  const far = new World(ringLevel(900, 300));
  far.aim(900, 300);
  assert.strictEqual(far.aimTarget(), -1, "out of the 380 px range");
});

test("Extended Coil adds 25% range", () => {
  const lvl = ringLevel(110 + 420, 320); // ~420 px away: out of base range, inside coil range
  const base = new World(lvl);
  base.aim(530, 320);
  const coil = new World(lvl, { upgrades: { coil: true } });
  coil.aim(530, 320);
  assert.strictEqual(base.aimTarget(), -1);
  assert.strictEqual(coil.aimTarget(), 0);
  assert.ok(coil.range() > base.range() * 1.24);
  assert.ok(coil.seeRange() > coil.range(), "rings highlight earlier");
});

test("a ring behind a wall can't be grappled", () => {
  const lvl = mk((B) => {
    B.start(1500, 500);
    B.L.solids.push({ x: 180, y: 250, w: 30, h: 260 });
    B.ring(300, 330);
    B.finish(300);
  });
  const w = new World(lvl);
  w.aim(300, 330);
  assert.strictEqual(w.aimTarget(), -1);
});

test("hold = swing: the rope never stretches and release launches", () => {
  const w = new World(ringLevel(380, 300));
  w.pressJump();
  run(w, 0.25, { right: true });
  assert.ok(w.pressGrapple(380, 300), "tether fired");
  assert.strictEqual(w.d.rope.mode, "swing");
  const len = w.d.rope.len;
  let maxStretch = 0;
  for (let i = 0; i < 90; i++) {
    w.step(DT);
    if (!w.d.rope) break;
    const A = w.anchorPos(0);
    const dist = Math.hypot(w.d.p.x - A.x, w.d.p.y - w.d.p.h / 2 - A.y);
    maxStretch = Math.max(maxStretch, dist - len);
  }
  assert.ok(maxStretch < 4, "rope stretched by " + maxStretch);
  assert.ok(w.d.rope, "still swinging while held");
  w.releaseGrapple();
  assert.strictEqual(w.d.rope, null, "released");
  assert.ok(Math.hypot(w.d.p.vx, w.d.p.vy) > 100, "keeps its momentum");
});

test("tap = reel: a quick tap zips the courier to the ring", () => {
  const w = new World(ringLevel(300, 280));
  assert.ok(w.pressGrapple(300, 280));
  w.step(DT);
  w.releaseGrapple(); // inside the tap window
  assert.strictEqual(w.d.rope.mode, "reel");
  const A = w.anchorPos(0);
  const d0 = Math.hypot(w.d.p.x - A.x, w.d.p.y - 17 - A.y);
  run(w, 0.15);
  const d1 = Math.hypot(w.d.p.x - A.x, w.d.p.y - 17 - A.y);
  assert.ok(d1 < d0 - 100, "closed the distance fast: " + d0 + " -> " + d1);
  let frames = 0;
  while (w.d.rope && frames++ < 120) w.step(DT);
  assert.strictEqual(w.d.rope, null, "the reel ends");
  assert.ok(frames < 40, "in well under a second");
  assert.ok(Math.hypot(w.d.p.x - A.x, w.d.p.y - 17 - A.y) < 45, "at the ring");
});

test("Space mid-swing also reels", () => {
  const w = new World(ringLevel(380, 300));
  w.pressJump();
  run(w, 0.25, { right: true });
  w.pressGrapple(380, 300);
  run(w, 0.4);
  assert.strictEqual(w.d.rope.mode, "swing");
  w.pressJump();
  assert.strictEqual(w.d.rope.mode, "reel");
});

// A ring over a pit, so the arc is free to dip below the rooftop.
const pitSwing = (meta, upgrades) => {
  const lvl = mk((B) => {
    B.start(300, 500);
    B.ring(450, 250);
    B.hop(900, 0, 600);
    B.finish(300);
  }, meta);
  const w = new World(lvl, { upgrades });
  w.d.p.x = 250;
  w.d.p.y = 420;
  w.d.p.onGround = false;
  return w;
};

test("heavy cargo swings faster and deeper, lanterns lazier", () => {
  const peak = (kind) => {
    const w = pitSwing({ cargo: [kind] });
    assert.ok(w.pressGrapple(450, 250));
    let low = 0;
    let top = 0;
    for (let i = 0; i < 70 && w.d.rope; i++) {
      w.step(DT);
      low = Math.max(low, w.d.p.y);
      top = Math.max(top, Math.hypot(w.d.p.vx, w.d.p.vy));
    }
    return { low, top };
  };
  const heavy = peak("heavy");
  const std = peak("standard");
  const light = peak("light");
  assert.ok(heavy.top > std.top && std.top > light.top, `peak speed ${heavy.top} > ${std.top} > ${light.top}`);
  assert.ok(heavy.low >= std.low - 0.5 && std.low >= light.low - 0.5, "and sag at least as low");
});

test("Kinetic Reel: a release at peak speed gives a burst and an air jump; without the upgrade it doesn't", () => {
  const swingAndRelease = (upgrades) => {
    const w = pitSwing({}, upgrades);
    assert.ok(w.pressGrapple(450, 250));
    let best = 0;
    for (let i = 0; i < 150 && w.d.rope; i++) {
      w.step(DT);
      const sp = Math.hypot(w.d.p.vx, w.d.p.vy);
      if (sp > best) best = sp;
      else if (sp < best * 0.99 && best > TUNE.kineticMin) break; // just past the bottom of the arc
    }
    assert.ok(w.d.rope, "still swinging");
    assert.ok(best > TUNE.kineticMin, "a real swing speed: " + best);
    w.d.p.airJumps = 0;
    w.releaseGrapple();
    return w;
  };
  const a = swingAndRelease({ reel: true });
  assert.ok(a.d.p.boostT > 0, "speed burst");
  assert.strictEqual(a.d.p.airJumps, 1, "air jump refilled");
  assert.strictEqual(a.d.stats.kinetic, 1);
  assert.ok(events(a, "kinetic").length === 1);
  const b = swingAndRelease({});
  assert.ok(b.d.p.boostT <= 0, "no burst without the upgrade");
  // releasing early (low on the arc) doesn't count as peak speed
  const early = pitSwing({}, { reel: true });
  early.pressGrapple(450, 250);
  run(early, 0.22);
  early.releaseGrapple();
  assert.ok(early.d.p.boostT <= 0, "early release: no burst");
});

test("moving anchors move", () => {
  const w = new World(Levels.build(1));
  const i = w.level.anchors.findIndex((a) => a.move);
  const a0 = w.anchorPos(i);
  run(w, 0.9);
  const a1 = w.anchorPos(i);
  assert.ok(Math.abs(a1.x - a0.x) > 20, "crane hook swayed");
});

/* ------------------------------------------------------------------ */
/*  Cargo, damage and hazards                                           */
/* ------------------------------------------------------------------ */

function dropTest(depth, meta, upgrades, brake) {
  const lvl = mk((B) => {
    B.start(600, 300);
    B.L.solids.push({ x: 600, y: 300 + depth, w: 1500, h: 700 - depth, roof: true });
    B.finish(10);
  }, meta);
  const w = new World(lvl, { upgrades });
  w.d.p.x = 590;
  w.setInput({ right: true, brake: !!brake });
  run(w, 0.15);
  w.setInput({ right: false });
  run(w, 2.0);
  return w;
}

test("a hard landing hurts the cargo; a short drop doesn't", () => {
  assert.strictEqual(dropTest(60).d.integrity, 100);
  const hard = dropTest(320);
  assert.ok(hard.d.integrity < 100, "integrity " + hard.d.integrity);
  assert.strictEqual(hard.d.stats.hardLandings, 1);
});

test("Gyro-Stabilized Harness halves the damage", () => {
  const plain = 100 - dropTest(320).d.integrity;
  const gyro = 100 - dropTest(320, null, { harness: true }).d.integrity;
  assert.ok(plain > 5);
  assert.ok(Math.abs(gyro - plain / 2) < 0.01, `${gyro} vs ${plain}`);
});

test("fragile cargo takes ~1.8x the damage", () => {
  const std = 100 - dropTest(320).d.integrity;
  const frag = 100 - dropTest(320, { cargo: ["fragile"] }).d.integrity;
  assert.ok(Math.abs(frag / std - CARGO.fragile.dmg) < 0.01, `${frag} vs ${std}`);
});

test("air-braking through the fall saves the cargo", () => {
  assert.ok(dropTest(320).d.integrity < 100);
  assert.strictEqual(dropTest(320, null, null, true).d.integrity, 100, "braked landing is free");
});

test("running into a wall at speed damages fragile cargo; slow contact doesn't", () => {
  const wallLevel = (cargo) =>
    mk((B) => {
      B.start(800, 500);
      B.L.solids.push({ x: 700, y: 200, w: 60, h: 400 });
      B.finish(10);
    }, { cargo: [cargo] });
  const w = new World(wallLevel("fragile"));
  w.d.p.x = 600;
  w.d.p.y = 350; // in the air, flung at the wall
  w.d.p.onGround = false;
  w.d.p.vx = 650;
  w.setInput({ right: true });
  run(w, 0.5);
  assert.ok(w.d.integrity < 100, "wall hit hurt: " + w.d.integrity);
  const slow = new World(wallLevel("fragile"));
  slow.d.p.x = 100;
  slow.setInput({ right: true });
  run(slow, 4);
  assert.strictEqual(slow.d.integrity, 100, "walking into a wall is free");
});

test("a skylight shatters on a hard landing, holds on a soft one", () => {
  const glassLevel = () =>
    mk((B) => {
      B.start(700, 400).glassDrop(70, 500, 400).finish(300);
    });
  const hard = new World(glassLevel());
  hard.d.p.x = 690;
  run(hard, 1.0, { right: true });
  assert.ok(hard.d.broken[0], "dropping onto it unbraked breaks it");
  assert.ok(events(hard, "glass").length >= 1);
  const soft = new World(glassLevel());
  soft.d.p.x = 690;
  soft.setInput({ right: true, brake: true });
  run(soft, 1.6);
  assert.ok(!soft.d.broken[0], "air-braking down keeps it intact");
  assert.ok(soft.d.p.onGround, "and you stand on it");
});

test("falling in the water respawns at the checkpoint: +5 s, -12 integrity, parcels kept", () => {
  const lvl = mk((B) => {
    B.start(500, 500).hop(400, 0, 800, { cp: true }).finish(300);
  });
  const w = new World(lvl);
  w.d.cp = 1;
  w.d.p.x = lvl.checkpoints[1].sx + 5;
  w.d.p.y = lvl.checkpoints[1].sy;
  w.d.p.x = 700; // over the gap
  w.d.p.y = 560;
  w.d.p.onGround = false;
  const t0 = w.d.time;
  run(w, 2);
  assert.strictEqual(w.d.stats.falls, 1);
  assert.ok(Math.abs(w.d.integrity - (100 - TUNE.fallDmg)) < 0.01);
  assert.ok(w.d.time - t0 > TUNE.respawnPenalty);
  assert.ok(w.d.p.x > 700, "set back to the checkpoint beyond the gap");
  assert.strictEqual(w.d.parcels.length, 1);
});

test("the cargo can be destroyed: integrity 0 fails the leg", () => {
  const w = dropTest(320, { cargo: ["fragile"] });
  w.d.integrity = 4;
  const w2 = new World(w.level);
  w2.d.integrity = 4;
  w2.d.p.x = 590;
  w2.setInput({ right: true });
  run(w2, 3);
  assert.strictEqual(w2.d.phase, "failed");
  assert.strictEqual(w2.d.failReason, "landing");
  const before = w2.d.t;
  run(w2, 1);
  assert.strictEqual(w2.d.t, before, "a failed leg stops simulating");
});

/* ------------------------------------------------------------------ */
/*  Environment                                                         */
/* ------------------------------------------------------------------ */

test("updrafts lift light parcels more than heavy ones", () => {
  const riseWith = (kind) => {
    const lvl = mk((B) => {
      B.start(700, 500);
      B.L.vents.push({ x: 700, y: 100, w: 200, h: 700, power: 2300 });
      B.finish(10);
    }, { cargo: [kind] });
    const w = new World(lvl);
    w.d.p.x = 790;
    w.d.p.y = 640;
    w.d.p.onGround = false;
    run(w, 0.5);
    return 640 - w.d.p.y;
  };
  const light = riseWith("light");
  const std = riseWith("standard");
  const heavy = riseWith("heavy");
  assert.ok(light > std && std > heavy, `light ${light} > standard ${std} > heavy ${heavy}`);
  assert.ok(heavy < 0, "an anvil still sinks in a vent");
});

test("a crosswind pushes the courier, and light cargo is pushed harder", () => {
  const driftWith = (kind) => {
    const lvl = mk((B) => {
      B.start(700, 500);
      B.L.winds.push({ x: 0, y: -400, w: 2000, h: 900, fx: 600 });
      B.finish(10);
    }, { cargo: [kind] });
    const w = new World(lvl);
    w.d.p.y = 300;
    w.d.p.x = 400;
    w.d.p.onGround = false;
    run(w, 0.6);
    return w.d.p.x - 400;
  };
  assert.ok(driftWith("standard") > 50);
  assert.ok(driftWith("light") > driftWith("standard"));
  assert.ok(driftWith("heavy") < driftWith("standard"));
});

test("timed gates block you when closed and never crush you", () => {
  const lvl = mk((B) => {
    B.start(800, 500).gate(300, 200, 300).finish(300);
  });
  const gate = lvl.gates[0];
  const w = new World(lvl);
  // wait until closed, then walk into it
  w.d.t = gate.open + 0.2 - gate.phase;
  w.d.p.x = gate.x - 80;
  w.setInput({ right: true });
  run(w, 0.5);
  assert.ok(w.d.gateClosed[0], "gate is closed");
  assert.ok(w.d.p.x < gate.x, "blocked by a closed gate, x=" + w.d.p.x);
  // standing in the doorway keeps it open
  const w2 = new World(lvl);
  w2.d.p.x = gate.x + gate.w / 2;
  w2.d.t = gate.open + 0.1 - gate.phase;
  run(w2, 0.3);
  assert.ok(!w2.d.gateClosed[0], "doesn't close on the courier");
});

/* ------------------------------------------------------------------ */
/*  Deliveries and scoring                                              */
/* ------------------------------------------------------------------ */

const chuteLevel = (meta) =>
  mk((B) => {
    B.start(1200, 500);
    B.L.chutes.push({ x: 400, y: 500 });
    B.finish(300);
  }, meta);

test("toss: scores near a chute, wastes nothing far away, and consumes a parcel", () => {
  const w = new World(chuteLevel());
  w.d.p.x = 100;
  w.pressToss();
  assert.strictEqual(w.d.parcels.length, 1, "too far: parcel kept");
  assert.strictEqual(events(w, "tossMiss").length, 1);
  w.d.p.x = 380;
  w.pressToss();
  assert.strictEqual(w.d.parcels.length, 0);
  assert.strictEqual(w.d.delivered, 1);
  assert.ok(w.d.tips > 0 && w.d.served[0]);
  w.pressToss();
  assert.strictEqual(events(w, "tossNone").length, 1, "no parcels left");
});

test("drive-by tosses pay 1.5x", () => {
  const still = new World(chuteLevel());
  still.d.p.x = 380;
  still.pressToss();
  const moving = new World(chuteLevel());
  moving.d.p.x = 380;
  moving.d.p.vx = 270;
  moving.pressToss();
  assert.ok(Math.abs(moving.d.tips / still.d.tips - 1.5) < 0.02, `${moving.d.tips} vs ${still.d.tips}`);
  assert.strictEqual(moving.d.stats.driveBys, 1);
  const air = new World(chuteLevel());
  air.d.p.x = 380;
  air.d.p.y = 440;
  air.d.p.onGround = false;
  air.pressToss();
  assert.ok(air.d.tips > still.d.tips, "mid-air counts as a drive-by too");
});

test("damaged cargo pays less, and a combo of deliveries pays more", () => {
  const good = new World(chuteLevel());
  good.d.p.x = 380;
  good.pressToss();
  const worn = new World(chuteLevel());
  worn.d.integrity = 40;
  worn.d.p.x = 380;
  worn.pressToss();
  assert.ok(worn.d.tips < good.d.tips);
  const two = new World(
    mk((B) => {
      B.start(1200, 500);
      B.L.chutes.push({ x: 400, y: 500 }, { x: 700, y: 500 });
      B.finish(300);
    }, { cargo: ["standard"] })
  );
  two.d.p.x = 380;
  two.pressToss();
  const first = two.d.tips;
  two.d.p.x = 680;
  two.pressToss();
  assert.ok(two.d.tips - first > first, "second delivery is worth more (combo)");
});

test("fragile glassware is worth more than a plain parcel", () => {
  const a = new World(chuteLevel({ cargo: ["standard"] }));
  a.d.p.x = 380;
  a.pressToss();
  const b = new World(chuteLevel({ cargo: ["fragile"] }));
  b.d.p.x = 380;
  b.pressToss();
  assert.ok(b.d.tips > a.d.tips);
});

test("finishing pays tips + time bonus + condition bonus and rates the run in stars", () => {
  const w = new World(Levels.build(0));
  const rep = decode(replays[0].runs);
  for (const f of rep) {
    applyFrame(w, f);
    w.step(DT);
    if (w.d.phase !== "play") break;
  }
  const r = w.d.result;
  assert.ok(r);
  assert.strictEqual(r.total$, r.tips + r.timeBonus + r.integrityBonus);
  assert.strictEqual(r.timeBonus, Math.max(0, Math.round((r.par - r.time) * 6)));
  assert.strictEqual(r.integrityBonus, Math.round(r.integrity * 1.5));
  assert.strictEqual(r.stars, 3, "perfect, on-time, clean");
});

/* ------------------------------------------------------------------ */
/*  The campaign                                                        */
/* ------------------------------------------------------------------ */

test("campaign banks tips, advances legs and finishes after leg 5", () => {
  const c = new Campaign();
  assert.strictEqual(c.leg, 0);
  for (let i = 0; i < 5; i++) {
    const last = c.complete({ total$: 500, stars: 2 });
    assert.strictEqual(last, i === 4);
  }
  assert.ok(c.finished);
  assert.strictEqual(c.score, 2500);
  assert.strictEqual(c.cash, 2500);
});

test("waystation upgrades cost cash, can't be bought twice, and score isn't spent", () => {
  const c = new Campaign({ cash: 400, score: 400 });
  assert.ok(c.canBuy("harness"));
  assert.ok(!c.canBuy("coil"), "can't afford it yet");
  assert.ok(c.buy("harness"));
  assert.strictEqual(c.cash, 400 - UPGRADES.harness.cost);
  assert.strictEqual(c.score, 400, "score is lifetime tips");
  assert.ok(!c.buy("harness"), "already owned");
  assert.ok(c.newWorld().upgrades.harness, "the next leg is built with it");
  assert.ok(!c.newWorld().upgrades.coil);
});

test("the three upgrades match the brief", () => {
  assert.deepStrictEqual(Object.keys(UPGRADES).sort(), ["coil", "harness", "reel"]);
  assert.strictEqual(TUNE.harness, 0.5);
  assert.strictEqual(TUNE.coilRange, 1.25);
});
