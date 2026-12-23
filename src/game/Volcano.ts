import * as THREE from 'three';
import type { Game } from './Game';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';

/**
 * Erupting cones (molten sectors). The Course grows the cones out of the rock;
 * this makes them live: the crater swells with light and rumbles (the warning),
 * then blows.
 *
 * Two kinds of eruption that must never look alike: sparks are only scenery;
 * the big white-hearted lava blobs hurt. While a letter choice is on screen, or
 * in a shaft, every eruption is sparks only.
 */
export interface Cone {
  /** Crater, world units; `z` is its depth. */
  x: number; y: number; z: number;
  /** Which way it blows (unit vector, out of the rock). */
  nx: number; ny: number;
  size: number;
  /** Seconds to the next eruption. */
  t: number;
  /** Light left in the crater after one, 1 → 0. */
  hot: number;
  /** Behind the boss arena: never throws anything that hurts. */
  scenery: boolean;
  told: boolean;
  mesh: THREE.Object3D;
}

const TELL = 1.4;

export class Volcano {
  /** Time since any cone last blew: they take turns instead of all going at once. */
  private since = 9;

  constructor(private g: Game) {}

  update(dt: number) {
    const g = this.g, c = g.course, sp = g.sprites;
    if (!c.cones.length) return;
    this.since += dt;
    c.cones = c.cones.filter((q) => q.mesh.parent && q.x > c.cx - 34);
    const armed = g.director.enemiesMayFire && !g.field.active && !c.quiet && !c.holding && c.mode === 'cave';
    for (const q of c.cones) {
      const x = q.x - c.cx, y = q.y - c.cy, reach = q.scenery ? 26 : PLAY.halfW + 2;
      if (Math.abs(x) > reach) continue;
      q.t -= dt;
      if (q.t < TELL && !q.told) {
        if (this.since < 1.1) q.t = TELL + 0.4 + Math.random();
        else { q.told = true; this.since = 0; if (Math.abs(x) < PLAY.halfW) g.audio.rumble(TELL); }
      }
      const tell = q.told ? 1 - Math.max(0, q.t) / TELL : 0;
      q.hot = Math.max(0, q.hot - dt * 0.8);
      const a = (0.22 + 0.05 * Math.sin(g.time * 1.7 + q.x) + tell * tell * 0.6 + q.hot * 0.5) * (q.scenery ? 0.6 * c.lairFade : 1);
      const w = q.size * (1.5 + tell * 1.1 + q.hot * 1.4);
      sp.push(x, y, q.z, w, w, 0, 2.0, 0.55, 0.08, a, Shape.Orb);
      // the warning: sparks start to spit
      if (tell > 0.1 && Math.random() < dt * 40 * tell) this.spark(q, x, y, 0.45);
      if (q.hot > 0.45 && Math.random() < dt * 60) this.spark(q, x, y, 1);
      if (q.t <= 0) this.erupt(q, x, y, armed);
    }
  }

  private spark(q: Cone, x: number, y: number, k: number) {
    const a = Math.atan2(q.ny, q.nx) + (Math.random() - 0.5) * 0.9, v = (4 + Math.random() * 7) * k * Math.sqrt(q.size);
    this.g.particles.emit(x, y, q.z, Math.cos(a) * v, Math.sin(a) * v, 0.5 + Math.random() * 0.5, 0.16 * Math.sqrt(q.size), Math.random() < 0.3 ? 0xffc060 : 0xff6a18, 1.8, Shape.Spark, { stretch: 0.06, drag: 1.6 });
  }

  private erupt(q: Cone, x: number, y: number, armed: boolean) {
    const g = this.g, p = g.player;
    q.t = 5 + Math.random() * 4; q.told = false; q.hot = 1;
    for (let i = 0; i < 18; i++) this.spark(q, x, y, 1.2);
    for (let i = 0; i < 5; i++) {
      const v = 2 + i * 1.6;
      g.particles.emit(x, y, q.z, q.nx * v, q.ny * v, 0.7, q.size * (0.9 - i * 0.1), 0xff5a10, 0.9, Shape.Orb, { grow: 0.8, drag: 2 });
    }
    if (Math.abs(x) < PLAY.halfW && Math.abs(y) < ARENA.halfH + 2) { g.audio.erupt(); if (!q.scenery) g.stage.addShake(0.15); }
    // too close to the ship (or behind it) it stays a firework
    if (q.scenery || !armed || x < p.x + 2.5 || x > PLAY.halfW - 0.5) return;
    const n = 4 + Math.min(2, g.loop), up = q.ny > 0;
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(q.ny, q.nx) + ((i + 0.5) / n - 0.5) * 1.3 + (Math.random() - 0.5) * 0.12;
      const v = up ? 7.5 + Math.random() * 2.5 : 2.5 + Math.random() * 1.5;       // floor cones lob; ceiling cones just drop it
      g.shots.add({ team: 'enemy', kind: 'lava', x: x + q.nx * 0.7, y: y + q.ny * 0.7, vx: Math.cos(a) * v - 1.2, vy: Math.sin(a) * v, ay: up ? -9 : -5, r: 0.32, dmg: 1, life: 5 });
    }
  }
}
