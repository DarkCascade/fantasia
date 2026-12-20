/*
 * Reflow: the Fantasia menu is the level. Clones of the real game tiles are
 * laid out by the browser's own CSS grid, and that layout is the geometry you
 * climb. Turn the screen (or drag the window) and it re-wraps between 4 and 2
 * columns, carrying you along on whatever tile you're standing on.
 * Rules live in reflow/sim.js, levels in reflow/levels.js.
 */
(function () {
  "use strict";

  var SAVE = "reflow-progress";
  var SLIDE = 0.35; // seconds the tiles take to re-wrap

  var CSS = [
    "#rf-root{position:absolute;inset:0;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none;",
    "background:radial-gradient(ellipse at 50% 18%,rgba(126,116,224,.38),transparent 60%),linear-gradient(180deg,#1b1440,#0d0a24 55%,#05030f);color:#fff7e0}",
    ".rf-world{position:absolute;left:0;top:0;transform-origin:0 0}",
    ".rf-grid{position:absolute;left:0;top:0;display:grid;grid-auto-rows:72px;column-gap:22px;row-gap:36px}",
    ".rf-grid .tile{width:100%;height:72px;min-height:0;font-size:16px;padding:8px 10px;pointer-events:none;transition:none;text-align:left}",
    ".rf-grid .tile small{display:none}",
    ".rf-grid .tile.rf-on{border-color:#ffe7a3}",
    ".rf-gap{border:2px dashed rgba(216,205,255,.13);border-radius:14px}",
    ".rf-goal{position:absolute;display:flex;justify-content:center;align-items:flex-end;pointer-events:none}",
    ".rf-goal .marquee{width:100%;max-width:340px;flex:none;pointer-events:none}",
    ".rf-goal .marquee-cta{display:none}",
    ".rf-goal .marquee-title{font-size:34px}.rf-goal .marquee-board{padding:20px 22px;gap:6px}",
    ".rf-goal .marquee-fish,.rf-goal .marquee-sub{display:none}",
    ".rf-hero{position:absolute;left:0;top:0;width:24px;height:28px;transform-origin:50% 100%}",
    ".rf-hero b{position:absolute;inset:0;border:2px solid #5a2a05;border-radius:12px 12px 7px 7px;background:linear-gradient(180deg,#fff6d5,#f0b94a)}",
    ".rf-hero i{position:absolute;top:8px;width:4px;height:7px;border-radius:2px;background:#2a1600}",
    ".rf-bar{position:absolute;left:0;right:0;top:0;padding:calc(8px + env(safe-area-inset-top)) 10px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
    ".rf-btn{font:700 15px Georgia,serif;color:#ffe7a3;background:rgba(20,12,50,.82);border:2px solid rgba(255,224,138,.6);border-radius:12px;min-width:40px;height:40px;padding:0 12px;cursor:pointer;touch-action:none}",
    ".rf-btn:active,.rf-btn.rf-down{background:#f0b94a;color:#3a2500}",
    ".rf-name{font:700 16px 'Cooper Black',Georgia,serif;color:#f6d879;text-shadow:0 2px 0 rgba(74,38,0,.6)}",
    ".rf-note{position:absolute;left:10px;top:calc(56px + env(safe-area-inset-top));max-width:min(330px,calc(100% - 150px));font:13px/1.35 -apple-system,'Segoe UI',Roboto,sans-serif;color:#d8cdff;text-shadow:0 1px 3px #000}",
    ".rf-note b{display:block;color:#ffe7a3;margin-bottom:3px}",
    ".rf-map{position:absolute;right:10px;top:calc(56px + env(safe-area-inset-top));padding:5px;border-radius:10px;background:rgba(5,3,15,.8);border:1px solid rgba(216,205,255,.3);text-align:center;font:10px -apple-system,sans-serif;color:#d8cdff;pointer-events:none}",
    ".rf-map canvas{display:block;margin:0 auto 3px}",
    ".rf-pad{position:absolute;bottom:calc(14px + env(safe-area-inset-bottom));display:flex;gap:10px}",
    ".rf-pad .rf-btn{width:68px;height:68px;border-radius:50%;font-size:24px}",
    ".rf-left{left:14px}.rf-right{right:14px}",
    ".rf-pad .rf-flip{width:58px;height:58px;align-self:center;font-size:26px}",
    ".rf-win{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(5,3,15,.82);text-align:center;padding:20px}",
    ".rf-win h2{font:700 30px 'Cooper Black',Georgia,serif;color:#f6d879}",
    ".rf-win p{font:15px -apple-system,sans-serif;color:#d8cdff}",
  ].join("");

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(SAVE)) || {};
      return { level: s.level || 0, best: s.best || {} };
    } catch (e) {
      return { level: 0, best: {} };
    }
  }

  function el(tag, cls, parent, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }

  function orientationCols() {
    return window.innerWidth > window.innerHeight ? window.ReflowSim.WIDE : window.ReflowSim.NARROW;
  }

  function Reflow(container, opts) {
    var self = this;
    this.S = window.ReflowSim;
    this.levels = window.ReflowLevels;
    this.save = load();
    this.auto = orientationCols();
    this.listeners = [];

    var style = document.getElementById("rf-style") || el("style", "", document.head);
    style.id = "rf-style";
    style.textContent = CSS;

    var root = (this.root = el("div", "", container));
    root.id = "rf-root";
    this.worldEl = el("div", "rf-world", root);
    this.goalEl = el("div", "rf-goal", this.worldEl);
    var marquee = document.getElementById("btn-featured");
    if (marquee) this.goalEl.appendChild(this.inert(marquee));
    this.grid = el("div", "rf-grid", this.worldEl);
    this.hero = el("div", "rf-hero", this.worldEl, "<b></b><i></i><i></i>");

    var bar = el("div", "rf-bar", root);
    this.button(bar, "≡", "Fantasia menu", function () { window.returnToMenu(); });
    this.button(bar, "‹", "Previous level", function () { self.load(self.index - 1); });
    this.nameEl = el("span", "rf-name", bar);
    this.button(bar, "›", "Next level", function () { self.load(self.index + 1); });
    this.button(bar, "↺", "Restart level (R)", function () { self.load(self.index); });
    this.note = el("div", "rf-note", root);
    var map = el("div", "rf-map", root);
    this.map = el("canvas", "", map);
    el("span", "", map, "after reflow");

    var left = el("div", "rf-pad rf-left", root);
    this.hold(left, "◀", "left");
    this.hold(left, "▶", "right");
    var right = el("div", "rf-pad rf-right", root);
    var flip = this.button(right, "⟲", "Reflow (F)", function () { self.flip(); });
    flip.classList.add("rf-flip");
    this.hold(right, "▲", "jump");

    this.win = el("div", "rf-win", root);

    this.listen(window, "keydown", function (e) { self.key(e, true); });
    this.listen(window, "keyup", function (e) { self.key(e, false); });
    this.listen(window, "resize", function () { self.resized(); });
    this.listen(window, "blur", function () { self.release(); });

    var first = opts && opts.level !== undefined ? opts.level - 1 : this.save.level;
    this.load(first);

    this.last = performance.now();
    this.acc = 0;
    var tick = function (now) {
      self.raf = requestAnimationFrame(tick);
      self.frame(Math.min(0.05, (now - self.last) / 1000));
      self.last = now;
    };
    this.raf = requestAnimationFrame(tick);
  }

  // A copy of a real menu element that can't be clicked or focused.
  Reflow.prototype.inert = function (node) {
    var c = node.cloneNode(true);
    c.removeAttribute("id");
    c.setAttribute("tabindex", "-1");
    c.setAttribute("aria-hidden", "true");
    return c;
  };

  Reflow.prototype.listen = function (target, type, fn) {
    target.addEventListener(type, fn);
    this.listeners.push([target, type, fn]);
  };

  Reflow.prototype.button = function (parent, label, title, fn) {
    var b = el("button", "rf-btn", parent, label);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", function () { b.blur(); fn(); });
    return b;
  };

  Reflow.prototype.hold = function (parent, label, what) {
    var self = this;
    var b = el("button", "rf-btn", parent, label);
    b.type = "button";
    b.setAttribute("aria-label", what);
    b.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch (err) {}
      b.classList.add("rf-down");
      if (what === "jump") self.world.pressJump();
      else self.world.input[what] = true;
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (type) {
      b.addEventListener(type, function () {
        b.classList.remove("rf-down");
        self.world.input[what] = false;
      });
    });
  };

  Reflow.prototype.key = function (e, down) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key.toLowerCase();
    var w = this.world;
    if (k === "arrowleft" || k === "a") w.input.left = down;
    else if (k === "arrowright" || k === "d") w.input.right = down;
    else if (k === " " || k === "arrowup" || k === "w") {
      if (!down) w.input.jump = false;
      else if (!e.repeat) w.pressJump();
    } else if (k === "f" && down && !e.repeat) this.flip();
    else if (k === "r" && down) this.load(this.index);
    else if (k === "escape" && down) window.returnToMenu();
    else return;
    e.preventDefault();
  };

  Reflow.prototype.release = function () {
    var i = this.world.input;
    i.left = i.right = i.jump = false;
  };

  // Turning the screen (or dragging the window past square) reflows.
  Reflow.prototype.resized = function () {
    var a = orientationCols();
    if (a === this.auto) return;
    this.auto = a;
    this.release();
    this.world.requestCols(a);
    this.events();
  };

  Reflow.prototype.flip = function () {
    var w = this.world;
    w.requestCols((w.pending || w.cols) === this.S.WIDE ? this.S.NARROW : this.S.WIDE);
    this.events();
  };

  // Let the browser lay the grid out, then read where everything landed.
  Reflow.prototype.measure = function (cols) {
    this.grid.style.gridTemplateColumns = "repeat(" + cols + ", 150px)";
    var span = [];
    var cells = this.level.cells;
    Array.prototype.forEach.call(this.grid.children, function (node, i) {
      node.style.transform = "";
      span[i] = Math.min((cells[i] && cells[i].w) || 1, cols);
      node.style.gridColumn = "span " + span[i];
    });
    return Array.prototype.map.call(this.grid.children, function (node, i) {
      return { x: node.offsetLeft, y: node.offsetTop, w: node.offsetWidth, h: node.offsetHeight, solid: !!cells[i] };
    });
  };

  Reflow.prototype.load = function (index) {
    var self = this;
    var n = this.levels.length;
    this.index = ((index % n) + n) % n;
    this.level = this.levels[this.index];
    this.save.level = this.index;
    this.persist();

    this.grid.innerHTML = "";
    this.level.cells.forEach(function (cell) {
      if (!cell) { el("div", "rf-gap", self.grid); return; }
      var src = document.getElementById(cell.id);
      var node = src ? self.inert(src) : el("div", "tile", null, cell.id);
      self.grid.appendChild(node);
    });
    var keep = this.world ? this.world.input : null;
    this.world = new this.S.World(this.level, {
      cols: this.auto,
      layout: function (cols) { return self.measure(cols); },
    });
    if (keep) this.world.input = keep;
    this.win.style.display = "none";
    this.anim = null;
    this.view = null;
    this.squash = 0;
    this.face = 0;
    this.nameEl.textContent = this.index + 1 + "/" + n + " · " + this.level.name;
    this.refresh();
    this.draw(0);
  };

  Reflow.prototype.persist = function () {
    try { localStorage.setItem(SAVE, JSON.stringify(this.save)); } catch (e) {}
  };

  // HUD text, goal placement and the other-layout map.
  Reflow.prototype.refresh = function () {
    var w = this.world;
    var width = w.width();
    this.grid.style.width = width + "px";
    this.goalEl.style.cssText = "left:0;width:" + width + "px;top:" + (this.S.TUNE.goalY - 260) + "px;height:260px";
    var best = this.save.best[this.index];
    this.note.innerHTML =
      "<b>Reach the marquee · reflows " + w.flips + (best !== undefined ? " · best " + best : "") +
      (w.pending ? " · reflow on landing" : "") + "</b>" + this.level.hint;
    this.mapKey = "";
  };

  // Where every tile would be after a reflow, with yours lit.
  Reflow.prototype.drawMap = function () {
    var w = this.world;
    var other = w.cols === this.S.WIDE ? this.S.NARROW : this.S.WIDE;
    var tile = w.on >= 0 ? w.on : -1;
    var key = other + ":" + tile;
    if (key === this.mapKey) return;
    this.mapKey = key;
    var rects = this.S.flow(this.level.cells, other);
    var width = other * 150 + (other - 1) * 22;
    var height = rects[rects.length - 1].y + 72;
    var k = Math.min(100 / width, Math.min(150, window.innerHeight * 0.3) / (height + 30));
    var c = this.map;
    c.width = Math.ceil(width * k);
    c.height = Math.ceil((height + 30) * k);
    var g = c.getContext("2d");
    g.fillStyle = "#ffd75e";
    g.fillRect(0, 0, c.width, Math.max(2, 12 * k));
    rects.forEach(function (r, i) {
      if (!r.solid) return;
      g.fillStyle = i === tile ? "#ffe7a3" : "rgba(216,205,255,.42)";
      g.fillRect(r.x * k, (r.y + 30) * k, r.w * k, r.h * k);
    });
  };

  Reflow.prototype.events = function () {
    var self = this;
    var w = this.world;
    var list = w.drainEvents();
    list.forEach(function (e) {
      if (e.type === "reflow") {
        var from = e.from;
        self.anim = { t: 0, from: from, tile: e.tile };
      } else if (e.type === "land") self.squash = 0.16;
      else if (e.type === "win") self.won();
    });
    if (list.length || w.pending !== this.shownPending) {
      this.shownPending = w.pending;
      this.refresh();
    }
  };

  Reflow.prototype.won = function () {
    var self = this;
    var w = this.world;
    var best = this.save.best[this.index];
    if (best === undefined || w.flips < best) this.save.best[this.index] = w.flips;
    var last = this.index === this.levels.length - 1;
    this.save.level = last ? 0 : this.index + 1;
    this.persist();
    this.win.innerHTML = "";
    el("h2", "", this.win, last ? "Top of the menu!" : "You reached the marquee!");
    el("p", "", this.win, "Reflows: " + w.flips + " · best " + this.save.best[this.index]);
    this.button(this.win, last ? "Start over" : "Next level", "Continue", function () {
      self.load(last ? 0 : self.index + 1);
    });
    this.button(this.win, "Again", "Replay this level", function () { self.load(self.index); });
    this.release();
    this.win.style.display = "flex";
  };

  Reflow.prototype.frame = function (dt) {
    // The world holds still while the tiles slide.
    if (!this.anim) {
      this.acc = Math.min(0.1, this.acc + dt);
      while (this.acc >= this.S.STEP && !this.anim) {
        this.world.step(this.S.STEP);
        this.acc -= this.S.STEP;
        this.events();
      }
    }
    this.draw(dt);
  };

  Reflow.prototype.draw = function (dt) {
    var w = this.world;
    var T = this.S.TUNE;
    var hx = w.x;
    var hy = w.y;
    var e = 1;
    if (this.anim) {
      this.anim.t += dt;
      var p = Math.min(1, this.anim.t / SLIDE);
      e = 1 - Math.pow(1 - p, 3);
      var from = this.anim.from;
      var to = w.rects;
      Array.prototype.forEach.call(this.grid.children, function (node, i) {
        node.style.transform = p < 1
          ? "translate(" + (from[i].x - to[i].x) * (1 - e) + "px," + (from[i].y - to[i].y) * (1 - e) + "px)"
          : "";
      });
      var t = this.anim.tile;
      hx += (from[t].x - to[t].x) * (1 - e);
      hy += (from[t].y - to[t].y) * (1 - e);
      if (p >= 1) this.anim = null;
    }

    var nodes = this.grid.children;
    if (this.lit !== w.on) {
      if (nodes[this.lit]) nodes[this.lit].classList.remove("rf-on");
      this.lit = w.on;
    }
    if (nodes[w.on]) nodes[w.on].classList.add("rf-on");

    // Camera: centre the board, keep the hero in the lower-middle.
    var vw = this.root.clientWidth || window.innerWidth;
    var vh = this.root.clientHeight || window.innerHeight;
    var s = Math.max(0.5, Math.min(1.5, (vw - 12) / (w.width() + 24), vh / 500));
    var top = T.goalY - 150 - 90 / s;
    var low = w.bottom() + 110 / s - vh / s;
    var cy = low <= top ? low : Math.max(top, Math.min(low, hy - (vh * 0.58) / s));
    var goal = { s: s, x: vw / 2 - (w.width() * s) / 2, y: cy };
    if (!this.view) this.view = goal;
    var k = 1 - Math.exp(-dt * 9);
    var v = this.view;
    v.s += (goal.s - v.s) * k;
    v.x += (goal.x - v.x) * k;
    v.y += (goal.y - v.y) * k;
    this.worldEl.style.transform = "translate(" + v.x + "px," + -v.y * v.s + "px) scale(" + v.s + ")";

    var i = w.input;
    if (i.left !== i.right) this.face = i.left ? -1 : 1;
    this.squash = Math.max(0, this.squash - dt);
    var sq = this.squash / 0.16;
    var stretch = w.on < 0 ? Math.min(0.18, Math.abs(w.vy) / 3500) : 0;
    this.hero.style.transform =
      "translate(" + (hx - T.halfW) + "px," + (hy - T.height) + "px) scale(" +
      (1 + 0.25 * sq - stretch * 0.6) + "," + (1 - 0.22 * sq + stretch) + ")";
    var eyes = this.hero.querySelectorAll("i");
    eyes[0].style.left = 6 + this.face * 3 + "px";
    eyes[1].style.left = 14 + this.face * 3 + "px";

    this.drawMap();
  };

  Reflow.prototype.destroy = function () {
    cancelAnimationFrame(this.raf);
    this.listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2]); });
    this.root.remove();
  };

  window.launchReflow = function (opts) {
    if (window.reflowGame) return;
    var game = new Reflow(document.getElementById("game-container"), opts);
    window.reflowGame = { game: game, destroy: function () { game.destroy(); } };
  };
})();
