/*
 * Riffle & Raid (formerly Hall of Blows) — simulation core (no rendering, no DOM).
 *
 * UMD: `window.HallwayCombatSim` in the browser, `module.exports` under Node
 * (test/hallway-combat.test.js drives it with a seeded RNG).
 *
 * The loop is a tiny state machine:
 *
 *   walk  -> the knight strides down the hallway. The world scrolls past him
 *            (he never moves in x); once enough hallway has gone by an orc
 *            fades in far down the corridor, and the scroll carries it toward
 *            him until the two are inside melee reach of each other. Each
 *            spawn rolls a monster `kind` from `cfg.enemyMix` (an orc or a
 *            ghost skeleton); the opponent slot is always `world.orc`.
 *   fight -> both fighters run their OWN swing timers. A fighter swings only
 *            when its cooldown is up and the target is inside `range`; the
 *            swing is a fixed windup, the damage lands at `hitAt`, then a
 *            recovery. Nobody dashes, teleports or closes the gap by
 *            attacking: swings are strictly in place.
 *   dying -> the orc is blown apart. The sim only holds the beat (the knight
 *            stands there for `dyingTime`); the pieces are the view's business
 *            (src/hallway-combat/ragdoll.js). Then back to `walk`.
 *
 * The knight is overpowered on purpose. `CONFIG` is the one place to turn
 * that dial; the test asserts he never gets near death with these numbers.
 *
 * The view reads `knight` / `orc` / `phase` / `scroll` each frame and drains
 * `events` for one-shot effects (damage numbers, hit flashes, sparks).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HallwayCombatSim = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CONFIG = {
    knight: {
      name: "Sir Cleave",
      maxHp: 100,
      dmg: [14, 22],
      interval: 0.8, // seconds between swing starts
      swingDur: 0.5, // whole swing animation
      hitAt: 0.28, // damage lands this far into the swing
      range: 1.9,
    },
    orc: {
      name: "Orc",
      maxHp: 80,
      dmg: [5, 11],
      interval: 1.5,
      swingDur: 0.8,
      hitAt: 0.5,
      range: 1.9,
    },
    // The ghost skeleton: frailer and quicker than the orc, about as dangerous
    // per second (orc 8 dmg / 1.5s, skeleton 6.5 dmg / 1.2s) so the knight's
    // "never near death" guarantee holds whichever turns up.
    skeleton: {
      name: "Ghost Skeleton",
      maxHp: 55,
      dmg: [4, 9],
      interval: 1.2,
      swingDur: 0.6,
      hitAt: 0.36,
      range: 1.9,
    },
    enemyMix: [
      ["orc", 1],
      ["skeleton", 1],
    ], // [kind, weight] for each spawn
    knightX: -0.95, // fixed world x of the knight (the hallway scrolls instead)
    walkSpeed: 2.4, // hallway units per second
    spawnGap: 5.2, // how far down the hallway the orc fades in
    engageGap: 1.9, // the walk stops once the gap is this small (<= range)
    spawnAfter: [2.2, 4.0], // hallway walked after a kill before the next orc appears
    fadeIn: 1.2,
    orcOpenDelay: 0.6, // the orc's first swing is this far into the fight
    dyingTime: 1.3, // the knight holds still while the orc's pieces fly
    // Sir Fish's rescue replaces the old heal-on-kill: when a blow leaves the
    // knight at or below `rescueAt` of his max life, Sir Fish starts a cast
    // (`rescueCast` s, the view shows it) and then restores `rescueHeal` of the
    // knight's max life. It can't fire again for `rescueCooldown` s.
    rescueAt: 0.4,
    rescueHeal: 0.6,
    rescueCast: 0.5,
    rescueCooldown: 8,
  };

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeFighter(id, spec, x, kind) {
    return {
      id: id,
      kind: kind || id, // enemies are always id "orc" (the one opponent slot); kind says which monster
      name: spec.name,
      maxHp: spec.maxHp,
      hp: spec.maxHp,
      x: x,
      dmg: spec.dmg,
      interval: spec.interval,
      swingDur: spec.swingDur,
      hitAt: spec.hitAt,
      range: spec.range,
      cd: 0, // seconds until this fighter may start another swing
      swing: null, // seconds into the current swing, or null when not swinging
      hitDone: false,
      alive: true,
      alpha: 1, // visibility 0..1 (the orc fades in; a dead orc is gone, the view shows its pieces)
    };
  }

  class World {
    constructor(opts) {
      opts = opts || {};
      this.cfg = opts.config || CONFIG;
      this.rng = mulberry32(opts.seed == null ? 1 : opts.seed);
      this.time = 0;
      this.scroll = 0; // total hallway walked; the view scrolls scenery by this
      this.kills = 0;
      this.phase = "walk";
      this.events = [];
      this.knight = makeFighter("knight", this.cfg.knight, this.cfg.knightX);
      this.orc = null;
      this.dyingT = 0;
      this.rescueT = null; // seconds left in Sir Fish's cast, or null
      this.rescueCd = 0; // seconds until he can cast again
      this.sinceKill = 0;
      this.spawnAfter = this.rollSpawnAfter();
    }

    rollSpawnAfter() {
      const r = this.cfg.spawnAfter;
      return r[0] + this.rng() * (r[1] - r[0]);
    }

    emit(e) {
      this.events.push(e);
    }

    drainEvents() {
      const e = this.events;
      this.events = [];
      return e;
    }

    // Weighted pick from cfg.enemyMix (one rng draw per spawn).
    rollKind() {
      const mix = this.cfg.enemyMix || [["orc", 1]];
      let total = 0;
      for (const m of mix) total += m[1];
      let r = this.rng() * total;
      for (const m of mix) {
        r -= m[1];
        if (r < 0) return m[0];
      }
      return mix[mix.length - 1][0];
    }

    spawnOrc() {
      const c = this.cfg;
      const kind = this.rollKind();
      this.orc = makeFighter("orc", c[kind], this.knight.x + c.spawnGap, kind);
      this.orc.alpha = 0;
      this.emit({ type: "spawn", kind: kind, name: this.orc.name });
    }

    engage() {
      this.phase = "fight";
      this.knight.cd = 0;
      this.orc.cd = this.cfg.orcOpenDelay;
      this.emit({ type: "engage" });
    }

    step(dt) {
      const c = this.cfg;
      const k = this.knight;
      const o = this.orc;
      this.time += dt;

      if (this.phase === "walk") {
        const d = c.walkSpeed * dt;
        this.scroll += d;
        if (o) o.x -= d; // the orc stands still in the hallway; the hallway moves
        else {
          this.sinceKill += d;
          if (this.sinceKill >= this.spawnAfter) this.spawnOrc();
        }
        if (this.orc && this.orc.x - k.x <= c.engageGap) this.engage();
      }

      if (this.orc && this.orc.alive && this.orc.alpha < 1) {
        this.orc.alpha = Math.min(1, this.orc.alpha + dt / c.fadeIn);
      }

      this.tickFighter(k, this.orc, dt);
      if (this.orc) this.tickFighter(this.orc, k, dt);
      this.stepRescue(dt);

      if (this.phase === "dying") this.stepDying(dt);
    }

    tickFighter(f, target, dt) {
      if (f.cd > 0) f.cd -= dt;

      if (f.swing !== null) {
        f.swing += dt;
        if (!f.hitDone && f.swing >= f.hitAt) {
          f.hitDone = true;
          // A fighter that fell mid-swing never lands the blow.
          if (f.alive && target && target.alive) this.strike(f, target);
        }
        if (f.swing >= f.swingDur) f.swing = null;
        return;
      }

      if (
        this.phase === "fight" &&
        f.alive &&
        target &&
        target.alive &&
        f.cd <= 0 &&
        Math.abs(target.x - f.x) <= f.range
      ) {
        f.swing = 0;
        f.hitDone = false;
        f.cd = f.interval;
        this.emit({ type: "swing", by: f.id });
      }
    }

    strike(f, target) {
      const dmg = f.dmg[0] + Math.floor(this.rng() * (f.dmg[1] - f.dmg[0] + 1));
      // Safety net only: with CONFIG as shipped the knight cannot be reduced
      // to 0 (the test asserts it), so this floor is never what saves him.
      const floor = target.id === "knight" ? 1 : 0;
      target.hp = Math.max(floor, target.hp - dmg);
      this.emit({ type: "hit", by: f.id, to: target.id, kind: f.id === "orc" ? f.kind : null, dmg: dmg, hp: target.hp });
      if (target.id === "orc" && target.hp <= 0) this.killOrc(target, dmg);
    }

    killOrc(o, dmg) {
      o.alive = false;
      o.swing = null;
      o.alpha = 0; // the body is gone; the view swaps in its pieces
      this.phase = "dying";
      this.dyingT = 0;
      this.kills++;
      const k = this.knight;
      // x / dir / dmg tell the view where and how hard to throw the pieces
      this.emit({ type: "death", kills: this.kills, kind: o.kind, x: o.x, dir: Math.sign(o.x - k.x) || 1, dmg: dmg });
    }

    // Sir Fish's rescue: trigger below the threshold, wait out the cast, heal.
    stepRescue(dt) {
      const c = this.cfg;
      const k = this.knight;
      if (this.rescueCd > 0) this.rescueCd -= dt;
      if (this.rescueT !== null) {
        this.rescueT -= dt;
        if (this.rescueT <= 0) {
          this.rescueT = null;
          const healed = Math.min(k.maxHp - k.hp, Math.round(k.maxHp * c.rescueHeal));
          k.hp += healed;
          this.emit({ type: "rescue", amount: healed, hp: k.hp });
        }
      } else if (this.rescueCd <= 0 && k.hp <= k.maxHp * c.rescueAt) {
        this.rescueT = c.rescueCast;
        this.rescueCd = c.rescueCooldown;
        this.emit({ type: "rescueCast", hp: k.hp });
      }
    }

    stepDying(dt) {
      this.dyingT += dt;
      if (this.dyingT >= this.cfg.dyingTime) {
        this.orc = null;
        this.phase = "walk";
        this.sinceKill = 0;
        this.spawnAfter = this.rollSpawnAfter();
        this.emit({ type: "resume" });
      }
    }
  }

  return { CONFIG: CONFIG, World: World, mulberry32: mulberry32 };
});
