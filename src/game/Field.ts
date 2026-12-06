import type { Game } from './Game';
import { BubbleVisual, CONSONANT_TINT, VOWEL_TINT } from '../render/Bubble';
import { BUBBLE_R } from './Trail';
import { PLAY } from '../render/Stage';
import { SCROLL } from './Course';

/**
 * Letter bubbles floating in the play field, waiting to be flown through.
 * A "group" is one choice: a lone initial consonant, or 2–3 vowels, or 3 finals.
 * Collect one and the rest of its group pops away.
 */
interface Pickup { v: BubbleVisual; x: number; y: number; baseY: number; t: number; slot: number; group: number; dying: number }

const MAGNET_R = 3.4;

export class Field {
  list: Pickup[] = [];
  private groupId = 0;
  /** Fired when a whole group drifted off-screen uncollected. */
  onMissed: ((slot: number) => void) | null = null;

  constructor(private g: Game) {}

  get active() { return this.list.some((p) => p.dying < 0); }

  /** Returns false if there's no room right now (inside a cave wall): try again shortly. */
  spawnGroup(letters: string[], slot: number): boolean {
    const n = letters.length;
    const span = n === 1 ? 0 : n === 2 ? 7 : 11;
    const centre = n === 1 ? (Math.random() * 2 - 1) * 4 : (Math.random() - 0.5) * 1.5;
    const c = this.g.course;
    const spots: { x: number; y: number }[] = [];
    if (c.rocky) {
      // in a cave: string the choices along the tunnel, one behind the other
      for (let i = 0; i < n; i++) {
        const x = PLAY.halfW + 2.5 + i * 3.6;
        const y = c.openY(x, centre, BUBBLE_R * 1.5);
        if (y === null) return false;
        spots.push({ x, y });
      }
    } else {
      letters.forEach((_, i) => spots.push({
        x: PLAY.halfW + 2.5 + (i % 2) * 1.2,
        y: n === 1 ? centre : centre - span / 2 + (span * i) / (n - 1),
      }));
    }
    const gid = ++this.groupId;
    letters.forEach((ch, i) => {
      const v = new BubbleVisual(ch, BUBBLE_R * 1.08, slot === 1 ? VOWEL_TINT : CONSONANT_TINT);
      const { x, y } = spots[i];
      v.group.position.set(x, y, 0);
      this.g.stage.scene.add(v.group);
      this.list.push({ v, x, y, baseY: y, t: Math.random() * 6, slot, group: gid, dying: -1 });
    });
    return true;
  }

  shift(dx: number, dy: number) { for (const b of this.list) { b.x += dx; b.baseY += dy; b.y += dy; } }

  update(dt: number) {
    const g = this.g, p = g.player;
    const groups = new Map<number, boolean>();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.t += dt;
      if (b.dying >= 0) {
        b.dying += dt;
        b.v.pop = Math.min(1, b.dying * 2.2);
        b.x -= 3 * dt;
        b.v.group.position.set(b.x, b.y, 0);
        b.v.update(dt, g.time, g.sprites);
        if (b.v.pop >= 1) { g.stage.scene.remove(b.v.group); b.v.dispose(); this.list.splice(i, 1); }
        continue;
      }
      // drift left with a gentle bob; slow down a little once on screen so it can be reached
      // in caves the letters sit still in the tunnel (move with the rock)
      b.x -= (g.course.rocky ? SCROLL : b.x > PLAY.halfW - 3 ? 4.5 : 2.6) * dt;
      b.y = b.baseY + Math.sin(b.t * 1.3) * 0.45;
      // magnet assist: a near miss still counts
      const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy);
      if (p.alive && d < MAGNET_R) {
        const pull = (1 - d / MAGNET_R) * 9 * dt;
        b.x += dx * pull; b.baseY += dy * pull;
      }
      b.v.group.position.set(b.x, b.y, 0);
      b.v.update(dt, g.time, g.sprites);
      if (p.alive && g.director.controlEnabled && d < p.grabR + BUBBLE_R * 0.85) {
        this.collect(b);
        continue;
      }
      groups.set(b.group, (groups.get(b.group) ?? false) || b.x > -PLAY.halfW - 2);
    }
    for (const [gid, onScreen] of groups) {
      if (!onScreen) {
        const slot = this.list.find((b) => b.group === gid)!.slot;
        for (const b of this.list) if (b.group === gid) { g.stage.scene.remove(b.v.group); b.v.dispose(); }
        this.list = this.list.filter((b) => b.group !== gid);
        this.onMissed?.(slot);
      }
    }
  }

  private collect(b: Pickup) {
    const g = this.g;
    g.audio.collect();
    g.particles.burst(b.x, b.y, b.v.tint.getHex(), 22, 10, 0.25, 0.5);
    this.list.splice(this.list.indexOf(b), 1);
    // the rest of this choice pops away
    for (const o of this.list) if (o.group === b.group && o.dying < 0) o.dying = 0;
    g.trail.attach(b.v, b.slot);
  }

  clear() {
    for (const b of this.list) { this.g.stage.scene.remove(b.v.group); b.v.dispose(); }
    this.list = [];
  }
}
