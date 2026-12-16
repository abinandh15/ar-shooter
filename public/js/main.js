import { createPoseDetector, MockDetector } from './detector.js';
import { hitTest, poseGeometry, ZONE_MULT } from './hitTest.js';
import { WEAPONS, WEAPON_ORDER, PRIMARIES, SECONDARIES, rangeFactor, statBars, loadLoadout, saveLoadout } from './weapons.js';
import { Effects } from './effects.js';
import { Sfx } from './audio.js';
import { drawGun } from './gun.js';
import { Net, randomRoomCode } from './net.js';

const params = new URLSearchParams(location.search);
const MOCK = params.has('mock'); // synthetic people, no camera (desktop testing)
const SHOW_ZONES = params.has('debug'); // draw hit zones over detected people

const $ = (id) => document.getElementById(id);
const video = $('cam');
const canvas = $('view');
const ctx = canvas.getContext('2d');
const overlay = $('overlay');
const octx = overlay.getContext('2d');
const gunCanvas = $('gun3d');
let gun3d = null; // FirstPersonGun once three.js + models load; 2D gun until then
let weapon3d = null; // module
import('./weapon3d.js').then((m) => {
  weapon3d = m;
  m.preloadGuns();
  gun3d = new m.FirstPersonGun(gunCanvas);
  gun3d.resize(W, H, DPR);
  gun3d.setWeapon(S.weapon);
}).catch((e) => console.warn('3D guns unavailable, using 2D', e));
const fx = new Effects();
const sfx = new Sfx();
const net = new Net();

const MAX_HP = 100;
const ZONE_RANK = { head: 3, torso: 2, limb: 1 };

const S = {
  running: false, mode: null, room: null, peer: false,
  hp: MAX_HP, oppHp: MAX_HP, over: false,
  loadout: loadLoadout(), weapon: 'pistol', ammo: {}, reloadUntil: 0, reloadStart: 0, reloadKey: null, adsP: 0,
  lastShot: {}, firing: false, scoped: false, muzzle: null, port: null,
  hits: 0, damage: 0, lastBeat: 0, bloom: 0,
  blood: localStorage.getItem('blood') === 'on', // default off: smoke + sparks only
};
let detector = null;
let rawPoses = [];
let screenPoses = [];
let wakeLock = null;
let W = 0, H = 0, DPR = 1;

// ---------------- Layout ----------------
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  overlay.width = canvas.width; overlay.height = canvas.height;
  gun3d?.resize(W, H, DPR);
  document.body.classList.toggle('landscape', W > H);
}
// Phones (iOS especially) can report stale sizes right after rotating, so re-check a few times.
function onRotate() {
  resize();
  for (const ms of [100, 300, 700]) setTimeout(resize, ms);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', onRotate);
screen.orientation?.addEventListener?.('change', onRotate);
window.visualViewport?.addEventListener('resize', resize);
resize();

/** Mapping from source-frame normalized coords to screen (object-fit: cover, plus scope zoom). */
function view() {
  const { w: vw, h: vh } = detector ? detector.frameSize : { w: 1280, h: 720 };
  const zoom = S.scoped ? WEAPONS[S.weapon].zoom : 1;
  const scale = Math.max(W / vw, H / vh) * zoom;
  return { vw, vh, scale, ox: W / 2 - (vw * scale) / 2, oy: H / 2 - (vh * scale) / 2 };
}
const toScreen = (v) => (lm) => ({ x: v.ox + lm.x * v.vw * v.scale, y: v.oy + lm.y * v.vh * v.scale, v: lm.visibility ?? 1 });

// ---------------- HUD ----------------
const weaponsEl = $('weapons');
/** In-game weapon buttons: the loadout's primary and secondary. */
function renderSlots() {
  weaponsEl.innerHTML = '';
  [S.loadout.primary, S.loadout.secondary].forEach((key, i) => {
    const w = WEAPONS[key];
    const b = document.createElement('button');
    b.className = 'wbtn'; b.dataset.w = key;
    b.innerHTML = `<span class="key">${i + 1}</span><span class="ico">${w.icon}</span><span class="nm">${w.name.toUpperCase()}</span>`;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); selectWeapon(key); });
    weaponsEl.appendChild(b);
  });
}
renderSlots();

