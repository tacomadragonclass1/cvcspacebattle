import * as THREE from 'three';
import type { Game } from './Game';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';

export type ShotKind = 'basic' | 'laser' | 'scatter' | 'bubble' | 'orb' | 'needle' | 'lava' | 'fireball';

export interface Shot {
  team: 'player' | 'enemy';
  kind: ShotKind;
  x: number; y: number; vx: number; vy: number;
  /** Gravity (falling shots, e.g. the Choir's pipe rain). */
  ay?: number;
  r: number; dmg: number;
  life?: number;
  pierce?: number;
  age?: number;
  hitSet?: Set<object>;
}

/** Look of each shot kind: colour (linear), sprite length/width, shape. */
const LOOK: Record<ShotKind, { c: THREE.Color; len: number; wid: number; shape: Shape; k: number }> = {
  basic:   { c: new THREE.Color(0.35, 0.9, 1.0), len: 1.0, wid: 0.18, shape: Shape.Bolt, k: 1.2 },
  laser:   { c: new THREE.Color(0.3, 0.95, 1.0), len: 3.0, wid: 0.22, shape: Shape.Bolt, k: 1.6 },
  scatter: { c: new THREE.Color(1.0, 0.7, 0.2), len: 0.7, wid: 0.34, shape: Shape.Bolt, k: 1.2 },
  bubble:  { c: new THREE.Color(1.0, 0.35, 0.85), len: 1.6, wid: 1.6, shape: Shape.Orb, k: 1.6 },
  orb:     { c: new THREE.Color(1.0, 0.2, 0.65), len: 0.75, wid: 0.75, shape: Shape.Orb, k: 3.0 },
  needle:  { c: new THREE.Color(1.0, 0.5, 0.15), len: 1.1, wid: 0.32, shape: Shape.Bolt, k: 3.2 },
  // the volcano's: molten blobs. White-hot in the middle so they stand out from the lava in the walls
  lava:    { c: new THREE.Color(1.0, 0.42, 0.06), len: 0.8, wid: 0.8, shape: Shape.Orb, k: 3.2 },
  fireball:{ c: new THREE.Color(1.0, 0.36, 0.04), len: 1.35, wid: 1.35, shape: Shape.Orb, k: 3.0 },
};
const isLava = (k: ShotKind) => k === 'lava' || k === 'fireball';

export class Shots {
  list: Shot[] = [];
  constructor(private g: Game) {}

  add(s: Shot) {
    s.age = 0;
    s.life ??= 3;
    if (s.pierce) s.hitSet = new Set();
    this.list.push(s);
  }

  /**
   * Remove all enemy fire. Marks them spent instead of rebuilding the list:
   * this is called from INSIDE update (a bullet kills the ship -> death pops
   * every bullet), and swapping the array mid-loop crashed the frame.
   */
  clearEnemy() { for (const s of this.list) if (s.team === 'enemy') s.life = -1; }

  update(dt: number) {
    const g = this.g, sp = g.sprites;
    const p = g.player;
    const rocky = g.course.rocky;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.age! += dt;
      if (s.ay) s.vy += s.ay * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      let dead = (s.life! -= dt) <= 0 || s.x > PLAY.halfW + 4 || s.x < -PLAY.halfW - 4 || Math.abs(s.y) > ARENA.halfH + 3;
      // rock stops every shot (a small spark where it hits)
      if (!dead && rocky && g.course.solid(s.x, s.y) > 0) {
        dead = true;
        g.particles.burst(s.x, s.y, s.team === 'player' ? 0x9fe8ff : isLava(s.kind) ? 0xffa040 : 0xff7ad0, 2, 5, 0.15, 0.25);
      }
      if (!dead) {
        if (s.team === 'player') {
          dead = g.hitTargets(s);
        } else if (g.hitWingmen(s.x, s.y, s.r)) {
          dead = true;
        } else if (p.alive && Math.hypot(s.x - p.x, s.y - p.y) < s.r + p.hitR) {
          if (p.shield > 0) {
            g.particles.burst(s.x, s.y, 0x6fd8ff, 8, 8);
          } else {
            p.damage(1);
          }
          dead = true;
        }
      }
      if (dead) {
        if (s.kind === 'bubble' && s.life! > 0) g.weapons.bubbleBurst(s.x, s.y, s.dmg);
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
        continue;
      }
      this.draw(s);
    }
  }

  private draw(s: Shot) {
    const L = LOOK[s.kind];
    const sp = this.g.sprites;
    const rot = Math.atan2(s.vy, s.vx);
    if (s.kind === 'bubble') {
      const grow = Math.min(1, s.age! * 3);
      const r = (0.7 + grow * 0.6) * (1 + Math.sin(s.age! * 20) * 0.05);
      sp.push(s.x, s.y, 0.3, r * 1.7, r * 1.7, 0, L.c.r * 0.35, L.c.g * 0.35, L.c.b * 0.35, 0.7, Shape.Orb);
      sp.push(s.x, s.y, 0.3, r * 2.0, r * 2.0, s.age! * 3, L.c.r * 1.3, L.c.g * 1.3, L.c.b * 1.3, 1, Shape.Ring);
      s.r = r * 0.9;
      return;
    }
    if (s.team === 'enemy') {
      // Enemy fire must be readable at a glance: bright core, dark-edged halo, a gentle pulse.
      const pulse = 1 + Math.sin(s.age! * 18) * 0.12;
      sp.push(s.x, s.y, 0.4, L.len * 1.9 * pulse, L.wid * 1.9 * pulse, rot, L.c.r * 1.4, L.c.g * 1.4, L.c.b * 1.4, 0.75, L.shape);
      sp.push(s.x, s.y, 0.45, L.len, L.wid, rot, L.c.r * L.k, L.c.g * L.k, L.c.b * L.k, 1, L.shape);
      if (isLava(s.kind)) {
        sp.push(s.x, s.y, 0.5, L.len * 0.5, L.wid * 0.5, 0, 5, 4.2, 2.6, 1, Shape.Orb);
        if (Math.random() < (s.kind === 'fireball' ? 0.7 : 0.22)) this.g.particles.emit(s.x, s.y, 0.2, -s.vx * 0.05 + Math.random() - 0.5, -s.vy * 0.05 + Math.random() - 0.5, 0.4, L.len * 0.45, 0xff7a1c, 1.1, Shape.Orb, { grow: -0.6 });
      }
      return;
    }
    sp.push(s.x, s.y, 0.4, L.len, L.wid, rot, L.c.r * L.k, L.c.g * L.k, L.c.b * L.k, 1, L.shape);
  }
}
