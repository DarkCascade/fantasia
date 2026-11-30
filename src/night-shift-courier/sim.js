/*
 * Night Shift Courier — simulation core (no rendering, no DOM).
 *
 * UMD: `window.NightShiftSim` in the browser, `module.exports` under Node
 * (test/night-shift-courier.test.js and experiments/night-shift-bot drive it).
 * Needs levels.js loaded first (`window.NightShiftLevels` / `require`).
 *
 * `World` is one leg of the shift: a courier with a cargo integrity bar, a
 * snap-tether grapple, parcels to toss into drop chutes, and a rooftop course.
 * All mutable state lives in `world.d` (plain data) so `clone()` is a
 * structuredClone — the balance bot plans by cloning the world and rolling it
 * forward. The level itself is immutable and shared.
 *
 * Step it at a fixed 1/60 s: `world.step(1/60)`. Input is applied through
 * `setInput` (held keys), `pressJump/pressGrapple/releaseGrapple/pressToss`
 * (edges) and `aim(x, y)` (world coordinates). Drain `drainEvents()` for
 * one-shot effects (sounds, particles, toasts).
 *
 * `Campaign` is the whole 5-leg run: cash, score, waystation upgrades.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./levels.js"));
  else root.NightShiftSim = factory(root.NightShiftLevels);
})(typeof self !== "undefined" ? self : this, function (Levels) {
  "use strict";

  /** Every number that decides how the courier feels lives here. */
  const TUNE = {
    sub: 3, // physics substeps per 1/60 s tick
    gravity: 1500,
    fallMax: 1100,
    runMax: 270,
    runAccel: 2300,
    groundFric: 2800,
    airAccel: 1700,
    jumpV: 560,
    airJumpV: 520,
    jumpCut: 230,
    coyote: 0.1,
    buffer: 0.12,
    width: 20,
    standH: 34,
    slideH: 18,
    slideFric: 360,
    slideMin: 170,
    slideKeep: 70,
    crawl: 130, // creep speed while roofed in under a beam
    brakeDrag: 5.0,
    brakeFall: 300,
    // grapple
    range: 380,
    coilRange: 1.25,
    coilSeeMul: 1.5,
    aimTol: 150,
    tapT: 0.2,
    reelSpeed: 860,
    reelExit: 340,
    reelMax: 1.0,
    reelDone: 30,
    swingPump: 600,
    swingDrag: 0.12,
    excessDrag: 1.3, // free-flight bleed of speed above a run (1/s)
    swingMax: 760,
    releaseBoost: 1.06,
    // kinetic reel upgrade
    kineticMin: 470,
    kineticFrac: 0.9,
    boostT: 1.4,
    boostRun: 1.35,
    boostKick: 1.1,
    // damage
    safeLand: 640,
    landDmg: 0.06,
    wallSafe: 380,
    wallDmg: 0.05,
    glassSafe: 380,
    harness: 0.5,
    fallDmg: 12,
    respawnPenalty: 5,
    // wind / vents
    ventMaxRise: 430,
    // delivery
    tossR: 210,
    baseTip: 100,
  };

  const CARGO = {
    standard: { name: "Parcel", gm: 1, lift: 1, wind: 1, dmg: 1, value: 1, color: "#d9a45b" },
    heavy: { name: "Anvil crate", gm: 1.22, lift: 0.45, wind: 0.7, dmg: 1, value: 1.25, color: "#8a8f98" },
    light: { name: "Paper lanterns", gm: 0.88, lift: 1.9, wind: 1.35, dmg: 1, value: 1.1, color: "#ff8fa3" },
    fragile: { name: "Glassware", gm: 1, lift: 1, wind: 1, dmg: 1.8, value: 1.5, color: "#7fe0ff" },
  };

  const UPGRADES = {
    harness: { name: "Gyro-Stabilized Harness", desc: "Hard landings and wall hits damage the cargo 50% less.", cost: 350 },
    coil: { name: "Extended Coil", desc: "Grapple range +25%, and rings light up from farther away.", cost: 450 },
    reel: { name: "Kinetic Reel", desc: "Let go of a swing at peak speed for a speed burst and a fresh air jump.", cost: 550 },
  };

  // Query stamp for World.near(): global, because the stamps are written onto the
  // shared (immutable-otherwise) level surfaces and several Worlds may be live.
  let QID = 0;

  const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /** Anchor (grapple ring) position at time t. */
  function anchorAt(a, t, out) {
    const m = a.move;
    if (!m) {
      out.x = a.x;
      out.y = a.y;
      out.vx = 0;
      out.vy = 0;
      return out;
    }
    const w = (Math.PI * 2) / m.period;
    const ph = w * t + (m.phase || 0);
    out.x = a.x + (m.ax || 0) * Math.sin(ph);
    out.y = a.y + (m.ay || 0) * Math.sin(ph * 0.9 + 1);
    out.vx = (m.ax || 0) * w * Math.cos(ph);
    out.vy = (m.ay || 0) * w * 0.9 * Math.cos(ph * 0.9 + 1);
    return out;
  }

  /** Segment vs rect (slab method). */
  function segHitsRect(x0, y0, x1, y1, r) {
    let t0 = 0;
    let t1 = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const p = [-dx, dx, -dy, dy];
    const q = [x0 - r.x, r.x + r.w - x0, y0 - r.y, r.y + r.h - y0];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return false;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return false;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return false;
          if (t < t1) t1 = t;
        }
      }
    }
    return true;
  }

  class World {
    constructor(levelIndex, opts) {
      opts = opts || {};
      this.level = typeof levelIndex === "number" ? Levels.build(levelIndex) : levelIndex;
      this.levelIndex = typeof levelIndex === "number" ? levelIndex : opts.index || 0;
      this.upgrades = Object.assign({ harness: false, coil: false, reel: false }, opts.upgrades || {});
      this.record = opts.record !== false; // push events (the bot turns this off)
      this._tmp = { x: 0, y: 0, vx: 0, vy: 0 };
      const L = this.level;
      const cp = L.checkpoints[0];
      this.d = {
        t: 0,
        time: 0,
        phase: "play", // play | won | failed
        failReason: "",
        p: {
          x: L.start.x, y: L.start.y, vx: 0, vy: 0, w: TUNE.width, h: TUNE.standH,
          face: 1, onGround: true, gs: -1, sliding: false, coyote: 0, buf: 0,
          airJumps: 1, boostT: 0, jumpHeld: false, rising: false,
          airT: 0, speedPeak: 0,
        },
        rope: null, // {ai, len, mode, t, peak}
        input: { left: false, right: false, brake: false, aimX: 0, aimY: 0 },
        integrity: 100,
        parcels: L.cargo.slice(),
        served: L.chutes.map(() => false),
        broken: L.glass.map(() => false),
        gateClosed: L.gates.map(() => false),
        cp: 0,
        cpState: cp,
        tips: 0,
        delivered: 0,
        combo: 0,
        stats: { falls: 0, hurt: 0, hardLandings: 0, driveBys: 0, swings: 0, reels: 0, kinetic: 0 },
        result: null,
        events: [],
      };
      this.cpIndex = 0;
      this.d.cp = 0;
    }

    clone() {
      const w = Object.create(World.prototype);
      w.level = this.level;
      w.levelIndex = this.levelIndex;
      w.upgrades = this.upgrades;
      w.record = this.record;
      w._tmp = { x: 0, y: 0, vx: 0, vy: 0 };
      w.d = structuredClone(this.d);
      return w;
    }

    /* ---------- derived numbers ---------- */

    cargo() {
      const k = this.d.parcels[0];
      return CARGO[k] || CARGO.standard;
    }
    range() {
      return TUNE.range * (this.upgrades.coil ? TUNE.coilRange : 1);
    }
    seeRange() {
      return this.range() * (this.upgrades.coil ? TUNE.coilSeeMul : 1);
    }
    dmgMul() {
      return this.cargo().dmg * (this.upgrades.harness ? TUNE.harness : 1);
    }
    anchorPos(i) {
      return anchorAt(this.level.anchors[i], this.d.t, { x: 0, y: 0, vx: 0, vy: 0 });
    }
    /** Anchor indices a player could aim at right now (for highlighting). */
    visibleAnchors() {
      const p = this.d.p;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      const see = this.seeRange();
      const out = [];
      const tmp = { x: 0, y: 0, vx: 0, vy: 0 };
      this.level.anchors.forEach((a, i) => {
        anchorAt(a, this.d.t, tmp);
        const dd = Math.hypot(tmp.x - cx, tmp.y - cy);
        if (dd <= see) out.push({ i, inRange: dd <= this.range() });
      });
      return out;
    }

    emit(e) {
      if (this.record) this.d.events.push(e);
    }
    drainEvents() {
      const e = this.d.events;
      this.d.events = [];
      return e;
    }

    /* ---------- input ---------- */

    setInput(i) {
      const inp = this.d.input;
      if (i.left !== undefined) inp.left = !!i.left;
      if (i.right !== undefined) inp.right = !!i.right;
      if (i.brake !== undefined) inp.brake = !!i.brake;
      if (i.jumpHeld !== undefined) this.d.p.jumpHeld = !!i.jumpHeld;
    }
    aim(x, y) {
      this.d.input.aimX = x;
      this.d.input.aimY = y;
    }

    pressJump() {
      const d = this.d;
      if (d.phase !== "play") return;
      d.p.jumpHeld = true;
      if (d.rope && d.rope.mode === "swing") {
        this.startReel();
        return;
      }
      d.p.buf = TUNE.buffer;
    }
    releaseJump() {
      this.d.p.jumpHeld = false;
    }

    /** The ring a grapple at the current aim would grab, or -1 (no side effects). */
    aimTarget(tol) {
      const d = this.d;
      const p = d.p;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      const inp = d.input;
      const range = this.range();
      const tmp = { x: 0, y: 0, vx: 0, vy: 0 };
      let best = -1;
      let bestD = tol || TUNE.aimTol;
      this.level.anchors.forEach((a, i) => {
        anchorAt(a, d.t, tmp);
        const dist = Math.hypot(tmp.x - cx, tmp.y - cy);
        if (dist > range || dist < 40) return;
        const da = Math.hypot(tmp.x - inp.aimX, tmp.y - inp.aimY);
        if (da >= bestD) return;
        if (this.blocked(cx, cy, tmp.x, tmp.y)) return;
        best = i;
        bestD = da;
      });
      return best;
    }

    pressGrapple(ax, ay, tol) {
      const d = this.d;
      if (d.phase !== "play" || d.rope) return false;
      if (ax !== undefined) this.aim(ax, ay);
      const p = d.p;
      const inp = d.input;
      const best = this.aimTarget(tol);
      if (best < 0) {
        this.emit({ t: "whiff", x: inp.aimX, y: inp.aimY });
        return false;
      }
      const tmp = anchorAt(this.level.anchors[best], d.t, { x: 0, y: 0, vx: 0, vy: 0 });
      const cx = p.x;
      const cy = p.y - p.h / 2;
      d.rope = { ai: best, len: Math.max(70, Math.hypot(tmp.x - cx, tmp.y - cy)), mode: "swing", t: 0, peak: 0, held: true };
      p.airJumps = 1;
      d.stats.swings++;
      this.emit({ t: "grapple", ai: best });
      return true;
    }

    /** Keyboard fallback: grapple the best ring ahead and above. */
    pressGrappleAuto() {
      const p = this.d.p;
      return this.pressGrapple(p.x + p.face * 200, p.y - p.h / 2 - 170, 260);
    }

    releaseGrapple() {
      const d = this.d;
      const r = d.rope;
      if (!r) return;
      r.held = false;
      if (r.mode !== "swing") return;
      if (r.t < TUNE.tapT) this.startReel();
      else this.detach(true);
    }

    startReel() {
      const r = this.d.rope;
      if (!r) return;
      r.mode = "reel";
      r.t = 0;
      this.d.stats.reels++;
      this.emit({ t: "reel", ai: r.ai });
    }

    detach(launch) {
      const d = this.d;
      const r = d.rope;
      if (!r) return;
      const p = d.p;
      const sp = Math.hypot(p.vx, p.vy);
      if (launch && r.mode === "swing") {
        p.vx *= TUNE.releaseBoost;
        p.vy *= TUNE.releaseBoost;
        if (this.upgrades.reel && sp >= TUNE.kineticMin && sp >= r.peak * TUNE.kineticFrac) {
          p.boostT = TUNE.boostT;
          p.vx *= TUNE.boostKick;
          p.airJumps = 1;
          d.stats.kinetic++;
          this.emit({ t: "kinetic", speed: sp });
        }
      }
      p.airJumps = 1;
      d.rope = null;
      this.emit({ t: "release", speed: sp });
    }

    pressToss() {
      const d = this.d;
      if (d.phase !== "play") return;
      if (!d.parcels.length) {
        this.emit({ t: "tossNone" });
        return;
      }
      const p = d.p;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      let bi = -1;
      let bd = TUNE.tossR;
      this.level.chutes.forEach((c, i) => {
        if (d.served[i]) return;
        const dd = Math.hypot(c.x - cx, c.y - 40 - cy);
        if (dd < bd) {
          bd = dd;
          bi = i;
        }
      });
      if (bi < 0) {
        this.emit({ t: "tossMiss" });
        return;
      }
      const kind = d.parcels.shift();
      const cg = CARGO[kind] || CARGO.standard;
      d.served[bi] = true;
      const speed = Math.hypot(p.vx, p.vy);
      const air = !p.onGround;
      const drive = air || speed > 220;
      const condition = 0.5 + 0.5 * (d.integrity / 100);
      const combo = 1 + Math.min(0.5, 0.1 * d.combo);
      const amount = Math.round(TUNE.baseTip * cg.value * condition * (drive ? 1.5 : 1) * combo);
      d.combo++;
      d.delivered++;
      d.tips += amount;
      if (drive) d.stats.driveBys++;
      this.emit({ t: "toss", ci: bi, kind, amount, drive, air, combo: d.combo });
    }

    /* ---------- geometry helpers ---------- */

    near(x0, x1) {
      const L = this.level;
      const c0 = clamp(Math.floor(x0 / L.cell) + 1, 0, L.grid.length - 1);
      const c1 = clamp(Math.floor(x1 / L.cell) + 1, 0, L.grid.length - 1);
      if (c0 === c1) return L.grid[c0];
      const out = [];
      const qid = ++QID;
      for (let c = c0; c <= c1; c++) {
        const g = L.grid[c];
        for (let k = 0; k < g.length; k++) {
          const s = g[k];
          if (s._q !== qid) {
            s._q = qid;
            out.push(s);
          }
        }
      }
      return out;
    }

    isSolid(s) {
      return s.k === "solid" || (s.k === "gate" && this.d.gateClosed[s.gi]);
    }

    blocked(x0, y0, x1, y1) {
      const list = this.near(Math.min(x0, x1) - 4, Math.max(x0, x1) + 4);
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (this.isSolid(s) && segHitsRect(x0, y0, x1, y1, s)) return true;
      }
      return false;
    }

    awningY(s, x) {
      return s.y1 + (x - s.x1) * s.slope;
    }

    canStand() {
      const p = this.d.p;
      const hw = p.w / 2;
      const top = p.y - TUNE.standH;
      const list = this.near(p.x - 16, p.x + 16);
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!this.isSolid(s)) continue;
        if (p.x + hw > s.x && p.x - hw < s.x + s.w && p.y - 1 > s.y && top < s.y + s.h) return false;
      }
      return true;
    }

    moveX(dx) {
      const d = this.d;
      const p = d.p;
      if (dx === 0) return 0;
      p.x += dx;
      const hw = p.w / 2;
      const list = this.near(p.x - 14, p.x + 14);
      let hit = 0;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!this.isSolid(s)) continue;
        if (p.x + hw > s.x && p.x - hw < s.x + s.w && p.y > s.y + 0.01 && p.y - p.h < s.y + s.h - 0.01) {
          if (dx > 0) {
            p.x = s.x - hw;
            hit = 1;
          } else {
            p.x = s.x + s.w + hw;
            hit = -1;
          }
        }
      }
      return hit;
    }

    /** Move vertically. Returns the impact speed if we landed (>=0), else -1. */
    moveY(dy) {
      const d = this.d;
      const p = d.p;
      if (dy === 0) return -1;
      const prevFeet = p.y;
      const prevHead = p.y - p.h;
      p.y += dy;
      const hw = p.w / 2;
      const list = this.near(p.x - 14, p.x + 14);
      if (dy > 0) {
        let landY = Infinity;
        let landS = null;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (!(p.x + hw > s.x && p.x - hw < s.x + s.w)) continue;
          let top = -1;
          if (this.isSolid(s)) {
            if (p.y > s.y && prevFeet <= s.y + 0.01 && p.y - p.h < s.y + s.h) top = s.y;
          } else if (s.k === "oneway") {
            if (prevFeet <= s.y + 0.5 && p.y >= s.y) top = s.y;
          } else if (s.k === "glass") {
            if (!d.broken[s.gi] && prevFeet <= s.y + 0.5 && p.y >= s.y) top = s.y;
          } else if (s.k === "awning") {
            if (p.x >= s.x1 && p.x <= s.x2) {
              const sy = this.awningY(s, p.x);
              if (prevFeet <= sy + 4 && p.y >= sy) top = sy;
            }
          }
          if (top >= 0 && top < landY) {
            landY = top;
            landS = s;
          }
        }
        if (landS) {
          const impact = p.vy;
          if (landS.k === "glass" && impact > TUNE.glassSafe) {
            // Too hard: the skylight goes. Keep falling (a little slower).
            d.broken[landS.gi] = true;
            p.vy *= 0.75;
            this.emit({ t: "glass", gi: landS.gi, x: p.x, y: landS.y, impact });
            return -1;
          }
          p.y = landY;
          p.vy = 0;
          p.onGround = true;
          p.gs = landS.i;
          return impact;
        }
      } else {
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (!this.isSolid(s)) continue;
          if (p.x + hw > s.x && p.x - hw < s.x + s.w && p.y - p.h < s.y + s.h && prevHead >= s.y + s.h - 0.01 && p.y > s.y) {
            p.y = s.y + s.h + p.h;
            if (p.vy < -420) this.hurt((-p.vy - 420) * 0.03 * this.dmgMul(), "ceiling");
            p.vy = 0;
          }
        }
      }
      return -1;
    }

    /** Is there something to stand on right under the feet? Returns surface or null. */
    probeGround() {
      const p = this.d.p;
      const hw = p.w / 2;
      const list = this.near(p.x - 14, p.x + 14);
      let best = null;
      let bestY = Infinity;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!(p.x + hw > s.x && p.x - hw < s.x + s.w)) continue;
        let top = -1;
        if (this.isSolid(s) || s.k === "oneway" || (s.k === "glass" && !this.d.broken[s.gi])) {
          if (s.y >= p.y - 0.6 && s.y <= p.y + 2.2) top = s.y;
        } else if (s.k === "awning") {
          if (p.x >= s.x1 && p.x <= s.x2) {
            const sy = this.awningY(s, p.x);
            if (sy >= p.y - 3 && sy <= p.y + 3.5) top = sy;
          }
        }
        if (top >= 0 && top < bestY) {
          bestY = top;
          best = s;
        }
      }
      return best;
    }

    /* ---------- consequences ---------- */

    hurt(amount, why) {
      const d = this.d;
      if (d.phase !== "play" || amount <= 0.05) return;
      d.integrity = Math.max(0, d.integrity - amount);
      d.stats.hurt++;
      d.combo = 0;
      this.emit({ t: "hurt", amount, why, integrity: d.integrity });
      if (d.integrity <= 0) {
        d.phase = "failed";
        d.failReason = why;
        this.emit({ t: "fail", why });
      }
    }

    land(impact, surf) {
      const d = this.d;
      const p = d.p;
      p.airJumps = 1;
      p.airT = 0;
      if (impact > TUNE.safeLand) {
        d.stats.hardLandings++;
        this.hurt((impact - TUNE.safeLand) * TUNE.landDmg * this.dmgMul(), "landing");
      }
      this.emit({ t: "land", impact, x: p.x, y: p.y });
    }

    respawn(why) {
      const d = this.d;
      const p = d.p;
      const cp = this.level.checkpoints[d.cp];
      d.stats.falls++;
      d.time += TUNE.respawnPenalty;
      d.combo = 0;
      this.emit({ t: "water", why, x: p.x });
      this.hurt(TUNE.fallDmg, why);
      if (d.phase !== "play") return;
      d.rope = null;
      p.x = cp.sx;
      p.y = cp.sy;
      p.vx = 0;
      p.vy = 0;
      p.h = TUNE.standH;
      p.sliding = false;
      p.onGround = true;
      p.gs = -1;
      p.boostT = 0;
      p.airJumps = 1;
      this.emit({ t: "respawn", x: p.x, y: p.y });
    }

    tryJump() {
      const d = this.d;
      const p = d.p;
      if (p.coyote > 0 && (p.onGround || p.coyote > 0)) {
        if (p.sliding) this.stopSlide(true);
        p.vy = -TUNE.jumpV;
        p.onGround = false;
        p.gs = -1;
        p.coyote = 0;
        p.buf = 0;
        p.rising = true;
        this.emit({ t: "jump" });
        return true;
      }
      if (p.airJumps > 0) {
        p.airJumps--;
        p.vy = -TUNE.airJumpV;
        p.buf = 0;
        p.rising = true;
        this.emit({ t: "airjump", x: p.x, y: p.y });
        return true;
      }
      return false;
    }

    startSlide() {
      const p = this.d.p;
      p.sliding = true;
      p.h = TUNE.slideH;
      this.emit({ t: "slide" });
    }
    stopSlide(force) {
      const p = this.d.p;
      if (!p.sliding) return;
      p.h = TUNE.standH;
      if (!force && !this.canStand()) {
        p.h = TUNE.slideH;
        return;
      }
      if (force && !this.canStand()) {
        p.h = TUNE.slideH;
        return;
      }
      p.sliding = false;
    }

    /* ---------- the tick ---------- */

    step(dt) {
      const d = this.d;
      if (d.phase !== "play") return;
      const L = this.level;
      d.t += dt;
      d.time += dt;
      // Timed gates: closed unless the courier is standing in the way.
      const p = d.p;
      for (let i = 0; i < L.gates.length; i++) {
        const g = L.gates[i];
        const ph = (d.t + g.phase) % g.period;
        let closed = ph >= g.open;
        if (closed) {
          const hw = p.w / 2;
          if (p.x + hw > g.x && p.x - hw < g.x + g.w && p.y > g.y && p.y - p.h < g.y + g.h) closed = false;
        }
        if (closed !== d.gateClosed[i]) {
          d.gateClosed[i] = closed;
          this.emit({ t: closed ? "gateClose" : "gateOpen", gi: i });
        }
      }
      const n = TUNE.sub;
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.sub(h);
        if (d.phase !== "play") return;
      }
      this.zones(dt);
    }

    sub(h) {
      const d = this.d;
      const p = d.p;
      const inp = d.input;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (dir !== 0 && !p.sliding) p.face = dir;
      p.coyote = p.onGround ? TUNE.coyote : p.coyote - h;
      p.buf -= h;
      p.boostT -= h;
      if (p.buf > 0 && !d.rope) this.tryJump();
      if (d.rope) this.ropeStep(h, dir);
      else this.freeStep(h, dir);
      if (d.phase !== "play") return;
      if (!p.onGround) p.airT += h;
      // Fell in the water.
      if (p.y - p.h > this.level.killY) this.respawn("water");
    }

    freeStep(h, dir) {
      const d = this.d;
      const p = d.p;
      const inp = d.input;
      const cg = this.cargo();
      const boost = p.boostT > 0;
      const maxRun = TUNE.runMax * (boost ? TUNE.boostRun : 1);
      const grounded = p.onGround;

      if (grounded) {
        if (inp.brake && !p.sliding && Math.abs(p.vx) > TUNE.slideMin) this.startSlide();
        if (p.sliding) {
          p.vx -= sgn(p.vx) * TUNE.slideFric * h;
          if (dir !== 0 && Math.abs(p.vx) < TUNE.crawl && !this.canStand()) {
            // Roofed in by a beam: crawl on through instead of getting stuck.
            p.vx = clamp(p.vx + dir * 1500 * h, -TUNE.crawl, TUNE.crawl);
          } else if (!inp.brake || Math.abs(p.vx) < TUNE.slideKeep) {
            this.stopSlide(false);
            if (p.sliding && Math.abs(p.vx) < 15) p.vx = 0;
          }
        } else if (dir !== 0) {
          const accel = TUNE.runAccel * (boost ? 1.4 : 1);
          if (p.vx * dir < 0) p.vx += dir * (accel + TUNE.groundFric) * h;
          else if (Math.abs(p.vx) < maxRun) p.vx = clamp(p.vx + dir * accel * h, -maxRun, maxRun);
          else p.vx -= sgn(p.vx) * TUNE.groundFric * 0.5 * h;
          if (inp.brake) p.vx -= sgn(p.vx) * TUNE.groundFric * 1.6 * h;
        } else {
          const f = TUNE.groundFric * (inp.brake ? 2.2 : 1) * h;
          p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - sgn(p.vx) * f;
        }
        if (p.gs >= 0) {
          const s = this.level.surfaces[p.gs];
          if (s && s.k === "awning") p.vx += (TUNE.gravity * s.slope) / (1 + s.slope * s.slope) * h * (p.sliding ? 1 : 0.55);
        }
      } else {
        if (dir !== 0 && p.vx * dir < maxRun) p.vx += dir * TUNE.airAccel * h;
        const ex = Math.abs(p.vx) - maxRun;
        if (ex > 0) p.vx -= sgn(p.vx) * ex * TUNE.excessDrag * h;
        if (inp.brake) {
          p.vx *= Math.max(0, 1 - TUNE.brakeDrag * h);
          if (p.vy > TUNE.brakeFall) p.vy = TUNE.brakeFall;
        }
      }

      // Gravity (heavier cargo drops faster, lanterns float).
      p.vy = Math.min(TUNE.fallMax, p.vy + TUNE.gravity * cg.gm * h);
      if (p.rising) {
        if (!p.jumpHeld && p.vy < -TUNE.jumpCut) p.vy = -TUNE.jumpCut;
        if (p.vy >= 0) p.rising = false;
      }
      this.windAndVents(h, cg);
      p.vx = clamp(p.vx, -1000, 1000);

      // Move.
      const wasGround = p.onGround;
      const preGs = p.gs;
      const vxBefore = p.vx;
      const hit = this.moveX(p.vx * h);
      if (hit) {
        this.wallHit(Math.abs(vxBefore));
        p.vx = 0;
      }
      // Follow an awning while grounded on it.
      if (wasGround && preGs >= 0 && !p.rising) {
        const s = this.level.surfaces[preGs];
        if (s && s.k === "awning") {
          if (p.x >= s.x1 && p.x <= s.x2) p.y = this.awningY(s, p.x);
        }
      }
      p.onGround = false;
      const impact = this.moveY(p.vy * h);
      if (impact >= 0) {
        if (!wasGround) this.land(impact);
      } else if (p.vy >= 0) {
        // Only a courier who was standing (or barely falling) is "snapped" to
        // the floor; a fast fall must land through moveY so it carries its impact.
        const g = wasGround || p.vy < 90 ? this.probeGround() : null;
        if (g) {
          p.onGround = true;
          p.gs = g.i;
          p.vy = 0;
          if (g.k === "awning") p.y = this.awningY(g, p.x);
          else p.y = g.y;
          if (!wasGround) this.land(0);
        } else if (wasGround && preGs >= 0) {
          const s = this.level.surfaces[preGs];
          if (s && s.k === "awning" && !p.rising) p.vy = p.vx * s.slope; // leave the awning along its slope
          p.gs = -1;
        } else {
          p.gs = -1;
        }
      } else {
        p.gs = -1;
      }
      if (!p.onGround && p.sliding) this.stopSlide(false);
    }

    wallHit(speed) {
      const p = this.d.p;
      if (speed > TUNE.wallSafe) {
        this.hurt((speed - TUNE.wallSafe) * TUNE.wallDmg * this.dmgMul(), "wall");
        this.emit({ t: "bump", speed, x: p.x, y: p.y - p.h / 2 });
      }
    }

    windAndVents(h, cg) {
      const d = this.d;
      const p = d.p;
      const L = this.level;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      for (let i = 0; i < L.vents.length; i++) {
        const v = L.vents[i];
        if (cx > v.x && cx < v.x + v.w && cy > v.y && cy < v.y + v.h) {
          if (p.vy > -TUNE.ventMaxRise * cg.lift ** 0.5) p.vy -= v.power * cg.lift * h;
          p.onGround = false;
        }
      }
      for (let i = 0; i < L.winds.length; i++) {
        const w = L.winds[i];
        if (cx > w.x && cx < w.x + w.w && cy > w.y && cy < w.y + w.h) {
          p.vx += w.fx * cg.wind * h;
          if (p.onGround) p.vx += w.fx * cg.wind * h * -0.6;
        }
      }
    }

    ropeStep(h, dir) {
      const d = this.d;
      const p = d.p;
      const r = d.rope;
      const cg = this.cargo();
      const A = anchorAt(this.level.anchors[r.ai], d.t, this._tmp);
      r.t += h;
      p.sliding && this.stopSlide(true);
      const wasG = p.onGround;
      const cx0 = p.x;
      const cy0 = p.y - p.h / 2;

      if (r.mode === "reel") {
        const dx = A.x - cx0;
        const dy = A.y - cy0;
        const dist = Math.hypot(dx, dy) || 1;
        p.vx = (dx / dist) * TUNE.reelSpeed + A.vx;
        p.vy = (dy / dist) * TUNE.reelSpeed + A.vy;
        const vxB = p.vx;
        const hit = this.moveX(p.vx * h);
        if (hit) {
          this.wallHit(Math.abs(vxB));
          p.vx = 0;
        }
        p.onGround = false;
        const impact = this.moveY(p.vy * h);
        if (impact >= 0 && !wasG) this.land(impact);
        const ndx = A.x - p.x;
        const ndy = A.y - (p.y - p.h / 2);
        const nd = Math.hypot(ndx, ndy) || 1;
        if (nd < TUNE.reelDone || r.t > TUNE.reelMax || this.blocked(p.x, p.y - p.h / 2, A.x, A.y)) {
          p.vx = (ndx / nd) * TUNE.reelExit + A.vx * 0.5;
          p.vy = (ndy / nd) * TUNE.reelExit + A.vy * 0.5;
          p.airJumps = 1;
          d.rope = null;
          this.emit({ t: "reelEnd", ai: r.ai });
        }
        const g = this.probeGround();
        p.gs = g ? g.i : -1;
        return;
      }

      // Swing: gravity + pumping, then a rope that can't stretch.
      let ax = TUNE.swingPump * (dir || 0);
      const ay = TUNE.gravity * cg.gm;
      this.windAndVentsRope(h, cg);
      p.vx += ax * h;
      p.vy += ay * h;
      const drag = 1 - TUNE.swingDrag * h;
      p.vx *= drag;
      p.vy *= drag;
      if (d.input.brake) {
        const bd = Math.max(0, 1 - TUNE.brakeDrag * 0.6 * h);
        p.vx *= bd;
        p.vy *= bd;
      }
      if (p.onGround && dir === 0) p.vx -= sgn(p.vx) * Math.min(Math.abs(p.vx), TUNE.groundFric * h);
      const sp = Math.hypot(p.vx - A.vx, p.vy - A.vy);
      if (sp > TUNE.swingMax) {
        const k = TUNE.swingMax / sp;
        p.vx = A.vx + (p.vx - A.vx) * k;
        p.vy = A.vy + (p.vy - A.vy) * k;
      }
      const vxB = p.vx;
      const hit = this.moveX(p.vx * h);
      if (hit) {
        this.wallHit(Math.abs(vxB));
        p.vx = 0;
      }
      p.onGround = false;
      const impact = this.moveY(p.vy * h);
      if (impact >= 0 && !wasG) this.land(impact);
      // Constraint (collision-aware).
      let ex = p.x - A.x;
      let ey = p.y - p.h / 2 - A.y;
      let dist = Math.hypot(ex, ey) || 0.0001;
      if (dist > r.len) {
        const nx = ex / dist;
        const ny = ey / dist;
        const corr = dist - r.len;
        const h2 = this.moveX(-nx * corr);
        if (h2) p.vx = 0;
        const imp2 = this.moveY(-ny * corr);
        if (imp2 >= 0 && !wasG) this.land(imp2);
        ex = p.x - A.x;
        ey = p.y - p.h / 2 - A.y;
        dist = Math.hypot(ex, ey) || 0.0001;
        const nx2 = ex / dist;
        const ny2 = ey / dist;
        const rvx = p.vx - A.vx;
        const rvy = p.vy - A.vy;
        const rad = rvx * nx2 + rvy * ny2;
        if (rad > 0) {
          p.vx -= rad * nx2;
          p.vy -= rad * ny2;
        }
      }
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > r.peak) r.peak = speed;
      p.face = sgn(p.vx) || p.face;
      const g = p.vy < 90 ? this.probeGround() : null;
      p.gs = g ? g.i : -1;
      if (g && p.vy >= 0) p.onGround = true;
      if (this.blocked(p.x, p.y - p.h / 2, A.x, A.y)) {
        this.detach(true);
        return;
      }
      if (!r.held && r.mode === "swing") this.detach(true);
    }

    windAndVentsRope(h, cg) {
      const p = this.d.p;
      const L = this.level;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      for (let i = 0; i < L.vents.length; i++) {
        const v = L.vents[i];
        if (cx > v.x && cx < v.x + v.w && cy > v.y && cy < v.y + v.h) p.vy -= v.power * cg.lift * h * 0.6;
      }
      for (let i = 0; i < L.winds.length; i++) {
        const w = L.winds[i];
        if (cx > w.x && cx < w.x + w.w && cy > w.y && cy < w.y + w.h) p.vx += w.fx * cg.wind * h;
      }
    }

    /** Checkpoints, finish, hazards: once per tick. */
    zones(dt) {
      const d = this.d;
      const p = d.p;
      const L = this.level;
      const cx = p.x;
      const cy = p.y - p.h / 2;
      for (let i = 0; i < L.hazards.length; i++) {
        const z = L.hazards[i];
        if (cx > z.x && cx < z.x + z.w && cy > z.y && cy < z.y + z.h) {
          this.respawn("water");
          return;
        }
      }
      for (let i = d.cp + 1; i < L.checkpoints.length; i++) {
        const c = L.checkpoints[i];
        if (p.x >= c.x && p.onGround) {
          d.cp = i;
          this.emit({ t: "checkpoint", i });
        }
      }
      const f = L.finish;
      if (f && cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h) this.win();
    }

    win() {
      const d = this.d;
      if (d.phase !== "play") return;
      const L = this.level;
      const total = L.cargo.length;
      const timeBonus = Math.max(0, Math.round((L.par - d.time) * 6));
      const integrityBonus = Math.round(d.integrity * 1.5);
      const sum = d.tips + timeBonus + integrityBonus;
      let stars = 1;
      if (d.delivered === total && d.integrity >= 50) stars = 2;
      if (d.delivered === total && d.integrity >= 75 && d.time <= L.par) stars = 3;
      d.phase = "won";
      d.result = {
        delivered: d.delivered,
        total,
        tips: d.tips,
        timeBonus,
        integrityBonus,
        total$: sum,
        time: d.time,
        par: L.par,
        integrity: d.integrity,
        stars,
        stats: Object.assign({}, d.stats),
      };
      this.emit({ t: "win", result: d.result });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  The whole shift: five legs, a waystation between each.             */
  /* ------------------------------------------------------------------ */

  class Campaign {
    constructor(opts) {
      opts = opts || {};
      this.leg = opts.leg || 0;
      this.cash = opts.cash || 0;
      this.score = opts.score || 0;
      this.upgrades = Object.assign({ harness: false, coil: false, reel: false }, opts.upgrades || {});
      this.history = [];
      this.finished = false;
    }
    legCount() {
      return Levels.count();
    }
    newWorld(extra) {
      return new World(this.leg, Object.assign({ upgrades: this.upgrades }, extra || {}));
    }
    /** Bank a won leg. Returns true if that was the last one. */
    complete(result) {
      this.cash += result.total$;
      this.score += result.total$;
      this.history.push({ leg: this.leg, result });
      if (this.leg + 1 >= this.legCount()) {
        this.finished = true;
        return true;
      }
      this.leg++;
      return false;
    }
    canBuy(id) {
      return !this.upgrades[id] && this.cash >= UPGRADES[id].cost;
    }
    buy(id) {
      if (!UPGRADES[id] || !this.canBuy(id)) return false;
      this.cash -= UPGRADES[id].cost;
      this.upgrades[id] = true;
      return true;
    }
  }

  return { World, Campaign, TUNE, CARGO, UPGRADES, anchorAt };
});
