import * as THREE from 'three';
import type { Game } from './Game';
import { instance, ModelInstance, ModelName, socketWorld } from '../render/Models';
import { livingStroke, moltenRock } from '../render/Materials';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';
import type { ShotKind } from './Shots';
import { SCROLL } from './Course';

export type EnemyKind = 'drone' | 'swarm' | 'rock' | 'limpet' | 'lancer' | 'spore'
  /** the living sector */
  | 'jelly' | 'eel' | 'slug' | 'gazer'
  /** the volcano */
  | 'cinder' | 'magmite' | 'dart' | 'bomb' | 'vent';

/** The volcano's creatures fly like their machine cousins; only the bodies differ. */
const ROLE: Partial<Record<EnemyKind, EnemyKind>> = { cinder: 'swarm', magmite: 'drone', dart: 'lancer', bomb: 'spore', vent: 'limpet' };
const roleOf = (k: EnemyKind) => ROLE[k] ?? k;

export interface Enemy {
  kind: EnemyKind;
  /** How it behaves (see ROLE); `kind` is what it looks like. */
  role: EnemyKind;
  model: ModelInstance;
  x: number; y: number; vx: number; vy: number;
  r: number; hp: number; maxHp: number;
  t: number; delay: number;
  baseY: number; amp: number; freq: number; phase: number;
  hoverX: number; fireT: number; flash: number;
  spin: THREE.Vector3; score: number; alive: boolean;
  /** limpet: wall normal (out of the rock). lancer/spore: behaviour state. */
  nx: number; ny: number; state: number; st: number; aim: number;
}

const STATS: Record<EnemyKind, { hp: number; r: number; score: number; scale: number }> = {
  drone: { hp: 7, r: 1.05, score: 150, scale: 0.95 },
  swarm: { hp: 2, r: 0.75, score: 60, scale: 0.85 },
  rock:  { hp: 4, r: 1.0, score: 40, scale: 1.0 },
  limpet: { hp: 6, r: 1.05, score: 200, scale: 1.0 },
  lancer: { hp: 4, r: 0.65, score: 180, scale: 0.7 },
  spore: { hp: 3, r: 1.0, score: 120, scale: 0.95 },
  jelly: { hp: 5, r: 1.0, score: 120, scale: 0.95 },
  eel: { hp: 2, r: 0.7, score: 60, scale: 0.8 },
  slug: { hp: 8, r: 1.15, score: 180, scale: 0.95 },
  gazer: { hp: 6, r: 1.05, score: 200, scale: 0.95 },
  cinder: { hp: 2, r: 0.75, score: 60, scale: 0.85 },
  magmite: { hp: 7, r: 1.1, score: 150, scale: 0.95 },
  dart: { hp: 4, r: 0.7, score: 180, scale: 0.85 },
  bomb: { hp: 3, r: 1.0, score: 120, scale: 0.9 },
  vent: { hp: 6, r: 1.05, score: 200, scale: 0.95 },
};
const MODEL: Record<Exclude<EnemyKind, 'rock'>, ModelName> = {
  drone: 'enemy_drone', swarm: 'enemy_swarm', limpet: 'enemy_limpet', lancer: 'enemy_lancer', spore: 'enemy_spore',
  jelly: 'living_bell', eel: 'living_eel', slug: 'living_slug', gazer: 'living_gazer',
  cinder: 'ember_cinder', magmite: 'ember_magmite', dart: 'ember_dart', bomb: 'ember_bomb', vent: 'ember_vent',
};
/** Creatures: no eye-lamp or engine exhaust sprites; their light is in their skin. */
const CREATURES = new Set<EnemyKind>(['jelly', 'eel', 'slug', 'gazer', 'cinder', 'magmite', 'dart', 'bomb', 'vent']);
/** Kinds that fly freely (and slide along cave walls instead of passing through them). */
const FLYERS = new Set<EnemyKind>(['drone', 'swarm', 'lancer', 'spore', 'jelly', 'eel', 'slug', 'cinder', 'magmite', 'dart', 'bomb']);

const tmp = new THREE.Vector3();
const tint = new THREE.Color();
const quat = new THREE.Quaternion();

export class Enemies {
  list: Enemy[] = [];
  private pools: Record<EnemyKind, ModelInstance[]> = { drone: [], swarm: [], rock: [], limpet: [], lancer: [], spore: [], jelly: [], eel: [], slug: [], gazer: [], cinder: [], magmite: [], dart: [], bomb: [], vent: [] };
  /** Sector tint for eye/core glows. */
  coreColor = new THREE.Color(0xff3fb4);