let toastTimer = 0;
let resultTimer = 0;
function toast(text, ms = 2500) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function updateHud() {
  const myFrac = S.hp / MAX_HP;
  $('myHp').style.width = `${myFrac * 100}%`;
  $('myHp').classList.toggle('low', myFrac <= 0.3);
  $('myHpText').textContent = Math.ceil(S.hp);
  $('oppHp').style.width = `${(S.oppHp / MAX_HP) * 100}%`;
  $('oppHpText').textContent = Math.ceil(S.oppHp);

  const room = S.mode === 'room';
  document.querySelector('.hp.me').classList.toggle('hidden', !room);
  $('oppWrap').classList.toggle('hidden', !room || !S.peer);
  $('roomBadge').classList.toggle('hidden', !room);
  if (room) $('roomBadge').innerHTML = `ROOM <b>${S.room}</b>${S.peer ? '' : ' · waiting…'}`;
  $('score').classList.toggle('hidden', room);
  if (!room) $('score').textContent = `HITS ${S.hits} · DMG ${S.damage}`;

  const w = WEAPONS[S.weapon];
  const ammo = $('ammo');
  ammo.className = '';
  if (S.reloadUntil) { ammo.classList.add('reloading'); ammo.textContent = 'RELOADING…'; }
  else {
    ammo.innerHTML = `${S.ammo[S.weapon]}<small> / ${w.mag}</small>`;
    if (S.ammo[S.weapon] === 0) ammo.classList.add('empty');
  }
  for (const b of weaponsEl.children) b.classList.toggle('active', b.dataset.w === S.weapon);
  $('scopeBtn').classList.toggle('hidden', !w.zoom || w.zoom === 1);
  $('scopeBtn').classList.toggle('active', S.scoped);
}

// ---------------- Weapons ----------------
function selectWeapon(key) {
  if (!WEAPONS[key] || key === S.weapon) return;
  S.weapon = key;
  if (S.reloadUntil) sfx.cancelReload();
  S.reloadUntil = 0;
  S.scoped = false;
  gun3d?.setWeapon(key);
  sfx.click();
  updateHud();
}

function startReload() {
  const w = WEAPONS[S.weapon];
  if (S.reloadUntil || S.ammo[S.weapon] === w.mag || !S.running) return;
  S.reloadKey = S.weapon;
  S.reloadStart = performance.now();
  S.reloadUntil = S.reloadStart + w.reload;
  S.scoped = false;
  sfx.reload(S.weapon, w.reload);
  updateHud();
}

function vibrate(p) {
  try { navigator.vibrate?.(p); } catch { /* unsupported */ }
}

