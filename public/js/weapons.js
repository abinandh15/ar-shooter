// Weapon stats. Times in ms. spread = fraction of the shorter screen side (random offset radius).
// bloom = extra spread added per shot while firing fast (decays back), capped at bloomMax.
// slot: 'primary' or 'secondary' (a loadout carries one of each).
// action: animation/sound of the gun's mechanism after a shot.
export const WEAPONS = {
  pistol: {
    name: 'Pistol', slot: 'secondary', icon: '🔫', dmg: 20, rate: 260, auto: false, mag: 12, reload: 1200,
    pellets: 1, spread: 0.004, recoil: 18, zoom: 1, falloff: false, vib: 25, bloom: 0.012, bloomMax: 0.035,
    action: 'slide', desc: 'Fast, accurate sidearm.',
  },
  revolver: {
    name: 'Revolver', slot: 'secondary', icon: '🤠', dmg: 42, rate: 600, auto: false, mag: 6, reload: 2400,
    pellets: 1, spread: 0.003, recoil: 38, zoom: 1, falloff: false, vib: 50, bloom: 0.02, bloomMax: 0.04,
    action: 'hammer', noShell: true, desc: 'Hits hard, six shots, slow reload.',
  },
  smg: {
    name: 'SMG', slot: 'primary', icon: '⚡', dmg: 8, rate: 85, auto: true, mag: 32, reload: 1800,
    pellets: 1, spread: 0.02, recoil: 8, zoom: 1, falloff: false, vib: 15, bloom: 0.007, bloomMax: 0.06,
    action: null, desc: 'Sprays bullets up close.',
  },
  rifle: {
    name: 'Rifle', slot: 'primary', icon: '🪖', dmg: 14, rate: 120, auto: true, mag: 30, reload: 2100,
    pellets: 1, spread: 0.008, recoil: 12, zoom: 1, falloff: false, vib: 20, bloom: 0.006, bloomMax: 0.045,
    action: null, desc: 'All-rounder: automatic and accurate.',
  },
  shotgun: {
    name: 'Shotgun', slot: 'primary', icon: '💥', dmg: 11, rate: 850, auto: false, mag: 6, reload: 2300,
    pellets: 8, spread: 0.07, recoil: 40, zoom: 1, falloff: true, vib: 60, bloom: 0, bloomMax: 0, bigShell: true,
    action: 'pump', desc: 'Devastating up close, weak at range.',
  },
  sniper: {
    name: 'Sniper', slot: 'primary', icon: '🎯', dmg: 70, rate: 1500, auto: false, mag: 5, reload: 2600,
    pellets: 1, spread: 0.05, scopedSpread: 0, recoil: 55, zoom: 2.6, falloff: false, vib: 70, bloom: 0, bloomMax: 0, bigShell: true,
    action: 'bolt', desc: 'One-shot power. Use the scope.',
  },
};
export const WEAPON_ORDER = ['pistol', 'revolver', 'smg', 'rifle', 'shotgun', 'sniper'];
export const PRIMARIES = WEAPON_ORDER.filter((k) => WEAPONS[k].slot === 'primary');
export const SECONDARIES = WEAPON_ORDER.filter((k) => WEAPONS[k].slot === 'secondary');

/** Normalized 0..1 stats for the armory bars. */
export function statBars(key) {
  const w = WEAPONS[key];
  const dps = (w.dmg * w.pellets * 1000) / w.rate;
  return {
    Damage: Math.min(1, (w.dmg * w.pellets) / 90),
    'Fire rate': Math.min(1, 1000 / w.rate / 12),
    Accuracy: Math.max(0.05, 1 - (w.spread + w.bloomMax) / 0.12),
    Range: w.falloff ? 0.25 : w.zoom > 1 ? 1 : Math.max(0.3, 1 - w.spread * 15),
    'Mag size': Math.min(1, w.mag / 32),
    DPS: Math.min(1, dps / 140),
  };
}

const LOADOUT_KEY = 'loadout';
export function loadLoadout() {
  try {
    const l = JSON.parse(localStorage.getItem(LOADOUT_KEY) || '{}');
    return {
      primary: PRIMARIES.includes(l.primary) ? l.primary : 'rifle',
      secondary: SECONDARIES.includes(l.secondary) ? l.secondary : 'pistol',
    };
  } catch {
    return { primary: 'rifle', secondary: 'pistol' };
  }
}
export function saveLoadout(l) {
  localStorage.setItem(LOADOUT_KEY, JSON.stringify(l));
}

/**
 * Shotgun damage scales with how big the target looks (closer = bigger).
 * bodySizeFrac = target shoulder width / shorter screen side.
 */
export function rangeFactor(w, bodySizeFrac) {
  if (!w.falloff) return 1;
  return Math.max(0.25, Math.min(1, bodySizeFrac / 0.22));
}
