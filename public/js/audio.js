// Synthesized sound effects (no audio files needed).
// Gunshots are layered like real recordings: a sharp crack, a distorted body with a fast
// filter sweep, a low "thump", the gun's mechanical action, and a room/outdoor echo (convolution reverb).
const SHOT = {
  //        body length, filter start/end, sub thump, loudness, distortion, reverb send, action sound
  pistol: { len: 0.16, f0: 9000, f1: 700, thump: 150, vol: 0.95, drive: 18, verb: 0.35, action: 'slide' },
  revolver: { len: 0.24, f0: 8000, f1: 500, thump: 110, vol: 1.0, drive: 24, verb: 0.5, action: 'hammer' },
  rifle: { len: 0.13, f0: 10000, f1: 800, thump: 130, vol: 0.85, drive: 20, verb: 0.35, action: null },
  smg: { len: 0.09, f0: 8000, f1: 900, thump: 170, vol: 0.7, drive: 14, verb: 0.25, action: null },
  shotgun: { len: 0.42, f0: 6000, f1: 300, thump: 75, vol: 1.0, drive: 26, verb: 0.5, action: 'pump' },
  sniper: { len: 0.35, f0: 11000, f1: 400, thump: 60, vol: 1.0, drive: 30, verb: 0.7, action: 'bolt' },
};

export class Sfx {
  constructor() { this.ctx = null; }

  /** Must be called from a user gesture (tap). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createDynamicsCompressor();
      this.master.threshold.value = -10;
      this.master.ratio.value = 6;
      this.master.connect(ctx.destination);

      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // Reverb impulse: decaying stereo noise with a couple of early reflections.
      const irLen = Math.floor(ctx.sampleRate * 1.6);
      const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const t = i / ctx.sampleRate;
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2) * (t < 0.01 ? 0.3 : 1);
        }
        for (const echo of [0.045, 0.11, 0.19]) {
          const at = Math.floor(echo * ctx.sampleRate) + ch * 40;
          for (let k = 0; k < 200; k++) data[at + k] += (Math.random() * 2 - 1) * 0.6 * (1 - k / 200);
        }
      }
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = ir;
      this.reverbOut = ctx.createGain();
      this.reverbOut.gain.value = 0.8;
      this.reverb.connect(this.reverbOut).connect(this.master);

      this.shapers = {};
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _shaper(drive) {
    if (this.shapers[drive]) return this.shapers[drive];
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    return (this.shapers[drive] = curve);
  }

  _env(gainNode, t, peak, len, attack = 0.002) {
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(peak, t + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + len);
  }

  /** Noise burst through a filter; returns the gain node so callers can add a reverb send. */
  _noise(t, len, type, freq, peak, { freqEnd = null, q = 0.7, drive = 0, attack = 0.002 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + len);
    const g = ctx.createGain();
    this._env(g, t, peak, len, attack);
    let node = src.connect(f);
    if (drive) {
      const ws = ctx.createWaveShaper();
      ws.curve = this._shaper(drive);
      ws.oversample = '2x';
      node = node.connect(ws);
    }
    node.connect(g).connect(this.master);
    src.start(t, Math.random() * 0.8, len + 0.05);
    return g;
  }

  _tone(t, len, f0, f1, peak, type = 'sine') {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + len);
    const g = this.ctx.createGain();
    this._env(g, t, peak, len);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + len + 0.05);
    return g;
  }

  _send(node, amount) {
    const s = this.ctx.createGain();
    s.gain.value = amount;
    node.connect(s).connect(this.reverb);
  }

  /** Short metallic click (parts of the gun's action). */
  _clack(t, freq, vol) {
    this._noise(t, 0.035, 'bandpass', freq, vol, { q: 6 });
    this._noise(t, 0.012, 'highpass', 5000, vol * 0.6);
  }

  shot(key) {
    if (!this.ctx) return;
    const s = SHOT[key] || SHOT.pistol;
    const t = this.ctx.currentTime;
    // Crack: near-instant broadband transient.
    const crack = this._noise(t, 0.012, 'highpass', 1800, s.vol, { attack: 0.0008 });
    // Body: distorted noise with a fast downward filter sweep.
    const body = this._noise(t, s.len, 'lowpass', s.f0, s.vol * 0.9, { freqEnd: s.f1, drive: s.drive, attack: 0.001 });
    // Thump: low sine punch.
    const thump = this._tone(t, s.len * 0.8, s.thump * 1.8, s.thump * 0.4, s.vol * 0.9);
    this._send(crack, s.verb); this._send(body, s.verb); this._send(thump, s.verb * 0.5);

    if (s.action === 'hammer') {
      this._clack(t + 0.25, 2200, 0.3); // cylinder turns
    } else if (s.action === 'slide') {
      this._clack(t + 0.035, 3200, 0.25);
    } else if (s.action === 'pump') {
      this._clack(t + 0.38, 1400, 0.45); this._noise(t + 0.4, 0.09, 'bandpass', 900, 0.3, { q: 2 });
      this._clack(t + 0.55, 1800, 0.5);
    } else if (s.action === 'bolt') {
      this._clack(t + 0.62, 2400, 0.4); this._noise(t + 0.66, 0.12, 'bandpass', 1500, 0.2, { q: 3 });
      this._clack(t + 0.85, 2800, 0.45);
    }
  }

  /** Bullet hitting something that isn't a person: thud, sometimes a ricochet whine. */
  miss() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.03;
    this._noise(t, 0.06, 'bandpass', 1200, 0.25, { q: 1.5 });
    if (Math.random() < 0.3) {
      const g = this._tone(t + 0.02, 0.35, 3200 + Math.random() * 1500, 900, 0.12, 'sine');
      this._send(g, 0.6);
    }
  }

  hit(head) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._noise(t + 0.02, 0.07, 'bandpass', 500, 0.5, { q: 1.2 }); // body impact
    this._tone(t + 0.03, 0.08, head ? 1900 : 1300, head ? 1700 : 1200, 0.3, 'triangle'); // hit tick
    if (head) this._tone(t + 0.1, 0.12, 2600, 2400, 0.22, 'triangle');
  }

  hurt() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.25, 110, 40, 0.9);
    this._noise(t, 0.15, 'lowpass', 900, 0.6);
  }

  heartbeat() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.12, 70, 40, 0.7);
    this._tone(t + 0.2, 0.12, 65, 38, 0.5);
  }

  click() {
    if (!this.ctx) return;
    this._clack(this.ctx.currentTime, 2600, 0.3);
  }

  reload() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._clack(t, 1600, 0.35); // mag out
    this._noise(t + 0.08, 0.12, 'bandpass', 700, 0.2, { q: 2 });
  }

  reloadDone() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._clack(t, 2000, 0.45); // mag in
    this._clack(t + 0.12, 3000, 0.4); // chamber
  }

  win() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => this._tone(t + i * 0.12, 0.25, f, f, 0.3, 'triangle'));
  }

  lose() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [392, 330, 262, 196].forEach((f, i) => this._tone(t + i * 0.18, 0.35, f, f * 0.98, 0.3, 'sawtooth'));
  }
}