function tryFire(now) {
  if (!S.running || S.over || S.hp <= 0) return;
  const w = WEAPONS[S.weapon];
  if (S.reloadUntil) return;
  if (now - (S.lastShot[S.weapon] || 0) < w.rate) return;
  if (S.ammo[S.weapon] <= 0) {
    // Dry fire: hollow click, then start reloading.
    S.lastShot[S.weapon] = now;
    sfx.dryFire(S.weapon);
    vibrate(8);
    const key = S.weapon;
    setTimeout(() => { if (S.weapon === key) startReload(); }, 220);
    return;
  }
  S.lastShot[S.weapon] = now;
  S.ammo[S.weapon]--;
  sfx.shot(S.weapon);
  vibrate(w.vib);

  const cx = W / 2, cy = H / 2, base = Math.min(W, H);
  const zoom = S.scoped ? w.zoom : 1;
  screenPoses = rawPoses.map((p) => p.map(toScreen(view()))); // match the current zoom
  const spread = ((S.scoped && w.scopedSpread !== undefined ? w.scopedSpread : w.spread) + S.bloom) * base;
  S.bloom = Math.min(w.bloomMax, S.bloom + w.bloom);
  let total = 0, bestZone = null, misses = 0;
  for (let i = 0; i < w.pellets; i++) {
    const a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    const hit = hitTest(screenPoses, x, y);
    if (!hit) {
      // Bullet hits whatever is behind: small dust puff + sparks (fewer for shotgun pellets).
      if (w.pellets === 1 || misses++ < 3) fx.impact(x, y, false, w.pellets > 1 ? 0.5 : 0.7);
      continue;
    }
    const sizeFrac = hit.size / zoom / base; // apparent body size without scope zoom
    total += w.dmg * ZONE_MULT[hit.zone] * rangeFactor(w, sizeFrac);
    if (!bestZone || ZONE_RANK[hit.zone] > ZONE_RANK[bestZone]) bestZone = hit.zone;
    const fxSize = Math.max(0.5, Math.min(1.6, sizeFrac * 4 * zoom));
    if (S.blood) fx.blood(x, y, w.pellets > 1 ? 0.45 : hit.zone === 'head' ? 1.6 : 1, fxSize);
    fx.impact(x, y, true, w.pellets > 1 ? fxSize * 0.6 : fxSize);
  }
  const muzzle = S.muzzle || { x: W * 0.75, y: H };
  fx.fire(gun3d?.ready ? w.recoil * 0.4 : w.recoil, muzzle, { x: cx, y: cy });
  gun3d?.fire(w);
  if (!S.scoped && !w.noShell) {
    // Shell ejects from the gun's side; bolt/pump guns eject a moment later.
    const ejectAt = () => S.port || { x: muzzle.x + (W - muzzle.x) * 0.35, y: muzzle.y + (H - muzzle.y) * 0.35 };
    if (w.bigShell) setTimeout(() => fx.casing(ejectAt(), true), S.weapon === 'sniper' ? 650 : 400);
    else fx.casing(ejectAt());
  }

  if (total > 0) {
    total = Math.round(total);
    const head = bestZone === 'head';
    fx.hitmarker(head);
    fx.damageNumber(cx, cy, total, head);
    sfx.hit(head);
    registerHit(total, bestZone);
  } else {
    sfx.miss();
  }
  if (S.ammo[S.weapon] === 0) {
    // Mag empty: slide/bolt locks. Pulling the trigger again dry-fires and reloads;
    // if the player waits, reload on its own shortly after.
    sfx.lastRound(S.weapon);
    const key = S.weapon;
    setTimeout(() => { if (S.weapon === key && S.ammo[key] === 0) startReload(); }, 1100);
  }
  updateHud();
}

function registerHit(dmg, zone) {
  S.hits++;
  S.damage += dmg;
  // v1: any person on camera counts as the opponent.
  if (S.mode === 'room' && S.peer && !S.over) net.send({ type: 'hit', dmg, zone });
}

// ---------------- Rounds ----------------
function resetRound() {
  S.hp = MAX_HP; S.oppHp = MAX_HP; S.over = false;
  for (const k of WEAPON_ORDER) S.ammo[k] = WEAPONS[k].mag;
  S.bloom = 0;
  sfx.cancelReload();
  S.reloadUntil = 0; S.scoped = false; S.hits = 0; S.damage = 0;
  fx.clearVictim();
  clearTimeout(resultTimer);
  $('result').classList.add('hidden');
  updateHud();
}

function showResult(won) {
  S.firing = false;
  $('resultTitle').textContent = won ? 'VICTORY' : 'ELIMINATED';
  $('resultTitle').style.color = won ? '#ffcc33' : '#ff3b30';
  $('resultSub').textContent = won ? 'Your opponent is down.' : 'You got tagged. Run it back?';
  $('rematchBtn').classList.toggle('hidden', !S.peer);
  clearTimeout(resultTimer);
  resultTimer = setTimeout(() => $('result').classList.remove('hidden'), won ? 400 : 900);
  if (won) sfx.win(); else sfx.lose();
}

