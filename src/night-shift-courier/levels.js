/*
 * Night Shift Courier — level data (no rendering, no DOM).
 *
 * UMD: `window.NightShiftLevels` in the browser, `module.exports` under Node.
 *
 * Every leg is *composed* from templates (a Builder with a cursor), not drawn
 * by hand: `roof`, `hop`, `span` (rings over a gap), `crane` (moving rings),
 * `awning` (a slope that keeps your slide), `tunnel` (slide under a beam),
 * `glassDrop` (skylight that breaks on a hard landing), `dropAlley` (a deep
 * narrow pit you must air-brake into), `vent` (updraft), `crosswind`, `gate`
 * (timed). The gap sizes are chosen against the sim's physics (TUNE in sim.js:
 * a jump clears ~200 px, a double jump ~330 px, a swing carries 400-550 px), and
 * experiments/night-shift-bot proves every leg can be finished.
 *
 * Coordinates: px, y grows DOWN. A rooftop's `y` is its walkable surface.
 * Anchors are grapple rings; `move` makes one a crane hook (sinusoidal).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NightShiftLevels = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BOTTOM = 1000; // building bodies extend to here (visual + collision depth)
  const KILL_Y = 820; // below this you are in the water
  const CELL = 256; // spatial hash column width

  function Builder(name) {
    const L = {
      name,
      solids: [],
      oneways: [],
      awnings: [],
      glass: [],
      anchors: [],
      chutes: [],
      vents: [],
      winds: [],
      gates: [],
      hazards: [],
      checkpoints: [],
      hints: [],
      props: [],
    };
    let x = 0;
    let y = 460;

    const api = {
      L,
      get x() { return x; },
      get y() { return y; },

      /** The first rooftop. Its left edge is far off-screen. */
      start(len, yy) {
        if (yy !== undefined) y = yy;
        x = -400;
        L.solids.push({ x, y, w: len + 400, h: BOTTOM - y, roof: true });
        L.start = { x: 110, y };
        x = len;
        return api;
      },
      roof(len, o) {
        o = o || {};
        L.solids.push({ x, y, w: len, h: BOTTOM - y, roof: true });
        if (o.chute) L.chutes.push({ x: x + len * (o.at === undefined ? 0.5 : o.at), y });
        if (o.cp) api.checkpointAt(x + len * 0.35);
        x += len;
        return api;
      },
      gap(g, dy) {
        x += g;
        y += dy || 0;
        return api;
      },
      ring(ax, ay, move) {
        const a = { x: ax, y: ay };
        if (move) a.move = move;
        L.anchors.push(a);
        return a;
      },
      checkpointAt(cx) {
        L.checkpoints.push({ x: cx, sx: cx, sy: y });
        return api;
      },
      /** A toast shown when the courier passes `hx`; `touch` is the phone wording. */
      hint(hx, text, touch) {
        L.hints.push({ x: hx, text, touch: touch || text });
        return api;
      },

      /** A plain jump across a gap. */
      hop(g, dy, len, o) {
        api.gap(g, dy);
        return api.roof(len, o);
      },

      /** A gap with 1-3 static rings above it. `h` = ring height over the higher roof. */
      span(g, dy, len, o) {
        o = o || {};
        const n = o.rings || (g > 560 ? 2 : 1);
        const top = Math.min(y, y + (dy || 0)) - (o.h || 230);
        for (let i = 0; i < n; i++) {
          const rx = x + (g * (i + 1)) / (n + 1);
          api.ring(rx, top + (o.stagger ? (i % 2 ? -30 : 20) : 0));
        }
        if (o.wind) api.crosswindOver(g, o.wind);
        if (o.vent) api.ventOver(g, o.vent);
        api.gap(g, dy);
        return api.roof(len, o);
      },

      /** Moving crane hooks as the anchors (leg 2+). */
      crane(g, dy, len, o) {
        o = o || {};
        const n = o.rings || (g > 560 ? 2 : 1);
        const top = Math.min(y, y + (dy || 0)) - (o.h || 240);
        for (let i = 0; i < n; i++) {
          const rx = x + (g * (i + 1)) / (n + 1);
          api.ring(rx, top, {
            ax: o.amp === undefined ? 70 : o.amp,
            ay: o.ampY || 0,
            period: o.period || 3.6,
            phase: (o.phase || 0) + i * 1.7,
          });
        }
        if (o.wind) api.crosswindOver(g, o.wind);
        api.gap(g, dy);
        return api.roof(len, o);
      },

      /** A sloped awning off a rooftop edge: slide down it, jump off the end. */
      awning(len, drop, g, dy, roofLen, o) {
        L.awnings.push({ x1: x, y1: y, x2: x + len, y2: y + drop });
        x += len;
        y += drop;
        api.gap(g, dy);
        return api.roof(roofLen, o);
      },

      /** A low beam over a rooftop: slide (Shift/RMB) under it. */
      tunnel(lead, len, after, o) {
        api.roof(lead);
        // clearance 26 px: standing (34) can't fit, sliding (18) can.
        L.solids.push({ x, y: y - 190, w: len, h: 190 - 26, beam: true });
        api.roof(len);
        return api.roof(after, o);
      },

      /**
       * A skylight set `drop` below the roofs: drop onto it gently (air-brake)
       * or it shatters and you're in the water. `len` is the glass width.
       */
      glassDrop(drop, len, after, o) {
        const gy = y + drop;
        L.glass.push({ x, y: gy, w: len });
        // The water under the broken skylight.
        L.hazards.push({ x: x, y: gy + 230, w: len, h: 400 });
        const x0 = x;
        x += len;
        L.props.push({ k: "skylight", x: x0, y: gy, w: len });
        // A skybridge overhead: you can't jump the skylight, you have to drop onto it.
        L.solids.push({ x: x0, y: y - 330, w: len, h: 270, beam: true, bridge: true });
        return api.roof(after, o);
      },

      /**
       * A deep narrow pit: land on the floor (air-brake or pay for it), then
       * climb the zig-zag ledges out the far side.
       */
      dropAlley(depth, len, after, o) {
        const fy = y + depth;
        L.solids.push({ x, y: fy, w: len, h: BOTTOM - fy, roof: true, alley: true });
        // Zig-zag ledges (an odd count, so the last one meets the far roof).
        let steps = Math.ceil(depth / 90);
        if (steps % 2 === 0) steps++;
        const stepH = depth / steps;
        for (let i = 0; i < steps; i++) {
          const ly = fy - stepH * (i + 1);
          const w = 120;
          const lx = i % 2 === 0 ? x + len - w : x;
          L.oneways.push({ x: lx, y: ly, w });
        }
        L.props.push({ k: "alley", x, y: fy, w: len, top: y });
        L.solids.push({ x, y: y - 330, w: len, h: 270, beam: true, bridge: true });
        x += len;
        return api.roof(after, o);
      },

      /** A pit with an updraft vent; the far roof is `rise` higher. */
      vent(g, rise, len, o) {
        o = o || {};
        const x0 = x;
        api.ventOver(g, { rise: rise });
        api.gap(g, -rise);
        if (o.ring !== false) api.ring(x0 + g * 0.5, y - 150);
        return api.roof(len, o);
      },
      ventOver(g, v) {
        const rise = (v && v.rise) || 0;
        const top = Math.min(y, y - rise) - 150;
        L.vents.push({ x: x + 40, y: top, w: Math.max(80, g - 80), h: y + 200 - top, power: 2300 });
        return api;
      },

      /** A crosswind over a gap. fx > 0 pushes right. */
      crosswindOver(g, fx) {
        L.winds.push({ x: x, y: y - 520, w: g, h: 760, fx: fx });
        return api;
      },

      /** A timed ceiling gate across a rooftop. */
      gate(lead, len, after, o) {
        o = o || {};
        api.roof(lead);
        const gx = x + len * 0.5 - 14;
        L.gates.push({ x: gx, y: y - 460, w: 28, h: 460, period: o.period || 3.4, open: o.open || 1.9, phase: o.phase || 0 });
        api.roof(len);
        return api.roof(after, o);
      },

      /** The last rooftop, and the spire's door. */
      finish(len, tall) {
        L.solids.push({ x, y, w: len, h: BOTTOM - y, roof: true });
        L.finish = { x: x + len - 180, y: y - 130, w: 120, h: 130 };
        L.spire = { x: x + len - 150, y, h: tall || 560 };
        x += len;
        return api;
      },
    };
    return api;
  }

  function finalize(L, meta) {
    Object.assign(L, meta);
    const kinds = meta.cargo;
    // One parcel per chute (a custom level with no chutes just keeps its declared cargo).
    L.cargo = L.chutes.length ? L.chutes.map((_, i) => kinds[i % kinds.length]) : kinds.slice();
    L.width = Math.max.apply(null, L.solids.map((s) => s.x + s.w)) + 200;
    L.killY = KILL_Y;
    L.checkpoints.sort((a, b) => a.x - b.x);
    // Checkpoint 0 is always the start.
    L.checkpoints.unshift({ x: -Infinity, sx: L.start.x, sy: L.start.y });
    // A single indexed list of everything you can stand on or bump into.
    const S = [];
    L.solids.forEach((s) => S.push({ k: "solid", x: s.x, y: s.y, w: s.w, h: s.h, i: S.length }));
    L.oneways.forEach((s) => S.push({ k: "oneway", x: s.x, y: s.y, w: s.w, h: 10, i: S.length }));
    L.glass.forEach((s, gi) => S.push({ k: "glass", x: s.x, y: s.y, w: s.w, h: 10, i: S.length, gi }));
    L.gates.forEach((s, gi) => S.push({ k: "gate", x: s.x, y: s.y, w: s.w, h: s.h, i: S.length, gi }));
    L.awnings.forEach((a) => {
      const k = (a.y2 - a.y1) / (a.x2 - a.x1);
      S.push({
        k: "awning", x: a.x1, y: Math.min(a.y1, a.y2), w: a.x2 - a.x1, h: Math.abs(a.y2 - a.y1),
        x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, slope: k, i: S.length,
      });
    });
    L.surfaces = S;
    const cols = Math.ceil(L.width / CELL) + 2;
    const grid = [];
    for (let c = 0; c < cols; c++) grid.push([]);
    S.forEach((s) => {
      const c0 = Math.max(0, Math.floor((s.x - 400) / CELL) + 1);
      const c1 = Math.min(cols - 1, Math.floor((s.x + s.w + 400) / CELL) + 1);
      for (let c = c0; c <= c1; c++) grid[c].push(s);
    });
    L.grid = grid;
    L.cell = CELL;
    return L;
  }

  /* ------------------------------------------------------------------ */
  /*  The five legs                                                      */
  /* ------------------------------------------------------------------ */

  const BUILDERS = [
    function lowerDocks() {
      const B = Builder("Lower Docks");
      B.start(560, 470)
        .hint(160, "A / D to run · Space to jump (again in the air)", "Hold \u25c0 \u25b6 to run · JUMP (again in the air)")
        .hop(130, 0, 420, { chute: true, at: 0.6 })
        .hint(900, "Aim with the mouse · hold LMB near a ring to swing, let go to launch", "Touch near a ring to fire the grapple · hold to swing, let go to launch")
        .span(430, 0, 380, { h: 230 })
        .hop(150, 20, 440, { chute: true, cp: true })
        .hop(170, -20, 300)
        .span(520, 10, 440, { h: 240, chute: true, at: 0.45 })
        .hint(2760, "Tap LMB (or Space mid-swing) to reel in to the ring · E / F tosses a parcel at a chute", "A quick tap reels you in to the ring · TOSS drops a parcel at a chute")
        .hop(190, 0, 360, { cp: true })
        .span(560, -30, 380, { h: 250, rings: 2 })
        .hop(150, 30, 520, { chute: true, at: 0.5 })
        .span(600, 0, 420, { h: 250, rings: 2 })
        .finish(640, 520);
      return finalize(B.L, {
        title: "Lower Docks",
        subtitle: "Flat rooftops, low gaps, and rings that carry you over the harbour.",
        cargo: ["standard"],
        par: 45,
      });
    },

    function midRiseCranes() {
      const B = Builder("Mid-Rise Cranes");
      B.start(480, 430)
        .hint(200, "Heavy cargo: your swings sag lower. Cranes move, so time your grab.")
        .hop(150, 0, 360, { chute: true })
        .crane(480, 0, 360, { amp: 70 })
        .hint(1400, "Hold Shift / RMB on a slope to slide and keep your speed", "Hold BRAKE on a slope to slide and keep your speed")
        .awning(380, 110, 150, 10, 420, { chute: true, cp: true })
        .crane(560, -50, 380, { amp: 80, rings: 2 })
        .tunnel(260, 220, 340, { chute: true })
        .crane(520, 40, 420, { amp: 90, phase: 1 })
        .awning(420, 130, 190, -60, 400, { cp: true })
        .crane(620, -70, 380, { amp: 80, rings: 2, phase: 2 })
        .hop(180, -20, 340, { chute: true })
        .crane(600, 20, 460, { amp: 100 })
        .awning(380, 100, 170, -40, 360)
        .crane(540, -30, 420, { amp: 90, phase: 0.5 })
        .finish(640, 560);
      return finalize(B.L, {
        title: "Mid-Rise Cranes",
        subtitle: "Moving crane hooks and sloped awnings. Timing is everything.",
        cargo: ["heavy"],
        par: 65,
      });
    },

    function neonMarket() {
      const B = Builder("Neon Market");
      B.start(500, 420)
        .hint(220, "Fragile glassware. Hard walls and hard landings hurt twice as much.")
        .glassDrop(70, 440, 360, { chute: true })
        .hint(1000, "Hold Shift / RMB to air-brake: it bleeds speed and slows your fall", "Hold BRAKE to air-brake: it bleeds speed and slows your fall")
        .span(450, 0, 360)
        .dropAlley(240, 240, 380, { chute: true, cp: true })
        .tunnel(220, 200, 320)
        .glassDrop(75, 460, 380)
        .span(520, 20, 420, { rings: 1 })
        .dropAlley(280, 220, 340, { chute: true })
        .glassDrop(70, 460, 360, { cp: true })
        .span(560, -20, 380, { rings: 2 })
        .tunnel(200, 220, 320, { chute: true })
        .dropAlley(260, 240, 360)
        .glassDrop(75, 440, 340)
        .span(500, 0, 360, { rings: 1 })
        .finish(620, 540);
      return finalize(B.L, {
        title: "Neon Market",
        subtitle: "Glass skylights, narrow alleys, and a lot of braking.",
        cargo: ["fragile"],
        par: 70,
      });
    },

    function windTunnelSpires() {
      const B = Builder("Wind Tunnel Spires");
      B.start(460, 560)
        .hint(200, "Updrafts lift light parcels. Crosswinds shove your swing sideways.")
        .vent(260, 230, 380, { chute: true })
        .span(700, 210, 400, { wind: 600, chute: true, rings: 2 })
        .vent(280, 260, 360, { cp: true })
        .span(760, 240, 380, { wind: -650, rings: 2 })
        .hop(170, 0, 300, { chute: true })
        .vent(300, 240, 340)
        .span(780, 220, 380, { wind: 700, rings: 2 })
        .vent(260, 220, 360, { chute: true, cp: true })
        .span(720, 200, 360, { wind: -600, rings: 2 })
        .hop(190, 0, 300)
        .vent(280, 250, 340)
        .span(760, 230, 360, { wind: 650, rings: 2 })
        .finish(640, 600);
      return finalize(B.L, {
        title: "Wind Tunnel Spires",
        subtitle: "Updraft vents and crosswinds, high above the city.",
        cargo: ["light"],
        par: 60,
      });
    },

    function skybridgeExpress() {
      const B = Builder("Skybridge Express");
      B.start(420, 480)
        .hint(160, "Everything at once. Ninety seconds to the central spire.")
        .crane(520, 0, 340, { amp: 80, chute: true })
        .glassDrop(70, 440, 300)
        .span(500, 0, 320, { rings: 1 })
        .gate(220, 240, 260, { chute: true })
        .awning(380, 110, 150, -30, 340, { cp: true })
        .crane(580, -60, 340, { amp: 90, rings: 2, wind: 500 })
        .vent(260, 230, 320)
        .dropAlley(240, 220, 320, { chute: true })
        .span(560, 200, 320, { wind: -600, rings: 2 })
        .glassDrop(75, 440, 300, { cp: true })
        .crane(520, 20, 320, { amp: 100, phase: 1 })
        .tunnel(200, 200, 280)
        .gate(200, 240, 240, { period: 3.0, open: 1.6 })
        .crane(620, -40, 340, { amp: 90, rings: 2, phase: 2 })
        .awning(360, 110, 170, -50, 320, { chute: true, cp: true })
        .vent(280, 240, 300)
        .span(560, 190, 320, { wind: 600, rings: 2 })
        .dropAlley(260, 220, 300)
        .gate(200, 240, 240, { period: 2.8, open: 1.5, phase: 1 })
        .crane(640, -60, 320, { amp: 100, rings: 2, phase: 0.7 })
        .glassDrop(70, 440, 300)
        .span(540, -20, 320, { rings: 1, chute: true })
        .finish(700, 640);
      return finalize(B.L, {
        title: "Skybridge Express",
        subtitle: "Moving anchors, breakable roofs and timed gates. Sprint to the spire.",
        cargo: ["standard", "fragile", "heavy", "light", "fragile"],
        par: 90,
      });
    },
  ];

  const cache = [];
  function build(i) {
    if (!cache[i]) cache[i] = BUILDERS[i]();
    return cache[i];
  }

  // Builder + finalize are exported for the unit tests and tools (tiny custom levels).
  return { build, count: () => BUILDERS.length, Builder, finalize, BOTTOM, KILL_Y, CELL };
});
