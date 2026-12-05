import * as THREE from 'three';
import { Stage } from '../render/Stage';
import { Backdrop } from '../render/Backdrop';
import { Sprites, Shape } from '../fx/Sprites';
import { Particles } from '../fx/Particles';
import { Audio } from '../core/Audio';
import { Input } from '../core/Input';
import { Hud } from '../ui/Hud';
import { Player } from './Player';
import { Trail } from './Trail';
import { Field } from './Field';
import { Shots, Shot } from './Shots';
import { Enemies } from './Enemies';
import { WordWeapons } from './WordWeapons';
import { Boss } from './Boss';
import { Tokens } from './Tokens';
import { Director } from './Director';
import { WordPlanner } from './WordPlanner';
import { SECTORS } from '../data/sectors';
import { RewardDef } from '../data/rewards';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { plasmaTime } from '../render/Materials';

/** Anything a player shot can hit. `group` stops chain lightning re-hitting one boss. */
export interface Target { x: number; y: number; r: number; group?: object; hit(dmg: number, hx: number, hy: number): void }

export interface Ring { x: number; y: number; t: number; dur: number; size: number; color: number }

const tmp = new THREE.Vector3();
const tc = new THREE.Color();

/**
 * Owns every system and runs them in a fixed order at a fixed 60 Hz step.
 * Systems talk to each other only through this object.
 */
export class Game {
  sprites: Sprites;
  particles: Particles;
  backdrop: Backdrop;
  player: Player;
  trail: Trail;
  field: Field;
  shots: Shots;
  enemies: Enemies;
  weapons: WordWeapons;
  boss: Boss;
  tokens: Tokens;
  director: Director;
  planner = new WordPlanner();
  rings: Ring[] = [];

  time = 0;
  score = 0;
  multiplier = 1;
  multiplierT = 0;
  loop = 0;
  sectorIndex = 0;
  paused = false;
  private slowT = 0;
  private slowK = 1;
  private flashV = 0;
  private wingman: { model: ModelInstance; t: number; x: number; y: number; fireT: number } | null = null;
  private targetCache: Target[] = [];

  constructor(public stage: Stage, public audio: Audio, public input: Input, public hud: Hud) {
    this.sprites = new Sprites(stage.scene);
    this.particles = new Particles(this.sprites);
    this.backdrop = new Backdrop(stage, this.sprites);
    this.player = new Player(this);
    this.trail = new Trail(this);
    this.field = new Field(this);
    this.shots = new Shots(this);
    this.enemies = new Enemies(this);
    this.weapons = new WordWeapons(this);
    this.boss = new Boss(this);
    this.tokens = new Tokens(this);
    this.director = new Director(this);
    this.field.onMissed = (slot) => this.director.missedGroup(slot);
    this.applySector(SECTORS[0], 'A');
  }

  get sector() { return SECTORS[this.sectorIndex]; }
  get sectorNumber() { return this.loop * SECTORS.length + this.sectorIndex + 1; }

  private applySector(s: typeof SECTORS[number], slot: 'A' | 'B') {
    this.backdrop.setSector(s, slot);
    this.enemies.setSectorTint(s.enemyTint);
    this.stage.setEnvironmentFrom(this.backdrop.skyTexture(s.nebula));
  }

  start() {
    this.hud.setLives(this.player.lives, this.player.health, this.player.maxHealth);
    this.director.start();
  }

  // ------------------------------------------------------------ the frame
  update(rawDt: number) {
    if (this.input.hit('Escape') || this.input.hit('KeyP')) this.togglePause();
    if (this.input.hit('KeyM')) this.audio.toggleMute();
    if (this.director.phase === 'gameover' && this.input.hit('Space')) this.director.continueGame();
    if (this.paused) return;

    if (this.slowT > 0) this.slowT -= rawDt;
    const dt = rawDt * (this.slowT > 0 ? this.slowK : 1);
    this.time += dt;
    plasmaTime.value = this.time;
    this.input.poll();

    this.targetCache = this.buildTargets();
    this.boss.targetsCache = this.targetCache.filter((t) => t.group === this.boss);

    this.director.update(dt);
    this.backdrop.update(dt);
    this.player.update(dt);
    this.trail.update(dt);
    this.field.update(dt);
    this.enemies.update(dt);
    this.boss.update(dt);
    this.weapons.update(dt);
    this.shots.update(dt);
    this.tokens.update(dt);
    this.updateWingman(dt);
    this.particles.update(dt);
    this.drawRings(dt);

    this.multiplierT = Math.max(0, this.multiplierT - dt);
    if (this.multiplierT <= 0) this.multiplier = 1;
    this.flashV = Math.max(0, this.flashV - dt * 2.5);
    this.stage.grade.uniforms.uFlash.value = this.flashV;

    this.hud.update(this, dt);
  }

  render(dt: number) {
    this.sprites.flush();
    this.stage.render(dt, this.time);
  }

  togglePause() {
    if (this.director.phase === 'gameover') return;
    this.paused = !this.paused;
    this.hud.pause(this.paused);
  }

  // ------------------------------------------------------------ combat
  private buildTargets(): Target[] {
    const out: Target[] = [];
    for (const e of this.enemies.list) {
      if (!e.alive || e.x > 18.5) continue;
      out.push({ x: e.x, y: e.y, r: e.r, group: e, hit: (d, hx, hy) => this.enemies.damage(e, d, hx, hy) });
    }
    out.push(...this.boss.targets());
    return out;
  }

  targets() { return this.targetCache.filter((t) => t.group !== undefined && ((t.group as any).alive !== false)); }

