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
 * The word is TOWED: it swings round to the side opposite the way the ship
 * moves and stays there when the ship stops. Fly forward and it trails behind;
 * back up and it swings in front; climb and it hangs below; dive and it floats
 * above. So the player can park the letters in front, above or below the ship
 * to widen their field of fire. The word itself always stays a horizontal,
 * left-to-right row, so it reads correctly wherever it is (a vertical b-u-d
 * reads top-down as "dub").
 *
 * The bubbles sit almost touching (pitch = 2.15 r): a word being blended
 * should look contiguous (lesson carried over from Bubble CVC).
 */
export const BUBBLE_R = 0.95;
const PITCH = BUBBLE_R * 2.15;
const FIRST_GAP = 2.55;                        // ship centre -> nearest bubble when the word is behind/in front
/** The word's centre sits on an ellipse round the ship: wide sideways (a whole word fits beside it), shallower above/below. */
const RX = FIRST_GAP + PITCH, RY = 2.3;
/** How quickly the word swings round (per second, at full speed). Lower = heavier drag. */
const SWING = 3.2;
/** Below this ship speed (units/s) the word holds where it is. */
const MOVE_MIN = 2.5;
const SHIP_SPEED = 13;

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
  /** Where the word sits round the ship (radians; PI = behind, 0 = in front, +PI/2 = above). */
  private angle = Math.PI;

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
    if (!waiting) this.swing(dt);
    // The word is always a left-to-right row (slot 0 leftmost), centred on its anchor.
    const a = this.anchor();
    const targets = [0, 1, 2].map((i) => (waiting ? { x: this.pos[i].x - 0.6 * dt, y: this.pos[i].y } : { x: a.x + (i - 1) * PITCH, y: a.y }));
    for (let i = 0; i < 3; i++) {
      const tp = targets[i];
      const tx = tp.x;
      const ty = tp.y + Math.sin(g.time * 1.6 + i * 0.9) * 0.08;
      const pos = this.pos[i], vel = this.vel[i];
      // well-damped spring with a little give, so the word feels towed
      const k = 120, c = 21;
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

  /** Swing the word towards the side opposite the ship's motion; hold it when the ship is still. */
  private swing(dt: number) {
    const p = this.g.player;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp < MOVE_MIN) return;
    const want = Math.atan2(-p.vy, -p.vx);
    let d = want - this.angle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.angle += d * (1 - Math.exp(-dt * SWING * Math.min(1, sp / SHIP_SPEED)));
  }

  /** Centre of the word: on the ellipse round the ship, kept on screen. */
  private anchor() {
    const p = this.g.player, g = this.g;
    const hw = g.stage.halfSizeAt(0).hw;
    const half = PITCH + BUBBLE_R;
    let x = p.x + Math.cos(this.angle) * RX, y = p.y + Math.sin(this.angle) * RY;
    x = Math.min(hw - half, Math.max(-hw + half, x));
    return { x, y };
  }

  /** Put the word back behind the ship (new run / respawn). */
  resetPath() { this.angle = Math.PI; }

  /** The camera moved through the world beyond the normal scroll: carry the letters with it. */
  shift(_dx: number, dy: number) {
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
