import * as THREE from 'three';
import type { Game, Target } from './Game';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { Shape } from '../fx/Sprites';
import { PLAY } from '../render/Stage';

/**
 * Miniboss: The Maw.
 *
 * Its jaws guard a magenta core. Most attacks keep the jaws shut (the core
 * takes little damage); the radial "bloom" and the beam OPEN them — the risk
 * of standing in front is the chance to hit the weak point hard.
 *
 * Every 1/8 of its health it sheds something: an armour plate blows off and a
 * sight word breaks loose with it.
 */
type Attack = 'bloom' | 'volley' | 'beam' | 'minions';
const SCHEDULE: Attack[][] = [
  ['volley', 'bloom', 'volley', 'bloom'],
  ['bloom', 'minions', 'volley', 'beam'],
  ['beam', 'bloom', 'minions', 'volley', 'bloom'],
];
const S = 1.0;
const FIGHT_X = 9.6;
const DROPS = 8;

/** Hit zones in model space (x, y), radius, damage multiplier. Index 0 is the core. */
const ZONES: [number, number, number, number][] = [
  [-2.4, 0.0, 0.95, 1],      // core, in the mouth
  [-3.6, 1.2, 1.1, 0.45],    // upper jaw
  [-3.5, -1.2, 1.0, 0.45],   // lower jaw
  [-0.5, 0.4, 2.4, 0.45],    // shoulders
  [1.6, 0.4, 2.2, 0.45],     // body
  [3.2, 0.3, 1.2, 0.4],      // haunch
  [0.6, 3.6, 1.1, 0.4],      // crown
];

interface Debris { obj: THREE.Object3D; vx: number; vy: number; vz: number; spin: THREE.Vector3; t: number }

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

export class Boss {
  model: ModelInstance;
  state: 'off' | 'enter' | 'fight' | 'dying' | 'dead' = 'off';
  hp = 1; maxHp = 1;
  x = 30; y = -0.6;
  private t = 0;
  private stateT = 0;
  private attack: Attack | null = null;
  private attackT = 0;
  private attackIdx = 0;
  private shotT = 0;
  private sub = 0;
  private rest = 2;
  private jaw = 0; private jawTarget = 0;
  private flash = 0;
  private dropsDone = 0;
  private plates: (THREE.Object3D | null)[] = [];
  private debris: Debris[] = [];
  private beam = { warn: 0, fire: 0, y: 0 };
  private aggression = 1;
  private tint = new THREE.Color(0xff3fb4);
  name = 'THE MAW';
  targetsCache: Target[] = [];

  constructor(private g: Game) {
    this.model = instance('boss');
    this.model.root.visible = false;
    g.stage.scene.add(this.model.root);
  }

  get active() { return this.state === 'enter' || this.state === 'fight' || this.state === 'dying'; }
  get phase() { const f = this.hp / this.maxHp; return f > 0.66 ? 0 : f > 0.33 ? 1 : 2; }

  /** Rebuild a fresh boss (models are re-instanced so broken parts come back). */
  start(hp: number, tint: number, aggression: number) {
    const g = this.g;
    g.stage.scene.remove(this.model.root);
    this.model = instance('boss');
    g.stage.scene.add(this.model.root);
    this.model.root.scale.setScalar(S);
    this.plates = [0, 1, 2, 3, 4, 5].map((i) => this.model.node(`plate_${i}`) ?? null);
    this.tint.setHex(tint);
    this.hp = this.maxHp = hp * (1 + g.loop * 0.3);
    this.aggression = aggression * (1 + g.loop * 0.15);
    this.x = 30; this.y = -0.6; this.t = 0;
    this.state = 'enter'; this.stateT = 0;
    this.attack = null; this.attackIdx = 0; this.rest = 1.5;
    this.dropsDone = 0; this.jaw = 0; this.jawTarget = 0;
    this.beam.warn = this.beam.fire = 0;
    this.model.root.visible = true;
    g.audio.roar();
  }

