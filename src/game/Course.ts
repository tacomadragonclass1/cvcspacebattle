import * as THREE from 'three';
import type { Game } from './Game';
import { PIECES, PieceDef, Seg, Box, CaveStyle } from '../data/caverns';
import { caveFlesh, caveRock, EMBER, ember, LIVING, living } from '../render/Materials';
import { instance, ModelInstance } from '../render/Models';
import type { Cone } from './Volcano';
import { Shape } from '../fx/Sprites';
import { ARENA, PLAY } from '../render/Stage';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The course: where the camera goes, and the cavern rock along the way.
 *
 * WORLD vs PLAY coordinates. Gameplay works in "play" units centred on the
 * screen (the ship, enemies, shots...). The course lives in "world" units and
 * owns the camera position (cx, cy) in the world: play = world - camera.
 *
 * The camera normally slides right at SCROLL units/s — the speed everything
 * on screen was already tuned for. Whenever the course moves the camera any
 * other way (up a shaft, holding still at a fork, boosting out of a cave), the
 * difference is applied to every object in play (Game.shiftWorld), so they
 * stay put in the world while the camera moves.
 *
 * Rock is a signed-distance field (positive = inside rock) built from the
 * pieces in data/caverns.ts. The same function drives collisions and the
 * meshes, so what you see is exactly what you hit.
 */
export const SCROLL = 3.4;
const BOOST = 2.3;                 // leaving a cave once the word is complete
const CH = 8;                      // chunk size, world units
const CELLS = 16;                  // cells per chunk side (0.5 units)
const Z_TOP = 2.4;                 // how far rock bulges toward the camera
const Z_BACK = -8;                 // depth of the cave walls / back wall

interface Piece {
  def: PieceDef; ox: number; oy: number; flip: number;
  zones: Box[]; carves: Seg[]; blobs: Seg[];
  x0: number; y0: number; x1: number; y1: number;
  rock: boolean; quiet: boolean;
  /** x range with a back wall (enclosed caves); it curves away into the dark at the ends. */
  bx0: number; bx1: number;
  pace?: { from: number; to: number; release: number; trap: Box; done: boolean; t: number; held: boolean; route: [number, number][] };
  limpets: { x: number; y: number; dx: number; dy: number; spawned: boolean; hidden: boolean }[];
  /** Missile power capsule (random, mid-cave). Position resolved to open space when it comes near. */
  capsule: { x: number; y: number; placed: boolean; taken: boolean; model: ModelInstance | null; t: number } | null;
  gems: { x: number; y: number; taken: boolean; t: number }[];
  /** Rail arc length where this piece's camera stretch starts/ends. */
  s0: number; s1: number;
  /** Out-of-focus rock silhouettes close to the camera (scenery only). */
  fg: THREE.Mesh[];
}

interface Chunk { mesh: THREE.Mesh | null; back: THREE.Mesh | null }

// ---- value noise (must match between collisions and meshes) -------------------
function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
const roughness = (x: number, y: number) => (vnoise(x * 0.42, y * 0.42) - 0.5) * 1.2 + (vnoise(x * 1.3 + 5, y * 1.3) - 0.5) * 0.4;

/** Distance from p to a tapered capsule, minus its radius (negative inside). */
function capsule(px: number, py: number, s: Seg) {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const L2 = dx * dx + dy * dy || 1e-6;
  const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / L2));
  const qx = s[0] + dx * t - px, qy = s[1] + dy * t - py;
  return Math.sqrt(qx * qx + qy * qy) - (s[4] + (s[5] - s[4]) * t);
}

/**
 * Stalactites and stalagmites along a piece's tunnels. They're real rock (part
 * of the same field), so they collide exactly as they look. Ceiling ones are
 * longer than floor ones; narrow passages, shafts and steep tunnels get none.
 * `soft` = blunt drooping lobes instead of points (the living sector).
 */
function spikesFor(def: PieceDef, soft = false): Seg[] {
  if (def.quiet || def.name === 'exit') return [];
  const out: Seg[] = [];
  for (const c of def.carves) {
    const [ax, ay, bx, by, ra, rb] = c;
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    if (L < 6 || Math.abs(dy) > Math.abs(dx) * 0.4 || Math.min(ra, rb) < 5) continue;
    for (let d = 2 + Math.random() * 3; d < L - 2; d += 3.2 + Math.random() * 3.6) {
      const t = d / L, x = ax + dx * t, cy = ay + dy * t, r = ra + (rb - ra) * t;
      const roll = Math.random();
      if (roll < 0.5) {                                 // hanging from the ceiling
        const len = (1.4 + Math.random() * 1.6) * (soft ? 0.7 : 1);
        out.push([x + (Math.random() - 0.5), cy + r + 1.6, x, cy + r - len, (soft ? 1.7 : 0.75) + Math.random() * 0.4, soft ? 0.7 : 0.1]);
      } else if (roll < 0.8) {                          // rising from the floor
        const len = (0.9 + Math.random() * 1.1) * (soft ? 0.7 : 1);
        out.push([x + (Math.random() - 0.5), cy - r - 1.6, x, cy - r + len, (soft ? 1.8 : 0.8) + Math.random() * 0.4, soft ? 0.75 : 0.14]);
      }
    }
  }
  return out;
}

/** A small cluster of jagged rock spikes (a few variants, reused). Points +Y; flipped for the ceiling. */
const fgVariants: THREE.BufferGeometry[] = [];
function fgGeometry() {
  if (fgVariants.length < 5) {
    const parts: THREE.BufferGeometry[] = [];
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const h = 3.5 + Math.random() * 3.5, r = 0.9 + Math.random() * 0.9;
      const g = new THREE.ConeGeometry(r, h, 7, 5, false);
      const pa = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pa.count; v++) {
        const x = pa.getX(v), y = pa.getY(v), z = pa.getZ(v);
        const j = 1 + (vnoise(x * 2.1 + i * 7, y * 1.3 + z * 2.1) - 0.5) * 0.7;
        pa.setXYZ(v, x * j, y, z * j);
      }
      g.translate((i - (n - 1) / 2) * 1.5 + (Math.random() - 0.5), h / 2 - 1.5 - Math.random() * 1.2, (Math.random() - 0.5) * 1.5);
      g.rotateZ((Math.random() - 0.5) * 0.35);
      parts.push(g.toNonIndexed());
    }
    const g = mergeGeometries(parts)!;
    g.computeVertexNormals();
    const cnt = g.getAttribute('position').count;
    g.setAttribute('aLip', new THREE.Float32BufferAttribute(new Float32Array(cnt), 1));
    g.setAttribute('aIn', new THREE.Float32BufferAttribute(new Float32Array(cnt).fill(0.35), 1));
    fgVariants.push(g);
    return g;
  }
  return fgVariants[Math.floor(Math.random() * fgVariants.length)];
}

