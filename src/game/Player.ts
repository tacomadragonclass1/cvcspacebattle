import * as THREE from 'three';
import type { Game } from './Game';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { Shape } from '../fx/Sprites';

import { ARENA } from '../render/Stage';
const SCALE = 1.0;
const SPEED = 13;
const MAX_HEALTH = 5;
const ENGINE_BLUE = new THREE.Color(0.45, 0.8, 1.0);
const ENGINE_HOT = new THREE.Color(1.0, 0.55, 0.2);
const tmp = new THREE.Vector3();

export class Player {
  model: ModelInstance;
  x = -5; y = 0; vx = 0; vy = 0;
  /** Collision radius vs enemy fire — deliberately small and forgiving. */
  hitR = 0.42;
  /** Radius for collecting things — deliberately generous. */
  grabR = 1.25;
  health = MAX_HEALTH;
  maxHealth = MAX_HEALTH;
  lives = 3;
  invuln = 0;       // seconds of post-hit or shield invulnerability
  shield = 0;       // seconds of spawn protection (visible bubble)
  /** Shield power-up: hits it will absorb. Kept until used or the ship is lost. */
  barrier = 0;
  /** Overcharge power-up (faster, stronger bolts). Kept until the ship is lost. */
  overcharge = 0;
  /** Missile tier from capsules: 0 none, 1 floor missiles, 2 floor + ceiling. Kept until the ship is lost. */
  missiles = 0;
  alive = true;
  respawnT = 0;
  /** >0 while a new ship is flying in from the left (no control, can't be hurt). */
  entering = 0;
  private kx = 0; private ky = 0;          // knockback impulse
  private alarmT = 0;
  /** Height the fly-in heads for (an open spot when we're in a cave). */
  private enterY = 0;
  private debris: { obj: THREE.Object3D; vx: number; vy: number; vz: number; spin: THREE.Vector3; t: number }[] = [];
  private fireT = 0;
  private bank = 0;
  /** Ship position history, for the snake-like trailing letters. */
  history: { x: number; y: number }[] = [];

  constructor(private g: Game) {
    this.model = instance('player');
    this.model.root.scale.setScalar(SCALE);
    g.stage.scene.add(this.model.root);
    for (let i = 0; i < 90; i++) this.history.push({ x: this.x, y: this.y });
  }

  get visible() { return this.model.root.visible; }

  /** Fresh start (new game / continue): ship in place, no fly-in. */
  reset() {
    this.x = -5; this.y = this.g.course?.openY(-5, 0, 1.4) ?? 0; this.vx = this.vy = 0; this.kx = this.ky = 0;
    this.health = this.maxHealth; this.alive = true; this.invuln = 0; this.entering = 0;
    this.shield = 2;
    this.model.root.visible = true;
    for (const h of this.history) { h.x = this.x; h.y = this.y; }
    this.g.trail?.resetPath();
  }

  /** A new ship after a death: flies in from the left edge inside a shield bubble. */
  private respawn() {
    this.x = this.leftEdge() - 3; this.y = 0; this.vx = this.vy = 0; this.kx = this.ky = 0;
    this.enterY = this.g.course.openY(-5, 0, 1.6) ?? 0;
    this.health = this.maxHealth; this.alive = true;
    this.entering = 1.0;
    this.shield = 3.2;                       // visible bubble = obviously safe
    this.model.root.visible = true;
    this.g.audio.respawn();
  }

  private leftEdge() { return -this.g.stage.halfSizeAt(0).hw; }

  /** Shove the ship away (boss body contact) instead of draining health repeatedly. */
  knockback(dx: number, dy: number) {
    const d = Math.hypot(dx, dy) || 1;
    this.kx = (dx / d) * 16; this.ky = (dy / d) * 16;
  }

  damage(n = 1) {
    if (!this.alive || this.entering > 0 || this.invuln > 0 || this.shield > 0 || this.g.director.safe) return;
    if (this.barrier > 0) {
      // the shield power-up takes the hit and breaks
      this.barrier--;
      this.invuln = 1.0;
      this.g.audio.hurt();
      this.g.stage.addShake(0.35);
      this.g.flash(0.18, 0x6fd8ff);
      this.g.rings.push({ x: this.x, y: this.y, t: 0, dur: 0.5, size: 6, color: 0x6fd8ff });
      this.g.particles.burst(this.x, this.y, 0x6fd8ff, 30, 12);
      return;
    }
    this.health -= n;
    this.invuln = 1.6;
    this.g.audio.hurt();
    this.g.stage.addShake(0.6);
    this.g.flash(0.25, 0xff3355);
    this.g.particles.burst(this.x, this.y, 0xff6655, 24, 12);
    if (this.health <= 0) this.die();
  }