  constructor(private g: Game) {}

  /** What this sector's enemies spit, and the colour of the sparks when one is hit. */
  private get orb(): ShotKind { return this.g.sector.cave.molten ? 'lava' : 'orb'; }
  private get spark() { return this.g.sector.cave.molten ? 0xffa040 : 0xff7ad0; }

  private take(kind: EnemyKind): ModelInstance {
    const m = this.pools[kind].pop() ?? (kind === 'rock'
      ? instance('asteroids', `rock_${Math.floor(Math.random() * 4)}`)
      : instance(MODEL[kind]));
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
      kind, role: roleOf(kind), model, x, y, vx: 0, vy: 0, r: st.r, hp: st.hp * hpScale, maxHp: st.hp * hpScale,
      t: 0, delay: 0, baseY: y, amp: 0, freq: 1, phase: 0, hoverX: 9, fireT: 1.5 + Math.random(),
      flash: 0, spin: new THREE.Vector3(), score: st.score, alive: true, nx: 0, ny: 1, state: 0, st: 0, aim: 0, ...extra,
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
    const g = this.g, c = g.course, role = roleOf(kind);
    const x0 = PLAY.halfW + 3;
    const lim = ARENA.halfH - 2;
    const at = (x: number, y: number, room = 1.3) => c.openY(x, THREE.MathUtils.clamp(y, -lim, lim), room);
    if (role === 'swarm' || kind === 'eel') {
      const want = (Math.random() * 2 - 1) * 7;
      const baseY = at(x0, want, 2);
      if (baseY === null) return;
      const amp = c.rocky ? 1.6 : 2.5 + Math.random() * 2;
      // Spaced out so it reads as a FORMATION of separate ships, not one blob.
      // Each ship's phase lags by exactly its distance behind the leader, so
      // they all fly the same snaking path, one after another.
      const GAP = 2.9, SPEED = 7.2, freq = 1.6;
      for (let i = 0; i < count; i++) {
        this.spawn(kind, x0 + i * GAP, baseY, { baseY, amp, freq, phase: -i * freq * GAP / SPEED, delay: 0 });
      }
    } else if (kind === 'jelly') {
      for (let i = 0; i < count; i++) {
        const y = at(x0 + i * 3.4, (Math.random() * 2 - 1) * 8, 1.6);
        if (y === null) continue;
        this.spawn('jelly', x0 + i * 3.4, y, { vx: -2 });
      }
    } else if (role === 'drone' || kind === 'slug') {
      const mid = (Math.random() * 2 - 1) * 4;
      for (let i = 0; i < count; i++) {
        const y = at(x0 + i * 1.5, mid + (i - (count - 1) / 2) * 4.2 + (Math.random() - 0.5));
        if (y === null) continue;
        this.spawn(kind, x0 + i * 1.5, y, { hoverX: 6 + Math.random() * 6, baseY: y, amp: 0.8, freq: 0.9, phase: Math.random() * 6 });
      }
    } else if (role === 'lancer') {
      // they line up on the ship, so they come in spaced out, one after another
      for (let i = 0; i < count; i++) {
        const y = at(x0 + i * 4, g.player.y + (i - (count - 1) / 2) * 3.5);
        if (y === null) continue;
        this.spawn(kind, x0 + i * 4, y, { hoverX: 10.5 - i * 1.2 + Math.random(), baseY: y, delay: i * 0.9 });
      }
    } else if (role === 'spore') {
      for (let i = 0; i < count; i++) {
        const y = at(x0 + i * 2.5, (Math.random() * 2 - 1) * 8, 1.8);
        if (y === null) continue;
        this.spawn(kind, x0 + i * 2.5, y, { baseY: y, amp: 0.6, freq: 0.8 + Math.random() * 0.4, phase: Math.random() * 6 });
      }
    } else {
      for (let i = 0; i < count; i++) {
        this.spawn('rock', x0 + i * 5 + Math.random() * 3, (Math.random() * 2 - 1) * 10, { vx: -3.5 - Math.random() * 2, vy: (Math.random() - 0.5) * 0.8 });
      }
    }
  }

