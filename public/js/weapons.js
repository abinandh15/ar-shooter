// Weapon stats. Times in ms. spread = fraction of the shorter screen side (random offset radius).
// bloom = extra spread added per shot while firing fast (decays back), capped at bloomMax.
export const WEAPONS = {
  pistol: {
    name: 'Pistol', icon: '🔫', dmg: 20, rate: 260, auto: false, mag: 12, reload: 1200,
    pellets: 1, spread: 0.004, recoil: 18, zoom: 1, falloff: false, vib: 25, bloom: 0.012, bloomMax: 0.035,
  },
  smg: {
    name: 'SMG', icon: '⚡', dmg: 8, rate: 95, auto: true, mag: 30, reload: 1800,
    pellets: 1, spread: 0.02, recoil: 8, zoom: 1, falloff: false, vib: 15, bloom: 0.007, bloomMax: 0.06,
  },
  shotgun: {
    name: 'Shotgun', icon: '💥', dmg: 11, rate: 850, auto: false, mag: 6, reload: 2300,
    pellets: 8, spread: 0.07, recoil: 40, zoom: 1, falloff: true, vib: 60, bloom: 0, bloomMax: 0, bigShell: true,
  },
  sniper: {
    name: 'Sniper', icon: '🎯', dmg: 70, rate: 1500, auto: false, mag: 5, reload: 2600,
    pellets: 1, spread: 0.05, scopedSpread: 0, recoil: 55, zoom: 2.6, falloff: false, vib: 70, bloom: 0, bloomMax: 0, bigShell: true,
  },
};
export const WEAPON_ORDER = ['pistol', 'smg', 'shotgun', 'sniper'];

/**
 * Shotgun damage scales with how big the target looks (closer = bigger).
 * bodySizeFrac = target shoulder width / shorter screen side.
 */
export function rangeFactor(w, bodySizeFrac) {
  if (!w.falloff) return 1;
  return Math.max(0.25, Math.min(1, bodySizeFrac / 0.22));
}
