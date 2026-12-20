/*
 * Random level search: keeps layouts that can't be beaten in either column
 * count alone and need exactly K reflows (from whichever start is kinder).
 *   node experiments/reflow/search.js [cells] [flips] [seed] [tries]
 * Prints a pattern: # tile, = double-width tile, . empty cell.
 */
const S = require("../../src/reflow/sim.js");

const [cells = 14, flips = 3, seed = 1, tries = 1500] = process.argv.slice(2).map(Number);
let a = seed >>> 0;
const rng = () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let best = null;
for (let n = 0; n < tries; n++) {
  let pattern = "";
  for (let i = 0; i < cells - 1; i++) {
    const r = rng();
    pattern += r < 0.42 ? "." : r < 0.5 ? "=" : "#";
  }
  pattern += "#"; // the start tile
  const level = { cells: [...pattern].map((c) => (c === "." ? null : c === "=" ? { w: 2 } : {})) };
  const res = S.solve(level);
  if (res.wideOnly !== null || res.narrowOnly !== null || res.fromWide === null) continue;
  if (Math.min(res.fromWide, res.fromNarrow) !== flips) continue;
  // Prefer the sparsest-looking puzzle: fewest tiles for the same difficulty.
  const tiles = [...pattern].filter((c) => c !== ".").length;
  if (best && tiles >= best.tiles) continue;
  best = { tiles };
  console.log(cells, flips, seed, tiles, pattern, JSON.stringify(res)); // each improvement, as found
}
