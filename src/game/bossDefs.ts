import * as THREE from 'three';
import type { Boss } from './Boss';
import type { ModelInstance, ModelName } from '../render/Models';
import type { EnemyKind } from './Enemies';

/**
 * The guardians. Boss.ts is the engine (health, attacks, shedding sight words,
 * death); each entry here is one creature: its model, where it can be hit,
 * what it does in each health phase, and how it moves.
 *
 * Every boss guards a CORE (zone 0) behind something that opens — jaws, a
 * ribcage, a shell. `b.open` (0 shut … 1 wide) is how far; shots on the core
 * do little while it's shut and a lot while it's open. The attacks that open
 * it are the dangerous ones, so the reward for hitting hard is standing in front.
 */
export type Attack = 'bloom' | 'volley' | 'beam' | 'minions' | 'rain' | 'sweep' | 'lunge' | 'grab' | 'sting' | 'chomp' | 'breath';

export interface Zone {
  /** Fixed point in model space (x, y)... */
  at?: [number, number];
  /** ...or follow a socket that moves (a head on a neck, a tail blade)... */
  socket?: string;
  /** ...or a point `off` in a moving node's own space (a claw tip). */
  node?: string; off?: [number, number];
  r: number;
  /** Damage multiplier for hits here. Zone 0 (the core) uses the open/shut rule instead. */
  mul: number;
}

export interface BossDef {
  name: string;
  model: ModelName;
  scale: number;
  fightX: number;
  /** Vertical range it moves in while fighting. */
  yRange: [number, number];
  zones: Zone[];
  /** Attack cycle per health phase (>66%, >33%, rest). */
  schedule: Attack[][];
  /** Nodes shed (blown off, a sight word flies out) as it weakens. */
  plates: string[];
  /** Parts thrown clear when it dies. */
  fling: RegExp;
  volleySockets: string[];
  rainSockets?: string[];
  minion: EnemyKind;
  /** Where minions come out (default 'tail'). */
  minionSocket?: string;
  /** Fought in a blackout: its lure is the only light, and it can only be hit while lit. */
  lightsOut?: boolean;
  /** Fire-breather, fought inside the volcano: its shots are lava, and killing it opens the walls. */
  fire?: boolean;
  minionCount: number;
  /** Animate the model's nodes from the boss state (called every frame). */
  pose(b: Boss, m: ModelInstance, dt: number): void;
}

/** Rest transforms of animated nodes, so poses can add to them. */
const rest = new WeakMap<THREE.Object3D, { rz: number; x: number; y: number }>();
function base(o: THREE.Object3D) {
  let r = rest.get(o);
  if (!r) { r = { rz: o.rotation.z, x: o.position.x, y: o.position.y }; rest.set(o, r); }
  return r;
}

/** Turn a bone about an axis given in MODEL space (wings beat about the body's long axis, whatever way the bone lies). */
const restQ = new WeakMap<THREE.Object3D, { q: THREE.Quaternion; ax: THREE.Vector3 }>();
const qa = new THREE.Quaternion();
function swing(m: ModelInstance, name: string, axis: [number, number, number], ang: number) {
  const o = m.node(name);
  if (!o) return;
  let r = restQ.get(o);
  if (!r) {
    // the first pose of a fresh model: every joint is still at rest
    const toParent = o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(m.root.getWorldQuaternion(new THREE.Quaternion()));
    r = { q: o.quaternion.clone(), ax: new THREE.Vector3(...axis).applyQuaternion(toParent).normalize() };
    restQ.set(o, r);
  }
  o.quaternion.copy(r.q).premultiply(qa.setFromAxisAngle(r.ax, ang));
}

