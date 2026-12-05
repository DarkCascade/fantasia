/*
 * Riffle & Raid — "explosive ragdoll" integrator (no rendering, no DOM).
 *
 * UMD: `window.HallwayCombatRagdoll` in the browser, `module.exports` under
 * Node (test/hallway-combat-ragdoll.test.js drives it with a seeded RNG).
 *
 * Hand-rolled, no physics engine. The world is 2.5D: the rigid-body physics
 * runs in the (x, y) plane the fighters trade blows in (x along the hallway,
 * y up), and z — the depth of the hallway floor — is just a cheap drift on
 * each body that is reflected off the walls. A death plays out as:
 *
 *   launch -> ragdoll -> burst -> chunks fall -> each chunk lands -> poof
 *
 *   launch  the dead fighter's parts (core, head, arms, legs) become rigid
 *           boxes pinned together at the joints and are thrown backward with
 *           a shared spin, so the whole body flops through the air.
 *   burst   after `fuse` seconds (or the instant the core hits the floor,
 *           whichever is first) every joint breaks and every part is
 *           replaced by its `children` — the fighter's individual meshes —
 *           each kicked radially away from the core. One body becomes ~40.
 *   poof    a chunk that has landed lingers a random beat, pops (a short
 *           scale overshoot, then to nothing) and emits a `poof` event the
 *           view turns into gold and magic dust. Anything that never lands
 *           is poofed after `maxLife`, so nothing can linger.
 *
 * Bodies are boxes (half extents hx, hy) with four floor-contact corners;
 * joints are pin joints solved with sequential impulses (Box2D-lite style).
 * The view reads `bodies` each frame (x, y, z, ang, tilt, yaw, scale) and
 * drains `events` for one-shots (burst / split / land / poof / done).
 *
 * `step(dt, shiftX)` takes the hallway scroll for this step: the world moves
 * under a standing fighter, so loose debris is shifted back by the same
 * amount and rides the floor instead of hovering in place.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HallwayCombatRagdoll = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULTS = {
    gravity: 20,
    floorY: 0,
    zMin: -1.85, // keep debris on the slab (the floor is ~4.8 deep)
    zMax: 1.85,
    xMax: Infinity, // soft wall on the far side (the view sets it just inside the screen)
    friction: 0.6,
    restitution: 0.3,
    bounceMin: 1.6, // below this impact speed a landing doesn't bounce
    linDrag: 0.12,
    angDrag: 0.9,
    zDrag: 1.2,
    jointBeta: 0.2, // how hard a joint pulls its error back per step
    jointIters: 8,
    contactIters: 4,
    substeps: 2,
    fuse: 0.62, // seconds from launch to burst
    coreImpact: 2.6, // the core landing this hard bursts early
    burstKeep: 0.5, // fraction of the flight's momentum the pieces keep (the blast eats the rest)
    burstBack: 0.4, // the blast's pull back toward the fight is scaled by this (pieces mostly fly on)
    burstPower: [2.0, 5.0], // radial speed given to each chunk
    burstUp: [1.5, 4.5], // extra upward speed
    burstSpin: 14, // +- rad/s about z
    burstTumble: 9, // +- rad/s cosmetic tumble about x / y
    burstSpreadZ: 2.2, // +- depth speed
    poofDelay: [0.08, 0.5], // seconds a landed chunk lingers before it pops
    poofTime: 0.24,
    maxLife: 2.4, // seconds after the burst before a straggler is popped
    goldPerSize: 22, // a chunk of size s is worth ceil(s * goldPerSize) ...
    goldMinSize: 0.1, // ... unless it is smaller than this (pure dust)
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

  // The four corners of a body in world space (x, y), for tests and contacts.
  function corners(b) {
    const c = Math.cos(b.ang);
    const s = Math.sin(b.ang);
    const out = [];
    for (let i = 0; i < 4; i++) {
      const lx = i & 1 ? b.hx : -b.hx;
      const ly = i & 2 ? b.hy : -b.hy;
      out.push({ rx: lx * c - ly * s, ry: lx * s + ly * c });
    }
    return out;
  }

  class Ragdoll {
    constructor(opts) {
      opts = opts || {};
      this.cfg = Object.assign({}, DEFAULTS, opts.config || {});
      this.rng = opts.rng || Math.random;
      this.bodies = [];
      this.joints = [];
      this.groups = [];
      this.events = [];
      this.nextId = 1;
      this.time = 0;
    }

    rand(a, b) {
      return a + this.rng() * (b - a);
    }

    drainEvents() {
      const e = this.events;
      this.events = [];
      return e;
    }

    get active() {
      return this.bodies.length;
    }

    /* ----- building a ragdoll ----- */

    // A group is one dead fighter: it shares a fuse and a burst.
    createGroup(o) {
      const g = {
        id: this.nextId++,
        t: 0,
        fuse: o && o.fuse != null ? o.fuse : this.cfg.fuse,
        core: null,
        armed: false,
        burst: false,
        coreHit: false,
        live: 0,
        gold: 0,
        dir: 1,
      };
      this.groups.push(g);
      return g;
    }

    // o: { x, y, z, hx, hy, ang?, tag?, data?, core?, children? }
    // children: [{ ox, oy, oz, hx, hy, data }] offsets from this body's centre
    // in the frame it was spawned in; they replace the body at the burst.
    addBody(g, o) {
      const mass = o.mass || Math.max(0.04, 4 * o.hx * o.hy);
      const b = {
        id: this.nextId++,
        group: g.id,
        tag: o.tag || "",
        data: o.data || null,
        x: o.x,
        y: o.y,
        z: o.z || 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ang: o.ang || 0,
        w: 0,
        tilt: 0, // cosmetic spin about x and y, chunks only
        yaw: 0,
        wt: 0,
        wy: 0,
        hx: o.hx,
        hy: o.hy,
        mass: mass,
        invM: 1 / mass,
        invI: 1 / ((mass * (o.hx * o.hx + o.hy * o.hy)) / 3),
        size: Math.sqrt(o.hx * o.hy),
        children: o.children || null,
        post: false, // true once it is a burst chunk (eligible to poof)
        state: "live", // live -> poof -> gone
        born: 0, // seconds since the burst
        landed: false,
        poofAt: Infinity,
        poofT: 0,
        scale: 1,
        value: 0,
      };
      b.value = b.size >= this.cfg.goldMinSize ? Math.ceil(b.size * this.cfg.goldPerSize) : 0;
      this.bodies.push(b);
      g.live++;
      if (o.core || !g.core) g.core = b;
      return b;
    }

    // Pin a to b at a world point (given in the current pose of both).
    joint(g, a, b, wx, wy) {
      const local = (body) => {
        const dx = wx - body.x;
        const dy = wy - body.y;
        const c = Math.cos(-body.ang);
        const s = Math.sin(-body.ang);
        return { x: dx * c - dy * s, y: dx * s + dy * c };
      };
      this.joints.push({ group: g.id, a: a, b: b, la: local(a), lb: local(b) });
    }

    // Throw the whole group as one rigid body about its core, and start the fuse.
    launch(g, o) {
      const core = g.core;
      for (const b of this.bodies) {
        if (b.group !== g.id) continue;
        const rx = b.x - core.x;
        const ry = b.y - core.y;
        b.vx = o.vx - o.w * ry;
        b.vy = o.vy + o.w * rx;
        b.w = o.w;
      }
      g.armed = true;
      g.t = 0;
      g.dir = Math.sign(o.vx) || 1; // which way "away from the fight" is
    }

    /* ----- stepping ----- */

    step(dt, shiftX) {
      const c = this.cfg;
      this.time += dt;
      if (shiftX) for (const b of this.bodies) b.x -= shiftX;

      const n = c.substeps;
      const h = dt / n;
      for (let i = 0; i < n; i++) this.substep(h);

      for (const g of this.groups) {
        if (!g.armed || g.burst) continue;
        g.t += dt;
        if (g.t >= g.fuse || g.coreHit) this.doBurst(g);
      }

      this.lifecycle(dt);
    }

    substep(h) {
      const c = this.cfg;
      const bodies = this.bodies;
      const drag = 1 - c.linDrag * h;
      const adrag = 1 - c.angDrag * h;
      const zdrag = 1 - c.zDrag * h;

      for (const b of bodies) {
        b.vy -= c.gravity * h;
        b.vx *= drag;
        b.vy *= drag;
        b.w *= adrag;
        b.vz *= zdrag;
        b.touching = false;
      }

      for (let it = 0; it < c.jointIters; it++) {
        for (const j of this.joints) this.solveJoint(j, h);
      }

      this.solveContacts(h);

      for (const b of bodies) {
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
        b.ang += b.w * h;
        b.tilt += b.wt * h;
        b.yaw += b.wy * h;
        const k = 1 - 0.8 * h;
        b.wt *= k;
        b.wy *= k;

        if (b.x > c.xMax) {
          b.x = c.xMax;
          b.vx = -Math.abs(b.vx) * 0.35;
        }

        // Depth walls: bounce softly off the slab's edges.
        if (b.z < c.zMin) {
          b.z = c.zMin;
          b.vz = Math.abs(b.vz) * 0.4;
        } else if (b.z > c.zMax) {
          b.z = c.zMax;
          b.vz = -Math.abs(b.vz) * 0.4;
        }

        // Positional floor fix: the deepest corner goes back on the floor.
        let low = Infinity;
        for (const k2 of corners(b)) low = Math.min(low, b.y + k2.ry);
        if (low < c.floorY) b.y += c.floorY - low;
      }
    }

    solveJoint(j, h) {
      const a = j.a;
      const b = j.b;
      const ca = Math.cos(a.ang);
      const sa = Math.sin(a.ang);
      const cb = Math.cos(b.ang);
      const sb = Math.sin(b.ang);
      const rax = j.la.x * ca - j.la.y * sa;
      const ray = j.la.x * sa + j.la.y * ca;
      const rbx = j.lb.x * cb - j.lb.y * sb;
      const rby = j.lb.x * sb + j.lb.y * cb;

      const dx = b.x + rbx - (a.x + rax);
      const dy = b.y + rby - (a.y + ray);
      const k = this.cfg.jointBeta / h;

      const dvx = b.vx - b.w * rby - a.vx + a.w * ray;
      const dvy = b.vy + b.w * rbx - a.vy - a.w * rax;

      const k11 = a.invM + b.invM + a.invI * ray * ray + b.invI * rby * rby;
      const k12 = -a.invI * rax * ray - b.invI * rbx * rby;
      const k22 = a.invM + b.invM + a.invI * rax * rax + b.invI * rbx * rbx;
      const det = k11 * k22 - k12 * k12;
      if (Math.abs(det) < 1e-9) return;

      const ex = -(dvx + k * dx);
      const ey = -(dvy + k * dy);
      const px = (k22 * ex - k12 * ey) / det;
      const py = (k11 * ey - k12 * ex) / det;

      a.vx -= px * a.invM;
      a.vy -= py * a.invM;
      a.w -= a.invI * (rax * py - ray * px);
      b.vx += px * b.invM;
      b.vy += py * b.invM;
      b.w += b.invI * (rbx * py - rby * px);
    }

    solveContacts(h) {
      const c = this.cfg;
      const contacts = [];
      for (const b of this.bodies) {
        for (const k of corners(b)) {
          if (b.y + k.ry > c.floorY + 0.02) continue;
          const vn0 = b.vy + b.w * k.rx; // normal speed before any impulse
          const ct = { b: b, rx: k.rx, ry: k.ry, jn: 0, jt: 0 };
          ct.target = vn0 < -c.bounceMin ? -c.restitution * vn0 : 0;
          ct.kn = b.invM + b.invI * k.rx * k.rx;
          ct.kt = b.invM + b.invI * k.ry * k.ry;
          contacts.push(ct);
          b.touching = true;
          if (vn0 < -0.3) this.onImpact(b, -vn0);
        }
      }
      if (!contacts.length) return;

      for (let it = 0; it < c.contactIters; it++) {
        for (const ct of contacts) {
          const b = ct.b;
          const vn = b.vy + b.w * ct.rx;
          let dj = (ct.target - vn) / ct.kn;
          const nj = Math.max(0, ct.jn + dj);
          dj = nj - ct.jn;
          ct.jn = nj;
          b.vy += dj * b.invM;
          b.w += b.invI * ct.rx * dj;

          const vt = b.vx - b.w * ct.ry;
          let dt2 = -vt / ct.kt;
          const maxT = c.friction * ct.jn;
          const nt = Math.max(-maxT, Math.min(maxT, ct.jt + dt2));
          dt2 = nt - ct.jt;
          ct.jt = nt;
          b.vx += dt2 * b.invM;
          b.w += b.invI * -ct.ry * dt2;
        }
      }
      // A body lying on the floor stops sliding in depth too.
      for (const b of this.bodies) if (b.touching) b.vz *= 1 - 4 * h;
    }

    onImpact(b, speed) {
      const g = this.group(b.group);
      if (g && g.core === b && speed >= this.cfg.coreImpact && !g.burst) g.coreHit = true;
      if (b.post && !b.landed) {
        b.landed = true;
        b.poofAt = b.born + this.rand(this.cfg.poofDelay[0], this.cfg.poofDelay[1]);
        this.events.push({ type: "land", id: b.id, x: b.x, y: b.y, z: b.z, speed: speed });
      }
    }

    group(id) {
      for (const g of this.groups) if (g.id === id) return g;
      return null;
    }

    /* ----- the burst ----- */

    doBurst(g) {
      g.burst = true;
      const core = g.core;
      const cx = core.x;
      const cy = core.y;
      const cz = core.z;
      this.joints = this.joints.filter((j) => j.group !== g.id);
      this.events.push({ type: "burst", group: g.id, x: cx, y: cy, z: cz });

      const c0 = this.cfg;
      const parents = this.bodies.filter((b) => b.group === g.id && b.state === "live");
      for (const p of parents) {
        if (p.children && p.children.length) {
          const kids = [];
          const c = Math.cos(p.ang);
          const s = Math.sin(p.ang);
          for (const ch of p.children) {
            const rx = ch.ox * c - ch.oy * s;
            const ry = ch.ox * s + ch.oy * c;
            const k = this.addBody(g, { x: p.x + rx, y: p.y + ry, z: p.z + ch.oz, hx: ch.hx, hy: ch.hy, ang: p.ang, tag: p.tag, data: ch.data });
            k.vx = (p.vx - p.w * ry) * c0.burstKeep;
            k.vy = (p.vy + p.w * rx) * c0.burstKeep;
            k.vz = p.vz * c0.burstKeep;
            k.w = p.w;
            k.post = true;
            this.kick(k, g, cx, cy, cz);
            kids.push(k);
          }
          p.state = "gone";
          g.live--;
          this.events.push({ type: "split", group: g.id, id: p.id, data: p.data, chunks: kids.map((k) => ({ id: k.id, data: k.data })) });
        } else {
          p.post = true;
          this.kick(p, g, cx, cy, cz);
        }
      }
      this.bodies = this.bodies.filter((b) => b.state !== "gone");
    }

    kick(b, g, cx, cy, cz) {
      const c = this.cfg;
      let dx = b.x - cx;
      if (dx * g.dir < 0) dx *= c.burstBack;
      let dy = b.y - cy + 0.25;
      let d = Math.hypot(dx, dy);
      if (d < 0.05) {
        const a = this.rand(0, Math.PI * 2);
        dx = Math.cos(a);
        dy = Math.sin(a);
        d = 1;
      }
      // small pieces fly farther than big ones
      const power = this.rand(c.burstPower[0], c.burstPower[1]) * (1.3 - Math.min(0.6, b.size));
      b.vx += (dx / d) * power;
      b.vy += (dy / d) * power * 0.7 + this.rand(c.burstUp[0], c.burstUp[1]);
      b.vz += (b.z - cz) * 1.4 + this.rand(-1, 1) * c.burstSpreadZ;
      b.w += this.rand(-1, 1) * c.burstSpin;
      b.wt = this.rand(-1, 1) * c.burstTumble;
      b.wy = this.rand(-1, 1) * c.burstTumble;
    }

    /* ----- poofing ----- */

    lifecycle(dt) {
      const c = this.cfg;
      let removed = false;
      for (const b of this.bodies) {
        if (!b.post) continue;
        b.born += dt;
        if (b.state === "live") {
          if (b.born >= b.poofAt || b.born >= c.maxLife) {
            b.state = "poof";
            b.poofT = 0;
          }
        }
        if (b.state === "poof") {
          b.poofT += dt / c.poofTime;
          const p = Math.min(1, b.poofT);
          // pop up a little, then collapse to nothing
          b.scale = p < 0.3 ? 1 + 0.35 * (p / 0.3) : 1.35 * (1 - Math.pow((p - 0.3) / 0.7, 2));
          if (p >= 1) {
            b.scale = 0;
            b.state = "gone";
            removed = true;
            const g = this.group(b.group);
            if (g) {
              g.live--;
              g.gold += b.value;
            }
            this.events.push({ type: "poof", id: b.id, group: b.group, x: b.x, y: b.y, z: b.z, size: b.size, value: b.value, data: b.data });
          }
        }
      }
      if (removed) this.bodies = this.bodies.filter((b) => b.state !== "gone");

      for (let i = this.groups.length - 1; i >= 0; i--) {
        const g = this.groups[i];
        if (g.burst && g.live <= 0) {
          this.events.push({ type: "done", group: g.id, gold: g.gold });
          this.groups.splice(i, 1);
        }
      }
    }

    clear() {
      this.bodies = [];
      this.joints = [];
      this.groups = [];
      this.events = [];
    }
  }

  return { Ragdoll: Ragdoll, DEFAULTS: DEFAULTS, corners: corners, mulberry32: mulberry32 };
});
