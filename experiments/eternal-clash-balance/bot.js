"use strict";
// Plays Eternal Clash's real sim like a sensible human and reports how the long game paces out.
//   node experiments/eternal-clash-balance/bot.js [seeds=6] [minutes=45] [policy=balanced|skewed|greedy|lazy]
// balanced: feeds whichever people is poorer relative to what the cheapest useful upgrade needs;
// skewed:   feeds Helion 4 times out of 5 and the other god only when it must (shows war and conquest);
// greedy:   always feeds the same god (shows what the cross-currency costs and conquest do to a lopsided game);
// lazy:     never taps (the clash resolves itself; shows the floor).
const S = require("../../src/eternal-clash/sim.js");

const seeds = +(process.argv[2] || 6);
const minutes = +(process.argv[3] || 45);
const policy = process.argv[4] || "balanced";
const DT = 1 / 60;

function wants(w) {
  // the cheapest upgrade across both peoples, by total coin, that is not locked or maxed
  let best = null;
  for (const side of [0, 1]) {
    for (const it of w.shop(side)) {
      if (it.maxed || it.locked) continue;
      const total = it.cost.own + it.cost.other;
      // prefer ages when they are within ~2.5x of the cheapest option
      const score = total * (it.id === "advance" ? 0.45 : 1);
      if (!best || score < best.score) best = { side, id: it.id, cost: it.cost, score };
    }
  }
  return best;
}

function pickSide(w, rng) {
  if (policy === "greedy") return 0;
  if (policy === "skewed" && rng() < 0.8) return 0;
  const goal = wants(w);
  if (!goal) return rng() < 0.5 ? 0 : 1;
  const needOwn = goal.cost.own - w.civs[goal.side].cur;
  const needOther = goal.cost.other - w.civs[1 - goal.side].cur;
  // feed whichever currency is more short, as a fraction of what it costs
  const fa = needOwn / Math.max(1, goal.cost.own);
  const fb = needOther / Math.max(1, goal.cost.other);
  if (needOwn <= 0 && needOther <= 0) return goal.side;
  return fa >= fb ? goal.side : 1 - goal.side;
}

function run(seed) {
  const w = new S.World({ seed });
  let rngState = seed * 7919 + 13;
  const rng = () => ((rngState = (rngState * 1664525 + 1013904223) >>> 0) / 4294967296);
  let t = 0;
  const marks = {};
  const note = (k) => { if (marks[k] == null) marks[k] = t; };
  let want = 0; // side to cut the OTHER beam of
  let tapsLeft = 0;
  let nextTap = 0;
  let spent = 0;
  while (t < minutes * 60) {
    // shop: buy whatever is affordable, cheapest first, every few seconds
    if (w.phase === "result" && w.phaseT < DT * 2) {
      for (let guard = 0; guard < 6; guard++) {
        const g = wants(w);
        if (!g) break;
        const r = w.buy(g.side, g.id);
        if (!r.ok) break;
        spent++;
      }
      const tr = w.tradeOffer();
      if (tr.canBuy) w.buy(0, "trade");
    }
    if (w.phase === "clash" && tapsLeft === 0 && policy !== "lazy") {
      want = pickSide(w, rng); // the side that should WIN
      tapsLeft = 5;
      nextTap = t;
    }
    if (w.phase === "clash" && tapsLeft > 0 && t >= nextTap) {
      const lose = 1 - want;
      w.sever(lose, Math.max(0.1, w.beams[lose].head * 0.5));
      tapsLeft--;
      nextTap = t + 0.38;
    }
    if (w.phase === "result") tapsLeft = 0;
    w.step(DT);
    t += DT;
    for (const e of w.drainEvents()) {
      if (e.type === "age") note("age" + w.civs[e.side].age + (e.side ? "b" : "a"));
      if (e.type === "contact") note("contact");
      if (e.type === "war") note("war");
      if (e.type === "conquer") { marks.conquests = (marks.conquests || 0) + 1; }
    }
    if (w.civs[0].age >= S.MAX_AGE && w.civs[1].age >= S.MAX_AGE) { note("bothMax"); break; }
  }
  return { w, t, marks, spent };
}

const med = (a) => { a = a.filter((v) => v != null).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
const mm = (s) => (s == null ? "  -  " : (s / 60).toFixed(1).padStart(5) + "m");
const rs = [];
for (let s = 1; s <= seeds; s++) rs.push(run(s));
console.log(`policy=${policy}  seeds=${seeds}  limit=${minutes}min (game time, taps every 0.38s)`);
const keys = ["age1a", "age1b", "age2a", "age2b", "contact", "war", "age4a", "age4b", "age6a", "age6b", "age8a", "age8b", "bothMax"];
for (const k of keys) console.log(k.padEnd(9), mm(med(rs.map((r) => r.marks[k]))), `  reached by ${rs.filter((r) => r.marks[k] != null).length}/${seeds}`);
const last = rs.map((r) => `${r.w.civs[0].age}/${r.w.civs[1].age}`).join("  ");
console.log("ages at end (A/B) per seed:", last);
console.log("conquests (median):", med(rs.map((r) => r.marks.conquests || 0)), " rounds (median):", med(rs.map((r) => r.w.rounds)));
console.log("avg seconds per round:", (rs.reduce((a, r) => a + r.t / Math.max(1, r.w.rounds), 0) / seeds).toFixed(2));
