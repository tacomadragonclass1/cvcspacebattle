import * as THREE from 'three';
import type { Game, Target } from './Game';
import { WEAPONS } from '../data/weapons';
import { Shape } from '../fx/Sprites';
import { PLAY } from '../render/Stage';

/**
 * The payoff for a real word: the three letter bubbles become turrets.
 * Every weapon fires FROM the letters, so the word is visibly the weapon.
 */
interface Bolt { pts: THREE.Vector2[]; t: number; color: THREE.Color }

export class WordWeapons {
  private t = [0, 0.1, 0.2];
  private turn = 0;
  /** Bubble Blast fires ONE bubble per interval for the whole word, letters taking turns. */
  private bubbleT = 0;
  private bolts: Bolt[] = [];

  constructor(private g: Game) {}

  update(dt: number) {
    const g = this.g, trail = g.trail;
    this.drawBolts(dt);
    if (!trail.weapon || !g.director.controlEnabled || !g.player.alive || !g.input.fire) return;
    const def = WEAPONS[trail.weapon];
    const over = g.player.overcharge > 0;
    const interval = def.interval * (over ? 0.55 : 1);
    const dmg = def.damage * (over ? 1.5 : 1);
    const muzzles = trail.muzzles();
    const color = new THREE.Color(def.color);
    if (def.id === 'bubble') {
      this.bubbleT -= dt;
      if (this.bubbleT > 0) return;
      // next letter in turn that exists
      for (let k = 0; k < 3; k++) {
        const i = this.turn++ % 3, m = muzzles[i];
        if (!m) continue;
        this.bubbleT = interval;
        trail.pulse[i] = Math.max(trail.pulse[i], 0.35);
        g.shots.add({ team: 'player', kind: 'bubble', x: m.x + 0.9, y: m.y, vx: 15, vy: 0, r: 0.8, dmg, life: 2.2 });
        g.audio.bubbleShot();
        break;
      }
      return;
    }
    for (let i = 0; i < 3; i++) {
      const m = muzzles[i];
      if (!m) continue;
      this.t[i] -= dt;
      if (this.t[i] > 0) continue;
      // the three letters keep their stagger, so they fire in a rolling c-a-t rhythm
      this.t[i] = interval;
      trail.pulse[i] = Math.max(trail.pulse[i], 0.25);
      const x = m.x + 0.9, y = m.y;
      g.particles.emit(x, y, 0.6, 0, 0, 0.06, 0.6, color, 0.7, Shape.Flare);
      switch (def.id) {
        case 'laser':
          g.shots.add({ team: 'player', kind: 'laser', x, y, vx: 55, vy: 0, r: 0.35, dmg, pierce: 2 });
          g.audio.laser();
          break;
        case 'scatter':
          for (const a of [-0.24, 0, 0.24]) {
            g.shots.add({ team: 'player', kind: 'scatter', x, y, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30, r: 0.4, dmg });
          }
          g.audio.scatter();
          break;
        case 'lightning':
          this.lightning(x, y, dmg, color);
          break;
      }
    }
  }

  /** Bubble Blast detonation: area damage plus a shockwave. */
  bubbleBurst(x: number, y: number, dmg: number) {
    const g = this.g;
    const R = 3.4;
    for (const t of g.targets()) {
      const d = Math.hypot(t.x - x, t.y - y) - t.r;
      if (d < R) t.hit(dmg * (1 - Math.max(0, d) / R * 0.5), t.x, t.y);
    }
    g.rings.push({ x, y, t: 0, dur: 0.45, size: R * 2.2, color: 0xff6fe0 });
    g.particles.burst(x, y, 0xff8fe0, 10, 9, 0.22, 0.4);
    g.audio.pop();
    g.stage.addShake(0.08);
  }

  private lightning(x: number, y: number, dmg: number, color: THREE.Color) {
    const g = this.g;
    const targets = g.targets().filter((t) => t.x > x - 1 && t.x < PLAY.halfW + 1);
    if (!targets.length) return;
    let from = new THREE.Vector2(x, y);
    const hitList = new Set<Target>();
    let pool = targets;
    for (let jump = 0; jump < 4; jump++) {
      let best: Target | null = null, bd = jump === 0 ? 22 : 7.5;
      for (const t of pool) {
        if (hitList.has(t) || t.group && [...hitList].some((h) => h.group === t.group)) continue;
        const d = Math.hypot(t.x - from.x, t.y - from.y);
        if (d < bd) { bd = d; best = t; }
      }
      if (!best) break;
      hitList.add(best);
      const to = new THREE.Vector2(best.x, best.y);
      this.bolts.push({ pts: this.jag(from, to), t: 0.16, color });
      best.hit(dmg * (jump === 0 ? 1 : 0.75), best.x, best.y);
      g.particles.burst(best.x, best.y, color.getHex(), 4, 8, 0.22, 0.3);
      from = to;
    }
    g.audio.zap();
  }

  private jag(a: THREE.Vector2, b: THREE.Vector2) {
    const pts = [a.clone()];
    const n = Math.max(4, Math.floor(a.distanceTo(b) / 1.1));
    const nx = -(b.y - a.y), ny = b.x - a.x, L = Math.hypot(nx, ny) || 1;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const off = (Math.random() - 0.5) * 1.3 * Math.sin(t * Math.PI);
      pts.push(new THREE.Vector2(a.x + (b.x - a.x) * t + nx / L * off, a.y + (b.y - a.y) * t + ny / L * off));
    }
    pts.push(b.clone());
    return pts;
  }

  private drawBolts(dt: number) {
    const s = this.g.sprites;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t -= dt;
      if (b.t <= 0) { this.bolts.splice(i, 1); continue; }
      const a = b.t / 0.16;
      for (let k = 0; k < b.pts.length - 1; k++) {
        const p = b.pts[k], q = b.pts[k + 1];
        const len = p.distanceTo(q) + 0.25;
        const rot = Math.atan2(q.y - p.y, q.x - p.x);
        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
        s.push(mx, my, 0.5, len, 0.45, rot, b.color.r * 1.3, b.color.g * 1.3, b.color.b * 1.3, a, Shape.Bolt);
        s.push(mx, my, 0.55, len, 0.12, rot, 1.8, 1.8, 2.1, a, Shape.Bolt);
      }
    }
  }
}
