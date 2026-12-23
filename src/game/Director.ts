import * as THREE from 'three';
import type { Game } from './Game';
import { pickWeaponFor, WEAPONS, WeaponId } from '../data/weapons';
import { SECTORS } from '../data/sectors';

/**
 * One cycle of the game, as a phase machine:
 *
 *   intro → initial → vowel → final → blend → [run] → [retry → blend] → warning → boss → victory → release → warp → (next sector) intro
 *
 * The final sound is a real choice: one ending is always a decoy. Pick it and
 * the ending falls off — onset and vowel stay, but no weapon. "retry" is the
 * second chance, in the open space before the boss: one real ending, one decoy.
 *
 * The letter phases fly through the sector's caves. "run" is the rest of the
 * cave after the word is built: same enemies, now with the word weapon.
 *
 * Enemies keep coming during the letter phases, so building the word happens
 * INSIDE the shooter, not in a pause between rounds.
 */
export type Phase = 'intro' | 'initial' | 'vowel' | 'final' | 'blend' | 'run' | 'retry' | 'warning' | 'boss' | 'victory' | 'release' | 'warp' | 'gameover';

export class Director {
  phase: Phase = 'intro';
  t = 0;
  private waveT: number[] = [];
  private rockT = 6;
  private groupT = 0;
  private needGroup = false;
  private blendDone = false;
  private lastWeapon: WeaponId | undefined;
  private c1 = ''; private v = '';
  /** The second chance at the ending has been offered this cycle. */
  private retried = false;
  word = '';

  constructor(private g: Game) {}

  get controlEnabled() { return this.phase !== 'gameover'; }
  get enemiesMayFire() { return this.phase !== 'blend' && this.phase !== 'victory' && this.phase !== 'release' && this.phase !== 'warp'; }
  /** Player cannot be hurt (story moments). */
  get safe() { return this.phase === 'victory' || this.phase === 'release' || this.phase === 'warp' || this.phase === 'intro'; }
  get letterPhase() { return this.phase === 'initial' || this.phase === 'vowel' || this.phase === 'final'; }

  private go(p: Phase) {
    this.phase = p;
    this.t = 0;
    const g = this.g;
    switch (p) {
      case 'intro':
        g.hud.banner(`SECTOR ${g.sectorNumber}`, g.sector.name, 2.6);
        this.waveT = g.sector.waves.map((w, i) => 3 + i * 2.5);
        g.audio.intensity = 0;
        break;
      case 'initial':
        this.retried = false;
        g.course.enterCave();
        this.c1 = g.planner.pickInitial();
        this.offer([this.c1], 0, 1.0);
        break;
      case 'vowel':
        this.offer(g.planner.vowelsFor(this.c1), 1, 1.4);
        break;
      case 'final':
        this.offer(g.planner.finalsFor(this.c1, this.v), 2, 1.4);
        break;
      case 'retry':
        this.retried = true;
        g.hud.banner('ONE MORE TRY', 'Pick the ending that makes a real word', 2.6);
        this.offer(g.planner.finalsFor(this.c1, this.v, 1), 2, 1.6);
        g.hud.setWord(g.trail.letters, 2);
        break;
      case 'blend':
        g.trail.invite = -1;
        this.blendDone = false;
        this.word = g.trail.word;
        if (g.planner.isWord(this.word)) g.planner.remember(this.word);
        if (!this.retried) g.course.requestExit();
        this.playBlend();
        break;
      case 'warning':
        g.hud.warning(2.6);
        if (g.sector.cave.molten) g.course.enterLair();      // the volcano closes in around the arena
        g.audio.warning();
        break;
      case 'boss':
        g.shots.clearEnemy();
        g.boss.start(g.sector.boss.kind, g.sector.boss.hp, g.sector.boss.tint, g.sector.boss.aggression);
        if (!g.boss.def.lightsOut) g.hud.bossBar(true, g.boss.name);   // that one shows itself when it's ready
        g.audio.intensity = g.boss.def.lightsOut ? 0 : 1;
        break;
      case 'victory':
        g.hud.bossBar(false);
        g.hud.banner('SECTOR CLEAR', `+5000`, 2.6);
        g.audio.intensity = 0.2;
        break;
      case 'release':
        g.trail.release(0.4);
        g.hud.setWeapon(null);
        break;
      case 'warp':
        g.audio.warp();
        break;
    }
  }

