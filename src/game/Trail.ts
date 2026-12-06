import * as THREE from 'three';
import type { Game } from './Game';
import { BubbleVisual, CONSONANT_TINT, VOWEL_TINT } from '../render/Bubble';
import { Shape } from '../fx/Sprites';
import { WEAPONS, WeaponId } from '../data/weapons';

/**
 * The three letter bubbles that trail the ship and spell the word.
 *
 *   slot 0 — initial consonant — furthest behind (leftmost)
 *   slot 1 — vowel             — middle
 *   slot 2 — final consonant   — closest to the ship (rightmost)
 *
 * The bubbles ride the ship's actual flight PATH, Gradius-"option" style: climb
 * or dive and they stack vertically, spreading their fire across the screen.
 * The path also drifts slowly left with the scroll, so when the ship holds
 * still the chain relaxes back into a horizontal, left-to-right word.
 *
 * The bubbles sit almost touching (pitch = 2.15 r): a word being blended
 * should look contiguous (lesson carried over from Bubble CVC).
 */
export const BUBBLE_R = 0.95;
const PITCH = BUBBLE_R * 2.15;
const FIRST_GAP = 2.55;                        // ship centre -> final-consonant bubble
/** Arc length along the flight path from the ship to each slot. */
const ARC = [FIRST_GAP + PITCH * 2, FIRST_GAP + PITCH, FIRST_GAP];
/** How fast the path relaxes leftward (units/s) — the "settle back into a word" speed. */
const DRIFT = 2.2;
const PATH_STEP = 0.08;
/** Minimum left-to-right step between letters. A perfectly vertical stack of
 *  n-o-d reads top-down as "don"; a staircase keeps the word reading left to
 *  right while still spreading fire vertically. 0 = allow pure vertical stacks. */
const STAIR = BUBBLE_R * 1.15;

interface Incoming { v: BubbleVisual; slot: number; t: number; fx: number; fy: number }

export class Trail {
  slots: (BubbleVisual | null)[] = [null, null, null];
  pos = [0, 1, 2].map(() => new THREE.Vector2(-10, 0));
  private vel = [0, 1, 2].map(() => new THREE.Vector2());
  private incoming: Incoming[] = [];
  private leaving: { v: BubbleVisual; t: number; vx: number; vy: number }[] = [];
  weapon: WeaponId | null = null;
  energy = 0;
  /** Which slot the ghost marker invites the player to fill (-1 = none). */
  invite = -1;
  /** Short per-slot pulse (blending playback lights each letter as its sound plays). */
  pulse = [0, 0, 0];
  invalid = 0;
  /** Flight path, newest point first. */
  private path: { x: number; y: number }[] = [];

  constructor(private g: Game) {}

  get letters() { return this.slots.map((s) => s?.letter ?? ''); }
  get word() { return this.letters.join(''); }
  get full() { return this.slots.every((s) => s) && this.incoming.length === 0; }

  /** Fly a collected field bubble into its slot (magnetic arc, ~0.35 s). */
  attach(v: BubbleVisual, slot: number) {
    v.radius = BUBBLE_R;
    this.incoming.push({ v, slot, t: 0, fx: v.group.position.x, fy: v.group.position.y });
  }

  setWeapon(id: WeaponId | null) {
    this.weapon = id;
    const c = id ? new THREE.Color(WEAPONS[id].color) : null;
    this.slots.forEach((s, i) => {
      if (!s) return;
      if (c) s.setTint(c, 0.9);
      else s.setTint(i === 1 ? VOWEL_TINT : CONSONANT_TINT, 0.75);
    });
  }

  /** Release all letters: they drift off and pop one by one, in reading order. */
  release(stagger = 0.35) {
    this.slots.forEach((s, i) => {
      if (!s) return;
      this.leaving.push({ v: s, t: -i * stagger, vx: -1.5 + i * 0.3, vy: 1.2 - i * 0.6 });
      this.slots[i] = null;
    });
    this.weapon = null;
    this.energy = 0;
  }

