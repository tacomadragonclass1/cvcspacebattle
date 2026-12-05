import * as THREE from 'three';
import type { Game } from './Game';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { moltenRock } from '../render/Materials';
import { Shape } from '../fx/Sprites';
import { PLAY } from '../render/Stage';

export type EnemyKind = 'drone' | 'swarm' | 'rock';

export interface Enemy {
  kind: EnemyKind;
  model: ModelInstance;
  x: number; y: number; vx: number; vy: number;
  r: number; hp: number; maxHp: number;
  t: number; delay: number;
  baseY: number; amp: number; freq: number; phase: number;
  hoverX: number; fireT: number; flash: number;
  spin: THREE.Vector3; score: number; alive: boolean;
}

const STATS: Record<EnemyKind, { hp: number; r: number; score: number; scale: number }> = {
  drone: { hp: 7, r: 1.05, score: 150, scale: 0.95 },
  swarm: { hp: 2, r: 0.75, score: 60, scale: 0.85 },
  rock:  { hp: 4, r: 1.0, score: 40, scale: 1.0 },
};

const tmp = new THREE.Vector3();
const tint = new THREE.Color();

export class Enemies {
  list: Enemy[] = [];
  private pools: Record<EnemyKind, ModelInstance[]> = { drone: [], swarm: [], rock: [] };
  /** Sector tint for eye/core glows. */
  coreColor = new THREE.Color(0xff3fb4);

  constructor(private g: Game) {}