  private offer(letters: string[], slot: number, delay: number) {
    this.g.trail.invite = slot;
    this.pending = { letters, slot };
    this.groupT = delay;
    this.needGroup = true;
  }
  private pending: { letters: string[]; slot: number } = { letters: [], slot: 0 };

  start() { this.go('intro'); }

  /** Called by Game when a bubble lands in its slot. */
  letterAttached(slot: number) {
    const g = this.g;
    if (slot === 0 && this.phase === 'initial') { this.go('vowel'); }
    else if (slot === 1 && this.phase === 'vowel') { this.v = g.trail.letters[1]; this.go('final'); }
    else if (slot === 2 && (this.phase === 'final' || this.phase === 'retry')) { this.go('blend'); }
    g.hud.setWord(g.trail.letters, g.trail.invite);
  }

  /** Read the word aloud sound by sound, then once more quickly: c…a…t, cat. */
  private playBlend() {
    const g = this.g, letters = g.trail.letters;
    let at = 0.35;
    const schedule: [number, number][] = [];
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 3; i++) {
        const dur = g.audio.phoneme(letters[i], at);
        schedule.push([at, i]);
        at += pass === 0 ? dur + 0.28 : dur * 0.55;
      }
      at += 0.35;
    }
    // ...then the whole word in Amy's voice, all three letters lit together.
    const word = letters.join('');
    if (g.planner.isWord(word) && g.audio.hasWord(word)) {
      const d = g.audio.word(word, at);
      setTimeout(() => { g.trail.pulse[0] = g.trail.pulse[1] = g.trail.pulse[2] = 1; }, at * 1000);
      at += d + 0.15;
    }
    for (const [when, i] of schedule) setTimeout(() => { g.trail.pulse[i] = 1; }, when * 1000);
    this.blendLen = at + 0.2;
  }
  private blendLen = 3;

  missedGroup(slot: number) {
    // no penalty: just offer the same choice again
    if ((this.letterPhase || this.phase === 'retry') && this.g.trail.invite === slot) { this.groupT = 0.8; this.needGroup = true; }
  }

  bossDefeated() { this.go('victory'); }

  gameOver() { this.go('gameover'); this.g.openGameOverMenu(); }

  continueGame() {
    const g = this.g;
    g.hud.gameOver(false);
    g.player.lives = 3;
    g.player.reset();
    g.multiplier = 1;
    g.clearWingmen();
    g.resetCycle();
    this.go('intro');
  }

  update(dt: number) {
    const g = this.g;
    this.t += dt;
    if (this.phase === 'run') this.spawnWaves(dt);
    if (this.letterPhase || this.phase === 'retry') {
      if (this.letterPhase) this.spawnWaves(dt);   // the retry happens in calm, open space
      if (this.needGroup && (this.groupT -= dt) <= 0 && !g.field.active && !g.course.quiet) {
        if (g.field.spawnGroup(this.pending.letters, this.pending.slot)) {
          this.needGroup = false;
          g.hud.setWord(g.trail.letters, this.pending.slot);
        } else this.groupT = 0.4;     // no room at the screen edge (cave wall): try again shortly
      }
    }
    switch (this.phase) {
      case 'intro':
        if (this.t > 2.8) this.go('initial');
        break;
      case 'blend':
        if (!this.blendDone && this.t > this.blendLen) {
          this.blendDone = true;
          this.judge();
        }
        // the boss only comes once we're out of the caves
        if (this.t > this.blendLen + 2.2) this.go(g.course.clear ? this.afterCaves() : 'run');
        break;
      case 'run':
        if (g.course.clear) this.go(this.afterCaves());
        break;
      case 'warning':
        if (this.t > 2.8) this.go('boss');
        break;
      case 'victory':
        if (this.t > 3.2) this.go('release');
        break;
      case 'release':
        if (this.t > 2.4) this.go('warp');
        break;
      case 'warp': {
        const T = 4.2;
        const k = this.t / T;
        g.backdrop.warp = k < 0.3 ? THREE.MathUtils.smootherstep(k / 0.3, 0, 1) : k > 0.75 ? THREE.MathUtils.smootherstep((1 - k) / 0.25, 0, 1) : 1;
        g.stage.grade.uniforms.uWarp.value = g.backdrop.warp;
        if (k > 0.3 && k < 0.75) g.backdrop.setSkyMix(THREE.MathUtils.smootherstep((k - 0.3) / 0.45, 0, 1));
        if (!this.switched && k > 0.3) { this.switched = true; g.nextSector(); }
        if (this.t > T) {
          this.switched = false;
          g.backdrop.warp = 0; g.stage.grade.uniforms.uWarp.value = 0;
          g.finishSectorSwap();
          g.resetCycle();
          this.go('intro');
        }
        break;
      }
    }
  }
  private switched = false;

  /** Out of the caves: a second chance at the ending if the word didn't arm, else the boss. */
  private afterCaves(): Phase {
    return !this.g.trail.weapon && !this.retried && this.g.player.lives > 0 ? 'retry' : 'warning';
  }

  private judge() {
    const g = this.g;
    const word = this.word;
    if (g.planner.isWord(word)) {
      const id = pickWeaponFor(word, this.lastWeapon);
      this.lastWeapon = id;
      g.trail.setWeapon(id);
      g.audio.wordValid();
      g.hud.wordCallout(word, WEAPONS[id].label, WEAPONS[id].color);
      g.hud.setWeapon(WEAPONS[id].label, WEAPONS[id].color);
      for (const m of g.trail.muzzles()) if (m) {
        g.rings.push({ x: m.x, y: m.y, t: 0, dur: 0.6, size: 6, color: WEAPONS[id].color });
        g.particles.burst(m.x, m.y, WEAPONS[id].color, 26, 14, 0.3, 0.6);
      }
      g.flash(0.25, WEAPONS[id].color);
      g.stage.addShake(0.3);
      g.addScore(1000, g.player.x, g.player.y + 1.5);
    } else {
      g.audio.wordInvalid();
      g.hud.wordCallout(word, 'NOT A WORD', 0x9aa4c0, true);
      g.trail.dropEnding();
      g.trail.invite = -1;
      g.hud.setWord(g.trail.letters, -1);
      g.hud.setWeapon(null);
    }
  }

  private spawnWaves(dt: number) {
    const g = this.g;
    if (g.course.quiet) return;        // up/down a shaft: the shaft itself is the challenge
    const ws = g.sector.waves;
    for (let i = 0; i < ws.length; i++) {
      this.waveT[i] -= dt;
      if (this.waveT[i] <= 0) {
        // early sectors: waves come less often (same formations, ~30% fewer enemies overall)
        this.waveT[i] = ws[i].every / (1 + g.loop * 0.15) / g.enemyDensity;
        // fewer enemies while a letter choice is on screen, so collecting stays calm
        const n = g.field.active ? Math.max(1, Math.ceil(ws[i].count / 2)) : ws[i].count;
        g.enemies.wave(ws[i].kind, n);
      }
    }
    this.rockT -= dt;
    if (this.rockT <= 0) { this.rockT = 9 + Math.random() * 5; if (!g.course.rocky) g.enemies.wave('rock', 2); }
  }
}

export { SECTORS };