  /**
   * Death has to READ as death (a quiet puff looked like the game crashing):
   * slow-motion, red flash, the ship breaks into tumbling pieces, every enemy
   * bullet pops, and a banner says how many ships are left.
   */
  private die() {
    const g = this.g;
    this.alive = false;
    this.lives--;
    // power-ups go down with the ship (wingmen fly on)
    this.overcharge = 0; this.barrier = 0; this.missiles = 0;
    g.multiplier = 1;
    this.model.root.visible = false;
    g.slowmo(0.3, 0.7);
    g.flash(0.55, 0xff2244);
    g.stage.addShake(1.2);
    g.particles.explosion(this.x, this.y, 1.8, 0x5fd6ff, 0xfff0d0);
    g.rings.push({ x: this.x, y: this.y, t: 0, dur: 0.7, size: 10, color: 0x9fe8ff });
    g.rings.push({ x: this.x, y: this.y, t: -0.1, dur: 0.8, size: 16, color: 0xff6688 });
    g.audio.shipLost();
    this.breakApart();
    // pop every enemy bullet so the next ship doesn't fly into crossfire
    for (const s of g.shots.list) if (s.team === 'enemy') g.particles.burst(s.x, s.y, 0xff7ad0, 4, 5, 0.15, 0.3);
    g.shots.clearEnemy();
    this.respawnT = 2.6;
    if (this.lives < 0) { g.gameOver(); return; }
    g.hud.banner('SHIP LOST', this.lives === 0 ? 'LAST SHIP!' : `${this.lives} SHIP${this.lives === 1 ? '' : 'S'} LEFT`, 2.3, true);
  }

