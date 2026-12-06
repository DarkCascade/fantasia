"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { World, CONFIG } = require("../src/hallway-combat/sim.js");

const DT = 1 / 60;

function run(seed, seconds) {
  const w = new World({ seed });
  const log = { events: [], minKnightHp: w.knight.hp, phases: new Set(), minGapAtSwing: Infinity, maxGapAtSwing: 0 };
  for (let i = 0; i < seconds / DT; i++) {
    w.step(DT);
    log.phases.add(w.phase);
    log.minKnightHp = Math.min(log.minKnightHp, w.knight.hp);
    for (const e of w.drainEvents()) {
      log.events.push(Object.assign({ t: w.time }, e));
      if (e.type === "swing") {
        const gap = Math.abs(w.orc.x - w.knight.x);
        log.minGapAtSwing = Math.min(log.minGapAtSwing, gap);
        log.maxGapAtSwing = Math.max(log.maxGapAtSwing, gap);
      }
    }
  }
  return { w, log };
}

test("the loop repeats: walk -> fight -> dying -> walk, many orcs", () => {
  const { w, log } = run(7, 120);
  assert.ok(w.kills >= 10, "expected at least 10 orcs in two minutes, got " + w.kills);
  for (const p of ["walk", "fight", "dying"]) assert.ok(log.phases.has(p), "phase " + p + " never seen");
  const count = (type) => log.events.filter((e) => e.type === type).length;
  assert.strictEqual(count("spawn"), count("engage") + (w.orc && w.phase === "walk" ? 1 : 0));
  assert.strictEqual(count("death"), w.kills);
});

test("the knight is overpowered: he never comes close to dying", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { log } = run(seed, 90);
    assert.ok(log.minKnightHp > 20, "seed " + seed + " dropped the knight to " + log.minKnightHp);
  }
});

test("the orc is not a pushover: it lands hits across a run", () => {
  const { log } = run(3, 120);
  const orcHits = log.events.filter((e) => e.type === "hit" && e.by === "orc");
  const knightHits = log.events.filter((e) => e.type === "hit" && e.by === "knight");
  assert.ok(orcHits.length > 0, "orc never hit");
  assert.ok(knightHits.length > orcHits.length * 2, "knight should out-hit the orc by a wide margin");
});

test("swings are strictly in place: only inside melee range, damage within bounds", () => {
  const { log } = run(11, 120);
  assert.ok(log.maxGapAtSwing <= CONFIG.knight.range + 1e-9);
  for (const e of log.events.filter((e) => e.type === "hit")) {
    const spec = e.by === "knight" ? CONFIG.knight : CONFIG[e.kind];
    assert.ok(e.dmg >= spec.dmg[0] && e.dmg <= spec.dmg[1]);
  }
});

test("a dead orc never lands a blow, and the orc fades in rather than popping in", () => {
  const w = new World({ seed: 5 });
  let sawPartialFade = false;
  let deadSwings = 0;
  for (let i = 0; i < 120 / DT; i++) {
    w.step(DT);
    if (w.orc && w.orc.alive && w.orc.alpha > 0 && w.orc.alpha < 1) sawPartialFade = true;
    for (const e of w.drainEvents()) {
      if (e.type === "hit" && e.by === "orc" && w.phase === "dying") deadSwings++;
    }
  }
  assert.ok(sawPartialFade, "orc should fade in over several frames");
  assert.strictEqual(deadSwings, 0);
});

test("a death tells the view where and how hard to throw the pieces", () => {
  const { log } = run(9, 60);
  const deaths = log.events.filter((e) => e.type === "death");
  assert.ok(deaths.length > 3);
  for (const d of deaths) {
    assert.strictEqual(d.dir, 1, "the orc stands to the knight's right, so it flies right");
    assert.ok(d.dmg >= CONFIG.knight.dmg[0] && d.dmg <= CONFIG.knight.dmg[1]);
    assert.ok(d.x > CONFIG.knightX);
  }
});

test("a killed orc is gone at once; the knight holds the beat for dyingTime, then walks on", () => {
  const w = new World({ seed: 5 });
  let killedAt = null;
  let resumedAt = null;
  for (let i = 0; i < 60 / DT && resumedAt === null; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) {
      if (e.type === "death") {
        killedAt = w.time;
        assert.strictEqual(w.orc.alpha, 0, "the body is replaced by its pieces");
        assert.strictEqual(w.orc.alive, false);
      }
      if (e.type === "resume") resumedAt = w.time;
    }
  }
  assert.ok(killedAt !== null && resumedAt !== null);
  assert.ok(Math.abs(resumedAt - killedAt - CONFIG.dyingTime) < 0.05);
});

test("determinism: the same seed gives the same run", () => {
  const a = run(42, 60);
  const b = run(42, 60);
  assert.deepStrictEqual(a.log.events, b.log.events);
});

