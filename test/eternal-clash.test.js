"use strict";
// Checks on Eternal Clash's simulation core (src/eternal-clash/sim.js).
// Run with: node --test test/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/eternal-clash/sim.js");

const DT = 1 / 60;
function toClash(w) {
  let guard = 0;
  while (w.phase !== "clash" && guard++ < 600) w.step(DT);
  assert.equal(w.phase, "clash");
}
// taps on `side` (that beam is cut), `n` of them, `gap` seconds apart; returns seconds until the round ended or null
function tapRun(w, side, n, gap, limit) {
  toClash(w);
  let t = 0;
  let sent = 0;
  let next = 0;
  while (w.phase === "clash" && t < (limit || 30)) {
    if (sent < n && t >= next) {
      w.sever(side, 0.4);
      sent++;
      next += gap;
    }
    w.step(DT);
    t += DT;
  }
  return w.phase === "result" ? t : null;
}

test("pace: five quick taps over about two seconds decide a clash; three do not", () => {
  for (const seed of [1, 2, 3, 4]) {
    const w = new S.World({ seed });
    const t = tapRun(w, 0, 5, 0.4);
    assert.ok(t !== null && t < 2.6, `seed ${seed}: five taps should finish inside ~2.6s, got ${t}`);
    assert.equal(w.winner, 1, "cutting A's beam hands the round to B");
    const w3 = new S.World({ seed });
    const t3 = tapRun(w3, 0, 3, 0.4, 2.5);
    assert.equal(t3, null, "three taps alone should not end the clash within 2.5s");
  }
});

test("an untouched clash still resolves on its own, in well under half a minute", () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = new S.World({ seed });
    toClash(w);
    let t = 0;
    while (w.phase === "clash" && t < 60) {
      w.step(DT);
      t += DT;
    }
    assert.equal(w.phase, "result");
    assert.ok(t < 25, `idle clash took ${t.toFixed(1)}s`);
  }
});

test("a stronger god wins more idle clashes", () => {
  let a = 0;
  const n = 40;
  for (let seed = 1; seed <= n; seed++) {
    const w = new S.World({ seed });
    w.civs[0].age = 5;
    w.civs[0].zeal = 4;
    toClash(w);
    let t = 0;
    while (w.phase === "clash" && t < 60) {
      w.step(DT);
      t += DT;
    }
    if (w.winner === 0) a++;
  }
  assert.ok(a > n * 0.7, `the older god won only ${a}/${n}`);
});

test("a cut leaves a gap, the severed remnant is eaten, and the beam re-ignites whole", () => {
  const w = new S.World({ seed: 5 });
  toClash(w);
  const b = w.beams[0];
  assert.equal(b.stub, Infinity);
  w.sever(0, 0.6);
  assert.equal(b.stub, 0.6);
  assert.ok(b.timer > 0);
  w.step(0.1);
  assert.ok(b.front > b.stub, "the remnant's tail moves on");
  assert.ok(b.push < 0.4, "a cut beam stops pushing at once");
  let t = 0;
  while ((b.stub !== Infinity || b.timer > 0) && t < 3) {
    w.step(DT);
    t += DT;
  }
  assert.equal(b.stub, Infinity, "the gap closes");
  assert.equal(b.front, Infinity);
  assert.ok(t < 1.6);
  for (let i = 0; i < 90; i++) w.step(DT);
  if (w.phase === "clash") assert.ok(b.push > 0.95, "and the beam is back at full strength");
});

test("cutting one beam frees the other if it was dark (no double-locking)", () => {
  const w = new S.World({ seed: 9 });
  toClash(w);
  w.sever(0, 0.5);
  w.step(0.15);
  w.sever(1, 0.5);
  assert.ok(w.beams[0].timer <= 0.06, "the first cut is released as the second lands");
  assert.ok(w.beams[1].timer > 0.4);
});

test("a win pays only the winner's people, faster wins pay more, and favour builds", () => {
  const fast = new S.World({ seed: 2 });
  tapRun(fast, 1, 6, 0.3);
  assert.equal(fast.winner, 0);
  assert.equal(fast.civs[1].cur, 0, "the loser's coffers are untouched");
  assert.ok(fast.civs[0].cur >= 3);
  assert.equal(fast.civs[0].cur, fast.lastWin.reward);
  assert.ok(fast.civs[0].favor > 0);
  assert.ok(fast.lastWin.bonus > 1.2, "a swift win earns the overwhelm bonus");

  const slow = new S.World({ seed: 2 });
  toClash(slow);
  let t = 0;
  while (slow.phase === "clash" && t < 60) {
    slow.step(DT);
    t += DT;
  }
  assert.ok(slow.lastWin.bonus < 1.05, "an idle win earns the plain yield");
  assert.ok(slow.lastWin.reward <= fast.lastWin.reward);
});

