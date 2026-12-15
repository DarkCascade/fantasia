/*
 * ETERNAL CLASH — the battlefield shader.
 *
 * The whole fight is ONE full-screen fragment pass (WebGL2 / GLSL ES 3.00):
 * nebula + stars, two cosmic gods, two analytic anime beams, the clash
 * sphere between them, lens ripples and the tone-mapped finish. Nothing is a
 * texture; every bloom, strand and arc is a closed-form function of the pixel
 * so it costs the same at any beam length and stays sharp at any size.
 *
 * Game space: the short side of the screen is 1.0 tall, the beam axis is y=0
 * and runs along x (portrait phones are rotated so the axis is vertical).
 * God A (Helion, sun) is at x = -uMz, god B (Selune, moon) at x = +uMz.
 * A beam's own coordinate `u` is the distance from its muzzle along the axis.
 *
 * Window global: EternalClashShader = { vs, fs }.
 */
(function (root) {
  "use strict";

  const VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

  const FS = `#version 300 es
precision highp float;
out vec4 oCol;

uniform vec2  uRes;
uniform float uTime;
uniform float uPort;   // 1 = portrait: the axis runs up the screen
uniform float uMz;     // |x| of each god's muzzle
uniform float uHalf;   // half-length of the visible axis
uniform float uCx;     // clash point x
uniform vec4  uBa;     // beam A: gap start, gap end, head, half-width
uniform vec4  uBb;
uniform vec4  uPa;     // beam A: tier, thickness, flash, visibility
uniform vec4  uPb;
uniform vec4  uEa;     // god/beam A: stub glow, front glow, charge, dissolve
uniform vec4  uEb;
uniform vec4  uXa;     // god A: danger, glory, -, -
uniform vec4  uXb;
uniform vec4  uBall;   // radius, energy, weight of A's colour, spin
uniform vec4  uRip0;   // lens ripples: x, y, age, amplitude
uniform vec4  uRip1;
uniform vec4  uRip2;
uniform vec2  uShake;
uniform float uFlash;

const vec3 A_HOT = vec3(1.00, 0.93, 0.72);
const vec3 A_MID = vec3(1.00, 0.48, 0.07);
const vec3 A_EDG = vec3(0.82, 0.07, 0.03);
const vec3 A_ACC = vec3(1.00, 0.82, 0.28);
const vec3 B_HOT = vec3(0.86, 0.97, 1.00);
const vec3 B_MID = vec3(0.10, 0.60, 1.00);
const vec3 B_EDG = vec3(0.22, 0.08, 0.92);
const vec3 B_ACC = vec3(0.40, 1.00, 0.95);

/* ---------------------------------------------------------------- noise */

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm3(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / 0.875;
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / 0.9375;
}

/* ----------------------------------------------------------- background */

vec3 background(vec2 p) {
  float side = clamp(0.5 + p.x / (uHalf * 2.2), 0.0, 1.0);
  vec3 col = vec3(0.010, 0.008, 0.026);
  float n1 = fbm3(p * 1.3 + vec2(uTime * 0.008, 2.0));
  float n2 = fbm3(p * 2.6 - vec2(uTime * 0.013, 3.1) + n1 * 1.6);
  vec3 tint = mix(vec3(0.45, 0.13, 0.05), vec3(0.05, 0.18, 0.52), smoothstep(0.25, 0.75, side));
  col += tint * pow(n2, 2.4) * 0.34;
  col += vec3(0.22, 0.10, 0.42) * pow(n1, 3.0) * 0.22;
  // two parallax star layers
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 11.0 : 24.0;
    vec2 g = p * sc + vec2(float(l) * 31.7, 0.0);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash21(id);
    vec2 o = (vec2(hash21(id + 7.1), hash21(id + 3.3)) - 0.5) * 0.6;
    float d = length(f - o);
    float tw = 0.55 + 0.45 * sin(uTime * (1.0 + h * 3.0) + h * 60.0);
    float s = smoothstep(l == 0 ? 0.06 : 0.04, 0.0, d) * step(l == 0 ? 0.80 : 0.86, h) * tw;
    col += mix(vec3(1.0, 0.92, 0.80), vec3(0.75, 0.88, 1.0), hash21(id + 1.7)) * s * (l == 0 ? 0.9 : 0.6);
  }
  return col;
}

/* ----------------------------------------------------------------- beam */

vec3 beam(vec2 p, float mzx, float dir, vec4 B, vec4 P, vec4 E,
          vec3 hot, vec3 mid, vec3 edg, vec3 acc, float seed) {
  float vis = P.w;
  if (vis <= 0.001) return vec3(0.0);
  float u = (p.x - mzx) * dir;
  float g0 = B.x, g1 = B.y, head = B.z, W0 = B.w;
  float tier = P.x, thick = P.y, flash = P.z;
  float T = tier * 0.125;
  float t = uTime;

  float taper = mix(0.55, 1.0, smoothstep(0.0, 0.3, u));
  float pulse = 1.0 + 0.07 * sin(u * 11.0 - t * 17.0 + seed) + 0.035 * sin(u * 29.0 - t * 33.0 + seed * 2.0);
  float bulge = 1.0 + 0.30 * exp(-pow((u - head) / 0.16, 2.0));
  float W = max(W0 * thick * taper * pulse * bulge, 1e-3);
  float yw = 0.008 * sin(u * 13.0 - t * 23.0 + seed) * (1.0 + 2.5 * exp(-pow(u - head, 2.0) * 30.0));
  float py = p.y - yw;
  float r = abs(py) / W;
  float ry = py / W;

  // which parts of the beam are lit (the cut leaves a gap g0..g1)
  float e = 0.03;
  float on1 = 1.0 - smoothstep(g0 - e, g0 + e, u);
  float on2 = smoothstep(g1 - e, g1 + e, u);
  float tailC = (1.0 - smoothstep(head - 0.03, head + 0.05, u)) * smoothstep(-0.03, 0.02, u);
  float cov = clamp(on1 + on2, 0.0, 1.0) * tailC;
  float covG = clamp((1.0 - smoothstep(g0 - 0.22, g0 + 0.22, u)) + smoothstep(g1 - 0.22, g1 + 0.22, u), 0.0, 1.0)
             * (1.0 - smoothstep(head - 0.12, head + 0.22, u)) * smoothstep(-0.12, 0.05, u);

  vec3 res = vec3(0.0);
  if (r < 2.4) {
  // shell, plasma and core
  float nEdge = vnoise(vec2(u * 7.0 - t * 11.0, ry * 1.6 + seed));
  float shell = 1.0 - smoothstep(0.86, 1.02, r + (nEdge - 0.5) * 0.22);
  float inner = 1.0 - smoothstep(0.22, 0.96, r);
  float core = 1.0 - smoothstep(0.0, 0.40, r);
  float n = fbm(vec2(u * 2.6 - t * (8.0 + 5.0 * T), ry * 1.4 + seed));
  float streak = vnoise(vec2(u * 1.5 - t * 15.0, ry * 5.0 + seed * 3.0));
  vec3 c = mix(edg * 0.9, mid, smoothstep(0.0, 1.0, inner));
  c = mix(c, hot, pow(core, 2.2));
  c *= 0.66 + 0.72 * n;
  c += acc * pow(streak, 3.0) * inner * 0.8;
  float band = pow(0.5 + 0.5 * sin(u * 7.0 - t * 12.0 + seed), 6.0);
  c += hot * band * core * 0.5;
  float rim = exp(-pow((r - 0.93) / 0.07, 2.0));
  c += mix(mid, hot, 0.3) * rim * 1.05;
  res = c * shell * cov;

  // interleaved energy strands: one at first, three by the later ages
  float strands = 1.0 + floor(tier / 3.0);
  for (int k = 0; k < 3; k++) {
    if (float(k) >= strands) break;
    float fk = float(k);
    float ph = u * (10.0 + 1.5 * fk) - t * (9.0 + 3.0 * fk) + fk * 2.094 + seed;
    float yy = 0.70 * sin(ph);
    float dd = abs(ry - yy);
    float depth = 0.45 + 0.55 * cos(ph);
    res += acc * exp(-pow(dd / 0.075, 2.0)) * (0.30 + depth) * 1.0 * cov;
  }

  // streamers: dashes racing along the beam and past its edges
  float rowF = (ry + 2.2) * 2.6;
  float rowId = floor(rowF);
  float rh = hash21(vec2(rowId, seed + 3.0));
  float cu = u * 2.4 - t * (2.2 + 3.2 * rh) + rh * 17.0;
  float cOk = step(0.55, hash21(vec2(floor(cu), rowId + seed)));
  float cf = fract(cu);
  float dash = smoothstep(0.0, 0.04, cf) * (1.0 - smoothstep(0.12, 0.5, cf));
  float rowLine = exp(-pow((fract(rowF) - 0.5) / 0.09, 2.0));
  float inRange = 1.0 - smoothstep(1.5, 2.2, abs(ry));
  res += mix(acc, hot, 0.5) * dash * cOk * rowLine * inRange * cov * (0.65 + T);

  // crawling lightning
  float tick = floor(t * 8.0 + seed);
  float ay = (vnoise(vec2(u * 6.0 + tick * 3.7, tick)) * 2.0 - 1.0) * 1.8 * (0.5 + T);
  float ad = abs(ry - ay);
  float arc = exp(-ad / 0.04) * step(0.45, hash21(vec2(tick, seed))) * smoothstep(0.0, 0.25, u);
  res += hot * arc * 1.1 * cov * (0.3 + T);

  }

  // halo (long, coloured falloff, wider than the beam)
  float halo = 1.0 / (1.0 + r * r * 3.2);
  float halo2 = 1.0 / (1.0 + r * r * 0.35) * (1.0 - smoothstep(2.5, 5.0, r));
  res += (mid * halo * 0.55 + edg * halo2 * 0.20) * covG * (0.55 + 0.45 * thick);

  res *= 1.0 + flash * 1.3;

  // the cut: a white-hot seam across the beam and a spark where it is dammed
  if (E.x > 0.0 && g0 < 50.0) {
    vec2 dv = p - vec2(mzx + dir * g0, 0.0);
    float ds2 = dot(dv, dv);
    float slash = exp(-abs(dv.x) / 0.010) * exp(-pow(dv.y / (W0 * 1.7), 2.0));
    float blob = exp(-ds2 / (W0 * W0 * 0.9));
    float lor = 0.05 / (ds2 * 60.0 + 0.05);
    res += (hot * (slash * 2.4 + blob * 1.7) + mid * lor * 1.8) * E.x;
  }
  // the head of the severed remnant (a comet) as it is eaten away
  if (E.y > 0.0 && g1 < 50.0) {
    vec2 dv = p - vec2(mzx + dir * g1, 0.0);
    float ds2 = dot(dv, dv);
    float blob = exp(-ds2 / (W0 * W0 * 0.6));
    float lor = 0.04 / (ds2 * 90.0 + 0.04);
    res += (acc * blob * 1.4 + hot * lor * 1.2) * E.y;
  }
  return res * vis;
}

/* ----------------------------------------------------------------- gods */

vec3 god(vec2 p, float side, vec4 P, vec4 E, vec4 X, float style,
         vec3 hot, vec3 mid, vec3 edg, vec3 acc, float seed) {
  vec2 q = vec2((p.x - side * uMz) * side, p.y);   // q.x > 0 points away from the fight
  float tier = P.x;
  float T = tier * 0.125;
  float t = uTime;
  float charge = E.z;
  float dis = E.w;
  float danger = X.x;
  float glory = X.y;

  vec2 c = vec2(0.17, 0.0);
  vec2 d = q - c;
  float L = length(d);
  float ang = atan(d.y, d.x);
  float R = 0.118 + 0.018 * T;
  vec3 col = vec3(0.0);
  if (L > R * 4.6) {
    vec2 qe = q - vec2(0.05, 0.0);
    vec3 o = mid * 0.24 / (1.0 + pow(L / (R * 1.8), 2.0) * 3.0);
    o += vec3(1.0, 0.15, 0.08) * danger * (0.6 + 0.4 * sin(t * 9.0)) * 0.20 / (1.0 + dot(qe, qe) * 5.0);
    o *= 1.0 + glory * 0.9;
    o += hot * glory * 0.25 / (1.0 + dot(d, d) * 14.0);
    return o;
  }

  // dissolve: the loser comes apart along a noise front
  float dn = fbm3(q * 7.0 + seed);
  float v = dn * 0.9 + 0.1;
  float thr = dis * 1.15;
  float keep = smoothstep(thr - 0.10, thr + 0.02, v);
  float zone = exp(-pow(L / (R * 2.4), 2.0));
  float burn = exp(-pow((v - thr + 0.03) / 0.05, 2.0)) * step(0.001, dis) * zone;

  float tex = fbm(d * (style < 0.5 ? 9.0 : 6.5) + vec2(t * 0.3, seed));
  float shape;
  vec3 body;
  if (style < 0.5) {
    // Helion: a granulated sun with a ring of rays
    shape = 1.0 - smoothstep(R * 0.94, R, L);
    body = mix(edg, mid, tex) * (0.55 + 0.95 * tex);
    body += hot * pow(1.0 - clamp(L / R, 0.0, 1.0), 2.0) * 0.8;
    float N = 10.0 + 2.0 * floor(tier * 0.5);
    float a2 = ang + t * 0.12;
    float rr = pow(max(0.0, cos(a2 * N)), 5.0);
    float lenR = R * (1.12 + 0.55 * rr);
    float rays = rr * (1.0 - smoothstep(R * 0.97, lenR, L)) * smoothstep(R * 0.85, R * 1.0, L);
    col += mix(mid, acc, 0.5) * rays * 1.8;
  } else {
    // Selune: a pale crescent whose horns cup the beam
    float outer = 1.0 - smoothstep(R * 0.94, R, L);
    float cut = 1.0 - smoothstep(R * 0.80, R * 0.84, length(d - vec2(-R * 0.55, 0.0)));
    shape = clamp(outer - cut, 0.0, 1.0);
    float crater = smoothstep(0.55, 0.7, vnoise(d * 22.0 + seed));
    body = mix(vec3(0.07, 0.14, 0.40), vec3(0.50, 0.78, 1.0), pow(tex, 1.4)) * (0.85 - 0.25 * crater);
    body += hot * pow(1.0 - clamp(L / R, 0.0, 1.0), 3.0) * 0.35;
    // drifting motes inside the hollow of the crescent
    vec2 dm = q - vec2(0.06, 0.0);
    vec2 gi = floor(dm * 34.0);
    vec2 gf = fract(dm * 34.0) - 0.5;
    float hh = hash21(gi + seed);
    float mote = smoothstep(0.13, 0.0, length(gf - (vec2(hash21(gi + 1.1), hash21(gi + 2.2)) - 0.5) * 0.5))
               * step(0.7, hh) * (0.5 + 0.5 * sin(t * 2.0 + hh * 30.0));
    col += acc * mote * exp(-dot(dm, dm) * 12.0) * 1.0;
  }
  col += body * shape;

  // orbit rings: more of them as the civilisation ages
  float nR = 1.0 + floor(tier * 0.4);
  for (int k = 0; k < 4; k++) {
    if (float(k) >= nR) break;
    float fk = float(k);
    float Rk = R * (1.5 + 0.2 * fk);
    float dash = smoothstep(-0.25, 0.25, sin(ang * (5.0 + 2.0 * fk) + t * (0.55 - 0.23 * fk) * (mod(fk, 2.0) < 0.5 ? 1.0 : -1.0)));
    float line = exp(-pow((L - Rk) / 0.0045, 2.0)) * (0.30 + 0.70 * dash);
    col += mix(mid, hot, 0.35) * (line * 1.1 + exp(-pow((L - Rk) / 0.03, 2.0)) * 0.10);
    float oa = t * (0.7 - 0.2 * fk) + fk * 1.7 + seed;
    vec2 sp = c + Rk * vec2(cos(oa), sin(oa));
    col += hot * exp(-dot(q - sp, q - sp) / 0.00018) * 1.4;
  }

  // the eye the beam leaves from
  vec2 e = q - vec2(0.05, 0.0);
  float ey = e.y / (0.15 + 0.03 * T);
  float lidOpen = 0.35 + 0.65 * (1.0 - 0.75 * dis);
  float lid = 0.062 * max(0.0, 1.0 - ey * ey) * lidOpen;
  float inEye = (1.0 - smoothstep(lid - 0.006, lid, abs(e.x))) * step(abs(ey), 1.0);
  float ir = length(e - vec2(-0.012, 0.0));
  float iris = 1.0 - smoothstep(0.040, 0.050, ir);
  float pupil = exp(-pow(ir / 0.012, 2.0));
  float lidLine = exp(-pow((abs(e.x) - lid) / 0.006, 2.0)) * step(abs(ey), 1.0);
  col *= 1.0 - 0.88 * inEye;
  col += (mid * 0.55 + hot * iris * 0.9 + hot * pupil * 1.7) * inEye;
  col += acc * lidLine * 1.3 * (0.5 + 0.5 * lidOpen);

  // muzzle orb: swells while the god gathers power
  float dq = length(q);
  float orbR = 0.045 + 0.04 * charge + 0.01 * T;
  float orbP = 1.0 + 0.12 * sin(t * 20.0 + seed);
  col += hot * exp(-pow(dq / (orbR * orbP), 2.0) * 1.5) * 1.8 * (0.35 + 0.65 * charge);
  col += mid * 0.35 / (1.0 + pow(dq / orbR, 2.0) * 2.0) * (0.3 + charge);
  col += acc * exp(-abs(q.x) / 0.008) * exp(-pow(q.y / 0.12, 2.0)) * (0.2 + 0.7 * charge);
  float cp = fract(t * 1.4);
  float cr = (1.0 - cp) * 0.36;
  float chg = smoothstep(0.0, 0.12, charge) * (1.0 - smoothstep(0.85, 1.0, charge));
  col += mid * exp(-pow((dq - cr) / 0.012, 2.0)) * chg * 1.4;

  col *= keep;
  col += acc * burn * 2.6;
  // aura, danger and triumph
  col += mid * 0.24 / (1.0 + pow(L / (R * 1.8), 2.0) * 3.0) * keep;
  col += vec3(1.0, 0.15, 0.08) * danger * (0.6 + 0.4 * sin(t * 9.0)) * 0.20 / (1.0 + dot(q - vec2(0.05, 0.0), q - vec2(0.05, 0.0)) * 5.0);
  col *= 1.0 + glory * 0.9;
  col += hot * glory * 0.25 / (1.0 + dot(d, d) * 14.0);
  return col;
}

/* ----------------------------------------------------- the clash sphere */

vec3 ball(vec2 p) {
  float en = uBall.y;
  if (en <= 0.001) return vec3(0.0);
  en *= mix(1.0, 0.5, smoothstep(0.2, 0.5, uBall.x));
  vec2 d = p - vec2(uCx, 0.0);
  float R = uBall.x;
  float t = uTime;
  float L = length(d) / R;
  if (L > 4.8) return vec3(0.0);
  float ang = atan(d.y, d.x);
  float sw = fbm(vec2(ang * 1.2 + L * 3.0 - t * 4.0, L * 2.5 - t * 2.0));
  float k = smoothstep(-0.7, 0.7, d.x / R + (sw - 0.5) * 1.5 - (uBall.z - 0.5) * 1.8);
  vec3 mid = mix(A_MID, B_MID, k);
  vec3 hot = mix(A_HOT, B_HOT, k);
  vec3 acc = mix(A_ACC, B_ACC, k);
  float body = 1.0 - smoothstep(0.85, 1.05, L + (sw - 0.5) * 0.25);
  float core = exp(-L * L * 3.0);
  vec3 c = mid * (0.5 + sw * 1.2) * body + hot * core * 1.15 * body;
  float spikes = pow(0.5 + 0.5 * cos(ang * 9.0 + t * 3.0 + sw * 5.0), 3.0);
  c += mid * exp(-L * 1.1) * (0.45 + spikes * 0.9) * 0.9;
  c += mid * 0.7 / (1.0 + L * L * 2.5);
  // anamorphic streak across the beam
  c += hot * exp(-abs(d.x) / (R * 0.16)) * exp(-pow(d.y / (R * 2.2), 2.0)) * 0.8;
  // god rays
  float rays = pow(0.5 + 0.5 * sin(ang * 14.0 + t * 1.3 + sw * 1.2), 10.0);
  c += acc * rays * exp(-L * 1.2) * 0.4;
  // shockwave rings leaving the sphere
  for (int i = 0; i < 3; i++) {
    float ph = fract(t * 0.8 + float(i) / 3.0);
    float ring = exp(-pow((L - ph * 4.2) / 0.14, 2.0)) * (1.0 - ph);
    c += hot * ring * 0.22;
  }
  return c * en;
}

/* ------------------------------------------------------------ the finish */

vec2 ripple(vec2 p, vec4 r) {
  if (r.w <= 0.0) return p;
  vec2 d = p - r.xy;
  float L = length(d) + 1e-4;
  float rad = r.z * 1.9;
  float w = exp(-pow((L - rad) / 0.08, 2.0));
  return p - d / L * w * r.w * 0.06 * (1.0 - clamp(r.z / 0.9, 0.0, 1.0));
}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 d = gl_FragCoord.xy - 0.5 * uRes;
  if (uPort > 0.5) d = vec2(-d.y, d.x);
  vec2 p = d / min(uRes.x, uRes.y);
  p += uShake;
  p = ripple(p, uRip0);
  p = ripple(p, uRip1);
  p = ripple(p, uRip2);

  vec3 col = background(p);
  vec2 bc = p - vec2(uCx, 0.0);
  col += mix(A_MID, B_MID, 1.0 - uBall.z) * uBall.y * 0.10 / (1.0 + dot(bc, bc) * 5.0);

  col += god(p, -1.0, uPa, uEa, uXa, 0.0, A_HOT, A_MID, A_EDG, A_ACC, 1.3);
  col += god(p,  1.0, uPb, uEb, uXb, 1.0, B_HOT, B_MID, B_EDG, B_ACC, 7.7);
  if (p.x < uCx + 0.5) col += beam(p, -uMz,  1.0, uBa, uPa, uEa, A_HOT, A_MID, A_EDG, A_ACC, 1.3);
  if (p.x > uCx - 0.5) col += beam(p,  uMz, -1.0, uBb, uPb, uEb, B_HOT, B_MID, B_EDG, B_ACC, 7.7);
  col += ball(p);

  col += vec3(1.0, 0.96, 0.9) * uFlash * (0.55 + 0.45 / (1.0 + dot(bc, bc) * 2.0));
  col = aces(col * 0.86);

  // vignette and a touch of grain (kills banding in the dark gradients)
  vec2 vv = p / vec2(uHalf * 1.15, 0.62);
  col *= 1.0 - 0.42 * smoothstep(0.45, 1.25, length(vv));
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.018;
  oCol = vec4(max(col, 0.0), 1.0);
}
`;

  root.EternalClashShader = { vs: VS, fs: FS };
})(typeof self !== "undefined" ? self : this);
