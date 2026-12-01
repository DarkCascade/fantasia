/*
 * Night Shift Courier — the view (canvas + DOM HUD), built for the OpenGame Game Jam #1.
 *
 * A side-scrolling action platformer: you are a rooftop courier on the night
 * shift. Run, jump, swing on a snap-tether grapple, air-brake, and toss parcels
 * into drop chutes on the fly. Five legs, a waystation between each.
 *
 * All rules live in src/night-shift-courier/sim.js (pure, unit-tested) and the
 * course data in levels.js; this file only draws the world, reads input, plays
 * synthesised sound and runs the title / briefing / waystation screens. Every
 * sprite is drawn from primitives at runtime (no image assets).
 *
 * A second, separate set of levels, "Grapple Rush" (prototype 3D), lives beside
 * the campaign: rules in src/night-shift-courier/rush.js, perspective renderer in
 * rush-view.js; this file only routes input / screens / sound for it (`kind` ===
 * "rush", see rushFrame()).
 *
 * window.launchNightShiftCourier({leg?, upgrades?, rush?}) builds it (leg and
 * rush are 1-based and skip the title). window.nightShiftCourierGame is the
 * handle; its destroy() takes no arguments. `.game.world` is the live sim World
 * (`.game.rush.world` for a Grapple Rush level).
 */
