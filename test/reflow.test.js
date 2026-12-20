const test = require("node:test");
const assert = require("node:assert");
const S = require("../src/reflow/sim.js");
const LEVELS = require("../src/reflow/levels.js");

const level = (pattern) => ({
  cells: [...pattern].map((c) => (c === "." ? null : { w: c === "=" ? 2 : 1 })),
});
const run = (w, frames) => { for (let i = 0; i < frames; i++) w.step(S.STEP); };

test("flow wraps like CSS grid, leaving a hole before a wide cell that won't fit", () => {
  const r = S.flow(level("###=#").cells, 4);
  assert.deepStrictEqual(r.map((c) => [c.x, c.y]), [[0, 0], [172, 0], [344, 0], [0, 108], [344, 108]]);
  assert.strictEqual(S.flow(level("=#").cells, 2)[1].y, 108);
});

test("you ride your tile through a reflow", () => {
  const w = new S.World(level("######"), { cols: 4 });
  w.x += 30;
  w.requestCols(2);
  assert.deepStrictEqual([w.x, w.y, w.on, w.flips], [w.rects[5].x + 105, 216, 5, 1]);
});

test("a reflow asked for mid-air waits for the landing", () => {
  const w = new S.World(level(".....#"), { cols: 4 }); // second row: below the marquee
  w.pressJump();
  run(w, 5);
  w.requestCols(2);
  assert.strictEqual(w.cols, 4);
  run(w, 90);
  assert.deepStrictEqual([w.cols, w.flips, w.pending], [2, 1, null]);
});

test("falling off returns you to the start tile", () => {
  const w = new S.World(level(".#...#"), { cols: 4 });
  w.input.right = true;
  run(w, 70);
  w.input.right = false;
  run(w, 60);
  assert.strictEqual(w.falls, 1);
  assert.strictEqual(w.on, 5);
});

test("a jump climbs one row, not two", () => {
  assert.deepStrictEqual(S.reachability(level("#...#"), 4)[4], [0]);
  assert.deepStrictEqual(S.reachability(level("#.......#"), 4)[8], []);
});

test("every level needs reflows: neither layout alone reaches the marquee", () => {
  LEVELS.forEach((l, i) => {
    const r = S.solve(l);
    assert.strictEqual(r.wideOnly, null, `level ${i + 1} is beatable 4 wide`);
    assert.strictEqual(r.narrowOnly, null, `level ${i + 1} is beatable 2 wide`);
    const need = Math.min(r.fromWide, r.fromNarrow);
    assert.strictEqual(need, [1, 2, 3, 4, 4][i], `level ${i + 1}`);
  });
});
