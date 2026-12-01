/*
 * Night Shift Courier — "Grapple Rush" view: a small perspective renderer on the 2D canvas.
 *
 * window.NightShiftRushView.RushView draws a RushWorld (src/night-shift-courier/rush.js)
 * as a street canyon seen from behind the courier: flush building facades down both
 * sides, a hanging grapple ring ahead, the courier on his tether. It owns only
 * presentation (camera, particles, floating text); all rules are in the sim.
 *
 * Projection is the plain pinhole: screen = centre + (world - camera) * f / depth.
 * Nothing here is an image: facades, windows, rings, key caps and the courier are
 * drawn from primitives each frame.
 */
(function () {
  "use strict";

  const Rush = window.NightShiftRush;
  if (!Rush) return;
  const TUNE = Rush.TUNE;

  const SEG = 16; // building width along the street
  const FAR = 210; // how far down the street we draw
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function hash2(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const rgbCache = {};
  function rgb(hex) {
    let c = rgbCache[hex];
    if (!c) {
      const n = parseInt(hex.slice(1, 7), 16);
      c = rgbCache[hex] = [n >> 16, (n >> 8) & 255, n & 255];
    }
    return c;
  }
  function mix(a, b, t) {
    const A = rgb(a);
    const B = rgb(b);
    return "rgb(" + Math.round(A[0] + (B[0] - A[0]) * t) + "," + Math.round(A[1] + (B[1] - A[1]) * t) + "," + Math.round(A[2] + (B[2] - A[2]) * t) + ")";
  }
  function rgbaOf(hex, a) {
    const c = rgb(hex);
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";
  }

  const RATING = {
    perfect: { text: "PERFECT", color: "#fff1a8" },
    good: { text: "GOOD", color: "#7dffb0" },
    ok: { text: "OK", color: "#9fd4ff" },
  };

  class RushView {
    constructor() {
      this.cam = { x: 0, y: 21, z: -16 };
      this.parts = [];
      this.texts = [];
      this.shake = 0;
      this.flash = 0;
      this.pressT = 0; // keycap "pressed" animation
      this.pressLane = 0;
      this.impact = null;
      this.t = 0;
      this.vw = 860;
      this.vh = 500;
    }

    reset(world) {
      const p = world.d.p;
      this.cam.x = 0;
      this.cam.y = 21;
      this.cam.z = p.z - 13.5;
      this.parts.length = 0;
      this.texts.length = 0;
      this.shake = 0;
      this.flash = 0;
      this.pressT = 0;
      this.impact = null;
    }

    /** React to a sim event with particles / text. Sound is the caller's job. */
    event(e) {
      switch (e.t) {
        case "hit": {
          const r = RATING[e.rating];
          this.texts.push({ x: e.x, y: e.y + 2, z: e.z, text: r.text + " +" + e.pts, color: r.color, life: 1.1, max: 1.1, size: e.rating === "perfect" ? 26 : 20 });
          if (e.streak >= 3) this.texts.push({ x: e.x, y: e.y + 4.4, z: e.z, text: "x" + (1 + Math.min(e.streak - 1, TUNE.streakMax) * TUNE.streakStep).toFixed(1), color: "#9fd4ff", life: 1.1, max: 1.1, size: 16 });
          this.pressT = 0.18;
          this.pressLane = e.lane;
          for (let i = 0; i < (e.rating === "perfect" ? 26 : 14); i++) {
            const a = Math.random() * 6.283;
            const sp = 4 + Math.random() * 9;
            this.parts.push({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (Math.random() - 0.3) * 6, g: 6, life: 0.7, max: 0.7, size: 3, color: e.rating === "perfect" ? "#fff1a8" : "#ffe08a" });
          }
          if (e.rating === "perfect") this.flash = Math.max(this.flash, 0.25);
          break;
        }
        case "wrong":
          this.pressT = 0.18;
          this.pressLane = e.lane;
          break;
        case "crash": {
          this.shake = 1;
          this.flash = 1;
          this.impact = { side: e.side, x: e.x, y: e.y, z: e.z };
          const cols = ["#9fefff", "#ffd27a", "#c8d4f0", "#ff7a5c"];
          for (let i = 0; i < 70; i++) {
            const sp = 4 + Math.random() * 16;
            this.parts.push({
              x: e.x - e.side * 0.4,
              y: e.y + (Math.random() - 0.3) * 2,
              z: e.z + (Math.random() - 0.5) * 2,
              vx: -e.side * sp * (0.3 + Math.random()),
              vy: (Math.random() - 0.2) * 12,
              vz: (Math.random() - 0.4) * 10,
              g: 30,
              life: 1.2 + Math.random() * 0.5,
              max: 1.5,
              size: 2 + Math.random() * 5,
              color: cols[(Math.random() * cols.length) | 0],
            });
          }
          break;
        }
        default:
          break;
      }
    }

    update(dt, world) {
      this.t += dt;
      const d = world.d;
      const p = d.p;
      const kz = 1 - Math.exp(-dt * 8);
      const crashing = d.phase === "crashing" || d.phase === "crashed" || d.phase === "failed";
      const tz = p.z - (crashing ? 18 : 13.5);
      this.cam.z += (tz - this.cam.z) * kz;
      const ty = 21 + (p.y - TUNE.flyY) * 0.55;
      this.cam.y += (ty - this.cam.y) * (1 - Math.exp(-dt * 5));
      const tx = p.x * (crashing ? 0.85 : 0.4);
      this.cam.x += (tx - this.cam.x) * (1 - Math.exp(-dt * 6));
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.2);
      if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.4);
      if (this.pressT > 0) this.pressT -= dt;
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const q = this.parts[i];
        q.life -= dt;
        if (q.life <= 0) {
          this.parts.splice(i, 1);
          continue;
        }
        q.vy -= q.g * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
      }
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const q = this.texts[i];
        q.life -= dt;
        q.y += dt * 2.5;
        if (q.life <= 0) this.texts.splice(i, 1);
      }
      if (this.parts.length > 400) this.parts.splice(0, this.parts.length - 400);
    }

    /* ---------------- drawing ---------------- */

    draw(ctx, world, vw, vh, pal) {
      this.vw = vw;
      this.vh = vh;
      const d = world.d;
      const t = this.t;
      const f = Math.min(vh * 1.0, vw * 0.8);
      this.f = f;
      this.hor = vh * 0.46;
      this.cx0 = vw / 2;
      this.fog = pal.skyBot;
      let sx = 0;
      let sy = 0;
      if (this.shake > 0) {
        sx = (Math.random() - 0.5) * 14 * this.shake;
        sy = (Math.random() - 0.5) * 14 * this.shake;
      }
      this.ox = sx;
      this.oy = sy;

      this.drawSky(ctx, pal, vw, vh);
      this.drawStreet(ctx, pal, vw, vh);
      this.drawBuildings(ctx, world, pal);
      this.drawImpact(ctx, pal);
      this.drawRings(ctx, world, pal);
      this.drawParts(ctx);
      this.drawCourier(ctx, world, pal, t);
      this.drawPrompt(ctx, world, pal);
      this.drawTexts(ctx);
      this.drawSpeed(ctx, world, vw, vh);
      this.drawOverlay(ctx, world, vw, vh);
    }

    proj(x, y, z) {
      const dz = z - this.cam.z;
      if (dz < 0.5) return null;
      const s = this.f / dz;
      return { x: this.cx0 + this.ox + (x - this.cam.x) * s, y: this.hor + this.oy - (y - this.cam.y) * s, s, dz };
    }

    drawSky(ctx, pal, vw, vh) {
      const g = ctx.createLinearGradient(0, 0, 0, this.hor + 40);
      g.addColorStop(0, pal.skyTop);
      g.addColorStop(1, pal.skyBot);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
      for (let i = 0; i < 70; i++) {
        const x = hash2(i, 3) * vw;
        const y = hash2(i, 8) * this.hor * 0.85;
        ctx.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(this.t * 1.2 + i));
        ctx.fillStyle = "#fff";
        ctx.fillRect(x + this.ox * 0.2, y, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
      // Moon, low over the end of the street.
      const mx = vw * 0.5 + this.ox * 0.3 - this.cam.x * 2;
      const my = this.hor - vh * 0.34 + this.oy * 0.3;
      const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 90);
      mg.addColorStop(0, "#ffffffee");
      mg.addColorStop(0.2, "#e8f0ffcc");
      mg.addColorStop(0.21, "#cfe0ff44");
      mg.addColorStop(1, "#cfe0ff00");
      ctx.fillStyle = mg;
      ctx.fillRect(mx - 100, my - 100, 200, 200);
      // Far skyline at the end of the canyon.
      ctx.fillStyle = mix(pal.far, pal.skyBot, 0.35);
      for (let i = 0; i < 24; i++) {
        const w = vw / 24;
        const h = 14 + hash2(i, 41) * 60;
        ctx.fillRect(i * w + this.ox * 0.4, this.hor + this.oy * 0.4 - h, w + 1, h + 3);
      }
    }

    drawStreet(ctx, pal, vw, vh) {
      const top = this.hor + this.oy;
      const g = ctx.createLinearGradient(0, top, 0, vh);
      g.addColorStop(0, mix(pal.near, pal.skyBot, 0.45));
      g.addColorStop(1, "#02040a");
      ctx.fillStyle = g;
      ctx.fillRect(0, top, vw, vh - top + 2);
      // Dashed centre line + kerb glow strips, so forward speed reads on the ground.
      const z0 = Math.floor((this.cam.z + 2) / 8) * 8;
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      for (let z = z0; z < z0 + FAR; z += 8) {
        const a = this.proj(-0.18, 0, z);
        const b = this.proj(0.18, 0, z + 3.4);
        const c = this.proj(-0.18, 0, z + 3.4);
        const e = this.proj(0.18, 0, z);
        if (!a || !b || !c || !e) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(e.x, e.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.fill();
      }
      ctx.strokeStyle = rgbaOf(pal.accent, 0.35);
      ctx.lineWidth = 2;
      for (const s of [-1, 1]) {
        const a = this.proj(s * (TUNE.streetHalf - 0.6), 0, this.cam.z + 1);
        const b = this.proj(s * (TUNE.streetHalf - 0.6), 0, this.cam.z + FAR);
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    drawBuildings(ctx, world, pal) {
      const seed = world.level.seed;
      const camZ = this.cam.z;
      const kNear = Math.floor((camZ + 1.2) / SEG);
      const kFar = kNear + Math.ceil(FAR / SEG);
      for (let k = kFar; k >= kNear; k--) {
        for (const s of [-1, 1]) this.drawFacade(ctx, pal, seed, k, s);
      }
    }

    drawFacade(ctx, pal, seed, k, s) {
      const X = s * TUNE.streetHalf;
      const zA = k * SEG;
      const zB = zA + SEG;
      const zN = Math.max(zA, this.cam.z + 1.2);
      if (zB <= zN) return;
      const hs = hash2(k * 2 + (s > 0 ? 1 : 0), seed);
      const hs2 = hash2(k * 7 + 3, seed + (s > 0 ? 5 : 9));
      const H = 30 + hs * 36;
      const depth = (zA + zB) / 2 - this.cam.z;
      const fogT = clamp((depth - 25) / (FAR - 10), 0, 0.92);
      const base = hs2 < 0.5 ? pal.face : pal.faceHi;
      const col = mix(base, this.fog, fogT);
      const p0 = this.proj(X, 0, zN);
      const p1 = this.proj(X, H, zN);
      const p2 = this.proj(X, H, zB);
      const p3 = this.proj(X, 0, zB);
      if (!p0 || !p1 || !p2 || !p3) return;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.fill();
      // A darker band at street level and a seam at the building's edge.
      const q = this.proj(X, 7, zN);
      const q2 = this.proj(X, 7, zB);
      if (q && q2) {
        ctx.fillStyle = "rgba(0,0,0," + (0.28 * (1 - fogT)).toFixed(3) + ")";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(q.x, q.y);
        ctx.lineTo(q2.x, q2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.fill();
      }
      if (depth > 150) return;
      const near = 1 - fogT;
      // Floor lines.
      ctx.strokeStyle = "rgba(0,0,0," + (0.32 * near).toFixed(3) + ")";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let y = 9; y < H; y += 9) {
        const a = this.proj(X, y, zN);
        const b = this.proj(X, y, zB);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      if (zA >= this.cam.z + 1.2) {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
      }
      ctx.stroke();
      // Windows: lit ones in one path, accent-coloured ones in another.
      const lit = [];
      const hot = [];
      for (let c = 0; c < 3; c++) {
        const za = zA + 1.3 + c * 5.0;
        if (za < this.cam.z + 1.2) continue;
        for (let r = 0; r < 18; r++) {
          const ya = 3 + r * 4.2;
          if (ya + 2.4 > H - 1) break;
          const hv = hash2(k * 977 + c * 31 + r, seed + (s > 0 ? 17 : 29));
          if (hv < 0.34) (hv < 0.05 ? hot : lit).push(za, ya);
        }
      }
      const drawWins = (list, color, alpha) => {
        if (!list.length) return;
        ctx.fillStyle = rgbaOf(color, alpha * near);
        ctx.beginPath();
        for (let i = 0; i < list.length; i += 2) {
          const za = list[i];
          const ya = list[i + 1];
          const a = this.proj(X, ya, za);
          const b = this.proj(X, ya, za + 3.0);
          const c = this.proj(X, ya + 2.4, za + 3.0);
          const e = this.proj(X, ya + 2.4, za);
          if (!a || !b || !c || !e) continue;
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(e.x, e.y);
          ctx.closePath();
        }
        ctx.fill();
      };
      drawWins(lit, pal.lit, 0.75);
      drawWins(hot, pal.accent, 0.9);
      // A neon sign on some buildings.
      if (hs > 0.62 && zA >= this.cam.z + 1.2) {
        const za = zA + 5.5;
        const ya = 12 + hs2 * 10;
        const a = this.proj(X, ya, za);
        const b = this.proj(X, ya, za + 4.5);
        const c = this.proj(X, ya + 9, za + 4.5);
        const e = this.proj(X, ya + 9, za);
        if (a && b && c && e) {
          const neon = hs2 < 0.5 ? pal.accent : pal.glow;
          ctx.fillStyle = rgbaOf(neon, 0.18 * near);
          const m = (b.x - a.x) * 0.25;
          ctx.beginPath();
          ctx.moveTo(a.x - m, a.y + m);
          ctx.lineTo(b.x + m, b.y + m);
          ctx.lineTo(c.x + m, c.y - m);
          ctx.lineTo(e.x - m, e.y - m);
          ctx.fill();
          ctx.fillStyle = rgbaOf(neon, 0.9 * near);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(e.x, e.y);
          ctx.fill();
        }
      }
    }

    /** The scar left on the wall where the courier hit. */
    drawImpact(ctx, pal) {
      const im = this.impact;
      if (!im) return;
      const c = this.proj(im.x, im.y, im.z);
      if (!c) return;
      const R = 2.2 * c.s;
      ctx.fillStyle = "rgba(10,12,24,0.8)";
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * 6.283;
        const r = R * (i % 2 ? 0.45 : 1) * (0.8 + 0.3 * hash2(i, 5));
        const x = c.x + Math.cos(a) * r * 0.55;
        const y = c.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    ringAt(ctx, ring, pal, mode) {
      const c = this.proj(ring.x, ring.y, ring.z);
      if (!c) return null;
      const R = 1.7 * c.s;
      const lw = Math.max(3, 0.34 * c.s);
      // Cable up out of frame.
      const top = this.proj(ring.x, ring.y + 40, ring.z);
      ctx.strokeStyle = "rgba(180,200,235," + (mode === "past" ? 0.18 : 0.4) + ")";
      ctx.lineWidth = Math.max(1, 0.06 * c.s);
      if (top) {
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - R - lw / 2);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
      }
      const col = mode === "active" ? pal.accent : mode === "next" ? pal.glow : "#8fa2c9";
      const alpha = mode === "past" ? 0.4 : 1;
      ctx.globalAlpha = alpha * 0.28;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw * 2.6;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R, 0, 6.283);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R, 0, 6.283);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = Math.max(1, lw * 0.28);
      ctx.beginPath();
      ctx.arc(c.x, c.y, R - lw * 0.15, 3.6, 5.2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      c.R = R;
      c.lw = lw;
      return c;
    }

    drawRings(ctx, world, pal) {
      const d = world.d;
      for (const r of d.done) {
        if (r.z > this.cam.z + 2) this.ringAt(ctx, r, pal, "past");
      }
      if (d.swing) this.ringAt(ctx, d.swing.ring, pal, "active");
      if (d.ring) {
        const dead = d.phase === "crashing" || d.phase === "crashed" || d.phase === "failed";
        this.ringAt(ctx, d.ring, pal, d.phase === "fly" ? "active" : dead ? "past" : "next");
      }
    }

    /** Key cap + the shrinking time ring, on the ring that is about to be hit. */
    drawPrompt(ctx, world, pal) {
      const d = world.d;
      if (!world.promptUp()) return;
      const ring = d.ring;
      const c = this.proj(ring.x, ring.y, ring.z);
      if (!c) return;
      const R = 1.7 * c.s;
      const ratio = clamp(d.ratio, 0, 1);
      const appear = clamp((1 - ratio) / 0.12, 0, 1);
      const zone = ratio <= TUNE.perfect ? "perfect" : ratio <= TUNE.good ? "good" : "ok";
      const color = zone === "perfect" ? "#fff1a8" : zone === "good" ? "#ffe08a" : "#7fe9ff";
      // Shrinking ring: from 3.4 ring-radii down to the ring itself.
      const rr = R * (1 + 2.4 * ratio);
      ctx.globalAlpha = appear;
      ctx.strokeStyle = rgbaOf(color, 0.22);
      ctx.lineWidth = Math.max(8, R * 0.5);
      ctx.beginPath();
      ctx.arc(c.x, c.y, rr, 0, 6.283);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(3, R * 0.16);
      ctx.beginPath();
      ctx.arc(c.x, c.y, rr, 0, 6.283);
      ctx.stroke();
      // A tick where the PERFECT zone starts, so the target is readable.
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, R * (1 + 2.4 * TUNE.perfect), 0, 6.283);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // Key cap, beside the ring (toward the middle of the street, or right for the centre lane).
      const size = clamp(R * 1.7, 46, 88) * (0.6 + 0.4 * appear);
      const side = ring.lane > 0 ? -1 : 1;
      const kx = c.x + side * (R * 3.5 + size * 0.7);
      const ky = c.y;
      this.keycap(ctx, kx, ky, size, ring.key, color, appear, ratio <= TUNE.perfect ? 1 + 0.06 * Math.sin(this.t * 40) : 1);
      // Link from ring to key.
      ctx.globalAlpha = appear * 0.5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(c.x + side * (rr + 4), c.y);
      ctx.lineTo(kx - side * size * 0.55, ky);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    keycap(ctx, x, y, size, label, color, alpha, pulse) {
      const pressed = this.pressT > 0 ? 1 : 0;
      const w = size * (pulse || 1);
      const depth = w * 0.14;
      const dy = pressed ? depth * 0.8 : 0;
      ctx.globalAlpha = alpha;
      const rr = w * 0.2;
      const rect = (px, py, ww, hh, r) => {
        ctx.beginPath();
        ctx.moveTo(px + r, py);
        ctx.arcTo(px + ww, py, px + ww, py + hh, r);
        ctx.arcTo(px + ww, py + hh, px, py + hh, r);
        ctx.arcTo(px, py + hh, px, py, r);
        ctx.arcTo(px, py, px + ww, py, r);
        ctx.closePath();
      };
      // Glow.
      ctx.fillStyle = rgbaOf(color, 0.22);
      rect(x - w * 0.62, y - w * 0.62, w * 1.24, w * 1.24 + depth, rr * 1.4);
      ctx.fill();
      // Side (the key's body) then the top face.
      ctx.fillStyle = "#0d1428";
      rect(x - w / 2, y - w / 2 + depth * 0.5, w, w + depth * 0.5, rr);
      ctx.fill();
      ctx.fillStyle = pressed ? "#3d8f5f" : "#e9efff";
      rect(x - w / 2, y - w / 2 + dy, w, w, rr);
      ctx.fill();
      ctx.lineWidth = Math.max(2, w * 0.06);
      ctx.strokeStyle = color;
      rect(x - w / 2, y - w / 2 + dy, w, w, rr);
      ctx.stroke();
      ctx.fillStyle = pressed ? "#eafff2" : "#0d1428";
      ctx.font = "900 " + Math.round(w * 0.58) + "px system-ui,Segoe UI,Roboto,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y + dy + w * 0.03);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.globalAlpha = 1;
    }

    drawParts(ctx) {
      for (const q of this.parts) {
        const c = this.proj(q.x, q.y, q.z);
        if (!c) continue;
        ctx.globalAlpha = clamp(q.life / q.max, 0, 1);
        ctx.fillStyle = q.color;
        const sz = Math.max(1.5, q.size * Math.min(1.6, c.s / 25));
        ctx.fillRect(c.x - sz / 2, c.y - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
    }

    drawTexts(ctx) {
      ctx.textAlign = "center";
      for (const q of this.texts) {
        const c = this.proj(q.x, q.y, q.z);
        if (!c) continue;
        const a = clamp(q.life / q.max, 0, 1);
        ctx.globalAlpha = Math.min(1, a * 1.8);
        ctx.fillStyle = q.color;
        ctx.shadowColor = "#000";
        ctx.shadowBlur = 5;
        ctx.font = "900 " + q.size + "px system-ui,sans-serif";
        ctx.fillText(q.text, c.x, c.y);
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    }

    /** Radiating streaks while he is being hauled / swung: forward speed. */
    drawSpeed(ctx, world, vw, vh) {
      const d = world.d;
      const k = d.phase === "swing" ? (d.swing && d.swing.stage === "reel" ? 1 : 0.7) : d.phase === "fly" ? 0.25 : 0;
      if (k <= 0) return;
      ctx.strokeStyle = "rgba(220,240,255," + (0.16 * k).toFixed(3) + ")";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const n = Math.round(14 * k) + 3;
      const cx = this.cx0 + this.ox;
      const cy = this.hor + this.oy;
      const fr = Math.floor(this.t * 24);
      for (let i = 0; i < n; i++) {
        const a = hash2(i, fr) * 6.283;
        const r0 = vh * (0.3 + hash2(i + 40, fr) * 0.35);
        const r1 = r0 + vh * (0.1 + 0.25 * k * hash2(i + 80, fr));
        ctx.moveTo(cx + Math.cos(a) * r0 * 1.3, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1 * 1.3, cy + Math.sin(a) * r1);
      }
      ctx.stroke();
    }

    drawCourier(ctx, world, pal, t) {
      const d = world.d;
      const p = d.p;
      const c = this.proj(p.x, p.y, p.z);
      if (!c) return;
      const u = c.s; // pixels per world unit at his depth
      const swing = d.swing;
      const ring = swing ? swing.ring : d.phase === "fly" && world.promptUp() ? d.ring : null;
      const crashed = d.phase === "crashing" || d.phase === "crashed" || d.phase === "failed";
      ctx.save();
      // Origin at his centre of mass (hips).
      ctx.translate(c.x, c.y);
      let roll = p.roll;
      if (crashed) roll = p.roll;
      ctx.rotate(roll);
      // Foreshorten as he pitches away from / toward the camera.
      const pitch = crashed ? 0 : p.pitch;
      ctx.scale(1, 0.72 + 0.28 * Math.cos(clamp(pitch, -1.2, 1.2)));
      const sway = Math.sin(t * 3) * 0.04;
      ctx.rotate(sway);
      const lag = d.phase === "swing" && swing ? clamp(swing.a, -1.2, 1.2) : 0;
      // legs (trail behind him on the swing)
      const legSpread = 0.22 + (d.phase === "swing" ? 0.12 : 0);
      for (const sgn of [-1, 1]) {
        ctx.save();
        ctx.translate(sgn * u * 0.2, u * 0.05);
        ctx.rotate(sgn * legSpread * 0.8 + (crashed ? Math.sin(t * 22 + sgn) * 0.5 : Math.sin(t * 3 + sgn) * 0.08) + lag * 0.3);
        ctx.fillStyle = sgn < 0 ? "#16213d" : "#223258";
        ctx.fillRect(-u * 0.14, 0, u * 0.28, u * 0.82);
        ctx.fillStyle = "#f2f2f8";
        ctx.fillRect(-u * 0.17, u * 0.72, u * 0.34, u * 0.2);
        ctx.restore();
      }
      // backpack + parcel (we see him from behind)
      ctx.fillStyle = "#2b3a66";
      ctx.fillRect(-u * 0.33, -u * 0.78, u * 0.66, u * 0.82);
      ctx.fillStyle = "#d9a441";
      ctx.fillRect(-u * 0.36, -u * 0.92, u * 0.72, u * 0.46);
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(-u * 0.36, -u * 0.72, u * 0.72, u * 0.07);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(-u * 0.04, -u * 0.92, u * 0.08, u * 0.46);
      // jacket shoulders either side of the pack
      ctx.fillStyle = "#ff5a6e";
      ctx.beginPath();
      ctx.moveTo(-u * 0.44, -u * 0.78);
      ctx.lineTo(-u * 0.33, -u * 0.86);
      ctx.lineTo(-u * 0.33, u * 0.05);
      ctx.lineTo(-u * 0.38, u * 0.05);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(u * 0.44, -u * 0.78);
      ctx.lineTo(u * 0.33, -u * 0.86);
      ctx.lineTo(u * 0.33, u * 0.05);
      ctx.lineTo(u * 0.38, u * 0.05);
      ctx.fill();
      ctx.fillStyle = "#ffd36b";
      ctx.fillRect(-u * 0.38, -u * 0.12, u * 0.76, u * 0.09);
      // scarf
      ctx.fillStyle = "#35d6c8";
      const wob = Math.sin(t * 12) * u * 0.1;
      ctx.beginPath();
      ctx.moveTo(-u * 0.2, -u * 0.98);
      ctx.lineTo(u * 0.2, -u * 0.98);
      ctx.lineTo(u * 0.5 + wob, -u * 0.6);
      ctx.lineTo(u * 0.28 + wob, -u * 0.55);
      ctx.fill();
      // head from behind: cap over most of it
      ctx.fillStyle = "#e0b48a";
      ctx.beginPath();
      ctx.arc(0, -u * 1.15, u * 0.27, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#1b2a49";
      ctx.beginPath();
      ctx.arc(0, -u * 1.2, u * 0.29, Math.PI * 0.92, Math.PI * 2.08);
      ctx.fill();
      ctx.fillRect(-u * 0.29, -u * 1.22, u * 0.58, u * 0.1);
      // arms
      const shoulderY = -u * 0.8;
      const armLen = u * 0.8;
      let hand = null;
      for (const sgn of [-1, 1]) {
        const sx0 = sgn * u * 0.44;
        let ang;
        let reach = false;
        // The arm toward the ring is the grapple arm.
        const useArm = ring ? (ring.lane < 0 ? -1 : 1) : 1;
        if (ring && sgn === useArm) {
          const rc = this.proj(ring.x, ring.y, ring.z);
          if (rc) {
            const dx = rc.x - (c.x + sx0);
            const dy = rc.y - (c.y + shoulderY);
            ang = Math.atan2(dx, -dy); // 0 = straight up
            // Undo the figure's roll so the arm points at the ring on screen.
            ang -= roll + sway;
            reach = true;
          }
        }
        if (ang === undefined) {
          ang = sgn * (0.5 + (crashed ? Math.sin(t * 18 + sgn) * 0.8 : Math.sin(t * 3 + sgn) * 0.08)) + Math.PI; // hangs down & out
        }
        const ex = sx0 + Math.sin(ang) * armLen;
        const ey = shoulderY - Math.cos(ang) * armLen;
        ctx.strokeStyle = "#ff5a6e";
        ctx.lineWidth = u * 0.24;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(sx0, shoulderY);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = "#f2f2f8";
        ctx.beginPath();
        ctx.arc(ex, ey, u * 0.14, 0, 7);
        ctx.fill();
        if (reach) hand = { x: ex, y: ey };
      }
      ctx.restore();
      // Tether: a taut glowing line from his raised hand to the ring.
      if (swing && ring) {
        const rc = this.proj(ring.x, ring.y, ring.z);
        if (rc) {
          const hx = hand ? c.x + hand.x : c.x;
          const hy = hand ? c.y + hand.y * (0.72 + 0.28 * Math.cos(clamp(pitch, -1.2, 1.2))) : c.y - u;
          ctx.strokeStyle = rgbaOf(pal.glow, 0.35);
          ctx.lineWidth = Math.max(5, u * 0.28);
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(rc.x, rc.y);
          ctx.stroke();
          ctx.strokeStyle = "#f4fbff";
          ctx.lineWidth = Math.max(1.5, u * 0.07);
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(rc.x, rc.y);
          ctx.stroke();
        }
      }
    }

    drawOverlay(ctx, world, vw, vh) {
      const d = world.d;
      if (this.flash > 0) {
        ctx.fillStyle = "rgba(255,255,255," + (0.55 * this.flash).toFixed(3) + ")";
        ctx.fillRect(0, 0, vw, vh);
      }
      if (d.phase === "crashed" || d.phase === "failed") {
        ctx.fillStyle = "rgba(255,40,60," + (0.18).toFixed(2) + ")";
        ctx.fillRect(0, 0, vw, vh);
        ctx.textAlign = "center";
        ctx.font = "900 " + Math.round(Math.min(vw * 0.12, 84)) + "px system-ui,sans-serif";
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "#ff3355";
        ctx.shadowBlur = 24;
        ctx.fillText("CRASH!", vw / 2, vh * 0.3);
        ctx.shadowBlur = 0;
        ctx.textAlign = "left";
      }
      // Progress along the run + streak.
      const L = world.level;
      const bw = Math.min(vw * 0.5, 360);
      const bx = (vw - bw) / 2;
      const by = 46;
      ctx.fillStyle = "rgba(10,18,38,0.7)";
      ctx.fillRect(bx, by, bw, 6);
      ctx.fillStyle = "#7dffb0";
      ctx.fillRect(bx, by, bw * clamp(d.idx / L.rings, 0, 1), 6);
      if (d.streak >= 2 && d.phase !== "crashed" && d.phase !== "failed") {
        ctx.textAlign = "center";
        ctx.font = "800 15px system-ui,sans-serif";
        ctx.fillStyle = "#9fd4ff";
        ctx.fillText("STREAK " + d.streak + "   x" + (1 + Math.min(d.streak - 1, TUNE.streakMax) * TUNE.streakStep).toFixed(1), vw / 2, by + 24);
        ctx.textAlign = "left";
      }
      // Vignette.
      const vg = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.5, vw / 2, vh / 2, vh * 1.05);
      vg.addColorStop(0, "#00000000");
      vg.addColorStop(1, "#00000077");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, vw, vh);
    }
  }

  window.NightShiftRushView = { RushView };
})();