/** Tube polyps for the living sector: shared geometry, one material for all of them. */
let polypGeo: THREE.BufferGeometry[] | null = null;
function polyps() {
  if (!polypGeo) {
    polypGeo = [];
    instance('living_polyps').root.traverse((o) => { if ((o as THREE.Mesh).isMesh) polypGeo!.push((o as THREE.Mesh).geometry); });
  }
  return polypGeo[Math.floor(Math.random() * polypGeo.length)];
}
/** Little volcanoes for the molten sector (the three shapes share one material). */
let coneGeo: THREE.BufferGeometry[] | null = null;
function coneShapes() {
  if (!coneGeo) {
    coneGeo = [];
    instance('ember_cone').root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { const q = (o as THREE.Mesh).geometry; q.computeBoundingBox(); coneGeo!.push(q); } });
  }
  return coneGeo[Math.floor(Math.random() * coneGeo.length)];
}
let coneMat: THREE.Material | null = null;
let farConeMat: THREE.Material | null = null;
let polypMat: THREE.Material | null = null;
let polypFgMat: THREE.Material | null = null;
let lairMat: THREE.Material | null = null;

export class Course {
  /** Camera position in the world. */
  cx = 0; cy = 0;
  /** Camera velocity this frame (world units/s), for the backdrop. */
  vx = SCROLL; vy = 0;
  private s = 0;
  private rail: { x: number; y: number; s: number }[] = [];
  private pieces: Piece[] = [];
  private chunks = new Map<string, Chunk>();
  mode: 'open' | 'cave' | 'exiting' = 'open';
  private style: CaveStyle | null = null;
  private plan: string[] = [];
  /** Cave pieces queued since the mouth, and whether the word is done (cave may end). */
  private caveAdded = 0;
  private exitWanted = false;
  private group = new THREE.Group();
  private mat: THREE.Material | null = null;
  private backMat: THREE.Material | null = null;
  private fgMat: THREE.Material | null = null;
  private endX = 0; private endY = 0;
  /** Volcanoes in play or behind it (molten sectors). Grown here, brought to life by Volcano.ts. */
  cones: Cone[] = [];
  /**
   * The guardian's lair: walls behind the boss arena. Scenery only, nothing to
   * crash into. The angler's arrives during the blackout, so nobody sees it come:
   * the first flash shows where you are. The dragon's fades in over the stars.
   */
  private lair: { fade: number; arriving: boolean; leaving: boolean; growth: THREE.Mesh[]; nextX: number } | null = null;

  enterLair() {
    if (this.lair || !(this.style?.living || this.style?.molten)) return;
    for (const c of this.chunks.values()) this.dropChunk(c);
    this.chunks.clear();
    const arriving = !!this.style.molten;
    this.lair = { fade: arriving ? 0 : 1, arriving, leaving: false, growth: [], nextX: this.cx - 26 };
  }
  /** It's dead: the walls dissolve and the stars come back. */
  leaveLair() { if (this.lair) this.lair.leaving = true; }

  /** The lair's back wall hides the whole sky. */
  get walledIn() { return !!this.lair && !this.lair.leaving && !this.lair.arriving; }
  get lairFade() { return this.lair?.fade ?? 1; }
  /** The camera is waiting for the ship in a dead end. */
  get holding() { return this.pieces.some((p) => p.pace?.held); }

  private dropLair() {
    if (!this.lair) return;
    for (const m of this.lair.growth) m.removeFromParent();
    for (const c of this.chunks.values()) this.dropChunk(c);
    this.chunks.clear();
    this.lair = null;
    if (this.backMat?.userData.fade) this.backMat.userData.fade.value = 1;
  }

  private updateLair(dt: number) {
    const L = this.lair;
    if (!L) return;
    if (L.leaving) {
      L.fade -= dt / 2.6;
      if (L.fade <= 0) { this.dropLair(); return; }
      const k = THREE.MathUtils.smoothstep(L.fade, 0, 1);
      this.backMat!.userData.fade.value = k;
      for (const m of L.growth) { m.position.z -= dt * 9 * (1 - k); m.scale.multiplyScalar(Math.exp(-dt * (1 - k) * 5)); }
    }
    if (L.arriving) {
      L.fade = Math.min(1, L.fade + dt / 2.4);
      if (L.fade >= 1) L.arriving = false;
    }
    if (this.style?.molten) {
      if (!L.leaving) this.backMat!.userData.fade.value = THREE.MathUtils.smoothstep(L.fade, 0, 1);
      this.growLairCones(L);
      while (L.growth.length && L.growth[0].position.x < this.cx - 34) L.growth.shift()!.removeFromParent();
      return;
    }
    // tubes growing out of the wall: they catch the light and throw it back
    lairMat ??= living(LIVING.lairPolyp);
    while (!L.leaving && L.nextX < this.cx + 30) {
      for (const side of [1, -1]) {
        const m = new THREE.Mesh(polyps(), lairMat);
        const y = this.cy + side * (1.5 + Math.pow(Math.random(), 0.7) * 17);
        m.position.set(L.nextX + Math.random() * 6, y, Z_BACK - 0.2);
        m.rotation.set(1.0 + Math.random() * 0.3, 0, Math.random() * 6.28, 'ZXY');     // mouths toward the camera, leaning any way
        m.scale.setScalar(1.2 + Math.random() * 1.5);
        this.group.add(m);
        L.growth.push(m);
      }
      L.nextX += 7;
    }
    while (L.growth.length && L.growth[0].position.x < this.cx - 30) L.growth.shift()!.removeFromParent();
  }

  /** Big volcanoes standing at the foot of the dragon's hall, blowing sparks behind the fight. */
  private growLairCones(L: NonNullable<Course['lair']>) {
    farConeMat ??= ember({ ...EMBER.cone, deep: 0x070405, body: 0x1e1110, tip: 0x331c17, glow: 0x9a3006, crack: 0.3 });
    while (!L.leaving && L.nextX < this.cx + 32) {
      const geo = coneShapes(), sc = 4.2 + Math.random() * 2.4, h = geo.boundingBox!.max.y * sc;
      const x = L.nextX + Math.random() * 5, tip = this.cy - 6 - Math.random() * 4.5, z = -5.4 + Math.random() * 1.6;
      const m = new THREE.Mesh(geo, farConeMat);
      m.position.set(x, tip - h, z);
      m.rotation.y = Math.random() * 6.28;
      m.scale.setScalar(sc);
      m.userData.sc = sc;
      this.group.add(m);
      L.growth.push(m);
      this.cones.push({ x, y: tip, z, nx: 0, ny: 1, size: sc * 0.62, t: 1 + Math.random() * 6, hot: 0, told: false, scenery: true, mesh: m });
      L.nextX += 9;
    }
    // they rise with the walls
    if (L.arriving) for (const m of L.growth) m.scale.y = m.userData.sc * Math.max(0.01, L.fade);
  }

