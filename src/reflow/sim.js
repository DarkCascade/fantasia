/*
 * Reflow: pure rules (no DOM). A level is one list of grid cells; the grid's
 * column count (4 wide, 2 narrow) decides where each cell lands, so the same
 * list is two different rooms. UMD: window.ReflowSim / module.exports.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ReflowSim = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var TUNE = {
    tileW: 150, tileH: 72, gapX: 22, gapY: 36,
    gravity: 1800, jumpV: 697, cutV: 250, maxFall: 900, speed: 190,
    halfW: 12, height: 28, coyote: 0.08, buffer: 0.1,
    goalY: -96, // bottom of the marquee: only a jump from the top row reaches it
    fallOut: 220,
  };
  var STEP = 1 / 60;
  var WIDE = 4;
  var NARROW = 2;

  // Mimics CSS grid auto-placement (non-dense): a cell that doesn't fit in the
  // rest of its row wraps to the next one. null = an empty cell.
  function flow(cells, cols) {
    var col = 0;
    var row = 0;
    return cells.map(function (cell) {
      var span = Math.min((cell && cell.w) || 1, cols);
      if (col + span > cols) { row++; col = 0; }
      var rect = {
        x: col * (TUNE.tileW + TUNE.gapX),
        y: row * (TUNE.tileH + TUNE.gapY),
        w: span * TUNE.tileW + (span - 1) * TUNE.gapX,
        h: TUNE.tileH,
        solid: !!cell,
      };
      col += span;
      return rect;
    });
  }

  function startIndex(cells) {
    for (var i = cells.length - 1; i >= 0; i--) if (cells[i]) return i;
    return -1;
  }

  // opts.cols: starting column count. opts.layout(cols): rects for that count
  // (the view measures the real CSS grid; the default is flow()).
  function World(level, opts) {
    opts = opts || {};
    this.cells = level.cells;
    this.layout = opts.layout || function (cols) { return flow(level.cells, cols); };
    this.cols = opts.cols || WIDE;
    this.rects = this.layout(this.cols);
    this.start = startIndex(this.cells);
    this.pending = null;
    this.flips = 0;
    this.falls = 0;
    this.won = false;
    this.events = [];
    this.input = { left: false, right: false, jump: false };
    this.place(this.start);
  }

  World.prototype.place = function (i, x) {
    var r = this.rects[i];
    this.on = i;
    this.x = x === undefined ? r.x + r.w / 2 : x;
    this.y = r.y;
    this.vy = 0;
    this.coyote = 0;
    this.buffer = 0;
  };

  World.prototype.pressJump = function () {
    this.buffer = TUNE.buffer;
    this.input.jump = true;
  };

  // Reflow applies only with your feet down; mid-air it waits for the landing.
  World.prototype.requestCols = function (cols) {
    if (this.won) return;
    if (cols === this.cols) { this.pending = null; return; }
    if (this.on < 0) { this.pending = cols; return; }
    this.applyCols(cols);
  };

  World.prototype.applyCols = function (cols) {
    var i = this.on;
    var from = this.rects[i];
    var dx = this.x - from.x;
    var fromW = from.w;
    var old = this.rects;
    this.rects = this.layout(cols);
    this.cols = cols;
    this.pending = null;
    var to = this.rects[i];
    this.x = to.x + dx * (to.w / fromW); // you ride your tile
    this.y = to.y;
    this.flips++;
    this.events.push({ type: "reflow", from: old, tile: i });
  };

  World.prototype.overlaps = function (r) {
    return Math.min(this.x + TUNE.halfW, r.x + r.w) - Math.max(this.x - TUNE.halfW, r.x);
  };

  // The tile under our feet with the most overlap, at exactly this height.
  World.prototype.support = function () {
    var best = -1;
    var most = 0;
    for (var i = 0; i < this.rects.length; i++) {
      var r = this.rects[i];
      if (!r.solid || Math.abs(r.y - this.y) > 0.5) continue;
      var o = this.overlaps(r);
      if (o > most) { most = o; best = i; }
    }
    return best;
  };

  World.prototype.bottom = function () {
    var b = 0;
    for (var i = 0; i < this.rects.length; i++) b = Math.max(b, this.rects[i].y + this.rects[i].h);
    return b;
  };

  World.prototype.width = function () {
    return this.cols * TUNE.tileW + (this.cols - 1) * TUNE.gapX;
  };

  World.prototype.step = function (dt) {
    if (this.won) return;
    dt = dt || STEP;
    var dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    this.x = Math.max(-40, Math.min(this.width() + 40, this.x + dir * TUNE.speed * dt));

    if (this.on >= 0) {
      var s = this.support();
      if (s >= 0) this.on = s;
      else { this.on = -1; this.coyote = TUNE.coyote; this.vy = 0; }
    }

    if (this.buffer > 0 && (this.on >= 0 || this.coyote > 0)) {
      this.vy = -TUNE.jumpV;
      this.on = -1;
      this.coyote = 0;
      this.buffer = 0;
      this.events.push({ type: "jump" });
    }
    this.buffer = Math.max(0, this.buffer - dt);

    if (this.on >= 0) return;
    this.coyote = Math.max(0, this.coyote - dt);
    if (!this.input.jump && this.vy < -TUNE.cutV) this.vy = -TUNE.cutV;
    this.vy = Math.min(TUNE.maxFall, this.vy + TUNE.gravity * dt);
    var prev = this.y;
    this.y += this.vy * dt;

    if (this.y - TUNE.height <= TUNE.goalY) {
      this.won = true;
      this.events.push({ type: "win" });
      return;
    }

    if (this.vy > 0) {
      var land = -1;
      for (var i = 0; i < this.rects.length; i++) {
        var r = this.rects[i];
        if (!r.solid || prev > r.y + 1e-6 || this.y < r.y || this.overlaps(r) <= 0) continue;
        var higher = land < 0 || r.y < this.rects[land].y;
        var fuller = land >= 0 && r.y === this.rects[land].y && this.overlaps(r) > this.overlaps(this.rects[land]);
        if (higher || fuller) land = i;
      }
      if (land >= 0) {
        this.on = land;
        this.y = this.rects[land].y;
        this.vy = 0;
        this.coyote = 0;
        this.events.push({ type: "land", tile: land });
        if (this.pending) this.applyCols(this.pending);
        return;
      }
    }

    if (this.y > this.bottom() + TUNE.fallOut) {
      this.falls++;
      this.pending = null;
      this.place(this.start);
      this.events.push({ type: "fall" });
    }
  };

  World.prototype.drainEvents = function () {
    var e = this.events;
    this.events = [];
    return e;
  };

  // ------------------------------------------------------------------ solver

  // Input scripts tried from every standing spot: walk off, jump (with steering
  // changes and short hops), and late "coyote" jumps.
  function scripts() {
    var out = [];
    [-1, 1].forEach(function (d) {
      out.push({ d0: d, d1: d, at: 9, jumpAt: -1, hold: 0 });
      out.push({ d0: d, d1: d, at: 9, jumpAt: "ledge", hold: 9 });
      out.push({ d0: d, d1: 0, at: 0.3, jumpAt: "ledge", hold: 9 });
    });
    [-1, 0, 1].forEach(function (d0) {
      [0.08, 9].forEach(function (hold) {
        out.push({ d0: d0, d1: d0, at: 9, jumpAt: 0, hold: hold });
        [-1, 0, 1].forEach(function (d1) {
          if (d1 === d0) return;
          [0.15, 0.3, 0.45].forEach(function (at) {
            out.push({ d0: d0, d1: d1, at: at, jumpAt: 0, hold: hold });
          });
        });
      });
    });
    return out;
  }
  var SCRIPTS = scripts();

  // Where one script ends up: a tile index, "goal", or null (fell / stayed).
  function play(w, from, x, s) {
    w.won = false;
    w.events.length = 0;
    w.place(from, x);
    var jumped = false;
    var jumpT = 0;
    for (var f = 0; f < 150; f++) {
      var t = f * STEP;
      var d = t < s.at ? s.d0 : s.d1;
      w.input.left = d < 0;
      w.input.right = d > 0;
      var go = s.jumpAt === "ledge" ? w.on < 0 : s.jumpAt === 0;
      if (!jumped && go) { w.pressJump(); jumped = true; jumpT = t; }
      if (jumped && t - jumpT >= s.hold) w.input.jump = false;
      var falls = w.falls;
      w.step(STEP);
      if (w.won) return "goal";
      if (w.falls !== falls) return null;
      if (w.on >= 0 && w.on !== from) return w.on;
      if (w.on === from && jumped && t - jumpT > 0.05) return null;
      if (w.on === from && !jumped && (w.x <= -40 || w.x >= w.width() + 40)) return null;
    }
    return null;
  }

  // edges[i] = what can be reached from tile i without reflowing.
  function reachability(level, cols) {
    var w = new World(level, { cols: cols });
    return w.rects.map(function (r, i) {
      if (!r.solid) return null;
      var found = new Set();
      var lo = r.x - TUNE.halfW + 2;
      var hi = r.x + r.w + TUNE.halfW - 2;
      var n = Math.ceil((hi - lo) / 30);
      for (var k = 0; k <= n; k++) {
        var x = lo + ((hi - lo) * k) / n;
        for (var j = 0; j < SCRIPTS.length; j++) {
          var res = play(w, i, x, SCRIPTS[j]);
          if (res !== null) found.add(res);
        }
      }
      return Array.from(found);
    });
  }

  // Fewest reflows from the start to the marquee (0-1 BFS over tile x layout).
  // only: restrict to one layout (no reflows).
  function search(edges, start, cols, only) {
    var seen = new Set();
    var layer = [[start, cols]];
    for (var flips = 0; layer.length; flips++) {
      var next = [];
      while (layer.length) {
        var node = layer.pop();
        var key = node[0] + ":" + node[1];
        if (seen.has(key)) continue;
        seen.add(key);
        var out = edges[node[1]][node[0]] || [];
        for (var i = 0; i < out.length; i++) {
          if (out[i] === "goal") return flips;
          layer.push([out[i], node[1]]);
        }
        if (!only) next.push([node[0], node[1] === WIDE ? NARROW : WIDE]);
      }
      layer = next;
    }
    return null;
  }

  function solve(level) {
    var edges = {};
    edges[WIDE] = reachability(level, WIDE);
    edges[NARROW] = reachability(level, NARROW);
    var start = startIndex(level.cells);
    return {
      wideOnly: search(edges, start, WIDE, true),
      narrowOnly: search(edges, start, NARROW, true),
      fromWide: search(edges, start, WIDE),
      fromNarrow: search(edges, start, NARROW),
    };
  }

  return {
    TUNE: TUNE, STEP: STEP, WIDE: WIDE, NARROW: NARROW,
    flow: flow, startIndex: startIndex, World: World,
    reachability: reachability, solve: solve,
  };
});
