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

// Tuned for "bullet almost-hell": roughly half the shots on screen of the
// first version, each hitting harder, so damage per second barely changes.
// interval is per letter (three letters fire in turn); bubble is per WORD.
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  laser:     { id: 'laser',     label: 'LASER',           color: 0x4cf2ff, interval: 0.22, damage: 2.0 },
  scatter:   { id: 'scatter',   label: 'SCATTER SHOT',    color: 0xffc24a, interval: 0.45, damage: 1.5 },
  bubble:    { id: 'bubble',    label: 'BUBBLE BLAST',    color: 0xff5fd2, interval: 0.6,  damage: 7.0 },
  lightning: { id: 'lightning', label: 'CHAIN LIGHTNING', color: 0xa98bff, interval: 0.6,  damage: 3.0 },
};

/** Optional fixed assignments, e.g. { sun: 'laser' }. Unlisted words roll randomly. */
export const WORD_WEAPONS: Partial<Record<string, WeaponId>> = {};

export function pickWeaponFor(word: string, last?: WeaponId): WeaponId {
  const fixed = WORD_WEAPONS[word];
  if (fixed) return fixed;
  const ids = (Object.keys(WEAPONS) as WeaponId[]).filter((w) => w !== last);
  return ids[Math.floor(Math.random() * ids.length)];
}
