// Visual effects drawn on the main canvas (screen-space, CSS pixels).
const rand = (a, b) => a + Math.random() * (b - a);

export class Effects {
  constructor() {
    this.particles = []; // blood droplets
    this.splats = []; // short-lived blood blobs at impact point
    this.texts = []; // floating damage numbers
    this.screenBlood = []; // victim-side blood on the "lens"
    this.sparks = [];
    this.smoke = [];
    this.flashes = [];
    this.casings = [];
    this.muzzleT = 0;
    this.tracer = null;
    this.recoil = 0;
    this.shake = 0;
    this.hitmarkerT = 0;
    this.hitmarkerHead = false;
    this.hurtT = 0;
  }

  // ---------- shooter side ----------
  fire(recoil, muzzle, target) {
    this.muzzleT = 0.06;
    this.recoil = Math.min(70, this.recoil + recoil);
    this.shake = Math.min(14, this.shake + recoil * 0.25);
    this.tracer = { from: muzzle, to: target, t: 0.05 };
  }

  blood(x, y, amount = 1, size = 1) {
    const n = Math.round(14 * amount);
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(80, 420) * size;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(60, 220) * size,
        r: rand(1.5, 4.5) * size, life: rand(0.4, 0.9), max: 0, c: Math.random() < 0.3 ? '#5a0000' : '#a00000',
      });
    }
    for (let i = 0; i < 3 + amount * 2; i++) {
      this.splats.push({
        x: x + rand(-14, 14) * size, y: y + rand(-14, 14) * size,
        r: rand(6, 16) * size, life: 1.1, max: 1.1, rot: rand(0, Math.PI),
      });
    }
  }

  /** Bullet impact: sparks + smoke puff (+ bright flash). hit = struck a person. */
  impact(x, y, hit, size = 1) {
    const n = hit ? 16 : 8;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(150, 650) * size;
      const life = rand(0.12, 0.35);
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(40, 200), life, max: life });
    }
    const puffs = hit ? 6 : 3;
    for (let i = 0; i < puffs; i++) {
      const life = rand(0.7, 1.3);
      this.smoke.push({
        x: x + rand(-8, 8) * size, y: y + rand(-8, 8) * size, r: rand(10, 18) * size, grow: rand(45, 85) * size,
        vx: rand(-20, 20), vy: -rand(15, 40), life, max: life, shade: Math.round(rand(175, 225)),
      });
    }
    this.flashes.push({ x, y, r: (hit ? 22 : 14) * size, life: 0.07, max: 0.07 });
  }

  /** Spent shell flying out of the gun. */
  casing(from, big = false) {
    const life = 0.9;
    this.casings.push({
      x: from.x, y: from.y, vx: rand(120, 260), vy: -rand(320, 480), rot: rand(0, Math.PI), vr: rand(-18, 18),
      len: big ? 16 : 10, w: big ? 6 : 4, red: big, life, max: life,
    });
  }

  hitmarker(head) {
    this.hitmarkerT = 0.25;
    this.hitmarkerHead = head;
  }

  damageNumber(x, y, dmg, head) {
    this.texts.push({ x: x + rand(-20, 20), y: y - 30, vy: -70, text: String(dmg), head, life: 0.9, max: 0.9 });
  }

  // ---------- victim side ----------
  hurt(dmg, blood = true) {
    this.hurtT = 0.6;
    this.shake = Math.min(20, this.shake + 6 + dmg * 0.2);
    const count = blood ? Math.min(6, 1 + Math.round(dmg / 15)) : 0;
    for (let i = 0; i < count; i++) {
      // Favor the screen edges so the crosshair stays usable.
      const edge = Math.random();
      const x = edge < 0.5 ? (Math.random() < 0.5 ? rand(0, 0.25) : rand(0.75, 1)) : rand(0, 1);
      const y = edge < 0.5 ? rand(0, 1) : (Math.random() < 0.5 ? rand(0, 0.2) : rand(0.8, 1));
      const drops = Array.from({ length: 6 + Math.floor(Math.random() * 8) }, () => ({
        a: rand(0, Math.PI * 2), d: rand(0.6, 1.8), r: rand(0.12, 0.35),
      }));
      const drips = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => ({
        dx: rand(-0.6, 0.6), len: 0, speed: rand(15, 45), w: rand(0.08, 0.16),
      }));
      this.screenBlood.push({ x, y, r: rand(30, 75), drops, drips, life: 4, max: 4 });
    }
  }

  clearVictim() {
    this.screenBlood = [];
    this.hurtT = 0;
    this.smoke = []; this.sparks = []; this.flashes = []; this.casings = [];
  }

  update(dt) {
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.hitmarkerT = Math.max(0, this.hitmarkerT - dt);
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.recoil *= Math.pow(0.0005, dt);
    this.shake *= Math.pow(0.0005, dt);
    if (this.tracer && (this.tracer.t -= dt) <= 0) this.tracer = null;

    for (const p of this.particles) {
      p.vy += 1100 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const s of this.splats) s.life -= dt;
    this.splats = this.splats.filter((s) => s.life > 0);
    for (const t of this.texts) { t.y += t.vy * dt; t.life -= dt; }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const b of this.screenBlood) {
      b.life -= dt;
      for (const d of b.drips) d.len = Math.min(b.r * 3, d.len + d.speed * dt);
    }
    this.screenBlood = this.screenBlood.filter((b) => b.life > 0);
    for (const p of this.sparks) { p.vy += 900 * dt; p.vx *= 0.97; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    for (const m of this.smoke) { m.x += m.vx * dt; m.y += m.vy * dt; m.r += m.grow * dt; m.grow *= 0.97; m.life -= dt; }
    this.smoke = this.smoke.filter((m) => m.life > 0);
    for (const f of this.flashes) f.life -= dt;
    this.flashes = this.flashes.filter((f) => f.life > 0);
    for (const c of this.casings) { c.vy += 1500 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.life -= dt; }
    this.casings = this.casings.filter((c) => c.life > 0);
  }

  shakeOffset() {
    const s = this.shake;
    return { x: rand(-s, s), y: rand(-s, s) };
  }

  /** Effects that live "in the world" (on targets). */
  drawWorld(ctx) {
    for (const s of this.splats) {
      ctx.globalAlpha = Math.max(0, s.life / s.max) * 0.85;
      ctx.fillStyle = '#7a0000';
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.r, s.r * 0.7, s.rot, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(1, p.life * 2.5);
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const m of this.smoke) {
      const a = Math.pow(Math.max(0, m.life / m.max), 0.7) * 0.8;
      const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
      g.addColorStop(0, `rgba(${m.shade},${m.shade},${m.shade},${a})`);
      g.addColorStop(0.55, `rgba(${m.shade},${m.shade},${m.shade},${a * 0.6})`);
      g.addColorStop(1, `rgba(${m.shade},${m.shade},${m.shade},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.flashes) {
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(255,240,200,${f.life / f.max})`);
      g.addColorStop(1, 'rgba(255,160,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineCap = 'round';
    for (const p of this.sparks) {
      const k = p.life / p.max;
      ctx.strokeStyle = `rgba(255,${Math.round(170 + 80 * k)},${Math.round(60 + 120 * k)},${Math.min(1, k * 1.5)})`;
      ctx.lineWidth = 1.5 + k;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    if (this.tracer) {
      const { from, to } = this.tracer;
      const g = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
      g.addColorStop(0, 'rgba(255,230,150,0.9)');
      g.addColorStop(1, 'rgba(255,230,150,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    }
  }

  drawMuzzle(ctx, m) {
    if (this.muzzleT <= 0) return;
    const r = 40 + Math.random() * 30;
    const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, r);
    g.addColorStop(0, 'rgba(255,255,230,1)');
    g.addColorStop(0.25, 'rgba(255,210,90,0.95)');
    g.addColorStop(0.6, 'rgba(255,120,20,0.5)');
    g.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    const spikes = 7, rot = Math.random() * Math.PI;
    for (let i = 0; i <= spikes * 2; i++) {
      const a = rot + (i / (spikes * 2)) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.4;
      ctx.lineTo(m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr);
    }
    ctx.fill();
    // Light spill over the whole screen.
    ctx.fillStyle = 'rgba(255,200,120,0.08)';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  /** Laser aiming sight: beam from the muzzle to the aim point, with a glowing dot. */
  drawLaser(ctx, from, to, time) {
    const flicker = 0.85 + 0.15 * Math.sin(time * 40);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    g.addColorStop(0, `rgba(255,30,30,${0.55 * flicker})`);
    g.addColorStop(1, `rgba(255,30,30,${0.15 * flicker})`);
    ctx.strokeStyle = g; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    const dot = ctx.createRadialGradient(to.x, to.y, 0, to.x, to.y, 10);
    dot.addColorStop(0, `rgba(255,255,255,${flicker})`);
    dot.addColorStop(0.25, `rgba(255,40,40,${flicker})`);
    dot.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = dot;
    ctx.beginPath(); ctx.arc(to.x, to.y, 10, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawCasings(ctx) {
    for (const c of this.casings) {
      ctx.save();
      ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.globalAlpha = Math.min(1, c.life / 0.3);
      ctx.fillStyle = c.red ? '#b3261e' : '#d4a23a';
      ctx.fillRect(-c.len / 2, -c.w / 2, c.len, c.w);
      ctx.fillStyle = c.red ? '#d4a23a' : '#8a6420';
      ctx.fillRect(c.len / 2 - 3, -c.w / 2, 3, c.w);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawHitmarker(ctx, cx, cy) {
    if (this.hitmarkerT <= 0) return;
    const a = this.hitmarkerT / 0.25;
    ctx.globalAlpha = a;
    ctx.strokeStyle = this.hitmarkerHead ? '#ff3030' : '#ffffff';
    ctx.lineWidth = 3;
    const s = 10 + (1 - a) * 6, o = 6;
    ctx.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.moveTo(cx + dx * o, cy + dy * o);
      ctx.lineTo(cx + dx * (o + s), cy + dy * (o + s));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawTexts(ctx) {
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 1.5);
      ctx.font = `900 ${t.head ? 30 : 24}px system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.head ? '#ff4040' : '#ffe08a';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  /** Victim overlays: blood on the lens, red flash, low-health vignette. */
  drawVictim(ctx, W, H, hpFrac, time) {
    for (const b of this.screenBlood) {
      const a = Math.min(1, b.life / 1.2) * 0.85;
      const x = b.x * W, y = b.y * H;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#6e0000';
      ctx.beginPath(); ctx.arc(x, y, b.r, 0, Math.PI * 2); ctx.fill();
      for (const d of b.drops) {
        ctx.beginPath();
        ctx.arc(x + Math.cos(d.a) * b.r * d.d, y + Math.sin(d.a) * b.r * d.d, b.r * d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const d of b.drips) {
        const w = b.r * d.w;
        ctx.fillRect(x + d.dx * b.r - w / 2, y, w, d.len);
        ctx.beginPath(); ctx.arc(x + d.dx * b.r, y + d.len, w * 0.9, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,90,90,0.25)'; // wet highlight
      ctx.beginPath(); ctx.arc(x - b.r * 0.3, y - b.r * 0.3, b.r * 0.25, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    const lowHp = hpFrac < 0.35 ? (0.35 - hpFrac) / 0.35 : 0;
    const pulse = lowHp ? 0.5 + 0.5 * Math.sin(time * 6) : 0;
    const flash = this.hurtT / 0.6;
    const strength = Math.min(1, flash * 0.8 + lowHp * (0.35 + 0.25 * pulse));
    if (strength > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(180,0,0,0)');
      g.addColorStop(1, `rgba(180,0,0,${strength})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }
}
