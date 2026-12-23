// Sectors: one per cycle, then the list loops with harder numbers.
// Each sector is pure data — backdrop art, colour grade, enemy mix, boss tuning.
import type { CaveStyle } from './caverns';

export interface WaveDef {
  kind: 'drone' | 'swarm' | 'lancer' | 'spore' | 'jelly' | 'eel' | 'slug' | 'cinder' | 'magmite' | 'dart' | 'bomb';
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
  /** kind = which guardian (game/bossDefs.ts): 'maw' | 'angler' | 'dragon' | 'brood' (and 'choir', retired). */
  boss: { kind: string; hp: number; tint: number; aggression: number; /** body size on the first loop */ size: number };
}

/**
 * Gentler start: for the first `sectors` sectors of a run, only `enemies` as many
 * bad guys show up (0.7 = 30% fewer) — both flying waves and cave turrets.
 * After that it's the full numbers in the tables below. Bosses are unaffected.
 */
export const EASY_START = { sectors: 4, enemies: 0.7 };

export const SECTORS: SectorDef[] = [
  {
    name: 'VEIL OF THALASSA',
    nebula: 'nebula_a', planet: 'planet_a', planetTint: 0xffffff,
    fog: 0x0e1236, keyLight: 0xfff1e0, rimLight: 0x5fd6ff, enemyTint: 0xff3fb4,
    waves: [{ kind: 'drone', count: 2, every: 8 }, { kind: 'swarm', count: 5, every: 12 }, { kind: 'lancer', count: 2, every: 14 }],
    // open reef: slate rock, teal bioluminescent veins, space visible behind
    cave: { rock: 0x34405a, glow: 0x2fd9ff, enclosed: false, pool: ['winding', 'bunkers', 'pillars', 'fork', 'climb', 'pinch', 'descent'], length: 3 },
    boss: { kind: 'maw', hp: 220, tint: 0xff3fb4, aggression: 1, size: 1 },
  },
  {
    // you fly INTO something alive: breathing walls, and creatures instead of machines
    name: 'THE LIVING DEEP',
    nebula: 'nebula_d', planet: 'planet_d', planetTint: 0xffffff,
    fog: 0x1c0a1e, keyLight: 0xffe9d2, rimLight: 0xff8fb0, enemyTint: 0xffc04a,
    waves: [{ kind: 'jelly', count: 3, every: 9 }, { kind: 'eel', count: 5, every: 12 }, { kind: 'slug', count: 2, every: 11 }],
    cave: { rock: 0xe0705c, glow: 0xffb84a, enclosed: true, living: true, pool: ['winding', 'chamber', 'bunkers', 'fork', 'climb', 'descent', 'pinch'], length: 4 },
    // the lights go out: it can only be hit while its own lure is lit, about
    // half the time, so its health is lower than its neighbours'
    boss: { kind: 'angler', hp: 170, tint: 0xd8ff9a, aggression: 1, size: 1 },
  },
  {
    // the inside of a volcano: erupting cones, sandworms through the walls, and a dragon at the bottom
    name: 'EMBER REACH',
    nebula: 'nebula_b', planet: 'planet_b', planetTint: 0xffffff,
    fog: 0x26090f, keyLight: 0xffe2c4, rimLight: 0xff7a4a, enemyTint: 0xffa030,
    waves: [{ kind: 'cinder', count: 5, every: 10.5 }, { kind: 'magmite', count: 2, every: 8 }, { kind: 'bomb', count: 3, every: 13 }, { kind: 'dart', count: 2, every: 17 }],
    // enclosed volcanic caverns: rust rock, molten veins, a rock wall behind
    cave: { rock: 0x4a2e28, glow: 0xff6a1a, enclosed: true, molten: true, pool: ['chamber', 'bunkers', 'winding', 'fork', 'descent', 'pinch', 'climb'], length: 4 },
    boss: { kind: 'dragon', hp: 300, tint: 0xffa030, aggression: 1.1, size: 1 },
  },
  {
    name: 'THE OSSUARY',
    nebula: 'nebula_c', planet: 'planet_c', planetTint: 0xffffff,
    fog: 0x0b1712, keyLight: 0xe8f0e0, rimLight: 0x6affc8, enemyTint: 0x9dff5a,
    waves: [{ kind: 'swarm', count: 5, every: 11 }, { kind: 'lancer', count: 2, every: 12 }, { kind: 'spore', count: 2, every: 14 }, { kind: 'drone', count: 2, every: 10 }],
    // bone caverns: pale grey-green rock with sickly green veins, enclosed
    cave: { rock: 0x4d5048, glow: 0x7dff6a, enclosed: true, pool: ['bunkers', 'winding', 'fork', 'chamber', 'climb', 'pillars', 'descent', 'pinch'], length: 4 },
    boss: { kind: 'brood', hp: 340, tint: 0x2fffd0, aggression: 1.3, size: 1.3 },
  },
];