  constructor(private g: Game) {
    g.stage.scene.add(this.group);
    this.reset();
  }

  private dropPiece(p: Piece) {
    p.capsule?.model?.root.removeFromParent();
    for (const m of p.fg) m.removeFromParent();
  }

  /** Back to open space at the world origin (new sector / continue). */
  reset() {
    this.dropLair();
    for (const c of this.chunks.values()) this.dropChunk(c);
    this.chunks.clear();
    for (const p of this.pieces) this.dropPiece(p);
    this.pieces = [];
    this.mode = 'open';
    this.cx = this.cy = 0; this.s = 0; this.vx = SCROLL; this.vy = 0;
    this.rail = [{ x: -40, y: 0, s: 0 }, { x: 0, y: 0, s: 40 }];
    this.s = 40;
    this.endX = 0; this.endY = 0;
    this.group.position.set(0, 0, 0);
    this.cones = [];
    this.extend();
  }

  setStyle(style: CaveStyle) {
    this.style = style;
    this.mat?.dispose(); this.backMat?.dispose();
    const fog = this.g.sector.fog;
    const make = style.living ? caveFlesh : caveRock;
    const molten = !!style.molten;
    this.mat = make(style.rock, style.glow, false, fog, false, molten);
    this.backMat = make(style.rock, style.glow, true, fog, false, molten);
    this.fgMat?.dispose();
    this.fgMat = make(style.rock, style.glow, false, fog, true);
  }

  /** Letters are being collected: head into the caves. */
  enterCave() {
    if (this.mode === 'cave') return;
    this.mode = 'cave';
    this.caveAdded = 0;
    this.exitWanted = false;
    const pool = [...(this.style?.pool ?? ['winding'])].sort(() => Math.random() - 0.5);
    // the fork (the back-out trap) always comes early, never first
    const f = pool.indexOf('fork');
    if (f >= 0) { pool.splice(f, 1); pool.splice(Math.min(1, pool.length), 0, 'fork'); }
    this.plan = pool;
    // dev: ?cave=fork plays that piece first (for testing a piece)
    const only = new URLSearchParams(location.search).get('cave');
    if (only && PIECES[only]) this.plan = [only, ...pool];
    this.truncateUnseen();
  }

  /**
   * The word is complete. The cave ends once it has reached its designed
   * length: right after the piece on screen if it already has, otherwise when
   * the remaining pieces are flown.
   */
  requestExit() {
    if (this.mode !== 'cave') return;
    this.exitWanted = true;
    if (this.caveAdded >= this.minLength) this.truncateUnseen();
  }

  private get minLength() { return (this.style?.length ?? 3) + Math.min(2, this.g.loop); }

  /** No rock left on screen or ahead: the boss can come. */
  get clear() {
    if (this.mode === 'cave') return false;
    return !this.pieces.some((p) => p.rock && p.x1 > this.cx - PLAY.halfW - 6);
  }

  /** Inside rock-y terrain right now (anything with walls within the view). */
  get rocky() { return !!this.lair || this.pieces.some((p) => p.rock && p.x0 < this.cx + PLAY.halfW + 6 && p.x1 > this.cx - PLAY.halfW - 6); }

  /** Camera in a vertical shaft (or similar): no waves, no letter drops. */
  get quiet() { return this.pieceAtCamera()?.quiet ?? false; }

  private pieceAtCamera() { return this.pieces.find((p) => this.s >= p.s0 && this.s < p.s1); }

  // ------------------------------------------------------------------ building
  private truncateUnseen() {
    const keepTo = this.cx + 34;
    const keep = this.pieces.filter((p) => p.s0 <= this.s || this.railPoint(p.s0).x < keepTo);
    if (keep.length === this.pieces.length) return;
    const last = keep[keep.length - 1];
    for (const p of this.pieces) if (!keep.includes(p)) p.capsule?.model?.root.removeFromParent();
    this.pieces = keep;
    this.rail = this.rail.filter((r) => r.s <= last.s1 + 1e-6);
    const end = this.rail[this.rail.length - 1];
    this.endX = end.x; this.endY = end.y;
    for (const [k, c] of this.chunks) {
      if (Number(k.split(',')[0]) * CH >= this.cx + 26) { this.dropChunk(c); this.chunks.delete(k); }
    }
    this.extend();
  }

  private nextPieceName(): string | null {
    const last = this.pieces[this.pieces.length - 1];
    const lastRock = last?.rock ?? false;
    if (this.mode === 'cave') {
      if (!lastRock) return 'mouth';
      if (this.exitWanted && this.caveAdded >= this.minLength) { this.mode = 'exiting'; return 'exit'; }
      this.caveAdded++;
      if (!this.plan.length) this.plan = [...(this.style?.pool ?? ['winding'])].sort(() => Math.random() - 0.5);
      let n = this.plan.shift()!;
      if (n === last.def.name && this.plan.length) { this.plan.push(n); n = this.plan.shift()!; }
      return n;
    }
    if (lastRock && last.def.name !== 'exit') return 'exit';
    return null;  // open space
  }

  private extend() {
    while (this.endX < this.cx + 72) {
      const name = this.nextPieceName();
      if (name) this.addPiece(PIECES[name]);
      else this.addOpen(20);
    }
  }

  private addOpen(len: number) {
    const s0 = this.rail[this.rail.length - 1].s;
    this.pushRail(this.endX + len, this.endY);
    this.pieces.push({
      def: { name: 'open', len, exitY: 0, zones: [], carves: [], rail: [] }, ox: this.endX, oy: this.endY, flip: 1,
      zones: [], carves: [], blobs: [], x0: this.endX, y0: this.endY - 16, x1: this.endX + len, y1: this.endY + 16,
      rock: false, quiet: false, bx0: 0, bx1: 0, limpets: [], gems: [], capsule: null, s0, s1: this.rail[this.rail.length - 1].s, fg: [],
    });
    this.endX += len;
  }

