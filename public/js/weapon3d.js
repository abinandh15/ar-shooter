// 3D guns (three.js): first-person view with procedural animations, plus an armory turntable.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * Per-model setup. Generated models come in arbitrary orientations, so `rot` (radians, XYZ)
 * turns each one so the muzzle points along -Z and the top is +Y.
 * length = real-ish size in meters; muzzleDrop = barrel height below the model's top (fraction of height).
 */
export const MODEL_CFG = {
  pistol: { url: 'models/pistol.glb', rot: [0, 0, 0], length: 0.2, muzzleDrop: 0.12, portFwd: 0.3, hold: [0.13, -0.12, -0.34] },
  revolver: { url: 'models/revolver.glb', rot: [0, 0, 0], length: 0.27, muzzleDrop: 0.18, portFwd: 0.25, hold: [0.13, -0.12, -0.32] },
  smg: { url: 'models/smg.glb', rot: [0, 0, 0], length: 0.55, muzzleDrop: 0.3, portFwd: 0.12, hold: [0.18, -0.17, -0.3] },
  rifle: { url: 'models/rifle.glb', rot: [0, 0, 0], length: 0.85, muzzleDrop: 0.35, portFwd: 0.08, hold: [0.21, -0.19, -0.34] },
  shotgun: { url: 'models/shotgun.glb', rot: [0, -Math.PI / 2, 0.12], length: 1.0, muzzleDrop: 0.08, portFwd: 0.1, hold: [0.21, -0.18, -0.32] },
  sniper: { url: 'models/sniper.glb', rot: [0, Math.PI, 0], length: 1.15, muzzleDrop: 0.38, portFwd: 0.0, hold: [0.22, -0.2, -0.32] },
};

const loader = new GLTFLoader();
const sourceCache = new Map(); // key -> Promise<THREE.Object3D> (normalized prototype)

function loadPrototype(key) {
  if (!sourceCache.has(key)) {
    const cfg = MODEL_CFG[key];
    sourceCache.set(key, loader.loadAsync(cfg.url).then((gltf) => normalize(gltf.scene, cfg)));
  }
  return sourceCache.get(key);
}

/** Preload all gun models in the background. */
export function preloadGuns() {
  for (const k of Object.keys(MODEL_CFG)) loadPrototype(k).catch((e) => console.warn('gun load failed', k, e));
}

/** Returns a group whose origin is the model's center, muzzle along -Z, with userData.muzzle/port/size. */
function normalize(scene, cfg) {
  const inner = new THREE.Group();
  inner.add(scene);
  inner.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = cfg.length / (size.z || 1);
  const root = new THREE.Group();
  inner.position.copy(center).multiplyScalar(-1);
  const scaler = new THREE.Group();
  scaler.scale.setScalar(s);
  scaler.add(inner);
  root.add(scaler);
  const half = size.clone().multiplyScalar(s / 2);
  root.userData.size = half.clone().multiplyScalar(2);
  root.userData.muzzle = new THREE.Vector3(0, half.y - cfg.muzzleDrop * half.y * 2, -half.z);
  root.userData.port = new THREE.Vector3(half.x * 0.6, half.y * 0.7, -half.z * 2 * cfg.portFwd);
  scene.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) { if ('envMapIntensity' in m) m.envMapIntensity = 1.1; }
      }
    }
  });
  return root;
}

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,240,1)');
  grad.addColorStop(0.2, 'rgba(255,220,120,0.95)');
  grad.addColorStop(0.5, 'rgba(255,130,30,0.5)');
  grad.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = i % 2 ? 22 : 64;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.15;
  return r;
}

function makeScene(renderer) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-1, 2, 1.5);
  scene.add(key);
  return scene;
}