  /** A wall turret clinging to cave rock at (x, y), its back to the wall (normal nx, ny points out). */
  spawnLimpet(x: number, y: number, nx: number, ny: number, hidden = false) {
    // hidden ones sit down in a pit: smaller, tougher to reach, worth more
    const cave = this.g.sector.cave;
    const e = this.spawn(cave.living ? 'gazer' : cave.molten ? 'vent' : 'limpet', x, y, { nx, ny, fireT: 1.2 + Math.random() * 1.5, score: hidden ? 500 : 200 });
    if (hidden) { e.model.root.scale.multiplyScalar(0.72); e.r = 0.8; }
    e.aim = Math.atan2(ny, nx);
    return e;
  }

  shift(dx: number, dy: number) { for (const e of this.list) { e.x += dx; e.y += dy; e.baseY += dy; } }

  damage(e: Enemy, dmg: number, hx: number, hy: number) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.flash = 1;
    this.g.particles.burst(hx, hy, e.kind === 'rock' ? 0xffb070 : this.spark, 5, 9, 0.2, 0.3);
    this.g.audio.hit();
    if (e.hp <= 0) this.kill(e, true);
  }

  kill(e: Enemy, scored: boolean) {
    if (!e.alive) return;
    e.alive = false;
    const g = this.g;
    if (scored) {
      g.addScore(e.score, e.x, e.y);
      const big = e.role === 'drone' ? 1.1 : 0.75;
      g.particles.explosion(e.x, e.y, big, e.kind === 'rock' ? 0x8a7a70 : this.coreColor.getHex());
      g.audio.explode(false);
      g.stage.addShake(e.role === 'drone' ? 0.35 : 0.18);
      g.rings.push({ x: e.x, y: e.y, t: 0, dur: 0.45, size: 4 * big, color: e.kind === 'rock' ? 0xffc080 : this.spark });
    }
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.alive) this.step(e, dt);
      if (!e.alive || e.x < -PLAY.halfW - 6 || Math.abs(e.y) > ARENA.halfH + 12) {
        e.model.root.visible = false;
        e.model.flash(0);
        this.pools[e.kind].push(e.model);
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
        continue;
      }
      // body contact destroys a wingman (and hurts the enemy like a ram)
      if (g.hitWingmen(e.x, e.y, e.r * 0.8)) this.damage(e, 3, e.x, e.y);
      // body collision with the player
      if (p.alive && Math.hypot(e.x - p.x, e.y - p.y) < e.r * 0.8 + p.hitR + 0.15) {
        p.damage(1);
        if (e.role === 'spore') this.burstSpore(e);
        else if (e.role !== 'drone' && e.role !== 'limpet' && e.kind !== 'slug' && e.kind !== 'gazer') this.kill(e, true); else this.damage(e, 3, e.x, e.y);
      }
    }
  }

  private step(e: Enemy, dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    e.t += dt;
    const prevY = e.y;
    if (e.role === 'swarm' || e.kind === 'eel') {
      e.x -= 7.2 * dt;   // (keep in step with GAP/SPEED in wave())
      e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
    } else if (e.role === 'drone') {
      if (e.x > e.hoverX && e.t < 9) e.x += (e.hoverX - e.x) * (1 - Math.exp(-dt * 1.4)) - 0.5 * dt;
      else e.x -= (e.t > 9 ? 9 : 1.2) * dt;
      e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
      e.fireT -= dt;
      if (e.fireT <= 0 && e.x < PLAY.halfW - 1 && e.x > p.x + 3 && g.director.enemiesMayFire) {
        e.fireT = (3.4 + Math.random() * 1.4) / (1 + g.loop * 0.2);
        socketWorld(e.model, 'eye', tmp);
        const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
        const sp = 8 + g.loop;
        g.shots.add({ team: 'enemy', kind: this.orb, x: tmp.x, y: tmp.y, vx: dx / d * sp, vy: dy / d * sp, r: 0.3, dmg: 1, life: 5 });
        g.particles.emit(tmp.x, tmp.y, 0.5, 0, 0, 0.25, 1.6, this.coreColor, 3, Shape.Flare);
      }
    } else if (e.kind === 'jelly') {
      this.stepJelly(e, dt);
    } else if (e.kind === 'slug') {
      this.stepSlug(e, dt);
    } else if (e.role === 'limpet' || e.kind === 'gazer') {
      this.stepLimpet(e, dt);
      return;
    } else if (e.role === 'lancer') {
      this.stepLancer(e, dt);
    } else if (e.role === 'spore') {
      this.stepSpore(e, dt);
      return;
    } else {
      e.x += e.vx * dt; e.y += e.vy * dt;
    }
    // caves: flyers slide along the walls instead of passing through rock
    if (FLYERS.has(e.kind) && g.course.rocky) {
      const d = g.course.solid(e.x, e.y) + e.r * 0.7;
      if (d > 0) {
        if (e.role === 'lancer' && e.state === 2) { this.crash(e); return; }
        const n = g.course.normal(e.x, e.y);
        e.x += n.x * d; e.y += n.y * d; e.baseY += n.y * d;
      }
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
    if (CREATURES.has(e.kind)) {
      // turned a little toward the camera, so you see a face and not just a profile
      r.rotation.y += 0.28;
      this.look(e, 1);
      if (e.role !== e.kind) this.smoulder(e, dt);
      return;
    }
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

  /** The volcano's creatures: cracks blaze up before they act, wings beat, embers trail behind. */
  private smoulder(e: Enemy, dt: number) {
    const g = this.g;
    const can = e.x < PLAY.halfW - 1 && e.x > g.player.x + 3 && g.director.enemiesMayFire;
    const warm = e.role === 'drone' ? (can && e.fireT < 0.6 ? 1 - Math.max(0, e.fireT) / 0.6 : 0)
      : e.role === 'lancer' ? (e.state === 1 ? Math.min(1, e.st / 0.6) : e.state === 2 ? 1 : 0) : 0;
    for (const l of e.model.living) l.uFlare.value += (warm * 0.7 - l.uFlare.value) * (1 - Math.exp(-dt * 10));
    if (e.kind === 'cinder') {
      const beat = Math.sin(e.t * 9 + e.phase) * 0.6;
      const L = e.model.node('wing_l'), R = e.model.node('wing_r');
      if (L) L.rotation.x = beat; if (R) R.rotation.x = -beat;
    }
    if (Math.random() < dt * 9) {
      socketWorld(e.model, 'engine', tmp);
      g.particles.emit(tmp.x + 0.2, tmp.y, tmp.z, 2, 0.6, 0.5, 0.2, 0xff8a28, 1.4, Shape.Orb, { grow: -0.25 });
    }
  }

  /** Turn every eye of a creature toward the ship. `k` 0..1: how fully (less = sleepier). */
  private look(e: Enemy, k: number) {
    const p = this.g.player, r = e.model.root;
    tmp.set(p.x - e.x, p.y - e.y, 5).normalize();          // z: they look at the ship AND a little at you
    tmp.applyQuaternion(quat.copy(r.quaternion).invert());
    for (const l of e.model.living) l.uGaze?.value.lerp(tmp, 0.12 * k).normalize();
  }

  /**
   * JELLY: swims in strokes. The bell squeezes (shader) and the body surges
   * (here) on the same clock, then it glides. Each stroke bends toward the ship.
   */
  private stepJelly(e: Enemy, dt: number) {
    const p = this.g.player;
    const s = livingStroke(e.model.living[0].uSeed.value);
    if (s > e.st && e.x < PLAY.halfW + 2) {                                    // squeezing: push
      e.vx -= 17 * dt;
      e.aim += (THREE.MathUtils.clamp((p.y - e.y) * 0.45, -2.6, 2.6) - e.aim) * (1 - Math.exp(-dt * 5));
    }
    e.st = s;
    e.vx += (-1.7 - e.vx) * (1 - Math.exp(-dt * 1.5));
    e.aim *= Math.exp(-dt * 0.5);
    e.x += e.vx * dt;
    e.y += e.aim * dt;
    e.baseY = e.y;
  }

  /** SLUG: hovers, rippling. Its coat of fingers flares up (the tell), then throws a slow fan of three. */
  private stepSlug(e: Enemy, dt: number) {
    const g = this.g, p = g.player;
    if (e.x > e.hoverX && e.t < 10) e.x += (e.hoverX - e.x) * (1 - Math.exp(-dt * 1.2)) - 0.4 * dt;
    else e.x -= (e.t > 10 ? 6 : 1.0) * dt;
    e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
    e.fireT -= dt;
    const can = e.x < PLAY.halfW - 1 && e.x > p.x + 3 && g.director.enemiesMayFire;
    const warm = can && e.fireT < 0.7 ? 1 - Math.max(0, e.fireT) / 0.7 : 0;
    for (const l of e.model.living) l.uFlare.value += (warm - l.uFlare.value) * (1 - Math.exp(-dt * 10));
    if (e.fireT <= 0 && can) {
      e.fireT = (4.2 + Math.random() * 1.5) / (1 + g.loop * 0.2);
      const x = e.x - 0.4, y = e.y + 0.8;
      const a = Math.atan2(p.y - y, p.x - x), sp = 6.5 + g.loop;
      for (const k of [-0.28, 0, 0.28]) g.shots.add({ team: 'enemy', kind: this.orb, x, y, vx: Math.cos(a + k) * sp, vy: Math.sin(a + k) * sp, r: 0.28, dmg: 1, life: 5 });
      g.particles.emit(x, y, 0.5, 0, 0, 0.3, 2, this.coreColor, 3, Shape.Flare);
    }
  }

  /**
   * LIMPET — wall turret. Rides the rock, turns its cannon toward the ship,
   * glows for half a second (the warning), then spits one slow orb.
   */
  private stepLimpet(e: Enemy, dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    e.x -= SCROLL * dt;
    const base = Math.atan2(e.ny, e.nx);
    const want = Math.atan2(p.y - e.y, p.x - e.x);
    let rel = Math.atan2(Math.sin(want - base), Math.cos(want - base));
    rel = THREE.MathUtils.clamp(rel, -1.15, 1.15);
    e.aim += (base + rel - e.aim) * (1 - Math.exp(-dt * 3));
    const r = e.model.root;
    r.position.set(e.x, e.y, 0.2);
    // model "up" (+Y) = out of the wall
    r.rotation.set(0, 0, base - Math.PI / 2);
    const gazer = e.kind === 'gazer';
    if (gazer) {
      // its big eye is on one side: swing the body round so it faces the ship's side
      const local = Math.cos(want - (base - Math.PI / 2));
      e.st += ((local > 0 ? 1.35 : 0) - e.st) * (1 - Math.exp(-dt * 3));
      r.rotateY(e.st);
      this.look(e, 1);
    }
    const barrel = e.model.node('barrel');
    if (barrel) barrel.rotation.z = e.aim - base;
    e.flash = Math.max(0, e.flash - dt * 6);
    e.model.flash(e.flash * 0.9);
    e.fireT -= dt;
    const facing = Math.cos(want - base) > 0.05;
    const inRange = Math.hypot(p.x - e.x, p.y - e.y) < 24 && e.x < PLAY.halfW - 0.5 && e.x > -PLAY.halfW + 1;
    const warm = e.fireT < 0.6 && facing && inRange ? 1 - e.fireT / 0.6 : 0;
    if (e.kind !== 'limpet') for (const l of e.model.living) l.uFlare.value = warm * (gazer ? 1 : 0.7);      // pupils shrink, irises blaze: the tell
    const muzzle = gazer ? 'eye' : 'muzzle';
    if (e.model.socket(muzzle)) {
      socketWorld(e.model, muzzle, tmp);
      tint.copy(this.coreColor);
      const k = 0.6 + warm * 1.8;
      const size = gazer ? warm * 0.45 : 0.9 + warm * 1.2;          // never hide the eye itself
      if (size > 0) s.push(tmp.x, tmp.y, tmp.z + 0.3, size, size, 0, tint.r * k, tint.g * k, tint.b * k, 0.85, Shape.Orb);
      if (e.fireT <= 0) {
        e.fireT = (2.8 + Math.random() * 1.2) / (1 + g.loop * 0.2);
        if (facing && inRange && g.director.enemiesMayFire && p.alive) {
          const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
          const sp = 7 + g.loop;
          g.shots.add({ team: 'enemy', kind: this.orb, x: tmp.x, y: tmp.y, vx: dx / d * sp, vy: dy / d * sp, r: 0.3, dmg: 1, life: 5 });
          g.particles.emit(tmp.x, tmp.y, 0.5, 0, 0, 0.25, 1.6, this.coreColor, 3, Shape.Flare);
        }
      }
    }
  }

  /**
   * LANCER — the charger. Flies in, matches the ship's height, holds still and
   * flares its eye (the tell), then rams straight across the screen.
   * states: 0 arriving, 1 aiming, 2 charging
   */
  private stepLancer(e: Enemy, dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    e.st += dt;
    if (e.state === 0) {
      if (e.t < e.delay) { e.x -= SCROLL * dt; return; }
      e.x += (e.hoverX - e.x) * (1 - Math.exp(-dt * 2.4));
      e.y += THREE.MathUtils.clamp(p.y - e.y, -4 * dt, 4 * dt);
      if (Math.abs(e.x - e.hoverX) < 0.4 || e.st > 3.5) { e.state = 1; e.st = 0; g.audio.charge(0.9); }
    } else if (e.state === 1) {
      e.y += THREE.MathUtils.clamp(p.y - e.y, -1.2 * dt, 1.2 * dt);
      e.x += 1.2 * dt;                                   // draws back before the lunge
      // telegraph: a faint line along the charge path
      const a = 0.25 + 0.25 * Math.sin(e.st * 30);
      tint.copy(this.coreColor);
      s.push(e.x - 16, e.y, 0.2, 30, 0.06, 0, tint.r * 2, tint.g * 2, tint.b * 2, a * Math.min(1, e.st * 2), Shape.Bolt);
      if (e.model.socket('eye')) {
        socketWorld(e.model, 'eye', tmp);
        const k = 1 + e.st * 3;
        s.push(tmp.x, tmp.y, tmp.z + 0.3, 1.2 * k, 1.2 * k, 0, tint.r * 3, tint.g * 3, tint.b * 3, 0.9, Shape.Flare);
      }
      if (e.st > 0.95) { e.state = 2; e.st = 0; e.vx = -(24 + g.loop * 2); }
    } else {
      e.x += e.vx * dt;
      if (Math.random() < dt * 60) g.particles.emit(e.x + 1.2, e.y + (Math.random() - 0.5) * 0.3, 0.2, 6, 0, 0.3, 0.35, this.coreColor, 2, Shape.Orb, { grow: -0.5 });
    }
    e.baseY = e.y;
  }

  /** Charging into rock: it shatters (no points — the cave got it, not you). */
  private crash(e: Enemy) {
    const g = this.g;
    g.particles.explosion(e.x, e.y, 0.8, this.coreColor.getHex());
    g.audio.explode(false);
    g.stage.addShake(0.2);
    e.alive = false;
  }

  /**
   * SPORE — a drifting mine. Shoot it and it's just gone; let it get close and
   * it swells (flashing) and bursts into a ring of slow orbs.
   * states: 0 drifting, 1 swelling
   */
  private stepSpore(e: Enemy, dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    e.x -= (g.course.rocky ? SCROLL : 2.2) * dt;
    e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
    const r = e.model.root;
    r.position.set(e.x, e.y, 0);
    r.rotation.x = 0.3 + Math.sin(e.t * 0.7) * 0.2;
    r.rotation.y += dt * 0.6;
    r.rotation.z = Math.sin(e.t * 0.5 + e.phase) * 0.3;
    e.flash = Math.max(0, e.flash - dt * 6);
    let swell = 0;
    if (e.state === 0 && p.alive && Math.hypot(p.x - e.x, p.y - e.y) < 4.2 && e.x < PLAY.halfW) { e.state = 1; e.st = 0; g.audio.charge(0.7); }
    if (e.state === 1) {
      e.st += dt;
      swell = Math.min(1, e.st / 0.75);
      if (e.kind === 'spore') e.flash = Math.max(e.flash, Math.floor(e.st * 12) % 2 ? 0.8 : 0);
      if (e.st >= 0.75) { this.burstSpore(e); return; }
    }
    r.scale.setScalar(STATS[e.kind].scale * (1 + swell * 0.35 + Math.sin(e.t * 3) * 0.03));
    e.model.flash(e.flash * 0.9);
    for (const l of e.model.living) l.uFlare.value = swell;      // the bomb: its cracks open up, no blinking
    tint.copy(this.coreColor);
    const k = 1.4 + swell * 2.5 + Math.sin(e.t * 4) * 0.3;
    s.push(e.x, e.y, 0.6, 2.2 + swell * 1.6, 2.2 + swell * 1.6, 0, tint.r * k * 0.5, tint.g * k * 0.5, tint.b * k * 0.5, 0.5, Shape.Orb);
  }

  private burstSpore(e: Enemy) {
    const g = this.g;
    if (!e.alive) return;
    if (g.director.enemiesMayFire) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + e.t;
        g.shots.add({ team: 'enemy', kind: this.orb, x: e.x, y: e.y, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, r: 0.28, dmg: 1, life: 3.5 });
      }
    }
    g.particles.explosion(e.x, e.y, 0.9, this.coreColor.getHex());
    g.rings.push({ x: e.x, y: e.y, t: 0, dur: 0.5, size: 7, color: this.coreColor.getHex() });
    g.audio.explode(false);
    g.stage.addShake(0.25);
    e.alive = false;
  }

  clear() { for (const e of this.list) e.alive = false; }
}
