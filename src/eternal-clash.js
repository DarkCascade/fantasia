/*
 * ETERNAL CLASH — two cosmic beings, one endless beam duel, and you.
 *
 * Helion (the sun, the Sunborn) and Selune (the moon, the Moonkin) fire
 * giant anime beams at each other. You never aim: you SEVER a beam by tapping
 * it, the other beam surges through the gap, and whoever's beam reaches the
 * far god wins the round. A win pays the winning civilisation's currency; both
 * currencies buy the ages that make each people, and so each god, stronger.
 * Once both peoples are grown they meet, then go to war, and the gods' wins
 * feed the war while the war feeds the gods back.
 *
 * Files:
 *   eternal-clash/sim.js     pure rules (clash physics, economy, war), unit-tested
 *   eternal-clash/shader.js  the whole battlefield as one WebGL2 fragment shader
 *   eternal-clash/audio.js   WebAudio synth
 *   eternal-clash.js         this file: GL driver, particles, HUD, shop, title
 *
 * Rendering: a full-screen WebGL2 pass (beams, gods, clash sphere, lens
 * ripples) at an adaptive internal resolution, a 2D canvas on top for sparks,
 * rings and cut seams, then a DOM HUD. Portrait phones rotate the battlefield
 * so the beams run up the screen. No external assets.
 *
 * window.launchEternalClash() builds it; window.eternalClashGame is the handle
 * and its destroy() takes no arguments (same convention as the other DOM games).
 * Debug: ?ecq=low|high fixes the resolution tier, ?ecseed=N seeds the world.
 */