// Critically-damped-ish spring.
class Spring {
  constructor(stiff = 180, damp = 18) { this.x = 0; this.v = 0; this.k = stiff; this.d = damp; }
  kick(v) { this.v += v; }
  update(dt) {
    this.v += (-this.k * this.x - this.d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
/** 0 -> 1 -> 0 bump over [a, b]. */
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

/** First-person gun overlay. */
export class FirstPersonGun {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = makeRenderer(canvas);
    this.scene = makeScene(this.renderer);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 20);
    this.holder = new THREE.Group(); // pivot at the gun's rear/grip
    this.scene.add(this.holder);
    this.gun = null;
    this.key = null;
    this.pendingKey = null;
    this.recoil = new Spring(220, 20);
    this.roll = new Spring(160, 16);
    this.switchT = 1; // 0 = lowered, 1 = raised
    this.switching = false;
    this.actionT = 99; // seconds since last shot (drives pump/bolt/slide anim)
    this.time = 0;
    this.ready = false;

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.flash.visible = false;
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 1.5, 2);
    this.flashT = 0;
    this._v = new THREE.Vector3();
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(Math.min(dpr, 1.75));
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Keep a ~72° horizontal view on tall screens so long guns still fit.
    this.camera.fov = aspect < 1
      ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(36)) / aspect))
      : 52;
    this.camera.updateProjectionMatrix();
  }

  /** Switch guns with a lower/raise animation. */
  setWeapon(key) {
    if (key === this.key && !this.pendingKey) return;
    this.pendingKey = key;
    this.switching = true;
    loadPrototype(key).catch(() => {});
  }

  async _swapTo(key) {
    let proto;
    try { proto = await loadPrototype(key); } catch { return false; }
    if (this.gun) { this.holder.remove(this.gun); }
    this.gun = proto.clone(true);
    const L = this.gun.userData.size.z;
    this.gun.position.set(0, 0, -L / 2);
    this.gun.add(this.flash);
    this.gun.add(this.flashLight);
    this.flash.position.copy(this.gun.userData.muzzle);
    this.flashLight.position.copy(this.gun.userData.muzzle);
    this.flash.scale.setScalar(0.12 + L * 0.08);
    this.holder.add(this.gun);
    this.key = key;
    this.hold = MODEL_CFG[key].hold;
    this.ready = true;
    return true;
  }

  fire(weapon) {
    const k = weapon.recoil / 40;
    this.recoil.kick(4 + k * 6);
    this.roll.kick((Math.random() - 0.5) * k * 3);
    this.actionT = 0;
    this.flashT = 0.05;
    this.flash.material.rotation = Math.random() * Math.PI;
  }

  /**
   * Advance animation and render. state: {weapon, reloadP (0..1 or null), scoped, visible}
   * Returns screen-space {muzzle, port} for 2D effects, or null when nothing is drawn.
   */
  update(dt, state) {
    this.time += dt;
    this.actionT += dt;

    // Switching: lower, swap model, raise.
    if (this.switching) {
      this.switchT = Math.max(0, this.switchT - dt / 0.16);
      if (this.switchT === 0 && !this._swapping) {
        const key = this.pendingKey;
        this._swapping = true;
        this._swapTo(key).then(() => {
          this._swapping = false;
          if (this.pendingKey === key) { this.pendingKey = null; this.switching = false; }
        });
      }
    } else {
      this.switchT = Math.min(1, this.switchT + dt / 0.25);
    }

    if (!this.gun || !state.visible) {
      this.renderer.clear();
      return null;
    }

    const w = state.weapon;
    const L = this.gun.userData.size.z;
    const r = this.recoil.update(dt);
    const roll = this.roll.update(dt);

    // Base pose: grip at bottom-right, barrel angled slightly toward the center.
    const aspect = this.camera.aspect;
    const [hx, hy, hz] = this.hold; // gun's rear position in front of the camera (meters)
    // Tall screens have a wider vertical view: hold the gun lower and a bit closer to the middle.
    let px = hx * (aspect < 1 ? 0.8 : 1), py = hy * (aspect < 1 ? 1.9 : 1), pz = hz;
    let rx = 0.05, ry = 0.12, rz = 0;

    // Idle sway / breathing.
    py += Math.sin(this.time * 1.7) * 0.0025;
    px += Math.sin(this.time * 0.85) * 0.0018;
    rz += Math.sin(this.time * 0.85) * 0.01;

    // Recoil kick.
    pz += r * 0.012;
    rx += r * 0.035;
    py += r * 0.002;
    rz += roll * 0.03;

    // Mechanism after a shot.
    const a = this.actionT;
    if (w.action === 'pump') {
      pz += bump(a, 0.3, 0.6) * 0.035; rz -= bump(a, 0.3, 0.6) * 0.12; rx -= bump(a, 0.3, 0.6) * 0.05;
    } else if (w.action === 'bolt') {
      rz -= bump(a, 0.5, 1.05) * 0.45; py += bump(a, 0.5, 1.05) * 0.02; px -= bump(a, 0.5, 1.05) * 0.01;
    } else if (w.action === 'hammer') {
      rx += bump(a, 0.15, 0.4) * 0.04;
    }

    // Reload: tilt and drop, jolt when the magazine goes in, come back up.
    if (state.reloadP != null) {
      const p = state.reloadP;
      const down = easeInOut(clamp01(p / 0.22)) * (1 - easeInOut(clamp01((p - 0.78) / 0.22)));
      const revolver = w.action === 'hammer';
      py -= down * 0.06;
      rx -= down * 0.35;
      rz += down * (revolver ? -0.9 : 0.75);
      px -= down * 0.02;
      const jolt = bump(p, 0.5, 0.58);
      py += jolt * 0.018;
      rx += jolt * 0.08;
      if (w.action === 'pump' || w.action === 'bolt') rz -= bump(p, 0.82, 0.95) * 0.25;
    }

    // Scope: raise to the eye, then the 2D scope covers the screen.
    if (state.adsP > 0) {
      const t = easeInOut(state.adsP);
      px += (0 - px) * t; py += (-0.03 - py) * t; ry *= 1 - t; rx *= 1 - t; rz *= 1 - t;
    }

    // Switching lowers the gun out of view.
    const sw = 1 - easeInOut(this.switchT);
    py -= sw * 0.16;
    rx -= sw * 0.9;

    this.holder.position.set(px, py, pz);
    this.holder.rotation.set(rx, ry, rz, 'YXZ');

    // Muzzle flash.
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.visible = this.flashT > 0;
    this.flashLight.intensity = this.flashT > 0 ? 6 : 0;
    if (this.flash.visible) this.flash.scale.setScalar((0.12 + L * 0.08) * (0.8 + Math.random() * 0.5));

    this.renderer.render(this.scene, this.camera);

    return {
      muzzle: this._project(this.gun.userData.muzzle),
      port: this._project(this.gun.userData.port),
    };
  }

  _project(local) {
    const v = this._v.copy(local);
    this.gun.localToWorld(v);
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }
}

