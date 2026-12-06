/*
 * Riffle & Raid — procedural town generator (no rendering, no DOM).
 *
 * UMD: `window.HallwayCombatTown` in the browser, `module.exports` under Node
 * (test/hallway-combat-town.test.js drives it).
 *
 * The in-town level is a side-on camera looking past the fighters at several
 * parallax layers of buildings. This file decides WHAT is in a layer; the view
 * (src/hallway-combat.js) turns the specs into meshes and canvas facades.
 *
 * A layer is one **period** of town that tiles seamlessly: the view clones it
 * left and right and scrolls the group, wrapping by exactly one period, so the
 * generator guarantees the right edge of the last building plus the gap that
 * follows it lands exactly on the next copy's left edge (`layer.period`).
 * Everything is seeded, so a layer always looks the same for a given seed.
 *
 *   generateLayer(seed, opts) -> { period, buildings[], gaps }
 *   generateProps(seed, opts) -> { period, props[] }   (lamps, trees, crates...)
 *
 * Units are "street units": the knight is ~2.2 tall, a storey is `FLOOR_H`.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HallwayCombatTown = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FLOOR_H = 2.0; // one storey

  // Wall / trim / roof / accent (door, shutters, awning stripe) colours.
  const PALETTES = [
    { wall: "#c9a27a", trim: "#f1e2c4", roof: "#7a3b2e", accent: "#2f5d62" },
    { wall: "#b97a6a", trim: "#efd9c2", roof: "#4a3a52", accent: "#e0b34a" },
    { wall: "#8fa3a8", trim: "#e6ecea", roof: "#5b4a3d", accent: "#a8402f" },
    { wall: "#d6c08a", trim: "#fbf1d2", roof: "#8c4a35", accent: "#3a5f8f" },
    { wall: "#9c8a9f", trim: "#eadcee", roof: "#3f3a52", accent: "#d28a3c" },
    { wall: "#a3b48a", trim: "#eef0d6", roof: "#6a4332", accent: "#8a2f45" },
    { wall: "#c98f5e", trim: "#f6e3c0", roof: "#563a33", accent: "#2f6a55" },
    { wall: "#7f93b4", trim: "#e3e9f5", roof: "#44384f", accent: "#d9a441" },
  ];

  const SHOP_NAMES = [
    "BAKERY", "SMITHY", "APOTHECARY", "TAILOR", "BOOKS", "CHEESE", "CANDLES", "TEA & CAKE",
    "HATTER", "FISH", "POTTERY", "TOYS", "GROCER", "MAPS", "LANTERNS", "CLOCKS",
  ];
  const INN_NAMES = ["THE GILDED GOOSE", "THE SLEEPY ORC", "THE RUSTY BUCKLE", "THE MERRY KNIGHT", "THE LAST LANTERN"];

  const STYLES = ["shop", "house", "tavern", "tower"];
  const ROOFS = ["flat", "gable", "hip", "spire", "shed"];

  function lcg(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  const range = (rnd, a, b) => a + (b - a) * rnd();
  const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
  function weighted(rnd, pairs) {
    let total = 0;
    for (const p of pairs) total += p[1];
    let r = rnd() * total;
    for (const p of pairs) {
      r -= p[1];
      if (r <= 0) return p[0];
    }
    return pairs[pairs.length - 1][0];
  }

  /*
   * Layer presets, one per parallax depth. `detail` says how much the view draws
   * (2 = doors, awnings, signs, mullions; 1 = windows only; 0 = a silhouette
   * with a few lit panes).
   */
  const PRESETS = {
    near: {
      period: 36,
      detail: 2,
      wRange: [3.2, 5.8],
      hRange: [3.2, 5.2],
      gapRange: [0, 1.4],
      litChance: 0.55,
      styles: [["shop", 5], ["house", 3], ["tavern", 1.4], ["tower", 0.5]],
    },
    mid: {
      period: 53,
      detail: 1,
      wRange: [4.0, 8.0],
      hRange: [3.6, 6.4],
      gapRange: [0, 2.2],
      litChance: 0.5,
      styles: [["house", 4], ["shop", 2], ["tavern", 1], ["tower", 1.2]],
    },
    far: {
      period: 71,
      detail: 0,
      wRange: [5.0, 10.0],
      hRange: [3.6, 7.6],
      gapRange: [0, 3.0],
      litChance: 0.35,
      styles: [["house", 3], ["tower", 2.4], ["tavern", 1.5], ["shop", 1]],
    },
  };

  /* ---------- buildings ---------- */

  function makeBuilding(rnd, x, w, h, preset) {
    const style = weighted(rnd, preset.styles);
    const towerish = style === "tower";
    if (towerish) w = Math.min(w, range(rnd, 2.6, 3.6)); // towers are slender

    const floors = Math.max(2, Math.round(h / FLOOR_H) + (towerish ? 1 : 0));
    const hh = floors * FLOOR_H;
    const cols = Math.max(2, Math.min(6, Math.round(w / 1.45)));

    let roof;
    if (towerish) roof = weighted(rnd, [["spire", 3], ["hip", 2], ["flat", 1]]);
    else if (style === "tavern") roof = weighted(rnd, [["gable", 3], ["hip", 2], ["flat", 1]]);
    else roof = weighted(rnd, [["gable", 4], ["flat", 3], ["shed", 1.5], ["hip", 1.2]]);

    let roofH = 0.35;
    if (roof === "gable" || roof === "hip") roofH = Math.max(0.9, Math.min(2.7, w * range(rnd, 0.26, 0.42)));
    else if (roof === "shed") roofH = range(rnd, 0.7, 1.2);
    else if (roof === "spire") roofH = Math.max(1.8, w * range(rnd, 1.1, 1.7));

    const lit = [];
    for (let r = 0; r < floors; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(rnd() < preset.litChance);
      lit.push(row);
    }

    const chimneys = [];
    if (roof !== "spire" && rnd() < 0.55) {
      const n = rnd() < 0.25 ? 2 : 1;
      for (let i = 0; i < n; i++) chimneys.push({ u: range(rnd, 0.14, 0.86), h: range(rnd, 0.7, 1.5) });
    }

    const doorCol = Math.floor(rnd() * cols);
    const hasShopFront = style === "shop" || style === "tavern";
    let sign = null;
    if (preset.detail >= 2) {
      if (style === "shop") sign = pick(rnd, SHOP_NAMES);
      else if (style === "tavern") sign = pick(rnd, INN_NAMES);
    }

    return {
      style: style,
      roof: roof,
      x: x,
      w: w,
      h: hh,
      floors: floors,
      cols: cols,
      roofH: roofH,
      depth: range(rnd, 4, 7),
      pal: Math.floor(rnd() * PALETTES.length),
      accent: Math.floor(rnd() * PALETTES.length), // awning stripe colour comes from this palette's accent
      lit: lit,
      doorCol: doorCol,
      awning: hasShopFront && rnd() < 0.8,
      shutters: style === "house" && rnd() < 0.6,
      brick: rnd() < 0.4,
      clock: towerish && rnd() < 0.5,
      overhang: style === "tavern" && floors >= 3 && rnd() < 0.5,
      chimneys: chimneys,
      sign: sign,
      seed: Math.floor(rnd() * 1e9),
    };
  }

  /*
   * One seamless period of buildings. Widths and gaps are drawn first; the
   * leftover (or overshoot) against `period` is then shared out so that
   * sum(widths) + sum(gaps) === period exactly, `gaps[i]` being the space AFTER
   * building i (the last one wraps to the next copy's first building).
   */
  function generateLayer(seed, opts) {
    const o = Object.assign({}, PRESETS.near, opts || {});
    const rnd = lcg(seed);
    const P = o.period;

    const ws = [];
    const gs = [];
    let used = 0;
    for (let guard = 0; guard < 200; guard++) {
      const w = range(rnd, o.wRange[0], o.wRange[1]);
      const g = range(rnd, o.gapRange[0], o.gapRange[1]);
      if (used + w + g > P) break;
      ws.push(w);
      gs.push(g);
      used += w + g;
    }
    if (!ws.length) {
      ws.push(Math.min(o.wRange[1], P * 0.8));
      gs.push(0);
      used = ws[0];
    }
    // spread the remainder: half into widths (so a skyline doesn't gape), half into gaps
    const extra = P - used;
    const n = ws.length;
    for (let i = 0; i < n; i++) {
      ws[i] += (extra * 0.5) / n;
      gs[i] += (extra * 0.5) / n;
    }

    const buildings = [];
    let x = 0;
    for (let i = 0; i < n; i++) {
      const h = range(rnd, o.hRange[0], o.hRange[1]);
      const b = makeBuilding(rnd, x, ws[i], h, o);
      b.gap = gs[i] + (ws[i] - b.w); // a slender tower leaves its unused width as gap, so the period still adds up
      buildings.push(b);
      x += ws[i] + gs[i];
    }
    return { period: P, detail: o.detail, buildings: buildings };
  }

  /* ---------- street furniture ---------- */

  const PROP_SETS = {
    // a lamp every slot, sometimes a tree or bench between them
    curb: [["lamp", 4], ["tree", 1.1], ["bench", 1.2], ["signpost", 1], ["barrel", 1], ["bush", 1.2]],
    // low things in front of the fighters' lane, kept small so they never hide a fight
    fore: [["crate", 3], ["barrel", 3], ["post", 3], ["hydrant", 1], ["sack", 2], ["cart", 0.8]],
  };

  function generateProps(seed, opts) {
    const o = Object.assign({ period: 30, count: 5, set: "curb", jitter: 0.25, lampEvery: 0 }, opts || {});
    const rnd = lcg(seed);
    const slot = o.period / o.count;
    const props = [];
    for (let i = 0; i < o.count; i++) {
      const x = (i + 0.5) * slot + (rnd() - 0.5) * slot * o.jitter * 2;
      // every `lampEvery`-th slot is a street lamp so the curb always reads as lit
      const type = o.lampEvery && i % o.lampEvery === 0 ? "lamp" : weighted(rnd, PROP_SETS[o.set] || PROP_SETS.curb);
      props.push({ type: type, x: x, scale: range(rnd, 0.9, 1.15), variant: Math.floor(rnd() * 4), seed: Math.floor(rnd() * 1e9) });
    }
    return { period: o.period, props: props };
  }

  return {
    FLOOR_H: FLOOR_H,
    PALETTES: PALETTES,
    SHOP_NAMES: SHOP_NAMES,
    INN_NAMES: INN_NAMES,
    STYLES: STYLES,
    ROOFS: ROOFS,
    PRESETS: PRESETS,
    PROP_SETS: PROP_SETS,
    generateLayer: generateLayer,
    generateProps: generateProps,
  };
});