export const BOSSES: Record<string, BossDef> = {
  // ------------------------------------------------------------ THE EMBER WYRM
  // A fire-breathing dragon at the bottom of a volcano. The fire is the fight:
  // it lights in the chest, climbs the long neck where you can see it coming, and
  // while it burns the chest plates stand open over the heart.
  dragon: {
    name: 'THE EMBER WYRM', model: 'boss_dragon', scale: 1, fightX: 10.4, yRange: [-7.0, 3.0],
    zones: [
      { socket: 'core', r: 1.15, mul: 1 },      // heart, behind the chest plates
      { socket: 'mouth', r: 0.85, mul: 0.55 },
      { socket: 'eye', r: 1.1, mul: 0.55 },     // head
      { socket: 'neck', r: 1.0, mul: 0.5 },
      { at: [1.1, 0.4], r: 1.9, mul: 0.5 },     // chest and back
      { at: [3.3, 0.2], r: 1.4, mul: 0.5 },     // hips
      { socket: 'tail_mid', r: 0.8, mul: 0.35 },
    ],
    schedule: [
      ['volley', 'breath', 'minions'],
      ['breath', 'rain', 'chomp', 'volley', 'minions'],
      ['breath', 'chomp', 'rain', 'breath', 'volley', 'minions'],
    ],
    plates: ['plate_0', 'plate_1', 'plate_2', 'plate_3', 'plate_4', 'plate_5'],
    fling: /^(plate_|horns$|jaw$|door_|spines$|hook_)/,
    volleySockets: ['mouth'],
    rainSockets: ['vent_0', 'vent_1', 'vent_2', 'vent_3'],
    minion: 'cinder', minionSocket: 'vent_1', minionCount: 4, fire: true,
    pose(b, m) {
      const t = b.t;
      m.root.updateMatrixWorld(true);
      // wings: slow heavy beats; the tips lag behind and the fingers spread on the way down
      const beat = Math.sin(t * 2.1), lag = Math.sin(t * 2.1 - 0.9);
      for (const [s, k] of [['L', 1], ['R', -1]] as const) {
        swing(m, `wing${s}_0`, [1, 0, 0], k * (beat * 0.26 + 0.05));
        swing(m, `wing${s}_1`, [1, 0, 0], k * lag * 0.24);
        for (let i = 0; i < 4; i++) swing(m, `wing${s}_f${i}`, [1, 0, 0], k * Math.sin(t * 2.1 - 1.3 - i * 0.12) * 0.09);
      }
      m.root.rotation.y = 0.36 + Math.sin(t * 0.5) * 0.06;
      m.root.rotation.z += b.lean * 0.7;
      m.root.position.y += beat * -0.14;                       // each beat lifts it
      const z = (n: string, a: number) => { const o = m.node(n); if (o) o.rotation.z = base(o).rz + a; };
      // the neck draws back into an S before anything comes out of the mouth, then whips straight
      for (let i = 0; i < 5; i++) z(`neck_${i}`, Math.sin(t * 1.1 - i * 0.55) * 0.045 + b.coil * [-0.16, -0.1, 0.04, 0.12, 0.12][i] + b.aim * 0.1);
      z('head', Math.sin(t * 1.1 - 2.9) * 0.05 + b.aim * 0.5 - b.gape * 0.12);
      m.node('head')?.scale.setScalar(1.3);
      z('jaw', 0.03 + b.gape * 0.5 + Math.sin(t * 1.7) * 0.02);
      for (let i = 0; i < 8; i++) z(`tail_${i}`, Math.sin(t * 1.3 - i * 0.6) * (0.035 + i * 0.012));
      z('armL_0', Math.sin(t * 2.1 - 0.6) * 0.07); z('armR_0', Math.sin(t * 2.1 - 0.9) * 0.07);
      z('legL_0', Math.sin(t * 2.1 - 1.2) * 0.06); z('legR_0', Math.sin(t * 2.1 - 1.5) * 0.06);
      z('door_u', -1.1 * Math.min(1, b.open)); z('door_d', 1.1 * Math.min(1, b.open));
      for (const l of m.living) { if (l.uFire) l.uFire.value = b.fireUp; l.uFlare.value = 0.08 + Math.min(1, b.open) * 0.12; }
    },
  },

  // ------------------------------------------------------------ THE LAST LIGHT
  // An anglerfish. The world goes black; every attack begins with its lure
  // flaring, which lights the whole arena (and makes the fish hittable), and
  // ends with the light snapping off. See Boss.ts, "lights out".
  angler: {
    name: 'THE LAST LIGHT', model: 'boss_angler', scale: 1, fightX: 8.4, yRange: [-6.5, 4.0],
    zones: [
      { at: [-1.5, -0.6], r: 1.05, mul: 1 },    // heart, down its throat
      { at: [-2.4, 1.3], r: 1.3, mul: 0.6 },    // snout
      { at: [-3.0, -2.2], r: 1.2, mul: 0.6 },   // lower jaw
      { at: [0.6, 0.5], r: 2.4, mul: 0.6 },     // head
      { at: [3.0, 0.2], r: 2.0, mul: 0.6 },     // body
    ],
    schedule: [
      ['volley', 'chomp', 'bloom'],
      ['minions', 'chomp', 'volley', 'bloom'],
      ['beam', 'chomp', 'bloom', 'minions', 'chomp', 'volley'],
    ],
    plates: ['plate_0', 'plate_1', 'plate_2', 'plate_3', 'plate_4', 'plate_5'],
    fling: /^(plate_|teeth_|jaw$|lure_1$)/,
    volleySockets: ['vent_0', 'vent_1', 'vent_2', 'vent_3'],
    minion: 'eel', minionSocket: 'mouth', minionCount: 4, lightsOut: true,
    pose(b, m) {
      const t = b.t;
      m.root.rotation.y = 0.42 + Math.sin(t * 0.5) * 0.08;      // turned toward us: both rows of teeth show
      m.root.rotation.z += b.lean;
      const jaw = m.node('jaw');
      if (jaw) jaw.rotation.z = -0.1 + b.open * 0.5 + Math.sin(t * 1.7) * 0.025;
      // the stalk whips a little behind the body, and the bulb hangs and swings
      for (let i = 0; i < 3; i++) {
        const n = m.node(`lure_${i}`);
        if (n) n.rotation.z = base(n).rz + Math.sin(t * 1.5 - i * 0.8) * 0.05 * (i + 1) - b.lean * 0.5;
      }
      const bulb = m.node('bulb');
      if (bulb) bulb.rotation.z = base(bulb).rz + Math.sin(t * 1.9 - 2.4) * 0.22 - b.lean;
    },
  },

  // ------------------------------------------------------------------ THE MAW
  maw: {
    name: 'THE MAW', model: 'boss', scale: 1, fightX: 9.6, yRange: [-7.5, 6.5],
    zones: [
      { at: [-2.4, 0.0], r: 0.95, mul: 1 },     // core, in the mouth
      { at: [-3.6, 1.2], r: 1.1, mul: 0.45 },   // upper jaw
      { at: [-3.5, -1.2], r: 1.0, mul: 0.45 },  // lower jaw
      { at: [-0.5, 0.4], r: 2.4, mul: 0.45 },   // shoulders
      { at: [1.6, 0.4], r: 2.2, mul: 0.45 },    // body
      { at: [3.2, 0.3], r: 1.2, mul: 0.4 },     // haunch
      { at: [0.6, 3.6], r: 1.1, mul: 0.4 },     // crown
      { node: 'claw_L', off: [-2.0, -1.2], r: 0.8, mul: 0.35 },   // claw tips: they hurt
      { node: 'claw_R', off: [-2.0, -1.2], r: 0.8, mul: 0.35 },
    ],
    schedule: [
      ['volley', 'grab', 'bloom', 'volley'],
      ['grab', 'bloom', 'minions', 'volley', 'beam'],
      ['beam', 'grab', 'bloom', 'minions', 'grab', 'volley'],
    ],
    plates: ['plate_0', 'plate_1', 'plate_2', 'plate_3', 'plate_4', 'plate_5'],
    fling: /^(crest_|plate_|claw_|jaw_|venthood_)/,
    volleySockets: ['vent_0', 'vent_1', 'vent_2', 'vent_3'],
    minion: 'swarm', minionCount: 4,
    pose(b, m, dt) {
      const ju = m.node('jaw_upper'), jl = m.node('jaw_lower');
      if (ju) ju.rotation.z = -0.42 * b.open;
      if (jl) jl.rotation.z = 0.38 * b.open;
      const ring = m.node('core_ring');
      if (ring) ring.rotation.z += dt * (0.6 + b.open * 2.5 + (b.state === 'dying' ? 6 : 0));
      const tail = m.node('tail');
      if (tail) tail.rotation.z = Math.sin(b.t * 0.8) * 0.09;
      // claws: an idle sway, plus the grab (b.claw: negative = raised forward, positive = snapped shut below)
      const cl = m.node('claw_L'), cr = m.node('claw_R');
      cl?.scale.setScalar(1.45); cr?.scale.setScalar(1.45);
      const idle = 1 - Math.min(1, Math.abs(b.claw) * 2);
      if (cl) cl.rotation.z = Math.sin(b.t * 1.3) * 0.2 * idle + b.claw;
      if (cr) cr.rotation.z = Math.sin(b.t * 1.3 + 1.4) * 0.2 * idle + b.claw * 0.9;
    },
  },

  // ------------------------------------------------------------ THE HOLLOW CHOIR
  // A cathedral of organ pipes on a hunched back. The ribcage parts like two
  // doors over a green heart; the eyeless skull breathes the beam; the pipes
  // throw shots high that rain down.
  choir: {
    name: 'THE HOLLOW CHOIR', model: 'boss_choir', scale: 1.15, fightX: 9.4, yRange: [-4.2, -1.6],
    zones: [
      { at: [-2.1, -0.3], r: 1.15, mul: 1 },    // heart, behind the ribs
      { at: [-3.8, 3.9], r: 1.0, mul: 0.55 },   // skull
      { at: [-2.9, -0.3], r: 1.2, mul: 0.4 },   // ribcage
      { at: [0.4, 0.0], r: 2.9, mul: 0.4 },     // torso
      { at: [0.9, 3.0], r: 1.6, mul: 0.4 },     // shoulders
      { at: [0.9, 6.6], r: 1.9, mul: 0.3 },     // organ pipes
      { at: [-2.6, -3.7], r: 1.0, mul: 0.4 },   // arms
    ],
    schedule: [
      ['rain', 'volley', 'bloom', 'rain'],
      ['bloom', 'rain', 'beam', 'minions', 'volley'],
      ['beam', 'rain', 'bloom', 'rain', 'minions', 'beam'],
    ],
    plates: ['plate_0', 'plate_1', 'plate_2', 'plate_3', 'plate_4', 'plate_5'],
    fling: /^(plate_|crest_|claw_|hose_|pipe_\d+$)/,
    volleySockets: ['vent_0', 'vent_1', 'vent_2', 'vent_3'],
    rainSockets: ['pipe_0', 'pipe_1', 'pipe_2', 'pipe_3', 'pipe_4'],
    minion: 'swarm', minionCount: 5,
    pose(b, m) {
      const ru = m.node('ribs_upper'), rl = m.node('ribs_lower');
      if (ru) ru.rotation.z = -0.95 * b.open + Math.sin(b.t * 2.1) * 0.02;
      if (rl) rl.rotation.z = 0.85 * b.open - Math.sin(b.t * 2.1) * 0.02;
      const skull = m.node('skull');
      if (skull) skull.rotation.z = base(skull).rz + Math.sin(b.t * 0.6) * 0.06 + (b.attack === 'beam' ? -0.12 : 0);
      const jaw = m.node('skull_jaw');
      if (jaw) jaw.rotation.z = base(jaw).rz + (b.attack === 'beam' ? 0.55 : 0.08 + Math.sin(b.t * 3) * 0.04);
      // a slow, heavy breathing sway of the whole body
      const r = m.root;
      r.rotation.z += Math.sin(b.t * 0.4) * 0.025;
    },
  },

  // ------------------------------------------------------------ THE BROOD MOTHER
  // A ribbed egg sac with three hooded lantern heads on long necks and a
  // vertebrae tail curled over her back. The heads lunge and spit; the tail
  // rears and slams its blade down across the screen; the shell parts to
  // birth spore mines — and that's when the heart is open.
  brood: {
    name: 'THE BROOD MOTHER', model: 'boss_brood', scale: 1.3, fightX: 9.0, yRange: [-3.5, 2.5],
    zones: [
      { at: [-0.9, -0.3], r: 1.05, mul: 1 },    // heart, behind the shell
      { socket: 'zhead_0', r: 0.85, mul: 0.6 },
      { socket: 'zhead_1', r: 0.85, mul: 0.6 },
      { socket: 'zhead_2', r: 0.85, mul: 0.6 },
      { at: [0.9, -0.3], r: 2.5, mul: 0.4 },    // sac
      { socket: 'zblade', r: 1.1, mul: 0.25 },  // tail blade (it hurts to touch!)
    ],
    schedule: [
      ['lunge', 'sting', 'sweep', 'bloom'],
      ['sweep', 'minions', 'sting', 'lunge', 'bloom'],
      ['sting', 'lunge', 'sweep', 'bloom', 'minions', 'sweep'],
    ],
    plates: ['plate_0', 'plate_1', 'plate_2', 'plate_3', 'plate_4', 'plate_5'],
    fling: /^(plate_|crest_|shell_|leg_)/,
    volleySockets: ['head_0', 'head_1', 'head_2'],
    minion: 'spore', minionCount: 3,
    pose(b, m) {
      const su = m.node('shell_upper'), sl = m.node('shell_lower');
      if (su) su.rotation.z = -0.85 * b.open;
      if (sl) sl.rotation.z = 0.75 * b.open;
      for (let i = 0; i < 3; i++) {
        const n = m.node(`neck_${i}`);
        if (!n) continue;
        const r0 = base(n);
        const l = b.lunge[i];
        n.rotation.z = r0.rz + Math.sin(b.t * 1.1 + i * 2.1) * 0.07 + b.lungeAim[i] * l;
        n.position.x = r0.x - l * 1.6;
      }
      // tail: a slow ripple down the chain, plus the sweep (rear back, then slam over and down)
      for (let i = 0; i < 10; i++) {
        const t = m.node(`tail_${i}`);
        if (!t) continue;
        const r0 = base(t);
        const ripple = Math.sin(b.t * 1.4 - i * 0.55) * 0.05;
        t.rotation.z = r0.rz + ripple + (i === 0 ? b.sweep * 1.55 : i < 4 ? b.sweep * 0.12 : 0);
      }
    },
  },
};
