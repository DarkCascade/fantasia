/*
 * ETERNAL CLASH — pure simulation core (no rendering, no DOM).
 *
 * Two gods, Helion (the Sunborn) and Selune (the Moonkin), are locked in an
 * endless beam duel. The player never fires: they SEVER a beam by tapping it,
 * which cuts that beam for a moment so the other one surges forward. A round
 * ends when one beam reaches the other god; the winner's civilisation pays out
 * its own currency. Both currencies are needed to advance either civilisation
 * through the ages, and once both have grown up they meet, then go to war,
 * and an edge in one arena becomes an edge in the other.
 *
 * Units. The beam axis is normalised: god A's muzzle is x = -1, god B's is
 * x = +1, and the clash point `x` lives in between. A beam's own coordinate
 * `u` is the distance from ITS muzzle along the axis (0..2). The view scales
 * both by its own muzzle half-length.
 *
 * UMD: window.EternalClashSim in the browser, module.exports under Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.EternalClashSim = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ */
  /*  Tuning                                                             */
  /* ------------------------------------------------------------------ */

  const CFG = {
    chargeTime: 0.5, // gods gather power before a round
    fireTime: 0.38, // beams race out and meet in the middle
    resultTime: 2.1, // the winner's beam engulfs the loser
    resultSkipAfter: 0.85, // a tap after this skips the rest of the result
    severTime: 0.55, // how long a cut beam stays dark
    packetSpeed: 3.6, // u/s the severed remnant is eaten at
    repairSpeed: 5.2, // u/s the beam re-ignites forward
    rampDown: 16, // beam push falls this fast when cut (per s)
    rampUp: 2.7, // ...and returns this fast after release
    vMax: 0.37, // clash point speed when one beam is fully cut (x/s)
    accel: 9, // how snappily the clash point follows its target speed
    chainWindow: 0.8, // taps on the same beam inside this build a chain
    chainStep: 0.3, // +30% shove per chained tap
    chainMax: 2.4,
    drift: 0.1, // x/s of natural drift between gods of unequal power
    wobble: 0.16, // how lively an idle clash is
    pressureAfter: 6, // an idle clash starts leaning toward its leader
    winX: 0.94,
    swift: 2.5, // a win this fast earns the full overwhelm bonus
    slow: 6.5, // ...and one this slow earns none
    swiftBonus: 0.5,
  };

  const WIN_X = CFG.winX;
  const FAVOR_PER_WIN = 0.22;
  const FAVOR_DECAY = 0.012; // per second
  const CONTACT_AGE = 2; // both civilisations at Iron or beyond
  const TENSION_ROUNDS = 10; // rounds of uneasy trade before war
  const WAR_RATE = 0.03; // front units per second at full imbalance
  const WAR_LINE_EVERY = 24; // seconds between battle reports
  const CONQUEST_FALL = 2; // ages the vanquished fall
  const TRUCE = 45; // seconds the front holds after a conquest
  const MAX_HARVEST = 10;
  const MAX_ZEAL = 8;
  const MAX_TRADE = 5;
  const MAX_GLORY = 10; // conquests stop adding to the conqueror's yield past this

  /* ------------------------------------------------------------------ */
  /*  Content                                                            */
  /* ------------------------------------------------------------------ */

  const CIVS = [
    {
      id: "a",
      name: "Sunborn",
      god: "Helion",
      epithet: "the Unsetting",
      coin: "Suncoin",
      coins: "Suncoin",
      rgb: [255, 150, 40],
    },
    {
      id: "b",
      name: "Moonkin",
      god: "Selune",
      epithet: "the Tidal Veil",
      coin: "Moonpearl",
      coins: "Moonpearls",
      rgb: [60, 170, 255],
    },
  ];

  const AGES = [
    { name: "Stone Age", blurb: "Flint, fire and the first prayers.", war: "Spear-bands skirmish over a river ford." },
    { name: "Bronze Age", blurb: "Alloys, walls and the first temples.", war: "Chariots thunder across the border plains." },
    { name: "Iron Age", blurb: "Hard blades and hungry horizons.", war: "Iron-clad levies storm a hill fort." },
    { name: "Classical Age", blurb: "Empires, roads and epic poems.", war: "Phalanxes grind against each other at the strait." },
    { name: "Medieval Age", blurb: "Cathedrals, castles and crusades.", war: "A castle falls after a long, bitter siege." },
    { name: "Gunpowder Age", blurb: "Muskets, galleons and cannon-smoke.", war: "Broadsides roll across a smoking sea." },
    { name: "Industrial Age", blurb: "Steam, steel and smokestack skylines.", war: "Armoured trains rake the trench lines." },
    { name: "Atomic Age", blurb: "They split the atom, then the sky.", war: "Rockets arc over the horizon in silence." },
    { name: "Stellar Age", blurb: "They look up and see their gods.", war: "Orbital lances stitch fire across the dark." },
  ];
  const MAX_AGE = AGES.length - 1;

  /* ------------------------------------------------------------------ */
  /*  Economy                                                            */
  /* ------------------------------------------------------------------ */

  function yieldBase(age) {
    return 3 * Math.pow(2.15, age);
  }
  function advanceCost(age) {
    const own = Math.round(30 * Math.pow(3.0, age));
    return { own: own, other: Math.round(own * 0.34) };
  }
  function harvestCost(level) {
    const own = Math.round(18 * Math.pow(1.9, level));
    return { own: own, other: Math.round(own * 0.3) };
  }
  function zealCost(level) {
    const own = Math.round(26 * Math.pow(2.0, level));
    return { own: own, other: Math.round(own * 0.4) };
  }
  function tradeCost(level) {
    const c = Math.round(60 * Math.pow(2.4, level));
    return { own: c, other: c };
  }

  function newCiv() {
    return { age: 0, harvest: 0, zeal: 0, cur: 0, favor: 0, glory: 0, lifetime: 0 };
  }

  function godPower(civ, edge) {
    return (1 + 0.55 * civ.age) * (1 + 0.06 * civ.zeal) * (1 + 0.25 * edge);
  }
  function milPower(civ) {
    return (1 + 0.7 * civ.age) * (1 + 1.2 * civ.favor) * (1 + 0.04 * civ.glory);
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function newBeam() {
    return {
      head: 0, // u of the clash end
      stub: Infinity, // u where the live part (nearest the god) stops
      front: Infinity, // u where the severed remnant begins
      timer: 0, // seconds the cut still holds
      push: 1, // 0..1 how hard the beam is shoving right now
      severAge: 99, // seconds since the last cut
      repairing: false,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  World                                                              */
  /* ------------------------------------------------------------------ */

  class World {
    constructor(opts) {
      opts = opts || {};
      this.rng = mulberry32(opts.seed != null ? opts.seed : (Math.random() * 4294967296) >>> 0);
      this.demo = !!opts.demo;
      this.civs = [newCiv(), newCiv()];
      this.rel = "isolated"; // isolated -> contact -> war
      this.front = 0; // -1: Sunborn's capital ... +1: Moonkin's capital (war)
      this.truce = 0;
      this.warClock = 0;
      this.contactRounds = 0;
      this.trade = 0;
      this.rounds = 0;
      this.stats = { wins: [0, 0], taps: 0, fastest: 0, conquests: [0, 0] };
      this.t = 0;
      this.events = [];
      this.ph1 = this.rng() * 6.28;
      this.ph2 = this.rng() * 6.28;
      this.demoT = 1;
      if (opts.save) this.load(opts.save);
      this.startRound();
    }

    emit(type, data) {
      const e = data || {};
      e.type = type;
      this.events.push(e);
    }
    drainEvents() {
      const e = this.events;
      this.events = [];
      return e;
    }

    /* ---- derived numbers ---- */

    // War edge in [-1, 1] for a side: positive when that civ is winning.
    edge(side) {
      if (this.rel !== "war") return 0;
      return side === 0 ? this.front : -this.front;
    }
    power(side) {
      return godPower(this.civs[side], this.edge(side));
    }
    yieldFor(side) {
      const c = this.civs[side];
      let y = yieldBase(c.age) * (1 + 0.25 * c.harvest) * (1 + 0.1 * c.glory);
      if (this.rel === "war") y *= 1 + 0.35 * this.edge(side);
      return Math.max(1, Math.round(y));
    }
    // A hint of how the clash will go with no taps at all: -1 (A loses) .. 1.
    lean() {
      const a = this.power(0);
      const b = this.power(1);
      return (a - b) / (a + b);
    }

    /* ---- rounds ---- */

    startRound() {
      this.phase = "charge";
      this.phaseT = 0;
      this.x = 0;
      this.v = 0;
      this.roundT = 0;
      this.roundTaps = 0;
      this.winner = -1;
      this.chain = 0;
      this.chainSide = -1;
      this.chainT = 99;
      this.beams = [newBeam(), newBeam()];
      this.fireP = 0;
      this.emit("phase", { phase: "charge" });
    }

    setPhase(p) {
      this.phase = p;
      this.phaseT = 0;
      this.emit("phase", { phase: p });
    }

    // Tap a beam. `side` 0 = A (left), 1 = B (right); `u` is the tap position
    // along that beam measured from its muzzle, in normalised units (0..2).
    sever(side, u) {
      if (this.phase === "result") {
        if (this.phaseT >= CFG.resultSkipAfter) this.startRound();
        return false;
      }
      if (this.phase !== "clash") return false;
      const b = this.beams[side];
      const o = this.beams[1 - side];
      u = clamp(u, 0.02, Math.max(0.05, b.head));
      this.stats.taps++;
      this.roundTaps++;
      if (this.chainSide === side && this.chainT < CFG.chainWindow) this.chain++;
      else this.chain = 1;
      this.chainSide = side;
      this.chainT = 0;
      if (b.timer <= 0) {
        // a fresh cut
        b.stub = Math.min(u, b.head);
        b.front = b.stub;
      }
      b.timer = CFG.severTime;
      b.severAge = 0;
      b.repairing = false;
      // The other beam is freed at once if it was dark.
      if (o.timer > 0) o.timer = Math.min(o.timer, 0.05);
      this.emit("sever", { side: side, u: u, chain: this.chain });
      return true;
    }

    skip() {
      if (this.phase === "result" && this.phaseT >= CFG.resultSkipAfter) this.startRound();
    }

    step(dt) {
      while (dt > 0) {
        const h = Math.min(dt, 1 / 60);
        this._step(h);
        dt -= h;
      }
    }

    _step(dt) {
      this.t += dt;
      this._war(dt);
      if (this.demo) this._autoplay(dt);
      this.phaseT += dt;
      switch (this.phase) {
        case "charge":
          if (this.phaseT >= CFG.chargeTime) {
            this.setPhase("fire");
            this.fireP = 0;
          }
          break;
        case "fire": {
          this.fireP = clamp(this.phaseT / CFG.fireTime, 0, 1);
          this.beams[0].head = this.fireP;
          this.beams[1].head = this.fireP;
          if (this.fireP >= 1) {
            this.setPhase("clash");
            this.x = 0;
            this.roundT = 0;
            this.emit("clash", {});
          }
          break;
        }
        case "clash":
          this._clash(dt);
          break;
        case "result":
          this._result(dt);
          break;
      }
    }

    _updateBeam(i, dt) {
      const b = this.beams[i];
      b.severAge += dt;
      b.head = i === 0 ? 1 + this.x : 1 - this.x;
      if (b.timer > 0) {
        b.timer -= dt;
        b.push = Math.max(0, b.push - CFG.rampDown * dt);
        if (b.front < b.head) b.front += CFG.packetSpeed * dt;
        if (b.timer <= 0) {
          b.timer = 0;
          b.repairing = true;
          this.emit("repair", { side: i });
        }
      } else {
        b.push = Math.min(1, b.push + CFG.rampUp * dt);
        if (b.repairing) {
          b.stub += CFG.repairSpeed * dt;
          if (b.front < b.head) b.front += CFG.packetSpeed * dt;
          if (b.stub >= Math.min(b.front, b.head)) {
            b.stub = Infinity;
            b.front = Infinity;
            b.repairing = false;
            this.emit("restored", { side: i });
          }
        }
      }
    }

    _clash(dt) {
      this.roundT += dt;
      this.chainT += dt;
      const A = this.beams[0];
      const B = this.beams[1];
      this._updateBeam(0, dt);
      this._updateBeam(1, dt);

      // How hard each beam shoves the clash point.
      const rs = A.push - B.push; // -1 .. 1, from cuts alone
      const pa = this.power(0);
      const pb = this.power(1);
      const rg = (pa - pb) / (pa + pb); // god power imbalance
      const both = Math.min(A.push, B.push);
      let boost = 1;
      if (this.chain > 1 && this.chainT < CFG.chainWindow * 1.4) {
        const cutSide = this.chainSide;
        if ((cutSide === 0 && rs < 0) || (cutSide === 1 && rs > 0)) {
          boost = Math.min(CFG.chainMax, 1 + CFG.chainStep * (this.chain - 1));
        }
      }
      const wob =
        CFG.wobble * (0.62 * Math.sin(this.t * 1.7 + this.ph1) + 0.38 * Math.sin(this.t * 3.1 + this.ph2));
      let vT = CFG.vMax * rs * boost + (CFG.drift * rg + wob * 0.55) * both;
      if (this.roundT > CFG.pressureAfter) {
        const k = clamp((this.roundT - CFG.pressureAfter) / 8, 0, 1);
        vT += 0.2 * k * (this.x >= 0 ? 1 : -1);
      }
      this.v += (vT - this.v) * (1 - Math.exp(-CFG.accel * dt));
      this.x = clamp(this.x + this.v * dt, -1, 1);
      this.beams[0].head = 1 + this.x;
      this.beams[1].head = 1 - this.x;

      if (this.x >= WIN_X) this._win(0);
      else if (this.x <= -WIN_X) this._win(1);
    }

    _win(side) {
      this.winner = side;
      const civ = this.civs[side];
      const other = this.civs[1 - side];
      // Faster wins pay more; an idle, drifting win pays the plain yield.
      const k = clamp((this.roundT - CFG.swift) / (CFG.slow - CFG.swift), 0, 1);
      const bonus = 1 + CFG.swiftBonus * (1 - k);
      const reward = Math.max(1, Math.round(this.yieldFor(side) * bonus));
      civ.cur += reward;
      civ.lifetime += reward;
      let spill = 0;
      if (this.trade > 0 && this.rel !== "isolated") {
        spill = Math.round(reward * 0.06 * this.trade);
        other.cur += spill;
        other.lifetime += spill;
      }
      civ.favor = Math.min(1, civ.favor + FAVOR_PER_WIN);
      this.stats.wins[side]++;
      if (this.rel === "contact") this.contactRounds++;
      this.rounds++;
      if (!this.stats.fastest || this.roundT < this.stats.fastest) this.stats.fastest = this.roundT;
      this.lastWin = { side: side, reward: reward, bonus: bonus, time: this.roundT, spill: spill, taps: this.roundTaps };
      this.emit("win", this.lastWin);
      this.setPhase("result");
    }

    _result(dt) {
      const target = this.winner === 0 ? 1 : -1;
      this.x += clamp(target - this.x, -2.6 * dt, 2.6 * dt);
      this._updateBeam(0, dt);
      this._updateBeam(1, dt);
      // The loser's beam is gone; the winner's is whole.
      const lose = this.beams[1 - this.winner];
      lose.push = 0;
      lose.stub = Infinity;
      lose.front = Infinity;
      const win = this.beams[this.winner];
      win.stub = Infinity;
      win.front = Infinity;
      win.push = 1;
      if (this.phaseT >= CFG.resultTime) this.startRound();
    }

    /* ---- the long game: contact and war ---- */

    _war(dt) {
      const a = this.civs[0];
      const b = this.civs[1];
      a.favor = Math.max(0, a.favor - FAVOR_DECAY * dt);
      b.favor = Math.max(0, b.favor - FAVOR_DECAY * dt);
      if (this.demo) return;
      if (this.rel === "isolated" && Math.min(a.age, b.age) >= CONTACT_AGE) {
        this.rel = "contact";
        this.contactRounds = 0;
        this.emit("contact", {});
      }
      if (this.rel === "contact" && this.contactRounds >= TENSION_ROUNDS) {
        this.rel = "war";
        this.front = 0;
        this.warClock = 0;
        this.emit("war", {});
      }
      if (this.rel !== "war") return;
      if (this.truce > 0) {
        this.truce = Math.max(0, this.truce - dt);
        return;
      }
      const sa = milPower(a);
      const sb = milPower(b);
      this.front = clamp(this.front + (WAR_RATE * (sa - sb)) / (sa + sb) * dt, -1.05, 1.05);
      this.warClock += dt;
      if (this.warClock >= WAR_LINE_EVERY) {
        this.warClock = 0;
        const lead = this.front >= 0 ? 0 : 1;
        const age = Math.max(a.age, b.age);
        this.emit("battle", { age: age, lead: lead, text: AGES[age].war });
      }
      if (this.front >= 1) this._conquer(0);
      else if (this.front <= -1) this._conquer(1);
    }

    _conquer(winner) {
      const loser = 1 - winner;
      const l = this.civs[loser];
      const w = this.civs[winner];
      const from = l.age;
      l.age = Math.max(0, l.age - CONQUEST_FALL);
      l.favor = 0;
      w.glory = Math.min(MAX_GLORY, w.glory + 1);
      w.favor = 0.5;
      this.stats.conquests[winner]++;
      this.front = 0;
      this.truce = TRUCE;
      this.warClock = 0;
      this.emit("conquer", { winner: winner, loser: loser, from: from, to: l.age });
    }

    /* ---- the shop ---- */

    costOf(side, id) {
      const c = this.civs[side];
      switch (id) {
        case "advance":
          return advanceCost(c.age);
        case "harvest":
          return harvestCost(c.harvest);
        case "zeal":
          return zealCost(c.zeal);
        case "trade":
          return tradeCost(this.trade);
      }
      return null;
    }

    // What can be bought for a side, in display order.
    shop(side) {
      const c = this.civs[side];
      const mk = (id, name, desc, level, max, extra) => {
        const maxed = level >= max;
        const cost = maxed ? null : this.costOf(side, id);
        const locked = extra && extra.locked ? extra.locked : "";
        const ok = !maxed && !locked && this.canAfford(side, cost);
        return { id: id, name: name, desc: desc, level: level, max: max, maxed: maxed, cost: cost, locked: locked, canBuy: ok };
      };
      const nextAge = AGES[Math.min(MAX_AGE, c.age + 1)];
      return [
        mk("advance", c.age >= MAX_AGE ? "Stellar Ascendant" : "Advance to the " + nextAge.name, nextAge.blurb, c.age, MAX_AGE),
        mk("harvest", "Tithes & Tribute", "+25% " + CIVS[side].coin + " from every win", c.harvest, MAX_HARVEST),
        mk("zeal", "Zeal of " + CIVS[side].god, "+6% beam power: the god wins more clashes untouched", c.zeal, MAX_ZEAL),
      ];
    }

    tradeOffer() {
      const level = this.trade;
      const maxed = level >= MAX_TRADE;
      const cost = maxed ? null : tradeCost(level);
      const locked = this.rel === "isolated" ? "Unlocks when the two peoples meet" : "";
      const ok = !maxed && !locked && this.civs[0].cur >= cost.own && this.civs[1].cur >= cost.other;
      return {
        id: "trade",
        name: "Trade Routes",
        desc: "Each win also sends +6% of its pay to the other people",
        level: level,
        max: MAX_TRADE,
        maxed: maxed,
        cost: cost,
        locked: locked,
        canBuy: ok,
      };
    }

    canAfford(side, cost) {
      if (!cost) return false;
      return this.civs[side].cur >= cost.own && this.civs[1 - side].cur >= cost.other;
    }

    buy(side, id) {
      if (this.demo) return { ok: false, reason: "demo" };
      const c = this.civs[side];
      let item;
      if (id === "trade") item = this.tradeOffer();
      else item = this.shop(side).find((s) => s.id === id);
      if (!item) return { ok: false, reason: "unknown" };
      if (item.maxed) return { ok: false, reason: "maxed" };
      if (item.locked) return { ok: false, reason: item.locked };
      if (!item.canBuy) return { ok: false, reason: "poor" };
      const cost = item.cost;
      c.cur -= cost.own;
      this.civs[1 - side].cur -= cost.other;
      if (id === "advance") {
        c.age++;
        this.emit("age", { side: side, age: c.age });
      } else if (id === "harvest") {
        c.harvest++;
      } else if (id === "zeal") {
        c.zeal++;
      } else if (id === "trade") {
        this.trade++;
      }
      this.emit("buy", { side: side, id: id });
      return { ok: true };
    }

    /* ---- demo autoplayer for the title screen ---- */

    _autoplay(dt) {
      if (this.phase !== "clash") return;
      this.demoT -= dt;
      if (this.demoT > 0) return;
      this.demoT = 0.18 + this.rng() * 0.5 + (this.rng() < 0.25 ? 1.2 : 0);
      // favour the side that is currently losing so it stays a duel
      const side = this.rng() < 0.5 + this.x * 0.45 ? 0 : 1;
      const b = this.beams[side];
      this.sever(side, this.rng() * Math.max(0.2, b.head));
    }

    /* ---- save / load ---- */

    serialize() {
      return {
        v: 1,
        civs: this.civs.map((c) => ({
          age: c.age,
          harvest: c.harvest,
          zeal: c.zeal,
          cur: c.cur,
          favor: c.favor,
          glory: c.glory,
          lifetime: c.lifetime,
        })),
        rel: this.rel,
        front: this.front,
        truce: this.truce,
        contactRounds: this.contactRounds,
        trade: this.trade,
        rounds: this.rounds,
        stats: this.stats,
      };
    }

    load(s) {
      if (!s || s.v !== 1 || !Array.isArray(s.civs) || s.civs.length !== 2) return false;
      const num = (v, d, lo, hi) => (typeof v === "number" && isFinite(v) ? clamp(v, lo, hi) : d);
      for (let i = 0; i < 2; i++) {
        const c = s.civs[i] || {};
        const t = this.civs[i];
        t.age = Math.round(num(c.age, 0, 0, MAX_AGE));
        t.harvest = Math.round(num(c.harvest, 0, 0, MAX_HARVEST));
        t.zeal = Math.round(num(c.zeal, 0, 0, MAX_ZEAL));
        t.cur = Math.max(0, num(c.cur, 0, 0, 1e15));
        t.favor = num(c.favor, 0, 0, 1);
        t.glory = Math.round(num(c.glory, 0, 0, 999));
        t.lifetime = num(c.lifetime, 0, 0, 1e18);
      }
      this.rel = s.rel === "contact" || s.rel === "war" ? s.rel : "isolated";
      this.front = num(s.front, 0, -1, 1);
      this.truce = num(s.truce, 0, 0, TRUCE);
      this.contactRounds = Math.round(num(s.contactRounds, 0, 0, 9999));
      this.trade = Math.round(num(s.trade, 0, 0, MAX_TRADE));
      this.rounds = Math.round(num(s.rounds, 0, 0, 1e9));
      if (s.stats && Array.isArray(s.stats.wins)) {
        this.stats.wins = [num(s.stats.wins[0], 0, 0, 1e9), num(s.stats.wins[1], 0, 0, 1e9)];
        this.stats.taps = num(s.stats.taps, 0, 0, 1e12);
        this.stats.fastest = num(s.stats.fastest, 0, 0, 1e4);
        if (Array.isArray(s.stats.conquests)) this.stats.conquests = [num(s.stats.conquests[0], 0, 0, 1e6), num(s.stats.conquests[1], 0, 0, 1e6)];
      }
      return true;
    }
  }

  return {
    World: World,
    CFG: CFG,
    CIVS: CIVS,
    AGES: AGES,
    MAX_AGE: MAX_AGE,
    MAX_HARVEST: MAX_HARVEST,
    MAX_ZEAL: MAX_ZEAL,
    MAX_TRADE: MAX_TRADE,
    MAX_GLORY: MAX_GLORY,
    CONTACT_AGE: CONTACT_AGE,
    TENSION_ROUNDS: TENSION_ROUNDS,
    CONQUEST_FALL: CONQUEST_FALL,
    WIN_X: WIN_X,
    yieldBase: yieldBase,
    advanceCost: advanceCost,
    harvestCost: harvestCost,
    zealCost: zealCost,
    tradeCost: tradeCost,
    godPower: godPower,
    milPower: milPower,
  };
});