  /** Not a word: the ENDING greys out and falls away; the onset and vowel stay (unarmed). */
  dropEnding() {
    const s = this.slots[2];
    if (!s) return;
    this.invalid = 1.2;
    this.leaving.push({ v: s, t: 0, vx: -0.6, vy: -2.4 });
    this.slots[2] = null;
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    // While the ship is dead or flying back in, the word waits where it is.
    const waiting = !p.alive || p.entering > 0;
    if (!waiting) this.trackPath(dt);
    // Targets from the flight path, then the READING-ORDER rule: the letters may
    // stack vertically, but slot 0 is never right of slot 1, nor 1 right of 2,
    // nor 2 ahead of the ship. (Flying backwards used to make the path run ahead
    // of the ship and the word read reversed: w-e became e-w.)
    const targets = [0, 1, 2].map((i) => (waiting ? { x: this.pos[i].x - 0.6 * dt, y: this.pos[i].y } : this.along(ARC[i])));
    if (!waiting) {
      targets[2].x = Math.min(targets[2].x, p.x - 1.6);
      targets[1].x = Math.min(targets[1].x, targets[2].x - STAIR);
      targets[0].x = Math.min(targets[0].x, targets[1].x - STAIR);
    }
    for (let i = 0; i < 3; i++) {
      const tp = targets[i];
      // ONE rule at all times (no special "reading" pose): the letters ride the path.
      const tx = tp.x;
      const ty = tp.y + Math.sin(g.time * 1.6 + i * 0.9) * 0.08;
      const pos = this.pos[i], vel = this.vel[i];
      // stiff, well-damped spring: tight on the path, still a little give
      const k = 220, c = 28;
      vel.x += ((tx - pos.x) * k - vel.x * c) * dt;
      vel.y += ((ty - pos.y) * k - vel.y * c) * dt;
      pos.x += vel.x * dt; pos.y += vel.y * dt;
      this.pulse[i] = Math.max(0, this.pulse[i] - dt * 2.5);
      const s = this.slots[i];
      if (s) {
        s.group.position.set(pos.x, pos.y, 0);
        s.group.scale.setScalar(1 + this.pulse[i] * 0.22);
        s.energy = this.energy + this.pulse[i] * 0.8;
        s.update(dt, g.time, g.sprites);
      }
    }
    this.energy += ((this.weapon ? 1 : 0) - this.energy) * (1 - Math.exp(-dt * 3));

    // ghost marker for the slot the player should fill next
    if (this.invite >= 0 && !this.slots[this.invite]) {
      const pos = this.pos[this.invite];
      const c = this.invite === 1 ? VOWEL_TINT : CONSONANT_TINT;
      const pulse = 0.55 + Math.sin(g.time * 5) * 0.25;
      g.sprites.push(pos.x, pos.y, 0, BUBBLE_R * 2.3, BUBBLE_R * 2.3, g.time * 0.5, c.r * pulse * 1.6, c.g * pulse * 1.6, c.b * pulse * 1.6, 0.9, Shape.Ring);
    }

    // magnetic arcs into slots
    for (let i = this.incoming.length - 1; i >= 0; i--) {
      const inc = this.incoming[i];
      inc.t += dt / 0.38;
      const t = Math.min(1, inc.t);
      const e = 1 - Math.pow(1 - t, 3);
      const target = this.pos[inc.slot];
      const lift = Math.sin(t * Math.PI) * 1.4;
      const x = inc.fx + (target.x - inc.fx) * e;
      const y = inc.fy + (target.y - inc.fy) * e + lift;
      inc.v.group.position.set(x, y, 0);
      inc.v.group.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.15);
      inc.v.update(dt, g.time, g.sprites);
      if (Math.random() < 0.5) g.particles.emit(x, y, 0.2, 0, 0, 0.3, 0.5, inc.v.tint, 1.2, Shape.Orb, { grow: -1 });
      if (t >= 1) {
        this.incoming.splice(i, 1);
        this.slots[inc.slot] = inc.v;
        inc.v.flash = 1;
        this.pulse[inc.slot] = 1;
        g.rings.push({ x: target.x, y: target.y, t: 0, dur: 0.5, size: 4.5, color: inc.v.tint.getHex() });
        g.particles.burst(target.x, target.y, inc.v.tint.getHex(), 18, 9, 0.22, 0.5);
        g.audio.phoneme(inc.v.letter);
        g.onLetterAttached(inc.slot);
      }
    }

