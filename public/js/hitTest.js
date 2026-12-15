// Hit zones built from pose landmarks (BlazePose 33-point layout), in SCREEN pixels.
// A pose is an array of {x, y, v} where v is visibility (0..1).

const VIS = 0.45;
const L = {
  nose: 0, lEye: 2, rEye: 5, lEar: 7, rEar: 8,
  lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28,
};
const LIMBS = [
  [L.lSh, L.lEl], [L.lEl, L.lWr], [L.rSh, L.rEl], [L.rEl, L.rWr],
  [L.lHip, L.lKn], [L.lKn, L.lAn], [L.rHip, L.rKn], [L.rKn, L.rAn],
];
const ZONE_RANK = { head: 3, torso: 2, limb: 1 };
export const ZONE_MULT = { head: 2.0, torso: 1.0, limb: 0.6 };

const ok = (p) => p && (p.v ?? 1) >= VIS;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function distToSegment(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Derive geometry (head circle, torso quad, limb radius, body size) for one pose. */
export function poseGeometry(p) {
  const shW = ok(p[L.lSh]) && ok(p[L.rSh]) ? dist(p[L.lSh], p[L.rSh]) : 0;
  const earW = ok(p[L.lEar]) && ok(p[L.rEar]) ? dist(p[L.lEar], p[L.rEar]) : 0;
  const eyeW = ok(p[L.lEye]) && ok(p[L.rEye]) ? dist(p[L.lEye], p[L.rEye]) : 0;

  let headR = Math.max(earW * 0.75, shW * 0.33, eyeW * 1.6);
  let head = null;
  if (headR > 0) {
    let c = null;
    if (ok(p[L.nose])) c = { x: p[L.nose].x, y: p[L.nose].y - headR * 0.15 };
    else if (earW) c = { x: (p[L.lEar].x + p[L.rEar].x) / 2, y: (p[L.lEar].y + p[L.rEar].y) / 2 };
    if (c) head = { x: c.x, y: c.y, r: headR };
  }

  let torso = null;
  if (shW) {
    const ls = p[L.lSh], rs = p[L.rSh];
    let lh, rh;
    if (ok(p[L.lHip]) && ok(p[L.rHip])) {
      lh = p[L.lHip]; rh = p[L.rHip];
    } else {
      // Hips out of frame (close-up): extend torso downwards.
      const down = shW * 1.4;
      lh = { x: ls.x, y: ls.y + down }; rh = { x: rs.x, y: rs.y + down };
    }
    const quad = [ls, rs, rh, lh];
    const cx = quad.reduce((s, q) => s + q.x, 0) / 4;
    const cy = quad.reduce((s, q) => s + q.y, 0) / 4;
    // Pad the torso outward a little: landmarks sit at joints, not the body's edge.
    torso = quad.map((q) => ({ x: cx + (q.x - cx) * 1.25, y: cy + (q.y - cy) * 1.1 }));
  }

  const limbR = shW ? shW * 0.18 : headR * 0.55;
  const size = shW || headR * 3; // rough on-screen body scale in px
  return { head, torso, limbR, size };
}

function zoneFor(p, g, x, y) {
  if (g.head && Math.hypot(x - g.head.x, y - g.head.y) <= g.head.r * 1.1) return 'head';
  if (g.torso && pointInPoly(x, y, g.torso)) return 'torso';
  if (g.limbR > 0) {
    for (const [a, b] of LIMBS) {
      if (ok(p[a]) && ok(p[b]) && distToSegment(x, y, p[a], p[b]) <= g.limbR) return 'limb';
    }
    for (const w of [L.lWr, L.rWr]) {
      if (ok(p[w]) && dist(p[w], { x, y }) <= g.limbR * 1.3) return 'limb';
    }
  }
  return null;
}

/**
 * Test a screen point against all poses.
 * Returns { index, zone, size } for the best (highest-ranked) zone hit, or null.
 */
export function hitTest(poses, x, y) {
  let best = null;
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    const g = poseGeometry(p);
    const zone = zoneFor(p, g, x, y);
    if (zone && (!best || ZONE_RANK[zone] > ZONE_RANK[best.zone])) best = { index: i, zone, size: g.size };
  }
  return best;
}