(function () {
  "use strict";

  const Sim = window.EternalClashSim;
  const SHADER = window.EternalClashShader;
  const AUDIO = window.EternalClashAudio;
  const CIVS = Sim.CIVS;
  const AGES = Sim.AGES;

  const LS_SAVE = "eternal-clash-save";
  const LS_MUTE = "eternal-clash-mute";
  const LS_CALM = "eternal-clash-calm";
  const LS_TIPS = "eternal-clash-tips";

  // Palette for the 2D effects layer (the shader has its own copies).
  const COL = [
    { hot: [255, 238, 196], mid: [255, 140, 30], acc: [255, 214, 90] },
    { hot: [218, 246, 255], mid: [50, 165, 255], acc: [110, 255, 240] },
  ];

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function lsGet(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  }
  function lsJson(k) {
    try {
      return JSON.parse(lsGet(k, "null"));
    } catch (e) {
      return null;
    }
  }
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const rnd = (a, b) => a + Math.random() * (b - a);

  function fmt(n) {
    n = Math.round(n);
    if (n < 1000) return String(n);
    const u = ["K", "M", "B", "T", "Q"];
    let i = -1;
    let v = n;
    while (v >= 1000 && i < u.length - 1) {
      v /= 1000;
      i++;
    }
    return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + u[i];
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  }

  /* ------------------------------------------------------------------ */
  /*  Markup and style                                                   */
  /* ------------------------------------------------------------------ */

  const CSS = `
#ec-root{position:absolute;inset:0;overflow:hidden;background:#04030c;color:#f4eeff;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;user-select:none;-webkit-user-select:none;
  touch-action:none;--ca:#ff9a2e;--cb:#45b6ff}
#ec-root canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
#ec-root .ec-fx{pointer-events:none}
#ec-root button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;touch-action:manipulation}
#ec-root .ec-hud{position:absolute;inset:0;pointer-events:none;transition:opacity .5s}
#ec-root.ec-intro .ec-hud{opacity:0}
#ec-root .ec-hud button,#ec-root .ec-civ{pointer-events:auto}

#ec-root .ec-civ{position:absolute;min-width:136px;padding:8px 12px 9px;border-radius:13px;
  background:linear-gradient(180deg,rgba(14,10,34,.66),rgba(8,6,22,.5));border:1px solid rgba(255,255,255,.14);
  backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 0 26px -8px var(--c),inset 0 0 18px -10px var(--c);
  transition:transform .15s}
#ec-root .ec-civ.pulse{transform:scale(1.07)}
#ec-root .ec-a{--c:var(--ca)}
#ec-root .ec-b{--c:var(--cb)}
#ec-root .ec-civ-row{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
#ec-root .ec-god{font:700 13px/1 Georgia,"Times New Roman",serif;letter-spacing:.16em;text-transform:uppercase;color:var(--c);text-shadow:0 0 12px var(--c)}
#ec-root .ec-age{font-size:11px;opacity:.78;white-space:nowrap}
#ec-root .ec-pips{display:flex;gap:3px;margin:6px 0 5px}
#ec-root .ec-pips i{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.15)}
#ec-root .ec-pips i.on{background:var(--c);box-shadow:0 0 7px var(--c)}
#ec-root .ec-cur{display:flex;align-items:baseline;gap:6px;font-variant-numeric:tabular-nums}
#ec-root .ec-amt{font-size:20px;font-weight:700;text-shadow:0 0 10px var(--c)}
#ec-root .ec-yield{font-style:normal;font-size:11px;opacity:.7}
#ec-root .ec-coin{display:inline-block;width:.95em;height:.95em;border-radius:50%;vertical-align:-.12em;margin-right:.28em;
  box-shadow:0 0 6px currentColor}
#ec-root .ec-coin-a{color:#ffae3a;background:radial-gradient(circle at 35% 30%,#fff4c8,#ffb02e 55%,#b35a00)}
#ec-root .ec-coin-b{color:#5fc8ff;background:radial-gradient(circle at 35% 30%,#f2fbff,#6fd0ff 55%,#2c5fd0)}

#ec-root .ec-top{position:absolute;display:flex;gap:8px;align-items:center}
#ec-root .ec-chip{width:38px;height:38px;border-radius:50%;background:rgba(10,8,26,.6);border:1px solid rgba(255,255,255,.16);
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);font-size:17px;line-height:1}
#ec-root .ec-world{display:flex;flex-direction:column;gap:5px;align-items:stretch;min-width:116px;padding:7px 12px;border-radius:12px;
  background:rgba(10,8,26,.6);border:1px solid rgba(255,255,255,.16);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#ec-root .ec-rel{font:700 11px/1 Georgia,serif;letter-spacing:.2em;text-transform:uppercase;text-align:center}
#ec-root .ec-rel.contact{color:#ffe29a}
#ec-root .ec-rel.war{color:#ff6b5e;text-shadow:0 0 10px #ff3b2e}
#ec-root .ec-front{position:relative;height:5px;border-radius:3px;background:linear-gradient(90deg,var(--ca),#8d6bff 50%,var(--cb));opacity:.9}
#ec-root .ec-front i{position:absolute;top:-3px;width:3px;height:11px;margin-left:-1px;background:#fff;border-radius:2px;box-shadow:0 0 8px #fff}
#ec-root .ec-front.off{display:none}

#ec-root .ec-shop-btn{position:absolute;padding:11px 20px;border-radius:999px;font:700 13px/1 Georgia,serif;letter-spacing:.18em;text-transform:uppercase;
  background:linear-gradient(90deg,rgba(255,140,40,.32),rgba(120,100,255,.32),rgba(60,170,255,.32));
  border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 0 22px -6px #9a7bff}
#ec-root .ec-shop-btn.glow{animation:ecglow 1.4s ease-in-out infinite}
#ec-root .ec-badge{display:none;margin-left:9px;width:9px;height:9px;border-radius:50%;background:#7dffb0;box-shadow:0 0 10px #7dffb0;vertical-align:1px}
#ec-root .ec-shop-btn.glow .ec-badge{display:inline-block}
@keyframes ecglow{50%{box-shadow:0 0 30px 2px rgba(150,255,200,.55)}}

#ec-root .ec-hint{position:absolute;left:0;right:0;text-align:center;font:600 12px/1.4 system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;
  color:#e9e2ff;opacity:0;transition:opacity .5s;text-shadow:0 0 12px #000,0 0 6px #000;padding:0 14px}
#ec-root .ec-hint.on{opacity:.88;animation:echint 2.2s ease-in-out infinite}
@keyframes echint{50%{opacity:.45}}
#ec-root .ec-banner{position:absolute;left:0;right:0;text-align:center;opacity:0;transform:scale(.88);transition:opacity .25s,transform .35s cubic-bezier(.2,1.4,.4,1);pointer-events:none;padding:0 12px}
#ec-root .ec-banner.show{opacity:1;transform:none}
#ec-root .ec-b1{font:700 clamp(24px,6.6vw,52px)/1.05 Georgia,"Times New Roman",serif;letter-spacing:.12em;text-transform:uppercase;color:#fff;
  text-shadow:0 0 28px var(--bc,#fff),0 0 8px var(--bc,#fff),0 2px 0 rgba(0,0,0,.6)}
#ec-root .ec-b2{margin-top:8px;font:600 clamp(13px,3.4vw,19px)/1.3 system-ui,sans-serif;letter-spacing:.1em;color:#fff;text-shadow:0 0 12px #000,0 0 5px #000}
#ec-root .ec-chain{position:absolute;left:50%;transform:translateX(-50%) scale(.8);font:800 clamp(18px,4.6vw,30px)/1 Georgia,serif;letter-spacing:.14em;
  color:#fff;text-shadow:0 0 16px #fff,0 0 6px #ffb02e;opacity:0;pointer-events:none}
#ec-root .ec-chain.pop{animation:ecchain .8s ease-out forwards}
@keyframes ecchain{0%{opacity:0;transform:translateX(-50%) scale(.6)}15%{opacity:1;transform:translateX(-50%) scale(1.18)}100%{opacity:0;transform:translateX(-50%) scale(1)}}
#ec-root .ec-log{position:absolute;left:12px;right:12px;text-align:center;pointer-events:none}
#ec-root .ec-toast{display:inline-block;max-width:min(520px,92%);padding:8px 14px;margin-top:6px;border-radius:10px;font-size:13px;line-height:1.35;
  background:rgba(8,6,22,.72);border:1px solid rgba(255,255,255,.16);animation:ectoast 4.2s ease both}
#ec-root .ec-toast.war{border-color:rgba(255,90,70,.6);color:#ffd9d4}
@keyframes ectoast{0%{opacity:0;transform:translateY(-6px)}8%,86%{opacity:1;transform:none}100%{opacity:0}}
#ec-root .ec-float{position:absolute;font:800 22px/1 Georgia,serif;pointer-events:none;color:var(--c);text-shadow:0 0 14px var(--c),0 2px 0 rgba(0,0,0,.6);
  animation:ecfloat 1.5s ease-out forwards;white-space:nowrap}
@keyframes ecfloat{0%{opacity:0;transform:translateY(8px) scale(.7)}12%{opacity:1;transform:translateY(0) scale(1.2)}100%{opacity:0;transform:translateY(-46px) scale(1)}}

/* orientation: landscape (l) and portrait (p) */
#ec-root[data-o="l"] .ec-a{top:calc(env(safe-area-inset-top) + 12px);left:calc(env(safe-area-inset-left) + 12px)}
#ec-root[data-o="l"] .ec-b{top:calc(env(safe-area-inset-top) + 12px);right:calc(env(safe-area-inset-right) + 12px);text-align:right}
#ec-root[data-o="l"] .ec-b .ec-civ-row,#ec-root[data-o="l"] .ec-b .ec-cur{flex-direction:row-reverse}
#ec-root[data-o="l"] .ec-top{top:calc(env(safe-area-inset-top) + 12px);left:50%;transform:translateX(-50%)}
#ec-root[data-o="l"] .ec-shop-btn{bottom:calc(env(safe-area-inset-bottom) + 16px);left:50%;transform:translateX(-50%)}
#ec-root[data-o="l"] .ec-hint{bottom:calc(env(safe-area-inset-bottom) + 76px)}
#ec-root[data-o="l"] .ec-banner{top:16%}
#ec-root[data-o="l"] .ec-chain{top:62%}
#ec-root[data-o="l"] .ec-log{top:calc(env(safe-area-inset-top) + 84px)}

#ec-root[data-o="p"] .ec-a{top:calc(var(--gd,120px) + 4px);left:calc(env(safe-area-inset-left) + 8px)}
#ec-root[data-o="p"] .ec-b{bottom:calc(var(--gd,120px) + 4px);left:calc(env(safe-area-inset-left) + 8px)}
#ec-root[data-o="p"] .ec-top{top:calc(env(safe-area-inset-top) + 10px);right:calc(env(safe-area-inset-right) + 10px);flex-direction:column;align-items:flex-end}
#ec-root[data-o="p"] .ec-top .ec-menu{order:1}
#ec-root[data-o="p"] .ec-top .ec-mute{order:2}
#ec-root[data-o="p"] .ec-top .ec-world{order:0}
#ec-root[data-o="p"] .ec-shop-btn{bottom:calc(env(safe-area-inset-bottom) + 16px);right:calc(env(safe-area-inset-right) + 12px);padding:11px 16px}
#ec-root[data-o="p"] .ec-hint{bottom:30%}
#ec-root[data-o="p"] .ec-banner{top:34%}
#ec-root[data-o="p"] .ec-chain{top:56%}
#ec-root[data-o="p"] .ec-log{top:calc(env(safe-area-inset-top) + 96px)}
#ec-root[data-o="p"] .ec-top{gap:6px}
#ec-root.ec-compact .ec-civ{min-width:116px;padding:6px 10px 7px}
#ec-root.ec-compact .ec-amt{font-size:17px}
#ec-root.ec-compact .ec-chip{width:34px;height:34px}
#ec-root.ec-compact[data-o="l"] .ec-hint{bottom:calc(env(safe-area-inset-bottom) + 62px)}
#ec-root.ec-compact[data-o="l"] .ec-shop-btn{padding:9px 16px}

/* title */
#ec-root .ec-title{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:14px;text-align:center;
  background:radial-gradient(ellipse at 50% 50%,rgba(4,3,12,0),rgba(4,3,12,.55) 85%);transition:opacity .6s;padding:calc(env(safe-area-inset-top) + 22px) 20px calc(env(safe-area-inset-bottom) + 18px)}
#ec-root[data-o="p"] .ec-title{padding-top:calc(var(--gd,120px) + 8px);padding-bottom:calc(var(--gd,120px) + 4px)}
#ec-root[data-o="p"] .ec-tag{display:none}
#ec-root[data-o="p"] .ec-br{display:block}
#ec-root .ec-title-bot{display:flex;flex-direction:column;align-items:center;gap:8px}
#ec-root .ec-title.gone{opacity:0;pointer-events:none}
#ec-root .ec-logo{font:700 clamp(30px,6.4vw,66px)/.95 Georgia,"Times New Roman",serif;letter-spacing:.1em;text-transform:uppercase;
  background:linear-gradient(90deg,#ffb347,#fff3d6 40%,#d8f6ff 60%,#58c4ff);-webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 0 22px rgba(255,160,80,.5)) drop-shadow(0 0 30px rgba(80,180,255,.5))}
#ec-root .ec-tag{max-width:30em;font-size:clamp(13px,2.6vw,17px);line-height:1.45;opacity:.88;letter-spacing:.04em;text-shadow:0 0 10px #000}
#ec-root .ec-btns{display:flex;flex-direction:column;gap:9px;align-items:center}
#ec-root[data-o="p"] .ec-logo{font-size:clamp(34px,11vw,52px)}
#ec-root .ec-btn{min-width:230px;padding:14px 26px;border-radius:999px;font:700 15px/1 Georgia,serif;letter-spacing:.2em;text-transform:uppercase;
  background:linear-gradient(90deg,rgba(255,140,40,.5),rgba(120,90,255,.5),rgba(60,170,255,.5));border:1px solid rgba(255,255,255,.4);
  box-shadow:0 0 30px -6px #a98bff;text-shadow:0 0 10px rgba(0,0,0,.6)}
#ec-root .ec-btn:active{transform:scale(.97)}
#ec-root .ec-btn.alt{background:rgba(14,10,34,.55);box-shadow:none;font-size:12px;padding:11px 20px;min-width:0;border-color:rgba(255,255,255,.2)}
#ec-root .ec-sub{font-size:12px;opacity:.65;letter-spacing:.08em}

/* shop sheet */
#ec-root .ec-sheet{position:absolute;inset:0;z-index:5;display:flex;justify-content:center;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;
  -webkit-overflow-scrolling:touch;background:rgba(4,3,14,.88);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);
  padding:calc(env(safe-area-inset-top) + 14px) 12px calc(env(safe-area-inset-bottom) + 24px)}
#ec-root .ec-sheet[hidden]{display:none}
#ec-root .ec-sheet-in{width:min(980px,100%);height:max-content}
#ec-root .ec-sh-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
#ec-root .ec-sh-title{font:700 clamp(18px,3.4vw,26px)/1 Georgia,serif;letter-spacing:.2em;text-transform:uppercase}
#ec-root .ec-x{width:42px;height:42px;border-radius:50%;border:1px solid rgba(255,255,255,.3);font-size:20px}
#ec-root .ec-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px}
#ec-root[data-o="p"] .ec-cols{grid-template-columns:1fr}
#ec-root .ec-col{padding:12px;border-radius:14px;background:rgba(14,10,34,.7);border:1px solid rgba(255,255,255,.12);box-shadow:inset 0 0 40px -22px var(--c)}
#ec-root .ec-col-a{--c:var(--ca)}
#ec-root .ec-col-b{--c:var(--cb)}
#ec-root .ec-col-h{display:flex;justify-content:space-between;align-items:flex-end;gap:10px}
#ec-root .ec-col-h .n{font:700 16px/1.1 Georgia,serif;letter-spacing:.14em;text-transform:uppercase;color:var(--c);text-shadow:0 0 14px var(--c)}
#ec-root .ec-col-h .s{font-size:11px;opacity:.7;margin-top:3px}
#ec-root .ec-col-h .c{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
#ec-root .ec-ageblurb{margin:8px 0 10px;font-size:12px;opacity:.72;font-style:italic}
#ec-root .ec-item{display:block;width:100%;text-align:left;margin-top:8px;padding:10px 12px;border-radius:11px;background:rgba(255,255,255,.05);
  border:1px solid rgba(255,255,255,.12);transition:transform .1s,background .15s}
#ec-root .ec-item.can{background:linear-gradient(90deg,rgba(255,255,255,.1),rgba(255,255,255,.04));border-color:var(--c);box-shadow:0 0 18px -8px var(--c)}
#ec-root .ec-item.can:active{transform:scale(.985)}
#ec-root .ec-item.maxed{opacity:.55}
#ec-root .ec-item-top{display:flex;justify-content:space-between;gap:8px;font-size:14px}
#ec-root .ec-item-top em{font-style:normal;font-size:11px;opacity:.7;white-space:nowrap}
#ec-root .ec-item-desc{display:block;margin:3px 0 7px;font-size:12px;opacity:.72;line-height:1.35}
#ec-root .ec-cost{display:flex;gap:14px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
#ec-root .ec-cost .lack{color:#ff7d70}
#ec-root .ec-maxed,#ec-root .ec-lock{font-size:12px;opacity:.7;letter-spacing:.1em;text-transform:uppercase}
#ec-root .ec-realm{margin-top:12px;padding:12px;border-radius:14px;background:rgba(14,10,34,.7);border:1px solid rgba(255,255,255,.12)}
#ec-root .ec-realm h3{font:700 13px/1 Georgia,serif;letter-spacing:.2em;text-transform:uppercase;margin-bottom:8px}
#ec-root .ec-realm p{font-size:12px;opacity:.78;line-height:1.45;margin:4px 0}
#ec-root .ec-realm .ec-front{margin:10px 0 4px}
#ec-root .ec-foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;justify-content:center}
#ec-root .ec-foot button{padding:9px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.22);font-size:12px;letter-spacing:.08em;background:rgba(255,255,255,.05)}
#ec-root .ec-stats{margin-top:10px;text-align:center;font-size:11px;opacity:.55;letter-spacing:.06em}
#ec-root .ec-fatal{position:absolute;inset:0;z-index:9;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;background:#07050f}
#ec-root .ec-fatal[hidden]{display:none}
@media (prefers-reduced-motion:reduce){#ec-root .ec-hint.on{animation:none}#ec-root .ec-shop-btn.glow{animation:none}}
`;

  const HTML = `
<canvas class="ec-gl"></canvas>
<canvas class="ec-fx"></canvas>
<div class="ec-hud">
  <div class="ec-civ ec-a"><div class="ec-civ-row"><span class="ec-god">Helion</span><span class="ec-age"></span></div>
    <div class="ec-pips"></div><div class="ec-cur"><span class="ec-amt-w"><i class="ec-coin ec-coin-a"></i><b class="ec-amt">0</b></span><em class="ec-yield"></em></div></div>
  <div class="ec-civ ec-b"><div class="ec-civ-row"><span class="ec-god">Selune</span><span class="ec-age"></span></div>
    <div class="ec-pips"></div><div class="ec-cur"><span class="ec-amt-w"><i class="ec-coin ec-coin-b"></i><b class="ec-amt">0</b></span><em class="ec-yield"></em></div></div>
  <div class="ec-top">
    <button class="ec-chip ec-menu" type="button" aria-label="Back to the Fantasia menu">&#9776;</button>
    <button class="ec-world" type="button" aria-label="Open the shrines"><span class="ec-rel">Isolated</span><span class="ec-front off"><i></i></span></button>
    <button class="ec-chip ec-mute" type="button" aria-label="Sound">&#9835;</button>
  </div>
  <button class="ec-shop-btn" type="button">Shrines<span class="ec-badge"></span></button>
  <div class="ec-hint"></div>
  <div class="ec-banner"><div class="ec-b1"></div><div class="ec-b2"></div></div>
  <div class="ec-chain"></div>
  <div class="ec-log"></div>
</div>
<div class="ec-title">
  <div class="ec-title-top">
    <div class="ec-logo">Eternal <span class="ec-br"></span>Clash</div>
    <p class="ec-tag">Two gods. One endless duel.<br>Sever a beam and the other surges. Choose who wins &mdash; and which people rise.</p>
  </div>
  <div class="ec-title-bot"><div class="ec-btns">
    <button class="ec-btn ec-begin" type="button">Begin</button>
    <button class="ec-btn alt ec-new" type="button" hidden>New game</button>
    <button class="ec-btn alt ec-leave" type="button">&#9666; Fantasia Menu</button>
  </div>
  <div class="ec-sub ec-sub-save"></div></div>
</div>
<div class="ec-sheet" hidden></div>
<div class="ec-fatal" hidden><div class="ec-logo" style="font-size:34px">Eternal Clash</div><p class="ec-tag ec-fatal-msg"></p>
  <button class="ec-btn alt ec-fatal-menu" type="button">&#9666; Fantasia Menu</button></div>
`;

  /* ------------------------------------------------------------------ */
  /*  The game                                                           */
  /* ------------------------------------------------------------------ */

  class EternalClash {
    constructor(root, opts) {
      opts = opts || {};
      this.root = root;
      this.opts = opts;
      this.dead = false;
      this.manual = !!opts.manual; // headless tests drive tick()/draw() themselves
      this.q = (location.search.match(/[?&]ecq=(\w+)/) || [])[1] || "";
      const seedM = location.search.match(/[?&]ecseed=(\d+)/);
      this.seed = opts.seed != null ? opts.seed : seedM ? +seedM[1] : undefined;
      this.coarse = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
      this.calm = lsGet(LS_CALM, window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? "1" : "0") === "1";
      this.sfx = new AUDIO.Sfx(lsGet(LS_MUTE, "0") === "1");
      this.tips = lsJson(LS_TIPS) || {};

      this.glCanvas = root.querySelector(".ec-gl");
      this.fxCanvas = root.querySelector(".ec-fx");
      this.fx = this.fxCanvas.getContext("2d");
      this.el = {
        hud: root.querySelector(".ec-hud"),
        civ: [root.querySelector(".ec-a"), root.querySelector(".ec-b")],
        rel: root.querySelector(".ec-rel"),
        front: root.querySelector(".ec-world .ec-front"),
        world: root.querySelector(".ec-world"),
        shopBtn: root.querySelector(".ec-shop-btn"),
        hint: root.querySelector(".ec-hint"),
        banner: root.querySelector(".ec-banner"),
        b1: root.querySelector(".ec-b1"),
        b2: root.querySelector(".ec-b2"),
        chain: root.querySelector(".ec-chain"),
        log: root.querySelector(".ec-log"),
        title: root.querySelector(".ec-title"),
        sheet: root.querySelector(".ec-sheet"),
        mute: root.querySelector(".ec-mute"),
      };
      this.el.amt = this.el.civ.map((c) => c.querySelector(".ec-amt"));
      this.el.age = this.el.civ.map((c) => c.querySelector(".ec-age"));
      this.el.yield = this.el.civ.map((c) => c.querySelector(".ec-yield"));
      this.el.pips = this.el.civ.map((c) => c.querySelector(".ec-pips"));
      for (const p of this.el.pips) p.innerHTML = "<i></i>".repeat(AGES.length);
      this.pipAge = [-1, -1];

      // view state
      this.mode = "title"; // title | play
      this.vt = 0; // shader time
      this.trauma = 0;
      this.flash = 0;
      this.flashBeam = [0, 0];
      this.ripples = [];
      this.parts = [];
      this.timers = [];
      this.freeze = 0;
      this.slowT = 0;
      this.slowScale = 1;
      this.tier = [5, 5]; // the title's showcase look; begin() snaps to the real ages
      this.mixA = 0.5;
      this.ballR = 0.13;
      this.ballEn = 0;
      this.dissolve = [0, 0];
      this.disp = [0, 0];
      this.sheetOpen = false;
      this.toastQ = [];
      this.lastSave = 0;
      this.hudT = 0;
      this.badgeT = 0;
      this.chainShown = 0;
      this.ft = 1 / 60;
      this.fc = 0;
      this.scale = this.q === "high" ? 1 : this.q === "low" ? 0.5 : this.coarse ? 0.6 : 0.85;
      this.maxScale = this.q === "high" ? 1 : this.q === "low" ? 0.5 : this.coarse ? 0.75 : 1;
      this.fixedScale = !!this.q;

      this.initGL(); // throws if WebGL2 is unavailable
      this.layout();
      this.world = new Sim.World({ seed: this.seed, demo: true });
      this.bindUi();
      this.refreshTitle();
      this.syncMute();
      this.last = performance.now();
      this.raf = requestAnimationFrame((t) => this.loop(t));
    }

    /* ---------------------------------------------------------------- */
    /*  WebGL                                                            */
    /* ---------------------------------------------------------------- */

    initGL() {
      let gl = null;
      try {
        gl = this.glCanvas.getContext("webgl2", {
          antialias: false,
          alpha: false,
          depth: false,
          stencil: false,
          powerPreference: this.coarse ? "default" : "high-performance",
        });
      } catch (e) {}
      if (!gl) throw new Error("This device could not start WebGL 2, which Eternal Clash needs.");
      this.gl = gl;
      const mk = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader error: " + gl.getShaderInfoLog(s));
        return s;
      };
      const pr = gl.createProgram();
      gl.attachShader(pr, mk(gl.VERTEX_SHADER, SHADER.vs));
      gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, SHADER.fs));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("Shader link error: " + gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      this.prog = pr;
      this.U = {};
      const names = ["uRes", "uTime", "uPort", "uMz", "uHalf", "uCx", "uBa", "uBb", "uPa", "uPb", "uEa", "uEb", "uXa", "uXb", "uBall", "uRip0", "uRip1", "uRip2", "uShake", "uFlash"];
      for (const n of names) this.U[n] = gl.getUniformLocation(pr, n);
      this.onLost = (e) => {
        e.preventDefault();
        this.fatal("The graphics context was lost (the browser reclaimed the GPU). Return to the menu and try again.");
      };
      this.glCanvas.addEventListener("webglcontextlost", this.onLost);
    }

    fatal(msg) {
      this.dead = true;
      cancelAnimationFrame(this.raf);
      const f = this.root.querySelector(".ec-fatal");
      f.querySelector(".ec-fatal-msg").textContent = msg;
      f.hidden = false;
      f.querySelector(".ec-fatal-menu").onclick = () => {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      };
    }

    layout() {
      const w = Math.max(1, this.root.clientWidth);
      const h = Math.max(1, this.root.clientHeight);
      this.w = w;
      this.h = h;
      this.portrait = h > w;
      this.short = Math.min(w, h);
      this.half = Math.max(w, h) / (2 * this.short);
      this.mz = this.half - clamp(this.half * 0.34, 0.24, 0.34);
      this.root.dataset.o = this.portrait ? "p" : "l";
      this.root.style.setProperty("--gd", Math.round((this.half - this.mz) * this.short) + "px");
      this.root.classList.toggle("ec-compact", this.short < 460);
      this.applyScale();
      this.fxS = Math.min(window.devicePixelRatio || 1, 1.5);
      this.fxCanvas.width = Math.round(w * this.fxS);
      this.fxCanvas.height = Math.round(h * this.fxS);
    }

    applyScale() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.bw = Math.max(2, Math.round(this.w * dpr * this.scale));
      this.bh = Math.max(2, Math.round(this.h * dpr * this.scale));
      this.glCanvas.width = this.bw;
      this.glCanvas.height = this.bh;
    }

    // game space (short side = 1, beam axis = x) <-> CSS pixels
    g2s(gx, gy) {
      if (!this.portrait) return [this.w / 2 + gx * this.short, this.h / 2 - gy * this.short];
      return [this.w / 2 + gy * this.short, this.h / 2 + gx * this.short];
    }
    s2g(px, py) {
      if (!this.portrait) return [(px - this.w / 2) / this.short, (this.h / 2 - py) / this.short];
      return [(py - this.h / 2) / this.short, (px - this.w / 2) / this.short];
    }

    /* ---------------------------------------------------------------- */
    /*  UI wiring                                                        */
    /* ---------------------------------------------------------------- */

    bindUi() {
      const R = this.root;
      this.onResize = () => {
        this.layout();
        if (this.sheetOpen) this.renderShop();
      };
      window.addEventListener("resize", this.onResize);
      window.addEventListener("orientationchange", this.onResize);

      this.onDown = (e) => {
        if (this.dead) return;
        if (e.target.closest && e.target.closest("button, .ec-sheet, .ec-civ")) return;
        if (e.button != null && e.button > 0) return;
        const r = R.getBoundingClientRect();
        this.tap(e.clientX - r.left, e.clientY - r.top);
      };
      R.addEventListener("pointerdown", this.onDown);

      this.onKey = (e) => {
        if (this.dead) return;
        if (e.repeat) return;
        const k = e.code;
        if (k === "Escape") {
          if (this.sheetOpen) this.closeShop();
          else if (this.mode === "play") this.openShop();
        } else if (k === "KeyM") this.toggleMute();
        else if (this.mode === "title" && (k === "Enter" || k === "Space")) this.begin(!!this.saved());
        else if (k === "ArrowLeft" || k === "KeyA") this.keySever(0);
        else if (k === "ArrowRight" || k === "KeyD") this.keySever(1);
        else if (k === "Space") this.keySever(-1);
      };
      document.addEventListener("keydown", this.onKey);

      const q = (s) => R.querySelector(s);
      q(".ec-begin").onclick = () => this.begin(!!this.saved());
      q(".ec-new").onclick = (ev) => {
        const b = ev.currentTarget;
        if (b.dataset.sure !== "1") {
          b.dataset.sure = "1";
          b.textContent = "Erase and start over?";
          setTimeout(() => {
            b.dataset.sure = "0";
            b.textContent = "New game";
          }, 3000);
          return;
        }
        lsSet(LS_SAVE, "");
        this.begin(false);
      };
      q(".ec-leave").onclick = () => {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      };
      q(".ec-menu").onclick = () => {
        this.saveNow();
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      };
      this.el.mute.onclick = () => this.toggleMute();
      this.el.shopBtn.onclick = () => (this.sheetOpen ? this.closeShop() : this.openShop());
      this.el.world.onclick = () => this.openShop();

      this.el.sheet.addEventListener("click", (e) => {
        const it = e.target.closest(".ec-item");
        if (it) return this.buy(+it.dataset.side, it.dataset.id);
        const a = e.target.closest("[data-act]");
        if (!a) return;
        const act = a.dataset.act;
        if (act === "close") this.closeShop();
        else if (act === "sound") {
          this.toggleMute();
          this.renderShop();
        } else if (act === "calm") {
          this.calm = !this.calm;
          lsSet(LS_CALM, this.calm ? "1" : "0");
          this.renderShop();
        } else if (act === "reset") {
          if (a.dataset.sure !== "1") {
            a.dataset.sure = "1";
            a.textContent = "Erase everything? Tap again";
            return;
          }
          lsSet(LS_SAVE, "");
          this.closeShop();
          this.begin(false);
        }
      });
    }

    saved() {
      const s = lsJson(LS_SAVE);
      return s && s.v === 1 && s.rounds > 0 ? s : null;
    }

    refreshTitle() {
      const s = this.saved();
      const R = this.root;
      R.querySelector(".ec-begin").textContent = s ? "Continue" : "Begin";
      R.querySelector(".ec-new").hidden = !s;
      R.querySelector(".ec-sub-save").textContent = s
        ? CIVS[0].name + ": " + AGES[s.civs[0].age].name + "  ·  " + CIVS[1].name + ": " + AGES[s.civs[1].age].name + "  ·  " + s.rounds + " clashes"
        : "Tap the beams behind this screen to try it";
    }

    begin(fromSave) {
      this.sfx.ensure();
      const save = fromSave ? this.saved() : null;
      this.world = new Sim.World({ seed: this.seed, save: save });
      this.mode = "play";
      this.disp = [this.world.civs[0].cur, this.world.civs[1].cur];
      this.tier = [this.world.civs[0].age, this.world.civs[1].age];
      this.el.title.classList.add("gone");
      this.root.classList.remove("ec-intro");
      this.parts.length = 0;
      this.dissolve = [0, 0];
      this.ballEn = 0;
      this.hudDirty = true;
      this.pipAge = [-1, -1];
      this.saveNow();
    }

    toggleMute() {
      this.sfx.setMuted(!this.sfx.muted);
      lsSet(LS_MUTE, this.sfx.muted ? "1" : "0");
      this.syncMute();
    }
    syncMute() {
      this.el.mute.style.opacity = this.sfx.muted ? "0.45" : "1";
      this.el.mute.innerHTML = this.sfx.muted ? "&#9835;&#8201;&#215;" : "&#9835;";
    }

    saveNow() {
      if (this.mode !== "play" || !this.world || this.world.demo) return;
      lsSet(LS_SAVE, JSON.stringify(this.world.serialize()));
    }

    tip(id) {
      if (this.tips[id]) return;
      this.tips[id] = 1;
      lsSet(LS_TIPS, JSON.stringify(this.tips));
    }

    /* ---------------------------------------------------------------- */
    /*  Input                                                            */
    /* ---------------------------------------------------------------- */

    tap(px, py) {
      this.sfx.ensure();
      if (this.sheetOpen) return;
      const w = this.world;
      const [gx, gy] = this.s2g(px, py);
      if (w.phase === "result") return void w.skip();
      if (w.phase !== "clash") return;
      if (Math.abs(gy) > 0.34 || Math.abs(gx) > this.half) {
        // a whiff: a tiny ripple so the tap is never silent
        this.addRipple(gx, gy, 0.25);
        return;
      }
      const mz = this.mz;
      const side = gx < w.x * mz ? 0 : 1;
      const u = side === 0 ? (gx + mz) / mz : (mz - gx) / mz;
      w.sever(side, u);
    }

    keySever(side) {
      this.sfx.ensure();
      if (this.sheetOpen) return;
      const w = this.world;
      if (w.phase === "result") return void w.skip();
      if (w.phase !== "clash") return;
      if (side < 0) side = w.x >= 0 ? 1 : 0; // space: cut the beam that is winning
      w.sever(side, Math.max(0.2, w.beams[side].head * (0.4 + Math.random() * 0.3)));
    }

    openShop() {
      if (this.mode !== "play") return;
      this.sfx.ensure();
      this.sheetOpen = true;
      this.renderShop();
      this.el.sheet.hidden = false;
      this.el.sheet.scrollTop = 0;
    }
    closeShop() {
      this.sheetOpen = false;
      this.el.sheet.hidden = true;
      this.saveNow();
    }

    buy(side, id) {
      const w = this.world;
      const r = w.buy(side, id);
      if (r.ok) {
        this.sfx.buy();
        this.tip("shop");
        this.saveNow();
        this.handleEvents();
        this.hudDirty = true;
        this.renderShop();
        if (navigator.vibrate) navigator.vibrate(12);
      } else {
        this.sfx.deny();
      }
    }

    /* ---------------------------------------------------------------- */
    /*  Frame loop                                                       */
    /* ---------------------------------------------------------------- */

    loop(now) {
      if (this.dead) return;
      this.raf = requestAnimationFrame((t) => this.loop(t));
      const raw = Math.min(0.2, (now - this.last) / 1000);
      this.last = now;
      if (this.manual) return;
      this.tick(Math.min(0.05, raw));
      this.draw();
      this.perf(raw);
    }

    // Keep the frame rate up by trading resolution, never the effects.
    perf(raw) {
      if (this.fixedScale) return;
      this.ft += (raw - this.ft) * 0.06;
      if (++this.fc < 45) return;
      this.fc = 0;
      if (this.ft > 0.031 && this.scale > 0.4) {
        this.scale = Math.max(0.4, this.scale * 0.86);
        this.applyScale();
      } else if (this.ft < 0.0185 && this.scale < this.maxScale) {
        this.scale = Math.min(this.maxScale, this.scale * 1.08);
        this.applyScale();
      }
    }

    tick(dt) {
      const w = this.world;
      this.vt += dt;
      // timers run on real time
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const t = this.timers[i];
        t.t -= dt;
        if (t.t <= 0) {
          this.timers.splice(i, 1);
          t.fn();
        }
      }
      let sim = dt;
      if (this.freeze > 0) {
        this.freeze -= dt;
        sim = 0;
      } else if (this.slowT > 0) {
        this.slowT -= dt;
        sim = dt * this.slowScale;
      }
      if (this.sheetOpen) sim = 0;
      if (sim > 0) w.step(sim);
      this.handleEvents();

      // view-side smoothing
      this.trauma = Math.max(0, this.trauma - dt * 1.7);
      this.flash = Math.max(0, this.flash - dt * 4.2);
      this.flashBeam[0] = Math.max(0, this.flashBeam[0] - dt * 3.5);
      this.flashBeam[1] = Math.max(0, this.flashBeam[1] - dt * 3.5);
      for (let i = 0; i < 2; i++) {
        this.tier[i] += (w.civs[i].age - this.tier[i]) * (1 - Math.exp(-2.6 * dt));
        const target = w.phase === "result" && w.winner === 1 - i ? clamp((w.phaseT - 0.25) / 1.2, 0, 1) : 0;
        if (target >= this.dissolve[i]) this.dissolve[i] = target;
        else this.dissolve[i] = Math.max(target, this.dissolve[i] - dt * 2.4);
      }
      for (const r of this.ripples) r.age += dt;
      this.ripples = this.ripples.filter((r) => r.age < 1.1);

      if (w.phase === "clash") this.emitClash(dt);
      this.stepParts(dt);

      // sound follows the fight
      const active = w.phase === "clash" || w.phase === "result" || w.phase === "fire";
      const energy = w.phase === "clash" ? 0.55 + 0.45 * Math.min(1, Math.abs(w.v) * 2) : w.phase === "result" ? 0.3 : 0.2;
      this.sfx.beams(w.beams[0].push, w.beams[1].push, energy, (this.tier[0] + this.tier[1]) / 2, active && this.mode === "play");

      if (this.mode === "play") {
        this.updateHud(dt);
        if (performance.now() - this.lastSave > 5000) {
          this.lastSave = performance.now();
          this.saveNow();
        }
      }
    }

    after(t, fn) {
      this.timers.push({ t: t, fn: fn });
    }
    addTrauma(v) {
      this.trauma = Math.min(1, this.trauma + v * (this.calm ? 0.3 : 1));
    }
    addFlash(v) {
      this.flash = Math.min(1.2, this.flash + v * (this.calm ? 0.35 : 1));
    }
    addRipple(gx, gy, amp) {
      this.ripples.push({ x: gx, y: gy, age: 0, amp: amp * (this.calm ? 0.5 : 1) });
      if (this.ripples.length > 3) this.ripples.shift();
    }
    hit(ms) {
      if (!this.calm) this.freeze = Math.max(this.freeze, ms / 1000);
    }
    slow(t, s) {
      if (!this.calm) {
        this.slowT = t;
        this.slowScale = s;
      }
    }

    /* ---------------------------------------------------------------- */
    /*  Sim events -> effects                                            */
    /* ---------------------------------------------------------------- */

    handleEvents() {
      const w = this.world;
      for (const e of w.drainEvents()) {
        switch (e.type) {
          case "phase":
            if (e.phase === "charge") {
              this.sfx.charge();
              this.dissolve = [0, 0].map((v, i) => this.dissolve[i] * 0.4);
              this.hideBanner();
            } else if (e.phase === "fire") {
              this.sfx.fire();
              this.addTrauma(0.15);
            }
            break;
          case "clash":
            this.sfx.thump();
            this.addTrauma(0.35);
            this.addRipple(0, 0, 1);
            this.addFlash(0.35);
            this.fxBurst(0, 0, 30, 0.5, 1.7, [0, 1], 0.7, 2.2);
            break;
          case "sever":
            this.onSever(e);
            break;
          case "repair":
            this.sfx.repair();
            this.flashBeam[e.side] = Math.max(this.flashBeam[e.side], 0.7);
            break;
          case "win":
            this.onWin(e);
            break;
          case "age":
            if (this.mode === "play") this.onAge(e);
            break;
          case "contact":
            this.toast("<b>First contact.</b> The Sunborn and the Moonkin have found each other across the dark waters.");
            this.banner("First Contact", "Two peoples learn they are not alone", "#ffe9a8", 3.2);
            this.sfx.omen();
            this.addRipple(0, 0, 1);
            break;
          case "war":
            this.toast("<b>War.</b> Trade has soured. Every clash you decide now sways the battlefield below.", "war");
            this.banner("War!", "Each god's wins now sway the fighting", "#ff5a4a", 3.6);
            this.sfx.omen();
            this.addTrauma(0.5);
            this.addFlash(0.4);
            break;
          case "battle":
            this.toast(esc(e.text), "war");
            break;
          case "conquer": {
            const W = CIVS[e.winner].name;
            const L = CIVS[e.loser].name;
            this.toast("<b>" + W + " conquer the " + L + ".</b> The " + L + " fall back to the " + AGES[e.to].name + ".", "war");
            this.banner(W + " conquer", L + " fall back to the " + AGES[e.to].name, e.winner === 0 ? "#ffa23a" : "#4db8ff", 4);
            this.sfx.boom(e.winner);
            this.addTrauma(0.9);
            this.addFlash(0.7);
            this.hudDirty = true;
            this.saveNow();
            break;
          }
        }
      }
    }

    // game-space x of a point along beam `side` at normalised distance u
    beamX(side, u) {
      return side === 0 ? this.mz * (u - 1) : this.mz * (1 - u);
    }

    onSever(e) {
      const gx = this.beamX(e.side, e.u);
      const w = this.world;
      this.flashBeam[e.side] = 1;
      this.addRipple(gx, 0, 0.8 + 0.1 * Math.min(4, e.chain));
      this.addTrauma(0.16 + 0.07 * Math.min(6, e.chain));
      this.addFlash(0.12 + 0.03 * Math.min(6, e.chain));
      this.sfx.zap(e.side, e.chain);
      if (navigator.vibrate && this.mode === "play") navigator.vibrate(9);
      // the seam: a white line across the beam, plus sparks flung both ways
      this.parts.push({ k: "slash", x: gx, y: 0, life: 0.22, max: 0.22, s: 1 });
      this.parts.push({ k: "ring", x: gx, y: 0, life: 0.5, max: 0.5, r0: 0.02, r1: 0.3, c: COL[e.side].acc, wd: 3 });
      this.fxBurst(gx, 0, 26, 0.5, 2.0, [e.side, e.side, 1 - e.side], 0.55, 2.4);
      for (let i = 0; i < 10; i++) {
        const dir = i < 5 ? 1 : -1;
        this.spark(gx, rnd(-0.04, 0.04), dir * rnd(0.6, 2.6), rnd(-0.25, 0.25), rnd(0.25, 0.6), rnd(1.6, 3), COL[e.side].hot, 1.2);
      }
      if (e.chain >= 2 && this.mode === "play") this.showChain(e.chain);
      if (this.mode === "play") this.tip("tap");
      if (w.demo) this.parts.length = Math.min(this.parts.length, 600);
    }

    onWin(e) {
      const side = e.side;
      const loser = 1 - side;
      const w = this.world;
      const lx = loser === 0 ? -this.mz : this.mz;
      this.sfx.boom(side);
      this.addTrauma(1);
      this.addFlash(1.0);
      this.addRipple(lx, 0, 1.4);
      this.after(0.12, () => this.addRipple(lx, 0, 1.1));
      this.hit(70);
      this.slow(0.55, 0.35);
      this.fxBurst(lx, 0, 190, 0.5, 3.2, [side, side, side, loser], 1.3, 3.2);
      for (let i = 0; i < 3; i++) this.parts.push({ k: "ring", x: lx, y: 0, life: 0.9 + i * 0.25, max: 0.9 + i * 0.25, r0: 0.05, r1: 0.9 + i * 0.5, c: COL[side].hot, wd: 5 - i });
      for (let i = 0; i < 40; i++) this.ember(lx + rnd(-0.1, 0.1), rnd(-0.2, 0.2), side);
      if (navigator.vibrate && this.mode === "play") navigator.vibrate([30, 40, 60]);
      if (this.mode !== "play") return;
      const civ = CIVS[side];
      let sub = "+" + fmt(e.reward) + " " + (e.reward === 1 ? civ.coin : civ.coins);
      if (e.bonus > 1.04) sub += "   ·   SWIFT ×" + e.bonus.toFixed(1);
      this.banner(civ.name + " prevail", sub, side === 0 ? "#ff9a2e" : "#3fb2ff", 1.9);
      this.floatAt(side, "+" + fmt(e.reward));
      if (e.spill > 0) this.after(0.2, () => this.floatAt(loser, "+" + fmt(e.spill)));
      this.el.civ[side].classList.add("pulse");
      this.after(0.25, () => this.el.civ[side].classList.remove("pulse"));
      this.after(0.35, () => this.sfx.coin(side, e.reward));
      this.hudDirty = true;
      this.saveNow();
      if (this.world.rounds >= 3) this.tip("tap");
    }

    onAge(e) {
      const side = e.side;
      this.sfx.age();
      this.addTrauma(0.6);
      this.addFlash(0.6);
      const gx = side === 0 ? -this.mz : this.mz;
      this.addRipple(gx, 0, 1.2);
      this.fxBurst(gx, 0, 90, 0.4, 2.2, [side], 1.1, 2.6);
      this.parts.push({ k: "ring", x: gx, y: 0, life: 1.1, max: 1.1, r0: 0.05, r1: 1.0, c: COL[side].acc, wd: 4 });
      const civ = CIVS[side];
      this.banner(civ.name + " ascend", "The " + AGES[e.age].name + " begins", side === 0 ? "#ffa23a" : "#4db8ff", 2.8);
      if (e.age === Sim.CONTACT_AGE && this.world.rel === "isolated") {
        this.toast("A people grows restless at its borders…");
      }
    }

    /* ---------------------------------------------------------------- */
    /*  Particles (2D layer)                                             */
    /* ---------------------------------------------------------------- */

    spark(x, y, vx, vy, life, size, col, drag) {
      if (this.parts.length > 900) return;
      this.parts.push({ k: "s", x: x, y: y, vx: vx, vy: vy, life: life, max: life, size: size, c: col, drag: drag == null ? 1.4 : drag });
    }
    ember(x, y, side) {
      if (this.parts.length > 900) return;
      const c = COL[side].mid;
      this.parts.push({ k: "e", x: x, y: y, vx: rnd(-0.25, 0.25), vy: rnd(-0.3, 0.3), life: rnd(1.0, 2.2), max: 2.2, size: rnd(1.4, 3.2), c: c, drag: 0.4 });
    }
    // sides: array of civ indices to draw colours from (repeat to weight)
    fxBurst(x, y, n, s0, s1, sides, life, size) {
      const k = this.calm ? 0.5 : 1;
      n = Math.round(n * k);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.2832;
        const sp = rnd(s0, s1);
        const side = sides[(Math.random() * sides.length) | 0];
        const c = Math.random() < 0.35 ? COL[side].hot : Math.random() < 0.5 ? COL[side].acc : COL[side].mid;
        this.spark(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(life * 0.5, life), rnd(size * 0.5, size), c, 1.6);
      }
    }

    emitClash(dt) {
      const w = this.world;
      const q = this.calm ? 0.5 : 1;
      const cx = w.x * this.mz;
      const rate = (45 + 110 * Math.min(1, Math.abs(w.v) * 1.6 + 0.2)) * q;
      let n = rate * dt;
      while (n > 0) {
        if (n < 1 && Math.random() > n) break;
        n -= 1;
        const up = Math.random() < 0.5 ? 1 : -1;
        const a = up * (1.5708 + rnd(-0.75, 0.75));
        const sp = rnd(0.5, 1.7);
        const side = Math.random() < clamp(this.mixA, 0.1, 0.9) ? 0 : 1;
        const c = Math.random() < 0.4 ? COL[side].hot : COL[side].acc;
        this.spark(cx + rnd(-0.03, 0.03), rnd(-0.03, 0.03), Math.cos(a) * sp * 0.6 + (side === 0 ? 0.15 : -0.15), Math.sin(a) * sp, rnd(0.3, 0.8), rnd(1.4, 2.8), c, 1.0);
      }
      // dammed energy spitting from each cut
      for (let i = 0; i < 2; i++) {
        const b = w.beams[i];
        if (b.timer > 0 && isFinite(b.stub) && Math.random() < 90 * dt * q) {
          const gx = this.beamX(i, b.stub);
          const a = rnd(0, 6.2832);
          const sp = rnd(0.4, 1.6);
          this.spark(gx, rnd(-0.05, 0.05), Math.cos(a) * sp - (i === 0 ? 0.5 : -0.5), Math.sin(a) * sp, rnd(0.2, 0.5), rnd(1.4, 2.6), COL[i].hot, 1.4);
        }
      }
    }

    stepParts(dt) {
      const P = this.parts;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.life -= dt;
        if (p.life <= 0) {
          P[i] = P[P.length - 1];
          P.pop();
          continue;
        }
        if (p.k === "s" || p.k === "e") {
          const d = Math.exp(-p.drag * dt);
          p.vx *= d;
          p.vy *= d;
          if (p.k === "e") p.vy += 0.12 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }
      }
    }

    drawParts() {
      const c = this.fx;
      const S = this.fxS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, this.fxCanvas.width, this.fxCanvas.height);
      if (!this.parts.length) return;
      // the shader shifts the scene by +shake in game space, so the sparks move the other way
      const kx = (this.shakeX || 0) * this.short * S;
      const ky = (this.shakeY || 0) * this.short * S;
      if (this.portrait) c.setTransform(S, 0, 0, S, -ky, -kx);
      else c.setTransform(S, 0, 0, S, -kx, ky);
      c.globalCompositeOperation = "lighter";
      c.lineCap = "round";
      const short = this.short;
      for (const p of this.parts) {
        const a = clamp(p.life / p.max, 0, 1);
        if (p.k === "s") {
          const [sx, sy] = this.g2s(p.x, p.y);
          const [tx, ty] = this.g2s(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          const col = p.c;
          c.strokeStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + (a * 0.9).toFixed(3) + ")";
          c.lineWidth = p.size * (0.4 + 0.6 * a) * (short / 520 + 0.5);
          c.beginPath();
          c.moveTo(sx, sy);
          c.lineTo(tx, ty);
          c.stroke();
        } else if (p.k === "e") {
          const [sx, sy] = this.g2s(p.x, p.y);
          const col = p.c;
          c.fillStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + (a * 0.85).toFixed(3) + ")";
          c.beginPath();
          c.arc(sx, sy, p.size * (0.5 + 0.5 * a), 0, 6.2832);
          c.fill();
        } else if (p.k === "ring") {
          const t = 1 - a;
          const r = lerp(p.r0, p.r1, 1 - (1 - t) * (1 - t)) * short;
          const [sx, sy] = this.g2s(p.x, p.y);
          const col = p.c;
          c.strokeStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + (a * 0.85).toFixed(3) + ")";
          c.lineWidth = p.wd * a + 0.5;
          c.beginPath();
          c.arc(sx, sy, Math.max(1, r), 0, 6.2832);
          c.stroke();
        } else if (p.k === "slash") {
          // a bright line across the whole beam at the cut
          const [ax, ay] = this.g2s(p.x, -0.2);
          const [bx, by] = this.g2s(p.x, 0.2);
          c.strokeStyle = "rgba(255,255,255," + (a * 0.95).toFixed(3) + ")";
          c.lineWidth = 2 + 5 * a;
          c.beginPath();
          c.moveTo(ax, ay);
          c.lineTo(bx, by);
          c.stroke();
        }
      }
      c.globalCompositeOperation = "source-over";
    }

    /* ---------------------------------------------------------------- */
    /*  Rendering                                                        */
    /* ---------------------------------------------------------------- */

    draw() {
      const gl = this.gl;
      if (!gl || gl.isContextLost()) return;
      const w = this.world;
      const mz = this.mz;
      const U = this.U;
      const vt = this.vt;
      const ph = w.phase;
      const cx = w.x * mz;
      const T0 = this.tier[0];
      const T1 = this.tier[1];
      const Tavg = (T0 + T1) / 16;

      // trauma shake, in game units
      const tr = this.trauma * this.trauma;
      const idle = this.calm ? 0.0005 : 0.0016;
      this.shakeX = (Math.sin(vt * 61.3) + Math.sin(vt * 37.1 + 1.7)) * 0.5 * (tr * 0.024 + idle);
      this.shakeY = (Math.sin(vt * 53.7 + 4.2) + Math.sin(vt * 29.9)) * 0.5 * (tr * 0.024 + idle);

      gl.viewport(0, 0, this.bw, this.bh);
      gl.uniform2f(U.uRes, this.bw, this.bh);
      gl.uniform1f(U.uTime, vt);
      gl.uniform1f(U.uPort, this.portrait ? 1 : 0);
      gl.uniform1f(U.uMz, mz);
      gl.uniform1f(U.uHalf, this.half);
      gl.uniform1f(U.uCx, cx);
      gl.uniform2f(U.uShake, this.shakeX, this.shakeY);
      gl.uniform1f(U.uFlash, Math.min(1, this.flash) * 0.55);

      const dt = 1 / 60;
      for (let i = 0; i < 2; i++) {
        const b = w.beams[i];
        const adv = i === 0 ? w.x : -w.x;
        const T = i === 0 ? T0 : T1;
        const W0 = (0.09 + 0.075 * (T / 8)) * (this.portrait ? 1.3 : 1);
        const g0 = isFinite(b.stub) ? b.stub * mz : 99;
        const g1 = isFinite(b.front) ? b.front * mz : 99;
        const head = b.head * mz;
        const vis = ph === "charge" ? 0 : 1;
        let thick = (0.5 + 0.5 * b.push) * clamp(1 + 0.34 * adv, 0.6, 1.5);
        let glory = 0;
        if (ph === "result") {
          if (w.winner === i) {
            thick = 1.5 + 0.2 * Math.sin(vt * 30);
            glory = smooth(0, 0.4, w.phaseT) * (1 - smooth(1.3, 2.1, w.phaseT));
          } else thick = 0.3;
        }
        const stubGlow = b.timer > 0 ? 0.85 + 0.15 * Math.sin(vt * 40) : b.repairing ? 1 : 0;
        const frontGlow = isFinite(b.front) && b.front < b.head - 0.02 ? 0.9 : 0;
        const charge = ph === "charge" ? clamp(w.phaseT / Sim.CFG.chargeTime, 0, 1) : 1;
        const danger = ph === "result" ? 0 : clamp((-adv - 0.45) / 0.45, 0, 1);
        const flash = this.flashBeam[i] + glory * 0.5;
        const B = i === 0 ? U.uBa : U.uBb;
        const P = i === 0 ? U.uPa : U.uPb;
        const E = i === 0 ? U.uEa : U.uEb;
        const X = i === 0 ? U.uXa : U.uXb;
        gl.uniform4f(B, g0, g1, head, W0);
        gl.uniform4f(P, T, thick, flash, vis);
        gl.uniform4f(E, stubGlow * (0.7 + 0.3 * this.flashBeam[i] + 0.3), frontGlow, charge, this.dissolve[i]);
        gl.uniform4f(X, danger, glory, 0, 0);
      }

      // the clash sphere
      let R;
      let en;
      if (ph === "result") {
        const pt = w.phaseT;
        R = lerp(0.2, 0.36, smooth(0, 0.3, pt));
        en = 1.35 * (1 - smooth(0.15, 1.8, pt));
      } else {
        const target = ph === "clash" ? 1 : ph === "fire" ? smooth(0.82, 1, w.fireP) : 0;
        this.ballEn += (target - this.ballEn) * (1 - Math.exp(-14 * dt));
        en = this.ballEn;
        R = 0.12 + 0.03 * Tavg * 2 + 0.05 * Math.min(1, Math.abs(w.v) * 1.6);
      }
      this.ballR += (R - this.ballR) * (ph === "result" ? 0.4 : 0.15);
      const sA = w.beams[0].push + 0.02;
      const sB = w.beams[1].push + 0.02;
      this.mixA += (sA / (sA + sB) - this.mixA) * 0.18;
      gl.uniform4f(U.uBall, this.ballR, en, this.mixA, 0);

      const rp = [U.uRip0, U.uRip1, U.uRip2];
      for (let i = 0; i < 3; i++) {
        const r = this.ripples[i];
        if (r) gl.uniform4f(rp[i], r.x, r.y, r.age, r.amp * (1 - r.age / 1.1));
        else gl.uniform4f(rp[i], 0, 0, 0, 0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.drawParts();
    }

    /* ---------------------------------------------------------------- */
    /*  HUD                                                              */
    /* ---------------------------------------------------------------- */

    setText(el, t) {
      if (el._t !== t) {
        el._t = t;
        el.textContent = t;
      }
    }
    setHtml(el, t) {
      if (el._h !== t) {
        el._h = t;
        el.innerHTML = t;
      }
    }

    updateHud(dt) {
      const w = this.world;
      for (let i = 0; i < 2; i++) {
        const civ = w.civs[i];
        this.disp[i] += (civ.cur - this.disp[i]) * (1 - Math.exp(-9 * dt));
        if (Math.abs(civ.cur - this.disp[i]) < 0.5) this.disp[i] = civ.cur;
        this.setText(this.el.amt[i], fmt(this.disp[i]));
        this.setText(this.el.age[i], AGES[civ.age].name);
        this.setText(this.el.yield[i], "+" + fmt(w.yieldFor(i)) + " / win");
        if (this.pipAge[i] !== civ.age) {
          this.pipAge[i] = civ.age;
          const pips = this.el.pips[i].children;
          for (let k = 0; k < pips.length; k++) pips[k].className = k <= civ.age ? "on" : "";
        }
      }
      const rel = w.rel;
      this.setText(this.el.rel, rel === "isolated" ? "Isolated" : rel === "contact" ? "Contact" : "War");
      this.el.rel.className = "ec-rel " + rel;
      const showFront = rel === "war";
      this.el.front.classList.toggle("off", !showFront);
      if (showFront) this.el.front.firstElementChild.style.left = clamp((w.front + 1) * 50, 0, 100) + "%";

      this.badgeT -= dt;
      if (this.badgeT <= 0) {
        this.badgeT = 0.3;
        const can = w.shop(0).some((s) => s.canBuy) || w.shop(1).some((s) => s.canBuy) || w.tradeOffer().canBuy;
        this.el.shopBtn.classList.toggle("glow", can && !this.sheetOpen);
        let hint = "";
        if (!this.tips.tap) hint = "Tap a beam to sever it — the other god surges";
        else if (can && !this.tips.shop) hint = "Spend your gifts at the Shrines";
        this.setText(this.el.hint, hint);
        this.el.hint.classList.toggle("on", !!hint && !this.sheetOpen);
      }
    }

    banner(t1, t2, col, dur) {
      this.el.b1.textContent = t1;
      this.el.b2.textContent = t2 || "";
      this.el.banner.style.setProperty("--bc", col || "#fff");
      this.el.banner.classList.add("show");
      this.bannerT = performance.now() + dur * 1000;
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => this.el.banner.classList.remove("show"), dur * 1000);
    }
    hideBanner() {
      if (this.bannerT && performance.now() > this.bannerT - 100) this.el.banner.classList.remove("show");
    }

    showChain(n) {
      const el = this.el.chain;
      el.textContent = "CHAIN ×" + n;
      el.classList.remove("pop");
      void el.offsetWidth;
      el.classList.add("pop");
    }

    toast(html, cls) {
      const t = document.createElement("div");
      t.className = "ec-toast" + (cls ? " " + cls : "");
      t.innerHTML = html;
      this.el.log.appendChild(t);
      while (this.el.log.children.length > 2) this.el.log.removeChild(this.el.log.firstChild);
      setTimeout(() => t.parentNode && t.parentNode.removeChild(t), 4300);
    }

    floatAt(side, text) {
      const chip = this.el.civ[side];
      const r = chip.getBoundingClientRect();
      const R = this.root.getBoundingClientRect();
      const f = document.createElement("div");
      f.className = "ec-float " + (side === 0 ? "ec-a" : "ec-b");
      f.style.setProperty("--c", side === 0 ? "#ffae3a" : "#5fc8ff");
      f.style.left = r.left - R.left + r.width / 2 - 22 + "px";
      f.style.top = r.top - R.top + r.height + 2 + "px";
      f.textContent = text;
      this.el.hud.appendChild(f);
      setTimeout(() => f.parentNode && f.parentNode.removeChild(f), 1600);
    }

    /* ---------------------------------------------------------------- */
    /*  The shop                                                         */
    /* ---------------------------------------------------------------- */

    costHtml(side, it) {
      if (it.maxed) return '<span class="ec-maxed">Maxed</span>';
      if (it.locked) return '<span class="ec-lock">' + esc(it.locked) + "</span>";
      const w = this.world;
      const own = w.civs[side].cur >= it.cost.own;
      const oth = w.civs[1 - side].cur >= it.cost.other;
      const a = '<span class="' + (own ? "" : "lack") + '"><i class="ec-coin ec-coin-' + CIVS[side].id + '"></i>' + fmt(it.cost.own) + "</span>";
      const b = '<span class="' + (oth ? "" : "lack") + '"><i class="ec-coin ec-coin-' + CIVS[1 - side].id + '"></i>' + fmt(it.cost.other) + "</span>";
      return '<span class="ec-cost">' + a + b + "</span>";
    }

    itemHtml(side, it) {
      const lvl = it.id === "advance" ? "Age " + (it.level + 1) + "/" + (it.max + 1) : "Lv " + it.level + "/" + it.max;
      return (
        '<button type="button" class="ec-item' + (it.canBuy ? " can" : "") + (it.maxed ? " maxed" : "") + '" data-side="' + side + '" data-id="' + it.id + '">' +
        '<span class="ec-item-top"><b>' + esc(it.name) + "</b><em>" + lvl + "</em></span>" +
        '<span class="ec-item-desc">' + esc(it.desc) + "</span>" + this.costHtml(side, it) + "</button>"
      );
    }

    renderShop() {
      const w = this.world;
      if (!w || w.demo) return;
      const col = (side) => {
        const civ = w.civs[side];
        const d = CIVS[side];
        return (
          '<section class="ec-col ec-col-' + d.id + '">' +
          '<div class="ec-col-h"><div><div class="n">' + d.god + ", " + d.epithet + '</div><div class="s">The ' + d.name + " · " + AGES[civ.age].name +
          " · +" + fmt(w.yieldFor(side)) + " per win</div></div>" +
          '<div class="c"><i class="ec-coin ec-coin-' + d.id + '"></i>' + fmt(civ.cur) + "</div></div>" +
          '<div class="ec-ageblurb">' + esc(AGES[civ.age].blurb) + "</div>" +
          w.shop(side).map((it) => this.itemHtml(side, it)).join("") +
          "</section>"
        );
      };
      const rel = w.rel;
      const relText =
        rel === "isolated"
          ? "The two peoples do not know the other exists. When both reach the Iron Age, they will meet."
          : rel === "contact"
          ? "The peoples have met. Trade flows and tempers rise; war is coming (" + Math.max(0, Sim.TENSION_ROUNDS - w.contactRounds) + " clashes away)."
          : "The peoples are at war. The front shifts with their strength and with the favour of each god's recent wins. A civilisation that is overrun falls back " +
            Sim.CONQUEST_FALL + " ages.";
      const st = w.stats;
      const html =
        '<div class="ec-sheet-in">' +
        '<div class="ec-sh-head"><div class="ec-sh-title">The Shrines</div><button type="button" class="ec-x" data-act="close" aria-label="Close">&#10005;</button></div>' +
        '<div class="ec-cols">' + col(0) + col(1) + "</div>" +
        '<section class="ec-realm"><h3>The Mortal Realm — ' + (rel === "isolated" ? "Isolated" : rel === "contact" ? "Contact" : "War") + "</h3><p>" + relText + "</p>" +
        (rel === "war"
          ? '<div class="ec-front"><i style="left:' + clamp((w.front + 1) * 50, 0, 100) + '%"></i></div><p style="display:flex;justify-content:space-between"><span>' + CIVS[0].name +
            " advance ▸</span><span>◂ " + CIVS[1].name + " advance</span></p>" +
            (w.truce > 0 ? "<p>A fragile truce holds after the last conquest.</p>" : "")
          : "") +
        this.itemHtml(0, w.tradeOffer()).replace('data-side="0"', 'data-side="0"') +
        "</section>" +
        '<div class="ec-foot"><button type="button" data-act="sound">Sound: ' + (this.sfx.muted ? "off" : "on") + '</button><button type="button" data-act="calm">Calm mode: ' +
        (this.calm ? "on" : "off") + '</button><button type="button" data-act="reset">Begin anew</button></div>' +
        '<div class="ec-stats">' + st.wins[0] + " " + CIVS[0].name + " wins · " + st.wins[1] + " " + CIVS[1].name + " wins · " + st.taps + " cuts" +
        (st.fastest ? " · fastest " + st.fastest.toFixed(1) + "s" : "") + " · " + w.rounds + " clashes</div>" +
        "</div>";
      this.el.sheet.innerHTML = html;
    }

    /* ---------------------------------------------------------------- */
    /*  Teardown                                                         */
    /* ---------------------------------------------------------------- */

    destroy() {
      if (this.dead && !this.gl) return;
      this.saveNow();
      this.dead = true;
      cancelAnimationFrame(this.raf);
      clearTimeout(this.bannerTimer);
      window.removeEventListener("resize", this.onResize);
      window.removeEventListener("orientationchange", this.onResize);
      document.removeEventListener("keydown", this.onKey);
      this.root.removeEventListener("pointerdown", this.onDown);
      this.glCanvas.removeEventListener("webglcontextlost", this.onLost);
      this.sfx.close();
      if (navigator.vibrate) {
        try {
          navigator.vibrate(0);
        } catch (e) {}
      }
      try {
        const ext = this.gl && this.gl.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
      } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Boot                                                               */
  /* ------------------------------------------------------------------ */

  function injectStyle() {
    if (document.getElementById("ec-style")) return;
    const s = document.createElement("style");
    s.id = "ec-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function launchEternalClash(opts) {
    if (window.eternalClashGame) return window.eternalClashGame;
    opts = opts || {};
    injectStyle();
    const root = document.createElement("div");
    root.id = "ec-root";
    root.className = "ec-intro";
    root.innerHTML = HTML;
    document.getElementById("game-container").appendChild(root);

    let game = null;
    const handle = {
      root: root,
      get game() {
        return game;
      },
      destroy: function () {
        if (game) game.destroy();
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
    window.eternalClashGame = handle;
    try {
      game = new EternalClash(root, opts);
      // the HUD fades in once the player has pressed Begin
      if (opts.skipTitle) game.begin(!!opts.continueSave);
      else root.classList.add("ec-intro");
    } catch (err) {
      const f = root.querySelector(".ec-fatal");
      f.querySelector(".ec-fatal-msg").textContent = String((err && err.message) || err);
      f.hidden = false;
      f.querySelector(".ec-fatal-menu").onclick = () => {
        if (typeof window.returnToMenu === "function") window.returnToMenu();
      };
    }
    return handle;
  }

  window.launchEternalClash = launchEternalClash;
})();