    // released bubbles: drift, then pop
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i];
      l.t += dt;
      const gp = l.v.group.position;
      if (l.t < 0) { l.v.update(dt, g.time, g.sprites); continue; }
      gp.x += l.vx * dt; gp.y += l.vy * dt;
      if (this.invalid > 0) l.v.setTint(new THREE.Color(0.45, 0.45, 0.5), 0.9);
      if (l.t > 0.35) {
        if (l.v.pop === 0) {
          g.audio.pop();
          g.particles.burst(gp.x, gp.y, l.v.tint.getHex(), 14, 7, 0.2, 0.45);
        }
        l.v.pop = Math.min(1, l.v.pop + dt * 2.2);
      }
      l.v.update(dt, g.time, g.sprites);
      if (l.v.pop >= 1) {
        g.stage.scene.remove(l.v.group);
        l.v.dispose();
        this.leaving.splice(i, 1);
      }
    }
    this.invalid = Math.max(0, this.invalid - dt);
  }

  private trackPath(dt: number) {
    const p = this.g.player;
    if (!this.path.length) this.resetPath();
    const path = this.path;
    for (const q of path) q.x -= DRIFT * dt;
    const head = path[0];
    if (Math.hypot(p.x - head.x, p.y - head.y) > PATH_STEP) path.unshift({ x: p.x, y: p.y });
    if (path.length > 300) path.length = 300;
  }

  /** Point at arc length `d` behind the ship along its path (extends straight left past the end). */
  private along(d: number) {
    const p = this.g.player;
    let px = p.x, py = p.y;
    for (const q of this.path) {
      const seg = Math.hypot(q.x - px, q.y - py);
      if (seg >= d) { const t = d / seg; return { x: px + (q.x - px) * t, y: py + (q.y - py) * t }; }
      d -= seg; px = q.x; py = q.y;
    }
    return { x: px - d, y: py };
  }

  resetPath() {
    const p = this.g.player;
    this.path = [];
    for (let i = 1; i < 120; i++) this.path.push({ x: p.x - i * PATH_STEP, y: p.y });
  }

  /**
   * The camera moved through the world beyond the normal scroll. Vertically
   * (up/down a shaft) the flight path moves with the world, so the letters
   * hang below/above the ship like it climbed. Horizontally the path keeps its
   * own steady drift, so holding still always relaxes into a readable word.
   */
  shift(_dx: number, dy: number) {
    for (const q of this.path) q.y += dy;
    for (const v of this.pos) v.y += dy;
    for (const i of this.incoming) i.fy += dy;
    for (const l of this.leaving) l.v.group.position.y += dy;
  }

  /** Bubble world positions, for weapons that fire from the letters. */
  muzzles() { return this.slots.map((s, i) => (s ? this.pos[i] : null)); }

  clear() {
    for (const s of this.slots) if (s) { this.g.stage.scene.remove(s.group); s.dispose(); }
    for (const l of this.leaving) { this.g.stage.scene.remove(l.v.group); l.v.dispose(); }
    for (const i of this.incoming) { this.g.stage.scene.remove(i.v.group); i.v.dispose(); }
    this.slots = [null, null, null]; this.leaving = []; this.incoming = [];
    this.weapon = null; this.energy = 0;
  }
}
