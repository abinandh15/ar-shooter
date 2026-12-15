// Procedural first-person gun drawn in the bottom-right corner. Returns the muzzle position.
const STYLE = {
  pistol: { len: 150, h: 34, body: '#2b2f36', hi: '#59606b', barrel: 0.25, stock: 0 },
  smg: { len: 210, h: 36, body: '#1b1d21', hi: '#454a52', barrel: 0.3, stock: 0, mag: true },
  shotgun: { len: 270, h: 30, body: '#3a3f45', hi: '#6d757f', barrel: 0.45, stock: 0, wood: '#6b3f1f' },
  sniper: { len: 320, h: 30, body: '#26301f', hi: '#4c5c3c', barrel: 0.4, stock: 0, scope: true },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawGun(ctx, key, W, H, recoil, reloading) {
  const st = STYLE[key] || STYLE.pistol;
  const s = Math.min(W, H) / 420;
  const base = { x: W - 40 * s, y: H + 30 * s + recoil * s + (reloading ? 90 * s : 0) };
  const aim = { x: W * 0.5 + W * 0.12, y: H * 0.5 + H * 0.16 };
  const ang = Math.atan2(aim.y - base.y, aim.x - base.x) + recoil * 0.004;
  const len = st.len * s, h = st.h * s;

  ctx.save();
  ctx.translate(base.x, base.y);
  ctx.rotate(ang);

  const grad = (c1, c2) => {
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, c2); g.addColorStop(0.45, c1); g.addColorStop(1, '#0c0d0f');
    return g;
  };

  // Hand / grip hint.
  ctx.fillStyle = '#c89b7b';
  roundRect(ctx, -10 * s, h * 0.2, 60 * s, h * 1.3, 14 * s); ctx.fill();

  if (st.wood) { // shotgun pump + stock
    ctx.fillStyle = st.wood;
    roundRect(ctx, -30 * s, -h * 0.45, len * 0.3, h * 0.95, 8 * s); ctx.fill();
    roundRect(ctx, len * 0.55, -h * 0.15, len * 0.22, h * 0.7, 6 * s); ctx.fill();
  }
  // Body.
  ctx.fillStyle = grad(st.body, st.hi);
  roundRect(ctx, 0, -h / 2, len * (1 - st.barrel), h, 6 * s); ctx.fill();
  // Barrel.
  ctx.fillStyle = grad('#15171a', '#5d646e');
  roundRect(ctx, len * (1 - st.barrel) - 4 * s, -h * 0.22, len * st.barrel + 4 * s, h * 0.44, 3 * s); ctx.fill();
  // Magazine.
  if (st.mag) {
    ctx.fillStyle = '#121316';
    roundRect(ctx, len * 0.35, h * 0.3, 22 * s, h * 1.4, 4 * s); ctx.fill();
  }
  // Scope.
  if (st.scope) {
    ctx.fillStyle = grad('#101210', '#3d453a');
    roundRect(ctx, len * 0.2, -h * 1.25, len * 0.38, h * 0.7, 10 * s); ctx.fill();
    ctx.fillStyle = '#7fb3ff';
    ctx.globalAlpha = 0.6;
    roundRect(ctx, len * 0.56, -h * 1.15, 6 * s, h * 0.5, 2 * s); ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Front sight + top highlight.
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(len - 10 * s, -h * 0.22 - 5 * s, 4 * s, 5 * s);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(4 * s, -h / 2 + 2 * s, len * (1 - st.barrel) - 8 * s, 3 * s);

  ctx.restore();
  return { x: base.x + Math.cos(ang) * len, y: base.y + Math.sin(ang) * len };
}