  /** Throw copies of the ship's parts outward, spinning and burning. */
  private breakApart() {
    const scene = this.g.stage.scene;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    this.model.root.updateWorldMatrix(true, true);
    this.model.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || !/^(wing|nacelle|canopy|fin|canard|spine|armour|collar)/.test(o.name)) return;
      const c = (o as THREE.Mesh).clone();
      o.matrixWorld.decompose(pos, quat, scl);
      c.position.copy(pos); c.quaternion.copy(quat); c.scale.copy(scl);
      scene.add(c);
      const dx = pos.x - this.x, dy = pos.y - this.y;
      const a = Math.atan2(dy || Math.random() - 0.5, dx || Math.random() - 0.5);
      const sp = 5 + Math.random() * 7;
      this.debris.push({ obj: c, vx: Math.cos(a) * sp - 2, vy: Math.sin(a) * sp, vz: (Math.random() - 0.3) * 6, t: 0,
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(10) });
    });
  }

  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      const k = Math.exp(-dt * 0.8);
      d.vx *= k; d.vy *= k;
      d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
      d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      if (Math.random() < dt * 25) {
        const p = d.obj.position;
        this.g.particles.emit(p.x, p.y, p.z, -1, 0.5, 0.5, 0.35, d.t < 0.6 ? 0xffb050 : 0x8090a0, 1.8, Shape.Orb, { grow: 0.8 });
      }
      if (d.t > 1.6) d.obj.scale.multiplyScalar(Math.exp(-dt * 4));
      if (d.t > 2.6) { d.obj.removeFromParent(); this.debris.splice(i, 1); }
    }
  }

  update(dt: number) {
    const g = this.g;
    this.invuln = Math.max(0, this.invuln - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.updateDebris(dt);
    if (!this.alive) {
      if (this.lives >= 0 && (this.respawnT -= dt) <= 0) this.respawn();
      return;
    }
    if (this.entering > 0) {
      // fly in from the left edge, then hand control back
      this.entering = Math.max(0, this.entering - dt);
      const k = 1 - this.entering;
      const e = 1 - Math.pow(1 - k, 3);
      const x0 = this.leftEdge() - 3;
      this.x = x0 + (-5 - x0) * e;
      this.y += (this.enterY - this.y) * (1 - Math.exp(-dt * 5));
      this.model.root.position.set(this.x, this.y, 0);
      this.model.root.rotation.set(0.38, 0, 0);
      this.drawEngines(dt);
      this.drawShield();
      if (this.entering === 0) { for (const h of this.history) { h.x = this.x; h.y = this.y; } this.g.trail.resetPath(); }
      return;
    }
    // low-health warning: alarm, sparks and smoke from the hull
    if (this.health === 1) {
      if ((this.alarmT -= dt) <= 0) { this.alarmT = 1.1; g.audio.lowHealth(); }
      if (Math.random() < dt * 18) g.particles.emit(this.x - 0.6, this.y + 0.1, 0.5, -3, 1 + Math.random(), 0.7, 0.4, 0x707884, 1.0, Shape.Orb, { grow: 1 });
      if (Math.random() < dt * 8) g.particles.burst(this.x - 0.3, this.y, 0xffa040, 2, 5, 0.15, 0.3);
    }
    const inp = g.input;
    const control = g.director.controlEnabled;
    const tx = control ? inp.moveX * SPEED : 0, ty = control ? inp.moveY * SPEED : 0;
    // Snappy but not twitchy: fast acceleration, quick stop.
    const k = 1 - Math.exp(-dt * 14);
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;
    const kd = Math.exp(-dt * 6);
    this.kx *= kd; this.ky *= kd;
    // the whole screen width, right to the left edge; up/down includes the camera look range
    const hw = g.stage.halfSizeAt(0).hw, top = ARENA.halfH - 0.9;
    this.x = THREE.MathUtils.clamp(this.x + (this.vx + this.kx) * dt, -hw + 1.15, hw - 1.6);
    this.y = THREE.MathUtils.clamp(this.y + (this.vy + this.ky) * dt, -top, top);
    this.history.unshift(this.history.pop()!);
    this.history[0].x = this.x; this.history[0].y = this.y;

    // Pose: show the top a little (2.5D), bank into vertical moves, pitch the nose.
    this.bank += ((this.vy / SPEED) * 0.55 - this.bank) * (1 - Math.exp(-dt * 8));
    const r = this.model.root;
    r.position.set(this.x, this.y, 0);
    r.rotation.set(0.38 + this.bank, 0, this.bank * 0.35 + Math.sin(g.time * 1.7) * 0.02);
    r.visible = this.invuln > 0 && this.shield <= 0 ? Math.floor(g.time * 18) % 2 === 0 : true;

    // Basic weapon: automatic twin bolts from the nose.
    this.fireT -= dt;
    if (control && g.input.fire && this.fireT <= 0) {
      const rate = this.overcharge > 0 ? 0.08 : 0.14;
      this.fireT = rate;
      socketWorld(this.model, 'gun', tmp);
      for (const dy of [-0.16, 0.16]) {
        g.shots.add({ team: 'player', kind: 'basic', x: tmp.x, y: tmp.y + dy, vx: 42, vy: 0, r: 0.3, dmg: this.overcharge > 0 ? 1.5 : 1 });
      }
      g.particles.emit(tmp.x + 0.2, tmp.y, 0.5, 0, 0, 0.05, 0.6, 0x7fe8ff, 1.2, Shape.Flare);
      g.audio.shoot();
    }
    this.drawEngines(dt);
    this.drawShield();
  }

  private drawEngines(dt: number) {
    const g = this.g, s = g.sprites;
    const thrust = 1 + Math.max(0, this.vx / SPEED) * 0.8 - Math.max(0, -this.vx / SPEED) * 0.4;
    for (const side of ['engine_L', 'engine_R']) {
      socketWorld(this.model, side, tmp);
      const fl = 0.85 + Math.random() * 0.3;
      const len = 1.3 * thrust * fl;
      // Plume: tight blue sheath, short hot core, amber at the throat.
      s.push(tmp.x - len * 0.5, tmp.y, tmp.z, len, 0.26, 0, ENGINE_BLUE.r * 1.4, ENGINE_BLUE.g * 1.4, ENGINE_BLUE.b * 1.4, 0.8, Shape.Bolt);
      s.push(tmp.x - len * 0.2, tmp.y, tmp.z, len * 0.4, 0.12, 0, 1.6, 1.5, 1.4, 0.8, Shape.Bolt);
      s.push(tmp.x - 0.05, tmp.y, tmp.z, 0.36, 0.36, 0, ENGINE_HOT.r * 1.3, ENGINE_HOT.g * 1.3, ENGINE_HOT.b * 1.3, 0.7, Shape.Orb);
      if (Math.random() < dt * 40) {
        g.particles.emit(tmp.x - 0.3, tmp.y + (Math.random() - 0.5) * 0.15, tmp.z, -6 - Math.random() * 4, (Math.random() - 0.5) * 0.8,
          0.35, 0.22, 0x6fcbff, 2.2, Shape.Orb, { grow: -0.4, drag: 1 });
      }
    }
  }

  private drawShield() {
    const s = this.g.sprites;
    if (this.barrier > 0 && this.shield <= 0) {
      // shield power-up: a steady thin shell, one extra ring per stored hit
      const t = this.g.time;
      const flick = this.invuln > 0 ? 0.5 : 1;
      for (let i = 0; i < this.barrier; i++) {
        const r = 3.3 + i * 0.45;
        s.push(this.x, this.y, 0.8, r, r, t * (0.6 + i * 0.3) * (i % 2 ? -1 : 1), 0.25, 0.75, 1.1, 0.55 * flick, Shape.Ring);
      }
      s.push(this.x, this.y, 0.8, 3.2, 3.2, 0, 0.03, 0.1, 0.18, 0.8 * flick, Shape.Orb);
    }
    if (this.shield <= 0) return;
    const fade = Math.min(1, this.shield / 1.2);
    const pulse = 0.85 + Math.sin(this.g.time * 9) * 0.15;
    const blink = this.shield < 1.5 ? (Math.floor(this.g.time * 10) % 2 ? 0.4 : 1) : 1;
    s.push(this.x, this.y, 0.8, 4.2, 4.2, this.g.time, 0.4 * pulse, 1.1 * pulse, 1.6 * pulse, fade * blink, Shape.Ring);
    s.push(this.x, this.y, 0.8, 4.0, 4.0, 0, 0.05, 0.18, 0.3, fade * blink, Shape.Orb);
  }
}