// ---------------- Network ----------------
net
  .on('joined', (m) => {
    S.peer = m.peers > 0;
    if (S.peer) { net.send({ type: 'hp', hp: S.hp }); toast('Opponent connected — FIGHT!'); }
    else toast(`Room ${S.room} created. Friend joins with this code.`, 6000);
    updateHud();
  })
  .on('peer-joined', () => {
    S.peer = true;
    resetRound();
    net.send({ type: 'hp', hp: S.hp });
    toast('Opponent joined — FIGHT!');
  })
  .on('peer-left', () => { S.peer = false; toast('Opponent left'); updateHud(); })
  .on('full', () => { backToMenu('That room is full (1v1 only).'); })
  .on('error', (m) => backToMenu(m.message || 'Server error'))
  .on('hit', (m) => {
    if (S.over || S.hp <= 0 || !S.running) return;
    const dmg = Math.max(0, Math.min(200, Number(m.dmg) || 0));
    S.hp = Math.max(0, S.hp - dmg);
    fx.hurt(dmg, S.blood);
    sfx.hurt();
    vibrate([60, 30, 90]);
    net.send({ type: 'hp', hp: S.hp });
    updateHud();
    if (S.hp <= 0) {
      S.over = true;
      net.send({ type: 'dead' });
      showResult(false);
    }
  })
  .on('hp', (m) => { S.oppHp = Math.max(0, Math.min(MAX_HP, Number(m.hp) || 0)); updateHud(); })
  .on('dead', () => { if (S.over) return; S.oppHp = 0; S.over = true; updateHud(); showResult(true); })
  .on('rematch', () => { resetRound(); toast('Rematch!'); })
  .on('disconnected', () => { if (S.running && S.mode === 'room') { S.peer = false; toast('Disconnected from server', 0); updateHud(); } })
  .on('net-error', () => { if (S.running && S.mode === 'room') toast('Connection problem', 0); });

// ---------------- Rendering ----------------
function drawMockScene(v) {
  const g = ctx.createLinearGradient(0, v.oy, 0, v.oy + v.vh * v.scale);
  g.addColorStop(0, '#4b5563'); g.addColorStop(0.62, '#374151'); g.addColorStop(0.62, '#6b5b4b'); g.addColorStop(1, '#3f362d');
  ctx.fillStyle = g;
  ctx.fillRect(v.ox, v.oy, v.vw * v.scale, v.vh * v.scale);
  const shirts = ['#2563eb', '#16a34a', '#9333ea', '#ea580c'];
  screenPoses.forEach((p, i) => {
    const geo = poseGeometry(p);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = geo.limbR * 1.5;
    for (const [a, b] of [[23, 25], [25, 27], [24, 26], [26, 28]]) {
      ctx.beginPath(); ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); ctx.stroke();
    }
    ctx.fillStyle = shirts[i % shirts.length];
    ctx.beginPath();
    for (const k of [11, 12, 24, 23]) ctx.lineTo(p[k].x, p[k].y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shirts[i % shirts.length];
    ctx.lineWidth = geo.limbR * 1.3;
    ctx.stroke();
    for (const [a, b] of [[11, 13], [13, 15], [12, 14], [14, 16]]) {
      ctx.beginPath(); ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); ctx.stroke();
    }
    if (geo.head) {
      ctx.fillStyle = '#d6a77a';
      ctx.beginPath(); ctx.arc(geo.head.x, geo.head.y, geo.head.r * 0.9, 0, Math.PI * 2); ctx.fill();
    }
  });
}

function drawZones() {
  ctx.lineWidth = 2;
  for (const p of screenPoses) {
    const g = poseGeometry(p);
    ctx.strokeStyle = 'rgba(255,60,60,0.9)';
    if (g.head) { ctx.beginPath(); ctx.arc(g.head.x, g.head.y, g.head.r * 1.1, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,220,60,0.9)';
    if (g.torso) { ctx.beginPath(); for (const q of g.torso) ctx.lineTo(q.x, q.y); ctx.closePath(); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(80,200,255,0.7)';
    for (const [a, b] of [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]]) {
      if (p[a].v < 0.45 || p[b].v < 0.45) continue;
      ctx.beginPath(); ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); ctx.stroke();
    }
  }
}

