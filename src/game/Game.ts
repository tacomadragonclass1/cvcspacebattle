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
import { Course } from './Course';
import { Missiles } from './Missiles';
import { Volcano } from './Volcano';
import { Worms } from './Worms';
import { SECTORS, EASY_START } from '../data/sectors';
import { RewardDef } from '../data/rewards';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { plasmaTime } from '../render/Materials';
import { ARENA, BOSS_LOOK, LOOK, VIEW, setLook } from '../render/Stage';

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
  course: Course;
  missiles: Missiles;
  volcano: Volcano;
  worms: Worms;
  planner = new WordPlanner();
  rings: Ring[] = [];

  time = 0;
  score = 0;
  multiplier = 1;
  multiplierT = 0;
  loop = 0;
  sectorIndex = 0;
  /** Where a full restart goes back to (honours the ?sector= testing flag). */
  private startSector = 0;
  paused = false;
  private slowT = 0;
  private slowK = 1;
  private flashV = 0;
  /** Wingmen: no health, no limit. Each stays until something hostile touches it. */
  wingmen: { model: ModelInstance; x: number; y: number; fireT: number; born: number }[] = [];
  private targetCache: Target[] = [];

  constructor(public stage: Stage, public audio: Audio, public input: Input, public hud: Hud) {
    this.sprites = new Sprites(stage.scene);
    stage.darkness.useSprites(this.sprites);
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
    this.course = new Course(this);
    this.missiles = new Missiles(this);
    this.volcano = new Volcano(this);
    this.worms = new Worms(this);
    this.field.onMissed = (slot) => this.director.missedGroup(slot);
    // dev: ?sector=2 starts in that sector (for testing its look)
    const sn = Number(new URLSearchParams(location.search).get('sector'));
    if (sn >= 1 && sn <= SECTORS.length) this.sectorIndex = sn - 1;
    this.startSector = this.sectorIndex;
    this.applySector(this.sector, 'A');
  }

  get sector() { return SECTORS[this.sectorIndex]; }
  get sectorNumber() { return this.loop * SECTORS.length + this.sectorIndex + 1; }
  /** Share of the normal bad-guy count that shows up right now (fewer in the first sectors). */
  get enemyDensity() { return this.sectorNumber <= EASY_START.sectors ? EASY_START.enemies : 1; }

  private applySector(s: typeof SECTORS[number], slot: 'A' | 'B') {
    this.backdrop.setSector(s, slot);
    this.enemies.setSectorTint(s.enemyTint);
    this.course.setStyle(s.cave);
    this.stage.setEnvironmentFrom(this.backdrop.skyTexture(s.nebula));
  }

  start() {
    this.hud.setLives(this.player.lives, this.player.health, this.player.maxHealth);
    this.director.start();
  }

  // ------------------------------------------------------------ the frame
  update(rawDt: number) {
    // Poll first: gamepad presses must register even while paused, and land in
    // the same frame (endFrame clears `pressed` after the last substep).
    this.input.poll();
    if (this.input.hit('KeyM')) this.audio.toggleMute();
    this.updateMenus(rawDt);
    if (this.paused) return;

    if (this.slowT > 0) this.slowT -= rawDt;
    const dt = rawDt * (this.slowT > 0 ? this.slowK : 1);
    this.time += dt;
    plasmaTime.value = this.time;

    this.targetCache = this.buildTargets();
    this.boss.targetsCache = this.targetCache.filter((t) => t.group === this.boss);

    this.director.update(dt);
    this.course.update(dt);
    this.backdrop.dustOn = this.course.rocky || this.stage.darkness.dark > 0.2 ? 0 : 1;
    this.backdrop.covered = this.course.walledIn;
    this.backdrop.update(dt, this.course.vx, this.course.vy);
    this.player.update(dt);
    this.course.collideShip();
    // the ship's height pushes the camera up/down by up to 20% of the screen
    // ...and in a boss fight the arena opens up, so the camera can travel much further
    const ph = this.director.phase;
    const wantLook = ph === 'warning' || ph === 'boss' ? BOSS_LOOK : LOOK;
    if (VIEW.look !== wantLook) setLook(VIEW.look + THREE.MathUtils.clamp(wantLook - VIEW.look, -4 * dt, 4 * dt));
    const look = THREE.MathUtils.clamp(this.player.y / (ARENA.halfH - 0.9), -1, 1) * VIEW.look;
    this.stage.look += (look - this.stage.look) * (1 - Math.exp(-dt * 3.5));
    this.trail.update(dt);
    this.field.update(dt);
    this.volcano.update(dt);
    this.worms.update(dt);
    this.enemies.update(dt);
    this.boss.update(dt);
    this.weapons.update(dt);
    this.missiles.update(dt);
    this.shots.update(dt);
    this.tokens.update(dt);
    this.updateWingmen(dt);
    this.particles.update(dt);
    this.drawRings(dt);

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
    this.menuSel = 0;
    this.hud.pause(this.paused, 0);
  }

  // ------------------------------------------------------------ menus
  /** Highlighted entry of whichever menu is open (pause: Resume/Restart, game over: Continue/Restart). */
  private menuSel = 0;
  /** The game-over menu ignores presses for a moment, so a button mashed while dying can't skip it. */
  private overArmT = 0;

  /** Called by the Director when the last life is lost. */
  openGameOverMenu() {
    this.menuSel = 0;
    this.overArmT = 0.8;
    this.hud.gameOver(true, 0);
  }

  private updateMenus(dt: number) {
    const inp = this.input;
    if (this.director.phase === 'gameover') {
      this.overArmT -= dt;
      if (this.menuNav('over') || this.overArmT > 0) return;
      if (inp.any('Space', 'Enter', 'GamepadA', 'GamepadStart', 'GamepadBack', 'GamepadSystem')) {
        if (this.menuSel === 0) this.director.continueGame(); else this.restart();
      }
      return;
    }
    if (!this.paused) {
      if (inp.any('Escape', 'KeyP', 'GamepadStart', 'GamepadBack', 'GamepadSystem')) this.togglePause();
      return;
    }
    if (inp.any('Escape', 'KeyP', 'GamepadStart', 'GamepadBack', 'GamepadSystem', 'GamepadB')) { this.togglePause(); return; }
    if (this.menuNav('pause')) return;
    if (inp.any('Space', 'Enter', 'GamepadA')) {
      if (this.menuSel === 0) this.togglePause(); else this.restart();
    }
  }

  /** Up/down through a two-entry menu (wraps). True if the highlight moved. */
  private menuNav(which: 'pause' | 'over') {
    const up = this.input.any('ArrowUp', 'KeyW', 'GamepadUp');
    const down = this.input.any('ArrowDown', 'KeyS', 'GamepadDown');
    if (up === down) return false;
    this.menuSel = (this.menuSel + 1) % 2;
    this.hud.menuSelect(which, this.menuSel);
    return true;
  }

  // ------------------------------------------------------------ combat
  private buildTargets(): Target[] {
    const out: Target[] = [];
    for (const e of this.enemies.list) {
      if (!e.alive || e.x > 18.5) continue;
      out.push({ x: e.x, y: e.y, r: e.r, group: e, hit: (d, hx, hy) => this.enemies.damage(e, d, hx, hy) });
    }
    this.worms.targets(out);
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
      this.sprites.push(r.x, r.y, 0.6, r.size * e, r.size * e, 0, tc.r * 1.8, tc.g * 1.8, tc.b * 1.8, a, Shape.Ring);
    }
  }

  /**
   * The camera moved through the world other than by the normal scroll (up a
   * shaft, holding at a fork...): move everything in play by (dx, dy) so it
   * keeps its place in the world.
   */
  shiftWorld(dx: number, dy: number) {
    this.enemies.shift(dx, dy);
    this.field.shift(dx, dy);
    this.tokens.shift(dx, dy);
    for (const s of this.shots.list) { s.x += dx; s.y += dy; }
    this.particles.shift(dx, dy);
    for (const r of this.rings) { r.x += dx; r.y += dy; }
    this.trail.shift(dx, dy);
    this.missiles.shift(dx, dy);
  }

  // ------------------------------------------------------------ events
  onLetterAttached(slot: number) { this.director.letterAttached(slot); }
  onBossDefeated() { this.director.bossDefeated(); }
  gameOver() { this.director.gameOver(); }

  applyReward(r: RewardDef, word: string) {
    const p = this.player;
    switch (r.kind) {
      case 'heal': p.health = Math.min(p.maxHealth, p.health + (r.amount ?? 1)); break;
      case 'shield': p.barrier = Math.min(3, p.barrier + (r.amount ?? 1)); break;
      case 'overcharge': p.overcharge = 1; break;
      case 'multiplier': this.multiplier = Math.min(5, this.multiplier + (r.amount ?? 1)); break;
      case 'life': p.lives++; break;
      case 'wingman': this.spawnWingman(); break;
    }
    this.audio.reward();
    this.hud.rewardCallout(p.x, p.y + 1.6, word, r.label, r.color);
  }

  private spawnWingman() {
    const model = instance('player');
    model.root.scale.setScalar(0.45);
    this.stage.scene.add(model.root);
    for (const m of model.mats.get('seam_cyan') ?? []) (m as THREE.MeshBasicMaterial).color.setRGB(3, 1.8, 5);
    this.wingmen.push({ model, x: this.player.x - 4, y: this.player.y, fireT: 0, born: this.time });
  }

  /** Formation slot i: alternate above/below the ship, each pair a step further back and out (a V). */
  private wingSlot(i: number) {
    const rank = Math.floor(i / 2), side = i % 2 === 0 ? 1 : -1;
    return { x: 0.9 - rank * 1.5, y: side * (2.4 + rank * 1.6) };
  }

  /** Something hostile at (x, y) with radius r: any wingman it touches is destroyed. Returns true on a hit. */
  hitWingmen(x: number, y: number, r: number): boolean {
    for (let i = 0; i < this.wingmen.length; i++) {
      const w = this.wingmen[i];
      if (this.time - w.born < 1) continue;                // brief grace while it forms up
      if (Math.hypot(w.x - x, w.y - y) > r + 0.45) continue;
      this.particles.explosion(w.x, w.y, 0.7, 0xc6a2ff, 0xfff0d0);
      this.rings.push({ x: w.x, y: w.y, t: 0, dur: 0.45, size: 4, color: 0xc6a2ff });
      this.audio.explode(false);
      this.stage.addShake(0.25);
      this.stage.scene.remove(w.model.root);
      this.wingmen.splice(i, 1);
      return true;
    }
    return false;
  }

  clearWingmen() {
    for (const w of this.wingmen) this.stage.scene.remove(w.model.root);
    this.wingmen = [];
  }

  private updateWingmen(dt: number) {
    const p = this.player;
    const lim = ARENA.halfH - 0.8;
    this.wingmen.forEach((w, i) => {
      const o = this.wingSlot(i);
      const tx = p.x + o.x, ty = THREE.MathUtils.clamp(p.y + o.y, -lim, lim);
      w.x += (tx - w.x) * (1 - Math.exp(-dt * 4));
      w.y += (ty - w.y) * (1 - Math.exp(-dt * 4));
      const r = w.model.root;
      r.position.set(w.x, w.y, 0.5);
      r.rotation.set(0.4, 0, Math.sin(this.time * 2 + i) * 0.05);
      r.visible = this.time - w.born > 1 || Math.floor(this.time * 10) % 2 === 0;
      w.fireT -= dt;
      if (w.fireT <= 0 && this.director.controlEnabled && this.input.fire && p.alive) {
        w.fireT = 0.3;
        socketWorld(w.model, 'gun', tmp);
        this.shots.add({ team: 'player', kind: 'basic', x: tmp.x, y: tmp.y, vx: 40, vy: 0, r: 0.3, dmg: 1 });
      }
      for (const side of ['engine_L', 'engine_R']) {
        socketWorld(w.model, side, tmp);
        this.sprites.push(tmp.x - 0.4, tmp.y, tmp.z, 0.9, 0.22, 0, 2.2, 1.4, 4, 0.9, Shape.Bolt);
      }
    });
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

  /** Pad Menu at game over: a brand-new run. Score, multiplier, loop and sector all go
   *  back to the start; keyboard Space still only continues (keeps score and sector). */
  restart() {
    this.paused = false;
    this.hud.pause(false);
    this.score = 0;
    this.multiplier = 1;
    this.multiplierT = 0;
    this.loop = 0;
    this.sectorIndex = this.startSector;
    this.applySector(this.sector, 'A');
    this.backdrop.setSkyMix(0);
    this.director.continueGame();
  }

  /** Clear the field for a fresh word cycle (keeps score, lives, sector). */
  resetCycle() {
    this.course.reset();
    this.trail.clear();
    this.field.clear();
    this.enemies.clear();
    this.worms.clear();
    this.shots.list = [];
    this.missiles.clear();
    this.tokens.clear();
    this.boss.reset();
    this.hud.bossBar(false);
    this.hud.setWeapon(null);
    this.hud.setWord(['', '', ''], 0);
  }
}