test("the result beat can be skipped only after it has had a moment", () => {
  const w = new S.World({ seed: 3 });
  tapRun(w, 1, 6, 0.3);
  assert.equal(w.phase, "result");
  w.sever(0, 0.5);
  assert.equal(w.phase, "result", "too early to skip");
  for (let i = 0; i < 60; i++) w.step(DT);
  w.sever(0, 0.5);
  assert.equal(w.phase, "charge", "a late tap starts the next round");
});

test("upgrades need BOTH currencies, spend both, and respect locks and caps", () => {
  const w = new S.World({ seed: 1 });
  const cost = S.advanceCost(0);
  assert.ok(cost.own > 0 && cost.other > 0);
  w.civs[0].cur = cost.own;
  assert.equal(w.buy(0, "advance").ok, false, "own currency alone is not enough");
  w.civs[1].cur = cost.other;
  const r = w.buy(0, "advance");
  assert.equal(r.ok, true);
  assert.equal(w.civs[0].age, 1);
  assert.equal(w.civs[0].cur, 0);
  assert.equal(w.civs[1].cur, 0, "the other people's currency was spent too");
  assert.equal(w.buy(0, "trade").ok, false, "trade is locked until contact");
  assert.equal(w.buy(0, "nonsense").ok, false);
  // costs only ever rise
  for (let a = 0; a < S.MAX_AGE - 1; a++) assert.ok(S.advanceCost(a + 1).own > S.advanceCost(a).own);
  // caps
  w.civs[0].age = S.MAX_AGE;
  w.civs[0].cur = 1e9;
  w.civs[1].cur = 1e9;
  assert.equal(w.buy(0, "advance").reason, "maxed");
  assert.ok(w.shop(0)[0].maxed);
});

test("age and zeal raise a god's power; harvest raises the pay", () => {
  const w = new S.World({ seed: 1 });
  const p0 = w.power(0);
  const y0 = w.yieldFor(0);
  w.civs[0].age = 3;
  assert.ok(w.power(0) > p0 * 2);
  assert.ok(w.yieldFor(0) > y0 * 5);
  const p1 = w.power(0);
  w.civs[0].zeal = 5;
  assert.ok(w.power(0) > p1);
  const y1 = w.yieldFor(0);
  w.civs[0].harvest = 4;
  assert.ok(w.yieldFor(0) > y1 * 1.9);
});

test("the peoples meet when both reach the Iron Age, then go to war after a spell of tension", () => {
  const w = new S.World({ seed: 4 });
  const seen = [];
  w.civs[0].age = 2;
  w.civs[1].age = 1;
  w.step(0.5);
  assert.equal(w.rel, "isolated", "one people alone is not contact");
  w.civs[1].age = 2;
  w.step(0.1);
  assert.equal(w.rel, "contact");
  seen.push(...w.drainEvents().map((e) => e.type));
  assert.ok(seen.includes("contact"));
  assert.equal(w.tradeOffer().locked, "", "trade routes unlock at contact");
  for (let i = 0; i < S.TENSION_ROUNDS; i++) {
    tapRun(w, i % 2, 6, 0.3);
    for (let k = 0; k < 200 && w.phase === "result"; k++) w.step(DT);
  }
  w.step(0.1);
  assert.equal(w.rel, "war");
  assert.ok(w.drainEvents().some((e) => e.type === "war"));
});

test("war: an overrun people falls back and the conqueror gains glory (capped)", () => {
  const w = new S.World({ seed: 6 });
  w.civs[0].age = 5;
  w.civs[1].age = 3;
  w.rel = "war";
  w.front = 0.999;
  w.civs[0].favor = 1;
  for (let i = 0; i < 600 && !w.drainEvents().some((e) => e.type === "conquer"); i++) w.step(DT * 4);
  assert.equal(w.civs[1].age, 3 - S.CONQUEST_FALL > 0 ? 3 - S.CONQUEST_FALL : 0);
  assert.equal(w.civs[0].glory, 1);
  assert.equal(w.front, 0, "the front resets");
  assert.ok(w.truce > 0);
  // glory cannot be farmed forever
  for (let i = 0; i < 30; i++) {
    w.truce = 0;
    w.front = 1.01;
    w.step(DT);
  }
  assert.ok(w.civs[0].glory <= S.MAX_GLORY);
  assert.ok(w.civs[1].age >= 0);
});