function drawCrosshair(onTarget) {
  const cx = W / 2, cy = H / 2, w = WEAPONS[S.weapon];
  const spread = Math.max(10, (w.spread + S.bloom) * Math.min(W, H));
  octx.strokeStyle = onTarget ? '#ff3b30' : 'rgba(255,255,255,0.95)';
  octx.fillStyle = octx.strokeStyle;
  octx.lineWidth = 2.5;
  octx.shadowColor = 'rgba(0,0,0,0.8)'; octx.shadowBlur = 3;
  const gap = spread * 0.6 + 4, len = 12;
  octx.beginPath();
  octx.moveTo(cx - gap - len, cy); octx.lineTo(cx - gap, cy);
  octx.moveTo(cx + gap, cy); octx.lineTo(cx + gap + len, cy);
  octx.moveTo(cx, cy - gap - len); octx.lineTo(cx, cy - gap);
  octx.moveTo(cx, cy + gap); octx.lineTo(cx, cy + gap + len);
  octx.stroke();
  if (w.pellets > 1) { octx.beginPath(); octx.arc(cx, cy, spread, 0, Math.PI * 2); octx.lineWidth = 1.5; octx.stroke(); }
  octx.beginPath(); octx.arc(cx, cy, 2.5, 0, Math.PI * 2); octx.fill();
  octx.shadowBlur = 0;
}

function drawScope(onTarget, alpha = 1) {
  octx.save();
  octx.globalAlpha = alpha;
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) * 0.46;
  octx.fillStyle = '#000';
  octx.beginPath();
  octx.rect(0, 0, W, H);
  octx.arc(cx, cy, r, 0, Math.PI * 2, true);
  octx.fill('evenodd');
  const g = octx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)');
  octx.fillStyle = g;
  octx.beginPath(); octx.arc(cx, cy, r, 0, Math.PI * 2); octx.fill();
  octx.strokeStyle = onTarget ? '#ff3b30' : '#111';
  octx.lineWidth = 1.5;
  octx.beginPath();
  octx.moveTo(cx - r, cy); octx.lineTo(cx + r, cy);
  octx.moveTo(cx, cy - r); octx.lineTo(cx, cy + r);
  octx.stroke();
  octx.lineWidth = 4;
  octx.beginPath();
  octx.moveTo(cx - r, cy); octx.lineTo(cx - r * 0.35, cy);
  octx.moveTo(cx + r * 0.35, cy); octx.lineTo(cx + r, cy);
  octx.moveTo(cx, cy + r * 0.35); octx.lineTo(cx, cy + r);
  octx.stroke();
  for (let i = 1; i <= 4; i++) {
    const d = (r * 0.3 * i) / 4;
    octx.fillStyle = octx.strokeStyle;
    octx.fillRect(cx - d - 1.5, cy - 1.5, 3, 3); octx.fillRect(cx + d - 1.5, cy - 1.5, 3, 3);
    octx.fillRect(cx - 1.5, cy + d - 1.5, 3, 3);
  }
  octx.restore();
}