  /** Test a player shot against everything. Returns true if the shot is spent. */
  hitTargets(s: Shot): boolean {
    for (const t of this.targetCache) {
      if ((t.group as any)?.alive === false) continue;
      if (Math.hypot(t.x - s.x, t.y - s.y) > t.r + s.r) continue;
      if (s.pierce !== undefined) {
        if (s.hitSet!.has(t.group ?? t)) continue;
        s.hitSet!.add(t.group ?? t);
        t.hit(s.dmg, s.x, s.y);
        if (s.hitSet!.size > s.pierce) return true;
        continue;
      }
      if (s.kind === 'bubble') return true;   // detonates in Shots
      t.hit(s.dmg, s.x, s.y);
      return true;
    }
    return false;
  }

  addScore(n: number, x: number, y: number, quiet = false) {
    const v = Math.round(n * this.multiplier);
    this.score += v;
    if (!quiet) this.hud.floatText(x, y, `+${v}`, 'score');
  }

  flash(a: number, color: number) {
    this.flashV = Math.max(this.flashV, a);
    (this.stage.grade.uniforms.uFlashColor.value as THREE.Color).setHex(color);
  }

  slowmo(k: number, seconds: number) { this.slowK = k; this.slowT = seconds; }

  private drawRings(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t < 0) continue;
      const k = r.t / r.dur;
      if (k >= 1) { this.rings.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - k, 3);
      tc.setHex(r.color);
      const a = (1 - k) * (1 - k);
      this.sprites.push(r.x, r.y, 0.6, r.size * e, r.size * e, 0, tc.r * 3, tc.g * 3, tc.b * 3, a, Shape.Ring);
    }
  }

  // ------------------------------------------------------------ events
  onLetterAttached(slot: number) { this.director.letterAttached(slot); }
  onBossDefeated() { this.director.bossDefeated(); }
  gameOver() { this.director.gameOver(); }

  applyReward(r: RewardDef, word: string) {
    const p = this.player;
    switch (r.kind) {
      case 'heal': p.health = Math.min(p.maxHealth, p.health + (r.amount ?? 1)); break;
      case 'shield': p.shield = r.seconds ?? 8; break;
      case 'overcharge': p.overcharge = r.seconds ?? 8; break;
      case 'multiplier': this.multiplier = r.amount ?? 2; this.multiplierT = r.seconds ?? 15; break;
      case 'life': p.lives++; break;
      case 'wingman': this.spawnWingman(r.seconds ?? 15); break;
    }
    this.audio.reward();
    this.hud.rewardCallout(p.x, p.y + 1.6, word, r.label, r.color);
  }

  private spawnWingman(seconds: number) {
    if (this.wingman) { this.wingman.t = seconds; return; }
    const model = instance('player');
    model.root.scale.setScalar(0.45);
    this.stage.scene.add(model.root);
    this.wingman = { model, t: seconds, x: this.player.x - 4, y: this.player.y + 3, fireT: 0 };
    for (const m of model.mats.get('seam_cyan') ?? []) (m as THREE.MeshBasicMaterial).color.setRGB(3, 1.8, 5);
  }

  private updateWingman(dt: number) {
    const w = this.wingman;
    if (!w) return;
    w.t -= dt;
    const p = this.player;
    const tx = p.x + 1.2, ty = p.y + (p.y > 4 ? -2.6 : 2.6);
    w.x += (tx - w.x) * (1 - Math.exp(-dt * 4));
    w.y += (ty - w.y) * (1 - Math.exp(-dt * 4));
    const r = w.model.root;
    r.position.set(w.x, w.y, 0.5);
    r.rotation.set(0.4, 0, Math.sin(this.time * 2) * 0.05);
    r.visible = w.t > 2 || Math.floor(this.time * 10) % 2 === 0;
    w.fireT -= dt;
    if (w.fireT <= 0 && this.director.controlEnabled && this.input.fire) {
      w.fireT = 0.18;
      socketWorld(w.model, 'gun', tmp);
      this.shots.add({ team: 'player', kind: 'basic', x: tmp.x, y: tmp.y, vx: 40, vy: 0, r: 0.3, dmg: 1 });
    }
    for (const side of ['engine_L', 'engine_R']) {
      socketWorld(w.model, side, tmp);
      this.sprites.push(tmp.x - 0.4, tmp.y, tmp.z, 0.9, 0.22, 0, 2.2, 1.4, 4, 0.9, Shape.Bolt);
    }
    if (w.t <= 0) {
      this.particles.burst(w.x, w.y, 0xc6a2ff, 16, 8);
      this.stage.scene.remove(w.model.root);
      this.wingman = null;
    }
  }

  // ------------------------------------------------------------ cycle transitions
  /** Mid-warp: load the next sector's look into the second sky slot. */
  nextSector() {
    this.sectorIndex++;
    if (this.sectorIndex >= SECTORS.length) { this.sectorIndex = 0; this.loop++; }
    this.applySector(this.sector, 'B');
  }

  /** End of warp: the new sky becomes slot A again. */
  finishSectorSwap() {
    this.backdrop.setSector(this.sector, 'A');
    this.backdrop.setSkyMix(0);
  }

  /** Clear the field for a fresh word cycle (keeps score, lives, sector). */
  resetCycle() {
    this.trail.clear();
    this.field.clear();
    this.enemies.clear();
    this.shots.list = [];
    this.tokens.clear();
    this.boss.reset();
    this.hud.bossBar(false);
    this.hud.setWeapon(null);
    this.hud.setWord(['', '', ''], 0);
  }
}
