// Synthesized sound effects (no audio files needed).
const SHOT = {
  pistol: { len: 0.18, cut: 2600, thump: 140, vol: 0.9 },
  smg: { len: 0.1, cut: 3200, thump: 170, vol: 0.6 },
  shotgun: { len: 0.45, cut: 1500, thump: 90, vol: 1.0 },
  sniper: { len: 0.9, cut: 2000, thump: 70, vol: 1.0 },
};

export class Sfx {
  constructor() { this.ctx = null; }

  /** Must be called from a user gesture (tap). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createDynamicsCompressor();
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _env(gainNode, t, peak, len) {
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + len);
  }

  _noise(t, len, type, freq, peak) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    this._env(g, t, peak, len);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, len + 0.05);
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
  }

  shot(key) {
    if (!this.ctx) return;
    const s = SHOT[key] || SHOT.pistol;
    const t = this.ctx.currentTime;
    this._noise(t, s.len, 'lowpass', s.cut, s.vol);
    this._noise(t, 0.03, 'highpass', 4000, s.vol * 0.6); // crack
    this._tone(t, s.len * 0.6, s.thump, 35, s.vol * 0.9);
    if (key === 'sniper') this._noise(t + 0.12, 0.7, 'lowpass', 600, 0.35); // echo tail
  }

  hit(head) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t + 0.02, 0.09, head ? 1900 : 1300, head ? 1700 : 1200, 0.35, 'triangle');
    if (head) this._tone(t + 0.09, 0.12, 2500, 2300, 0.25, 'triangle');
    this._noise(t, 0.08, 'bandpass', 700, 0.4); // wet impact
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
    this._tone(this.ctx.currentTime, 0.025, 2200, 1800, 0.25, 'square');
  }

  reload() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.03, 900, 700, 0.3, 'square');
    this._noise(t + 0.15, 0.05, 'bandpass', 2500, 0.4);
  }

  reloadDone() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.04, 'bandpass', 3000, 0.5);
    this._tone(t + 0.05, 0.03, 1400, 1200, 0.3, 'square');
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
