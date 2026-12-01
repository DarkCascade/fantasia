/*
 * Night Shift Courier — "Grapple Rush": the prototype 3D set (no rendering, no DOM).
 *
 * UMD: `window.NightShiftRush` in the browser, `module.exports` under Node.
 *
 * A separate set of levels from the five-leg campaign. The courier never runs:
 * he is always on the tether. One grapple ring at a time comes down the street
 * toward the camera, in one of three lanes relative to him:
 *
 *      lane -1  (left)    key A
 *      lane  0  (centre)  key W
 *      lane +1  (right)   key D
 *
 * When the ring gets close its key prompt appears with a ring that shrinks onto
 * the target: that ring is the time left. Hit the right key in time and he fires
 * the tether, reels in, swings through the arc and is thrown forward, and the
 * next ring appears. Miss (or hit the wrong key) and he crashes into a building.
 *
 * Coordinates: x right, y up, z forward (down the street), units are metres-ish.
 * The courier is the moving thing (he advances in z); rings are fixed in the
 * world, so "rings come toward the camera" is just the camera following him.
 * Buildings are flush facades at x = ±TUNE.streetHalf, so a crash is a plane hit.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NightShiftRush = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TUNE = {
    laneX: 5.5, // lateral offset of the left / right rings from the street centre
    ringY: 24, // ring height
    flyY: 18, // courier height while gliding between rings
    streetHalf: 13, // building facades stand at x = +/- this
    deadDist: 6, // a ring this close ahead of the courier is a miss
    swingEntry: 9, // ring distance (ahead) at which the arc starts; farther presses reel in first
    reelSpeed: 46, // u/s while reeling toward the ring
    swingSpeed: 26, // u/s along the arc
    swingMin: 0.4,
    introT: 0.9, // seconds of calm before the first ring is due
    finishT: 1.2, // glide after the last swing before "won"
    crashLinger: 0.9, // seconds on the building before "failed"
    wrongKeyCrash: true, // hitting a key that isn't the ring's key (while the prompt is up) crashes
    perfect: 0.25, // pressed with <= this fraction of the window left: PERFECT
    good: 0.6, // ... <= this: GOOD, else OK
    mult: { perfect: 1.5, good: 1.2, ok: 1 },
    basePts: 100,
    streakStep: 0.1, // +10% per consecutive clean hit...
    streakMax: 10, // ...up to +100%
  };

  const KEY_FOR_LANE = { "-1": "A", 0: "W", 1: "D" };

  /* ---------------- levels ---------------- */

  function mulberry32(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * The lane sequence for a level: a seeded mix of runs of ring shapes.
   * `mix` weights are cumulative-by-order: sweep, pingpong, repeat, (rest = random).
   */
  function makeLanes(n, seed, mix, intro) {
    const rng = mulberry32(seed);
    const lanes = intro ? intro.slice() : [];
    const pick = () => Math.floor(rng() * 3) - 1;
    while (lanes.length < n) {
      const r = rng();
      if (r < mix.sweep) {
        const seq = rng() < 0.5 ? [-1, 0, 1] : [1, 0, -1];
        for (const l of seq) lanes.push(l);
      } else if (r < mix.sweep + mix.pingpong) {
        const a = rng() < 0.5 ? -1 : 1;
        const len = 3 + Math.floor(rng() * 2);
        for (let i = 0; i < len; i++) lanes.push(i % 2 ? -a : a);
      } else if (r < mix.sweep + mix.pingpong + mix.repeat) {
        const l = pick();
        const len = 2 + Math.floor(rng() * 2);
        for (let i = 0; i < len; i++) lanes.push(l);
      } else {
        lanes.push(pick());
      }
    }
    lanes.length = n;
    return lanes;
  }

  const DEFS = [
    {
      id: "alley",
      title: "Back Alley",
      subtitle: "Learn the three lanes. Slow rings, a long window, and nothing but brick.",
      rings: 14,
      speed: 12,
      win: [1.7, 1.3],
      lead: 0.55,
      seed: 11,
      mix: { sweep: 0.2, pingpong: 0.1, repeat: 0.1 },
      intro: [0, -1, 1, 0],
      palette: 0,
    },
    {
      id: "neon",
      title: "Neon Row",
      subtitle: "Sweeps and zig-zags under the signs. The window is getting shorter.",
      rings: 20,
      speed: 14,
      win: [1.4, 1.05],
      lead: 0.5,
      seed: 23,
      mix: { sweep: 0.3, pingpong: 0.2, repeat: 0.1 },
      palette: 2,
    },
    {
      id: "rooftop",
      title: "Rooftop Rush",
      subtitle: "Fast and twitchy. Read the next ring while you swing at this one.",
      rings: 28,
      speed: 16,
      win: [1.15, 0.85],
      lead: 0.42,
      seed: 37,
      mix: { sweep: 0.25, pingpong: 0.3, repeat: 0.15 },
      palette: 1,
    },
    {
      id: "midnight",
      title: "Midnight Express",
      subtitle: "The full gauntlet. Hit them late for PERFECTs, if you dare.",
      rings: 36,
      speed: 18,
      win: [0.95, 0.65],
      lead: 0.36,
      seed: 53,
      mix: { sweep: 0.2, pingpong: 0.35, repeat: 0.2 },
      palette: 4,
    },
  ];

  const cache = [];
  function build(i) {
    i = Math.max(0, Math.min(DEFS.length - 1, i | 0));
    if (!cache[i]) {
      const D = DEFS[i];
      const lanes = makeLanes(D.rings, D.seed, D.mix, D.intro);
      const wins = lanes.map((_, k) => D.win[0] + (D.win[1] - D.win[0]) * (D.rings > 1 ? k / (D.rings - 1) : 0));
      cache[i] = Object.freeze({
        index: i,
        id: D.id,
        title: D.title,
        subtitle: D.subtitle,
        rings: D.rings,
        speed: D.speed,
        lead: D.lead,
        palette: D.palette,
        seed: D.seed,
        lanes,
        wins,
        // A rough clean-run time, for the HUD: swing + lead + half a window per ring.
        par: Math.round(D.rings * (0.8 + D.lead + (D.win[0] + D.win[1]) / 4)),
      });
    }
    return cache[i];
  }

  /* ---------------- the world ---------------- */

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  class RushWorld {
    /** `level` is a level object from build(), or an index. */
    constructor(level) {
      this.level = typeof level === "number" ? build(level) : level;
      this.events = [];
      const L = this.level;
      this.d = {
        t: 0,
        phase: "fly", // fly | swing | finish | crashing | crashed | won | failed
        phaseT: 0,
        idx: 0, // rings cleared
        p: { x: 0, y: TUNE.flyY, z: 0, pitch: 0, roll: 0 },
        ring: null, // the ring being approached
        done: [], // last few cleared rings (for the view to fade past the camera)
        ratio: 9, // active ring's time left as a fraction of its window (<= 1 = prompt up)
        swing: null,
        crash: null,
        failReason: "",
        score: 0,
        streak: 0,
        bestStreak: 0,
        perfect: 0,
        good: 0,
        ok: 0,
        lastRating: "",
        result: null,
      };
      this.spawnRing(0, TUNE.introT * L.speed);
    }

    /** Make ring `i` appear so it reaches its prompt `lead` seconds after the courier reaches `baseZ`. */
    spawnRing(i, baseZ) {
      const L = this.level;
      if (i >= L.rings) {
        this.d.ring = null;
        return;
      }
      const lane = L.lanes[i];
      const win = L.wins[i];
      const ring = {
        i,
        lane,
        key: KEY_FOR_LANE[lane],
        x: lane * TUNE.laneX,
        y: TUNE.ringY,
        z: baseZ + TUNE.deadDist + L.speed * (win + L.lead),
        win,
        shown: false,
      };
      this.d.ring = ring;
      this.events.push({ t: "spawn", i, lane, z: ring.z });
    }

    drainEvents() {
      const e = this.events;
      this.events = [];
      return e;
    }

    /** The key prompt is up (the ring is close enough to be hit). */
    promptUp() {
      const d = this.d;
      return d.phase === "fly" && !!d.ring && d.ratio <= 1;
    }

    /** Press a lane key: -1 = A, 0 = W, +1 = D. */
    press(lane) {
      const d = this.d;
      if (d.phase !== "fly" || !d.ring || d.ratio > 1) return false; // too early or nothing to hit: ignored
      const ring = d.ring;
      if (lane !== ring.lane) {
        if (!TUNE.wrongKeyCrash) return false;
        this.events.push({ t: "wrong", lane });
        this.crash(lane !== 0 ? lane : this.sideFor(ring), "wrong");
        return false;
      }
      this.hit(ring);
      return true;
    }

    sideFor(ring) {
      return ring.lane !== 0 ? ring.lane : ring.i % 2 ? 1 : -1;
    }

    hit(ring) {
      const d = this.d;
      const L = this.level;
      const rating = d.ratio <= TUNE.perfect ? "perfect" : d.ratio <= TUNE.good ? "good" : "ok";
      d[rating]++;
      d.streak++;
      d.bestStreak = Math.max(d.bestStreak, d.streak);
      const streakMul = 1 + Math.min(d.streak - 1, TUNE.streakMax) * TUNE.streakStep;
      const pts = Math.round(TUNE.basePts * TUNE.mult[rating] * streakMul);
      d.score += pts;
      d.lastRating = rating;
      d.idx++;
      const gap = ring.z - d.p.z;
      this.events.push({ t: "hit", rating, pts, streak: d.streak, lane: ring.lane, i: ring.i, x: ring.x, y: ring.y, z: ring.z });
      // Plan the swing: reel in if the ring is still far, then a fixed-radius arc through it.
      const entry = Math.min(gap, TUNE.swingEntry);
      const dy = ring.y - d.p.y;
      const r = Math.hypot(entry, dy);
      const a0 = Math.atan2(entry, dy);
      d.swing = {
        ring,
        stage: gap > TUNE.swingEntry ? "reel" : "arc",
        t: 0,
        r,
        a0,
        T: Math.max(TUNE.swingMin, (2 * a0 * r) / TUNE.swingSpeed),
        u: 0,
        a: a0,
      };
      d.phase = "swing";
      d.phaseT = 0;
      d.ratio = 9;
      // The next ring appears now, timed to reach its prompt `lead` seconds after he lands out of the arc.
      const endZ = ring.z + entry;
      d.ring = null;
      this.spawnRing(ring.i + 1, endZ);
      this.events.push({ t: "swing", i: ring.i });
    }

    crash(side, why) {
      const d = this.d;
      d.phase = "crashing";
      d.phaseT = 0;
      d.failReason = why;
      d.streak = 0;
      d.crash = { side, t: 0, vx: side * 5, vy: 2, spin: side * 3, hitAt: null };
      d.swing = null;
      this.events.push({ t: "miss", why, side, i: d.ring ? d.ring.i : -1 });
    }

    step(dt) {
      const d = this.d;
      const L = this.level;
      const p = d.p;
      d.t += dt;
      d.phaseT += dt;
      switch (d.phase) {
        case "fly": {
          p.z += L.speed * dt;
          p.y += (TUNE.flyY + Math.sin(d.t * 2.1) * 0.22 - p.y) * Math.min(1, dt * 6);
          p.pitch *= Math.max(0, 1 - dt * 8);
          p.roll *= Math.max(0, 1 - dt * 8);
          const ring = d.ring;
          if (ring) {
            const remain = ring.z - p.z - TUNE.deadDist;
            d.ratio = remain / (ring.win * L.speed);
            if (!ring.shown && d.ratio <= 1) {
              ring.shown = true;
              this.events.push({ t: "prompt", i: ring.i, lane: ring.lane, key: ring.key });
            }
            if (remain <= 0) this.crash(this.sideFor(ring), "miss");
          }
          break;
        }
        case "swing": {
          const s = d.swing;
          const ring = s.ring;
          if (s.stage === "reel") {
            p.z += TUNE.reelSpeed * dt;
            p.pitch = 0.5;
            if (ring.z - p.z <= TUNE.swingEntry) {
              p.z = ring.z - TUNE.swingEntry;
              s.stage = "arc";
              s.t = 0;
              this.events.push({ t: "arc", i: ring.i });
            }
          } else {
            s.t += dt;
            const u = clamp(s.t / s.T, 0, 1);
            const a = s.a0 * (1 - 2 * u);
            s.u = u;
            s.a = a;
            p.y = ring.y - s.r * Math.cos(a);
            p.z = ring.z - s.r * Math.sin(a);
            p.x = ring.x * Math.sin(Math.PI * u);
            p.pitch = a; // the body hangs along the tether
            p.roll = ring.lane * Math.sin(Math.PI * u) * 0.5;
            if (u >= 1) {
              d.swing = null;
              p.x = 0;
              p.y = ring.y - s.r * Math.cos(s.a0);
              d.done.push({ x: ring.x, y: ring.y, z: ring.z, lane: ring.lane, i: ring.i });
              if (d.done.length > 4) d.done.shift();
              this.events.push({ t: "release", i: ring.i });
              if (d.ring) {
                d.phase = "fly";
              } else {
                d.phase = "finish";
              }
              d.phaseT = 0;
            }
          }
          break;
        }
        case "finish": {
          p.z += L.speed * 1.25 * dt;
          p.y += (TUNE.flyY - p.y) * Math.min(1, dt * 3);
          p.pitch *= 0.9;
          p.roll *= 0.9;
          if (d.phaseT >= TUNE.finishT) this.win();
          break;
        }
        case "crashing": {
          // Tether gone: he drifts sideways into the facade, tumbling and falling.
          const c = d.crash;
          c.t += dt;
          c.vx = c.side * (5 + 26 * c.t);
          c.vy -= 16 * dt;
          p.x += c.vx * dt;
          p.y = Math.max(2, p.y + c.vy * dt);
          p.z += L.speed * 0.85 * dt;
          p.roll += c.spin * dt;
          p.pitch += dt * 1.2;
          const wall = c.side * (TUNE.streetHalf - 0.8);
          if (c.side * p.x >= c.side * wall) {
            p.x = wall;
            c.hitAt = { x: wall + c.side * 0.8, y: p.y, z: p.z };
            d.phase = "crashed";
            d.phaseT = 0;
            this.events.push({ t: "crash", side: c.side, x: c.hitAt.x, y: p.y, z: p.z });
          }
          break;
        }
        case "crashed": {
          // Peels off the wall and slides down a little.
          const c = d.crash;
          c.vy -= 14 * dt;
          p.y = Math.max(1.5, p.y + c.vy * dt * 0.4);
          p.z += L.speed * 0.2 * dt;
          if (d.phaseT >= TUNE.crashLinger) {
            d.phase = "failed";
            d.phaseT = 0;
            this.events.push({ t: "failed" });
          }
          break;
        }
        default:
          break;
      }
    }

    win() {
      const d = this.d;
      const L = this.level;
      const n = L.rings;
      const stars = 1 + ((d.perfect + d.good) / n >= 0.7 ? 1 : 0) + (d.perfect / n >= 0.5 ? 1 : 0);
      d.phase = "won";
      d.phaseT = 0;
      d.result = {
        score: d.score,
        stars,
        total: n,
        perfect: d.perfect,
        good: d.good,
        ok: d.ok,
        bestStreak: d.bestStreak,
        time: d.t,
        par: L.par,
      };
      this.events.push({ t: "won", result: d.result });
    }
  }

  return { TUNE, RushWorld, build, count: () => DEFS.length, makeLanes, KEY_FOR_LANE };
});