  private take(kind: EnemyKind): ModelInstance {
    const m = this.pools[kind].pop() ?? (kind === 'rock'
      ? instance('asteroids', `rock_${Math.floor(Math.random() * 4)}`)
      : instance(kind === 'drone' ? 'enemy_drone' : 'enemy_swarm'));
    if (kind === 'rock' && !(m as any).molten) {
      // swap in the molten obstacle look (first use of this pooled instance only)
      const mat = moltenRock();
      m.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mat; });
      m.lit.length = 0;
      m.lit.push(mat);
      (m as any).molten = true;
    }
    m.root.visible = true;
    if (!m.root.parent) this.g.stage.scene.add(m.root);
    for (const mat of m.mats.get('core') ?? []) (mat as THREE.MeshBasicMaterial).color.copy(this.coreColor).multiplyScalar(5);
    return m;
  }

  setSectorTint(hex: number) { this.coreColor.setHex(hex); }

  spawn(kind: EnemyKind, x: number, y: number, extra: Partial<Enemy> = {}) {
    const st = STATS[kind];
    const model = this.take(kind);
    const hpScale = 1 + this.g.loop * 0.35;
    const e: Enemy = {
      kind, model, x, y, vx: 0, vy: 0, r: st.r, hp: st.hp * hpScale, maxHp: st.hp * hpScale,
      t: 0, delay: 0, baseY: y, amp: 0, freq: 1, phase: 0, hoverX: 9, fireT: 1.5 + Math.random(),
      flash: 0, spin: new THREE.Vector3(), score: st.score, alive: true, ...extra,
    };
    const s = st.scale * (kind === 'rock' ? 0.8 + Math.random() * 0.9 : 1);
    if (kind === 'rock') {
      e.r = s * 0.95; e.hp = Math.ceil(3 * s); e.maxHp = e.hp;
      e.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.6);
    }
    model.root.scale.setScalar(s);
    model.root.position.set(x, y, 0);
    this.list.push(e);
    return e;
  }

  /** A wave: the Director asks for "3 drones" or "6 swarm", the shape is decided here. */
  wave(kind: EnemyKind, count: number) {
    const x0 = PLAY.halfW + 3;
    if (kind === 'swarm') {
      const baseY = (Math.random() * 2 - 1) * 4.5;
      const amp = 2.5 + Math.random() * 2;
      for (let i = 0; i < count; i++) {
        this.spawn('swarm', x0 + i * 1.6, baseY, { baseY, amp, freq: 1.6, phase: -i * 0.45, delay: 0 });
      }
    } else if (kind === 'drone') {
      for (let i = 0; i < count; i++) {
        const y = (i - (count - 1) / 2) * 4.2 + (Math.random() - 0.5);
        this.spawn('drone', x0 + i * 1.5, y, { hoverX: 6 + Math.random() * 6, baseY: y, amp: 0.8, freq: 0.9, phase: Math.random() * 6 });
      }
    } else {
      for (let i = 0; i < count; i++) {
        this.spawn('rock', x0 + i * 5 + Math.random() * 3, (Math.random() * 2 - 1) * 7, { vx: -3.5 - Math.random() * 2, vy: (Math.random() - 0.5) * 0.8 });
      }
    }
  }

  damage(e: Enemy, dmg: number, hx: number, hy: number) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.flash = 1;
    this.g.particles.burst(hx, hy, e.kind === 'rock' ? 0xffb070 : 0xff7ad0, 5, 9, 0.2, 0.3);
    this.g.audio.hit();
    if (e.hp <= 0) this.kill(e, true);
  }

  kill(e: Enemy, scored: boolean) {
    if (!e.alive) return;
    e.alive = false;
    const g = this.g;
    if (scored) {
      g.addScore(e.score, e.x, e.y);
      const big = e.kind === 'drone' ? 1.1 : 0.75;
      g.particles.explosion(e.x, e.y, big, e.kind === 'rock' ? 0x8a7a70 : this.coreColor.getHex());
      g.audio.explode(false);
      g.stage.addShake(e.kind === 'drone' ? 0.35 : 0.18);
      g.rings.push({ x: e.x, y: e.y, t: 0, dur: 0.45, size: 4 * big, color: e.kind === 'rock' ? 0xffc080 : 0xff7ad0 });
    }
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.alive) this.step(e, dt);
      if (!e.alive || e.x < -PLAY.halfW - 6) {
        e.model.root.visible = false;
        e.model.flash(0);
        this.pools[e.kind].push(e.model);
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
        continue;
      }
      // body collision with the player
      if (p.alive && Math.hypot(e.x - p.x, e.y - p.y) < e.r * 0.8 + p.hitR + 0.15) {
        p.damage(1);
        if (e.kind !== 'drone') this.kill(e, true); else this.damage(e, 3, e.x, e.y);
      }
    }
  }

  private step(e: Enemy, dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    e.t += dt;
    const prevY = e.y;
    if (e.kind === 'swarm') {
      e.x -= 7.2 * dt;
      e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
    } else if (e.kind === 'drone') {
      if (e.x > e.hoverX && e.t < 9) e.x += (e.hoverX - e.x) * (1 - Math.exp(-dt * 1.4)) - 0.5 * dt;
      else e.x -= (e.t > 9 ? 9 : 1.2) * dt;
      e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
      e.fireT -= dt;
      if (e.fireT <= 0 && e.x < PLAY.halfW - 1 && e.x > p.x + 3 && g.director.enemiesMayFire) {
        e.fireT = (3.4 + Math.random() * 1.4) / (1 + g.loop * 0.2);
        socketWorld(e.model, 'eye', tmp);
        const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
        const sp = 8 + g.loop;
        g.shots.add({ team: 'enemy', kind: 'orb', x: tmp.x, y: tmp.y, vx: dx / d * sp, vy: dy / d * sp, r: 0.3, dmg: 1, life: 5 });
        g.particles.emit(tmp.x, tmp.y, 0.5, 0, 0, 0.25, 1.6, this.coreColor, 3, Shape.Flare);
      }
    } else {
      e.x += e.vx * dt; e.y += e.vy * dt;
    }
    e.vy = (e.y - prevY) / Math.max(dt, 1e-4);
    e.flash = Math.max(0, e.flash - dt * 6);
    e.model.flash(e.flash * 0.9);
    const r = e.model.root;
    r.position.set(e.x, e.y, 0);
    if (e.kind === 'rock') {
      r.rotation.x += e.spin.x * dt; r.rotation.y += e.spin.y * dt; r.rotation.z += e.spin.z * dt;
      return;
    }
    // show the top a little, bank with vertical motion, a breathing wobble
    r.rotation.set(0.32 - THREE.MathUtils.clamp(e.vy * 0.05, -0.4, 0.4), Math.sin(e.t * 2) * 0.06, THREE.MathUtils.clamp(-e.vy * 0.03, -0.25, 0.25));
    // glows: eye and thruster
    tint.copy(this.coreColor);
    socketWorld(e.model, 'eye', tmp);
    const pulse = 0.8 + Math.sin(e.t * 6) * 0.2;
    s.push(tmp.x, tmp.y, tmp.z, 1.2 * pulse, 1.2 * pulse, 0, tint.r * 2.2, tint.g * 2.2, tint.b * 2.2, 0.8, Shape.Orb);
    socketWorld(e.model, 'engine', tmp);
    // Exhaust, not a laser: short, soft, dim, flickering — and with a fading
    // particle wake. (A long bright bolt behind each dart read as enemy fire.)
    const len = e.kind === 'swarm' ? 0.7 : 0.8;
    s.push(tmp.x + len * 0.35, tmp.y, tmp.z, len * (0.8 + Math.random() * 0.4), 0.3, 0, tint.r * 0.9, tint.g * 0.9, tint.b * 0.9, 0.6, Shape.Orb);
    if (Math.random() < dt * 14) g.particles.emit(tmp.x + 0.2, tmp.y, tmp.z, 2, 0, 0.35, 0.22, tint, 0.9, Shape.Orb, { grow: -0.3 });
  }

  clear() { for (const e of this.list) e.alive = false; }
}
