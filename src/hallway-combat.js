/*
 * Riffle & Raid (formerly Hall of Blows) — step one of a diorama-style action RPG.
 *
 * A knight walks down a torch-lit hallway. An orc fades in far down the
 * corridor, the two close to melee reach, and they trade in-place swings on
 * their own timers with floating damage numbers. The knight is overpowered;
 * when the orc falls it is hurled backward, ragdolls, bursts into its
 * individual parts and each part poofs into gold and magic dust. Then he
 * walks on and the loop repeats.
 *
 * The rules live in src/hallway-combat/sim.js and the death physics in
 * src/hallway-combat/ragdoll.js (both pure, unit-tested). This file is the
 * view: three.js imported on demand (like Slopeman / Gloom Hollow 3D) with a
 * DOM HUD laid over it.
 *
 * Diorama look: the hallway is a cutaway slab — a thick stone floor with a
 * brick front edge, a back wall, no ceiling and no front wall — sitting on a
 * dark tabletop under a 3/4 camera, so the hallway recedes to the right where
 * the orc appears. The knight never moves in x: the sim scrolls the world past
 * him, and the floor/wall textures and the recycled props (pillars, torches,
 * banners, beams) are all driven by `world.scroll`.
 *
 * PLACEHOLDER ART: every fighter is built from boxes/spheres/cones in
 * `buildKnight()` / `buildOrc()` behind one small rig interface
 * (root, body, legs[2], armW, armO, mats[]), so swapping in Kenney models
 * later means producing the same handful of pivots — the animation in
 * `pose()` only touches those.
 *
 * SIR FISH. A goldfish in a bowl rides a wheeled cart behind the knight, on a
 * tall thin rod, towed by a six-foot metal chain hooked to Sir Cleave's belt.
 * The chain and cart are simulated for real in src/hallway-combat/tow.js (in
 * the FLOOR frame: the hallway scrolls under the knight, so the view hands the
 * sim `knight.x + scroll` and draws everything at `x - scroll`). The cart has
 * no tilt degrees of freedom and is pinned to the floor, so no force on the
 * chain can tip it; the rod only ever sways a few degrees (hard-capped in the
 * sim). Sir Fish gets his own nameplate and is never a target.
 *
 * Created on demand via window.launchHallwayCombat() so the menu stays first.
 */