let lastT = performance.now();
function frame(now) {
  if (!S.running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  const v = view();
  rawPoses = detector.detect() || [];
  screenPoses = rawPoses.map((p) => p.map(toScreen(v)));
  fx.update(dt);
  S.bloom = Math.max(0, S.bloom - dt * 0.12);

  if (S.reloadUntil && now >= S.reloadUntil) {
    S.ammo[S.reloadKey] = WEAPONS[S.reloadKey].mag;
    S.reloadUntil = 0;
    updateHud();
  }
  if (S.firing && WEAPONS[S.weapon].auto) tryFire(now);
  if (S.mode === 'room' && S.hp > 0 && S.hp <= 30 && now - S.lastBeat > 1100) { S.lastBeat = now; sfx.heartbeat(); }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  const sh = fx.shakeOffset();
  ctx.save();
  ctx.translate(sh.x, sh.y);
  if (MOCK) drawMockScene(v);
  else if (video.readyState >= 2) ctx.drawImage(video, v.ox, v.oy, v.vw * v.scale, v.vh * v.scale);
  if (SHOW_ZONES) drawZones();
  fx.drawWorld(ctx);
  ctx.restore();

  const onTarget = !!hitTest(screenPoses, W / 2, H / 2);
  const w = WEAPONS[S.weapon];
  S.adsP = S.scoped ? Math.min(1, S.adsP + dt / 0.18) : Math.max(0, S.adsP - dt / 0.15);
  const reloadP = S.reloadUntil ? Math.min(1, (now - S.reloadStart) / (S.reloadUntil - S.reloadStart)) : null;

  octx.setTransform(DPR, 0, 0, DPR, 0, 0);
  octx.clearRect(0, 0, W, H);
  // Gun: 3D model when loaded, otherwise the 2D drawing.
  const g3 = gun3d?.ready ? gun3d.update(dt, { weapon: w, reloadP, adsP: S.adsP, visible: S.adsP < 0.98 }) : null;
  if (gun3d && !gun3d.ready) gun3d.update(dt, { weapon: w, reloadP, adsP: S.adsP, visible: false });
  if (g3) { S.muzzle = g3.muzzle; S.port = g3.port; }
  else if (S.adsP < 0.98) { S.muzzle = drawGun(octx, S.weapon, W, H, fx.recoil, !!S.reloadUntil); S.port = null; }

  if (S.adsP < 0.5) {
    fx.drawCasings(octx);
    if (!S.reloadUntil && gun3d?.switchT !== 0) fx.drawLaser(octx, S.muzzle, { x: W / 2, y: H / 2 }, now / 1000);
    if (!g3) fx.drawMuzzle(octx, S.muzzle);
    drawCrosshair(onTarget);
  }
  if (S.adsP > 0) drawScope(onTarget, S.adsP);
  fx.drawHitmarker(octx, W / 2, H / 2);
  fx.drawTexts(octx);
  if (S.mode === 'room') fx.drawVictim(octx, W, H, S.hp / MAX_HP, now / 1000);
  if (S.hp <= 0) { octx.fillStyle = 'rgba(40,0,0,0.55)'; octx.fillRect(0, 0, W, H); }
}

// ---------------- Start / stop ----------------
function showScreen(id) {
  for (const s of ['menu', 'loading', 'result', 'armory']) $(s).classList.toggle('hidden', s !== id);
}

async function acquireWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.running) acquireWakeLock();
});

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(window.isSecureContext
      ? 'This browser cannot use the camera.'
      : 'The camera needs a secure link. Open the https:// address shown by the server.');
  }
  if (video.srcObject) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  await video.play();
}

async function start(mode, room = null, host = false) {
  sfx.unlock(); // must happen inside the tap
  if (!fsElement() && localStorage.getItem('autoFs') !== 'off') enterFullscreen();
  showScreen('loading');
  $('loadingText').textContent = MOCK ? 'Loading test scene…' : 'Starting camera…';
  try {
    if (MOCK) {
      detector ||= new MockDetector();
    } else {
      await startCamera();
      detector ||= await createPoseDetector(video, (t) => { if (t) $('loadingText').textContent = t; });
    }
  } catch (e) {
    console.error(e);
    const msg = e && e.name === 'NotAllowedError'
      ? 'Camera permission was blocked. Allow it in your browser settings and try again.'
      : (e && e.message) || 'Could not start.';
    backToMenu(msg);
    return;
  }
  acquireWakeLock();
  S.mode = mode; S.room = room; S.peer = false;
  S.weapon = S.loadout.primary;
  renderSlots();
  gun3d?.setWeapon(S.weapon);
  resetRound();
  showScreen(null);
  $('hud').classList.remove('hidden');
  S.running = true;
  lastT = performance.now();
  requestAnimationFrame(frame);
  if (mode === 'room') net.connect(room, { host });
  else toast('Practice: shoot anyone on camera', 3000);
}

function backToMenu(msg = '') {
  S.running = false;
  S.firing = false;
  net.close();
  try { wakeLock?.release(); } catch { /* ignore */ }
  $('hud').classList.add('hidden');
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  gun3d?.update(0, { weapon: WEAPONS[S.weapon], reloadP: null, adsP: 0, visible: false });
  $('menuMsg').textContent = msg;
  showScreen('menu');
}

