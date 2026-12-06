"use strict";
const test = require("node:test");
const assert = require("node:assert");
const Town = require("../src/hallway-combat/town.js");

const EPS = 1e-9;
const layers = ["near", "mid", "far"];

test("a layer is deterministic for a seed and differs between seeds", () => {
  for (const name of layers) {
    const a = Town.generateLayer(7, Town.PRESETS[name]);
    const b = Town.generateLayer(7, Town.PRESETS[name]);
    const c = Town.generateLayer(8, Town.PRESETS[name]);
    assert.deepStrictEqual(a, b);
    assert.notDeepStrictEqual(a, c);
  }
  const p1 = Town.generateProps(3, { set: "curb" });
  assert.deepStrictEqual(p1, Town.generateProps(3, { set: "curb" }));
});

test("a layer tiles seamlessly: widths + gaps add up to the period, in order, no overlap", () => {
  for (const name of layers) {
    for (let seed = 1; seed <= 60; seed++) {
      const L = Town.generateLayer(seed, Town.PRESETS[name]);
      assert.strictEqual(L.period, Town.PRESETS[name].period);
      assert.ok(L.buildings.length >= 3, name + " layer has several buildings");
      let sum = 0;
      for (let i = 0; i < L.buildings.length; i++) {
        const b = L.buildings[i];
        sum += b.w + b.gap;
        assert.ok(b.w > 0 && b.gap >= -EPS, "positive width, non-negative gap");
        const next = L.buildings[i + 1];
        if (next) assert.ok(Math.abs(b.x + b.w + b.gap - next.x) < 1e-6, "next building starts where gap ends");
        else assert.ok(Math.abs(b.x + b.w + b.gap - L.period) < 1e-6, "the last gap wraps onto the next copy");
      }
      assert.ok(Math.abs(sum - L.period) < 1e-6, "widths + gaps === period");
      assert.ok(L.buildings[0].x >= 0 && L.buildings[0].x < 1e-9);
    }
  }
});

test("building specs are complete and internally consistent", () => {
  const styles = new Set();
  const roofs = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    for (const name of layers) {
      const preset = Town.PRESETS[name];
      for (const b of Town.generateLayer(seed, preset).buildings) {
        styles.add(b.style);
        roofs.add(b.roof);
        assert.ok(Town.STYLES.includes(b.style));
        assert.ok(Town.ROOFS.includes(b.roof));
        assert.ok(b.floors >= 2);
        assert.strictEqual(b.h, b.floors * Town.FLOOR_H);
        assert.ok(b.cols >= 2 && b.cols <= 6);
        assert.strictEqual(b.lit.length, b.floors);
        for (const row of b.lit) assert.strictEqual(row.length, b.cols);
        assert.ok(b.doorCol >= 0 && b.doorCol < b.cols);
        assert.ok(b.pal >= 0 && b.pal < Town.PALETTES.length);
        assert.ok(b.roofH > 0 && Number.isFinite(b.roofH) && b.depth > 0);
        for (const c of b.chimneys) assert.ok(c.u > 0 && c.u < 1 && c.h > 0);
        if (preset.detail < 2) assert.strictEqual(b.sign, null, "far layers don't carry readable signs");
        for (const k of Object.keys(b)) if (typeof b[k] === "number") assert.ok(Number.isFinite(b[k]), k + " is finite");
      }
    }
  }
  assert.ok(styles.size >= 4, "all four building styles turn up: " + [...styles]);
  assert.ok(roofs.size >= 4, "a variety of roofs turns up: " + [...roofs]);
});

test("shops and taverns are signed on the near row; shop fronts get awnings", () => {
  let signed = 0;
  let awnings = 0;
  let fronts = 0;
  for (let seed = 1; seed <= 40; seed++) {
    for (const b of Town.generateLayer(seed, Town.PRESETS.near).buildings) {
      if (b.style === "shop" || b.style === "tavern") {
        fronts++;
        assert.ok(b.sign && b.sign.length > 2, "a shop front has a sign");
        signed++;
        if (b.awning) awnings++;
      } else {
        assert.strictEqual(b.awning, false);
        assert.strictEqual(b.sign, null);
      }
    }
  }
  assert.ok(signed > 20);
  assert.ok(awnings / fronts > 0.6 && awnings < fronts, "most, not all, shop fronts have an awning");
});

test("lit windows follow the layer's lit chance", () => {
  for (const name of layers) {
    let lit = 0;
    let total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const b of Town.generateLayer(seed, Town.PRESETS[name]).buildings) {
        for (const row of b.lit) for (const v of row) (total++, v && lit++);
      }
    }
    const frac = lit / total;
    const want = Town.PRESETS[name].litChance;
    assert.ok(Math.abs(frac - want) < 0.06, name + " lit " + frac.toFixed(2) + " vs " + want);
  }
});

test("heights stay inside the preset's band (plus roof)", () => {
  for (const name of layers) {
    const p = Town.PRESETS[name];
    for (let seed = 1; seed <= 40; seed++) {
      for (const b of Town.generateLayer(seed, p).buildings) {
        assert.ok(b.h >= Town.FLOOR_H * 2 - EPS);
        assert.ok(b.h <= p.hRange[1] + Town.FLOOR_H * 2, name + " wall height " + b.h);
        assert.ok(b.w >= 2.5 && b.w <= p.wRange[1] + 1.5, "width " + b.w);
      }
    }
  }
});

test("props are spaced, inside the period, and lamps appear on the curb", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const out = Town.generateProps(seed, { period: 30, count: 5, set: "curb", lampEvery: 2 });
    assert.strictEqual(out.props.length, 5);
    let prev = -Infinity;
    for (const p of out.props) {
      assert.ok(p.x > 0 && p.x < out.period, "inside the period");
      assert.ok(p.x - prev > 6 * 0.45, "spaced apart");
      prev = p.x;
    }
    for (const i of [0, 2, 4]) assert.strictEqual(out.props[i].type, "lamp", "slot " + i + " is a lamp");
    // the wrap seam too: last prop and the next copy's first are not on top of each other
    assert.ok(out.props[0].x + out.period - out.props[out.props.length - 1].x > 6 * 0.45);
  }
  const fore = Town.generateProps(5, { period: 29, count: 4, set: "fore" });
  for (const p of fore.props) assert.ok(Object.keys({ crate: 1, barrel: 1, post: 1, hydrant: 1, sack: 1, cart: 1 }).includes(p.type));
});
