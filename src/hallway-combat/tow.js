/*
 * Riffle & Raid — Sir Fish's tow: a physically simulated metal chain and the
 * wheeled cart on the end of it (no rendering, no DOM).
 *
 * UMD: `window.HallwayCombatTow` in the browser, `module.exports` under Node
 * (test/hallway-combat-tow.test.js drives it).
 *
 * Everything here lives in the FLOOR frame: x runs along the hallway and does
 * not scroll with the camera. The knight never moves in x (the hallway
 * scrolls past him), so the view hands in his hip hook as `world.knightX +
 * world.scroll` and draws everything at `x - scroll`. Seen from the floor the
 * knight really does walk and the cart really is towed behind him.
 *
 * The chain is a string of point masses (position-based dynamics: predict,
 * then relax the link-length constraints a few times, then read the velocity
 * back from what the constraints left). Link 0 is the hook on Sir Cleave's
 * belt, kinematic. The last point is the hitch ring on the cart's tongue. In
 * between it has gravity, floor contact with drag, and it is pushed out of the
 * cart's chassis so a slack chain drapes over the cart instead of through it.
 *
 * The cart is a heavy particle (the hitch) on the floor plus a heading:
 *
 *   - rolling resistance stops it a short way past where the chain goes slack
 *     (so when the knight halts to fight, the cart coasts up and settles with
 *     the chain sagging, instead of ploughing into him)
 *   - a weak lane spring keeps it on its own strip of floor beside the knight
 *     rather than directly behind him
 *   - it steers like a caster trailer: the tongue swings to face the way the
 *     cart is being dragged
 *
 * SIR FISH CANNOT FALL. This is guaranteed by construction, not by tuning:
 * the cart has no pitch or roll degrees of freedom to begin with, and it is
 * pinned to the floor (y is not a variable; the chain's vertical pull on the
 * hitch is discarded, so no force can lift or flip it). The rod's sway is a
 * purely cosmetic damped spring whose angle is hard-clamped to `swayMax`
 * (about 6 degrees), whatever the chain does. test/hallway-combat-tow.test.js
 * throws teleports, 10,000-unit yanks and NaN-hostile inputs at it.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HallwayCombatTow = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // One world unit is about 0.36 ft: Sir Cleave stands ~2.2 units tall in his
  // armour (plume excluded), call that six feet, so six feet of chain is ~2.2.
  const FT = 0.37;

  const DEFAULTS = {
    links: 14, // chain segments
    length: 6 * FT, // total chain length, hook to hitch ring (six feet)
    gravity: 26, // units/s^2 (a little floaty on purpose: it reads better on screen)
    airDrag: 0.6, // 1/s, links in the air
    floorDrag: 7, // 1/s, links dragging on the floor
    linkR: 0.035, // a link rests this high off the floor
    substeps: 4,
    iterations: 7,

    laneZ: -1.05, // the cart's own strip of floor, beside (and behind) the knight
    laneK: 5.5, // lane spring, 1/s^2
    laneDamp: 3.2,
    hitchY: 0.34, // height of the tongue's ring
    hitchX: 0.82, // hitch ahead of the cart's centre
    cartMass: 28, // in link masses
    roll: 6.5, // rolling-resistance deceleration, units/s^2
    rollDrag: 0.35, // 1/s, a little viscous drag on top
    turnRate: 5.5, // rad/s the tongue can swing toward the drag direction
    // chassis box, half extents (u = along the cart, v = across)
    halfU: 0.62,
    halfV: 0.5,
    chassisH: 0.42,

    swayMax: 0.1, // rad (~5.7 deg): the hard cap on the rod's lean, in any direction
    swayFreq: 9, // rad/s
    swayZeta: 0.38,
    swayGain: 0.012, // rad per (unit/s^2) of cart acceleration

    resetDist: 6, // anchor farther than this from the hitch (a teleport) re-lays the tow
  };

  const isNum = (v) => typeof v === "number" && isFinite(v);

  class Tow {
    constructor(cfg) {
      this.cfg = Object.assign({}, DEFAULTS, cfg || {});
      const c = this.cfg;
      this.n = c.links; // segments
      this.rest = c.length / c.links; // segment length
      // chain particles 0..n; 0 = hook (kinematic), n = hitch ring (cart-driven)
      this.p = [];
      this.pp = []; // previous positions (velocity = p - pp)
      for (let i = 0; i <= this.n; i++) {
        this.p.push({ x: 0, y: 0, z: 0 });
        this.pp.push({ x: 0, y: 0, z: 0 });
      }
      this.anchor = { x: 0, y: 0, z: 0 };
      this.cart = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, wheel: 0, ax: 0, az: 0 };
      // rod lean in the cart's frame: [forward, sideways], radians, always inside swayMax
      this.sway = { f: 0, s: 0, vf: 0, vs: 0 };
      this.tension = 0;
      this.time = 0;
      this.ready = false;
    }

    /** Hitch ring position for the current cart pose. */
    hitch(out) {
      const c = this.cfg;
      const h = this.cart.heading;
      out = out || { x: 0, y: 0, z: 0 };
      out.x = this.cart.x + Math.cos(h) * c.hitchX;
      out.y = c.hitchY;
      out.z = this.cart.z + Math.sin(h) * c.hitchX;
      return out;
    }

    /**
     * Lay the whole tow out at rest: the cart behind the anchor on its lane, the
     * chain lying slack between them.
     */
    reset(anchor) {
      const c = this.cfg;
      this.anchor = { x: anchor.x, y: anchor.y, z: anchor.z };
      // hitch sits `length * 0.9` behind the hook (a touch slack)
      const hx = anchor.x - c.length * 0.9;
      this.cart.heading = 0;
      this.cart.x = hx - c.hitchX;
      this.cart.z = c.laneZ;
      this.cart.vx = this.cart.vz = this.cart.ax = this.cart.az = 0;
      this.sway.f = this.sway.s = this.sway.vf = this.sway.vs = 0;
      const h = this.hitch();
      for (let i = 0; i <= this.n; i++) {
        const t = i / this.n;
        const q = this.p[i];
        q.x = anchor.x + (h.x - anchor.x) * t;
        q.z = anchor.z + (h.z - anchor.z) * t;
        // hangs in a shallow sag between the two ends
        q.y = anchor.y + (h.y - anchor.y) * t - Math.sin(Math.PI * t) * 0.18 * Math.min(1, anchor.y);
        q.y = Math.max(c.linkR, q.y);
        this.pp[i].x = q.x;
        this.pp[i].y = q.y;
        this.pp[i].z = q.z;
      }
      this.ready = true;
    }

    /**
     * Advance by dt (seconds). `anchor` is where the chain hooks onto the
     * knight, in floor coordinates. Safe to call with any anchor, however wild:
     * a teleport re-lays the tow; a violent yank is just a violent yank.
     */
    step(dt, anchor) {
      if (!(dt > 0) || !anchor || !isNum(anchor.x) || !isNum(anchor.y) || !isNum(anchor.z)) return;
      if (!this.ready) this.reset(anchor);
      const c = this.cfg;
      const hz = this.hitch();
      const gap = Math.hypot(anchor.x - hz.x, anchor.z - hz.z);
      if (gap > c.resetDist) this.reset(anchor);

      const sub = c.substeps;
      const h = dt / sub;
      const vxBefore = this.cart.vx;
      const vzBefore = this.cart.vz;
      const a0 = { x: this.anchor.x, y: this.anchor.y, z: this.anchor.z };
      for (let s = 0; s < sub; s++) {
        const k = (s + 1) / sub;
        // the hook glides to its new place over the frame
        this.anchor.x = a0.x + (anchor.x - a0.x) * k;
        this.anchor.y = a0.y + (anchor.y - a0.y) * k;
        this.anchor.z = a0.z + (anchor.z - a0.z) * k;
        this.substep(h);
      }
      this.time += dt;

      // cosmetic sway of the rod: a damped spring pushed by the cart's own acceleration
      const k1 = Math.min(1, dt * 14);
      const ax = ((this.cart.vx - vxBefore) / dt) * k1 + this.cart.ax * (1 - k1);
      const az = ((this.cart.vz - vzBefore) / dt) * k1 + this.cart.az * (1 - k1);
      this.cart.ax = ax;
      this.cart.az = az;
      const ch = Math.cos(this.cart.heading);
      const sh = Math.sin(this.cart.heading);
      const af = ax * ch + az * sh; // along the cart
      const as = -ax * sh + az * ch; // across it
      this.stepSway(dt, -af * c.swayGain, -as * c.swayGain);
    }

    stepSway(dt, tf, ts) {
      const c = this.cfg;
      const w = c.swayFreq;
      const z2 = 2 * c.swayZeta * w;
      const sw = this.sway;
      // target lean tf/ts (clamped), spring toward it
      const lim = c.swayMax * 0.8;
      tf = Math.max(-lim, Math.min(lim, tf));
      ts = Math.max(-lim, Math.min(lim, ts));
      sw.vf += (w * w * (tf - sw.f) - z2 * sw.vf) * dt;
      sw.vs += (w * w * (ts - sw.s) - z2 * sw.vs) * dt;
      sw.f += sw.vf * dt;
      sw.s += sw.vs * dt;
      // hard clamp (the guarantee), killing the velocity pushing into the wall
      const m = c.swayMax;
      if (!isNum(sw.f) || !isNum(sw.s)) {
        sw.f = sw.s = sw.vf = sw.vs = 0;
      }
      const mag = Math.hypot(sw.f, sw.s);
      if (mag > m) {
        const k = m / mag;
        sw.f *= k;
        sw.s *= k;
        const vin = (sw.vf * sw.f + sw.vs * sw.s) / m;
        if (vin > 0) {
          sw.vf -= (vin * sw.f) / m;
          sw.vs -= (vin * sw.s) / m;
        }
      }
    }

    substep(h) {
      const c = this.cfg;
      const n = this.n;
      const P = this.p;
      const PP = this.pp;
      const cart = this.cart;
      const damp = Math.exp(-c.airDrag * h);
      const gdrag = Math.exp(-c.floorDrag * h);
      const invM = 1 / c.cartMass;

      // ---- predict the chain (links 1..n-1 free) ----
      for (let i = 1; i < n; i++) {
        const q = P[i];
        const o = PP[i];
        let vx = (q.x - o.x) * damp;
        let vy = (q.y - o.y) * damp;
        let vz = (q.z - o.z) * damp;
        if (q.y <= c.linkR + 1e-4) {
          vx *= gdrag;
          vz *= gdrag;
        }
        vy -= c.gravity * h * h;
        o.x = q.x;
        o.y = q.y;
        o.z = q.z;
        q.x += vx;
        q.y += vy;
        q.z += vz;
      }
      PP[0].x = P[0].x;
      PP[0].y = P[0].y;
      PP[0].z = P[0].z;
      P[0].x = this.anchor.x;
      P[0].y = this.anchor.y;
      P[0].z = this.anchor.z;

      // ---- predict the cart (the hitch drags the whole cart) ----
      // lane spring on the cart's z, rolling resistance on its speed
      let cvx = cart.vx;
      let cvz = cart.vz;
      cvz += (-c.laneK * (cart.z - c.laneZ) - c.laneDamp * cvz) * h;
      const sp = Math.hypot(cvx, cvz);
      if (sp > 1e-6) {
        const dec = Math.min(sp, (c.roll + c.rollDrag * sp) * h);
        cvx -= (cvx / sp) * dec;
        cvz -= (cvz / sp) * dec;
      }
      const oldCx = cart.x;
      const oldCz = cart.z;
      cart.x += cvx * h;
      cart.z += cvz * h;
      PP[n].x = P[n].x;
      PP[n].y = P[n].y;
      PP[n].z = P[n].z;
      this.hitch(P[n]); // the chain's last point rides the hitch ring
      const hpx = P[n].x; // where the ring is before the chain gets a say
      const hpz = P[n].z;

      // ---- relax the link constraints ----
      const rest = this.rest;
      let lambdaSum = 0;
      for (let it = 0; it < c.iterations; it++) {
        for (let i = 0; i < n; i++) {
          const a = P[i];
          const b = P[i + 1];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dz = b.z - a.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
          const diff = (d - rest) / d;
          const wa = i === 0 ? 0 : 1;
          const wb = i + 1 === n ? invM : 1;
          const ws = wa + wb;
          if (ws === 0) continue;
          if (it === c.iterations - 1 && i + 1 === n) lambdaSum += diff * d;
          dx *= diff;
          dy *= diff;
          dz *= diff;
          a.x += (dx * wa) / ws;
          a.y += (dy * wa) / ws;
          a.z += (dz * wa) / ws;
          b.x -= (dx * wb) / ws;
          b.y -= (dy * wb) / ws;
          b.z -= (dz * wb) / ws;
        }
        // the hitch can only move on the floor: whatever vertical pull the chain
        // applied is simply thrown away (this is what makes the cart un-liftable)
        P[n].y = c.hitchY;
        this.collide();
      }
      this.tension = lambdaSum;

      // ---- read the cart's motion back from where the chain left the hitch ----
      const hdx = P[n].x - hpx;
      const hdz = P[n].z - hpz;
      cart.x += hdx;
      cart.z += hdz;
      cart.vx = (cart.x - oldCx) / h;
      cart.vz = (cart.z - oldCz) / h;
      // belt and braces: a cart can never be flung (a yank moves it at most this fast)
      const vmax = 14;
      const vs = Math.hypot(cart.vx, cart.vz);
      if (vs > vmax) {
        cart.vx *= vmax / vs;
        cart.vz *= vmax / vs;
      }

      // steer the tongue toward the way the cart is travelling (caster trailer)
      const speed = Math.hypot(cart.vx, cart.vz);
      if (speed > 0.25) {
        const target = Math.atan2(cart.vz, cart.vx);
        let da = target - cart.heading;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const maxTurn = c.turnRate * h * Math.min(1, speed / 1.2);
        cart.heading += Math.max(-maxTurn, Math.min(maxTurn, da));
      }
      // wheels roll with the distance travelled along the heading
      cart.wheel += (cart.vx * Math.cos(cart.heading) + cart.vz * Math.sin(cart.heading)) * h;

      // glue the chain's last point back on the (moved) hitch ring
      this.hitch(P[n]);

      // ---- velocities fall out of PP -> P; guard against any blow-up ----
      for (let i = 1; i <= n; i++) {
        const q = P[i];
        if (!isNum(q.x) || !isNum(q.y) || !isNum(q.z)) this.reset(this.anchor);
      }
      if (!isNum(cart.x) || !isNum(cart.z) || !isNum(cart.heading)) this.reset(this.anchor);
    }

    /** Floor and chassis contact for the free links. */
    collide() {
      const c = this.cfg;
      const n = this.n;
      const P = this.p;
      const ch = Math.cos(this.cart.heading);
      const sh = Math.sin(this.cart.heading);
      for (let i = 1; i < n; i++) {
        const q = P[i];
        if (q.y < c.linkR) q.y = c.linkR;
        // the last couple of links hang off the ring on the tongue: leave them be
        if (i >= n - 1) continue;
        // chassis (an oriented box on the floor)
        const rx = q.x - this.cart.x;
        const rz = q.z - this.cart.z;
        const u = rx * ch + rz * sh;
        const v = -rx * sh + rz * ch;
        const pad = c.linkR + 0.02;
        const hu = c.halfU + pad;
        const hv = c.halfV + pad;
        const hh = c.chassisH + pad;
        if (Math.abs(u) < hu && Math.abs(v) < hv && q.y < hh) {
          const du = hu - Math.abs(u);
          const dv = hv - Math.abs(v);
          const dy = hh - q.y;
          if (dy <= du && dy <= dv) q.y = hh;
          else if (du <= dv) {
            const nu = (u < 0 ? -hu : hu) - u;
            q.x += nu * ch;
            q.z += nu * sh;
          } else {
            const nv = (v < 0 ? -hv : hv) - v;
            q.x += -nv * sh;
            q.z += nv * ch;
          }
        }
      }
    }
  }

  return { Tow: Tow, DEFAULTS: DEFAULTS, FT: FT };
});
