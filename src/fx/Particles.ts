import * as THREE from 'three';
import { Shape, Sprites } from './Sprites';

/**
 * CPU particle pool. Particles are drawn through the shared Sprites batch, so
 * the whole effects layer stays a single draw call. Sparks are stretched along
 * their velocity — that streak is most of what makes an impact feel fast.
 */
interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; max: number; size: number; grow: number; drag: number;
  r: number; g: number; b: number; shape: Shape; stretch: number; spin: number; rot: number;
}

const MAX = 3500;
const tmp = new THREE.Color();

export class Particles {
  private pool: P[] = [];
  private live: P[] = [];

  constructor(private sprites: Sprites) {
    for (let i = 0; i < MAX; i++) this.pool.push({} as P);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, life: number, size: number,
    color: THREE.Color | number, intensity: number, shape = Shape.Orb,
    opts: { grow?: number; drag?: number; stretch?: number; vz?: number; spin?: number } = {}) {
    const p = this.pool.pop();
    if (!p) return;
    const c = typeof color === 'number' ? tmp.setHex(color) : color;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = opts.vz ?? 0;
    p.life = life; p.max = life; p.size = size; p.grow = opts.grow ?? 0; p.drag = opts.drag ?? 1.5;
    p.r = c.r * intensity; p.g = c.g * intensity; p.b = c.b * intensity;
    p.shape = shape; p.stretch = opts.stretch ?? 0; p.spin = opts.spin ?? 0; p.rot = Math.random() * 6.28;
    this.live.push(p);
  }

  shift(dx: number, dy: number) { for (const p of this.live) { p.x += dx; p.y += dy; } }

  /** A radial burst of sparks plus a soft glow, the basic "something got hit". */
  burst(x: number, y: number, color: number, count: number, speed: number, size = 0.25, life = 0.55) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.9);
      this.emit(x, y, 0.5, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random() * 0.7),
        size * (0.6 + Math.random() * 0.8), color, 3.2, Shape.Spark, { stretch: 0.09, drag: 2.6 });
    }
  }

  /** Big layered explosion: flash, fireball puffs, sparks, embers. */
  explosion(x: number, y: number, scale: number, color: number, hot = 0xffd08a) {
    this.emit(x, y, 1, 0, 0, 0.22, 4.5 * scale, 0xffffff, 3.5, Shape.Orb, { grow: -6 * scale });
    this.emit(x, y, 1, 0, 0, 0.5, 9 * scale, hot, 2.0, Shape.Flare, { grow: -10 * scale });
    for (let i = 0; i < 14 * scale + 6; i++) {
      const a = Math.random() * 6.283, s = (1 + Math.random() * 4) * scale;
      this.emit(x + Math.cos(a) * 0.3 * scale, y + Math.sin(a) * 0.3 * scale, 0.6,
        Math.cos(a) * s, Math.sin(a) * s, 0.5 + Math.random() * 0.5, (1.0 + Math.random() * 1.6) * scale,
        i % 3 === 0 ? color : hot, 1.6, Shape.Orb, { grow: 1.5 * scale, drag: 3.2 });
    }
    this.burst(x, y, hot, Math.floor(26 * scale + 8), 16 * scale, 0.4 * scale, 0.7);
    for (let i = 0; i < 10 * scale; i++) {
      const a = Math.random() * 6.283, s = (2 + Math.random() * 6) * scale;
      this.emit(x, y, 0.4, Math.cos(a) * s, Math.sin(a) * s, 1.2 + Math.random(), 0.16 * scale + 0.08,
        hot, 4.0, Shape.Orb, { drag: 0.9 });
    }
  }

  update(dt: number) {
    const s = this.sprites;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        this.pool.push(p);
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size = Math.max(0.01, p.size + p.grow * dt);
      p.rot += p.spin * dt;
      const t = p.life / p.max;
      const fade = t * t * (3 - 2 * t);
      if (p.shape === Shape.Spark || p.stretch > 0) {
        const sp = Math.hypot(p.vx, p.vy);
        const len = p.size + sp * p.stretch;
        s.push(p.x, p.y, p.z, len, p.size * 0.35, Math.atan2(p.vy, p.vx), p.r, p.g, p.b, fade, p.shape);
      } else {
        s.push(p.x, p.y, p.z, p.size, p.size, p.rot, p.r, p.g, p.b, fade, p.shape);
      }
    }
  }

  /** Scroll everything left with the world (used during the warp). */
  scroll(dx: number) { for (const p of this.live) p.x += dx; }

  clear() { while (this.live.length) this.pool.push(this.live.pop()!); }
}
