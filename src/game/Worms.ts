import * as THREE from 'three';
import type { Game, Target } from './Game';
import { instance, ModelInstance } from '../render/Models';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';

/**
 * Sandworms (molten caves). The rock cracks and shakes for a moment, then a worm
 * bursts out, crosses the tunnel (or arcs out and dives back into the same wall)
 * and is gone. The whole body follows one curve, laid down in WORLD units, so it
 * needs no shifting when the camera moves.
 */
const SEGS = 14, GAP = 1.12;       // from tools/blender/ember.py
const SCALE = 0.8, SPEED = 9, TELL = 1.5;
/** How far into the rock the body is still drawn; beyond that it is packed away. */
const SUNK = 3.2;

interface Worm {
  model: ModelInstance;
  alive: boolean;
  hp: number; flash: number;
  /** Curve samples (world), evenly STEP apart; the first is where it breaks out, the last where it goes in. */
  pts: { x: number; y: number }[]; len: number;
  /** Seconds since it started coming, and how far along the curve the head is. */
  t: number; s: number; landed: boolean;
  /** Segments out of the rock this frame (play units). */
  out: { x: number; y: number }[];
}
const STEP = 0.25;
const X = new THREE.Vector3(), Q = new THREE.Vector3(), inv = new THREE.Matrix4();

export class Worms {
  list: Worm[] = [];
  private pool: ModelInstance[] = [];
  private wait = 4;

  constructor(private g: Game) {}

  clear() { for (const w of this.list) this.release(w); this.list = []; this.wait = 4; }

  private release(w: Worm) { w.alive = false; w.model.root.removeFromParent(); this.pool.push(w.model); }

  update(dt: number) {
    const g = this.g, c = g.course;
    // never while a letter is being chosen, nor in a shaft or a dead end
    this.wait -= dt;       // runs on while a letter is being chosen, so one is due soon after
    if (g.sector.cave.molten && c.mode === 'cave' && c.rocky && !c.quiet && !c.holding && !g.field.active && g.director.enemiesMayFire) {
      if (this.wait <= 0 && this.list.length < 1) this.wait = this.launch() ? (8 + Math.random() * 4) / g.enemyDensity : 0.4;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      this.step(w, dt);
      if (!w.alive) this.list.splice(i, 1);
    }
  }

  targets(out: Target[]) {
    for (const w of this.list) for (const o of w.out) {
      if (o.x < 18) out.push({ x: o.x, y: o.y, r: 0.85 * SCALE, group: w, hit: (d, hx, hy) => this.damage(w, d, hx, hy) });
    }
  }

  private damage(w: Worm, d: number, hx: number, hy: number) {
    if (!w.alive) return;
    const g = this.g;
    w.hp -= d; w.flash = Math.min(0.6, w.flash + 0.2);
    g.particles.burst(hx, hy, 0xffa040, 5, 9, 0.22, 0.35);
    g.audio.hit();
    if (w.hp > 0) return;
    w.out.forEach((o, i) => { if (i % 2 === 0) g.particles.explosion(o.x, o.y, 0.8, 0xff7a20, 0xffd080); });
    const h = w.out[0] ?? { x: hx, y: hy };
    g.rings.push({ x: h.x, y: h.y, t: 0, dur: 0.5, size: 6, color: 0xffa040 });
    g.audio.explode(true); g.stage.addShake(0.5);
    g.addScore(400, h.x, h.y);
    this.release(w);
  }

  /** From an open point, straight up or down to the rock face; null unless there is real depth of rock behind it. */
  private wall(x: number, y: number, dir: number) {
    const c = this.g.course;
    for (let i = 0; i < 90; i++, y += dir * 0.2) {
      if (c.solidW(x, y) > 0) return c.solidW(x, y + dir * 1.6) > 0.8 && c.solidW(x, y + dir * 3) > 0.8 ? y : null;
    }
    return null;
  }