  /** Damage-able circles in world space; cached per frame by Game. */
  targets(): Target[] {
    if (this.state !== 'fight') return [];
    const out: Target[] = [];
    ZONES.forEach(([lx, ly, r, mul], i) => {
      const core = i === 0;
      const m = core ? (0.35 + this.jaw * 2.2) : mul;
      out.push({
        x: this.x + lx * S, y: this.y + ly * S, r: r * S, group: this,
        hit: (dmg, hx, hy) => this.damage(dmg * m, hx, hy, core),
      });
    });
    return out;
  }

  private damage(d: number, hx: number, hy: number, core: boolean) {
    if (this.state !== 'fight') return;
    const g = this.g;
    this.hp -= d;
    this.flash = Math.min(0.6, this.flash + (core ? 0.25 : 0.08));
    g.particles.burst(hx, hy, core ? 0xff5fd0 : 0xffa860, core ? 9 : 5, core ? 12 : 8, 0.25, 0.4);
    if (core) g.particles.emit(hx, hy, 1, 0, 0, 0.15, 2.2, 0xffffff, 2, Shape.Flare);
    g.audio.bossHit();
    g.addScore(Math.round(d * 10), hx, hy, true);
    // shed a sight word every 1/8 of health
    while (this.dropsDone < DROPS - 1 && this.hp <= this.maxHp * (1 - (this.dropsDone + 1) / DROPS)) {
      this.shed(this.dropsDone);
      this.dropsDone++;
    }
    if (this.hp <= 0) this.die();
  }

  private shed(i: number) {
    const g = this.g;
    const plate = this.plates[i % 6];
    let px = this.x, py = this.y + 1;
    if (plate && plate.parent) {
      plate.getWorldPosition(tmp);
      px = tmp.x; py = tmp.y;
      this.fling(plate, -3 - Math.random() * 4, (Math.random() - 0.3) * 6);
      this.plates[i % 6] = null;
      g.particles.explosion(px, py, 0.8, this.tint.getHex(), 0xffb060);
      g.audio.explode(false);
      g.stage.addShake(0.35);
    }
    g.tokens.spawn(px, py, -4 - Math.random() * 3, (Math.random() - 0.5) * 6);
  }

