// Sectors: one per cycle, then the list loops with harder numbers.
// Each sector is pure data — backdrop art, colour grade, enemy mix, boss tuning.
import type { CaveStyle } from './caverns';

export interface WaveDef {
  kind: 'drone' | 'swarm' | 'lancer' | 'spore';
  count: number;
  /** seconds between waves of this kind during the letter phases */
  every: number;
}

export interface SectorDef {
  name: string;
  nebula: string;          // texture in public/textures
  planet: string;
  planetTint: number;
  fog: number;             // deep-space colour things fade into
  keyLight: number;
  rimLight: number;
  enemyTint: number;       // core/eye colour of enemies
  waves: WaveDef[];
  /** What this sector's caves look like and which pieces they're built from. */
  cave: CaveStyle;
  boss: { hp: number; tint: number; aggression: number };
}

export const SECTORS: SectorDef[] = [
  {
    name: 'VEIL OF THALASSA',
    nebula: 'nebula_a', planet: 'planet_a', planetTint: 0xffffff,
    fog: 0x0e1236, keyLight: 0xfff1e0, rimLight: 0x5fd6ff, enemyTint: 0xff3fb4,
    waves: [{ kind: 'drone', count: 2, every: 8 }, { kind: 'swarm', count: 5, every: 12 }, { kind: 'lancer', count: 2, every: 14 }],
    // open reef: slate rock, teal bioluminescent veins, space visible behind
    cave: { rock: 0x34405a, glow: 0x2fd9ff, enclosed: false, pool: ['winding', 'pillars', 'fork', 'climb', 'pinch', 'descent'], length: 3 },
    boss: { hp: 220, tint: 0xff3fb4, aggression: 1 },
  },
  {
    name: 'EMBER REACH',
    nebula: 'nebula_b', planet: 'planet_b', planetTint: 0xffffff,
    fog: 0x26090f, keyLight: 0xffe2c4, rimLight: 0xff7a4a, enemyTint: 0x6cf0ff,
    waves: [{ kind: 'swarm', count: 5, every: 10.5 }, { kind: 'drone', count: 2, every: 8 }, { kind: 'spore', count: 3, every: 13 }, { kind: 'lancer', count: 2, every: 17 }],
    // enclosed volcanic caverns: rust rock, molten veins, a rock wall behind
    cave: { rock: 0x4a2e28, glow: 0xff6a1a, enclosed: true, pool: ['chamber', 'winding', 'fork', 'descent', 'pinch', 'climb'], length: 4 },
    boss: { hp: 280, tint: 0x5ff2ff, aggression: 1.25 },
  },
];