  private launch(): boolean {
    const g = this.g, c = g.course;
    for (let tries = 0; tries < 8; tries++) {
      const px = PLAY.halfW - 2 - Math.random() * 1.5, dir = Math.random() < 0.5 ? 1 : -1;
      const over = Math.random() < 0.6;                                  // leap back into the same wall?
      const qx = px + (over ? -(6 + Math.random() * 2) : -5 + Math.random() * 6);
      const ya = c.openY(px, 0, 1.8), yb = c.openY(qx, ya ?? 0, 1.8);
      if (ya === null || yb === null) continue;
      const ax = px + c.cx, bx = qx + c.cx;
      const a = this.wall(ax, ya + c.cy, dir), b = this.wall(bx, yb + c.cy, over ? dir : -dir), far = this.wall(ax, ya + c.cy, -dir);
      if (a === null || b === null || far === null) continue;
      const gap = Math.abs(a - far);
      if (gap < 4.5 || Math.max(Math.abs(a - c.cy), Math.abs(b - c.cy)) > ARENA.halfH) continue;     // it has to be SEEN breaking out
      const k = over ? Math.min(9, gap * 0.85) : gap * 0.42, d2 = over ? dir : -dir, bend = over ? -0.8 : (Math.random() < 0.5 ? -1 : 1) * Math.min(5, gap * 0.4);
      const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(ax, a, 0), new THREE.Vector3(ax + bend, a - dir * k, 0),
        new THREE.Vector3(bx - bend, b - d2 * k, 0), new THREE.Vector3(bx, b, 0));
      const len = curve.getLength(), n = Math.max(4, Math.round(len / STEP));
      const pts = curve.getSpacedPoints(n).map((q) => ({ x: q.x, y: q.y }));
      if (pts.some((q, i) => i > n * 0.12 && i < n * 0.88 && c.solidW(q.x, q.y) > -0.2)) continue;
      const model = this.pool.pop() ?? instance('ember_worm');
      model.root.scale.setScalar(SCALE);
      model.root.traverse((o) => { o.frustumCulled = false; });
      model.root.visible = false;
      g.stage.scene.add(model.root);
      this.list.push({ model, alive: true, hp: 16 + g.loop * 6, flash: 0, pts, len, t: 0, s: 0, landed: false, out: [] });
      g.audio.rumble(TELL);
      return true;
    }
    return false;
  }

  /** Where the curve is at distance s, and which way it runs; straight on into the rock past both ends. */
  private at(w: Worm, s: number) {
    const n = w.pts.length - 1, u = THREE.MathUtils.clamp(s / w.len, 0, 1) * n, i = Math.min(n - 1, Math.floor(u)), f = u - i;
    const p = w.pts[i], q = w.pts[i + 1], over = s < 0 ? s : s > w.len ? s - w.len : 0;
    const a = Math.atan2(q.y - p.y, q.x - p.x);
    return { x: p.x + (q.x - p.x) * f + Math.cos(a) * over, y: p.y + (q.y - p.y) * f + Math.sin(a) * over, a, sunk: Math.abs(over) };
  }

  /** Rock dust and sparks where the worm goes through. */
  private dust(x: number, y: number, n: number, v: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, k = v * (0.4 + Math.random());
      if (i % 3) this.g.particles.emit(x + Math.cos(a), y + Math.sin(a) * 0.5, 1.4, Math.cos(a) * k, Math.sin(a) * k, 0.8, 0.7, 0x7a4426, 0.5, Shape.Orb, { grow: 1.6, drag: 2 });
      else this.g.particles.emit(x, y, 1.6, Math.cos(a) * k * 1.8, Math.sin(a) * k * 1.8, 0.5, 0.2, 0xff8a30, 2, Shape.Spark, { stretch: 0.06, drag: 1 });
    }
  }

  private step(w: Worm, dt: number) {
    const g = this.g, c = g.course, p = g.player;
    const was = w.t; w.t += dt;
    w.flash = Math.max(0, w.flash - dt * 5);
    const A = w.pts[0], B = w.pts[w.pts.length - 1];
    const ax = A.x - c.cx, ay = A.y - c.cy, bx = B.x - c.cx, by = B.y - c.cy;
    w.out.length = 0;
    if (w.t < TELL) {
      // the warning: light in the crack, dust, a tremble
      const k = w.t / TELL;
      g.sprites.push(ax, ay, 1.6, 2 + k * 3, 2 + k * 3, 0, 2.2, 0.7, 0.12, 0.15 + k * 0.45, Shape.Orb);
      if (Math.random() < dt * (12 + k * 40)) this.dust(ax, ay, 2, 2 + k * 2);
      if (Math.random() < 0.25) g.stage.addShake(0.03);
      return;
    }
    if (was < TELL) { w.model.root.visible = true; g.audio.wormBurst(); g.stage.addShake(0.4); this.dust(ax, ay, 34, 5); g.rings.push({ x: ax, y: ay, t: 0, dur: 0.45, size: 4.5, color: 0xffa040 }); }
    w.s = (w.t - TELL) * SPEED - SUNK * 0.5;
    if (!w.landed && w.s >= w.len) { w.landed = true; this.dust(bx, by, 26, 4); g.audio.explode(false); g.stage.addShake(0.3); }
    const tail = w.s - (SEGS - 1) * GAP * SCALE;
    if (tail < 0 && w.s > 0 && Math.random() < dt * 14) this.dust(ax, ay, 2, 2);
    if (w.landed && tail < w.len && Math.random() < dt * 14) this.dust(bx, by, 2, 2);
    if (tail > w.len + 2) { this.release(w); return; }

    const r = w.model.root;
    r.position.set(0, 0, 0); r.rotation.set(0, 0, 0);
    r.updateMatrixWorld(true);
    for (let i = 0; i < SEGS; i++) {
      const b = w.model.node(`seg_${i}`);
      if (!b) continue;
      const q = this.at(w, w.s - i * GAP * SCALE);
      // it writhes across its path, less where the rock holds it
      const sw = w.t * 5 - i * 0.62, free = Math.min(1, Math.max(0, Math.min(w.s - i * GAP * SCALE, w.len - w.s + i * GAP * SCALE)) / 3), wave = Math.sin(sw) * 0.32 * free;
      const x = q.x - c.cx - Math.sin(q.a) * wave, y = q.y - c.cy + Math.cos(q.a) * wave;
      inv.copy(b.parent!.matrixWorld).invert();
      b.position.copy(X.set(x, y, -0.9 * Math.min(1, q.sunk / 2)).applyMatrix4(inv));
      b.rotation.z = q.a + Math.PI - Math.cos(sw) * 0.2 * free;                          // the bones run from head to tail
      b.scale.setScalar(q.sunk > SUNK ? 0.001 : 1);
      if (q.sunk < 0.4) w.out.push({ x, y });
    }
    // beak: shut in the rock, gaping in the open
    const gape = THREE.MathUtils.smoothstep(w.s, 0, 2) * (1 - THREE.MathUtils.smoothstep(w.s, w.len - 2, w.len));
    for (let k = 0; k < 3; k++) {
      const n = w.model.node(`petal_${k}`);
      if (!n) continue;
      const q0 = (n.userData.rest ??= n.quaternion.clone()) as THREE.Quaternion, an = Math.PI / 2 + k * 2.0944;
      n.quaternion.copy(q0);
      n.rotateOnAxis(Q.set(0, Math.cos(an), Math.sin(an)), -0.15 - gape * 0.75);
    }
    w.model.flash(w.flash);
    for (const l of w.model.living) l.uFlare.value = 0.1 + gape * 0.25;

    for (const o of w.out) {
      const rad = 0.8 * SCALE;
      if (p.alive && Math.hypot(o.x - p.x, o.y - p.y) < rad + p.hitR) { p.damage(1); p.knockback(p.x - o.x - 0.3, p.y - o.y); break; }
    }
    for (const o of w.out) g.hitWingmen(o.x, o.y, 0.8 * SCALE);
  }
}