  private fling(obj: THREE.Object3D, vx: number, vy: number) {
    this.g.stage.scene.attach(obj);
    this.debris.push({
      obj, vx, vy, vz: 2 + Math.random() * 4, t: 0,
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6),
    });
  }

  private die() {
    const g = this.g;
    this.state = 'dying';
    this.stateT = 0;
    this.attack = null;
    this.jawTarget = 1;
    g.shots.clearEnemy();
    g.slowmo(0.35, 1.1);
    g.audio.explode(true);
  }

  update(dt: number) {
    const g = this.g;
    this.updateDebris(dt);
    if (this.state === 'off' || this.state === 'dead') return;
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt * 9);

    if (this.state === 'enter') {
      const k = Math.min(1, this.stateT / 3.4);
      const e = 1 - Math.pow(1 - k, 3);
      this.x = 30 + (FIGHT_X - 30) * e;
      if (Math.random() < 0.3) g.stage.addShake(0.05);
      if (k >= 1) { this.state = 'fight'; this.stateT = 0; }
    } else if (this.state === 'fight') {
      this.fight(dt);
    } else if (this.state === 'dying') {
      this.dying(dt);
    }
    this.pose(dt);
  }

  private fight(dt: number) {
    const g = this.g, p = g.player;
    // movement: slow bob, track the player loosely (strongly while aiming the beam)
    const trackY = this.beam.warn > 0 && this.beam.warn > 0.6 ? p.y - (-0.3) : Math.sin(this.t * 0.45) * 2.6 - 0.4;
    const follow = this.beam.warn > 0.6 ? 3 : 0.8;
    this.y += (THREE.MathUtils.clamp(trackY, -7.5, 6.5) - this.y) * (1 - Math.exp(-dt * follow));
    this.x = FIGHT_X + Math.sin(this.t * 0.31) * 0.8;

    // contact damage
    // body contact: one hit, and a shove away from the boss (no repeated draining)
    if (p.alive) for (const z of this.targetsCache) if (Math.hypot(z.x - p.x, z.y - p.y) < z.r * 0.85 + p.hitR) { p.damage(1); p.knockback(p.x - z.x - 0.5, p.y - z.y); break; }
    for (const z of this.targetsCache) g.hitWingmen(z.x, z.y, z.r * 0.85);

    if (this.attack === null) {
      this.jawTarget = 0;
      this.rest -= dt;
      if (this.rest <= 0) {
        const list = SCHEDULE[this.phase];
        this.attack = list[this.attackIdx++ % list.length];
        this.attackT = 0; this.sub = 0; this.shotT = 0;
        if (this.attack === 'beam') { this.beam.warn = 1.6; g.audio.charge(1.6); }
      }
      return;
    }
    this.attackT += dt;
    const speedUp = this.aggression * (1 + this.phase * 0.25);
    switch (this.attack) {
      case 'bloom': {
        this.jawTarget = 1;
        this.shotT -= dt;
        if (this.attackT > 0.5 && this.shotT <= 0 && this.sub < 4 + this.phase) {
          this.shotT = 0.6 / speedUp;
          socketWorld(this.model, 'core', tmp);
          const n = 9 + this.phase * 2;
          const off = this.sub * 0.31;
          for (let i = 0; i < n; i++) {
            const a = off + (i / n) * Math.PI * 2;
            g.shots.add({ team: 'enemy', kind: 'orb', x: tmp.x, y: tmp.y, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, r: 0.3, dmg: 1, life: 6 });
          }
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.3, 3.5, this.tint, 3, Shape.Flare);
          g.rings.push({ x: tmp.x, y: tmp.y, t: 0, dur: 0.4, size: 3, color: this.tint.getHex() });
          g.audio.scatter();
          this.sub++;
        }
        if (this.sub >= 4 + this.phase && this.shotT < -0.6) this.endAttack();
        break;
      }
      case 'volley': {
        this.jawTarget = 0.15;
        this.shotT -= dt;
        if (this.shotT <= 0 && this.sub < 12) {
          this.shotT = (this.sub % 4 === 3 ? 0.55 : 0.14) / speedUp;
          socketWorld(this.model, `vent_${this.sub % 4}`, tmp);
          const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
          g.shots.add({ team: 'enemy', kind: 'needle', x: tmp.x, y: tmp.y, vx: dx / d * 11, vy: dy / d * 11, r: 0.28, dmg: 1, life: 5 });
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.15, 1.4, 0xff9040, 3, Shape.Flare);
          g.audio.hit();
          this.sub++;
        }
        if (this.sub >= 12 && this.shotT <= 0) this.endAttack();
        break;
      }
      case 'beam': {
        this.jawTarget = 1;
        socketWorld(this.model, 'mouth', tmp);
        if (this.beam.warn > 0) {
          this.beam.warn -= dt;
          this.beam.y = tmp.y;
          if (this.beam.warn <= 0) { this.beam.fire = 1.0; g.audio.beam(); g.stage.addShake(0.5); }
        } else if (this.beam.fire > 0) {
          this.beam.fire -= dt;
          if (p.alive && Math.abs(p.y - this.beam.y) < 1.0 && p.x < tmp.x) p.damage(1);
          for (const w of [...g.wingmen]) if (Math.abs(w.y - this.beam.y) < 1.0 && w.x < tmp.x) g.hitWingmen(w.x, w.y, 0.1);
          if (this.beam.fire <= 0) this.endAttack();
        }
        break;
      }
      case 'minions': {
        this.jawTarget = 0.3;
        this.shotT -= dt;
        if (this.shotT <= 0 && this.sub < 4) {
          this.shotT = 0.35;
          socketWorld(this.model, 'tail', tmp);
          g.enemies.spawn('swarm', tmp.x, tmp.y, { baseY: tmp.y - 2 - this.sub * 1.5, amp: 2.2, freq: 1.8, phase: this.sub });
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.3, 2.5, this.tint, 2.5, Shape.Flare);
          this.sub++;
        }
        if (this.sub >= 4 && this.shotT <= 0) this.endAttack();
        break;
      }
    }
  }

  private endAttack() {
    this.attack = null;
    this.rest = (1.6 - this.phase * 0.3) / this.aggression;
  }

  private dying(dt: number) {
    const g = this.g;
    this.y += Math.sin(this.stateT * 40) * 0.02;
    this.flash = 0.5 + Math.random() * 0.5;
    if (Math.random() < dt * 9) {
      const z = ZONES[Math.floor(Math.random() * ZONES.length)];
      const x = this.x + z[0] * S + (Math.random() - 0.5) * z[2] * 2, y = this.y + z[1] * S + (Math.random() - 0.5) * z[2] * 2;
      g.particles.explosion(x, y, 0.7 + Math.random() * 0.6, this.tint.getHex(), 0xffc070);
      g.audio.explode(false);
      g.stage.addShake(0.3);
    }
    if (this.stateT > 2.4) {
      // the final blast
      socketWorld(this.model, 'core', tmp);
      g.particles.explosion(tmp.x, tmp.y, 3.2, this.tint.getHex(), 0xffe0b0);
      for (let i = 0; i < 3; i++) g.rings.push({ x: tmp.x, y: tmp.y, t: -i * 0.12, dur: 0.9, size: 16 + i * 8, color: i ? this.tint.getHex() : 0xffffff });
      g.flash(0.9, 0xffffff);
      g.stage.addShake(1.2);
      g.audio.explode(true);
      // throw every detachable part
      const parts: THREE.Object3D[] = [];
      this.model.root.traverse((o) => { if (/^(crest_|tailspine_|plate_|claw_|jaw_|fang_|venthood_)/.test(o.name) && o.parent && !/^fang_|^tailspine_/.test(o.name)) parts.push(o); });
      for (const o of parts) {
        o.getWorldPosition(tmp2);
        const dx = tmp2.x - tmp.x, dy = tmp2.y - tmp.y, d = Math.hypot(dx, dy) || 1;
        this.fling(o, dx / d * (6 + Math.random() * 8), dy / d * (6 + Math.random() * 8));
      }
      for (let i = 0; i < DROPS - this.dropsDone + 1; i++) {
        const a = Math.random() * Math.PI * 2;
        g.tokens.spawn(tmp.x, tmp.y, Math.cos(a) * 5 - 3, Math.sin(a) * 5);
      }
      this.model.root.visible = false;
      this.state = 'dead';
      g.addScore(5000, tmp.x, tmp.y);
      g.onBossDefeated();
    }
  }

  private pose(dt: number) {
    const g = this.g, m = this.model, r = m.root;
    this.jaw += (this.jawTarget - this.jaw) * (1 - Math.exp(-dt * 6));
    r.position.set(this.x, this.y, 0);
    r.rotation.set(0.12, 0.22 + Math.sin(this.t * 0.5) * 0.05, Math.sin(this.t * 0.7) * 0.04);
    const ju = m.node('jaw_upper'), jl = m.node('jaw_lower');
    if (ju) ju.rotation.z = -0.42 * this.jaw;
    if (jl) jl.rotation.z = 0.38 * this.jaw;
    const ring = m.node('core_ring');
    if (ring) ring.rotation.z += dt * (0.6 + this.jaw * 2.5 + (this.state === 'dying' ? 6 : 0));
    const tail = m.node('tail');
    if (tail) tail.rotation.z = Math.sin(this.t * 0.8) * 0.09;
    const cl = m.node('claw_L'), cr = m.node('claw_R');
    if (cl) cl.rotation.z = Math.sin(this.t * 1.3) * 0.2;
    if (cr) cr.rotation.z = Math.sin(this.t * 1.3 + 1.4) * 0.2;
    m.flash(this.flash * 0.8);
    const pulse = 3.5 + Math.sin(this.t * 5) * 1.2 + this.jaw * 2.5 + this.flash * 4;
    for (const mat of m.mats.get('core') ?? []) (mat as THREE.MeshBasicMaterial).color.copy(this.tint).multiplyScalar(pulse);

    // core glow + beam visuals
    const s = g.sprites;
    socketWorld(m, 'core', tmp);
    s.push(tmp.x, tmp.y, tmp.z + 0.5, 2.4 + this.jaw * 1.6, 2.4 + this.jaw * 1.6, 0, this.tint.r * 0.9, this.tint.g * 0.9, this.tint.b * 0.9, 0.5 + this.jaw * 0.3, Shape.Orb);
    if (this.beam.warn > 0 || this.beam.fire > 0) {
      socketWorld(m, 'mouth', tmp);
      const len = tmp.x + PLAY.halfW + 4;
      const cx = tmp.x - len / 2;
      if (this.beam.warn > 0) {
        // telegraph: thin flickering line + charging orb
        const a = 0.35 + 0.35 * Math.sin(this.t * 30);
        s.push(cx, this.beam.y, 0.5, len, 0.12, 0, 3, 0.4, 0.6, a, Shape.Bolt);
        const k = 1 - this.beam.warn / 1.6;
        s.push(tmp.x, tmp.y, 0.6, 1 + k * 3, 1 + k * 3, 0, this.tint.r * 3, this.tint.g * 3, this.tint.b * 3, 1, Shape.Orb);
        if (Math.random() < 0.6) {
          const a2 = Math.random() * 6.28;
          g.particles.emit(tmp.x + Math.cos(a2) * 3, tmp.y + Math.sin(a2) * 3, 0.5, -Math.cos(a2) * 8, -Math.sin(a2) * 8, 0.35, 0.3, this.tint, 3, Shape.Spark, { stretch: 0.08, drag: 0 });
        }
      } else {
        const w = 1.9 * Math.min(1, this.beam.fire * 4) * (0.9 + Math.random() * 0.2);
        s.push(cx, this.beam.y, 0.5, len, w * 1.8, 0, this.tint.r * 2, this.tint.g * 2, this.tint.b * 2, 0.8, Shape.Bolt);
        s.push(cx, this.beam.y, 0.55, len, w * 0.6, 0, 4, 3.5, 4, 1, Shape.Bolt);
        g.particles.burst(-PLAY.halfW + Math.random() * 3, this.beam.y, this.tint.getHex(), 1, 6, 0.3, 0.3);
      }
    }
    // damaged: smoke and fire leak from the hull as health drops
    const dmg = 1 - this.hp / this.maxHp;
    if (this.state === 'fight' && Math.random() < dt * dmg * 14) {
      const z = ZONES[1 + Math.floor(Math.random() * (ZONES.length - 1))];
      const x = this.x + z[0] * S + (Math.random() - 0.5) * z[2], y = this.y + z[1] * S + (Math.random() - 0.5) * z[2];
      g.particles.emit(x, y, 0.8, -2 - Math.random() * 2, 1 + Math.random(), 0.8, 0.5, 0xff8a30, 2.4, Shape.Orb, { grow: 1.2, drag: 1 });
    }
  }

  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
      d.vx -= 2 * dt;
      d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      if (d.t > 1.4) d.obj.scale.multiplyScalar(Math.exp(-dt * 3));
      if (Math.random() < dt * 20) {
        d.obj.getWorldPosition(tmp);
        this.g.particles.emit(tmp.x, tmp.y, tmp.z, 0, 0, 0.5, 0.4, 0xff9040, 2, Shape.Orb, { grow: 0.6 });
      }
      if (d.t > 3) { d.obj.removeFromParent(); this.debris.splice(i, 1); }
    }
  }

  reset() {
    this.state = 'off';
    this.model.root.visible = false;
    for (const d of this.debris) d.obj.removeFromParent();
    this.debris = [];
  }
}
