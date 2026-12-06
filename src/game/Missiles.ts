import * as THREE from 'three';
import type { Game } from './Game';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';

/**
 * Missiles (Gradius-style), from the missile capsule pickup.
 *
 *   tier 1: one missile drops toward the FLOOR and crawls along it
 *   tier 2: adds one that rises to the CEILING and crawls along that
 *
 * Crawling = following the rock surface: the missile moves along the surface
 * tangent and is held a fixed distance off it, so it runs down into pits and
 * up the far wall. That's how it reaches turrets hidden where straight shots
 * can't (data/caverns.ts "bunkers"). In open space the floor/ceiling is the
 * edge of the play area.
 *
 * Kept until the ship is lost, like the other power-ups.
 */
interface Missile { x: number; y: number; vx: number; vy: number; side: 1 | -1; crawl: boolean; t: number }

const SPEED = 13;          // crawling speed along the surface
const HOVER = 0.38;        // how far off the surface it rides
const COOLDOWN = 0.7;
const MAX_PER_SIDE = 2;
const tc = new THREE.Color();

export class Missiles {
  list: Missile[] = [];
  private cool = { 1: 0, [-1]: 0 } as Record<number, number>;

  constructor(private g: Game) {}

  /** Rock (or the play-area edge) depth for a missile riding `side` (1 floor, -1 ceiling). */
  private surf(x: number, y: number, side: 1 | -1) {
    const edge = ARENA.halfH - 0.4;
    const bound = side === 1 ? -edge - y : y - edge;
    return Math.max(this.g.course.solid(x, y), bound);
  }

  private normal(x: number, y: number, side: 1 | -1) {
    const h = 0.2;
    const gx = this.surf(x + h, y, side) - this.surf(x - h, y, side);
    const gy = this.surf(x, y + h, side) - this.surf(x, y - h, side);
    const d = Math.hypot(gx, gy) || 1;
    return { x: -gx / d, y: -gy / d };
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    const tier = p.missiles;
    for (const side of [1, -1] as const) this.cool[side] = Math.max(0, this.cool[side] - dt);
    // launch
    if (tier > 0 && p.alive && p.entering <= 0 && g.director.controlEnabled && g.input.fire) {
      const sides: (1 | -1)[] = tier >= 2 ? [1, -1] : [1];
      for (const side of sides) {
        if (this.cool[side] > 0 || this.list.filter((m) => m.side === side).length >= MAX_PER_SIDE) continue;
        this.cool[side] = COOLDOWN;
        this.list.push({ x: p.x + 0.2, y: p.y - side * 0.45, vx: 7, vy: -side * 6, side, crawl: false, t: 0 });
        g.audio.missile();
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      m.t += dt;
      let dead = m.t > 4.5 || m.x > PLAY.halfW + 3 || m.x < -PLAY.halfW - 3;
      if (!dead) this.step(m, dt);
      if (!dead && this.surf(m.x, m.y, m.side) > 0.7) dead = true;              // wedged in rock
      if (!dead) {
        // hit anything hostile
        for (const t of g.targets()) {
          if (Math.hypot(t.x - m.x, t.y - m.y) < t.r + 0.45) { t.hit(4, m.x, m.y); dead = true; break; }
        }
      }
      if (dead) {
        g.particles.explosion(m.x, m.y, 0.45, 0xff9a40, 0xfff0c0);
        g.rings.push({ x: m.x, y: m.y, t: 0, dur: 0.3, size: 2.2, color: 0xffb060 });
        this.list.splice(i, 1);
        continue;
      }
      this.draw(m, dt);
    }
  }

  private step(m: Missile, dt: number) {
    const s = this.surf(m.x, m.y, m.side);
    if (!m.crawl) {
      // falling (or rising) toward its surface, nose easing forward
      m.vy -= m.side * 34 * dt;
      m.vy = THREE.MathUtils.clamp(m.vy, -16, 16);
      m.vx += (9 - m.vx) * (1 - Math.exp(-dt * 3));
      m.x += m.vx * dt; m.y += m.vy * dt;
      if (this.surf(m.x, m.y, m.side) > -HOVER - 0.1) m.crawl = true;
      return;
    }
    if (s < -1.3) { m.crawl = false; m.vy = 0; return; }       // ran off an edge: drop again
    const n = this.normal(m.x, m.y, m.side);
    // tangent along the surface, pointing "forward" (right along a floor, down a left pit wall, up a right one)
    const tx = m.side === 1 ? n.y : -n.y, ty = m.side === 1 ? -n.x : n.x;
    const e = s + HOVER;                                   // >0 too close, <0 too far
    const k = Math.min(1, dt * 14);
    const ox = m.x, oy = m.y;
    m.x += tx * SPEED * dt + n.x * e * k;
    m.y += ty * SPEED * dt + n.y * e * k;
    m.vx = (m.x - ox) / Math.max(dt, 1e-4); m.vy = (m.y - oy) / Math.max(dt, 1e-4);
  }

  private draw(m: Missile, dt: number) {
    const g = this.g, sp = g.sprites;
    const rot = Math.atan2(m.vy, m.vx);
    const cx = Math.cos(rot), cy = Math.sin(rot);
    // body, hot nose, flame
    sp.push(m.x, m.y, 0.4, 0.9, 0.26, rot, 1.6, 1.2, 0.9, 1, Shape.Bolt);
    sp.push(m.x + cx * 0.4, m.y + cy * 0.4, 0.45, 0.45, 0.45, 0, 3, 2.4, 1.6, 1, Shape.Orb);
    const fl = 0.6 + Math.random() * 0.4;
    sp.push(m.x - cx * 0.7, m.y - cy * 0.7, 0.4, 0.9 * fl, 0.3, rot, 2.6, 1.1, 0.3, 0.9, Shape.Bolt);
    if (Math.random() < dt * 40) {
      tc.setRGB(0.55, 0.5, 0.48);
      g.particles.emit(m.x - cx * 0.9, m.y - cy * 0.9, 0.3, -cx * 1.5, -cy * 1.5 + 0.4, 0.5, 0.3, tc, 1.0, Shape.Orb, { grow: 1.4, drag: 2 });
    }
  }

  shift(dx: number, dy: number) { for (const m of this.list) { m.x += dx; m.y += dy; } }

  clear() { this.list = []; }
}