(function () {
  "use strict";

  const Sim = window.NightShiftSim;
  const Levels = window.NightShiftLevels;
  if (!Sim || !Levels) return;
  const { World, Campaign, TUNE, CARGO, UPGRADES } = Sim;
  const Rush = window.NightShiftRush || null;
  const RushView = window.NightShiftRushView ? window.NightShiftRushView.RushView : null;
  const hasRush = !!(Rush && RushView);

  const KEY_BEST = "night-shift-courier-best";
  const KEY_PROG = "night-shift-courier-progress";
  const KEY_MUTE = "night-shift-courier-mute";
  const KEY_RUSH = "night-shift-courier-rush";
  const MIN_W = 860;
  const MIN_H = 500;
  const STEP = 1 / 60;

  /* ---------- tiny helpers ---------- */

  function load(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }
  /** "#rrggbb" + alpha 0..1 -> "rgba(...)". */
  function rgba(hex, a) {
    const n = parseInt(hex.slice(1, 7), 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  function hash2(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function fmtTime(s) {
    s = Math.max(0, s);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1);
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* ---------- palettes: one mood per leg ---------- */

  const PALETTES = [
    { // 1 Lower Docks: deep blue night, teal harbour, sodium lamps
      skyTop: "#050b1f", skyBot: "#16356b", far: "#0e2347", mid: "#0b1b38", near: "#0a1530",
      face: "#14284d", faceHi: "#1d3a6a", lit: "#ffd27a", accent: "#ff8a3d", water: "#0a3a5a", glow: "#7fd4ff",
    },
    { // 2 Mid-Rise Cranes: bruised dusk, orange work lights
      skyTop: "#150a2e", skyBot: "#7a2e63", far: "#33153f", mid: "#2a1236", near: "#1f0f2b",
      face: "#3a1f4a", faceHi: "#5a2f66", lit: "#ffb85c", accent: "#ff7a3d", water: "#2a1450", glow: "#ffc67a",
    },
    { // 3 Neon Market: black teal, magenta and cyan neon
      skyTop: "#04060f", skyBot: "#10284a", far: "#0a1a33", mid: "#0a1429", near: "#090f22",
      face: "#101a35", faceHi: "#1b2c52", lit: "#6ff3ff", accent: "#ff4fd8", water: "#07263f", glow: "#ff4fd8",
    },
    { // 4 Wind Tunnel Spires: storm indigo, cold cyan
      skyTop: "#070a24", skyBot: "#1f3d7a", far: "#13224f", mid: "#0f1b40", near: "#0c1634",
      face: "#18295a", faceHi: "#26407f", lit: "#c8f4ff", accent: "#5fe3ff", water: "#0b2a55", glow: "#9bf0ff",
    },
    { // 5 Skybridge Express: night gold, the central spire glows
      skyTop: "#02030b", skyBot: "#2a1f55", far: "#16143a", mid: "#110f30", near: "#0d0c26",
      face: "#1b1842", faceHi: "#2e2a66", lit: "#ffe08a", accent: "#ffcf4a", water: "#101338", glow: "#ffd95e",
    },
  ];

  const SIGNS = ["OPEN", "RAMEN", "HOTEL", "BAR", "PIZZA", "NOODLE", "ARCADE", "24H", "TAXI", "SUSHI"];

  /* ---------- synthesised sound ---------- */

  class Sfx {
    constructor() {
      this.ctx = null;
      this.muted = !!load(KEY_MUTE, false);
      this.master = null;
    }
    ensure() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        this.master.connect(this.ctx.destination);
      } catch (e) {
        this.ctx = null;
      }
    }
    setMuted(m) {
      this.muted = m;
      save(KEY_MUTE, m);
      if (this.master) this.master.gain.value = m ? 0 : 0.5;
    }
    tone(freq, dur, type, vol, slide, delay) {
      if (!this.ctx || this.muted) return;
      const t0 = this.ctx.currentTime + (delay || 0);
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    }
    noise(dur, vol, hp, delay) {
      if (!this.ctx || this.muted) return;
      const t0 = this.ctx.currentTime + (delay || 0);
      const n = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = hp || 600;
      const g = this.ctx.createGain();
      g.gain.value = vol || 0.2;
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t0);
    }
    play(name, a) {
      if (!this.ctx) return;
      switch (name) {
        case "jump": this.tone(300, 0.12, "square", 0.08, 2); break;
        case "airjump": this.tone(480, 0.14, "triangle", 0.12, 1.8); break;
        case "land": this.noise(0.08, clamp((a || 300) / 1400, 0.03, 0.3), 200); this.tone(90, 0.1, "sine", clamp((a || 300) / 1800, 0.05, 0.25), 0.6); break;
        case "grapple": this.tone(900, 0.1, "sawtooth", 0.08, 0.5); this.tone(1500, 0.05, "square", 0.05, 1, 0.07); break;
        case "whiff": this.tone(260, 0.08, "square", 0.05, 0.6); break;
        case "reel": this.tone(380, 0.28, "sawtooth", 0.09, 3); break;
        case "release": this.tone(600, 0.1, "triangle", 0.07, 0.6); break;
        case "hurt": this.tone(180, 0.25, "sawtooth", 0.18, 0.4); this.noise(0.12, 0.12, 300); break;
        case "glass": this.noise(0.5, 0.28, 2200); this.tone(2400, 0.2, "triangle", 0.08, 0.5); this.tone(1800, 0.3, "triangle", 0.06, 0.4, 0.05); break;
        case "toss": this.tone(660, 0.09, "triangle", 0.16, 1.5); this.tone(990, 0.16, "triangle", 0.16, 1.4, 0.08); this.tone(1320, 0.2, "sine", 0.1, 1.2, 0.17); break;
        case "tossMiss": this.tone(200, 0.1, "square", 0.06, 0.8); break;
        case "checkpoint": this.tone(520, 0.12, "sine", 0.14); this.tone(780, 0.2, "sine", 0.14, 1, 0.1); break;
        case "water": this.noise(0.4, 0.2, 400); this.tone(160, 0.3, "sine", 0.18, 0.4); break;
        case "kinetic": this.tone(300, 0.4, "sawtooth", 0.12, 4); this.tone(900, 0.3, "triangle", 0.1, 2, 0.1); break;
        case "gate": this.tone(110, 0.08, "square", 0.05); break;
        case "slide": this.noise(0.18, 0.06, 1200); break;
        case "win": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, "triangle", 0.16, 1, i * 0.1)); break;
        case "fail": [330, 262, 196].forEach((f, i) => this.tone(f, 0.35, "sawtooth", 0.12, 0.8, i * 0.16)); break;
        case "buy": this.tone(700, 0.08, "square", 0.1); this.tone(1050, 0.16, "triangle", 0.14, 1, 0.08); break;
        case "ui": this.tone(540, 0.05, "square", 0.05); break;
        case "rushPrompt": this.tone(880, 0.05, "square", 0.04); break;
        case "rushHit": {
          const n = a || 0; // 0 OK, 1 GOOD, 2 PERFECT
          this.tone(520 + n * 160, 0.1, "triangle", 0.14, 1.4);
          this.tone(780 + n * 240, 0.16, "triangle", 0.12, 1.3, 0.07);
          if (n === 2) this.tone(1560, 0.24, "sine", 0.1, 1.2, 0.14);
          break;
        }
        case "rushCrash": this.noise(0.45, 0.32, 150); this.tone(70, 0.4, "sawtooth", 0.2, 0.4); break;
        default: break;
      }
    }
  }

  /* ---------- styles + markup ---------- */

  const CSS = `
#ns-root{position:absolute;inset:0;overflow:hidden;background:#04060f;color:#e8f0ff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
#ns-root .ns-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:crosshair}
#ns-root .ns-hud{position:absolute;inset:0;pointer-events:none}
#ns-root .ns-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:8px;padding:8px 10px;background:linear-gradient(#050914cc,#05091400)}
#ns-root .ns-chip{white-space:nowrap;pointer-events:auto;font:600 13px system-ui,sans-serif;color:#cfe2ff;background:#0d1730cc;border:1px solid #3c5a99;border-radius:999px;padding:6px 12px;cursor:pointer;touch-action:manipulation}
#ns-root .ns-chip:hover{background:#18284f}
#ns-root .ns-legname{font:700 14px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#9fc4ff;margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ns-root .ns-spacer{flex:1}
#ns-root .ns-time{font:700 15px ui-monospace,Menlo,Consolas,monospace;color:#fff;white-space:nowrap}
#ns-root .ns-time small{color:#7f9bd0;font-weight:500}
#ns-root .ns-tips{font:800 16px ui-monospace,Menlo,Consolas,monospace;color:#7dffb0;min-width:70px;text-align:right}
#ns-root .ns-cargo{position:absolute;left:10px;top:46px;display:flex;align-items:center;gap:8px;font:600 12px system-ui,sans-serif;color:#cfe2ff;background:#0a1226b0;border:1px solid #2d4577;border-radius:10px;padding:6px 10px}
#ns-root .ns-bar{width:110px;height:9px;border-radius:5px;background:#1a2542;overflow:hidden}
#ns-root .ns-bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#41e08a,#a6ff6b);transition:width .15s}
#ns-root .ns-bar i.mid{background:linear-gradient(90deg,#ffb23f,#ffe066)}
#ns-root .ns-bar i.low{background:linear-gradient(90deg,#ff3f5e,#ff7a5c)}
#ns-root .ns-parcels{color:#ffd98a;white-space:nowrap}
#ns-root .ns-toast{position:absolute;left:50%;bottom:14%;transform:translateX(-50%);max-width:min(92vw,640px);text-align:center;font:600 15px system-ui,sans-serif;color:#fff;background:#0a1226d8;border:1px solid #3c5a99;border-radius:12px;padding:9px 16px;opacity:0;transition:opacity .25s;pointer-events:none}
#ns-root .ns-toast.on{opacity:1}
#ns-root .ns-toast.warn{border-color:#ff7a5c;color:#ffd0c4}
#ns-root .ns-touch{position:absolute;inset:0;pointer-events:none;display:none}
#ns-root.ns-touchmode .ns-touch{display:block}
@media (pointer:coarse){#ns-root .ns-touch{display:block}}
#ns-root .ns-tb{position:absolute;pointer-events:auto;touch-action:none;display:flex;align-items:center;justify-content:center;color:#e8f0ff;background:#0d1a3acc;border:2px solid #4a6bb5;border-radius:50%;font:700 22px system-ui,sans-serif;opacity:.82}
#ns-root .ns-tb.down{background:#2f55b0;opacity:1}
#ns-root .ns-tb small{display:block;font:600 10px system-ui,sans-serif;opacity:.8}
#ns-root .ns-tb[data-act=left]{left:14px;bottom:18px;width:72px;height:72px}
#ns-root .ns-tb[data-act=right]{left:98px;bottom:18px;width:72px;height:72px}
#ns-root .ns-tb[data-act=jump]{right:16px;bottom:22px;width:92px;height:92px;font-size:15px}
#ns-root .ns-tb[data-act=brake]{right:116px;bottom:18px;width:60px;height:60px;font-size:12px}
#ns-root .ns-tb[data-act=toss]{right:122px;bottom:86px;width:60px;height:60px;font-size:12px}
#ns-root .ns-rushpad{position:absolute;left:0;right:0;bottom:14px;display:none;justify-content:center;gap:14px;pointer-events:none}
#ns-root.ns-rushmode.ns-touchmode .ns-rushpad{display:flex}
@media (pointer:coarse){#ns-root.ns-rushmode .ns-rushpad{display:flex}}
#ns-root .ns-rb{pointer-events:auto;touch-action:none;width:86px;height:86px;border-radius:18px;display:flex;align-items:center;justify-content:center;font:900 34px system-ui,sans-serif;color:#e8f0ff;background:#0d1a3acc;border:2px solid #4a6bb5;opacity:.85}
#ns-root .ns-rb.down{background:#2f55b0;opacity:1}
#ns-root.ns-rushmode .ns-cargo,#ns-root.ns-rushmode .ns-touch{display:none}
#ns-root.ns-rushmode .ns-toast{bottom:3%}
#ns-root.ns-rushmode.ns-touchmode .ns-toast,#ns-root.ns-rushmode.ns-portrait .ns-toast{bottom:auto;top:62px}
@media (pointer:coarse){#ns-root.ns-rushmode .ns-toast{bottom:auto;top:62px}}
#ns-root .ns-kbd{display:inline-block;min-width:22px;padding:1px 6px;margin:0 1px;border-radius:6px;background:#e9efff;color:#0d1428;font:800 13px ui-monospace,Menlo,monospace;box-shadow:0 2px 0 #7889b3}
#ns-root .ns-screen{position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:14px;background:radial-gradient(ellipse at 50% 30%,#10204acc,#03050dee);overflow:auto;z-index:5}
#ns-root .ns-screen.on{display:flex}
#ns-root .ns-panel{width:min(94vw,640px);max-height:100%;overflow:auto;text-align:center;background:#0a1226f2;border:1px solid #3c5a99;border-radius:18px;padding:22px 22px 20px;box-shadow:0 0 60px #2a5bd855}
#ns-root .ns-logo{font:900 clamp(30px,7vw,52px)/1 system-ui,sans-serif;letter-spacing:.02em;color:#fff;text-shadow:0 0 18px #4fa8ff,0 0 40px #ff4fd8}
#ns-root .ns-logo span{display:block;font:700 clamp(12px,2.4vw,16px)/1.4 system-ui,sans-serif;letter-spacing:.34em;color:#ffcf4a;text-shadow:0 0 12px #ff9d2e;margin-bottom:6px}
#ns-root h2{margin:0 0 4px;font:800 24px system-ui,sans-serif;color:#fff}
#ns-root .ns-sub{color:#9fb7e6;font-size:14px;margin:0 0 14px;line-height:1.45}
#ns-root .ns-btn{pointer-events:auto;font:800 16px system-ui,sans-serif;color:#06101f;background:linear-gradient(#ffe27a,#ffb23f);border:0;border-radius:12px;padding:12px 24px;margin:6px 5px 0;cursor:pointer;touch-action:manipulation;box-shadow:0 4px 0 #a4661a}
#ns-root .ns-btn:active{transform:translateY(2px);box-shadow:0 2px 0 #a4661a}
#ns-root .ns-btn.alt{color:#dbe8ff;background:#1c2d57;box-shadow:0 4px 0 #0c1630;border:1px solid #4a6bb5}
#ns-root .ns-btn[disabled]{opacity:.4;cursor:default}
#ns-root .ns-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:10px 0}
#ns-root .ns-keys{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;text-align:left;font-size:13px;color:#cfe2ff;margin:10px auto;max-width:520px}
#ns-root .ns-keys b{color:#ffe08a;font:700 12px ui-monospace,Menlo,monospace;white-space:nowrap}
#ns-root .ns-best{color:#8fa9d8;font-size:13px;margin-top:8px}
#ns-root .ns-legs{display:flex;gap:6px;justify-content:center;margin:8px 0}
#ns-root .ns-legs button{pointer-events:auto;font:700 13px system-ui,sans-serif;color:#dbe8ff;background:#1c2d57;border:1px solid #4a6bb5;border-radius:10px;padding:8px 12px;cursor:pointer;min-width:44px}
#ns-root .ns-legs button[disabled]{opacity:.35;cursor:default}
#ns-root .ns-stars{font-size:30px;letter-spacing:6px;color:#ffd24a;text-shadow:0 0 14px #ff9d2e;margin:4px 0 8px}
#ns-root .ns-stars .off{color:#2b3b66;text-shadow:none}
#ns-root table.ns-tbl{margin:6px auto;border-collapse:collapse;font-size:14px;min-width:min(86%,380px)}
#ns-root .ns-tbl td{padding:3px 8px;text-align:left}
#ns-root .ns-tbl td:last-child{text-align:right;font-family:ui-monospace,Menlo,monospace;color:#7dffb0}
#ns-root .ns-tbl tr.tot td{border-top:1px solid #3c5a99;font-weight:800;color:#fff;padding-top:7px}
#ns-root .ns-up{display:grid;gap:8px;margin:10px 0;text-align:left}
#ns-root .ns-card{display:flex;align-items:center;gap:10px;background:#101d3d;border:1px solid #33508f;border-radius:12px;padding:10px 12px}
#ns-root .ns-card.own{border-color:#41e08a;background:#0f2a2a}
#ns-root .ns-card .ic{font-size:26px;width:34px;text-align:center}
#ns-root .ns-card .tx{flex:1;font-size:13px;color:#aebfe3;line-height:1.35}
#ns-root .ns-card .tx b{display:block;color:#fff;font-size:15px}
#ns-root .ns-card .ns-btn{margin:0;padding:8px 14px;font-size:14px}
#ns-root .ns-cash{font:800 20px ui-monospace,Menlo,monospace;color:#7dffb0;margin-bottom:4px}
#ns-root.ns-touchmode .ns-toast,#ns-root.ns-portrait .ns-toast{bottom:auto;top:118px}
@media (pointer:coarse){#ns-root .ns-toast{bottom:auto;top:118px}}
@media (max-width:560px){#ns-root .ns-legname,#ns-root .ns-time small{display:none}#ns-root .ns-top{gap:6px;padding:6px 8px}#ns-root .ns-chip{padding:5px 9px;font-size:12px}#ns-root .ns-tips{font-size:14px;min-width:0}#ns-root .ns-cargo{top:42px;left:8px}}
@media (max-height:480px){#ns-root .ns-panel{padding:12px 16px}#ns-root .ns-keys{display:none}#ns-root h2{font-size:20px}}
`;

  const HTML = `
<canvas class="ns-canvas"></canvas>
<div class="ns-hud">
  <div class="ns-top">
    <button class="ns-chip" data-act="menu" type="button">&#9666; Menu</button>
    <button class="ns-chip" data-act="pause" type="button">&#10074;&#10074;</button>
    <button class="ns-chip" data-act="mute" type="button">&#9835;</button>
    <div class="ns-legname"></div>
    <div class="ns-spacer"></div>
    <div class="ns-time"></div>
    <div class="ns-tips"></div>
  </div>
  <div class="ns-cargo"><span class="ns-cargo-name"></span><div class="ns-bar"><i></i></div><span class="ns-cargo-pct"></span><span class="ns-parcels"></span></div>
  <div class="ns-toast"></div>
</div>
<div class="ns-touch">
  <div class="ns-tb" data-act="left">&#9664;</div>
  <div class="ns-tb" data-act="right">&#9654;</div>
  <div class="ns-tb" data-act="brake">BRAKE</div>
  <div class="ns-tb" data-act="toss">TOSS</div>
  <div class="ns-tb" data-act="jump">JUMP</div>
</div>
<div class="ns-rushpad">
  <div class="ns-rb" data-lane="-1">A</div>
  <div class="ns-rb" data-lane="0">W</div>
  <div class="ns-rb" data-lane="1">D</div>
</div>
<div class="ns-screen"><div class="ns-panel"></div></div>
`;

  /* ====================================================================== */
  /*  The game                                                               */
  /* ====================================================================== */

  class NightShift {
    constructor(root, opts) {
      opts = opts || {};
      this.root = root;
      this.canvas = root.querySelector(".ns-canvas");
      this.ctx = this.canvas.getContext("2d");
      this.screenEl = root.querySelector(".ns-screen");
      this.panel = root.querySelector(".ns-panel");
      this.toastEl = root.querySelector(".ns-toast");
      this.sfx = new Sfx();
      this.prog = load(KEY_PROG, { unlocked: 0, stars: {} });
      this.best = load(KEY_BEST, { score: 0 });
      this.camp = null;
      this.world = null;
      this.mode = "title"; // title | brief | play | pause | result | shop | fail | final
      this.kind = "leg"; // "leg" (the campaign) | "rush" (Grapple Rush, the 3D prototype set)
      this.rush = null; // { index, level, world, view } while kind === "rush"
      this.rushProg = load(KEY_RUSH, { best: {} });
      this.startLeg = 0;
      this.alive = true;
      this.keys = {};
      this.touch = { left: false, right: false, brake: false };
      this.mouse = { x: 0, y: 0, rmb: false, inside: false };
      this.cam = { x: 0, y: 0, shake: 0 };
      this.fx = [];
      this.flying = [];
      this.acc = 0;
      this.last = 0;
      this.runPhase = 0;
      this.dpr = 1;
      this.s = 1;
      this.vw = MIN_W;
      this.vh = MIN_H;
      this.hurtFlash = 0;
      this.hintShown = {};
      this.toastT = 0;
      this.layers = null;
      this.paletteIndex = -1;
      this.dead = false;
      this.frameCount = 0;

      this.bind();
      this.resize();
      this.updateMuteChip();
      if (opts.rush && hasRush) {
        this.startRush(clamp((opts.rush | 0) - 1, 0, Rush.count() - 1), { direct: true });
      } else if (opts.leg) {
        this.startCampaign(clamp((opts.leg | 0) - 1, 0, Levels.count() - 1), { upgrades: opts.upgrades, direct: true });
      } else {
        this.showTitle();
      }
      this.raf = requestAnimationFrame((t) => this.loop(t));
    }

    /* ---------- wiring ---------- */

    bind() {
      this.onKeyDown = (e) => this.keyDown(e);
      this.onKeyUp = (e) => this.keyUp(e);
      this.onResize = () => this.resize();
      this.onBlur = () => {
        this.keys = {};
        this.touch.left = this.touch.right = this.touch.brake = false;
        if (this.mode === "play") this.pause();
      };
      window.addEventListener("keydown", this.onKeyDown);
      window.addEventListener("keyup", this.onKeyUp);
      window.addEventListener("resize", this.onResize);
      window.addEventListener("blur", this.onBlur);

      const c = this.canvas;
      c.addEventListener("contextmenu", (e) => e.preventDefault());
      c.addEventListener("pointermove", (e) => this.pointerMove(e));
      c.addEventListener("pointerdown", (e) => this.pointerDown(e));
      c.addEventListener("pointerup", (e) => this.pointerUp(e));
      c.addEventListener("pointercancel", (e) => this.pointerUp(e));
      c.addEventListener("pointerleave", () => (this.mouse.inside = false));

      // Chips + panel buttons.
      this.root.addEventListener("click", (e) => {
        const b = e.target.closest("[data-act],[data-do]");
        if (!b || b.classList.contains("ns-tb")) return;
        this.sfx.ensure();
        if (b.dataset.act) this.chip(b.dataset.act);
        else if (b.dataset.do) this.panelDo(b.dataset.do, b.dataset.arg);
      });
      // Grapple Rush lane pad (touch / mouse): one tap = one key press.
      this.root.querySelectorAll(".ns-rb").forEach((el) => {
        el.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.pointerType === "touch") this.root.classList.add("ns-touchmode");
          this.sfx.ensure();
          el.classList.add("down");
          this.rushPress(+el.dataset.lane);
        });
        const up = () => el.classList.remove("down");
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
        el.addEventListener("pointerleave", up);
      });
      // Touch buttons (hold semantics).
      this.root.querySelectorAll(".ns-tb").forEach((el) => {
        const act = el.dataset.act;
        const down = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.root.classList.add("ns-touchmode");
          this.sfx.ensure();
          el.classList.add("down");
          el.setPointerCapture && el.setPointerCapture(e.pointerId);
          if (act === "left") this.touch.left = true;
          else if (act === "right") this.touch.right = true;
          else if (act === "brake") this.touch.brake = true;
          else if (act === "jump") {
            this.jumpTouch = true;
            this.doJump(true);
          } else if (act === "toss") this.doToss();
        };
        const up = (e) => {
          e.preventDefault();
          el.classList.remove("down");
          if (act === "left") this.touch.left = false;
          else if (act === "right") this.touch.right = false;
          else if (act === "brake") this.touch.brake = false;
          else if (act === "jump") {
            this.jumpTouch = false;
            this.doJump(false);
          }
        };
        el.addEventListener("pointerdown", down);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
      });
    }

    destroy() {
      this.dead = true;
      cancelAnimationFrame(this.raf);
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("resize", this.onResize);
      window.removeEventListener("blur", this.onBlur);
      if (this.sfx.ctx) {
        try {
          this.sfx.ctx.close();
        } catch (e) {}
      }
    }

    resize() {
      const cw = this.root.clientWidth || window.innerWidth;
      const ch = this.root.clientHeight || window.innerHeight;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = Math.round(cw * this.dpr);
      this.canvas.height = Math.round(ch * this.dpr);
      // A portrait phone gets a narrower field of view so the courier isn't a speck.
      const portrait = cw / ch < 0.8;
      this.portrait = portrait;
      this.root.classList.toggle("ns-portrait", portrait);
      this.s = Math.min(cw / (portrait ? 640 : MIN_W), ch / MIN_H);
      this.vw = cw / this.s;
      this.vh = ch / this.s;
      this.cssW = cw;
      this.cssH = ch;
    }

    /* ---------- input ---------- */

    keyDown(e) {
      if (this.dead) return;
      const k = e.key;
      if (this.mode !== "play") {
        if (k === "Enter" || k === " ") {
          const b = this.panel.querySelector("[data-primary]:not([disabled])");
          if (b) {
            e.preventDefault();
            b.click();
          }
        } else if ((k === "Escape" || k === "p" || k === "P") && this.mode === "pause") {
          this.resume();
        }
        return;
      }
      this.sfx.ensure();
      if (this.kind === "rush") {
        const lane = k === "a" || k === "A" || k === "ArrowLeft" ? -1 : k === "w" || k === "W" || k === "ArrowUp" ? 0 : k === "d" || k === "D" || k === "ArrowRight" ? 1 : null;
        if (lane !== null) {
          e.preventDefault();
          if (!e.repeat) this.rushPress(lane);
        } else if (k === "Escape" || k === "p" || k === "P") this.pause();
        else if (k === "r" || k === "R") this.beginRush();
        return;
      }
      if (k === " " || k === "ArrowUp" || k === "w" || k === "W") {
        e.preventDefault();
        if (!e.repeat && !this.keys.jump) {
          this.keys.jump = true;
          this.doJump(true);
        }
      } else if (k === "ArrowLeft" || k === "a" || k === "A") {
        e.preventDefault();
        this.keys.left = true;
      } else if (k === "ArrowRight" || k === "d" || k === "D") {
        e.preventDefault();
        this.keys.right = true;
      } else if (k === "Shift" || k === "ArrowDown" || k === "s" || k === "S") {
        e.preventDefault();
        this.keys.brake = true;
      } else if (k === "e" || k === "E" || k === "f" || k === "F") {
        if (!e.repeat) this.doToss();
      } else if (k === "q" || k === "Q") {
        if (!e.repeat && !this.keys.grap) {
          this.keys.grap = true;
          this.world.pressGrappleAuto();
        }
      } else if (k === "Escape" || k === "p" || k === "P") {
        this.pause();
      } else if (k === "r" || k === "R") {
        // quick restart of the leg
        this.beginLeg();
      }
    }
    keyUp(e) {
      const k = e.key;
      if (this.kind === "rush") return;
      if (k === " " || k === "ArrowUp" || k === "w" || k === "W") {
        this.keys.jump = false;
        this.doJump(false);
      } else if (k === "ArrowLeft" || k === "a" || k === "A") this.keys.left = false;
      else if (k === "ArrowRight" || k === "d" || k === "D") this.keys.right = false;
      else if (k === "Shift" || k === "ArrowDown" || k === "s" || k === "S") this.keys.brake = false;
      else if (k === "q" || k === "Q") {
        this.keys.grap = false;
        if (this.world && this.mode === "play") this.world.releaseGrapple();
      }
    }

    doJump(down) {
      if (this.mode !== "play" || !this.world) return;
      if (down) this.world.pressJump();
      else this.world.releaseJump();
    }
    doToss() {
      if (this.mode !== "play" || !this.world) return;
      this.world.pressToss();
    }

    toWorld(e) {
      const r = this.canvas.getBoundingClientRect();
      return {
        x: this.cam.x + (e.clientX - r.left) / this.s,
        y: this.cam.y + (e.clientY - r.top) / this.s,
        sx: (e.clientX - r.left) / this.s,
        sy: (e.clientY - r.top) / this.s,
      };
    }
    pointerMove(e) {
      const w = this.toWorld(e);
      this.mouse.x = w.sx;
      this.mouse.y = w.sy;
      this.mouse.inside = true;
      if (e.pointerType === "touch") this.root.classList.add("ns-touchmode");
    }
    pointerDown(e) {
      this.sfx.ensure();
      if (this.mode !== "play" || !this.world) return;
      const w = this.toWorld(e);
      this.mouse.x = w.sx;
      this.mouse.y = w.sy;
      this.mouse.inside = true;
      if (e.pointerType === "touch") this.root.classList.add("ns-touchmode");
      if (e.button === 2) {
        this.mouse.rmb = true;
        return;
      }
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.canvas.setPointerCapture && this.canvas.setPointerCapture(e.pointerId);
      this.grapPointer = e.pointerId;
      this.world.pressGrapple(w.x, w.y, e.pointerType === "touch" ? 240 : undefined);
    }
    pointerUp(e) {
      if (e.button === 2) {
        this.mouse.rmb = false;
        return;
      }
      if (this.grapPointer === e.pointerId) {
        this.grapPointer = null;
        if (this.world && this.mode === "play") this.world.releaseGrapple();
      }
    }

    chip(act) {
      if (act === "menu") {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      } else if (act === "pause") {
        if (this.mode === "play") this.pause();
        else if (this.mode === "pause") this.resume();
      } else if (act === "mute") {
        this.sfx.ensure();
        this.sfx.setMuted(!this.sfx.muted);
        this.updateMuteChip();
      }
    }
    updateMuteChip() {
      const b = this.root.querySelector('[data-act="mute"]');
      if (b) b.innerHTML = this.sfx.muted ? "&#9835;&#x2715;" : "&#9835;";
    }

    pause() {
      if (this.mode !== "play") return;
      this.mode = "pause";
      this.keys = {};
      this.screen(`<h2>Paused</h2><p class="ns-sub">Take a breath. The parcels will keep.</p>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="resume">Resume</button>
        <button class="ns-btn alt" data-do="restart">Restart leg</button>
        <button class="ns-btn alt" data-do="quit">Quit to title</button></div>` + (this.kind === "rush" ? this.rushControlsHtml() : this.controlsHtml()));
    }
    resume() {
      if (this.mode !== "pause") return;
      this.mode = "play";
      this.hideScreen();
    }

    /* ---------- screens ---------- */

    screen(html) {
      this.panel.innerHTML = html;
      this.screenEl.classList.add("on");
      this.panel.scrollTop = 0;
      const live = this.mode === "play" || this.mode === "pause";
      this.root.querySelector(".ns-hud").style.visibility = live ? "visible" : "hidden";
      this.root.querySelector(".ns-rushpad").style.visibility = live ? "visible" : "hidden";
    }
    hideScreen() {
      this.screenEl.classList.remove("on");
      this.root.querySelector(".ns-hud").style.visibility = "visible";
      this.root.querySelector(".ns-rushpad").style.visibility = "visible";
    }

    controlsHtml() {
      return `<div class="ns-keys">
        <b>A / D · ← →</b><span>Run and steer in the air</span>
        <b>Space</b><span>Jump · again in the air for a double jump</span>
        <b>Mouse + LMB</b><span>Aim and fire the tether at a ring. <i>Hold</i> to swing, release to launch. <i>Tap</i> (or Space mid-swing) to reel in</span>
        <b>Shift · RMB</b><span>Air-brake in the air · slide on the ground</span>
        <b>E · F</b><span>Toss a parcel into a drop chute (drive-bys pay more)</span>
        <b>Q</b><span>Keyboard grapple at the best ring ahead</span>
      </div>`;
    }

    showTitle() {
      this.mode = "title";
      this.kind = "leg";
      this.rush = null;
      this.root.classList.remove("ns-rushmode");
      this.world = null;
      const unlocked = clamp(this.prog.unlocked, 0, Levels.count() - 1);
      let legs = "";
      for (let i = 0; i < Levels.count(); i++) {
        const st = this.prog.stars[i] || 0;
        legs += `<button data-do="leg" data-arg="${i}" ${i > unlocked ? "disabled" : ""}>${i + 1}${st ? " " + "&#9733;".repeat(st) : ""}</button>`;
      }
      this.screen(`
        <div class="ns-logo"><span>OPENGAME GAME JAM #1</span>NIGHT SHIFT<br>COURIER</div>
        <p class="ns-sub" style="margin-top:14px">The city never sleeps, and neither do its parcels. Run, grapple and drop packages across five legs of rooftops, without scuffing the cargo.</p>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="start">Start the shift</button></div>
        <div class="ns-best">Practice a leg (no upgrades)</div>
        <div class="ns-legs">${legs}</div>
        ${this.rushTitleHtml()}
        ${this.controlsHtml()}
        <div class="ns-best">${this.best.score ? "Best shift: $" + this.best.score : "No shifts on record yet"}</div>
        <div class="ns-row"><button class="ns-btn alt" data-do="exit">&#9666; Fantasia menu</button></div>`);
    }

    startCampaign(leg, o) {
      o = o || {};
      this.startLeg = leg;
      this.camp = new Campaign({ leg, upgrades: o.upgrades });
      this.practice = leg > 0 && !o.direct ? true : false;
      if (o.direct) this.beginLeg();
      else this.showBrief();
    }

    showBrief() {
      this.mode = "brief";
      const L = Levels.build(this.camp.leg);
      const kinds = {};
      L.cargo.forEach((k) => (kinds[k] = (kinds[k] || 0) + 1));
      const cargoLine = Object.keys(kinds)
        .map((k) => `${kinds[k]}&times; ${CARGO[k].name}`)
        .join(", ");
      const notes = {
        standard: "Plain parcels. No tricks.",
        heavy: "Heavy: your swings sag lower and updrafts barely lift you.",
        light: "Light: you float, and updrafts carry you high. Crosswinds shove you hard.",
        fragile: "Fragile: wall bumps and hard landings do almost double damage.",
      };
      const noteSet = Array.from(new Set(L.cargo)).map((k) => notes[k]).join(" ");
      const ups = Object.keys(UPGRADES).filter((k) => this.camp.upgrades[k]).map((k) => UPGRADES[k].name);
      this.screen(`
        <div class="ns-best">LEG ${this.camp.leg + 1} OF ${Levels.count()}</div>
        <h2>${esc(L.title)}</h2>
        <p class="ns-sub">${esc(L.subtitle)}</p>
        <p class="ns-sub"><b style="color:#ffe08a">Cargo:</b> ${cargoLine}<br>${esc(noteSet)}<br><b style="color:#ffe08a">Par:</b> ${fmtTime(L.par)}${ups.length ? "<br><b style=\"color:#7dffb0\">Kit:</b> " + esc(ups.join(" · ")) : ""}</p>
        ${this.camp.leg === 0 ? this.controlsHtml() : ""}
        <div class="ns-row"><button class="ns-btn" data-primary data-do="go">Clock in</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    showResult(result) {
      this.mode = "result";
      const last = this.camp.finished;
      const stars = [1, 2, 3].map((i) => `<span class="${i <= result.stars ? "" : "off"}">&#9733;</span>`).join("");
      const L = this.world.level;
      this.screen(`
        <h2>${esc(L.title)}: delivered</h2>
        <div class="ns-stars">${stars}</div>
        <table class="ns-tbl">
          <tr><td>Parcels delivered (${result.delivered}/${result.total})</td><td>$${result.tips}</td></tr>
          <tr><td>Time ${fmtTime(result.time)} (par ${fmtTime(result.par)})</td><td>+$${result.timeBonus}</td></tr>
          <tr><td>Cargo condition ${Math.round(result.integrity)}%</td><td>+$${result.integrityBonus}</td></tr>
          <tr class="tot"><td>Tips this leg</td><td>$${result.total$}</td></tr>
        </table>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="${last ? "final" : "shop"}">${last ? "Clock out" : "To the waystation"}</button></div>`);
    }

    showShop() {
      this.mode = "shop";
      const icons = { harness: "&#129466;", coil: "&#129693;", reel: "&#9889;" };
      const cards = Object.keys(UPGRADES)
        .map((id) => {
          const u = UPGRADES[id];
          const own = this.camp.upgrades[id];
          const afford = this.camp.cash >= u.cost;
          return `<div class="ns-card ${own ? "own" : ""}"><div class="ic">${icons[id] || "&#9881;"}</div>
            <div class="tx"><b>${esc(u.name)}</b>${esc(u.desc)}</div>
            ${own ? '<span style="color:#7dffb0;font-weight:800">OWNED</span>' : `<button class="ns-btn" data-do="buy" data-arg="${id}" ${afford ? "" : "disabled"}>$${u.cost}</button>`}</div>`;
        })
        .join("");
      this.screen(`
        <div class="ns-best">WAYSTATION &middot; before leg ${this.camp.leg + 1}</div>
        <h2>Gear up</h2>
        <div class="ns-cash">$${this.camp.cash}</div>
        <div class="ns-up">${cards}</div>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="next">On to leg ${this.camp.leg + 1}</button></div>`);
    }

    showFail() {
      this.mode = "fail";
      const why = { landing: "slammed into the roof too hard", wall: "smashed into a wall", ceiling: "cracked it on a beam", water: "went for a swim" }[this.world.d.failReason] || "took too much damage";
      this.screen(`
        <h2>Cargo destroyed</h2>
        <p class="ns-sub">The parcels ${why}. The customer is not pleased.</p>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="retry">Try the leg again</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    showFinal() {
      this.mode = "final";
      const c = this.camp;
      let newBest = false;
      if (this.startLeg === 0 && c.score > (this.best.score || 0)) {
        this.best = { score: c.score };
        save(KEY_BEST, this.best);
        newBest = true;
      }
      const stars = c.history.reduce((n, h) => n + h.result.stars, 0);
      this.screen(`
        <div class="ns-logo" style="font-size:34px"><span>SHIFT COMPLETE</span>The spire is reached</div>
        <div class="ns-cash" style="font-size:32px;margin:14px 0 4px">$${c.score}</div>
        <p class="ns-sub">${newBest ? "&#9733; New best shift! " : ""}${stars} of ${c.history.length * 3} stars${this.startLeg > 0 ? " (practice runs don't set the record)" : ""}.<br>Best: $${this.best.score || 0}</p>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="start">Start a new shift</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    panelDo(what, arg) {
      this.sfx.play("ui");
      switch (what) {
        case "start": this.startCampaign(0); break;
        case "leg": this.startCampaign(+arg); break;
        case "go": this.beginLeg(); break;
        case "resume": this.resume(); break;
        case "restart": this.kind === "rush" ? this.beginRush() : this.beginLeg(); break;
        case "retry": this.kind === "rush" ? this.beginRush() : this.beginLeg(); break;
        case "quit": this.showTitle(); break;
        case "exit": if (typeof window.returnToMenu === "function") window.returnToMenu(); break;
        case "shop": this.showShop(); break;
        case "final": this.showFinal(); break;
        case "buy":
          if (this.camp.buy(arg)) {
            this.sfx.play("buy");
            this.showShop();
          }
          break;
        case "next": this.showBrief(); break;
        case "rush": this.startRush(+arg); break;
        case "rushgo": this.beginRush(); break;
        default: break;
      }
    }

/* ====================================================================== */
    /*  Grapple Rush (prototype 3D set)                                        */
    /* ====================================================================== */

    rushControlsHtml() {
      return `<div class="ns-keys">
        <b><span class="ns-kbd">A</span></b><span>Ring on your <i>left</i></span>
        <b><span class="ns-kbd">W</span></b><span>Ring <i>in line</i> with you</span>
        <b><span class="ns-kbd">D</span></b><span>Ring on your <i>right</i></span>
        <b>The shrinking ring</b><span>Time left. Hit the key before it closes on the ring; later = a better rating.</span>
        <b>Wrong key · too slow</b><span>You crash into a building.</span>
      </div>`;
    }

    rushTitleHtml() {
      if (!hasRush) return "";
      let btns = "";
      for (let i = 0; i < Rush.count(); i++) {
        const b = this.rushProg.best[i];
        btns += `<button data-do="rush" data-arg="${i}" title="${esc(Rush.build(i).title)}">${i + 1}${b ? " " + "&#9733;".repeat(b.stars) : ""}</button>`;
      }
      return `<div class="ns-best" style="margin-top:12px">Prototype &middot; <b style="color:#ffe08a">Grapple Rush</b> (3D): swing on every ring, keys A / W / D</div>
        <div class="ns-legs">${btns}</div>`;
    }

    startRush(index, o) {
      o = o || {};
      const level = Rush.build(index);
      this.kind = "rush";
      this.rush = { index, level, world: null, view: new RushView(), best: this.rushProg.best[index] || null };
      this.world = null;
      this.root.classList.add("ns-rushmode");
      if (o.direct) this.beginRush();
      else this.showRushBrief();
    }

    showRushBrief() {
      this.mode = "brief";
      const R = this.rush;
      const L = R.level;
      this.screen(`
        <div class="ns-best">GRAPPLE RUSH &middot; PROTOTYPE &middot; ${R.index + 1} OF ${Rush.count()}</div>
        <h2>${esc(L.title)}</h2>
        <p class="ns-sub">${esc(L.subtitle)}</p>
        <p class="ns-sub"><b style="color:#ffe08a">Rings:</b> ${L.rings} &nbsp; <b style="color:#ffe08a">Par:</b> ${fmtTime(L.par)}${R.best ? " &nbsp; <b style=\"color:#7dffb0\">Best:</b> " + R.best.score : ""}</p>
        ${this.rushControlsHtml()}
        <div class="ns-row"><button class="ns-btn" data-primary data-do="rushgo">Clock in</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    beginRush() {
      const R = this.rush;
      if (!R) return;
      R.world = new Rush.RushWorld(R.level);
      R.view = new RushView();
      R.view.reset(R.world);
      R.best = this.rushProg.best[R.index] || null;
      this.kind = "rush";
      this.mode = "play";
      this.acc = 0;
      this.keys = {};
      this.rushHudLast = {};
      this.root.classList.add("ns-rushmode");
      this.root.querySelector(".ns-legname").textContent = "Grapple Rush " + (R.index + 1) + " · " + R.level.title;
      this.hideScreen();
      this.toast(this.isTouch() ? "Tap A / W / D when the key appears on a ring" : "A = ring on your left · W = in line · D = on your right", 4);
      this.last = performance.now();
    }

    rushPress(lane) {
      const R = this.rush;
      if (this.kind !== "rush" || this.mode !== "play" || !R || !R.world) return;
      R.world.press(lane);
    }

    rushFrame(dt) {
      const R = this.rush;
      const w = R.world;
      if (w && this.mode === "play") {
        this.acc += dt;
        let n = 0;
        while (this.acc >= STEP && n < 6) {
          this.rushTick();
          this.acc -= STEP;
          n++;
        }
        if (n === 6) this.acc = 0;
      }
      this.updateToast(dt);
      if (!w) return;
      R.view.update(dt, w);
      const ctx = this.ctx;
      ctx.setTransform(this.dpr * this.s, 0, 0, this.dpr * this.s, 0, 0);
      const pal = PALETTES[R.level.palette % PALETTES.length];
      R.view.draw(ctx, w, this.vw, this.vh, pal);
      this.rushHud();
    }

    /** One 1/60 s of Grapple Rush logic (also what headless tests drive). */
    rushTick() {
      const R = this.rush;
      const w = R.world;
      w.step(STEP);
      for (const e of w.drainEvents()) this.rushEvent(e);
      const ph = w.d.phase;
      if (ph === "won" && this.mode === "play") this.rushWon();
      else if (ph === "failed" && this.mode === "play") this.rushFailed();
    }

    rushEvent(e) {
      const R = this.rush;
      R.view.event(e);
      switch (e.t) {
        case "spawn": break;
        case "prompt": this.sfx.play("rushPrompt"); break;
        case "hit": this.sfx.play("rushHit", e.rating === "perfect" ? 2 : e.rating === "good" ? 1 : 0); break;
        case "swing": this.sfx.play("grapple"); break;
        case "arc": this.sfx.play("reel"); break;
        case "release": this.sfx.play("release"); break;
        case "wrong": this.sfx.play("whiff"); break;
        case "miss": this.sfx.play("whiff"); break;
        case "crash": this.sfx.play("rushCrash"); this.sfx.play("glass"); break;
        default: break;
      }
    }

    rushWon() {
      const R = this.rush;
      const res = R.world.d.result;
      this.mode = "result-wait";
      this.sfx.play("win");
      const prev = this.rushProg.best[R.index];
      const best = { score: Math.max(prev ? prev.score : 0, res.score), stars: Math.max(prev ? prev.stars : 0, res.stars) };
      res.newBest = !prev || res.score > prev.score;
      this.rushProg.best[R.index] = best;
      save(KEY_RUSH, this.rushProg);
      setTimeout(() => {
        if (this.dead || this.mode !== "result-wait") return;
        this.showRushResult(res);
      }, 700);
    }

    rushFailed() {
      this.mode = "fail-wait";
      this.sfx.play("fail");
      setTimeout(() => {
        if (this.dead || this.mode !== "fail-wait") return;
        this.showRushFail();
      }, 150);
    }

    showRushResult(res) {
      this.mode = "result";
      const R = this.rush;
      const stars = [1, 2, 3].map((i) => `<span class="${i <= res.stars ? "" : "off"}">&#9733;</span>`).join("");
      const next = R.index + 1 < Rush.count();
      this.screen(`
        <h2>${esc(R.level.title)}: through</h2>
        <div class="ns-stars">${stars}</div>
        <table class="ns-tbl">
          <tr><td>PERFECT</td><td>${res.perfect}</td></tr>
          <tr><td>GOOD</td><td>${res.good}</td></tr>
          <tr><td>OK</td><td>${res.ok}</td></tr>
          <tr><td>Best streak</td><td>${res.bestStreak}</td></tr>
          <tr><td>Time ${fmtTime(res.time)} (par ${fmtTime(res.par)})</td><td></td></tr>
          <tr class="tot"><td>Score${res.newBest ? " &#9733; new best" : ""}</td><td>${res.score}</td></tr>
        </table>
        <div class="ns-row">${next ? '<button class="ns-btn" data-primary data-do="rush" data-arg="' + (R.index + 1) + '">Next: ' + esc(Rush.build(R.index + 1).title) + "</button>" : ""}
        <button class="ns-btn ${next ? "alt" : ""}" ${next ? "" : "data-primary"} data-do="retry">Again</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    showRushFail() {
      this.mode = "fail";
      const R = this.rush;
      const d = R.world.d;
      const why = d.failReason === "wrong" ? "Wrong key: the tether went somewhere else and so did he." : "Too slow: the ring went past and so did the street.";
      this.screen(`
        <h2>Splat</h2>
        <p class="ns-sub">${why}<br>${d.idx} of ${R.level.rings} rings cleared &middot; score ${d.score}</p>
        <div class="ns-row"><button class="ns-btn" data-primary data-do="retry">Try again</button>
        <button class="ns-btn alt" data-do="quit">Title</button></div>`);
    }

    rushHud() {
      const R = this.rush;
      const d = R.world.d;
      const last = this.rushHudLast || (this.rushHudLast = {});
      const n = Math.min(d.idx + (d.ring ? 1 : 0), R.level.rings);
      const tm = "Ring " + n + " / " + R.level.rings;
      if (last.tm !== tm) {
        this.root.querySelector(".ns-time").textContent = tm;
        last.tm = tm;
      }
      const sc = String(d.score);
      if (last.sc !== sc) {
        this.root.querySelector(".ns-tips").textContent = sc;
        last.sc = sc;
      }
    }

        /* ---------- a leg ---------- */

    beginLeg() {
      this.world = this.camp.newWorld();
      const L = this.world.level;
      this.mode = "play";
      this.fx = [];
      this.flying = [];
      this.hintShown = {};
      this.hurtFlash = 0;
      this.toastT = 0;
      this.acc = 0;
      this.keys = {};
      this.touch.left = this.touch.right = this.touch.brake = false;
      this.cam.x = L.start.x - this.vw * 0.3;
      this.cam.y = L.start.y - this.vh * 0.62;
      this.buildLayers(this.camp.leg);
      this.root.querySelector(".ns-legname").textContent = "Leg " + (this.camp.leg + 1) + " · " + L.title;
      this.hideScreen();
      this.toast(L.hints && L.hints[0] ? this.hintText(L.hints[0]) : "", 3.5);
      this.last = performance.now();
    }

    toast(text, secs, warn) {
      if (!text) return;
      this.toastEl.textContent = text;
      this.toastEl.classList.toggle("warn", !!warn);
      this.toastEl.classList.add("on");
      this.toastT = secs || 2.5;
    }

    /* ---------- main loop ---------- */

    loop(now) {
      if (this.dead) return;
      this.raf = requestAnimationFrame((t) => this.loop(t));
      const dt = Math.min(0.1, Math.max(0, (now - (this.last || now)) / 1000));
      this.last = now;
      this.frame(dt);
    }

    frame(dt) {
      this.frameCount++;
      if (this.kind === "rush" && this.rush) return this.rushFrame(dt);
      if (this.world && this.mode === "play") {
        this.acc += dt;
        let n = 0;
        while (this.acc >= STEP && n < 6) {
          this.tick();
          this.acc -= STEP;
          n++;
        }
        if (n === 6) this.acc = 0;
      }
      this.updateFx(dt);
      this.updateCamera(dt);
      this.render(dt);
      this.updateHud(dt);
    }

    /** One 1/60 s of game logic. Exposed so headless tests can drive it. */
    tick() {
      const w = this.world;
      const k = this.keys;
      const t = this.touch;
      w.setInput({
        left: k.left || t.left,
        right: k.right || t.right,
        brake: k.brake || t.brake || this.mouse.rmb,
        jumpHeld: !!k.jump || (this.jumpTouch === true),
      });
      if (this.mouse.inside) {
        w.aim(this.cam.x + this.mouse.x, this.cam.y + this.mouse.y);
      } else {
        const p = w.d.p;
        w.aim(p.x + p.face * 220, p.y - 160);
      }
      w.step(STEP);
      this.handleEvents(w.drainEvents());
      this.checkHints();
      const d = w.d;
      if (d.phase === "won" && this.mode === "play") this.onWin();
      else if (d.phase === "failed" && this.mode === "play") this.onFail();
    }

    isTouch() {
      return this.root.classList.contains("ns-touchmode") || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    }
    hintText(h) {
      return this.isTouch() ? h.touch || h.text : h.text;
    }

    checkHints() {
      const L = this.world.level;
      const px = this.world.d.p.x;
      for (let i = 1; i < L.hints.length; i++) {
        const h = L.hints[i];
        if (!this.hintShown[i] && px > h.x) {
          this.hintShown[i] = true;
          this.toast(this.hintText(h), 5);
        }
      }
    }

    onWin() {
      const res = this.world.d.result;
      this.mode = "result-wait";
      this.sfx.play("win");
      const li = this.world.levelIndex;
      this.camp.complete(res);
      const prog = this.prog;
      prog.unlocked = this.camp.finished ? Levels.count() - 1 : Math.max(prog.unlocked, Math.min(Levels.count() - 1, li + 1));
      prog.stars[li] = Math.max(prog.stars[li] || 0, res.stars);
      save(KEY_PROG, prog);
      setTimeout(() => {
        if (this.dead || this.mode !== "result-wait") return;
        this.showResult(res);
      }, 1100);
    }
    onFail() {
      this.mode = "fail-wait";
      this.sfx.play("fail");
      setTimeout(() => {
        if (this.dead || this.mode !== "fail-wait") return;
        this.showFail();
      }, 900);
    }

    /* ---------- events -> sound, particles, toasts ---------- */

    handleEvents(evs) {
      const w = this.world;
      const p = w.d.p;
      for (const e of evs) {
        switch (e.t) {
          case "jump":
            this.sfx.play("jump");
            this.dust(p.x, p.y, 5, 0.6);
            break;
          case "airjump":
            this.sfx.play("airjump");
            this.ring(e.x, e.y - 4, "#bfe6ff");
            break;
          case "land":
            if (e.impact > 140) {
              this.sfx.play("land", e.impact);
              this.dust(e.x, e.y, Math.min(14, 3 + e.impact / 90), clamp(e.impact / 500, 0.4, 1.4));
            }
            break;
          case "hurt":
            this.sfx.play("hurt");
            this.hurtFlash = 1;
            this.cam.shake = Math.min(14, this.cam.shake + 4 + e.amount * 0.5);
            this.floatText(p.x, p.y - 50, "-" + Math.round(e.amount) + "%", "#ff7a7a");
            if (e.why === "wall") this.sparks(p.x, p.y - 18, 10, "#ffd27a");
            if (e.integrity < 30) this.toast("Cargo critical!", 1.6, true);
            break;
          case "glass":
            this.sfx.play("glass");
            this.cam.shake = Math.min(14, this.cam.shake + 7);
            for (let i = 0; i < 28; i++) {
              this.fx.push({
                k: "shard", x: e.x + (Math.random() - 0.5) * 90, y: e.y, vx: (Math.random() - 0.5) * 260, vy: -Math.random() * 200,
                g: 1100, life: 1.1, max: 1.1, size: 3 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, color: "#9fefff",
              });
            }
            this.toast("The skylight shattered! Air-brake or soft-land next time.", 2.5, true);
            break;
          case "grapple":
            this.sfx.play("grapple");
            break;
          case "whiff":
            this.sfx.play("whiff");
            break;
          case "reel":
            this.sfx.play("reel");
            break;
          case "release":
            if (e.speed > 260) this.sfx.play("release");
            break;
          case "kinetic":
            this.sfx.play("kinetic");
            this.ring(p.x, p.y - 18, "#ffe08a");
            this.sparks(p.x, p.y - 18, 22, "#ffe08a");
            this.toast("KINETIC BURST!", 1.6);
            break;
          case "toss": {
            this.sfx.play("toss");
            const c = w.level.chutes[e.ci];
            this.flying.push({ x0: p.x, y0: p.y - 22, x1: c.x, y1: c.y - 34, t: 0, color: (CARGO[e.kind] || CARGO.standard).color, amount: e.amount, drive: e.drive, combo: e.combo });
            break;
          }
          case "tossMiss":
            this.sfx.play("tossMiss");
            this.toast("No chute in range", 1.1);
            break;
          case "tossNone":
            this.toast("No parcels left to toss", 1.1);
            break;
          case "checkpoint":
            this.sfx.play("checkpoint");
            this.toast("Checkpoint", 1.4);
            break;
          case "water":
            this.sfx.play("water");
            this.splash(e.x);
            this.toast("Splash! Back to the last checkpoint (+5 s)", 2.2, true);
            break;
          case "slide":
            this.sfx.play("slide");
            break;
          case "gateClose":
          case "gateOpen":
            this.sfx.play("gate");
            break;
          default:
            break;
        }
      }
    }

    /* ---------- particles ---------- */

    dust(x, y, n, k) {
      for (let i = 0; i < n; i++) {
        this.fx.push({ k: "dust", x: x + (Math.random() - 0.5) * 16, y: y - 1, vx: (Math.random() - 0.5) * 120 * k, vy: -Math.random() * 60 * k, g: -20, life: 0.5, max: 0.5, size: 2 + Math.random() * 3, color: "#aab8d6" });
      }
    }
    sparks(x, y, n, color) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 80 + Math.random() * 260;
        this.fx.push({ k: "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 600, life: 0.5, max: 0.5, size: 2, color });
      }
    }
    ring(x, y, color) {
      this.fx.push({ k: "ring", x, y, vx: 0, vy: 0, g: 0, life: 0.35, max: 0.35, size: 8, color });
    }
    splash(x) {
      for (let i = 0; i < 22; i++) {
        this.fx.push({ k: "spark", x: x + (Math.random() - 0.5) * 20, y: 780, vx: (Math.random() - 0.5) * 220, vy: -200 - Math.random() * 380, g: 1400, life: 0.9, max: 0.9, size: 3, color: "#bfe6ff" });
      }
    }
    floatText(x, y, text, color) {
      this.fx.push({ k: "text", x, y, vx: 0, vy: -50, g: 0, life: 1.2, max: 1.2, size: 18, color, text });
    }

    updateFx(dt) {
      const f = this.fx;
      for (let i = f.length - 1; i >= 0; i--) {
        const q = f[i];
        q.life -= dt;
        if (q.life <= 0) {
          f.splice(i, 1);
          continue;
        }
        q.vy += q.g * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        if (q.rot !== undefined) q.rot += q.vr * dt;
      }
      if (f.length > 500) f.splice(0, f.length - 500);
      for (let i = this.flying.length - 1; i >= 0; i--) {
        const fl = this.flying[i];
        fl.t += dt / 0.5;
        if (fl.t >= 1) {
          this.flying.splice(i, 1);
          const label = (fl.drive ? "DRIVE-BY " : "") + "+$" + fl.amount;
          this.floatText(fl.x1, fl.y1 - 10, label, fl.drive ? "#ffe08a" : "#7dffb0");
          if (fl.combo > 1) this.floatText(fl.x1, fl.y1 - 34, "combo x" + fl.combo, "#9fd4ff");
          this.sparks(fl.x1, fl.y1, 14, "#ffe08a");
        }
      }
      if (this.cam.shake > 0) this.cam.shake = Math.max(0, this.cam.shake - dt * 30);
      if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
      this.updateToast(dt);
    }
    updateToast(dt) {
      if (this.toastT > 0) {
        this.toastT -= dt;
        if (this.toastT <= 0) this.toastEl.classList.remove("on");
      }
    }

    updateCamera(dt) {
      const w = this.world;
      if (!w) {
        this.cam.x += dt * 40;
        this.cam.y = 0;
        return;
      }
      const p = w.d.p;
      const tx = p.x + clamp(p.vx * 0.32, -170, 220) - this.vw * 0.42;
      // While tethered, frame the courier and the ring together.
      let fy = p.y;
      if (w.d.rope) fy = (p.y + w.anchorPos(w.d.rope.ai).y) / 2 + 20;
      const targetTop = clamp(fy - this.vh * (this.portrait ? 0.64 : 0.58), -320, w.level.killY - this.vh + 130);
      const kx = 1 - Math.exp(-dt * 7);
      const ky = 1 - Math.exp(-dt * 4.5);
      this.cam.x += (tx - this.cam.x) * kx;
      this.cam.y += (targetTop - this.cam.y) * ky;
      if (!isFinite(this.cam.x)) this.cam.x = 0;
    }

    updateHud(dt) {
      const w = this.world;
      if (!w) return;
      const d = w.d;
      const root = this.root;
      if (!this.hud) {
        this.hud = {
          time: root.querySelector(".ns-time"),
          tips: root.querySelector(".ns-tips"),
          bar: root.querySelector(".ns-bar i"),
          pct: root.querySelector(".ns-cargo-pct"),
          name: root.querySelector(".ns-cargo-name"),
          par: root.querySelector(".ns-parcels"),
          last: {},
        };
      }
      const h = this.hud;
      const tm = fmtTime(d.time) + " / " + fmtTime(w.level.par);
      if (h.last.tm !== tm) {
        h.time.innerHTML = fmtTime(d.time) + " <small>/ " + fmtTime(w.level.par) + "</small>";
        h.last.tm = tm;
      }
      const tips = "$" + d.tips;
      if (h.last.tips !== tips) {
        h.tips.textContent = tips;
        h.last.tips = tips;
      }
      const pct = Math.round(d.integrity);
      if (h.last.pct !== pct) {
        h.bar.style.width = pct + "%";
        h.bar.className = pct < 30 ? "low" : pct < 60 ? "mid" : "";
        h.pct.textContent = pct + "%";
        h.last.pct = pct;
      }
      const cg = w.cargo();
      const nm = (CARGO[d.parcels[0]] ? cg.name : "Empty") + "";
      if (h.last.nm !== nm) {
        h.name.textContent = nm;
        h.last.nm = nm;
      }
      const pr = d.parcels.length ? "\u{1F4E6}".repeat(Math.min(6, d.parcels.length)) : "✓";
      if (h.last.pr !== pr) {
        h.par.textContent = pr;
        h.last.pr = pr;
      }
    }

    /* ====================================================================== */
    /*  Rendering                                                              */
    /* ====================================================================== */

    buildLayers(li) {
      if (this.paletteIndex === li && this.layers) return;
      this.paletteIndex = li;
      const pal = PALETTES[li % PALETTES.length];
      const mk = (w, h, draw) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        draw(c.getContext("2d"), w, h);
        return c;
      };
      const W = 1600;
      const skyline = (color, minH, maxH, bw0, bw1, seed, litChance, spires) => (g, w, h) => {
        g.fillStyle = color;
        let x = 0;
        let n = 0;
        while (x < w) {
          let bw = bw0 + hash2(seed, n) * (bw1 - bw0);
          if (x + bw > w - 30) bw = w - x;
          const bh = minH + hash2(seed + 7, n) * (maxH - minH);
          g.fillStyle = color;
          g.fillRect(x, h - bh, bw, bh);
          if (spires && hash2(seed + 3, n) > 0.78) {
            g.fillRect(x + bw / 2 - 2, h - bh - 40, 4, 40);
            g.fillStyle = pal.accent;
            g.fillRect(x + bw / 2 - 2, h - bh - 42, 4, 4);
          }
          for (let wy = h - bh + 12; wy < h - 10; wy += 16) {
            for (let wx = x + 6; wx < x + bw - 8; wx += 12) {
              if (hash2(wx * 0.37 + seed, wy) < litChance) {
                g.fillStyle = hash2(wx, wy * 3) < 0.15 ? pal.accent : pal.lit;
                g.globalAlpha = 0.35 + hash2(wy, wx) * 0.4;
                g.fillRect(wx, wy, 5, 7);
                g.globalAlpha = 1;
              }
            }
          }
          x += bw;
          n++;
        }
      };
      this.layers = [
        mk(W, 380, skyline(pal.far, 90, 300, 60, 130, 11 + li, 0.07, true)),
        mk(W, 440, skyline(pal.mid, 120, 360, 70, 150, 29 + li, 0.1, false)),
        mk(W, 520, skyline(pal.near, 160, 440, 90, 190, 53 + li, 0.14, false)),
      ];
      // Stars once.
      this.stars = [];
      for (let i = 0; i < 90; i++) this.stars.push([hash2(i, 5 + li) * 1600, hash2(i, 9 + li) * 360, 0.5 + hash2(i, 2) * 1.4, hash2(i, 77)]);
    }

    render(dt) {
      const ctx = this.ctx;
      const w = this.world;
      const s = this.s;
      const dpr = this.dpr;
      ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
      const vw = this.vw;
      const vh = this.vh;
      const li = w ? this.camp.leg : 0;
      if (this.paletteIndex < 0) this.buildLayers(0);
      const pal = PALETTES[(w ? this.camp.leg : this.paletteIndex) % PALETTES.length];
      let cx = this.cam.x;
      let cy = this.cam.y;
      if (this.cam.shake > 0.1) {
        cx += (Math.random() - 0.5) * this.cam.shake;
        cy += (Math.random() - 0.5) * this.cam.shake;
      }
      const t = w ? w.d.t : performance.now() / 1000;

      // Sky.
      const g = ctx.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, pal.skyTop);
      g.addColorStop(1, pal.skyBot);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
      for (const st of this.stars) {
        const sx = (((st[0] - cx * 0.02) % 1600) + 1600) % 1600;
        if (sx > vw) continue;
        ctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 1.3 + st[3] * 20));
        ctx.fillStyle = "#fff";
        ctx.fillRect(sx, st[1] * (vh / 420) * 0.8, st[2], st[2]);
      }
      ctx.globalAlpha = 1;
      // Moon.
      const mx = vw * 0.78 - cx * 0.01;
      const my = vh * 0.2 - cy * 0.02;
      const mg = ctx.createRadialGradient(mx, my, 6, mx, my, 120);
      mg.addColorStop(0, "#ffffffee");
      mg.addColorStop(0.18, "#e8f0ffcc");
      mg.addColorStop(0.19, "#cfe0ff44");
      mg.addColorStop(1, "#cfe0ff00");
      ctx.fillStyle = mg;
      ctx.fillRect(mx - 130, my - 130, 260, 260);

      // Parallax skylines.
      const fac = [0.12, 0.26, 0.46];
      const baseY = (760 - cy);
      for (let i = 0; i < 3; i++) {
        const L = this.layers[i];
        const f = fac[i];
        const ox = -(((cx * f) % L.width) + L.width) % L.width;
        const oy = baseY * f + vh * (1 - f) * 0.78 - L.height + 30 + i * 12;
        for (let x = ox; x < vw; x += L.width) ctx.drawImage(L, x, oy);
      }
      // Water.
      this.drawWater(ctx, pal, cx, cy, t, vw, vh);

      if (w) {
        this.drawWorld(ctx, w, pal, cx, cy, t, vw, vh);
        this.drawFx(ctx, cx, cy);
        this.drawAim(ctx, w, cx, cy, t);
        this.drawProgress(ctx, w, vw);
        // Speed lines.
        const p = w.d.p;
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 480) {
          ctx.strokeStyle = "rgba(220,240,255,0.18)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const yy = hash2(i, Math.floor(t * 12)) * vh;
            const xx = hash2(i + 20, Math.floor(t * 12)) * vw;
            const len = 40 + (sp - 480) * 0.2;
            const dx = (p.vx / sp) * len;
            const dy = (p.vy / sp) * len;
            ctx.moveTo(xx, yy);
            ctx.lineTo(xx - dx, yy - dy);
          }
          ctx.stroke();
        }
      }
      if (this.hurtFlash > 0) {
        const hg = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.35, vw / 2, vh / 2, vh * 0.95);
        hg.addColorStop(0, "#ff2a4400");
        hg.addColorStop(1, "rgba(255,42,68," + (0.55 * this.hurtFlash).toFixed(3) + ")");
        ctx.fillStyle = hg;
        ctx.fillRect(0, 0, vw, vh);
      }
      // Vignette.
      const vg = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.5, vw / 2, vh / 2, vh * 1.05);
      vg.addColorStop(0, "#00000000");
      vg.addColorStop(1, "#00000066");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, vw, vh);
    }

    drawWater(ctx, pal, cx, cy, t, vw, vh) {
      const top = 780 - cy;
      if (top > vh + 20) return;
      const g = ctx.createLinearGradient(0, top, 0, top + 260);
      g.addColorStop(0, pal.water);
      g.addColorStop(1, "#02040a");
      ctx.fillStyle = g;
      ctx.fillRect(0, Math.max(0, top), vw, vh);
      ctx.strokeStyle = pal.glow;
      for (let i = 0; i < 9; i++) {
        ctx.globalAlpha = 0.22 - i * 0.02;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const y0 = top + 4 + i * 16;
        for (let x = 0; x <= vw; x += 20) {
          const yy = y0 + Math.sin((x + cx * (0.4 + i * 0.05)) * 0.02 + t * (1.2 + i * 0.2) + i) * (2 + i * 0.6);
          if (x === 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    drawWorld(ctx, w, pal, cx, cy, t, vw, vh) {
      const L = w.level;
      const d = w.d;
      const view0 = cx - 60;
      const view1 = cx + vw + 60;
      const sx = (x) => x - cx;
      const sy = (y) => y - cy;

      // Spire (behind everything on the last roof).
      if (L.spire) this.drawSpire(ctx, L, pal, cx, cy, t);

      // Buildings and structures.
      for (const s of L.solids) {
        if (s.x > view1 || s.x + s.w < view0) continue;
        if (s.bridge) this.drawBridge(ctx, s, pal, cx, cy, t);
        else if (s.beam) this.drawBeam(ctx, s, pal, cx, cy);
        else this.drawBuilding(ctx, s, pal, cx, cy, t, vh);
      }
      for (const o of L.oneways) {
        if (o.x > view1 || o.x + o.w < view0) continue;
        ctx.fillStyle = "#4b5c86";
        ctx.fillRect(sx(o.x), sy(o.y), o.w, 7);
        ctx.fillStyle = pal.accent;
        ctx.fillRect(sx(o.x), sy(o.y), o.w, 2);
        ctx.fillStyle = "#2a3555";
        for (let x = 6; x < o.w; x += 24) ctx.fillRect(sx(o.x) + x, sy(o.y) + 7, 3, 12);
      }
      L.awnings.forEach((a) => {
        if (a.x1 > view1 || a.x2 < view0) return;
        this.drawAwning(ctx, a, pal, cx, cy);
      });
      L.glass.forEach((gl, i) => {
        if (gl.x > view1 || gl.x + gl.w < view0) return;
        this.drawGlass(ctx, gl, d.broken[i], pal, cx, cy, t);
      });
      // Vents and winds sit behind the courier.
      L.vents.forEach((v) => {
        if (v.x > view1 || v.x + v.w < view0) return;
        this.drawVent(ctx, v, pal, cx, cy, t);
      });
      L.winds.forEach((wd) => {
        if (wd.x > view1 || wd.x + wd.w < view0) return;
        this.drawWind(ctx, wd, pal, cx, cy, t);
      });
      L.gates.forEach((gt, i) => {
        if (gt.x > view1 || gt.x + gt.w < view0) return;
        this.drawGate(ctx, gt, d.gateClosed[i], d.t, pal, cx, cy);
      });
      // Checkpoints and chutes.
      L.checkpoints.forEach((c, i) => {
        if (i === 0 || c.x > view1 || c.x < view0) return;
        this.drawLamp(ctx, c, i <= d.cp, pal, cx, cy, t);
      });
      L.chutes.forEach((c, i) => {
        if (c.x > view1 || c.x < view0) return;
        this.drawChute(ctx, c, d.served[i], d.parcels.length > 0, pal, cx, cy, t, w);
      });
      // Anchors + rope.
      this.drawAnchors(ctx, w, pal, cx, cy, t);
      // Courier.
      this.drawCourier(ctx, w, cx, cy, t);
      // Flying parcels.
      for (const fl of this.flying) {
        const k = fl.t;
        const x = lerp(fl.x0, fl.x1, k);
        const y = lerp(fl.y0, fl.y1, k) - Math.sin(k * Math.PI) * 60;
        ctx.save();
        ctx.translate(x - cx, y - cy);
        ctx.rotate(k * 9);
        ctx.fillStyle = fl.color;
        ctx.fillRect(-6, -6, 12, 12);
        ctx.strokeStyle = "#0008";
        ctx.strokeRect(-6, -6, 12, 12);
        ctx.restore();
      }
    }

    drawBuilding(ctx, s, pal, cx, cy, t, vh) {
      const x = s.x - cx;
      const y = s.y - cy;
      if (y > vh + 10) return;
      const h = Math.min(s.h, vh - y + 20);
      const grad = ctx.createLinearGradient(0, y, 0, y + Math.min(h, 500));
      grad.addColorStop(0, pal.faceHi);
      grad.addColorStop(1, pal.face);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, s.w, h);
      // Roof lip.
      ctx.fillStyle = "#0b1226";
      ctx.fillRect(x - 3, y - 1, s.w + 6, 9);
      ctx.fillStyle = pal.glow;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - 3, y - 1, s.w + 6, 2);
      ctx.globalAlpha = 1;
      // Windows.
      const seed = Math.floor(s.x) | 0;
      const x0 = Math.max(0, Math.floor((-x) / 34));
      const x1 = Math.min(Math.floor(s.w / 34) - 1, Math.floor((this.vw - x) / 34));
      const rowTop = 26;
      for (let row = 0; rowTop + row * 46 < h - 8; row++) {
        const wy = y + rowTop + row * 46;
        if (wy > vh) break;
        if (wy < -40) continue;
        for (let col = x0; col <= x1; col++) {
          const wx = x + 10 + col * 34;
          if (wx + 20 > x + s.w - 6) continue;
          const r = hash2(seed + col * 31, row * 17 + 3);
          if (r < 0.34) {
            ctx.fillStyle = r < 0.05 ? pal.accent : pal.lit;
            ctx.globalAlpha = 0.45 + r * 1.2;
            ctx.fillRect(wx, wy, 20, 28);
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = "#0a0f20";
            ctx.fillRect(wx, wy, 20, 28);
          }
        }
      }
      if (s.alley) {
        ctx.fillStyle = "#00000055";
        ctx.fillRect(x, y, s.w, 24);
        // grime stripes
        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(x, y, s.w, 2);
        ctx.globalAlpha = 1;
      }
      // Rooftop props (deterministic).
      if (s.w > 220 && !s.alley) this.drawRoofProps(ctx, s, pal, cx, cy, t, seed);
    }

    drawRoofProps(ctx, s, pal, cx, cy, t, seed) {
      const L = this.world.level;
      const n = 1 + Math.floor(hash2(seed, 1) * 3);
      for (let i = 0; i < n; i++) {
        const px = s.x + 40 + hash2(seed, 10 + i) * (s.w - 120);
        // keep chutes, lamps and the spire clear
        let clash = false;
        for (const c of L.chutes) if (Math.abs(c.x - px) < 90) clash = true;
        for (const c of L.checkpoints) if (Math.abs(c.x - px) < 70) clash = true;
        if (L.finish && px > L.finish.x - 200) clash = true;
        if (clash || px < s.x + 20 || px > s.x + s.w - 40) continue;
        const kind = Math.floor(hash2(seed, 30 + i) * 5);
        const x = px - cx;
        const y = s.y - cy;
        if (x < -80 || x > this.vw + 80) continue;
        ctx.fillStyle = "#18223f";
        if (kind === 0) {
          // AC unit
          ctx.fillRect(x, y - 22, 40, 22);
          ctx.fillStyle = "#0b1226";
          ctx.beginPath();
          ctx.arc(x + 20, y - 11, 8, 0, 7);
          ctx.fill();
          ctx.strokeStyle = pal.glow;
          ctx.globalAlpha = 0.5;
          ctx.beginPath();
          ctx.moveTo(x + 20, y - 11);
          const a = t * 12;
          ctx.lineTo(x + 20 + Math.cos(a) * 7, y - 11 + Math.sin(a) * 7);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (kind === 1) {
          // water tank
          ctx.fillRect(x + 4, y - 20, 4, 20);
          ctx.fillRect(x + 28, y - 20, 4, 20);
          ctx.fillStyle = "#20305a";
          ctx.fillRect(x, y - 58, 36, 40);
          ctx.fillStyle = "#0b1226";
          ctx.beginPath();
          ctx.moveTo(x - 2, y - 58);
          ctx.lineTo(x + 18, y - 72);
          ctx.lineTo(x + 38, y - 58);
          ctx.fill();
        } else if (kind === 2) {
          // antenna with a blinking light
          ctx.fillRect(x + 8, y - 70, 3, 70);
          ctx.fillRect(x, y - 54, 20, 2);
          ctx.fillRect(x + 3, y - 40, 14, 2);
          if (Math.sin(t * 3 + seed) > 0) {
            ctx.fillStyle = "#ff3a4a";
            ctx.beginPath();
            ctx.arc(x + 9.5, y - 72, 3, 0, 7);
            ctx.fill();
          }
        } else if (kind === 3) {
          // neon sign
          const word = SIGNS[Math.floor(hash2(seed, 50 + i) * SIGNS.length)];
          ctx.fillRect(x + 4, y - 30, 3, 30);
          ctx.fillRect(x + 26, y - 30, 3, 30);
          const col = hash2(seed, 70 + i) < 0.5 ? pal.accent : pal.glow;
          ctx.font = "800 15px system-ui,sans-serif";
          ctx.textAlign = "center";
          ctx.shadowColor = col;
          ctx.shadowBlur = 12;
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 5 + seed + i);
          ctx.fillText(word, x + 16, y - 36);
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          ctx.textAlign = "left";
        } else {
          // chimney stack
          ctx.fillRect(x, y - 44, 16, 44);
          ctx.fillStyle = "#0b1226";
          ctx.fillRect(x - 2, y - 48, 20, 6);
        }
      }
    }

    drawBeam(ctx, s, pal, cx, cy) {
      const x = s.x - cx;
      const y = s.y - cy;
      ctx.fillStyle = "#101830";
      ctx.fillRect(x, y, s.w, s.h);
      // hazard stripes along the underside
      const by = y + s.h - 12;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, by, s.w, 12);
      ctx.clip();
      ctx.fillStyle = "#ffd24a";
      ctx.fillRect(x, by, s.w, 12);
      ctx.fillStyle = "#1a1a1a";
      for (let i = -20; i < s.w + 20; i += 24) {
        ctx.beginPath();
        ctx.moveTo(x + i, by + 12);
        ctx.lineTo(x + i + 12, by + 12);
        ctx.lineTo(x + i + 24, by);
        ctx.lineTo(x + i + 12, by);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = pal.glow;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(x, y, s.w, 2);
      ctx.globalAlpha = 1;
    }

    drawBridge(ctx, s, pal, cx, cy, t) {
      const x = s.x - cx;
      const y = s.y - cy;
      // Steel skybridge: a deep truss with a lit underside, over a pit.
      ctx.fillStyle = "#0e1630";
      ctx.fillRect(x, y, s.w, s.h);
      ctx.strokeStyle = "#2c3b69";
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < s.w; i += 40) {
        ctx.moveTo(x + i, y + s.h);
        ctx.lineTo(x + i + 20, y + s.h - 70);
        ctx.lineTo(x + i + 40, y + s.h);
      }
      ctx.stroke();
      // lit windows band
      ctx.fillStyle = pal.lit;
      ctx.globalAlpha = 0.5;
      for (let i = 10; i < s.w - 20; i += 30) ctx.fillRect(x + i, y + s.h - 130, 16, 12);
      ctx.globalAlpha = 1;
      const by = y + s.h - 12;
      ctx.fillStyle = "#ffd24a";
      ctx.fillRect(x, by, s.w, 5);
      ctx.fillStyle = pal.accent;
      for (let i = 4; i < s.w; i += 28) {
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4 + i);
        ctx.fillRect(x + i, by + 7, 8, 4);
      }
      ctx.globalAlpha = 1;
    }

    drawAwning(ctx, a, pal, cx, cy) {
      const x1 = a.x1 - cx;
      const y1 = a.y1 - cy;
      const x2 = a.x2 - cx;
      const y2 = a.y2 - cy;
      const stripes = Math.max(4, Math.floor((a.x2 - a.x1) / 30));
      for (let i = 0; i < stripes; i++) {
        const k0 = i / stripes;
        const k1 = (i + 1) / stripes;
        ctx.fillStyle = i % 2 ? "#f3ecd8" : pal.accent;
        ctx.beginPath();
        ctx.moveTo(lerp(x1, x2, k0), lerp(y1, y2, k0));
        ctx.lineTo(lerp(x1, x2, k1), lerp(y1, y2, k1));
        ctx.lineTo(lerp(x1, x2, k1), lerp(y1, y2, k1) + 12);
        ctx.lineTo(lerp(x1, x2, k0), lerp(y1, y2, k0) + 12);
        ctx.fill();
      }
      ctx.strokeStyle = "#0008";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      // scalloped fringe + support rods
      ctx.fillStyle = "#0b1226";
      for (let i = 0; i < stripes; i++) {
        const k = (i + 0.5) / stripes;
        ctx.beginPath();
        ctx.arc(lerp(x1, x2, k), lerp(y1, y2, k) + 12, 6, 0, Math.PI);
        ctx.fill();
      }
    }

    drawGlass(ctx, gl, broken, pal, cx, cy, t) {
      const x = gl.x - cx;
      const y = gl.y - cy;
      // frame
      ctx.fillStyle = "#1b2748";
      ctx.fillRect(x - 6, y - 2, 8, 70);
      ctx.fillRect(x + gl.w - 2, y - 2, 8, 70);
      if (broken) {
        ctx.strokeStyle = "#9fefff";
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 2;
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.moveTo(x + 4 + i * 5, y);
          ctx.lineTo(x + 12 + i * 5, y + 10 + (i % 3) * 5);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x + gl.w - 4 - i * 5, y);
          ctx.lineTo(x + gl.w - 12 - i * 5, y + 10 + (i % 3) * 5);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        return;
      }
      const g = ctx.createLinearGradient(0, y, 0, y + 12);
      g.addColorStop(0, "#c8f6ffcc");
      g.addColorStop(1, "#4fb6d655");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, gl.w, 10);
      ctx.fillStyle = "#e8fcff";
      ctx.globalAlpha = 0.8;
      ctx.fillRect(x, y, gl.w, 2);
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < gl.w; i += 44) ctx.fillRect(x + i, y, 2, 10);
      // glint sweeping across
      const gx = ((t * 120 + gl.x) % (gl.w + 80)) - 40;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(x + gx, y, 18, 3);
      ctx.globalAlpha = 1;
      // warning pips below
      ctx.fillStyle = pal.accent;
      for (let i = 20; i < gl.w; i += 60) ctx.fillRect(x + i, y + 14, 3, 5);
    }

    drawVent(ctx, v, pal, cx, cy, t) {
      const x = v.x - cx;
      const y = v.y - cy;
      const g = ctx.createLinearGradient(0, y + v.h, 0, y);
      g.addColorStop(0, pal.glow + "55");
      g.addColorStop(1, pal.glow + "00");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, v.w, v.h);
      // rising streaks
      ctx.strokeStyle = pal.glow;
      ctx.lineWidth = 2;
      for (let i = 0; i < 9; i++) {
        const px = x + 8 + hash2(i, v.x) * (v.w - 16);
        const speed = 120 + hash2(i, 3) * 160;
        const py = y + v.h - ((t * speed + hash2(i, 9) * v.h) % v.h);
        ctx.globalAlpha = 0.5 * (1 - (y + v.h - py) / v.h) + 0.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 16);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // the fan housing at the bottom, held up by a pylon
      const fy = y + v.h - 8;
      ctx.fillStyle = "#18223f";
      ctx.fillRect(x + v.w / 2 - 5, fy, 10, 400);
      ctx.fillRect(x + 6, fy - 4, v.w - 12, 12);
      ctx.fillStyle = "#0b1226";
      ctx.fillRect(x + 12, fy - 10, v.w - 24, 8);
      ctx.strokeStyle = pal.glow;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = t * 16 + i * 2.09;
        const fx = x + v.w / 2;
        ctx.moveTo(fx - Math.cos(a) * (v.w / 2 - 14), fy - 6);
        ctx.lineTo(fx + Math.cos(a) * (v.w / 2 - 14), fy - 6);
        break;
      }
      ctx.stroke();
    }

    drawWind(ctx, wd, pal, cx, cy, t) {
      const x0 = Math.max(wd.x, cx - 20) - cx;
      const x1 = Math.min(wd.x + wd.w, cx + this.vw + 20) - cx;
      const dir = Math.sign(wd.fx) || 1;
      ctx.strokeStyle = "#dff6ff";
      ctx.lineWidth = 2;
      const n = 14;
      for (let i = 0; i < n; i++) {
        const base = hash2(i, wd.x) * wd.w;
        const speed = 180 + Math.abs(wd.fx) * 0.35 + hash2(i, 5) * 120;
        const pos = ((base + dir * t * speed) % wd.w + wd.w) % wd.w;
        const wx = wd.x + pos - cx;
        if (wx < x0 - 10 || wx > x1 + 10) continue;
        const wy = wd.y + 160 + hash2(i, 11) * 520 - cy;
        const len = 26 + hash2(i, 13) * 30;
        ctx.globalAlpha = 0.32;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + dir * len * 0.5, wy - 5, wx + dir * len, wy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    drawGate(ctx, gt, closed, tt, pal, cx, cy) {
      const x = gt.x - cx;
      const y = gt.y - cy;
      const ph = (tt + gt.phase) % gt.period;
      const warn = !closed && ph > gt.open - 0.7 && ph < gt.open;
      // posts
      ctx.fillStyle = "#18223f";
      ctx.fillRect(x - 4, y, 36, 14);
      ctx.fillRect(x - 4, y + gt.h - 10, 36, 10);
      if (closed) {
        const g = ctx.createLinearGradient(x, 0, x + gt.w, 0);
        g.addColorStop(0, "#ff2a4a");
        g.addColorStop(0.5, "#ff9aa8");
        g.addColorStop(1, "#ff2a4a");
        ctx.fillStyle = g;
        ctx.shadowColor = "#ff2a4a";
        ctx.shadowBlur = 16;
        ctx.fillRect(x, y + 14, gt.w, gt.h - 24);
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = warn && Math.floor(tt * 14) % 2 ? "#ffd24a" : "#3be08a";
        ctx.globalAlpha = warn ? 0.9 : 0.4;
        ctx.fillRect(x + gt.w / 2 - 1, y + 14, 2, gt.h - 24);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = closed ? "#ff2a4a" : warn ? "#ffd24a" : "#3be08a";
      ctx.beginPath();
      ctx.arc(x + gt.w / 2, y + 7, 4, 0, 7);
      ctx.fill();
    }

    drawLamp(ctx, c, lit, pal, cx, cy, t) {
      const x = c.x - cx;
      const y = c.sy - cy;
      ctx.fillStyle = "#18223f";
      ctx.fillRect(x - 2, y - 74, 4, 74);
      ctx.fillRect(x - 12, y - 78, 24, 6);
      if (lit) {
        const g = ctx.createRadialGradient(x, y - 70, 2, x, y - 70, 60);
        g.addColorStop(0, "#7dffb0cc");
        g.addColorStop(1, "#7dffb000");
        ctx.fillStyle = g;
        ctx.fillRect(x - 60, y - 130, 120, 120);
      }
      ctx.fillStyle = lit ? "#7dffb0" : "#5a6a90";
      ctx.beginPath();
      ctx.arc(x, y - 72, 5, 0, 7);
      ctx.fill();
    }

    drawChute(ctx, c, served, hasParcels, pal, cx, cy, t, w) {
      const x = c.x - cx;
      const y = c.y - cy;
      // pipe stand + funnel
      ctx.fillStyle = "#26335c";
      ctx.fillRect(x - 5, y - 34, 10, 34);
      ctx.fillStyle = served ? "#34456f" : "#3b5ea8";
      ctx.beginPath();
      ctx.moveTo(x - 20, y - 52);
      ctx.lineTo(x + 20, y - 52);
      ctx.lineTo(x + 8, y - 34);
      ctx.lineTo(x - 8, y - 34);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#0b1226";
      ctx.fillRect(x - 20, y - 54, 40, 4);
      if (served) {
        ctx.fillStyle = "#7dffb0";
        ctx.font = "800 16px system-ui,sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("✓", x, y - 62);
        ctx.textAlign = "left";
        return;
      }
      if (hasParcels) {
        const p = w.d.p;
        const near = Math.hypot(c.x - p.x, c.y - 40 - (p.y - 17)) < TUNE.tossR;
        const pulse = 0.55 + 0.45 * Math.sin(t * 5);
        const g = ctx.createRadialGradient(x, y - 70, 4, x, y - 70, near ? 70 : 52);
        g.addColorStop(0, (near ? "#7dffb0" : pal.accent) + (near ? "cc" : "99"));
        g.addColorStop(1, "#00000000");
        ctx.fillStyle = g;
        ctx.globalAlpha = near ? 1 : pulse;
        ctx.fillRect(x - 80, y - 150, 160, 160);
        ctx.globalAlpha = 1;
        // bobbing arrow
        ctx.fillStyle = near ? "#7dffb0" : "#ffe08a";
        const by = y - 86 + Math.sin(t * 4) * 4;
        ctx.beginPath();
        ctx.moveTo(x - 9, by);
        ctx.lineTo(x + 9, by);
        ctx.lineTo(x, by + 12);
        ctx.fill();
        if (near) {
          ctx.font = "800 13px system-ui,sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fff";
          ctx.fillText("E / F  TOSS", x, by - 8);
          ctx.textAlign = "left";
        }
      }
    }

    drawSpire(ctx, L, pal, cx, cy, t) {
      const sp = L.spire;
      const x = sp.x - cx;
      const y = sp.y - cy;
      if (x < -300 || x > this.vw + 300) return;
      // tower
      const g = ctx.createLinearGradient(0, y - sp.h, 0, y);
      g.addColorStop(0, "#2a2466");
      g.addColorStop(1, "#171440");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 40, y);
      ctx.lineTo(x - 22, y - sp.h * 0.7);
      ctx.lineTo(x - 5, y - sp.h);
      ctx.lineTo(x + 5, y - sp.h);
      ctx.lineTo(x + 22, y - sp.h * 0.7);
      ctx.lineTo(x + 40, y);
      ctx.closePath();
      ctx.fill();
      // beacon
      const bg = ctx.createRadialGradient(x, y - sp.h - 8, 2, x, y - sp.h - 8, 130);
      bg.addColorStop(0, "#fff7c8");
      bg.addColorStop(0.25, pal.glow + "99");
      bg.addColorStop(1, pal.glow + "00");
      ctx.fillStyle = bg;
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 2);
      ctx.fillRect(x - 140, y - sp.h - 140, 280, 280);
      ctx.globalAlpha = 1;
      // light bands
      ctx.fillStyle = pal.lit;
      for (let i = 1; i < 9; i++) {
        ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 2 + i);
        const yy = y - (sp.h * i) / 9.5;
        ctx.fillRect(x - 18 + i, yy, 36 - 2 * i, 4);
      }
      ctx.globalAlpha = 1;
      // door
      const f = L.finish;
      const fx = f.x - cx;
      const fy = f.y - cy;
      const dg = ctx.createLinearGradient(0, fy, 0, fy + f.h);
      dg.addColorStop(0, "#fff3b0");
      dg.addColorStop(1, "#ffb23f");
      ctx.fillStyle = dg;
      ctx.shadowColor = "#ffcf4a";
      ctx.shadowBlur = 24;
      ctx.fillRect(fx + 22, fy + 18, f.w - 44, f.h - 18);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#0b1226";
      ctx.fillRect(fx + 16, fy + 8, f.w - 32, 10);
      ctx.fillStyle = "#ffe08a";
      ctx.font = "800 13px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("DEPOT", fx + f.w / 2, fy + 6);
      ctx.textAlign = "left";
    }

    drawAnchors(ctx, w, pal, cx, cy, t) {
      const L = w.level;
      const d = w.d;
      const vis = w.visibleAnchors();
      const target = this.mode === "play" && !d.rope ? w.aimTarget(this.root.classList.contains("ns-touchmode") ? 240 : undefined) : -1;
      // Crane cables first.
      L.anchors.forEach((a, i) => {
        if (!a.move) return;
        const A = w.anchorPos(i);
        if (A.x < cx - 100 || A.x > cx + this.vw + 100) return;
        ctx.strokeStyle = "#2a3a66";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(A.x - cx, A.y - cy);
        ctx.lineTo(A.x - cx + (A.x - a.x) * 0.2, A.y - cy - 700);
        ctx.stroke();
        ctx.fillStyle = "#ffcf4a";
        ctx.fillRect(A.x - cx - 8, A.y - cy - 24, 16, 12);
        ctx.fillStyle = "#1a1a1a";
        ctx.fillRect(A.x - cx - 8, A.y - cy - 18, 16, 3);
      });
      L.anchors.forEach((a, i) => {
        const A = w.anchorPos(i);
        if (A.x < cx - 60 || A.x > cx + this.vw + 60) return;
        const v = vis.find((q) => q.i === i);
        const x = A.x - cx;
        const y = A.y - cy;
        const isT = target === i;
        const roped = d.rope && d.rope.ai === i;
        const inR = v && v.inRange;
        const base = pal.accent;
        const glow = roped ? "#ffffff" : isT ? "#7dffb0" : base;
        const strength = roped || isT ? 1 : inR ? 0.8 : v ? 0.5 : 0.28;
        const rg = ctx.createRadialGradient(x, y, 2, x, y, isT || roped ? 46 : v ? 34 : 22);
        rg.addColorStop(0, rgba(glow, 0.65 * strength));
        rg.addColorStop(1, rgba(glow, 0));
        ctx.fillStyle = rg;
        ctx.fillRect(x - 50, y - 50, 100, 100);
        ctx.strokeStyle = rgba(glow, Math.min(1, 0.35 + strength));
        ctx.lineWidth = isT || roped ? 4 : 3;
        ctx.beginPath();
        ctx.arc(x, y, 11 + (isT ? 2 + Math.sin(t * 10) : 0), 0, 7);
        ctx.stroke();
        ctx.fillStyle = "#0b1226";
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, 7);
        ctx.fill();
      });
      // Rope.
      if (d.rope) {
        const r = d.rope;
        const A = w.anchorPos(r.ai);
        const p = d.p;
        const hx = p.x - cx + p.face * 3;
        const hy = p.y - p.h * 0.72 - cy;
        const ax = A.x - cx;
        const ay = A.y - cy;
        const dist = Math.hypot(ax - hx, ay - hy);
        const slack = Math.max(0, r.len - dist);
        ctx.strokeStyle = r.mode === "reel" ? "#ffe08a" : "#eaf4ff";
        ctx.lineWidth = r.mode === "reel" ? 3 : 2.5;
        ctx.shadowColor = r.mode === "reel" ? "#ffcf4a" : "#7fd4ff";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.quadraticCurveTo((hx + ax) / 2, (hy + ay) / 2 + slack * 0.6, ax, ay);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }

    drawAim(ctx, w, cx, cy, t) {
      if (this.mode !== "play") return;
      const d = w.d;
      if (this.mouse.inside && !this.root.classList.contains("ns-touchmode")) {
        const mx = this.mouse.x;
        const my = this.mouse.y;
        const target = w.aimTarget();
        ctx.strokeStyle = target >= 0 ? "#7dffb0" : "#ffffff88";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, my, 10, 0, 7);
        ctx.moveTo(mx - 15, my);
        ctx.lineTo(mx - 5, my);
        ctx.moveTo(mx + 5, my);
        ctx.lineTo(mx + 15, my);
        ctx.moveTo(mx, my - 15);
        ctx.lineTo(mx, my - 5);
        ctx.moveTo(mx, my + 5);
        ctx.lineTo(mx, my + 15);
        ctx.stroke();
        if (target >= 0 && !d.rope) {
          const A = w.anchorPos(target);
          const p = d.p;
          ctx.setLineDash([5, 6]);
          ctx.strokeStyle = "#7dffb099";
          ctx.beginPath();
          ctx.moveTo(p.x - cx, p.y - p.h * 0.72 - cy);
          ctx.lineTo(A.x - cx, A.y - cy);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    drawProgress(ctx, w, vw) {
      const L = w.level;
      const total = L.finish.x + 60;
      const k = 1 / this.s; // CSS px -> view units
      const bw = Math.min(380, this.cssW - 40) * k;
      const bx = (vw - bw) / 2;
      const by = (this.cssW >= 1000 ? 58 : 92) * k;
      ctx.fillStyle = "#0a1226aa";
      ctx.fillRect(bx - 6 * k, by - 6 * k, bw + 12 * k, 14 * k);
      ctx.fillStyle = "#34508f";
      ctx.fillRect(bx, by, bw, 2);
      L.chutes.forEach((c, i) => {
        ctx.fillStyle = w.d.served[i] ? "#7dffb0" : "#ffd24a";
        ctx.fillRect(bx + (c.x / total) * bw - 2, by - 3, 4, 8);
      });
      L.checkpoints.forEach((c, i) => {
        if (i === 0) return;
        ctx.fillStyle = i <= w.d.cp ? "#7dffb0" : "#6f86bd";
        ctx.fillRect(bx + (c.x / total) * bw - 1, by - 4, 2, 10);
      });
      ctx.fillStyle = "#ffe08a";
      ctx.fillRect(bx + bw - 2, by - 5, 3, 12);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(bx + clamp(w.d.p.x / total, 0, 1) * bw, by + 1, 4, 0, 7);
      ctx.fill();
    }

    drawCourier(ctx, w, cx, cy, t) {
      const d = w.d;
      const p = d.p;
      const x = p.x - cx;
      const y = p.y - cy;
      const speed = Math.abs(p.vx);
      if (p.onGround && !p.sliding) this.runPhase += (1 / 60) * (6 + speed * 0.045);
      const phase = this.runPhase;
      const boost = p.boostT > 0;
      const cargo = CARGO[d.parcels[0]] || null;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(p.face, 1);

      // boost afterimage
      if (boost) {
        ctx.fillStyle = "#ffe08a55";
        for (let i = 1; i < 4; i++) ctx.fillRect(-10 - i * 14, -36, 16, 34);
      }
      if (p.sliding) {
        ctx.translate(0, -2);
        ctx.rotate(-1.35);
        ctx.translate(0, 8);
      }
      const air = !p.onGround;
      // legs
      ctx.lineCap = "round";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#1b2a49";
      const swing = air ? 0.5 : Math.sin(phase) * 0.9;
      const legs = [
        [swing, "#16213d"],
        [-swing, "#223258"],
      ];
      for (const [a, col] of legs) {
        ctx.strokeStyle = col;
        const kx = Math.sin(a) * 8;
        const ky = -9 + Math.abs(Math.cos(a)) * 1;
        const fx = Math.sin(a) * 9 + (air ? (a > 0 ? 5 : -2) : 0);
        const fy = air ? (a > 0 ? -3 : -9) : -Math.max(0, -Math.cos(phase + (a > 0 ? 0 : 3.14)) * 3);
        ctx.beginPath();
        ctx.moveTo(0, -15);
        ctx.lineTo(kx, ky);
        ctx.lineTo(fx, fy);
        ctx.stroke();
        ctx.fillStyle = "#f2f2f8";
        ctx.fillRect(fx - 3, fy - 2, 8, 4);
      }
      // backpack with the parcel
      ctx.fillStyle = "#2b3a66";
      ctx.fillRect(-15, -31, 10, 17);
      if (cargo) {
        ctx.fillStyle = cargo.color;
        ctx.fillRect(-17, -33, 12, 11);
        ctx.strokeStyle = "#0007";
        ctx.lineWidth = 1;
        ctx.strokeRect(-17, -33, 12, 11);
        ctx.fillStyle = "#fff8";
        ctx.fillRect(-17, -28, 12, 2);
      }
      // torso (jacket)
      ctx.fillStyle = "#ff5a6e";
      ctx.beginPath();
      ctx.moveTo(-8, -30);
      ctx.lineTo(8, -30);
      ctx.lineTo(7, -14);
      ctx.lineTo(-7, -14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ffd36b";
      ctx.fillRect(-7, -21, 14, 2.5);
      // scarf trailing
      ctx.fillStyle = "#35d6c8";
      const wob = Math.sin(t * 14) * 2;
      ctx.beginPath();
      ctx.moveTo(-3, -31);
      ctx.lineTo(-22 - Math.min(10, speed * 0.02), -29 + wob);
      ctx.lineTo(-20 - Math.min(10, speed * 0.02), -24 + wob);
      ctx.lineTo(0, -26);
      ctx.fill();
      // head + cap
      ctx.fillStyle = "#f2c9a0";
      ctx.beginPath();
      ctx.arc(1, -36, 6.5, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#1b2a49";
      ctx.beginPath();
      ctx.arc(1, -37, 7, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(2, -38, 11, 3);
      ctx.fillStyle = "#0b1226";
      ctx.fillRect(4, -36, 2, 2.5);
      // arm: reaches for the ring while roped, otherwise swings
      ctx.strokeStyle = "#ff5a6e";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(1, -27);
      if (d.rope) {
        const A = w.anchorPos(d.rope.ai);
        const ang = Math.atan2(A.y - (p.y - 27), (A.x - p.x) * p.face);
        ctx.lineTo(1 + Math.cos(ang) * 13, -27 + Math.sin(ang) * 13);
      } else {
        const a = air ? -0.9 : -swing * 0.9;
        ctx.lineTo(1 + Math.sin(a) * 11, -27 + Math.cos(a) * 11 - (air ? 6 : 0));
      }
      ctx.stroke();
      ctx.restore();
    }

    drawFx(ctx, cx, cy) {
      for (const q of this.fx) {
        const a = clamp(q.life / q.max, 0, 1);
        const x = q.x - cx;
        const y = q.y - cy;
        if (x < -50 || x > this.vw + 50) continue;
        if (q.k === "text") {
          ctx.globalAlpha = Math.min(1, a * 1.6);
          ctx.fillStyle = q.color;
          ctx.font = "800 " + q.size + "px system-ui,sans-serif";
          ctx.textAlign = "center";
          ctx.shadowColor = "#000";
          ctx.shadowBlur = 4;
          ctx.fillText(q.text, x, y);
          ctx.shadowBlur = 0;
          ctx.textAlign = "left";
        } else if (q.k === "ring") {
          ctx.globalAlpha = a;
          ctx.strokeStyle = q.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(x, y, q.size + (1 - a) * 34, 0, 7);
          ctx.stroke();
        } else if (q.k === "shard") {
          ctx.globalAlpha = a;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(q.rot);
          ctx.fillStyle = q.color;
          ctx.beginPath();
          ctx.moveTo(0, -q.size);
          ctx.lineTo(q.size * 0.6, q.size * 0.5);
          ctx.lineTo(-q.size * 0.6, q.size * 0.4);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.globalAlpha = a;
          ctx.fillStyle = q.color;
          ctx.fillRect(x - q.size / 2, y - q.size / 2, q.size, q.size);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- boot ---------- */

  function injectStyle() {
    if (document.getElementById("ns-style")) return;
    const s = document.createElement("style");
    s.id = "ns-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function launchNightShiftCourier(opts) {
    if (window.nightShiftCourierGame) return window.nightShiftCourierGame;
    injectStyle();
    const root = document.createElement("div");
    root.id = "ns-root";
    root.innerHTML = HTML;
    document.getElementById("game-container").appendChild(root);
    const game = new NightShift(root, opts);
    const handle = {
      root,
      game,
      destroy: function () {
        game.destroy();
        if (root.parentNode) root.parentNode.removeChild(root);
        if (window.nightShiftCourierGame === handle) window.nightShiftCourierGame = null;
      },
    };
    window.nightShiftCourierGame = handle;
    return handle;
  }

  window.launchNightShiftCourier = launchNightShiftCourier;
})();