// ---------------- Input ----------------
$('practiceBtn').addEventListener('click', () => start('solo'));
$('createBtn').addEventListener('click', () => start('room', randomRoomCode(), true));
$('joinBtn').addEventListener('click', () => {
  const code = $('codeInput').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) { $('menuMsg').textContent = 'Enter the 4-letter room code.'; return; }
  start('room', code, false);
});
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('rematchBtn').addEventListener('click', () => { net.send({ type: 'rematch' }); resetRound(); });
$('leaveBtn').addEventListener('click', () => backToMenu());
$('exitBtn').addEventListener('click', () => backToMenu());
$('reloadBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); startReload(); });
$('scopeBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleScope(); });

function toggleScope() {
  const w = WEAPONS[S.weapon];
  if (!w.zoom || w.zoom === 1 || S.reloadUntil) return;
  S.scoped = !S.scoped;
  updateHud();
}

function setFiring(on) {
  S.firing = on;
  $('fireBtn').classList.toggle('pressed', on);
  if (on) tryFire(performance.now());
}
const fireBtn = $('fireBtn');
fireBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  fireBtn.setPointerCapture?.(e.pointerId);
  setFiring(true);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) fireBtn.addEventListener(ev, () => setFiring(false));

// Tapping/clicking the camera view also fires.
canvas.addEventListener('pointerdown', (e) => {
  if (!S.running) return;
  e.preventDefault();
  if (e.button === 2) { toggleScope(); return; }
  canvas.setPointerCapture?.(e.pointerId);
  setFiring(true);
});
canvas.addEventListener('pointerup', () => setFiring(false));
canvas.addEventListener('pointercancel', () => setFiring(false));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (!S.running || e.target === $('codeInput')) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) setFiring(true); }
  else if (e.code === 'Digit1') selectWeapon(S.loadout.primary);
  else if (e.code === 'Digit2') selectWeapon(S.loadout.secondary);
  else if (e.code === 'KeyQ') selectWeapon(S.weapon === S.loadout.primary ? S.loadout.secondary : S.loadout.primary);
  else if (e.code === 'KeyR') startReload();
  else if (e.code === 'KeyZ') toggleScope();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') setFiring(false); });

// Blood setting (saved on this device; only affects your own screen).
function renderBloodBtn() {
  const b = $('bloodBtn');
  b.textContent = `Blood: ${S.blood ? 'On' : 'Off'}`;
  b.classList.toggle('on', S.blood);
}
$('bloodBtn').addEventListener('click', () => {
  S.blood = !S.blood;
  localStorage.setItem('blood', S.blood ? 'on' : 'off');
  renderBloodBtn();
});
renderBloodBtn();

// ---------------- Full screen ----------------
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFullscreen = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
// Decided once at load: entering browser full screen also matches (display-mode: fullscreen).
const INSTALLED_APP = !document.fullscreenElement && (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true);

function enterFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return Promise.resolve(false);
  try {
    const p = req.call(el, { navigationUI: 'hide' });
    return Promise.resolve(p).then(() => true, () => false);
  } catch { return Promise.resolve(false); }
}
function exitFullscreen() {
  const ex = document.exitFullscreen || document.webkitExitFullscreen;
  try { ex?.call(document)?.catch?.(() => {}); } catch { /* ignore */ }
}
function toggleFullscreen() {
  if (fsElement()) { exitFullscreen(); localStorage.setItem('autoFs', 'off'); return; }
  localStorage.setItem('autoFs', 'on');
  if (!canFullscreen) {
    const tip = 'iPhone: tap Share → "Add to Home Screen", then open AR Shooter from the icon for full screen.';
    if (S.running) toast(tip, 6000); else $('menuMsg').textContent = tip;
    return;
  }
  enterFullscreen();
}
function renderFsButtons() {
  const on = !!fsElement();
  $('fsBtn').textContent = on ? '🗗' : '⛶';
  $('fsBtn').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  $('menuFsBtn').textContent = on ? '🗗 Exit full screen' : '⛶ Full screen';
  const hide = INSTALLED_APP;
  $('fsBtn').classList.toggle('hidden', hide);
  $('menuFsBtn').classList.toggle('hidden', hide);
}
document.addEventListener('fullscreenchange', () => { renderFsButtons(); onRotate(); });
document.addEventListener('webkitfullscreenchange', () => { renderFsButtons(); onRotate(); });
$('fsBtn').addEventListener('click', toggleFullscreen);
$('menuFsBtn').addEventListener('click', toggleFullscreen);
renderFsButtons();