test("the war edge feeds the gods: the winning civilisation's god hits harder", () => {
  const w = new S.World({ seed: 1 });
  w.civs[0].age = 3;
  w.civs[1].age = 3;
  const even = w.power(0);
  w.rel = "war";
  w.front = 0.8;
  assert.ok(w.power(0) > even);
  assert.ok(w.power(1) < even);
  assert.ok(w.yieldFor(0) > w.yieldFor(1), "and the winner's spoils are richer");
});

test("save and load round-trip, and garbage is refused safely", () => {
  const w = new S.World({ seed: 2 });
  w.civs[0].age = 4;
  w.civs[1].harvest = 3;
  w.civs[0].cur = 1234;
  w.rel = "war";
  w.front = -0.4;
  w.trade = 2;
  const blob = JSON.parse(JSON.stringify(w.serialize()));
  const w2 = new S.World({ seed: 9, save: blob });
  assert.equal(w2.civs[0].age, 4);
  assert.equal(w2.civs[1].harvest, 3);
  assert.equal(w2.civs[0].cur, 1234);
  assert.equal(w2.rel, "war");
  assert.equal(w2.trade, 2);
  assert.ok(Math.abs(w2.front + 0.4) < 1e-9);
  const bad = new S.World({ seed: 1, save: { v: 1, civs: [{ age: "x", cur: NaN }, { age: 99, cur: -5, harvest: 1e9 }] } });
  assert.equal(bad.civs[0].age, 0);
  assert.equal(bad.civs[1].age, S.MAX_AGE);
  assert.equal(bad.civs[1].cur, 0);
  assert.ok(bad.civs[1].harvest <= S.MAX_HARVEST);
  const none = new S.World({ seed: 1, save: { v: 7 } });
  assert.equal(none.civs[0].age, 0);
});

test("deterministic for a seed", () => {
  const run = () => {
    const w = new S.World({ seed: 42 });
    toClash(w);
    for (let i = 0; i < 400; i++) {
      if (i % 37 === 0) w.sever(i % 2, 0.5);
      w.step(DT);
    }
    return [w.x, w.v, w.phase, w.rounds, w.civs[0].cur, w.civs[1].cur];
  };
  assert.deepEqual(run(), run());
});

test("fuzz: random taps over ten minutes never break the invariants", () => {
  const w = new S.World({ seed: 77 });
  let seed = 123;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 60 * 600; i++) {
    if (r() < 0.05) w.sever(r() < 0.5 ? 0 : 1, r() * 2.4 - 0.2);
    if (r() < 0.002) w.skip();
    if (r() < 0.001) {
      for (const side of [0, 1]) for (const it of w.shop(side)) w.buy(side, it.id);
      w.buy(0, "trade");
    }
    w.step(DT);
    assert.ok(Number.isFinite(w.x) && w.x >= -1 && w.x <= 1, "x stays on the axis");
    for (const b of w.beams) {
      assert.ok(Number.isFinite(b.head) && b.head >= 0 && b.head <= 2.0001);
      assert.ok(b.push >= 0 && b.push <= 1);
    }
    for (const c of w.civs) {
      assert.ok(Number.isFinite(c.cur) && c.cur >= 0, "currency never goes negative");
      assert.ok(c.age >= 0 && c.age <= S.MAX_AGE);
    }
    w.drainEvents();
  }
  assert.ok(w.rounds > 50);
});

test("demo autoplayer keeps the title duel alive without touching the economy", () => {
  const w = new S.World({ seed: 3, demo: true });
  let severs = 0;
  let wins = 0;
  for (let i = 0; i < 60 * 120; i++) {
    w.step(DT);
    for (const e of w.drainEvents()) {
      if (e.type === "sever") severs++;
      if (e.type === "win") wins++;
    }
  }
  assert.ok(severs > 30 && wins >= 3);
  assert.equal(w.buy(0, "advance").ok, false);
  assert.equal(w.rel, "isolated");
});
