/*
 * ETERNAL CLASH — synthesised sound (WebAudio, no files).
 *
 * Two persistent beam voices (a detuned saw + square through a resonant
 * low-pass, one per god) swell and brighten with how hard each beam is
 * pushing, over a bandpassed-noise roar and a sub rumble that follow the
 * clash energy. One-shots: the cut zap (pitched up by the tap chain), the
 * re-ignition whoosh, the win boom with a per-god chime, coins, shop and
 * age fanfares. The context is only created on the first gesture.
 *
 * Window global: EternalClashAudio = { Sfx }.
 */
(function (root) {
  "use strict";

  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

  class Sfx {
    constructor(muted) {
      this.muted = !!muted;
      this.ctx = null;
    }

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === "suspended") this.ctx.resume();
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
      } catch (e) {
        return false;
      }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 6;
      this.master.connect(comp);
      comp.connect(c.destination);

      const len = c.sampleRate * 2;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // one voice per beam
      this.voices = [0, 1].map((i) => {
        const o1 = c.createOscillator();
        o1.type = "sawtooth";
        o1.frequency.value = i ? 58 : 65;
        const o2 = c.createOscillator();
        o2.type = "square";
        o2.frequency.value = i ? 58.7 : 65.8;
        const f = c.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 300;
        f.Q.value = 5;
        const g = c.createGain();
        g.gain.value = 0;
        o1.connect(f);
        o2.connect(f);
        f.connect(g);
        g.connect(this.master);
        o1.start();
        o2.start();
        return { o1: o1, o2: o2, f: f, g: g, base: i ? 58 : 65 };
      });

      const roar = c.createBufferSource();
      roar.buffer = this.noiseBuf;
      roar.loop = true;
      this.roarBp = c.createBiquadFilter();
      this.roarBp.type = "bandpass";
      this.roarBp.frequency.value = 900;
      this.roarBp.Q.value = 0.5;
      this.roarG = c.createGain();
      this.roarG.gain.value = 0;
      roar.connect(this.roarBp);
      this.roarBp.connect(this.roarG);
      this.roarG.connect(this.master);
      roar.start();

      const rum = c.createBufferSource();
      rum.buffer = this.noiseBuf;
      rum.loop = true;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 130;
      this.rumG = c.createGain();
      this.rumG.gain.value = 0;
      rum.connect(lp);
      lp.connect(this.rumG);
      this.rumG.connect(this.master);
      rum.start();
      return true;
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }

    // Called every frame: pushes are 0..1 per beam, energy 0..1, tier 0..8.
    beams(pushA, pushB, energy, tier, active) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const pushes = [pushA, pushB];
      for (let i = 0; i < 2; i++) {
        const v = this.voices[i];
        const p = active ? pushes[i] : 0;
        v.g.gain.setTargetAtTime(active ? 0.035 + 0.075 * p : 0, t, 0.05);
        v.f.frequency.setTargetAtTime(160 + 1900 * p * p + 60 * tier, t, 0.05);
        const fr = v.base * (1 + 0.04 * tier) * (0.9 + 0.12 * p);
        v.o1.frequency.setTargetAtTime(fr, t, 0.06);
        v.o2.frequency.setTargetAtTime(fr * 1.012, t, 0.06);
      }
      this.roarG.gain.setTargetAtTime(active ? 0.02 + 0.06 * energy : 0, t, 0.08);
      this.roarBp.frequency.setTargetAtTime(500 + 1500 * (pushA + pushB) * 0.5, t, 0.08);
      this.rumG.gain.setTargetAtTime(active ? 0.16 * energy : 0, t, 0.1);
    }

    _noise(dur, type, f0, f1, vol, delay) {
      const c = this.ctx;
      const t = c.currentTime + (delay || 0);
      const s = c.createBufferSource();
      s.buffer = this.noiseBuf;
      const bp = c.createBiquadFilter();
      bp.type = type;
      bp.frequency.setValueAtTime(f0, t);
      bp.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      bp.Q.value = 1.2;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      s.start(t, Math.random());
      s.stop(t + dur + 0.05);
    }

    _tone(type, f0, f1, dur, vol, delay) {
      const c = this.ctx;
      const t = c.currentTime + (delay || 0);
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.05);
    }

    zap(side, chain) {
      if (!this.ctx) return;
      const k = Math.pow(1.09, Math.min(8, chain - 1));
      this._noise(0.2, "bandpass", 5200 * k, 500, 0.35);
      this._tone("sawtooth", 1100 * k, 140, 0.2, 0.16);
      this._tone("sine", 70, 38, 0.18, 0.3);
    }
    repair() {
      if (!this.ctx) return;
      this._noise(0.32, "bandpass", 300, 3400, 0.13);
    }
    charge(side) {
      if (!this.ctx) return;
      this._tone("sine", 90, 420, 0.5, 0.06);
    }
    fire() {
      if (!this.ctx) return;
      this._noise(0.4, "bandpass", 400, 2600, 0.2);
      this._tone("sawtooth", 80, 260, 0.38, 0.09);
    }
    thump() {
      if (!this.ctx) return;
      this._tone("sine", 120, 36, 0.4, 0.4);
      this._noise(0.3, "lowpass", 900, 80, 0.3);
    }
    boom(side) {
      if (!this.ctx) return;
      this._tone("sine", 140, 26, 1.1, 0.7);
      this._noise(1.3, "lowpass", 2600, 60, 0.55);
      this._noise(0.5, "bandpass", 3800, 400, 0.22);
      // a chime per god: bright and major for the sun, hollow and suspended for the moon
      const notes = side === 0 ? [72, 76, 79, 84, 88] : [69, 72, 76, 81, 84];
      notes.forEach((n, i) => this._tone("triangle", NOTE(n), NOTE(n) * 0.996, 0.9, 0.075, 0.12 + i * 0.075));
    }
    coin(side, n) {
      if (!this.ctx) return;
      const b = side === 0 ? 88 : 84;
      this._tone("square", NOTE(b), NOTE(b), 0.09, 0.05, 0.0);
      this._tone("square", NOTE(b + 7), NOTE(b + 7), 0.22, 0.05, 0.07);
    }
    buy() {
      if (!this.ctx) return;
      [76, 83, 88].forEach((n, i) => this._tone("triangle", NOTE(n), NOTE(n), 0.2, 0.09, i * 0.06));
    }
    deny() {
      if (!this.ctx) return;
      this._tone("square", 140, 100, 0.14, 0.06);
    }
    age() {
      if (!this.ctx) return;
      [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => {
        this._tone("sawtooth", NOTE(n), NOTE(n), 0.5, 0.045, i * 0.09);
        this._tone("triangle", NOTE(n + 12), NOTE(n + 12), 0.6, 0.05, i * 0.09);
      });
      this._noise(0.9, "bandpass", 500, 4200, 0.14);
    }
    omen() {
      if (!this.ctx) return;
      this._tone("sawtooth", 98, 82, 1.4, 0.1);
      this._tone("sawtooth", 104, 86, 1.4, 0.08);
      this._noise(1.2, "lowpass", 600, 90, 0.2);
    }

    close() {
      try {
        if (this.ctx) this.ctx.close();
      } catch (e) {}
      this.ctx = null;
    }
  }

  root.EternalClashAudio = { Sfx: Sfx };
})(typeof self !== "undefined" ? self : this);