/** Slowly turning gun for the armory screen. Drag to spin. */
export class GunTurntable {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = makeRenderer(canvas);
    this.scene = makeScene(this.renderer);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.gun = null;
    this.key = null;
    this.angle = 0;
    this.dragV = 0;
    this.dragging = false;
    this.running = false;
    this.token = 0;
    canvas.addEventListener('pointerdown', (e) => { this.dragging = true; this.lastX = e.clientX; canvas.setPointerCapture?.(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.angle += dx * 0.01;
      this.dragV = dx * 0.6;
    });
    const end = () => { this.dragging = false; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  async show(key) {
    const token = ++this.token;
    this.key = key;
    let proto;
    try { proto = await loadPrototype(key); } catch { return false; }
    if (token !== this.token) return true;
    if (this.gun) this.pivot.remove(this.gun);
    this.gun = proto.clone(true);
    this.gun.rotation.y = -Math.PI / 2; // side profile, muzzle to the right
    this.pivot.add(this.gun);
    this.L = this.gun.userData.size.z;
    this._fit();
    this.angle = 0;
    return true;
  }

  /** Place the camera so the whole gun fits whatever the panel's shape. */
  _fit() {
    if (!this.L) return;
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfW = this.L * 0.62, halfH = this.L * 0.4;
    const d = Math.max(halfW / (tanV * this.camera.aspect), halfH / tanV);
    this.camera.position.set(0, d * 0.06, d);
    this.camera.lookAt(0, 0, 0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
      if (this.canvas.width !== Math.round(w * Math.min(devicePixelRatio, 2))) {
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this._fit();
      }
      if (!this.dragging) {
        this.dragV *= Math.pow(0.05, dt);
        this.angle += (0.35 + this.dragV * 0.05) * dt;
      }
      this.pivot.rotation.y = this.angle;
      this.pivot.rotation.x = 0.12;
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }
}
