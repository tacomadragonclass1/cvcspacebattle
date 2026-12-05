import * as THREE from 'three';
import type { Game } from './Game';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { Shape } from '../fx/Sprites';

/** Play-area limits for the ship. Left limit keeps the 3 trailing letters on screen. */
export const SHIP_BOUNDS = { minX: -8.2, maxX: 13.5, minY: -7.8, maxY: 7.8 };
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
  shield = 0;       // seconds of shield reward (visible bubble)
  overcharge = 0;
  alive = true;
  respawnT = 0;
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

  reset() {
    this.x = -5; this.y = 0; this.vx = this.vy = 0;
    this.health = this.maxHealth; this.alive = true; this.invuln = 2;
    this.model.root.visible = true;
    for (const h of this.history) { h.x = this.x; h.y = this.y; }
    this.g.trail?.resetPath();
  }

  damage(n = 1) {
    if (!this.alive || this.invuln > 0 || this.shield > 0 || this.g.director.safe) return;
    this.health -= n;
    this.invuln = 1.6;
    this.g.audio.hurt();
    this.g.stage.addShake(0.6);
    this.g.flash(0.25, 0xff3355);
    this.g.particles.burst(this.x, this.y, 0xff6655, 24, 12);
    if (this.health <= 0) this.die();
  }

  private die() {
    this.alive = false;
    this.lives--;
    this.model.root.visible = false;
    this.g.particles.explosion(this.x, this.y, 1.4, 0x5fd6ff);
    this.g.audio.explode(true);
    this.g.stage.addShake(1.0);
    this.respawnT = 2.2;
    if (this.lives < 0) this.g.gameOver();
  }

  update(dt: number) {
    const g = this.g;
    this.invuln = Math.max(0, this.invuln - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.overcharge = Math.max(0, this.overcharge - dt);
    if (!this.alive) {
      if (this.lives >= 0 && (this.respawnT -= dt) <= 0) this.reset();
      return;
    }
    const inp = g.input;
    const control = g.director.controlEnabled;
    const tx = control ? inp.moveX * SPEED : 0, ty = control ? inp.moveY * SPEED : 0;
    // Snappy but not twitchy: fast acceleration, quick stop.
    const k = 1 - Math.exp(-dt * 14);
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;
    this.x = THREE.MathUtils.clamp(this.x + this.vx * dt, SHIP_BOUNDS.minX, SHIP_BOUNDS.maxX);
    this.y = THREE.MathUtils.clamp(this.y + this.vy * dt, SHIP_BOUNDS.minY, SHIP_BOUNDS.maxY);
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
    if (this.shield <= 0) return;
    const s = this.g.sprites;
    const fade = Math.min(1, this.shield / 1.2);
    const pulse = 0.85 + Math.sin(this.g.time * 9) * 0.15;
    const blink = this.shield < 1.5 ? (Math.floor(this.g.time * 10) % 2 ? 0.4 : 1) : 1;
    s.push(this.x, this.y, 0.8, 4.2, 4.2, this.g.time, 0.4 * pulse, 1.1 * pulse, 1.6 * pulse, fade * blink, Shape.Ring);
    s.push(this.x, this.y, 0.8, 4.0, 4.0, 0, 0.05, 0.18, 0.3, fade * blink, Shape.Orb);
  }
}