// ---------------- Armory (gun selection) ----------------
let armSlot = 'primary';
let armIndex = 0;
let turntable = null;
const slotList = () => (armSlot === 'primary' ? PRIMARIES : SECONDARIES);

function renderLoadoutSummary() {
  $('loadoutSummary').textContent = `· ${WEAPONS[S.loadout.primary].name} + ${WEAPONS[S.loadout.secondary].name}`;
}

function renderArmory() {
  const key = slotList()[armIndex];
  const w = WEAPONS[key];
  for (const t of document.querySelectorAll('#armory .tab')) t.classList.toggle('active', t.dataset.slot === armSlot);
  $('armName').textContent = w.name.toUpperCase();
  $('armDesc').textContent = w.desc;
  $('armStats').innerHTML = Object.entries(statBars(key))
    .map(([k, v]) => `<span>${k}</span><div class="sbar"><i style="width:${Math.round(v * 100)}%"></i></div>`).join('');
  const equipped = S.loadout[armSlot] === key;
  $('armEquip').textContent = equipped ? 'Equipped ✓' : `Equip as ${armSlot}`;
  $('armEquip').disabled = equipped;
  $('armLoadout').textContent = `Loadout: ${WEAPONS[S.loadout.primary].name} (primary) + ${WEAPONS[S.loadout.secondary].name} (secondary)`;
  if (turntable) {
    $('armLoading').classList.remove('hidden');
    turntable.show(key).then((ok) => {
      $('armLoading').textContent = ok ? '' : 'Model failed to load';
      if (ok) $('armLoading').classList.add('hidden');
    });
  } else {
    $('armLoading').textContent = '3D preview unavailable';
  }
}

async function openArmory() {
  sfx.unlock();
  showScreen('armory');
  if (!weapon3d) {
    try { weapon3d = await import('./weapon3d.js'); } catch { weapon3d = null; }
  }
  if (weapon3d && !turntable) turntable = new weapon3d.GunTurntable($('armCanvas'));
  turntable?.start();
  armIndex = Math.max(0, slotList().indexOf(S.loadout[armSlot]));
  renderArmory();
}
function closeArmory() {
  turntable?.stop();
  renderLoadoutSummary();
  showScreen('menu');
}
$('armoryBtn').addEventListener('click', openArmory);
$('armBack').addEventListener('click', closeArmory);
for (const t of document.querySelectorAll('#armory .tab')) {
  t.addEventListener('click', () => {
    armSlot = t.dataset.slot;
    armIndex = Math.max(0, slotList().indexOf(S.loadout[armSlot]));
    sfx.click();
    renderArmory();
  });
}
$('armPrev').addEventListener('click', () => { armIndex = (armIndex - 1 + slotList().length) % slotList().length; sfx.click(); renderArmory(); });
$('armNext').addEventListener('click', () => { armIndex = (armIndex + 1) % slotList().length; sfx.click(); renderArmory(); });
$('armEquip').addEventListener('click', () => {
  S.loadout[armSlot] = slotList()[armIndex];
  saveLoadout(S.loadout);
  sfx.reloadDone();
  renderSlots();
  renderArmory();
});
renderLoadoutSummary();

// Prefill a room code from ?room=XXXX
const preRoom = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
if (preRoom) $('codeInput').value = preRoom;

// Test hooks (desktop debugging only).
window.__game = { S, fx, get poses() { return screenPoses; }, get gun3d() { return gun3d; }, tryFire, selectWeapon, openArmory };