test("both monsters turn up, spawn/death/hit events name the kind, and each fights to its own spec", () => {
  const { log } = run(5, 240);
  const kinds = new Set(log.events.filter((e) => e.type === "spawn").map((e) => e.kind));
  assert.ok(kinds.has("orc") && kinds.has("skeleton"), "expected both kinds, got " + [...kinds]);
  for (const e of log.events.filter((e) => e.type === "spawn")) assert.strictEqual(e.name, CONFIG[e.kind].name);
  for (const e of log.events.filter((e) => e.type === "death")) assert.ok(CONFIG[e.kind], "death carries its kind");
  // swing spacing per kind never undercuts that kind's interval
  const last = {};
  let spawnKind = null;
  for (const e of log.events) {
    if (e.type === "spawn") {
      spawnKind = e.kind;
      delete last.t;
    } else if (e.type === "swing" && e.by === "orc") {
      if (last.t !== undefined) assert.ok(e.t - last.t >= CONFIG[spawnKind].interval - 0.02);
      last.t = e.t;
    }
  }
});

test("enemyMix is respected: a skeleton-only mix never spawns an orc, and the knight still never nears death", () => {
  const cfg = Object.assign({}, CONFIG, { enemyMix: [["skeleton", 1]] });
  for (let seed = 1; seed <= 12; seed++) {
    const w = new World({ seed, config: cfg });
    let minHp = w.knight.hp;
    const kinds = new Set();
    for (let i = 0; i < 90 / DT; i++) {
      w.step(DT);
      minHp = Math.min(minHp, w.knight.hp);
      for (const e of w.drainEvents()) if (e.type === "spawn") kinds.add(e.kind);
    }
    assert.deepStrictEqual([...kinds], ["skeleton"]);
    assert.ok(w.kills >= 8, "seed " + seed + " only killed " + w.kills);
    assert.ok(minHp > 20, "seed " + seed + " dropped the knight to " + minHp);
  }
});

test("the skeleton is frailer and quicker than the orc, but about as dangerous per second", () => {
  const sk = CONFIG.skeleton;
  const orc = CONFIG.orc;
  assert.ok(sk.maxHp < orc.maxHp && sk.interval < orc.interval);
  const dps = (s) => ((s.dmg[0] + s.dmg[1]) / 2 / s.interval);
  assert.ok(Math.abs(dps(sk) - dps(orc)) / dps(orc) < 0.15);
});

test("killing an enemy no longer heals the knight", () => {
  const cfg = Object.assign({}, CONFIG, { rescueAt: -1 }); // Sir Fish never steps in
  const w = new World({ seed: 3, config: cfg });
  let hp = w.knight.hp;
  let healsOnKill = 0;
  for (let i = 0; i < 60 / DT; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) {
      if (e.type === "heal" || e.type === "rescue") healsOnKill++;
      if (e.type === "death") assert.ok(w.knight.hp <= hp, "a kill must not raise hp");
    }
    hp = w.knight.hp;
  }
  assert.strictEqual(healsOnKill, 0);
  assert.ok(w.kills >= 3);
});

test("Sir Fish's rescue fires once the knight is at or below 40%, casts first, then heals", () => {
  const w = new World({ seed: 5 });
  const k = w.knight;
  k.hp = Math.floor(k.maxHp * CONFIG.rescueAt); // exactly at the threshold
  const evs = [];
  let castAt = null;
  let rescueAt = null;
  for (let i = 0; i < 3 / DT; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) {
      evs.push(e.type);
      if (e.type === "rescueCast") castAt = w.time;
      if (e.type === "rescue") {
        rescueAt = w.time;
        assert.ok(e.amount > 0 && e.hp === k.hp);
      }
    }
    if (rescueAt !== null) break;
  }
  assert.ok(castAt !== null && rescueAt !== null, "cast and rescue both happened: " + evs);
  assert.ok(Math.abs(rescueAt - castAt - CONFIG.rescueCast) < 0.05, "heal lands after the cast time");
  assert.ok(k.hp >= k.maxHp * 0.95, "heals most of the bar, got " + k.hp);
});

test("the rescue does not fire above the threshold, and respects its cooldown", () => {
  const w = new World({ seed: 5 });
  const k = w.knight;
  k.hp = Math.ceil(k.maxHp * CONFIG.rescueAt) + 1; // just above 40%
  for (let i = 0; i < 1 / DT; i++) {
    w.step(DT);
    assert.ok(!w.drainEvents().some((e) => e.type === "rescueCast"), "no cast above the threshold");
  }
  // drop below, let it land, drop again straight away: the second needs the cooldown
  k.hp = 10;
  let rescues = [];
  for (let i = 0; i < (CONFIG.rescueCooldown + 2) / DT; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) if (e.type === "rescue") rescues.push(w.time);
    if (rescues.length === 1 && k.hp > 50 && !w.__dropped) {
      k.hp = 10;
      w.__dropped = true;
    }
  }
  assert.strictEqual(rescues.length, 2);
  assert.ok(rescues[1] - rescues[0] >= CONFIG.rescueCooldown - 0.05, "second rescue waits out the cooldown");
});