  private addPiece(def: PieceDef) {
    const flip = def.mirror && Math.random() < 0.5 ? -1 : 1;
    const ox = this.endX, oy = this.endY;
    const X = (x: number) => ox + x, Y = (y: number) => oy + y * flip;
    const seg = (s: Seg): Seg => [X(s[0]), Y(s[1]), X(s[2]), Y(s[3]), s[4], s[5]];
    const zones = def.zones.map((z): Box => {
      const ya = Y(z[1]), yb = Y(z[3]);
      return [X(z[0]), Math.min(ya, yb), X(z[2]), Math.max(ya, yb)];
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const z of zones) { x0 = Math.min(x0, z[0]); y0 = Math.min(y0, z[1]); x1 = Math.max(x1, z[2]); y1 = Math.max(y1, z[3]); }
    const s0 = this.rail[this.rail.length - 1].s;
    for (const [rx, ry] of def.rail.slice(1)) this.pushRail(X(rx), Y(ry));
    this.pieces.push({
      def, ox, oy, flip, zones, carves: def.carves.map(seg), blobs: [...(def.blobs ?? []), ...spikesFor(def, this.style?.living)].map(seg),
      x0: x0 - 2, y0: y0 - 2, x1: x1 + 2, y1: y1 + 2, rock: true, quiet: !!def.quiet,
      bx0: def.name === 'mouth' ? X(12) : x0, bx1: def.name === 'exit' ? X(22) : x1,
      pace: def.pace ? {
        from: X(def.pace.from), to: X(def.pace.to), release: X(def.pace.release), done: false, t: 0, held: false,
        trap: ((b: Box): Box => { const ya = Y(b[1]), yb = Y(b[3]); return [X(b[0]), Math.min(ya, yb), X(b[2]), Math.max(ya, yb)]; })(def.pace.trap),
        route: (def.route ?? []).map(([x, y]): [number, number] => [X(x), Y(y)]),
      } : undefined,
      limpets: [
        ...(def.limpets ?? []).map(([x, y, dx, dy]) => ({ x: X(x), y: Y(y), dx, dy: dy * flip, spawned: false, hidden: false })),
        ...(def.hidden ?? []).map(([x, y, dx, dy]) => ({ x: X(x), y: Y(y), dx, dy: dy * flip, spawned: false, hidden: true })),
      ],
      capsule: this.rollCapsule(def, X, Y),
      gems: (def.gems ?? []).map(([x, y]) => ({ x: X(x), y: Y(y), taken: false, t: Math.random() * 6 })),
      s0, s1: this.rail[this.rail.length - 1].s, fg: [],
    });
    this.endX = X(def.len); this.endY = Y(def.exitY);
    this.placeForeground(this.pieces[this.pieces.length - 1]);
    if (this.style?.living) this.placePolyps(this.pieces[this.pieces.length - 1]);
    if (this.style?.molten) this.placeCones(this.pieces[this.pieces.length - 1]);
  }

  /**
   * Foreground: dark, out-of-focus rock close to the camera along the top and
   * bottom of the frame. Being nearer, it slides past faster than the cave
   * (parallax), which is what gives the tunnels depth. It's only ever placed
   * where it overlaps rock on screen, never across open tunnel.
   */
  private placeForeground(p: Piece) {
    if (!p.rock || p.quiet || !this.fgMat) return;
    const Z = 9, k = 46 / (46 - Z);                    // how much bigger/further out it appears
    for (let lx = 4 + Math.random() * 5; lx < p.def.len - 2; lx += 7 + Math.random() * 7) {
      const x = p.ox + lx, ry = p.oy + p.def.exitY * p.flip * (lx / p.def.len);
      const side = Math.random() < 0.55 ? 1 : -1;
      const off = 6.6 + Math.random() * 1.6;          // from the rail, in its own (near) plane
      const appY = ry + side * off * k;                // where it appears on the play plane
      let ok = true;
      for (const dx of [-4, 0, 4]) if (this.solidW(x + dx, appY) < 1 || this.solidW(x + dx, appY - side * 1.6) < 0.2) ok = false;
      if (!ok) continue;
      const alive = !!this.style?.living;
      const geo = alive ? polyps() : fgGeometry();
      if (!geo.boundingBox) geo.computeBoundingBox();
      const sc = (0.85 + Math.random() * 0.5) * (alive ? 2.6 : 1);
      // near-black silhouettes of the same tubes
      const m = new THREE.Mesh(geo, alive ? (polypFgMat ??= living({ ...LIVING.polyp, deep: 0x05030a, body: 0x0a0612, tip: 0x140a1c, glow: 0x2a1408 })) : this.fgMat);
      // the spike TIPS sit at `off` (checked above to be over rock on screen); the rest runs off-frame
      m.position.set(x, ry + side * (off + geo.boundingBox!.max.y * sc), Z);
      m.rotation.set(0, Math.random() * 6.28, side > 0 ? Math.PI : 0);
      m.scale.setScalar(sc);
      this.group.add(m);
      p.fg.push(m);
    }
  }

  /**
   * Living sector: clusters of glowing tubes growing on the rock face. They root
   * well behind the edge and their tips stop short of it, so nothing ever seems
   * to stick out into the tunnel that the ship can't actually hit.
   */
  private placePolyps(p: Piece) {
    if (!p.rock) return;
    polypMat ??= living(LIVING.polyp);
    for (const c of p.carves) {
      const dx = c[2] - c[0], dy = c[3] - c[1], L = Math.hypot(dx, dy);
      if (L < 3) continue;
      for (let d = 1 + Math.random() * 2; d < L; d += 2.4 + Math.random() * 3.2) {
        const side = Math.random() < 0.5 ? 1 : -1, nx = -dy / L * side, ny = dx / L * side;
        let x = c[0] + dx * d / L, y = c[1] + dy * d / L, out = false;
        for (let i = 0; i < 120; i++) { x += nx * 0.12; y += ny * 0.12; if (this.solidW(x, y) > 0) { out = true; break; } }
        const sc = 0.9 + Math.random() * 0.8, root = 1.7 * sc;
        x += nx * root; y += ny * root;
        if (!out || this.solidW(x, y) < root * 0.8) continue;
        const m = new THREE.Mesh(polyps(), polypMat);
        m.position.set(x, y, 1.3 + sc * 0.5);
        // up (+Y) = back toward the tunnel, leaning out at the camera
        m.rotation.set(0, 0, Math.atan2(-ny, -nx) - Math.PI / 2 + (Math.random() - 0.5) * 0.3);
        m.rotateX(0.45);
        m.scale.setScalar(sc);
        this.group.add(m);
        p.fg.push(m);
      }
    }
  }

  /**
   * Molten sector: small volcanoes on the rock face, crater level with the edge
   * (nothing sticks out into the tunnel that the ship can't actually hit).
   */
  private placeCones(p: Piece) {
    if (!p.rock) return;
    coneMat ??= ember(EMBER.cone);
    let last = -99;
    for (const c of p.carves) {
      const dx = c[2] - c[0], dy = c[3] - c[1], L = Math.hypot(dx, dy);
      if (L < 3) continue;
      for (let d = 1 + Math.random() * 3; d < L; d += 5 + Math.random() * 4) {
        const side = Math.random() < 0.38 ? 1 : -1, sx = dx < 0 ? -side : side;            // more on the floor than the ceiling
        const nx = -dy / L * sx, ny = dx / L * sx;
        let x = c[0] + dx * d / L, y = c[1] + dy * d / L, out = false;
        for (let i = 0; i < 120; i++) { x += nx * 0.12; y += ny * 0.12; if (this.solidW(x, y) > 0) { out = true; break; } }
        if (!out || Math.abs(x - last) < 4) continue;
        const geo = coneShapes(), sc = 1.0 + Math.random() * 0.7, h = geo.boundingBox!.max.y * sc, root = h * 0.85;
        if (this.solidW(x + nx * root, y + ny * root) < root * 0.65) continue;
        last = x;
        const m = new THREE.Mesh(geo, coneMat);
        m.position.set(x + nx * root, y + ny * root, 1.2 + sc * 0.5);
        m.rotation.set(0, 0, Math.atan2(-ny, -nx) - Math.PI / 2);
        m.rotateX(0.4);
        m.rotateY(Math.random() * 6.28);
        m.scale.setScalar(sc);
        this.group.add(m);
        p.fg.push(m);
        this.cones.push({ x: x + nx * 0.1, y: y + ny * 0.1, z: 1.4 + sc * 0.5 + h * 0.4, nx: -nx, ny: -ny, size: sc, t: 0.5 + Math.random() * 6, hot: 0, told: false, scenery: false, mesh: m });
      }
    }
  }

  /**
   * The missile capsule: a random drop mid-cave. Always in the first real
   * piece of a cave while the player can still use one; otherwise a coin toss.
   */
  private rollCapsule(def: PieceDef, X: (x: number) => number, Y: (y: number) => number): Piece['capsule'] {
    if (def.name === 'mouth' || def.name === 'exit' || def.quiet || def.pace) return null;
    const need = this.g.player.missiles < 2;
    if (!need) return Math.random() < 0.2 ? this.makeCapsule(def, X, Y) : null;
    return this.caveAdded <= 1 || Math.random() < 0.45 ? this.makeCapsule(def, X, Y) : null;
  }
  private makeCapsule(def: PieceDef, X: (x: number) => number, Y: (y: number) => number) {
    const lx = def.len * (0.35 + Math.random() * 0.3);
    return { x: X(lx), y: Y(def.exitY * (lx / def.len)), placed: false, taken: false, model: null, t: 0 };
  }

  private pushRail(x: number, y: number) {
    const l = this.rail[this.rail.length - 1];
    this.rail.push({ x, y, s: l.s + Math.hypot(x - l.x, y - l.y) });
  }

  private railPoint(s: number) {
    const r = this.rail;
    if (s <= r[0].s) return { x: r[0].x, y: r[0].y };
    for (let i = 1; i < r.length; i++) {
      if (s <= r[i].s) {
        const a = r[i - 1], b = r[i], t = (s - a.s) / (b.s - a.s || 1);
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
    }
    const l = r[r.length - 1];
    return { x: l.x + (s - l.s), y: l.y };
  }

  // ------------------------------------------------------------------ the field
  /** Rock depth at a WORLD point: > 0 inside rock, < 0 in open space. */
  solidW(x: number, y: number): number {
    let zone = -1e9, carve = 1e9, blob = -1e9, any = false;
    for (const p of this.pieces) {
      if (!p.rock || x < p.x0 - 3 || x > p.x1 + 3 || y < p.y0 - 3 || y > p.y1 + 3) continue;
      any = true;
      for (const z of p.zones) zone = Math.max(zone, Math.min(x - z[0], z[2] - x, y - z[1], z[3] - y));
      for (const c of p.carves) carve = Math.min(carve, capsule(x, y, c));
      for (const b of p.blobs) blob = Math.max(blob, -capsule(x, y, b));
    }
    if (!any) return -10;
    return Math.max(Math.min(zone, carve), blob) + roughness(x, y);
  }

  /** Rock depth at a PLAY point. */
  solid(px: number, py: number) { return this.solidW(px + this.cx, py + this.cy); }

  /** Direction pointing OUT of the rock at a play point (unit vector). */
  normal(px: number, py: number) {
    const h = 0.25;
    const gx = this.solid(px + h, py) - this.solid(px - h, py);
    const gy = this.solid(px, py + h) - this.solid(px, py - h);
    const d = Math.hypot(gx, gy) || 1;
    return { x: -gx / d, y: -gy / d };
  }

  /**
   * An open y at play x with `room` clearance, nearest to `want`.
   * Returns `want` unchanged in open space, null if there is no room at all.
   */
  openY(px: number, want: number, room: number): number | null {
    if (!this.pieces.some((p) => p.rock && px + this.cx > p.x0 - 3 && px + this.cx < p.x1 + 3)) return want;
    const lim = ARENA.halfH - 1;
    let best: number | null = null, bestD = Infinity;
    for (let y = -lim; y <= lim; y += 0.25) {
      if (this.solid(px, y) < -room) {
        const d = Math.abs(y - want);
        if (d < bestD) { bestD = d; best = y; }
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number) {
    const g = this.g, p = g.player;
    const px = this.cx, py = this.cy;
    // the camera: pace stretch (follows the ship) or the normal scroll along the rail
    const pc = this.pieces.find((q) => q.pace && !q.pace.done && this.cx >= q.pace.from - 0.01 && this.s < q.s1);
    if (!pc) this.hint = null;
    const shipW = p.x + this.cx, shipWY = p.y + this.cy;
    const trap = pc?.pace?.trap;
    // in the dead end? (once held, the ship must clearly leave the box to release it: no flicker at the edge)
    const m = pc?.pace?.held ? 1.5 : 0;
    const trapped = !!trap && shipW > trap[0] - m && shipW < trap[2] && shipWY > trap[1] - m && shipWY < trap[3] + m;
    if (pc?.pace) pc.pace.held = trapped;
    if (pc && pc.pace && (trapped || !p.alive)) {
      // in the dead end (or respawning there): hold, and follow the ship both ways so it can back out
      const pace = pc.pace;
      pace.t += dt;
      this.drawRoute(pace, p.alive ? [shipW, shipWY] : null);
      // the camera stays put while the ship keeps between 10 units from the left edge and 6 from the right
      const keep = THREE.MathUtils.clamp(this.cx, shipW - 6, shipW + 10);
      const target = p.alive ? THREE.MathUtils.clamp(keep, pace.from, Math.max(pace.to, this.cx)) : this.cx;
      const step = THREE.MathUtils.clamp(target - this.cx, -8 * dt, 8 * dt);
      this.s += step;
    } else {
      if (pc?.pace) {
        if (p.alive && shipW > pc.pace.release) pc.pace.done = true;
        this.hint = null;
      }
      // boost out only once the camera is in the exit piece (never through playable rock)
      const here = this.pieceAtCamera();
      const boost = this.mode === 'exiting' && (here?.def.name === 'exit' || here?.rock === false);
      this.s += SCROLL * (boost ? BOOST : 1) * dt;
    }
    const c = this.railPoint(this.s);
    this.cx = c.x; this.cy = c.y;
    const dx = this.cx - px, dy = this.cy - py;
    this.vx = dx / Math.max(dt, 1e-4); this.vy = dy / Math.max(dt, 1e-4);
    // everything in play keeps its place in the world
    const ex = dx - SCROLL * dt;
    if (Math.abs(ex) > 1e-6 || Math.abs(dy) > 1e-6) g.shiftWorld(-ex, -dy);
    this.group.position.set(-this.cx, -this.cy, 0);

    this.extend();
    // forget what's far behind
    while (this.pieces.length > 1 && this.pieces[0].s1 < this.s - 70) this.dropPiece(this.pieces.shift()!);
    this.updateLair(dt);
    this.updateChunks();
    this.spawnFixtures();
    this.updateGems(dt);
    this.updateCapsules(dt);
  }

  /** Where to go next on the way through a held fork (play coords), once the hint is showing. */
  hint: { x: number; y: number } | null = null;

  /** Hesitating at a fork: after a few seconds, chevrons pulse along the way through. */
  private drawRoute(pace: NonNullable<Piece['pace']>, from: [number, number] | null) {
    this.hint = null;
    if (pace.t < 5 || pace.route.length < 2) return;
    const g = this.g, sp = g.sprites;
    const a = Math.min(1, (pace.t - 5) * 1.5);
    const c = new THREE.Color(this.style?.glow ?? 0x7fe8ff);
    // from the ship, back out to the mouth of the dead end, then along the way through
    const back: [number, number] = [pace.trap[0] - 2, (pace.route[0][1] + (pace.trap[1] + pace.trap[3]) / 2) / 2];
    const pts = from ? [from, back, ...pace.route] : pace.route;
    // walk the route in steps; a bright pulse travels along it
    let total = 0;
    const lens = pts.slice(1).map((q, i) => { const l = Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]); total += l; return l; });
    const head = (pace.t * 9) % (total + 6);
    for (let d = 1; d < total; d += 2.6) {
      let k = d, i = 0;
      while (i < lens.length - 1 && k > lens[i]) { k -= lens[i]; i++; }
      const A = pts[i], B = pts[i + 1], t = k / lens[i];
      const x = A[0] + (B[0] - A[0]) * t - this.cx, y = A[1] + (B[1] - A[1]) * t - this.cy;
      const ang = Math.atan2(B[1] - A[1], B[0] - A[0]);
      const glow = 0.35 + Math.max(0, 1 - Math.abs(d - head) / 3) * 1.6;
      for (const s of [1, -1]) {
        const r = ang + s * 2.4;
        sp.push(x + Math.cos(r) * 0.35, y + Math.sin(r) * 0.35, 0.5, 0.8, 0.14, r, c.r * 2 * glow, c.g * 2 * glow, c.b * 2 * glow, a, Shape.Bolt);
      }
      if (!this.hint && d > 3) this.hint = { x, y };
    }
  }

  // ------------------------------------------------------------------ fixtures
  private spawnFixtures() {
    for (const p of this.pieces) for (const l of p.limpets) {
      if (l.spawned || Math.abs(l.x - this.cx) > PLAY.halfW + 4 || Math.abs(l.y - this.cy) > ARENA.halfH + 3) continue;
      l.spawned = true;
      if (Math.random() > this.g.enemyDensity) continue;   // early sectors: thin out the turrets
      // walk from inside the tunnel until we hit rock: that's where it clings
      let x = l.x, y = l.y, ok = false;
      for (let i = 0; i < 160; i++) {
        if (this.solidW(x, y) > 0) { ok = true; break; }
        x += l.dx * 0.1; y += l.dy * 0.1;
      }
      if (!ok) continue;
      x -= l.dx * 0.25; y -= l.dy * 0.25;
      const n = this.normal(x - this.cx, y - this.cy);
      this.g.enemies.spawnLimpet(x - this.cx, y - this.cy, n.x, n.y, l.hidden);
    }
  }

  private updateCapsules(dt: number) {
    const g = this.g, p = g.player, sp = g.sprites;
    for (const pc of this.pieces) {
      const c = pc.capsule;
      if (!c || c.taken) continue;
      const px = c.x - this.cx;
      if (!c.placed) {
        if (px > PLAY.halfW + 3) continue;
        // first time near the screen: settle it into open space
        const y = this.openY(px, c.y - this.cy + (Math.random() - 0.5) * 4, 1.6);
        if (y === null) { c.taken = true; continue; }
        c.y = y + this.cy; c.placed = true;
        c.model = instance('capsule');
        c.model.root.scale.setScalar(0.85);
        g.stage.scene.add(c.model.root);
      }
      c.t += dt;
      const py = c.y - this.cy + Math.sin(c.t * 2.2) * 0.3;
      const r = c.model!.root;
      r.position.set(px, py, 0.3);
      r.rotation.set(0.3, c.t * 1.6, Math.sin(c.t * 1.3) * 0.15);
      const pulse = 0.8 + Math.sin(c.t * 6) * 0.2;
      sp.push(px, py, 0, 3.0 * pulse, 3.0 * pulse, 0, 1.0, 0.45, 0.12, 0.55, Shape.Orb);
      sp.push(px, py, 0.2, 3.4, 3.4, c.t, 1.6, 0.8, 0.25, 0.5 * pulse, Shape.Ring);
      if (p.alive && Math.hypot(p.x - px, p.y - py) < p.grabR + 0.9) {
        c.taken = true;
        r.removeFromParent();
        if (p.missiles < 2) {
          p.missiles++;
          g.hud.rewardCallout(p.x, p.y + 1.6, p.missiles >= 2 ? 'TWIN' : 'MISSILE', p.missiles >= 2 ? 'CEILING MISSILES' : 'FLOOR MISSILES', 0xff9a40);
        } else {
          g.addScore(1000, px, py);
        }
        g.audio.powerUp();
        g.particles.burst(px, py, 0xffa040, 30, 12, 0.28, 0.55);
        g.rings.push({ x: px, y: py, t: 0, dur: 0.5, size: 6, color: 0xff9a40 });
      } else if (px < -PLAY.halfW - 4) {
        c.taken = true;
        r.removeFromParent();
      }
    }
  }

  private updateGems(dt: number) {
    const g = this.g, pl = g.player, sp = g.sprites;
    for (const p of this.pieces) for (const m of p.gems) {
      if (m.taken) continue;
      m.t += dt;
      const x = m.x - this.cx, y = m.y - this.cy + Math.sin(m.t * 2) * 0.15;
      if (x < -PLAY.halfW - 4 || x > PLAY.halfW + 4) continue;
      const pulse = 0.8 + Math.sin(m.t * 5) * 0.2;
      sp.push(x, y, 0.4, 1.0, 1.5, Math.sin(m.t) * 0.3, 0.5 * pulse, 1.6 * pulse, 1.4 * pulse, 1, Shape.Flare);
      sp.push(x, y, 0.3, 2.4, 2.4, 0, 0.1, 0.5, 0.45, 0.6, Shape.Orb);
      if (pl.alive && Math.hypot(pl.x - x, pl.y - y) < pl.grabR + 0.5) {
        m.taken = true;
        g.addScore(250, x, y);
        g.audio.collect();
        g.particles.burst(x, y, 0x7dffe0, 18, 9, 0.22, 0.45);
        g.rings.push({ x, y, t: 0, dur: 0.4, size: 3, color: 0x7dffe0 });
      }
    }
  }

  // ------------------------------------------------------------------ collisions
  /**
   * Ship vs rock: two circles (nose and tail). Overlap pushes the ship back out
   * along the wall normal; a real scrape costs health and bounces it off.
   */
  collideShip() {
    const p = this.g.player;
    if (!p.alive || p.entering > 0 || !this.rocky) return;
    let worst = 0, nx = 0, ny = 0;
    for (const [ox, r] of [[0.75, 0.42], [-0.55, 0.5]] as const) {
      for (let k = 0; k < 3; k++) {
        const d = this.solid(p.x + ox, p.y) + r;
        if (d <= 0) break;
        const n = this.normal(p.x + ox, p.y);
        p.x += n.x * d; p.y += n.y * d;
        if (d > worst) { worst = d; nx = n.x; ny = n.y; }
      }
    }
    if (worst > 0.12) {
      p.damage(1);
      p.knockback(nx, ny);
      this.g.particles.burst(p.x - nx * 0.6, p.y - ny * 0.6, this.style?.glow ?? 0xffa040, 10, 8, 0.2, 0.35);
    }
  }

  // ------------------------------------------------------------------ meshes
  private dropChunk(c: Chunk) {
    for (const m of [c.mesh, c.back]) if (m) { this.group.remove(m); m.geometry.dispose(); }
  }

  private updateChunks() {
    if (!this.mat) return;
    const ix0 = Math.floor((this.cx - 26) / CH), ix1 = Math.floor((this.cx + 30) / CH);
    const tall = this.lair ? 21 : 16;       // the boss arena opens up: the camera sees further up and down
    const iy0 = Math.floor((this.cy - tall) / CH), iy1 = Math.floor((this.cy + tall) / CH);
    let budget = 3;
    for (let ix = ix0; ix <= ix1 && budget > 0; ix++) {
      for (let iy = iy0; iy <= iy1 && budget > 0; iy++) {
        const key = `${ix},${iy}`;
        if (this.chunks.has(key)) continue;
        this.chunks.set(key, this.buildChunk(ix * CH, iy * CH));
        budget--;
      }
    }
    for (const [k, c] of this.chunks) {
      const [ix, iy] = k.split(',').map(Number);
      if (ix < ix0 - 1 || ix > ix1 + 2 || iy < iy0 - 2 || iy > iy1 + 2) { this.dropChunk(c); this.chunks.delete(k); }
    }
  }

  private buildChunk(x0: number, y0: number): Chunk {
    const near = this.pieces.filter((p) => p.rock && p.x1 + 3 > x0 && p.x0 - 3 < x0 + CH && p.y1 + 3 > y0 && p.y0 - 3 < y0 + CH);
    if (!near.length && !this.lair) return { mesh: null, back: null };
    const N = CELLS, step = CH / N, W = N + 1;
    const v = new Float32Array(W * W);
    let anyIn = false;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const s = this.solidW(x0 + i * step, y0 + j * step);
      v[j * W + i] = s;
      if (s > 0) anyIn = true;
    }
    const pos: number[] = [];
    const nrm: number[] = [];
    const lipA: number[] = [];        // 1 on the collision edge, 0 elsewhere (drives the glowing lip)
    const inA: number[] = [];         // 0 at the tunnel edge .. 1 deep in the rock mass (the bulk recedes)
    if (anyIn) {
      // the face of the rock: rises from the lip into big lumps with smaller knobs on them
      const zOf = (x: number, y: number, s: number) => s <= 0 ? 0
        : Z_TOP * THREE.MathUtils.smoothstep(s, 0, 3.4)
          + (vnoise(x * 0.28 + 3, y * 0.28) * 2.6 + vnoise(x * 0.9 + 11, y * 0.9) * 0.8) * Math.min(1, s / 2.5);
      // Walls UNDERCUT: they slope back into the rock as they go deeper. In perspective a
      // deeper point drifts toward the screen centre, so a straight or out-leaning wall
      // shows as a band of "rock" past the real edge (the glowing edge line then looked
      // like it ran through solid rock). Undercut, the edge you see is the edge you hit.
      const lean = new Map<string, [number, number]>();
      const leanAt = (x: number, y: number): [number, number] => {
        const key = `${x.toFixed(3)},${y.toFixed(3)}`;
        let l = lean.get(key);
        if (!l) {
          const h = 0.2;
          const gx = this.solidW(x + h, y) - this.solidW(x - h, y), gy = this.solidW(x, y + h) - this.solidW(x, y - h);
          const d = Math.hypot(gx, gy) || 1;
          const k = 0.75 + vnoise(x * 0.6, y * 0.6 + 7) * 1.1;
          l = [(-gx / d) * k, (-gy / d) * k];
          lean.set(key, l);
        }
        return l;
      };
      // smooth cap normals from the slope of the rock face (flat facets looked pixelated)
      const capN = (x: number, y: number, edge: boolean): [number, number, number] => {
        // the lip rounds over from the face (toward the camera) into the wall (toward the tunnel)
        if (edge) { const l = leanAt(x, y); const d = Math.hypot(l[0], l[1]) || 1; return [l[0] / d * 0.72, l[1] / d * 0.72, 0.69]; }
        const h = 0.18;
        const zx = zOf(x + h, y, this.solidW(x + h, y)) - zOf(x - h, y, this.solidW(x - h, y));
        const zy = zOf(x, y + h, this.solidW(x, y + h)) - zOf(x, y - h, this.solidW(x, y - h));
        const nx = -zx / (2 * h), ny = -zy / (2 * h), d = Math.hypot(nx, ny, 1);
        return [nx / d, ny / d, 1 / d];
      };
      const nCache = new Map<string, [number, number, number]>();
      const nAt = (q: { x: number; y: number; edge: boolean }) => {
        const k = `${q.x.toFixed(3)},${q.y.toFixed(3)}`;
        let n = nCache.get(k);
        if (!n) { n = capN(q.x, q.y, q.edge); nCache.set(k, n); }
        return n;
      };
      const poly: { x: number; y: number; z: number; edge: boolean; s: number }[] = [];
      const alive = !!this.style?.living;     // folds need the distance to the edge all the way in
      // Lobes are thin: undercutting both sides of one by the full amount would turn it
      // inside out behind itself, so lean in only as far as there is flesh to lean into.
      const slim = (q: { x: number; y: number }, l: [number, number]) => {
        const d = Math.hypot(l[0], l[1]) || 1;
        const k = Math.min(1, Math.max(0.08, this.solidW(q.x - l[0] / d * 1.6, q.y - l[1] / d * 1.6) / 1.4));
        l[0] *= k; l[1] *= k;
      };
      const inOf = (q: { s: number }) => alive ? Math.min(1, Math.max(0, q.s / 5.8)) : Math.min(1, Math.max(0, (q.s - 0.8) / 5));
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const cs = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
        const vals = cs.map(([a, b]) => v[b * W + a]);
        if (vals.every((q) => q <= 0)) continue;
        poly.length = 0;
        for (let k = 0; k < 4; k++) {
          const [a, b] = cs[k], [a2, b2] = cs[(k + 1) % 4];
          const va = vals[k], vb = vals[(k + 1) % 4];
          const xa = x0 + a * step, ya = y0 + b * step;
          if (va > 0) poly.push({ x: xa, y: ya, z: zOf(xa, ya, va), edge: false, s: va });
          if ((va > 0) !== (vb > 0)) {
            const t = va / (va - vb);
            const xe = xa + (x0 + a2 * step - xa) * t, ye = ya + (y0 + b2 * step - ya) * t;
            poly.push({ x: xe, y: ye, z: 0, edge: true, s: 0 });
          }
        }
        for (let k = 1; k < poly.length - 1; k++) {
          const A = poly[0], B = poly[k], C = poly[k + 1];
          pos.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z);
          nrm.push(...nAt(A), ...nAt(B), ...nAt(C));
          lipA.push(+A.edge, +B.edge, +C.edge);
          inA.push(inOf(A), inOf(B), inOf(C));
        }
        // walls down into the depth along the contour
        for (let k = 0; k < poly.length; k++) {
          const A = poly[k], B = poly[(k + 1) % poly.length];
          if (!A.edge || !B.edge) continue;
          const la = leanAt(A.x, A.y), lb = leanAt(B.x, B.y);
          if (alive) { slim(A, la); slim(B, lb); }
          // three rings: lip, middle (leaning in), floor (leaning in further)
          const ring = [[0, 0], [-0.45, -0.18], [-2.8, -1.0], [Z_BACK, -2.4]] as const;
          for (let r = 0; r < 3; r++) {
            const [z0, k0] = ring[r], [z1, k1] = ring[r + 1];
            const a0x = A.x + la[0] * k0, a0y = A.y + la[1] * k0, b0x = B.x + lb[0] * k0, b0y = B.y + lb[1] * k0;
            const a1x = A.x + la[0] * k1, a1y = A.y + la[1] * k1, b1x = B.x + lb[0] * k1, b1y = B.y + lb[1] * k1;
            pos.push(a0x, a0y, z0, a1x, a1y, z1, b0x, b0y, z0);
            pos.push(b0x, b0y, z0, a1x, a1y, z1, b1x, b1y, z1);
            // walls: smooth per-vertex normals (out into the tunnel, tipping toward the camera
            // near the lip), so the canyon reads as rock, not as flat slabs
            const tilt = [0.69, 0.42, 0.22, 0.12];
            const wn = (l: [number, number], ring: number) => {
              const d = Math.hypot(l[0], l[1]) || 1, t = tilt[ring], h = Math.sqrt(1 - t * t);
              return [l[0] / d * h, l[1] / d * h, t];
            };
            const na0 = wn(la, r), na1 = wn(la, r + 1), nb0 = wn(lb, r), nb1 = wn(lb, r + 1);
            nrm.push(...na0, ...na1, ...nb0, ...nb0, ...na1, ...nb1);
            const l0 = r === 0 ? 1 : 0;
            lipA.push(l0, 0, l0, l0, 0, 0);
            for (let q = 0; q < 6; q++) inA.push(0);
          }
        }
      }
    }
    let mesh: THREE.Mesh | null = null;
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aLip', new THREE.Float32BufferAttribute(lipA, 1));
      geo.setAttribute('aIn', new THREE.Float32BufferAttribute(inA, 1));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      geo.computeBoundingSphere();
      mesh = new THREE.Mesh(geo, this.mat!);
      this.group.add(mesh);
    }
    // enclosed caves: a rock back wall behind the tunnels (inside the zones only)
    let back: THREE.Mesh | null = null;
    if (this.style?.enclosed && (this.lair || near.some((p) => p.bx1 > x0 - 6 && p.bx0 < x0 + CH + 6))) {
      const M = 8, bs = CH / M, bp: number[] = [], bn: number[] = [], fade: number[] = [];
      const alive = !!this.style.living;
      // How far inside the cave x is. Tissue walls only end at the mouth and the
      // exit (never at a joint between pieces), because there they fade out.
      const insetAt = (x: number) => {
        if (this.lair) return 99;
        let inset = -1e9;
        for (const p of near) {
          const l = !alive || p.def.name === 'mouth' ? x - p.bx0 : x >= p.x0 - 0.5 ? 99 : x - p.x0;
          const r = !alive || p.def.name === 'exit' ? p.bx1 - x : x <= p.x1 + 0.5 ? 99 : p.x1 - x;
          inset = Math.max(inset, Math.min(l, r));
        }
        return inset;
      };
      const bz = (x: number, y: number) => {
        const inset = insetAt(x);
        const fall = Math.max(0, 6 - inset);
        return Z_BACK - 0.6 + (vnoise(x * 0.35, y * 0.35 + 40) - 0.5) * 2.6 + (vnoise(x * 1.1, y * 1.1 + 9) - 0.5) * 0.6 - fall * fall * (alive ? 0 : 0.9);   // (tissue fades out instead: curving away would show a hard rim)
      };
      const vert = (x: number, y: number) => {
        const h = 0.2, zx = (bz(x + h, y) - bz(x - h, y)) / (2 * h), zy = (bz(x, y + h) - bz(x, y - h)) / (2 * h);
        const d = Math.hypot(zx, zy, 1);
        bp.push(x, y, bz(x, y)); bn.push(-zx / d, -zy / d, 1 / d);
        fade.push(alive ? THREE.MathUtils.clamp(insetAt(x) / 9, 0, 1) : 0);   // tissue walls dissolve toward the mouth
      };
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
        const xa = x0 + i * bs, ya = y0 + j * bs, xb = xa + bs, yb = ya + bs;
        vert(xa, ya); vert(xb, ya); vert(xb, yb);
        vert(xa, ya); vert(xb, yb); vert(xa, yb);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3));
      geo.setAttribute('aLip', new THREE.Float32BufferAttribute(fade, 1));
      geo.setAttribute('aIn', new THREE.Float32BufferAttribute(new Float32Array(bp.length / 3).fill(0.3), 1));
      geo.computeBoundingSphere();
      back = new THREE.Mesh(geo, this.backMat!);
      this.group.add(back);
    }
    return { mesh, back };
  }
}
