// Word weapons. A valid word picks one of these; for now at random (see
// pickWeaponFor). To tie a weapon to particular words later, fill WORD_WEAPONS.
export type WeaponId = 'laser' | 'scatter' | 'bubble' | 'lightning';

export interface WeaponDef {
  id: WeaponId;
  label: string;
  color: number;      // energy colour the letter bubbles take on
  interval: number;   // seconds between volleys (per bubble group)
  damage: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  laser:     { id: 'laser',     label: 'LASER',           color: 0x4cf2ff, interval: 0.11, damage: 1.1 },
  scatter:   { id: 'scatter',   label: 'SCATTER SHOT',    color: 0xffc24a, interval: 0.30, damage: 0.9 },
  bubble:    { id: 'bubble',    label: 'BUBBLE BLAST',    color: 0xff5fd2, interval: 0.75, damage: 4.0 },
  lightning: { id: 'lightning', label: 'CHAIN LIGHTNING', color: 0xa98bff, interval: 0.42, damage: 2.2 },
};

/** Optional fixed assignments, e.g. { sun: 'laser' }. Unlisted words roll randomly. */
export const WORD_WEAPONS: Partial<Record<string, WeaponId>> = {};

export function pickWeaponFor(word: string, last?: WeaponId): WeaponId {
  const fixed = WORD_WEAPONS[word];
  if (fixed) return fixed;
  const ids = (Object.keys(WEAPONS) as WeaponId[]).filter((w) => w !== last);
  return ids[Math.floor(Math.random() * ids.length)];
}