(function () {
  "use strict";

  var SELF_SRC = (document.currentScript && document.currentScript.src) || "";
  function resolve(rel) {
    return new URL(rel, SELF_SRC || window.location.href).href;
  }
  var THREE_URL = resolve("../vendor/three.module.min.js");
  var GLTF_URL = resolve("../vendor/jsm/loaders/GLTFLoader.js");
  var BONES_URL = resolve("hallway-combat/skeleton/bones.glb");
  var THREE = null;
  // The ghost skeleton's bones, grouped by piece ({ leg: [geometry...], ... }),
  // or null when the art couldn't load (the game then only spawns orcs).
  var BONES = null;

  const Sim = window.HallwayCombatSim;
  const Ragdoll = window.HallwayCombatRagdoll;
  const Tow = window.HallwayCombatTow;
  const BEST_KEY = "hall-of-blows-best"; // pre-rename key, kept so existing bests survive
  const STEP = 1 / 60;
  const GAME_SPEED = 1.5; // the whole world (sim, ragdoll, tow, fx) runs this much faster than real time

  /* ---------- layout / look ---------- */

  const HALL_LEN = 52; // the slab is far longer than any screen shows
  const HALL_D = 4.8; // floor depth (z): back wall at -D/2, front edge at +D/2
  const WALL_H = 4.2;
  const SLAB_H = 0.9;
  const PERIOD = 6; // prop spacing along the hallway (also the texture tile width)
  const WRAP = PERIOD * 8; // props recycle inside a 48-unit window
  const FIGHT_Z = 0.1;
  const CAM_AZIMUTH_DEG = 42; // camera yaw off the front-on view; 0 = side-on, 90 = straight down the hall
  const WALK_CYCLE = 8; // leg-swing rad/sec while walking
  const REST_ARM = 0.45; // weapon arm resting angle (rad about z, 0 = hanging down)

  /* ---------- death: launch / burst / loot ---------- */

  const LAUNCH_ANGLE_DEG = 20; // how far above the floor a killing blow throws the body (flat and far, not a lob)
  const LAUNCH_TOTAL = 8.7; // launch speed along that angle (scaled by the blow's damage)
  const LAUNCH_SPEED = LAUNCH_TOTAL * Math.cos((LAUNCH_ANGLE_DEG * Math.PI) / 180); // backward component
  const LAUNCH_UP = LAUNCH_TOTAL * Math.sin((LAUNCH_ANGLE_DEG * Math.PI) / 180); // upward component
  const LAUNCH_SPIN = 4.5; // rad/s of backflip
  const HITSTOP = 0.085; // real seconds the world freezes on the killing blow
  const BURST_HITSTOP = 0.05;
  const SLOWMO = 0.42; // sim speed right after the kill, easing back to 1
  const SLOWMO_TIME = 0.5;
  const SHAPE_FIT = 0.82; // physics boxes are a bit tighter than the meshes' bounds
  const MAX_SHADOWS = 128;
  const MAX_FX = 520;
  const DUST_COLORS = [0xffe08a, 0xffc94d, 0xc9a7ff, 0xfff4cf];
  const GHOST_DUST_COLORS = [0x9ffff0, 0x5cf0dc, 0xe8fffb, 0xb7a6ff]; // a ghost's pieces poof into soul-light

  /* ---------- Sir Fish's cart ---------- */

  const WHEEL_R = 0.17;
  const MAST_Y = 0.4; // the rod's foot, on the cart deck
  const ROD_LEN = 1.95; // tall and thin
  const BOWL_R = 0.42;
  const BOWL_LIP = 0.75; // rad from the top pole where the glass stops (the open mouth)
  const BOWL_Y = ROD_LEN + 0.41; // bowl centre, in the mast's frame
  const WATER_Y = 0.13; // water level above the bowl's centre
  const PLATE_Y = 3.3; // nameplate anchor, world y
  const LINK_STRETCH = 1.55; // chain links are ovals, long along the chain

  /* ---------- HUD ---------- */

  const CSS = `
#hc-root { position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none;
  background: radial-gradient(ellipse at 50% 38%, #34304d 0%, #1a1626 55%, #0d0a14 100%); }
#hc-root canvas { display: block; }
#hc-root, #hc-root * { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
.hc-loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  font-weight: 600; font-size: 20px; color: #d9cfee; }
.hc-hud { position: absolute; inset: 0; pointer-events: none; }
.hc-vignette { position: absolute; inset: 0;
  background: radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%); }
.hc-stats { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); text-align: center;
  color: #fff; text-shadow: 0 2px 0 rgba(10,6,20,0.7), 0 3px 12px rgba(0,0,0,0.5); }
.hc-title { font-size: 13px; font-weight: 700; letter-spacing: 0.28em; text-transform: uppercase; color: #f0c987; }
.hc-count { font-size: clamp(26px, 6vw, 38px); font-weight: 800; line-height: 1.1; }
.hc-count small { display: block; font-size: 13px; font-weight: 600; opacity: 0.8; letter-spacing: 0.04em; }
.hc-menu { position: absolute; top: 14px; right: 14px; pointer-events: auto; cursor: pointer;
  padding: 8px 14px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.28);
  background: rgba(20,14,34,0.62); color: #fff; font-size: 14px; font-weight: 700; letter-spacing: 0.03em; }
.hc-menu:hover { background: rgba(60,40,96,0.8); }
.hc-overlay { position: absolute; inset: 0; overflow: hidden; }
.hc-bar { position: absolute; left: 0; top: 0; width: 120px; transform: translate(-50%, -100%);
  text-align: center; will-change: transform, opacity; }
.hc-bar-name { font-size: 12px; font-weight: 700; color: #fff; letter-spacing: 0.06em; text-transform: uppercase;
  text-shadow: 0 1px 0 rgba(0,0,0,0.8), 0 0 6px rgba(0,0,0,0.6); margin-bottom: 3px; }
.hc-bar-track { height: 9px; border-radius: 5px; background: rgba(8,5,16,0.78); border: 1px solid rgba(255,255,255,0.35);
  overflow: hidden; }
.hc-bar-fill { height: 100%; width: 100%; transition: width 0.18s ease-out; }
.hc-bar--knight .hc-bar-fill { background: linear-gradient(#7fe08a, #2fa84a); }
.hc-bar--orc .hc-bar-fill { background: linear-gradient(#ff8a7a, #d23a2e); }
.hc-bar--ghost .hc-bar-fill { background: linear-gradient(#c8fff6, #2ec7b0); }
.hc-plate { position: absolute; left: 0; top: 0; transform: translate(-50%, -100%); white-space: nowrap;
  padding: 3px 10px 4px; border-radius: 6px; border: 1.5px solid #e4b84f; will-change: transform, opacity;
  background: linear-gradient(#3b2d49, #1d1428); color: #ffe9b8; font-size: 12px; font-weight: 800;
  letter-spacing: 0.12em; text-transform: uppercase; text-shadow: 0 1px 0 rgba(0,0,0,0.8);
  box-shadow: 0 2px 8px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(255,255,255,0.08); }
.hc-dmg { position: absolute; left: 0; top: 0; transform: translate(-50%, -50%); font-weight: 900;
  font-size: 30px; letter-spacing: 0.02em; white-space: nowrap;
  -webkit-text-stroke: 4px rgba(20,8,30,0.9); paint-order: stroke fill;
  text-shadow: 0 3px 10px rgba(0,0,0,0.5); animation: hc-float 1s ease-out forwards; }
.hc-dmg--orc { color: #ffd45e; }
.hc-dmg--ghost { color: #9ffff0; }
.hc-dmg--knight { color: #ff5d5d; font-size: 26px; }
.hc-dmg--heal { color: #6ff08b; font-size: 22px; }
.hc-dmg--gold { color: #ffd23f; font-size: 24px; }
.hc-gold { margin-top: 2px; font-size: 14px; font-weight: 800; letter-spacing: 0.04em; color: #ffd23f; }
.hc-gold b { display: inline-block; transform-origin: 50% 60%; }
.hc-gold.hc-pop b { animation: hc-pop 0.28s ease-out; }
@keyframes hc-pop { 0% { scale: 1.9; } 100% { scale: 1; } }
.hc-flash { position: absolute; inset: 0; background: radial-gradient(ellipse at 62% 48%, #fff 0%, #ffe9b8 30%, rgba(255,200,120,0) 75%);
  opacity: 0; will-change: opacity; }
@keyframes hc-float {
  0%   { opacity: 0; margin-top: 8px; scale: 0.4; }
  12%  { opacity: 1; margin-top: -6px; scale: 1.25; }
  30%  { scale: 1; }
  100% { opacity: 0; margin-top: -78px; scale: 0.95; }
}
.hc-fatal { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 24px; }
.hc-fatal-card { max-width: 340px; text-align: center; color: #fff; background: rgba(20,14,34,0.9);
  border: 1px solid rgba(255,255,255,0.25); border-radius: 16px; padding: 22px; }
.hc-fatal-card h2 { font-size: 20px; margin-bottom: 8px; }
.hc-fatal-card p { opacity: 0.85; font-size: 15px; margin-bottom: 16px; }
.hc-fatal-card button { padding: 9px 18px; border-radius: 999px; border: 0; cursor: pointer; font-weight: 700;
  font-size: 15px; background: #f0c987; color: #2a1608; }
@media (max-width: 600px) {
  .hc-bar { width: 84px; }
  .hc-bar-name { font-size: 10px; }
  .hc-plate { font-size: 10px; padding: 2px 7px 3px; }
  .hc-dmg { font-size: 24px; }
  .hc-dmg--knight { font-size: 21px; }
}
@media (prefers-reduced-motion: reduce) { .hc-dmg { animation-duration: 1.4s; } .hc-gold.hc-pop b { animation: none; } }
`;

  const HUD_HTML =
    '<div class="hc-hud">' +
    '<div class="hc-vignette"></div>' +
    '<div class="hc-overlay" data-hc="overlay"></div>' +
    '<div class="hc-flash" data-hc="flash"></div>' +
    '<div class="hc-stats"><div class="hc-title">Riffle &amp; Raid</div>' +
    '<div class="hc-count"><span data-hc="kills">0</span><small>foes slain &middot; best <span data-hc="best">0</span></small></div>' +
    '<div class="hc-gold" data-hc="goldWrap">&#9670; <b data-hc="gold">0</b> gold</div></div>' +
    '<button class="hc-menu" type="button" data-hc="menu">&#8801; Menu</button>' +
    "</div>";

  function readBest() {
    try {
      return parseInt(localStorage.getItem(BEST_KEY), 10) || 0;
    } catch (e) {
      return 0;
    }
  }
  function writeBest(n) {
    try {
      localStorage.setItem(BEST_KEY, String(n));
    } catch (e) {
      /* storage may be unavailable; ignore */
    }
  }

  function showFatalError(root, message) {
    root.innerHTML =
      '<div class="hc-fatal"><div class="hc-fatal-card"><h2>The hall is dark</h2><p>' +
      message +
      '</p><button type="button" data-hc-fatal-menu>Menu</button></div></div>';
    const btn = root.querySelector("[data-hc-fatal-menu]");
    if (btn) {
      btn.addEventListener("click", () => {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      });
    }
  }

  /* ---------- small helpers ---------- */

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const easeOut = (t) => 1 - (1 - t) * (1 - t);
  const easeIn = (t) => t * t;
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const wrap = (v, len) => ((((v + len / 2) % len) + len) % len) - len / 2;

  function lcg(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /* ---------- procedural textures (canvas) ---------- */

  function canvasTexture(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  // Running-bond block pattern that tiles seamlessly in x (rows wrap).
  function drawBlocks(g, w, h, rows, cols, base, mortar, seed, jitter) {
    const rnd = lcg(seed);
    const bh = h / rows;
    const bw = w / cols;
    g.fillStyle = mortar;
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * bw * 0.5;
      for (let c = -1; c < cols + 1; c++) {
        const x = c * bw + off;
        const v = (rnd() - 0.5) * jitter;
        const col = base.map((ch) => Math.max(0, Math.min(255, Math.round(ch + v))));
        g.fillStyle = "rgb(" + col.join(",") + ")";
        g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
        // top-left bevel highlight, bottom-right shade
        g.fillStyle = "rgba(255,255,255,0.07)";
        g.fillRect(x + 2, r * bh + 2, bw - 4, 3);
        g.fillStyle = "rgba(0,0,0,0.16)";
        g.fillRect(x + 2, r * bh + bh - 6, bw - 4, 4);
      }
    }
    for (let i = 0; i < w * h * 0.012; i++) {
      g.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
      g.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
  }

  function makeFloorTexture() {
    return canvasTexture(640, 512, (g, w, h) => {
      drawBlocks(g, w, h, 4, 4, [118, 112, 128], "#2b2736", 11, 26);
      // red runner down the middle, gold-edged, with diamonds every 160px
      const y0 = 150;
      const y1 = 362;
      g.fillStyle = "#8c1f2c";
      g.fillRect(0, y0, w, y1 - y0);
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.fillRect(0, y0, w, 8);
      g.fillRect(0, y1 - 8, w, 8);
      g.fillStyle = "#e4b84f";
      g.fillRect(0, y0 + 12, w, 5);
      g.fillRect(0, y1 - 17, w, 5);
      g.fillStyle = "#c28a2b";
      g.fillRect(0, y0 + 24, w, 2);
      g.fillRect(0, y1 - 26, w, 2);
      for (let x = 80; x < w; x += 160) {
        g.fillStyle = "#e4b84f";
        g.beginPath();
        g.moveTo(x, 256 - 52);
        g.lineTo(x + 36, 256);
        g.lineTo(x, 256 + 52);
        g.lineTo(x - 36, 256);
        g.closePath();
        g.fill();
        g.fillStyle = "#6b1420";
        g.beginPath();
        g.moveTo(x, 256 - 30);
        g.lineTo(x + 20, 256);
        g.lineTo(x, 256 + 30);
        g.lineTo(x - 20, 256);
        g.closePath();
        g.fill();
      }
    });
  }

  function makeWallTexture() {
    return canvasTexture(768, 540, (g, w, h) => {
      drawBlocks(g, w, h, 14, 8, [86, 80, 104], "#25222f", 23, 22);
      // torchlight pools low, the cut top falls into shadow
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(10,6,20,0.55)");
      grad.addColorStop(0.55, "rgba(10,6,20,0)");
      grad.addColorStop(1, "rgba(255,150,60,0.10)");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
  }

  function makeGlowTexture(inner, outer) {
    return canvasTexture(128, 128, (g, w, h) => {
      const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      grad.addColorStop(0, inner);
      grad.addColorStop(1, outer);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
  }

  /* ---------- placeholder fighters ---------- */

  function stdMat(mats, color, opts) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.78, metalness: 0.04 }, opts || {}));
    m.userData.baseEmissive = m.emissive.clone(); // hit-flash adds to this
    mats.push(m);
    return m;
  }

  function addMesh(parent, geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    parent.add(m);
    return m;
  }

  function boxAt(parent, mats, w, h, d, color, x, y, z, opts) {
    return addMesh(parent, new THREE.BoxGeometry(w, h, d), stdMat(mats, color, opts), x, y, z);
  }

  function ballAt(parent, mats, r, color, x, y, z, opts) {
    return addMesh(parent, new THREE.SphereGeometry(r, 14, 10), stdMat(mats, color, opts), x, y, z);
  }

  function pivot(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  // Local frame for every fighter: +x is the way it faces, +y up, z toward
  // the camera for armSide = +1. `root` is yawed by the caller so the orc
  // faces -x; it carries the weapon arm on local -z so that after the yaw
  // the weapon is on the camera's side and the swing reads.
  function newRig(armSide) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    return {
      root: root,
      body: body,
      mats: [],
      legs: [],
      armW: null,
      armO: null,
      side: armSide,
      wp: 0, // walk phase
      legAmp: 0,
      flash: 0,
      recoil: 0,
      seed: Math.random() * 6.28,
      cape: null,
    };
  }

  function buildKnight() {
    const r = newRig(1);
    const M = r.mats;
    const steel = 0x7f93ad;
    const dark = 0x2a2d38;
    const red = 0xc0392b;
    const gold = 0xf2c14e;
    const B = r.body;

    for (const z of [-0.17, 0.17]) {
      const leg = pivot(B, 0, 0.72, z);
      boxAt(leg, M, 0.24, 0.72, 0.24, steel, 0, -0.36, 0);
      boxAt(leg, M, 0.38, 0.18, 0.3, dark, 0.07, -0.66, 0);
      r.legs.push(leg);
    }
    boxAt(B, M, 0.5, 0.72, 0.78, steel, 0, 1.08, 0); // torso
    boxAt(B, M, 0.52, 0.1, 0.8, 0x6b4a2b, 0, 0.78, 0); // belt
    boxAt(B, M, 0.05, 0.52, 0.5, red, 0.27, 1.04, 0); // tabard
    boxAt(B, M, 0.06, 0.16, 0.16, gold, 0.3, 1.1, 0); // emblem
    ballAt(B, M, 0.2, steel, 0, 1.4, 0.5);
    ballAt(B, M, 0.2, steel, 0, 1.4, -0.5);

    r.capeP = pivot(B, -0.26, 1.42, 0);
    boxAt(r.capeP, M, 0.06, 0.95, 0.72, red, 0, -0.48, 0);

    const head = pivot(B, 0, 1.82, 0);
    ballAt(head, M, 0.36, steel, 0, 0, 0);
    boxAt(head, M, 0.06, 0.07, 0.42, dark, 0.33, 0.02, 0); // visor slit
    boxAt(head, M, 0.1, 0.34, 0.12, red, -0.1, 0.46, 0).rotation.z = 0.55; // plume
    r.head = head;

    // weapon arm (camera side) with sword; off arm just hangs
    r.armW = pivot(B, 0, 1.4, 0.5 * r.side);
    boxAt(r.armW, M, 0.18, 0.5, 0.18, steel, 0, -0.25, 0);
    ballAt(r.armW, M, 0.12, gold, 0, -0.52, 0);
    boxAt(r.armW, M, 0.07, 0.24, 0.07, 0x5a3b22, 0, -0.64, 0); // grip
    boxAt(r.armW, M, 0.36, 0.06, 0.08, gold, 0, -0.78, 0); // crossguard
    boxAt(r.armW, M, 0.15, 1.15, 0.04, 0xe3ecf5, 0.0, -1.4, 0, { metalness: 0.55, roughness: 0.3 }); // blade
    r.armO = pivot(B, 0, 1.4, -0.5 * r.side);
    boxAt(r.armO, M, 0.18, 0.5, 0.18, steel, 0, -0.25, 0);
    ballAt(r.armO, M, 0.12, gold, 0, -0.52, 0);

    // the belt hook Sir Fish's chain clips onto, on the back-wall side
    r.hook = pivot(B, -0.2, 0.78, -0.43);
    addMesh(r.hook, new THREE.TorusGeometry(0.065, 0.02, 8, 14), stdMat(M, gold, { metalness: 0.4, roughness: 0.4 }), 0, 0, 0);
    boxAt(r.hook, M, 0.12, 0.1, 0.05, dark, 0, 0.07, 0.03);

    r.headY = 2.6;
    return r;
  }

  function buildOrc() {
    const r = newRig(-1);
    const M = r.mats;
    const green = 0x6a9a3a;
    const dkGreen = 0x4a7428;
    const leather = 0x7a4b2a;
    const B = r.body;
    B.scale.setScalar(1.18);

    for (const z of [-0.2, 0.2]) {
      const leg = pivot(B, 0, 0.7, z);
      boxAt(leg, M, 0.3, 0.7, 0.3, dkGreen, 0, -0.35, 0);
      boxAt(leg, M, 0.42, 0.16, 0.34, 0x4a3320, 0.08, -0.64, 0);
      r.legs.push(leg);
    }
    const torso = pivot(B, 0, 0.78, 0);
    torso.rotation.z = -0.2; // hunched forward
    boxAt(torso, M, 0.72, 0.85, 0.98, green, 0, 0.42, 0);
    boxAt(torso, M, 0.5, 0.5, 0.2, dkGreen, 0.22, 0.34, 0.0); // belly/chest plate shading
    boxAt(B, M, 0.78, 0.3, 1.02, leather, 0, 0.7, 0); // loincloth/belt
    ballAt(torso, M, 0.24, leather, 0, 0.82, 0.58);
    ballAt(torso, M, 0.24, leather, 0, 0.82, -0.58);

    const head = pivot(torso, 0.3, 1.04, 0);
    head.userData.base = 0.2; // jutting forward; pose() adds the swing nod on top
    boxAt(head, M, 0.52, 0.42, 0.56, green, 0, 0, 0);
    boxAt(head, M, 0.34, 0.14, 0.46, dkGreen, 0.1, -0.2, 0); // jaw
    boxAt(head, M, 0.1, 0.07, 0.56, dkGreen, 0.25, 0.15, 0); // brow
    for (const z of [-0.18, 0.18]) {
      addMesh(head, new THREE.ConeGeometry(0.06, 0.2, 6), stdMat(M, 0xf3ecd2), 0.3, -0.06, z); // tusk
      boxAt(head, M, 0.05, 0.07, 0.09, 0xff3b2a, 0.27, 0.05, z * 0.8, { emissive: 0xff2a1a, emissiveIntensity: 1.4 }).material.userData.baseEmissive.set(0xff2a1a);
      const ear = boxAt(head, M, 0.14, 0.3, 0.07, green, -0.05, 0.2, z * 1.7);
      ear.rotation.x = z > 0 ? -0.5 : 0.5;
    }
    r.head = head;

    // weapon arm on local -z (camera side after the yaw): a crude cleaver
    r.armW = pivot(B, 0.05, 1.42, 0.62 * r.side);
    boxAt(r.armW, M, 0.28, 0.62, 0.28, green, 0, -0.31, 0);
    ballAt(r.armW, M, 0.17, dkGreen, 0, -0.66, 0);
    boxAt(r.armW, M, 0.09, 0.4, 0.09, 0x5a3b22, 0, -0.84, 0);
    boxAt(r.armW, M, 0.42, 0.78, 0.07, 0x8d949c, 0.14, -1.28, 0, { metalness: 0.4, roughness: 0.5 });
    boxAt(r.armW, M, 0.1, 0.78, 0.075, 0x6b7279, 0.32, -1.28, 0, { metalness: 0.4, roughness: 0.5 }); // dull edge
    r.armO = pivot(B, 0.05, 1.42, -0.62 * r.side);
    boxAt(r.armO, M, 0.28, 0.62, 0.28, green, 0, -0.31, 0);
    ballAt(r.armO, M, 0.17, dkGreen, 0, -0.66, 0);

    r.headY = 2.95;
    r.kind = "orc";
    r.hitY = 2.0;
    r.blobR = 1.25;
    return r;
  }

  // A fresh enemy rig of the given kind, yawed to face the knight.
  function buildEnemy(kind) {
    const r = kind === "skeleton" && BONES ? buildSkeleton() : buildOrc();
    r.root.rotation.y = Math.PI; // faces -x, toward the knight
    return r;
  }

  /* ---------- the ghost skeleton ---------- */

  // Translucent bone-white with a teal soul-glow and a fresnel rim, so the
  // edges light up and the middle stays see-through. It rides the same
  // `mats[]` contract as every other rig material: `baseEmissive` feeds the
  // hit-flash, and `baseOpacity` lets setRigAlpha fade it without losing its
  // see-through look.
  function ghostMat(mats) {
    const m = new THREE.MeshStandardMaterial({
      color: 0xd9f4ee,
      emissive: 0x1a9d8e,
      roughness: 0.55,
      metalness: 0,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    m.userData.baseEmissive = m.emissive.clone();
    m.userData.baseOpacity = 0.8;
    m.userData.ghost = true;
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n" +
          "float gRim = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.2);\n" +
          "totalEmissiveRadiance += vec3(0.25, 1.0, 0.88) * gRim * 0.95;"
      );
    };
    mats.push(m);
    return m;
  }

  // Body-space layout (mirrors experiments/ghost-skeleton-art/bake.py: the
  // bones are baked relative to these pivots, so only the pivots live here).
  const SK_SCALE = 1.15;
  const SK_HIP_Y = 0.95;
  const SK_LEG_Z = 0.2;
  const SK_SHOULDER_Y = 1.83;
  const SK_SHOULDER_Z = 0.4;
  const SK_NECK = [-0.12, 1.96];
  const SK_HAND_Y = -0.74; // grip centre, down the arm

  function bonesInto(parent, piece, mat, x, y, z) {
    for (const g of BONES[piece]) {
      const m = new THREE.Mesh(g.clone(), mat);
      m.position.set(x || 0, y || 0, z || 0);
      parent.add(m);
    }
  }

  function buildSkeleton() {
    const r = newRig(-1); // weapon arm on local -z, like the orc
    const B = r.body;
    const bone = ghostMat(r.mats);
    B.scale.setScalar(SK_SCALE); // a touch bigger than the knight, so it reads as a threat

    for (const z of [-SK_LEG_Z, SK_LEG_Z]) {
      const leg = pivot(B, 0, SK_HIP_Y, z);
      bonesInto(leg, "leg", bone);
      r.legs.push(leg);
    }
    bonesInto(B, "pelvis", bone);
    bonesInto(B, "ribcage", bone);

    const head = pivot(B, SK_NECK[0], SK_NECK[1], 0);
    head.userData.base = 0.08;
    bonesInto(head, "skull", bone);
    // soul-fire in the sockets
    const fire = stdMat(r.mats, 0x8ffff0, { emissive: 0x4ffff0, emissiveIntensity: 2.2 });
    fire.userData.baseEmissive.set(0x4ffff0);
    for (const z of [-0.085, 0.085]) addMesh(head, new THREE.SphereGeometry(0.042, 10, 8), fire, 0.3, 0.27, z);
    r.head = head;

    r.armW = pivot(B, 0, SK_SHOULDER_Y, SK_SHOULDER_Z * r.side);
    bonesInto(r.armW, "arm", bone);
    bonesInto(r.armW, "sword", stdMat(r.mats, 0xb9c4c8, { metalness: 0.5, roughness: 0.42, emissive: 0x0d3b38 }), 0.02, SK_HAND_Y, 0);
    r.armO = pivot(B, 0, SK_SHOULDER_Y, -SK_SHOULDER_Z * r.side);
    bonesInto(r.armO, "arm", bone);

    r.kind = "skeleton";
    r.ghost = true;
    r.hitY = 1.95;
    r.blobR = 1.05;
    r.headY = 3.0;
    return r;
  }

  /* ---------- Sir Fish's cart ---------- */

  // Local frame: +x is the tongue end (the way the cart is towed), +y up. The
  // wide, low, ballasted chassis is what makes it look unable to tip; the sim
  // makes that literally true. `mast` carries the rod and the bowl and is the
  // only thing that ever leans (a few degrees, from the sim's capped sway).
  function buildCart() {
    const root = new THREE.Group();
    const M = [];
    const iron = 0x2c2a33;
    const gold = 0xe4b84f;
    const cart = { root: root, mats: M, wheels: [] };
    const metal = { metalness: 0.5, roughness: 0.45 };

    boxAt(root, M, 1.24, 0.14, 0.84, iron, 0, 0.3, 0, metal); // chassis
    boxAt(root, M, 1.12, 0.05, 0.74, 0x5a3b22, 0, 0.375, 0); // plank deck
    for (const z of [-0.43, 0.43]) boxAt(root, M, 1.2, 0.03, 0.04, gold, 0, 0.33, z, { metalness: 0.4, roughness: 0.5 });
    for (const z of [-0.27, 0.27]) {
      boxAt(root, M, 0.34, 0.16, 0.2, 0x3a3846, -0.36, 0.49, z, metal); // ballast blocks
      boxAt(root, M, 0.36, 0.03, 0.22, gold, -0.36, 0.58, z, { metalness: 0.4, roughness: 0.5 });
    }
    for (const [x, z] of [[0.42, 0.47], [0.42, -0.47], [-0.42, 0.47], [-0.42, -0.47]]) {
      const wp = pivot(root, x, WHEEL_R, z);
      addMesh(wp, new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.11, 18), stdMat(M, 0x1c1a22, { roughness: 0.9 })).rotation.x = Math.PI / 2;
      addMesh(wp, new THREE.CylinderGeometry(0.08, 0.08, 0.125, 10), stdMat(M, gold, { metalness: 0.4, roughness: 0.45 })).rotation.x = Math.PI / 2;
      boxAt(wp, M, 0.27, 0.035, 0.125, 0x6d6580, 0, 0, 0); // spokes, so the rolling reads
      boxAt(wp, M, 0.035, 0.27, 0.125, 0x6d6580, 0, 0, 0);
      cart.wheels.push(wp);
    }
    // the tongue and its ring: the chain's last link hangs here (sim: hitchX 0.82, hitchY 0.34)
    boxAt(root, M, 0.4, 0.05, 0.07, iron, 0.66, 0.34, 0, metal);
    addMesh(root, new THREE.TorusGeometry(0.065, 0.02, 8, 14), stdMat(M, gold, { metalness: 0.4, roughness: 0.4 }), 0.83, 0.34, 0);

    // the rod, with gold bands, and a cradle for the bowl
    const mast = pivot(root, -0.1, MAST_Y, 0);
    cart.mast = mast;
    addMesh(mast, new THREE.CylinderGeometry(0.13, 0.18, 0.1, 14), stdMat(M, iron, metal), 0, 0.05, 0);
    addMesh(mast, new THREE.CylinderGeometry(0.035, 0.045, ROD_LEN, 10), stdMat(M, 0xaab3c2, { metalness: 0.55, roughness: 0.35 }), 0, ROD_LEN / 2, 0);
    for (const y of [0.45, 0.95, 1.45]) addMesh(mast, new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), stdMat(M, gold, { metalness: 0.4, roughness: 0.45 }), 0, y, 0);
    addMesh(mast, new THREE.CylinderGeometry(0.3, 0.1, 0.14, 18), stdMat(M, iron, metal), 0, ROD_LEN + 0.07, 0);
    addMesh(mast, new THREE.TorusGeometry(0.3, 0.02, 8, 24), stdMat(M, gold, { metalness: 0.4, roughness: 0.45 }), 0, ROD_LEN + 0.14, 0).rotation.x = Math.PI / 2;

    // the bowl: open-topped glass, water, gravel, a weed, and Sir Fish
    const bowl = pivot(mast, 0, BOWL_Y, 0);
    cart.bowl = bowl;
    const wLip = Math.acos(WATER_Y / (BOWL_R - 0.025));
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(BOWL_R, 28, 18, 0, Math.PI * 2, BOWL_LIP, Math.PI - BOWL_LIP),
      new THREE.MeshStandardMaterial({ color: 0xcfeeff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
    );
    glass.renderOrder = 3;
    const water = new THREE.Mesh(
      new THREE.SphereGeometry(BOWL_R - 0.025, 24, 16, 0, Math.PI * 2, wLip, Math.PI - wLip),
      new THREE.MeshStandardMaterial({ color: 0x4ab5ee, roughness: 0.2, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    water.renderOrder = 2;
    const top = new THREE.Mesh(
      new THREE.CircleGeometry((BOWL_R - 0.025) * Math.sin(wLip), 24),
      new THREE.MeshStandardMaterial({ color: 0x9fe4ff, roughness: 0.1, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = WATER_Y;
    top.renderOrder = 2;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(BOWL_R * Math.sin(BOWL_LIP), 0.016, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0xf2fbff, roughness: 0.2, transparent: true, opacity: 0.7 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = BOWL_R * Math.cos(BOWL_LIP);
    bowl.add(glass, water, top, rim);
    M.push(glass.material, water.material, top.material, rim.material);

    const rnd = lcg(7);
    const stones = [0xd9c9a3, 0x9aa7c2, 0xe8a7b8, 0x8fc9a0, 0xf0d98c];
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 0.2;
      const y = -Math.sqrt(Math.max(0.01, (BOWL_R - 0.03) * (BOWL_R - 0.03) - rr * rr)) + 0.03;
      ballAt(bowl, M, 0.032 + rnd() * 0.012, stones[i % stones.length], Math.cos(a) * rr, y, Math.sin(a) * rr);
    }
    for (const [x, z, t] of [[-0.13, 0.07, 0.12], [-0.08, -0.1, -0.15]]) {
      const weed = addMesh(bowl, new THREE.ConeGeometry(0.028, 0.3, 5), stdMat(M, 0x2fa84a), x, -0.2, z);
      weed.rotation.z = t;
    }

    // Sir Fish. +x is the way he faces. Orange, a little plume for the knighthood.
    const orange = { emissive: 0x4a1d00, roughness: 0.5 };
    const fish = pivot(bowl, 0, 0, 0);
    const body = ballAt(fish, M, 0.1, 0xff7a12, 0, 0, 0, orange);
    body.scale.set(1.55, 1, 0.62);
    const tailP = pivot(fish, -0.13, 0, 0);
    const tail = addMesh(tailP, new THREE.ConeGeometry(0.1, 0.17, 4), stdMat(M, 0xff9a2e, orange), -0.08, 0, 0);
    tail.rotation.z = -Math.PI / 2; // apex on the body, fan at the back
    tail.scale.set(1, 1, 0.22);
    const fin = addMesh(fish, new THREE.ConeGeometry(0.05, 0.1, 4), stdMat(M, 0xff9a2e, orange), -0.01, 0.1, 0);
    fin.scale.set(1.4, 1, 0.2);
    for (const z of [-0.058, 0.058]) {
      ballAt(fish, M, 0.03, 0xffffff, 0.11, 0.035, z, { roughness: 0.3 });
      ballAt(fish, M, 0.016, 0x101018, 0.133, 0.037, z * 1.05);
    }
    const plume = addMesh(fish, new THREE.ConeGeometry(0.025, 0.12, 5), stdMat(M, 0xc0392b), 0.08, 0.115, 0);
    plume.rotation.z = 0.5;
    cart.fish = fish;
    cart.tail = tailP;
    return cart;
  }

  // The animation contract: only these pivots are touched, so a Kenney
  // character with the same handful of pivots drops straight in.
  function pose(r, s, dt, time) {
    r.legAmp += ((s.walking ? 1 : 0) - r.legAmp) * Math.min(1, dt * 10);
    if (s.walking) r.wp += dt * WALK_CYCLE;
    const amp = r.legAmp;
    const sw = Math.sin(r.wp);
    r.legs[0].rotation.z = sw * 0.7 * amp;
    r.legs[1].rotation.z = -sw * 0.7 * amp;
    const breathe = Math.sin(time * 2.2 + r.seed) * 0.02;

    let armA = REST_ARM - sw * 0.45 * amp + breathe * 2;
    let lean = 0;
    if (s.swing !== null) {
      const t = s.swing;
      const rise = s.hitAt * 0.55;
      const UP = 3.3; // sword high and back
      const DOWN = 1.0; // sword out in front and slightly down
      if (t < rise) {
        const p = easeOut(clamp01(t / rise));
        armA = lerp(REST_ARM, UP, p);
        lean = -0.1 * p;
      } else if (t < s.hitAt) {
        const p = easeIn(clamp01((t - rise) / (s.hitAt - rise)));
        armA = lerp(UP, DOWN, p);
        lean = lerp(-0.1, 0.2, p);
      } else {
        const p = easeInOut(clamp01((t - s.hitAt) / (s.dur - s.hitAt)));
        armA = lerp(DOWN, REST_ARM, p);
        lean = lerp(0.2, 0, p);
      }
    }
    r.armW.rotation.z = armA;
    r.armO.rotation.z = sw * 0.5 * amp + 0.1 - breathe;
    if (r.capeP) r.capeP.rotation.z = 0.12 + amp * (0.18 + Math.sin(r.wp * 2) * 0.06) + Math.sin(time * 2.4) * 0.03;
    r.head.rotation.z = (s.swing !== null ? lean * 0.4 : 0) + (r.head.userData.base || 0);

    // hit reaction
    r.flash = Math.max(0, r.flash - dt * 5);
    r.recoil = Math.max(0, r.recoil - dt * 6);

    const bodyY = Math.abs(Math.cos(r.wp)) * 0.09 * amp + breathe;
    r.body.rotation.z = -lean;
    r.body.position.set(-r.recoil * 0.22, bodyY, 0);

    for (const m of r.mats) {
      m.emissive.copy(m.userData.baseEmissive).addScalar(r.flash * 0.6);
    }
  }

  function setRigAlpha(r, a) {
    const solid = a >= 0.999;
    for (const m of r.mats) {
      const base = m.userData.baseOpacity || 1; // ghost bone stays see-through at full alpha
      m.transparent = !solid || base < 1;
      m.opacity = a * base;
    }
    r.root.visible = a > 0.003;
  }

  /* ---------- turning a dead fighter into ragdoll parts ---------- */

  // Parts a rig falls apart into at death. The limbs are already pivots
  // (legs[2], armW, armO, head); everything else under `body` (torso, belt,
  // pads, cape...) is gathered into one `core` group first.
  function rigParts(r) {
    const limbs = [
      ["legB", r.legs[0]],
      ["legF", r.legs[1]],
      ["armW", r.armW],
      ["armO", r.armO],
      ["head", r.head],
    ];
    const keep = new Set(limbs.map((l) => l[1]));
    const core = new THREE.Group();
    r.body.add(core);
    keep.add(core);
    for (const ch of r.body.children.slice()) if (!keep.has(ch)) core.add(ch);
    return [["core", core]].concat(limbs);
  }

  // World-space facts about an object right now, used to turn it into a body:
  // its bounds, where its origin sits, and the rotation / scale to keep.
  function measure(obj) {
    obj.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(obj);
    return {
      c: box.getCenter(new THREE.Vector3()),
      size: box.getSize(new THREE.Vector3()),
      origin: obj.getWorldPosition(new THREE.Vector3()),
      q0: obj.getWorldQuaternion(new THREE.Quaternion()),
      scale0: obj.getWorldScale(new THREE.Vector3()),
    };
  }

  /* ---------- the game ---------- */

  class Hall {
    constructor(root) {
      this.root = root;
      this.el = {};
      root.querySelectorAll("[data-hc]").forEach((n) => {
        this.el[n.getAttribute("data-hc")] = n;
      });
      this.listeners = [];
      this.destroyed = false;
      this.props = [];
      this.flames = [];
      this.sparks = [];
      this.numbers = [];
      this.fx = []; // loot + magic dust particles
      this.sets = new Map(); // ragdoll group id -> { mats, flash, x, z } for the dead orc's parts
      this.time = 0;
      this.acc = 0;
      this.last = 0;
      this.best = readBest();
      this.gold = 0;
      this.hitstop = 0; // real seconds the world is frozen
      this.slowT = 0; // real seconds of slow-mo left
      this.dtScaled = 0;
      this.lastPoofX = 0;
      this.shake = 0; // trauma 0..1
      this.flashA = 0;
      this.calm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      // no bones loaded (or ?foe=orc) -> orcs only; ?foe=skeleton forces ghosts
      const cfg = Object.assign({}, Sim.CONFIG);
      const foe = new URLSearchParams(window.location.search).get("foe");
      if (foe === "skeleton" || foe === "orc") cfg.enemyMix = [[foe, 1]];
      if (!BONES) cfg.enemyMix = [["orc", 1]];
      this.world = new Sim.World({ seed: (Math.random() * 1e9) | 0, config: cfg });
      this.rd = new Ragdoll.Ragdoll({ rng: Math.random, config: { xMax: 6.6 } });

      this.hookOff = { x: 0, y: 0.78, z: -0.43 }; // the belt hook, relative to the knight's feet
      this.hookWorld = { x: 0, y: 0, z: 0 };

      this.setupRenderer();
      this.buildHall();
      this.buildFighters();
      this.buildTow();
      this.buildBars();

      this.el.best.textContent = this.best;
      this.listen(this.el.menu, "click", () => {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      });
      this.frame = this.frame.bind(this);
      this.raf = requestAnimationFrame(this.frame);
    }

    listen(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      this.listeners.push([target, type, fn, opts]);
    }

    /* ----- renderer ----- */

    setupRenderer() {
      const coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      this.renderer = new THREE.WebGLRenderer({
        antialias: !coarse,
        alpha: true, // the CSS gradient behind the canvas is the void around the diorama
        powerPreference: coarse ? "default" : "high-performance",
        failIfMajorPerformanceCaveat: false,
      });
      if (!this.renderer.getContext()) throw new Error("WebGL context could not be created");
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
      this.canvas = this.renderer.domElement;
      this.root.insertBefore(this.canvas, this.root.firstChild);

      this.listen(this.canvas, "webglcontextlost", (e) => {
        e.preventDefault();
        console.error("Riffle & Raid: WebGL context lost.", e.statusMessage || "(no statusMessage given)");
        this.onContextLost();
      });

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
      this.camTarget = new THREE.Vector3(0.1, 1.45, 0);

      this.scene.add(new THREE.HemisphereLight(0xb8c0f0, 0x4a3550, 1.0));
      const key = new THREE.DirectionalLight(0xffd9a8, 1.5);
      key.position.set(-4, 9, 7);
      this.scene.add(key);
      this.fightLight = new THREE.PointLight(0xff9a50, 26, 13, 2);
      this.fightLight.position.set(0.1, 3.1, 2.4);
      this.scene.add(this.fightLight);

      this.resize();
      const onResize = () => this.resize();
      this.listen(window, "resize", onResize);
      this.listen(window, "orientationchange", onResize);
    }

    resize() {
      const w = Math.max(1, this.root.clientWidth);
      const h = Math.max(1, this.root.clientHeight);
      this.w = w;
      this.h = h;
      this.camera.aspect = w / h;
      this.renderer.setSize(w, h);

      // Frame a fixed length of hallway (so the orc's fade-in spot is always on
      // screen) but never less than the slab's height, then park the camera on
      // a steep yaw (CAM_AZIMUTH_DEG): the corridor runs diagonally across the
      // screen and recedes to the right. The hallway axis only covers
      // cos(az) of its length on screen, so the framing width shrinks to match.
      const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
      const portrait = this.camera.aspect < 1;
      const az = (CAM_AZIMUTH_DEG * Math.PI) / 180;
      // (portrait also slides the view left a little so Sir Fish's cart, which
      // trails the knight, stays on screen beside him)
      const halfW = (portrait ? 4.9 : 5.8) * Math.cos(az) + 1.3;
      const halfH = 4.0;
      const dist = Math.max(halfW / (tanV * this.camera.aspect), halfH / tanV);
      // a portrait phone has height to spare, so look down on the diorama more
      const pitch = ((portrait ? 26 : 17) * Math.PI) / 180;
      const tgt = this.camTarget.clone();
      if (portrait) tgt.x -= 0.8;
      this.camera.position.set(
        tgt.x - Math.sin(az) * Math.cos(pitch) * dist,
        tgt.y + Math.sin(pitch) * dist,
        tgt.z + Math.cos(az) * Math.cos(pitch) * dist
      );
      this.camera.lookAt(tgt);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrix();
      this.camBase = this.camera.position.clone();
      this.camRight = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      this.camUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    }

    /* ----- the diorama hallway ----- */

    buildHall() {
      const S = this.scene;
      const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

      const floorTex = makeFloorTexture();
      floorTex.repeat.set(HALL_LEN / PERIOD, 1);
      floorTex.anisotropy = aniso;
      this.floorTex = floorTex;

      const wallTex = makeWallTexture();
      wallTex.repeat.set(HALL_LEN / PERIOD, 1);
      wallTex.anisotropy = aniso;
      this.wallTex = wallTex;

      // the slab's front edge reuses the wall bricks at the same world scale
      const frontTex = wallTex.clone();
      frontTex.needsUpdate = true;
      frontTex.repeat.set(HALL_LEN / PERIOD, SLAB_H / WALL_H);
      frontTex.anisotropy = aniso;
      this.frontTex = frontTex;

      const std = (opts) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, opts));

      // tabletop + plinth
      const table = new THREE.Mesh(new THREE.PlaneGeometry(160, 80), std({ color: 0x1d1728 }));
      table.rotation.x = -Math.PI / 2;
      table.position.y = -1.45;
      S.add(table);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(HALL_LEN + 2, 0.55, HALL_D + 0.7), std({ color: 0x3d2a22 }));
      plinth.position.y = -1.18;
      S.add(plinth);

      // slab body, floor top, brick front edge
      const slab = new THREE.Mesh(new THREE.BoxGeometry(HALL_LEN, SLAB_H, HALL_D), std({ color: 0x4a4458 }));
      slab.position.y = -SLAB_H / 2;
      S.add(slab);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALL_LEN, HALL_D), std({ map: floorTex }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = 0.002;
      S.add(floor);
      const front = new THREE.Mesh(new THREE.PlaneGeometry(HALL_LEN, SLAB_H), std({ map: frontTex }));
      front.position.set(0, -SLAB_H / 2, HALL_D / 2 + 0.002);
      S.add(front);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(HALL_LEN, 0.1, 0.18), std({ color: 0x6d6580 }));
      lip.position.set(0, 0.04, HALL_D / 2 + 0.02);
      S.add(lip);

      // back wall + cap stones
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(HALL_LEN, WALL_H), std({ map: wallTex }));
      wall.position.set(0, WALL_H / 2, -HALL_D / 2);
      S.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(HALL_LEN, 0.28, 0.7), std({ color: 0x6d6580 }));
      cap.position.set(0, WALL_H + 0.08, -HALL_D / 2 + 0.1);
      S.add(cap);
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(HALL_LEN, 0.3, 0.2), std({ color: 0x3a3548 }));
      skirt.position.set(0, 0.15, -HALL_D / 2 + 0.1);
      S.add(skirt);

      // recycled props, one per PERIOD along the wall
      const stone = std({ color: 0x7b7490 });
      const wood = std({ color: 0x4b3222 });
      const iron = std({ color: 0x2c2a33, metalness: 0.5, roughness: 0.5 });
      const flameOuter = new THREE.MeshBasicMaterial({ color: 0xff7a1c });
      const flameInner = new THREE.MeshBasicMaterial({ color: 0xffd36a });
      // a flat plane laid on the wall: a billboard sprite would slice into the
      // wall at the camera's angle and leave a hard diagonal edge
      const glowMat = new THREE.MeshBasicMaterial({
        map: makeGlowTexture("rgba(255,170,80,0.8)", "rgba(255,120,30,0)"),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      });
      const glowGeo = new THREE.PlaneGeometry(1, 1);
      const bannerMats = [std({ color: 0x9c2a35 }), std({ color: 0x2b4f94 })];
      const trimMat = std({ color: 0xe4b84f, metalness: 0.3, roughness: 0.5 });

      const zWall = -HALL_D / 2;
      const slots = WRAP / PERIOD;
      for (let i = 0; i < slots; i++) {
        const base = -WRAP / 2 + i * PERIOD;

        // pillar
        const pil = new THREE.Group();
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.62, WALL_H, 0.5), stone);
        shaft.position.set(0, WALL_H / 2, zWall + 0.25);
        const footB = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.66), stone);
        footB.position.set(0, 0.17, zWall + 0.33);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.66), stone);
        head.position.set(0, WALL_H - 0.5, zWall + 0.33);
        pil.add(shaft, footB, head);
        this.addProp(pil, base);

        // ceiling beam jutting out of the cutaway
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, HALL_D * 0.62), wood);
        beam.position.set(0, WALL_H - 0.32, zWall + HALL_D * 0.31);
        this.addProp(beam, base);

        // torch (bracket, flame, glow)
        const torch = new THREE.Group();
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), iron);
        bracket.position.set(0, 1.9, zWall + 0.2);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.18, 8), iron);
        cup.position.set(0, 2.2, zWall + 0.26);
        const fo = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.5, 8), flameOuter);
        fo.position.set(0, 2.5, zWall + 0.26);
        const fi = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 8), flameInner);
        fi.position.set(0, 2.44, zWall + 0.26);
        const glow = new THREE.Mesh(glowGeo, glowMat);
        glow.scale.set(3.4, 3.4, 1);
        glow.position.set(0, 2.45, zWall + 0.03);
        torch.add(bracket, cup, fo, fi, glow);
        this.addProp(torch, base + PERIOD / 2);
        this.flames.push({ outer: fo, inner: fi, glow: glow, phase: i * 1.7 });

        // banner between torch and the next pillar
        const ban = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.07), trimMat);
        rod.position.set(0, 3.45, zWall + 0.12);
        const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.6, 0.04), bannerMats[i % 2]);
        cloth.position.set(0, 2.62, zWall + 0.1);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.43, 0.4, 3), bannerMats[i % 2]);
        tip.rotation.z = Math.PI;
        tip.scale.set(1, 1, 0.1);
        tip.position.set(0, 1.62, zWall + 0.1);
        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.05), trimMat);
        crest.rotation.z = Math.PI / 4;
        crest.position.set(0, 2.75, zWall + 0.14);
        ban.add(rod, cloth, tip, crest);
        this.addProp(ban, base + PERIOD * 0.8);
      }

      // drifting dust, warm in the torchlight
      const N = 70;
      const pos = new Float32Array(N * 3);
      const rnd = lcg(5);
      for (let i = 0; i < N; i++) {
        pos[i * 3] = (rnd() - 0.5) * 14;
        pos[i * 3 + 1] = rnd() * 4;
        pos[i * 3 + 2] = (rnd() - 0.5) * 4.4;
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.dust = new THREE.Points(
        dg,
        new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.05, transparent: true, opacity: 0.55, depthWrite: false })
      );
      this.dustPos = pos;
      S.add(this.dust);
    }

    addProp(obj, x0) {
      this.scene.add(obj);
      this.props.push({ obj: obj, x0: x0 });
    }

    /* ----- fighters ----- */

    buildFighters() {
      const S = this.scene;
      const blobTex = makeGlowTexture("rgba(0,0,0,0.65)", "rgba(0,0,0,0)");
      const blobGeo = new THREE.CircleGeometry(1, 20);
      const mkBlob = (radius) => {
        const m = new THREE.Mesh(
          blobGeo,
          new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })
        );
        m.rotation.x = -Math.PI / 2;
        m.scale.setScalar(radius);
        m.position.y = 0.012;
        S.add(m);
        return m;
      };

      this.knightRig = buildKnight();
      this.knightRig.blob = mkBlob(0.95);
      S.add(this.knightRig.root);

      this.mkBlob = mkBlob;
      this.orcRig = buildEnemy("orc");
      this.orcRig.blob = mkBlob(this.orcRig.blobR);
      S.add(this.orcRig.root);
      setRigAlpha(this.orcRig, 0);
      this.orcRig.blob.visible = false;

      // shared bits for impact sparks
      this.sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
      this.sparkMats = [
        new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
        new THREE.MeshBasicMaterial({ color: 0xff9a3c }),
      ];

      // loot and dust shared by every poof
      this.dustGeo = new THREE.OctahedronGeometry(0.07, 0);
      this.dustMats = DUST_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c }));
      this.ghostDustMats = GHOST_DUST_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c }));
      this.ghostSparkMats = [new THREE.MeshBasicMaterial({ color: 0xc8fff6 }), new THREE.MeshBasicMaterial({ color: 0x4fe8d2 })];
      this.coinGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.035, 14);
      this.coinMat = new THREE.MeshStandardMaterial({
        color: 0xffc83a,
        emissive: 0x7a5200,
        metalness: 0.6,
        roughness: 0.32,
      });
      this.poofMat = new THREE.SpriteMaterial({
        map: makeGlowTexture("rgba(255,232,150,1)", "rgba(255,170,60,0)"),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });

      this.ghostPoofMat = new THREE.SpriteMaterial({
        map: makeGlowTexture("rgba(190,255,245,1)", "rgba(60,200,190,0)"),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });

      // one instanced blob shadow for every piece of debris
      this.shadows = new THREE.InstancedMesh(
        new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }),
        MAX_SHADOWS
      );
      this.shadows.count = 0;
      this.shadows.frustumCulled = false;
      S.add(this.shadows);
      this.dummy = new THREE.Object3D();
      this.qa = new THREE.Quaternion();
      this.qb = new THREE.Quaternion();
      this.qc = new THREE.Quaternion();
      this.vtmp = new THREE.Vector3();
      this.AX = new THREE.Vector3(1, 0, 0);
      this.AY = new THREE.Vector3(0, 1, 0);
      this.AZ = new THREE.Vector3(0, 0, 1);
    }

    /* ----- Sir Fish: cart, chain, nameplate ----- */

    buildTow() {
      const S = this.scene;
      const kr = this.knightRig;
      const k = this.world.knight;

      this.tow = new Tow.Tow();
      this.cart = buildCart();
      const blob = this.mkBlob(1);
      S.remove(blob);
      blob.scale.set(0.98, 0.72, 1);
      blob.position.set(0, 0.012, 0);
      this.cart.root.add(blob);
      S.add(this.cart.root);

      // chain: one instanced oval link per segment, alternate links turned a
      // quarter so they interlock
      const linkGeo = new THREE.TorusGeometry(0.05, 0.014, 6, 14);
      const linkMat = new THREE.MeshStandardMaterial({ color: 0xb4bccb, metalness: 0.5, roughness: 0.38 });
      this.chain = new THREE.InstancedMesh(linkGeo, linkMat, this.tow.n);
      this.chain.frustumCulled = false;
      S.add(this.chain);
      this.linkQ = new THREE.Quaternion();
      this.linkTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      this.linkDir = new THREE.Vector3();
      this.linkScale = new THREE.Vector3(LINK_STRETCH, 1, 1);
      this.linkPos = new THREE.Vector3();

      // lay the tow out behind the knight, where the hook is right now
      kr.root.position.set(k.x, 0, FIGHT_Z);
      kr.root.updateMatrixWorld(true);
      this.measureHook();
      this.tow.reset({ x: this.hookWorld.x + this.world.scroll, y: this.hookWorld.y, z: this.hookWorld.z });

      const plate = document.createElement("div");
      plate.className = "hc-plate";
      plate.textContent = "Sir Fish";
      this.el.overlay.appendChild(plate);
      this.plate = plate;
      this.v = new THREE.Vector3(); // toScreen scratch (buildBars is after us)
      this.syncTow(0);
    }

    // The belt hook in world space (and relative to the knight, for the sim).
    measureHook() {
      const k = this.world.knight;
      this.knightRig.hook.getWorldPosition(this.vtmp);
      this.hookWorld.x = this.vtmp.x;
      this.hookWorld.y = this.vtmp.y;
      this.hookWorld.z = this.vtmp.z;
      this.hookOff.x = this.vtmp.x - k.x;
      this.hookOff.y = this.vtmp.y;
      this.hookOff.z = this.vtmp.z - FIGHT_Z;
    }

    // One fixed step of chain and cart, in the floor frame (see tow.js).
    stepTow() {
      const w = this.world;
      const o = this.hookOff;
      this.tow.step(STEP, { x: w.knight.x + w.scroll + o.x, y: o.y, z: FIGHT_Z + o.z });
    }

    syncTow(dt) {
      const t = this.tow;
      const sc = this.world.scroll;
      const c = t.cart;
      const cr = this.cart;

      cr.root.position.set(c.x - sc, 0, c.z);
      cr.root.rotation.y = -c.heading;
      for (const wp of cr.wheels) wp.rotation.z = -c.wheel / WHEEL_R;
      // the rod leans a few degrees with the cart's lurches (capped in the sim)
      cr.mast.rotation.z = -t.sway.f;
      cr.mast.rotation.x = t.sway.s;
      // Sir Fish: lazy circles, sloshing a little the other way when the cart lurches
      const ph = this.time * 1.5;
      const rr = 0.17;
      const sx = Math.max(-0.1, Math.min(0.1, t.sway.f * 1.3));
      const sz = Math.max(-0.1, Math.min(0.1, t.sway.s * 1.3));
      cr.fish.position.set(Math.cos(ph) * rr + sx, -0.06 + Math.sin(this.time * 1.9) * 0.035, Math.sin(ph) * rr + sz);
      cr.fish.rotation.y = -(ph + Math.PI / 2);
      cr.fish.rotation.z = Math.cos(this.time * 1.9) * 0.08;
      cr.tail.rotation.y = Math.sin(this.time * 9) * 0.5;

      // chain: link i spans point i -> i+1; the first point is the hook as drawn right now
      const P = t.p;
      const n = t.n;
      const D = this.dummy;
      const h = this.hookWorld;
      for (let i = 0; i < n; i++) {
        const ax = i === 0 ? h.x : P[i].x - sc;
        const ay = i === 0 ? h.y : P[i].y;
        const az = i === 0 ? h.z : P[i].z;
        const bx = P[i + 1].x - sc;
        const dx = bx - ax;
        const dy = P[i + 1].y - ay;
        const dz = P[i + 1].z - az;
        this.linkDir.set(dx, dy, dz);
        if (this.linkDir.lengthSq() < 1e-10) this.linkDir.set(1, 0, 0);
        this.linkDir.normalize();
        this.linkQ.setFromUnitVectors(this.AX, this.linkDir);
        if (i % 2) this.linkQ.multiply(this.linkTurn);
        D.position.set(ax + dx / 2, ay + dy / 2, az + dz / 2);
        D.quaternion.copy(this.linkQ);
        D.scale.copy(this.linkScale);
        D.updateMatrix();
        this.chain.setMatrixAt(i, D.matrix);
      }
      this.chain.instanceMatrix.needsUpdate = true;
      D.scale.set(1, 1, 1);

      // nameplate over the bowl
      const pp = this.toScreen(c.x - sc - 0.1, PLATE_Y, c.z);
      const half = this.plate.offsetWidth / 2;
      const px = Math.max(half + 6, Math.min(this.w - half - 6, pp.x)); // never clipped by the screen edge
      this.plate.style.transform = "translate(" + px.toFixed(1) + "px," + pp.y.toFixed(1) + "px) translate(-50%,-100%)";
    }

    /* ----- HUD bits ----- */

    buildBars() {
      const mk = (cls, name) => {
        const d = document.createElement("div");
        d.className = "hc-bar " + cls;
        d.innerHTML =
          '<div class="hc-bar-name"></div><div class="hc-bar-track"><div class="hc-bar-fill"></div></div>';
        d.firstChild.textContent = name;
        this.el.overlay.appendChild(d);
        return { el: d, fill: d.querySelector(".hc-bar-fill") };
      };
      // the bars lean away from each other so they don't pile up when the
      // fighters are close together (or small, on a phone)
      this.barK = mk("hc-bar--knight", this.world.knight.name);
      this.barK.shift = -0.3;
      this.barO = mk("hc-bar--orc", this.world.cfg.orc.name);
      this.barO.shift = 0.3;
      this.barO.el.style.opacity = "0";
      this.v = new THREE.Vector3();
    }

    toScreen(x, y, z) {
      this.v.set(x, y, z).project(this.camera);
      return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (-this.v.y * 0.5 + 0.5) * this.h };
    }

    floatNumber(text, cls, x, y, z) {
      const p = this.toScreen(x, y, z);
      const d = document.createElement("div");
      d.className = "hc-dmg " + cls;
      d.textContent = text;
      d.style.left = p.x + (Math.random() - 0.5) * 36 + "px";
      d.style.top = p.y + "px";
      d.addEventListener("animationend", () => d.remove());
      setTimeout(() => d.remove(), 1600); // animationend never fires in a hidden tab
      this.el.overlay.appendChild(d);
    }

    burst(x, y, z) {
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(this.sparkGeo, this.sparkMats[i % 2]);
        m.position.set(x, y, z);
        this.scene.add(m);
        const a = Math.random() * Math.PI * 2;
        const sp = 1.2 + Math.random() * 2.4;
        this.sparks.push({
          mesh: m,
          vx: Math.cos(a) * sp,
          vy: 1.5 + Math.random() * 2.5,
          vz: Math.sin(a) * sp * 0.6,
          life: 0.45 + Math.random() * 0.25,
        });
      }
    }

    /* ----- per-frame ----- */

    handleEvents() {
      const w = this.world;
      for (const e of w.drainEvents()) {
        if (e.type === "hit") {
          const toOrc = e.to === "orc";
          const rig = toOrc ? this.orcRig : this.knightRig;
          const f = toOrc ? w.orc || { x: 0 } : w.knight;
          rig.flash = 1;
          rig.recoil = 1;
          const hy = toOrc ? rig.hitY : 1.5;
          this.floatNumber(String(e.dmg), toOrc ? (rig.ghost ? "hc-dmg--ghost" : "hc-dmg--orc") : "hc-dmg--knight", f.x, hy + 0.9, FIGHT_Z);
          this.burst(f.x, hy, FIGHT_Z + 0.4);
        } else if (e.type === "heal") {
          this.floatNumber("+" + e.amount, "hc-dmg--heal", w.knight.x, 2.6, FIGHT_Z);
        } else if (e.type === "death") {
          this.el.kills.textContent = e.kills;
          if (e.kills > this.best) {
            this.best = e.kills;
            this.el.best.textContent = this.best;
            writeBest(this.best);
          }
          this.blowUpOrc(e);
        } else if (e.type === "spawn") {
          // fresh enemy: swap the rig if the kind changed, and reset it so
          // nothing carries over from the last corpse
          this.setEnemyKind(e.kind || "orc", e.name);
          const r = this.orcRig;
          r.flash = 0;
          r.recoil = 0;
          r.wp = 0;
        }
      }
      this.handleRagdollEvents();
    }

    setEnemyKind(kind, name) {
      let rig = this.orcRig;
      if (rig.kind !== kind) {
        const fresh = buildEnemy(kind);
        fresh.blob = rig.blob;
        fresh.blob.scale.setScalar(fresh.blobR);
        this.scene.remove(rig.root);
        rig.root.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        for (const m of rig.mats) m.dispose();
        this.scene.add(fresh.root);
        setRigAlpha(fresh, 0);
        this.orcRig = rig = fresh;
      }
      this.barO.el.classList.toggle("hc-bar--ghost", !!rig.ghost);
      if (name) this.barO.el.firstChild.textContent = name;
    }

    /* ----- the dead orc: parts -> ragdoll -> burst -> poof ----- */

    // Swap the live orc rig for physics bodies and throw them. The rig's
    // pivots (core, head, both arms, both legs) become one body each, pinned
    // together at the joints; each body also knows its individual meshes so
    // the burst can break it into chunks.
    blowUpOrc(e) {
      const rig = this.orcRig;
      const S = this.scene;
      rig.root.updateMatrixWorld(true);

      // detach every part from the rig first (attach() keeps the world
      // transform) so the core's bounds don't include the head
      const parts = rigParts(rig);
      for (const [, obj] of parts) S.attach(obj);

      const g = this.rd.createGroup();
      const made = [];
      for (const [name, obj] of parts) {
        const m = measure(obj);
        const meshes = [];
        obj.traverse((o) => {
          if (o.isMesh) meshes.push(o);
        });
        const children = meshes.map((mesh) => {
          const mm = measure(mesh);
          return {
            ox: mm.c.x - m.c.x,
            oy: mm.c.y - m.c.y,
            oz: mm.c.z - m.c.z,
            hx: Math.max(0.035, (mm.size.x / 2) * SHAPE_FIT),
            hy: Math.max(0.035, (mm.size.y / 2) * SHAPE_FIT),
            data: { obj: mesh, q0: mm.q0, scale0: mm.scale0, off0: mm.origin.clone().sub(mm.c) },
          };
        });
        const body = this.rd.addBody(g, {
          tag: name,
          core: name === "core",
          x: m.c.x,
          y: m.c.y,
          z: m.c.z,
          hx: Math.max(0.06, (m.size.x / 2) * SHAPE_FIT),
          hy: Math.max(0.06, (m.size.y / 2) * SHAPE_FIT),
          children: children,
          data: { obj: obj, q0: m.q0, scale0: m.scale0, off0: m.origin.clone().sub(m.c) },
        });
        made.push({ name, body, origin: m.origin });
      }
      const core = made[0].body;
      for (const p of made.slice(1)) this.rd.joint(g, core, p.body, p.origin.x, p.origin.y);

      // thrown away from the knight, tumbling backward; harder blows throw harder
      const power = 0.9 + (0.2 * ((e.dmg || 18) - 14)) / 8;
      this.rd.launch(g, { vx: e.dir * LAUNCH_SPEED * power, vy: LAUNCH_UP, w: -e.dir * LAUNCH_SPIN });

      this.sets.set(g.id, { mats: rig.mats, ghost: !!rig.ghost, flash: Math.max(1, rig.flash), x: e.x, z: core.z });
      rig.blob.visible = false;
      rig.root.visible = false;
      S.remove(rig.root);

      // a fresh orc rig for the next fight (the old materials belong to the parts now)
      const fresh = buildEnemy(rig.kind);
      fresh.blob = rig.blob;
      S.add(fresh.root);
      setRigAlpha(fresh, 0);
      this.orcRig = fresh;

      if (!this.calm) {
        this.hitstop = HITSTOP;
        this.slowT = SLOWMO_TIME;
        this.addShake(0.35);
      }
    }

    handleRagdollEvents() {
      for (const e of this.rd.drainEvents()) {
        if (e.type === "burst") {
          const set = this.sets.get(e.group);
          if (set) set.flash = 1;
          this.fightLight.userData.kick = 1;
          const gh = !!(set && set.ghost);
          this.spawnPoof(e.x, e.y, e.z, 1.5, gh);
          this.burstSparks(e.x, e.y, e.z, 26, gh);
          if (!this.calm) {
            this.hitstop = Math.max(this.hitstop, BURST_HITSTOP);
            this.addShake(0.7);
            this.flashA = 0.35;
          }
        } else if (e.type === "split") {
          // the part's meshes become loose chunks of their own
          for (const c of e.chunks) this.scene.attach(c.data.obj);
          this.scene.remove(e.data.obj);
        } else if (e.type === "poof") {
          const o = e.data.obj;
          this.scene.remove(o);
          if (o.geometry) o.geometry.dispose();
          const gh = !!(this.sets.get(e.group) || {}).ghost;
          this.spawnPoof(e.x, e.y, e.z, 0.45 + e.size * 2.2, gh);
          this.spawnLoot(e.x, e.y, e.z, e.value, e.size, gh);
          if (e.value > 0) this.addGold(e.value);
        } else if (e.type === "done") {
          const set = this.sets.get(e.group);
          if (set) {
            for (const m of set.mats) m.dispose();
            this.sets.delete(e.group);
          }
          if (e.gold > 0) this.floatNumber("+" + e.gold + " gold", "hc-dmg--gold", this.lastPoofX, 1.6, FIGHT_Z);
        }
      }
    }

    addGold(n) {
      this.gold += n;
      this.el.gold.textContent = this.gold;
      const w = this.el.goldWrap;
      w.classList.remove("hc-pop");
      void w.offsetWidth; // restart the pop animation
      w.classList.add("hc-pop");
    }

    addShake(a) {
      this.shake = Math.min(1, this.shake + a);
    }

    // Glow pop at a poof / burst point.
    spawnPoof(x, y, z, size, ghost) {
      this.lastPoofX = x;
      if (this.fx.length > MAX_FX) return;
      const sp = new THREE.Sprite(ghost ? this.ghostPoofMat : this.poofMat);
      sp.position.set(x, y + 0.1, z);
      sp.renderOrder = 20;
      this.scene.add(sp);
      this.fx.push({ mesh: sp, kind: "glow", life: 0.3, life0: 0.3, s0: size, vx: 0, vy: 0, vz: 0, g: 0 });
    }

    // Gold coins hop out of big pieces; every piece sheds magic dust.
    // A ghost's pieces shed soul-light instead: cool motes that drift upward
    // rather than fall.
    spawnLoot(x, y, z, value, size, ghost) {
      if (this.fx.length > MAX_FX) return;
      const dust = Math.round((5 + size * 14) * (this.calm ? 0.5 : 1));
      const mats = ghost ? this.ghostDustMats : this.dustMats;
      for (let i = 0; i < dust; i++) {
        const m = new THREE.Mesh(this.dustGeo, mats[(Math.random() * mats.length) | 0]);
        m.position.set(x, y, z);
        const a = Math.random() * Math.PI * 2;
        const sp = 0.6 + Math.random() * 1.8;
        const life = (0.5 + Math.random() * 0.5) * (ghost ? 1.5 : 1);
        this.scene.add(m);
        this.fx.push({
          mesh: m, kind: "dust", life: life, life0: life, s0: 0.5 + Math.random() * 0.9,
          vx: Math.cos(a) * sp * (ghost ? 0.6 : 1), vy: ghost ? 0.5 + Math.random() * 1.6 : 0.8 + Math.random() * 2.2,
          vz: Math.sin(a) * sp * 0.7 * (ghost ? 0.6 : 1), g: ghost ? -0.5 : 3.2,
          sx: Math.random() * 6, sy: Math.random() * 6,
        });
      }
      const coins = Math.min(4, Math.ceil(value / 2));
      for (let i = 0; i < (value > 0 ? coins : 0); i++) {
        const m = new THREE.Mesh(this.coinGeo, this.coinMat);
        m.position.set(x, Math.max(0.15, y), z);
        const a = Math.random() * Math.PI * 2;
        const sp = 0.5 + Math.random() * 1.4;
        const life = 0.85 + Math.random() * 0.4;
        this.scene.add(m);
        this.fx.push({
          mesh: m, kind: "coin", life: life, life0: life, s0: 1,
          vx: Math.cos(a) * sp, vy: 3 + Math.random() * 2.5, vz: Math.sin(a) * sp * 0.6, g: 14,
          floor: 0.06, bounce: 0.5, sx: 7 + Math.random() * 8, sy: 3 + Math.random() * 5,
        });
      }
    }

    burstSparks(x, y, z, n, ghost) {
      const mats = ghost ? this.ghostSparkMats : this.sparkMats;
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(this.sparkGeo, mats[i % 2]);
        m.position.set(x, y, z);
        this.scene.add(m);
        const a = Math.random() * Math.PI * 2;
        const sp = 2 + Math.random() * 5;
        this.sparks.push({
          mesh: m,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp + 1.5,
          vz: (Math.random() - 0.5) * sp,
          life: 0.4 + Math.random() * 0.4,
        });
      }
    }

    // Put every live body's mesh where physics says it is.
    syncGibs() {
      const sh = this.shadows;
      let n = 0;
      const D = this.dummy;
      for (const b of this.rd.bodies) {
        const d = b.data;
        if (!d) continue;
        this.qa.setFromAxisAngle(this.AZ, b.ang);
        if (b.tilt || b.yaw) {
          this.qb.setFromAxisAngle(this.AX, b.tilt);
          this.qc.setFromAxisAngle(this.AY, b.yaw);
          this.qa.multiply(this.qb).multiply(this.qc);
        }
        const o = d.obj;
        o.quaternion.copy(this.qa).multiply(d.q0);
        this.vtmp.copy(d.off0).multiplyScalar(b.scale).applyQuaternion(this.qa);
        o.position.set(b.x + this.vtmp.x, b.y + this.vtmp.y, b.z + this.vtmp.z);
        o.scale.copy(d.scale0).multiplyScalar(b.scale);

        // blob shadow, tighter and fainter the higher the piece is
        if (b.post && n < MAX_SHADOWS) {
          const hgt = Math.max(0, b.y - b.hy);
          const r = Math.max(0.1, b.size * 1.6) * b.scale * (1 - Math.min(0.55, hgt * 0.14));
          D.position.set(b.x, 0.014, b.z);
          D.scale.set(r, 1, r);
          D.updateMatrix();
          sh.setMatrixAt(n++, D.matrix);
        }
      }
      sh.count = n;
      sh.instanceMatrix.needsUpdate = true;

      // hot white flash on the parts, fading
      for (const set of this.sets.values()) {
        set.flash = Math.max(0, set.flash - this.dtScaled * 5);
        for (const m of set.mats) m.emissive.copy(m.userData.baseEmissive).addScalar(set.flash * 0.7);
      }
    }

    stepFx(dt) {
      for (let i = this.fx.length - 1; i >= 0; i--) {
        const f = this.fx[i];
        f.life -= dt;
        const m = f.mesh;
        if (f.life <= 0) {
          this.scene.remove(m);
          this.fx.splice(i, 1);
          continue;
        }
        f.vy -= f.g * dt;
        m.position.x += f.vx * dt;
        m.position.y += f.vy * dt;
        m.position.z += f.vz * dt;
        if (f.floor != null && m.position.y < f.floor) {
          m.position.y = f.floor;
          if (f.vy < 0) f.vy *= -f.bounce;
          f.vx *= 0.7;
          f.vz *= 0.7;
          f.sx *= 0.6;
          f.sy *= 0.6;
        }
        const k = f.life / f.life0;
        if (f.kind === "glow") {
          const sc = f.s0 * Math.sin(Math.PI * (1 - k));
          m.scale.set(sc, sc, 1);
        } else {
          m.rotation.x += f.sx * dt;
          m.rotation.z += f.sy * dt;
          m.scale.setScalar(f.s0 * Math.min(1, k * (f.kind === "coin" ? 4 : 2.5)));
        }
      }
    }

    stepShake(dt) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
      this.flashA = Math.max(0, this.flashA - dt * 3.2);
      const kick = this.fightLight.userData.kick || 0;
      this.fightLight.userData.kick = Math.max(0, kick - dt * 5);
      this.el.flash.style.opacity = this.flashA > 0.01 ? this.flashA.toFixed(3) : "0";
    }

    syncScenery(dt) {
      const sc = this.world.scroll;
      this.floorTex.offset.x = sc / PERIOD;
      this.wallTex.offset.x = sc / PERIOD;
      this.frontTex.offset.x = sc / PERIOD;
      for (const p of this.props) p.obj.position.x = wrap(p.x0 - sc, WRAP);
      for (const f of this.flames) {
        const k = 1 + 0.16 * Math.sin(this.time * 13 + f.phase) + 0.08 * Math.sin(this.time * 31 + f.phase * 2);
        f.outer.scale.set(1, k, 1);
        f.inner.scale.set(1, 1.1 - (k - 1) * 0.8, 1);
        f.glow.scale.setScalar(3.2 + (k - 1) * 1.6);
      }
      const arr = this.dustPos;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += dt * (0.12 + (i % 7) * 0.02);
        arr[i] -= dt * (this.world.phase === "walk" ? 0.9 : 0.05);
        if (arr[i + 1] > 4.2) arr[i + 1] = 0;
        if (arr[i] < -7) arr[i] = 7;
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
      this.fightLight.intensity =
        26 + Math.sin(this.time * 9) * 1.4 + Math.sin(this.time * 23) * 0.8 + (this.fightLight.userData.kick || 0) * 70;
    }

    syncFighters(dt) {
      const w = this.world;
      const k = w.knight;
      const kr = this.knightRig;
      kr.root.position.set(k.x, 0, FIGHT_Z);
      pose(
        kr,
        { walking: w.phase === "walk", swing: k.swing, hitAt: k.hitAt, dur: k.swingDur },
        dt,
        this.time
      );
      kr.blob.position.set(k.x, 0.012, FIGHT_Z);
      kr.root.updateMatrixWorld(true);
      this.measureHook(); // the chain hangs from wherever the belt is this frame

      const o = w.orc;
      const or = this.orcRig;
      if (o && o.alive) {
        or.root.position.set(o.x, 0, FIGHT_Z);
        pose(or, { walking: false, swing: o.swing, hitAt: o.hitAt, dur: o.swingDur }, dt, this.time);
        setRigAlpha(or, o.alpha);
        or.blob.visible = o.alpha > 0.003;
        or.blob.position.set(o.x, 0.012, FIGHT_Z);
        or.blob.material.opacity = o.alpha;
      } else {
        or.root.visible = false;
        or.blob.visible = false;
      }

      // health bars ride above the heads
      const kp = this.toScreen(k.x, kr.headY, FIGHT_Z);
      this.placeBar(this.barK, kp, k.hp / k.maxHp, 1);
      if (o && o.alive) {
        const op = this.toScreen(o.x, or.headY, FIGHT_Z);
        this.placeBar(this.barO, op, o.hp / o.maxHp, o.alpha);
      } else {
        this.barO.el.style.opacity = "0";
      }
    }

    placeBar(bar, p, frac, alpha) {
      const half = bar.el.offsetWidth / 2;
      bar.el.style.transform =
        "translate(" + (p.x - half + bar.shift * half * 2).toFixed(1) + "px," + p.y.toFixed(1) + "px) translate(0,-100%)";
      bar.el.style.opacity = String(alpha);
      bar.fill.style.width = Math.max(0, frac * 100).toFixed(1) + "%";
    }

    stepSparks(dt) {
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        s.life -= dt;
        if (s.life <= 0) {
          this.scene.remove(s.mesh);
          this.sparks.splice(i, 1);
          continue;
        }
        s.vy -= 9 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y = Math.max(0.05, s.mesh.position.y + s.vy * dt);
        s.mesh.position.z += s.vz * dt;
        s.mesh.scale.setScalar(Math.max(0.15, s.life * 2));
      }
    }

    // One frame of logic (no drawing), so headless tests can drive it.
    // dt is real seconds; hit-stop and slow-mo scale what the world sees.
    tick(dt) {
      this.time += dt;

      let k = 1;
      if (this.hitstop > 0) {
        this.hitstop -= dt;
        k = 0;
      } else if (this.slowT > 0) {
        this.slowT -= dt;
        k = lerp(SLOWMO, 1, easeIn(clamp01(1 - this.slowT / SLOWMO_TIME)));
      }
      const sdt = dt * k * GAME_SPEED;
      this.dtScaled = sdt;

      this.acc += sdt;
      while (this.acc >= STEP) {
        const sc = this.world.scroll;
        this.world.step(STEP);
        // the hallway scrolls under a standing fighter; loose debris rides along
        this.rd.step(STEP, this.world.scroll - sc);
        this.stepTow();
        this.acc -= STEP;
      }
      this.handleEvents();
      this.syncScenery(sdt);
      this.syncFighters(sdt);
      this.syncTow(sdt);
      this.syncGibs();
      this.stepSparks(sdt);
      this.stepFx(sdt);
      this.stepShake(dt);
    }

    render() {
      const cam = this.camera;
      if (this.shake > 0.001 && !this.calm) {
        const a = this.shake * this.shake * 0.28;
        cam.position
          .copy(this.camBase)
          .addScaledVector(this.camRight, (Math.random() - 0.5) * 2 * a)
          .addScaledVector(this.camUp, (Math.random() - 0.5) * 2 * a);
      } else {
        cam.position.copy(this.camBase);
      }
      this.renderer.render(this.scene, cam);
    }

    frame(now) {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(this.frame);
      const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0);
      this.last = now;
      this.tick(dt);
      this.render();
    }

    /* ----- teardown ----- */

    onContextLost() {
      if (this.destroyed) return;
      this.destroyed = true;
      if (this.raf) cancelAnimationFrame(this.raf);
      this.listeners.forEach(([t, ty, fn, o]) => t.removeEventListener(ty, fn, o));
      showFatalError(this.root, "This device dropped 3D graphics mid-fight — try closing other tabs/apps, or head back.");
    }

    destroy() {
      this.destroyed = true;
      if (this.raf) cancelAnimationFrame(this.raf);
      // listeners first so forceContextLoss below doesn't fire onContextLost
      this.listeners.forEach(([t, ty, fn, o]) => t.removeEventListener(ty, fn, o));
      this.scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
        mats.forEach((m) => {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      });
      if (typeof this.renderer.forceContextLoss === "function") this.renderer.forceContextLoss();
      this.renderer.dispose();
    }
  }

  /* ---------- boot ---------- */

  function injectStyle() {
    if (document.getElementById("hc-style")) return;
    const s = document.createElement("style");
    s.id = "hc-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function ensureThree() {
    if (THREE) return Promise.resolve();
    return import(THREE_URL).then((mod) => {
      THREE = mod;
    });
  }

  // The ghost skeleton's art is optional: any failure (or ?foe=orc) leaves
  // BONES null and the game spawns orcs only.
  function ensureBones() {
    if (BONES) return Promise.resolve();
    if (/[?&](foe=orc|art=0)\b/.test(window.location.search)) return Promise.resolve();
    return import(GLTF_URL)
      .then(
        (mod) =>
          new Promise((resolve, reject) => {
            new mod.GLTFLoader().load(BONES_URL, resolve, undefined, reject);
          })
      )
      .then((gltf) => {
        const out = {};
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const piece = o.name.replace(/_\d+$/, "");
          (out[piece] = out[piece] || []).push(o.geometry);
        });
        const need = ["leg", "arm", "pelvis", "ribcage", "skull", "sword"];
        BONES = need.every((k) => out[k] && out[k].length) ? out : null;
      })
      .catch((err) => {
        console.warn("Riffle & Raid: skeleton art unavailable, orcs only.", err);
      });
  }

  function launchHallwayCombat() {
    if (window.hallwayCombatGame) return window.hallwayCombatGame;

    injectStyle();
    const root = document.createElement("div");
    root.id = "hc-root";
    root.innerHTML = '<div class="hc-loading">Lighting the torches&hellip;</div>' + HUD_HTML;
    document.getElementById("game-container").appendChild(root);

    const handle = {
      root: root,
      game: null,
      cancelled: false,
      destroy: function () {
        this.cancelled = true;
        if (this.game) {
          this.game.destroy();
          this.game = null;
        }
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
    window.hallwayCombatGame = handle;

    ensureThree()
      .then(ensureBones)
      .then(() => {
        if (handle.cancelled) return;
        const loading = root.querySelector(".hc-loading");
        if (loading) loading.remove();
        handle.game = new Hall(root);
      })
      .catch((err) => {
        if (handle.cancelled) return;
        showFatalError(root, "This device couldn't start 3D graphics for this game.");
        console.error("Riffle & Raid failed to start:", err);
      });

    return handle;
  }

  window.launchHallwayCombat = launchHallwayCombat;
})();
