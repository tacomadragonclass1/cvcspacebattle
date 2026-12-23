import * as THREE from 'three';
import type { Game, Target } from './Game';
import { instance, ModelInstance, socketWorld } from '../render/Models';
import { Shape } from '../fx/Sprites';
import { ARENA, LOOK, PLAY } from '../render/Stage';
import { BOSSES, BossDef, Attack } from './bossDefs';

/**
 * The guardian engine: health, attacks, shedding sight words, death.
 * WHICH creature it is (model, hit zones, attack cycle, animation) comes from
 * bossDefs.ts; the sector picks one.
 *
 * Every boss guards a core behind something that opens (jaws, ribs, a shell).
 * Most attacks keep it shut; the dangerous ones open it — standing in front is
 * the price of hitting the weak point hard.
 *
 * Every 1/4 of its health it sheds something: two armour plates blow off and a
 * sight word breaks loose with them (plus one more when it dies).
 */
const DROPS = 4;

/** Lights-out fights: seconds the lure glimmers before it flares (the tell), and when the entrance beats fall. */
const TELL = 0.75;
const ENTRANCE = { out: 1.3, lure: 3.0, reveal: 5.4, end: 7.0 };

interface Debris { obj: THREE.Object3D; vx: number; vy: number; vz: number; spin: THREE.Vector3; t: number }

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

export class Boss {
  model: ModelInstance;
  state: 'off' | 'enter' | 'fight' | 'dying' | 'dead' = 'off';
  hp = 1; maxHp = 1;
  x = 30; y = -0.6;
  t = 0;
  private stateT = 0;
  attack: Attack | null = null;
  private attackT = 0;
  private attackIdx = 0; private attackPhase = 0;
  private shotT = 0;
  private sub = 0;
  private rest = 2;
  /** How open the core's guard is (0 shut … 1 wide). */
  open = 0; private openTarget = 0;
  /** Brood: per-head lunge (0..1) and aim angle; tail sweep (-0.4 rear back … 1 slammed down). */
  lunge = [0, 0, 0]; lungeAim = [0, 0, 0]; sweep = 0;
  private sweepTarget = 0; private lungeHead = 0;
  /** Maw grab: claw swing (radians, posed in bossDefs) and the body's surge toward the ship. */
  claw = 0; private clawTarget = 0;
  private surge = 0; private surgeTarget = 0;
  /** Later sectors' guardians are bigger: 1 in sector 1, growing each sector after. */
  private grow = 1;
  def: BossDef = BOSSES.maw;
  private flash = 0;
  private dropsDone = 0;
  private plates: (THREE.Object3D | null)[] = [];
  private fightX = 9.6;
  private debris: Debris[] = [];
  private beam = { warn: 0, fire: 0, y: 0 };
  private aggression = 1;
  /** Fire breath: how far the fire has climbed (-1 none, 0 chest … 1 lips), how wide the mouth is, the neck drawn back, and where it points (radians up/down). */
  fireUp = -1; gape = 0; private gapeTarget = 0; coil = 0; private coilTarget = 0; aim = 0;
  private flame = { on: 0, t: 0, reach: 0 };
  private tint = new THREE.Color(0xff3fb4);
  /** Lights out: is the lure flaring (and the fish hittable) right now, for how long, and how bright is it? */
  lit = true; private litT = 0; private glow = 0;
  private darkY = 0; private darkX = 0; private heartT = 0; private told = false;
  private lairT = false;
  private decoys: { x: number; y: number }[] = [];
  /** Body tilt while it swims up or down, radians. */
  lean = 0; private lastY = 0;
  get name() { return this.def.name; }
  targetsCache: Target[] = [];

  constructor(private g: Game) {
    this.model = instance('boss');
    this.model.root.visible = false;
    g.stage.scene.add(this.model.root);
  }

  get active() { return this.state === 'enter' || this.state === 'fight' || this.state === 'dying'; }
  get phase() { const f = this.hp / this.maxHp; return f > 0.66 ? 0 : f > 0.33 ? 1 : 2; }

  private get S() { return this.def.scale * this.grow; }

  /** Rebuild a fresh boss (models are re-instanced so broken parts come back). */
  start(kind: string, hp: number, tint: number, aggression: number) {
    const g = this.g;
    this.def = BOSSES[kind] ?? BOSSES.maw;
    g.stage.scene.remove(this.model.root);
    this.model = instance(this.def.model);
    g.stage.scene.add(this.model.root);
    this.model.root.scale.setScalar(this.S);
    this.plates = this.def.plates.map((n) => this.model.node(n) ?? null);
    this.grow = g.loop > 0 ? 1.4 : g.sector.boss.size;
    this.model.root.scale.setScalar(this.S);
    // a bigger body sits further right, so its front stays where the fight is
    this.fightX = this.def.fightX + (this.grow - 1) * 4.5;
    this.lunge = [0, 0, 0]; this.sweep = 0; this.sweepTarget = 0;
    this.claw = this.clawTarget = this.surge = this.surgeTarget = 0;
    this.tint.setHex(tint);
    this.hp = this.maxHp = hp * (1 + g.loop * 0.3);
    this.aggression = aggression * (1 + g.loop * 0.15);
    this.x = 30; this.y = (this.def.yRange[0] + this.def.yRange[1]) / 2; this.t = 0;
    this.state = 'enter'; this.stateT = 0;
    this.attack = null; this.attackIdx = 0; this.attackPhase = 0; this.rest = 1.5;
    this.dropsDone = 0; this.open = 0; this.openTarget = 0;
    this.beam.warn = this.beam.fire = 0;
    this.fireUp = -1; this.gape = this.gapeTarget = this.coil = this.coilTarget = this.aim = 0;
    this.flame = { on: 0, t: 0, reach: 0 };
    this.model.root.visible = true;
    this.lit = !this.def.lightsOut; this.litT = 0; this.glow = 0; this.heartT = 0; this.told = false;
    this.lairT = true;
    this.decoys = []; this.lean = 0; this.lastY = this.y; this.sub = 0;
    this.darkY = this.y; this.darkX = 0;
    if (this.def.lightsOut) this.model.root.visible = false;
    else g.audio.roar();
  }

  /** Damage-able circles in world space; cached per frame by Game. */
  targets(): Target[] {
    if (this.state !== 'fight' || !this.lit) return [];
    const out: Target[] = [];
    const S = this.S;
    this.model.root.updateMatrixWorld(true);
    this.def.zones.forEach((z, i) => {
      const core = i === 0;
      const m = core ? (0.35 + this.open * 2.2) : z.mul;
      let x: number, y: number;
      if (z.socket) { socketWorld(this.model, z.socket, tmp); x = tmp.x; y = tmp.y; }
      else if (z.node) { this.nodePoint(z.node, z.off!, tmp); x = tmp.x; y = tmp.y; }
      else { x = this.x + z.at![0] * S; y = this.y + z.at![1] * S; }
      out.push({ x, y, r: z.r * S, group: this, hit: (dmg, hx, hy) => this.damage(dmg * m, hx, hy, core) });
    });
    return out;
  }

  /** World position of a point given in a node's own space (e.g. a claw tip). */
  private nodePoint(name: string, off: [number, number], out: THREE.Vector3) {
    const n = this.model.node(name);
    if (!n) return out.set(this.x, this.y, 0);
    n.updateWorldMatrix(true, false);
    return n.localToWorld(out.set(off[0], off[1], 0));
  }

  private damage(d: number, hx: number, hy: number, core: boolean) {
    if (this.state !== 'fight' || !this.lit) return;
    const g = this.g;
    this.hp -= d;
    this.flash = Math.min(0.6, this.flash + (core ? 0.25 : 0.08));
    g.particles.burst(hx, hy, core ? (this.def.fire ? 0xffe080 : 0xff5fd0) : 0xffa860, core ? 9 : 5, core ? 12 : 8, 0.25, 0.4);
    if (core) g.particles.emit(hx, hy, 1, 0, 0, 0.15, 2.2, 0xffffff, 2, Shape.Flare);
    g.audio.bossHit();
    g.addScore(Math.round(d * 10), hx, hy, true);
    // shed a sight word every 1/4 of health (two armour plates blow off each time)
    while (this.dropsDone < DROPS - 1 && this.hp <= this.maxHp * (1 - (this.dropsDone + 1) / DROPS)) {
      this.shed(this.dropsDone);
      this.dropsDone++;
    }
    if (this.hp <= 0) this.die();
  }

  private shed(i: number) {
    const g = this.g;
    let px = this.x, py = this.y + 1;
    for (const k of [(i * 2) % 6, (i * 2 + 1) % 6]) {
      const plate = this.plates[k];
      if (!plate || !plate.parent) continue;
      plate.getWorldPosition(tmp);
      px = tmp.x; py = tmp.y;
      this.fling(plate, -3 - Math.random() * 4, (Math.random() - 0.3) * 6);
      this.plates[k] = null;
      g.particles.explosion(px, py, 0.8, this.tint.getHex(), 0xffb060);
      g.audio.explode(false);
      g.stage.addShake(0.35);
    }
    g.tokens.spawn(px, py, -4 - Math.random() * 3, (Math.random() - 0.5) * 6);
  }

  private fling(obj: THREE.Object3D, vx: number, vy: number) {
    this.g.stage.scene.attach(obj);
    this.debris.push({
      obj, vx, vy, vz: 2 + Math.random() * 4, t: 0,
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6),
    });
  }

  private die() {
    const g = this.g;
    this.state = 'dying';
    this.stateT = 0;
    this.attack = null;
    this.beam.warn = this.beam.fire = 0;      // killed mid-beam: it used to stay on until the last blast
    this.flame.on = 0; this.gapeTarget = 0.7; this.coilTarget = 0;
    this.openTarget = 1;
    this.sweepTarget = 0;
    this.surgeTarget = 0; this.clawTarget = 0;
    g.shots.clearEnemy();
    g.slowmo(0.35, 1.1);
    g.audio.explode(true);
  }

  update(dt: number) {
    const g = this.g;
    this.updateDebris(dt);
    if (this.relief > 0) {
      // it's dead: the lights come back
      this.relief = Math.max(0, this.relief - dt / 1.6);
      const D = g.stage.darkness;
      D.dark = this.relief; D.power = 2.6 * this.relief;
    }
    if (this.state === 'off' || this.state === 'dead') return;
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt * 9);

    if (this.state === 'enter' && this.def.lightsOut) this.enterDark();
    else if (this.state === 'enter') {
      const k = Math.min(1, this.stateT / 3.4);
      const e = 1 - Math.pow(1 - k, 3);
      this.x = 30 + (this.fightX - 30) * e;
      if (Math.random() < 0.3) g.stage.addShake(0.05);
      if (this.def.fire) this.gapeTarget = this.stateT > 1.6 && this.stateT < 3 ? 1 : 0;      // it announces itself
      if (k >= 1) { this.state = 'fight'; this.stateT = 0; }
    } else if (this.state === 'fight') {
      this.fight(dt);
    } else if (this.state === 'dying') {
      this.dying(dt);
    }
    this.pose(dt);
    if (this.def.lightsOut) this.lightUp(dt);
  }

  // ---------------------------------------------------------------- lights out
  /**
   * The entrance: the lights stutter and die, a heartbeat in the black, one small
   * lonely light drifts in... and then it flares and you see what is holding it.
   */
  private enterDark() {
    const g = this.g, T = this.stateT, E = ENTRANCE, D = g.stage.darkness;
    // two sags, then gone. Slow on purpose: nothing here may ever strobe.
    const sag = (at: number, w: number, a: number) => a * Math.max(0, 1 - Math.abs(T - at) / w);
    D.dark = Math.min(1, Math.max(sag(0.3, 0.25, 0.6), sag(0.8, 0.2, 0.75), THREE.MathUtils.smoothstep(T, 1.0, E.out)));
    const beat = (i: number, at: number) => T >= at && this.sub === i && !!++this.sub;
    if (beat(0, 0.75)) g.audio.powerDown(E.reveal - 0.75);
    if (beat(1, 1.7)) { g.audio.heartbeat(); g.hud.banner('LIGHTS OUT', 'You can only hit it when it glows', 2.8); }
    if (T > 1.5 && this.lairT) { this.lairT = false; g.course.enterLair(); }
    if (beat(2, 2.6)) g.audio.heartbeat();
    if (beat(3, E.lure)) { this.model.root.visible = true; g.audio.lureTell(); }
    if (beat(4, 3.7)) g.audio.heartbeat(0.55);
    if (beat(5, 4.6)) g.audio.heartbeat(0.6);
    const k = THREE.MathUtils.smootherstep(T, E.lure - 0.4, E.reveal - 0.3);
    this.x = this.fightX + 9 * (1 - k);
    this.y += Math.sin(this.t * 1.1) * 0.006;
    if (beat(6, E.reveal)) {
      this.openTarget = 1;
      this.flare(true);
      g.audio.roar();
      g.stage.addShake(0.7);
      g.hud.bossBar(true, this.name);
      g.audio.intensity = 1;
    }
    if (T >= E.end) { this.openTarget = 0; this.flare(false); this.state = 'fight'; this.stateT = 0; this.rest = 1.9; this.goDark(); }
  }

  /** Lure on / off. Everything about being lit hangs off this one switch. */
  private flare(on: boolean) {
    if (!this.def.lightsOut || this.lit === on) return;
    this.lit = on; this.litT = 0;
    if (on) this.g.audio.lampOn(); else this.g.audio.lampOff();
  }

  /** The light is gone: pick somewhere else to come back, well away from here. */
  private goDark() {
    if (!this.def.lightsOut) return;
    const extra = ARENA.halfH - (PLAY.halfH + LOOK), [a, b] = this.def.yRange;
    const lo = a - extra, hi = b + extra;
    const step = (4 + Math.random() * 4) * (Math.random() < 0.5 ? -1 : 1);
    this.darkY = this.y + step > hi || this.y + step < lo ? this.y - step : this.y + step;
    this.darkY = THREE.MathUtils.clamp(this.darkY, lo, hi);
    this.darkX = Math.random() * 2.5;
    this.told = false; this.heartT = 0.35;
    this.decoys = [];
  }

  /** Every frame: the lamp, the small lights that keep the game readable, and the ship's shadow. */
  private lightUp(dt: number) {
    const g = this.g, D = g.stage.darkness, p = g.player, s = g.sprites;
    this.litT += dt;
    const tell = this.told && !this.lit;
    const entering = this.state === 'enter' && !this.lit && this.stateT > ENTRANCE.lure;
    const want = this.lit ? 1 : tell || entering ? 0.13 : 0;
    this.glow += (want - this.glow) * (1 - Math.exp(-dt * (this.lit ? 16 : tell || entering ? 5 : 24)));
    if (this.state === 'dying') {
      // the lure burns out: brighter and brighter until it takes the dark with it
      const k = Math.min(1, this.stateT / 2.4);
      D.power = 1 + k * k * 1.6; D.radius = 11 + k * 14; D.dark = 1;
    } else {
      D.power = this.glow * (1 + (this.lit ? 0.35 * Math.exp(-this.litT * 5) : 0));
      D.radius = this.lit ? 11 : 1.6;
      if (this.state === 'fight') D.dark = 1;
    }
    this.model.root.updateMatrixWorld(true);
    socketWorld(this.model, 'lure', D.pos);
    D.ship.set(p.alive ? p.x : -100, p.y);
    for (const l of this.model.living) l.uFlare.value = Math.min(1, D.power);

    // just enough to play by: the ship, the word it carries, sight words, small fry
    if (D.dark < 0.05) return;
    if (p.alive) s.light(p.x, p.y, 3.0, 0.34);
    for (const m of g.trail.muzzles()) if (m) s.light(m.x, m.y, 1.8, 0.3);
    for (const w of g.wingmen) s.light(w.x, w.y, 1.6, 0.25);
    for (const k of g.tokens.list) s.light(k.x, k.y, 3.2, 0.85);
    for (const e of g.enemies.list) if (e.alive) s.light(e.x, e.y, 2.0, 0.3);
    // the bait: later on, false lures glimmer along with the real one
    if (tell || entering) {
      const c = D.color, a = this.glow / 0.13;
      const orb = (x: number, y: number) => {
        s.push(x, y, 0.5, 1.5, 1.5, 0, c.r * 0.9, c.g * 0.9, c.b * 0.9, 0.85 * a, Shape.Orb);
        s.push(x, y, 0.5, 5, 5, 0, c.r * 0.1, c.g * 0.1, c.b * 0.1, 0.8 * a, Shape.Orb);
      };
      orb(D.pos.x, D.pos.y);
      for (const d of this.decoys) { d.x -= dt * 0.4; orb(d.x, d.y + Math.sin(this.t * 1.9 + d.x) * 0.25); }
    }
  }

  private fight(dt: number) {
    const g = this.g, p = g.player;
    const dark = !!this.def.lightsOut && !this.lit;
    // movement: slow bob, track the player loosely (strongly while aiming the beam)
    // In the opened-up boss arena the range stretches with it, and the guardian
    // drifts after the ship, so moving up and down drags the whole fight along.
    const extra = ARENA.halfH - (PLAY.halfH + LOOK);
    const lo = this.def.yRange[0] - extra, hi = this.def.yRange[1] + extra;
    const mid = (lo + hi) / 2, amp = (hi - lo) / 2;
    let trackY = (mid + Math.sin(this.t * 0.45) * amp * 0.6) * 0.5 + (p.alive ? p.y : mid) * 0.5;
    let follow = 0.8;
    // the beam aims by moving the whole body so the mouth lines up with the ship
    if (this.beam.warn > 0.6) { socketWorld(this.model, 'mouth', tmp); trackY = this.y + (p.y - tmp.y); follow = 3; }
    // the grab lines the claw tips up with the ship
    if (this.attack === 'grab' && this.attackT * this.aggression < 1.1) { this.nodePoint('claw_L', [-2.0, -1.2], tmp); trackY = this.y + (p.y - tmp.y); follow = 2.5; }
    // the dragon rises or sinks to bring its mouth level while the fire climbs, then only its neck follows
    if (this.attack === 'breath' && !this.flame.on) { socketWorld(this.model, 'mouth', tmp); trackY = this.y + (p.y - tmp.y); follow = 1.8; }
    else if (this.flame.on) { trackY = this.y; }
    // unseen, it swims to a new spot; then holds still for the tell, so the light comes on where the glimmer was
    if (dark) { trackY = this.told ? this.y : this.darkY; follow = 2.6; }
    // the bite follows the ship's height until it commits
    if (this.attack === 'chomp') { let jaws = this.y - 0.8;
      if (this.def.fire) { socketWorld(this.model, 'mouth', tmp); jaws = tmp.y; }
      trackY = this.y + (p.y - jaws); follow = this.attackT * this.aggression < 0.85 ? 2.2 : 0; }
    this.y += (THREE.MathUtils.clamp(trackY, lo, hi) - this.y) * (1 - Math.exp(-dt * follow));
    this.surge += (this.surgeTarget - this.surge) * (1 - Math.exp(-dt * (this.surgeTarget < this.surge ? 7 : 2.5)));
    this.x = this.fightX + Math.sin(this.t * 0.31) * 0.8 + this.surge + this.darkX;
    this.darkX *= Math.exp(-dt * (this.lit ? 1.5 : 0));
    this.lean += (THREE.MathUtils.clamp((this.y - this.lastY) / Math.max(dt, 1e-3) * -0.03, -0.22, 0.22) - this.lean) * (1 - Math.exp(-dt * 5));
    this.lastY = this.y;

    // contact damage
    // body contact: one hit, and a shove away from the boss (no repeated draining)
    // (a fish that has only just lit up can't hurt you yet: you couldn't have seen it)
    const solid = !this.def.lightsOut || (this.lit && this.litT > 0.5);
    if (p.alive && solid) for (const z of this.targetsCache) if (Math.hypot(z.x - p.x, z.y - p.y) < z.r * 0.85 + p.hitR) { p.damage(1); p.knockback(p.x - z.x - 0.5, p.y - z.y); break; }
    for (const z of this.targetsCache) g.hitWingmen(z.x, z.y, z.r * 0.85);

    if (this.attack === null) {
      this.openTarget = 0;
      this.sweepTarget = 0;
      this.gapeTarget = 0; this.coilTarget = 0;
      this.rest -= dt;
      if (dark) {
        if ((this.heartT -= dt) <= 0 && !this.told) { this.heartT = 0.95 - this.phase * 0.15; g.audio.heartbeat(0.3 + this.phase * 0.1); }
        if (!this.told && this.rest <= TELL) {
          this.told = true;
          g.audio.lureTell();
          for (let i = 0; i < this.phase; i++) {
            const sy = (i ? -1 : 1) * (this.y > 0 ? -1 : 1);
            this.decoys.push({ x: this.x - 6 + Math.random() * 5, y: this.y + 3 + sy * (5 + Math.random() * 2) });
          }
        }
      }
      if (this.rest <= 0) {
        // the angler opens every phase with that phase's new trick
        if (this.def.lightsOut && this.phase !== this.attackPhase) { this.attackPhase = this.phase; this.attackIdx = 0; }
        const list = this.def.schedule[this.phase];
        this.attack = list[this.attackIdx++ % list.length];
        this.attackT = 0; this.sub = 0; this.shotT = 0;
        this.flare(true);
        if (this.attack === 'beam') { this.beam.warn = 1.6; g.audio.charge(1.6); }
      }
      return;
    }
    this.attackT += dt;
    const speedUp = this.aggression * (1 + this.phase * 0.25);
    switch (this.attack) {
      case 'bloom': {
        this.openTarget = 1;
        const waves = (this.def.lightsOut ? 2 : 3) + this.phase;      // light comes in short, sharp looks
        this.shotT -= dt;
        if (this.attackT > 0.5 && this.shotT <= 0 && this.sub < waves) {
          this.shotT = 0.6 / speedUp;
          socketWorld(this.model, 'core', tmp);
          const n = 8 + this.phase * 2;
          const off = this.sub * 0.31;
          for (let i = 0; i < n; i++) {
            const a = off + (i / n) * Math.PI * 2;
            g.shots.add({ team: 'enemy', kind: this.def.fire ? 'lava' : 'orb', x: tmp.x, y: tmp.y, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, r: 0.3, dmg: 1, life: 6 });
          }
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.3, 3.5, this.tint, 3, Shape.Flare);
          g.rings.push({ x: tmp.x, y: tmp.y, t: 0, dur: 0.4, size: 3, color: this.tint.getHex() });
          g.audio.scatter();
          this.sub++;
        }
        if (this.sub >= waves && this.shotT < (this.def.lightsOut ? -0.1 : -0.6)) this.endAttack();
        break;
      }
      case 'breath': {
        // THE EMBER WYRM: the fire lights in the chest and climbs the neck (the tell, and the
        // heart is bare), then a long roaring cone that turns slowly after the ship
        this.openTarget = 1;
        const wind = 1.75 / Math.sqrt(speedUp), F = this.flame;
        const at = (rate: number) => {
          socketWorld(this.model, 'mouth', tmp);
          const want = THREE.MathUtils.clamp(Math.atan2(tmp.y - p.y, Math.max(3, tmp.x - p.x)), -0.42, 0.42);
          this.aim += THREE.MathUtils.clamp(want - this.aim, -rate * dt, rate * dt);
        };
        if (this.attackT < wind) {
          const k = this.attackT / wind;
          if (this.sub === 0) { this.sub = 1; g.audio.rumble(wind); g.audio.charge(wind); }
          this.fireUp = k; this.coilTarget = 1; this.gapeTarget = k > 0.7 ? 0.45 : 0;
          at(0.5);
        } else {
          if (this.sub === 1) { this.sub = 2; F.t = 0; F.on = 1.9 + this.phase * 0.35; g.audio.fireBreath(F.on + 0.2); g.stage.addShake(0.45); }
          F.on -= dt; F.t += dt;
          this.fireUp = 1; this.coilTarget = -0.35; this.gapeTarget = 1;
          at(0.2 + this.phase * 0.05);
          F.reach = Math.min(30, F.t * 46);
          if (Math.random() < 0.3) g.stage.addShake(0.05);
          if (p.alive && this.inFlame(p.x, p.y, p.hitR)) p.damage(1);
          for (const w of [...g.wingmen]) if (this.inFlame(w.x, w.y, 0.3)) g.hitWingmen(w.x, w.y, 0.1);
          if (F.on <= 0) { F.on = 0; this.endAttack(); }
        }
        break;
      }
      case 'volley': {
        if (this.def.fire) {
          // fireballs, spat in twos: the head draws back before each one
          this.openTarget = 0.25;
          const n = 5 + this.phase, gap = (this.sub % 2 ? 0.75 : 0.4) / speedUp;
          this.shotT += dt;
          this.coilTarget = this.shotT < gap * 0.6 ? 0.7 : -0.3; this.gapeTarget = this.shotT > gap * 0.4 ? 0.8 : 0.35;
          if (this.sub >= n) { if (this.shotT > 0.5) this.endAttack(); break; }
          if (this.shotT >= gap && this.attackT > 0.5) {
            this.shotT = 0; this.sub++;
            socketWorld(this.model, 'mouth', tmp);
            const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
            g.shots.add({ team: 'enemy', kind: 'fireball', x: tmp.x, y: tmp.y, vx: dx / d * 10.5, vy: dy / d * 10.5, r: 0.48, dmg: 1, life: 5 });
            g.particles.burst(tmp.x, tmp.y, 0xff8a28, 8, 7, 0.3, 0.35);
            g.audio.scatter();
          }
          break;
        }
        this.openTarget = this.def.lightsOut ? 0.45 : 0.15;
        const needles = this.def.lightsOut ? 8 : 12;
        this.shotT -= dt;
        if (this.shotT <= 0 && this.sub < needles && (!this.def.lightsOut || this.attackT > 0.45)) {
          this.shotT = (this.sub % 4 === 3 ? 0.55 : 0.14) / speedUp;
          const vs = this.def.volleySockets;
          socketWorld(this.model, vs[this.sub % vs.length], tmp);
          const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
          g.shots.add({ team: 'enemy', kind: 'needle', x: tmp.x, y: tmp.y, vx: dx / d * 11, vy: dy / d * 11, r: 0.28, dmg: 1, life: 5 });
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.15, 1.4, 0xff9040, 3, Shape.Flare);
          g.audio.hit();
          this.sub++;
        }
        if (this.sub >= needles && this.shotT <= 0) this.endAttack();
        break;
      }
      case 'beam': {
        this.openTarget = 0.6;
        socketWorld(this.model, 'mouth', tmp);
        if (this.beam.warn > 0) {
          this.beam.warn -= dt;
          this.beam.y = tmp.y;
          if (this.beam.warn <= 0) { this.beam.fire = 1.0; g.audio.beam(); g.stage.addShake(0.5); }
        } else if (this.beam.fire > 0) {
          this.beam.fire -= dt;
          if (p.alive && Math.abs(p.y - this.beam.y) < 1.0 && p.x < tmp.x) p.damage(1);
          for (const w of [...g.wingmen]) if (Math.abs(w.y - this.beam.y) < 1.0 && w.x < tmp.x) g.hitWingmen(w.x, w.y, 0.1);
          if (this.beam.fire <= 0) this.endAttack();
        }
        break;
      }
      case 'minions': {
        // the guard opens to let them out: the core is exposed while it births
        this.openTarget = this.def.minion === 'spore' || this.def.lightsOut ? 0.9 : 0.3;
        this.shotT -= dt;
        const n = this.def.minionCount;
        if (this.attackT > 0.4 && this.shotT <= 0 && this.sub < n) {
          this.shotT = 0.4;
          socketWorld(this.model, this.def.minionSocket ?? (this.def.minion === 'spore' ? 'core' : 'tail'), tmp);
          if (this.def.minion === 'spore') {
            g.enemies.spawn('spore', tmp.x - 1, tmp.y, { baseY: tmp.y + (this.sub - (n - 1) / 2) * 3.2, amp: 0.6, freq: 1, phase: this.sub });
          } else {
            g.enemies.spawn(this.def.minion, tmp.x, tmp.y, { baseY: this.def.lightsOut ? tmp.y + (this.sub - 1.5) * 1.6 : tmp.y - 2 - this.sub * 1.5, amp: 2.2, freq: 1.8, phase: this.sub });
          }
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.3, 2.5, this.tint, 2.5, Shape.Flare);
          this.sub++;
        }
        if (this.sub >= n && this.shotT <= -0.6) this.endAttack();
        break;
      }
      case 'rain': {
        // the organ pipes light up one by one, then throw shots high; they fall across the screen
        this.openTarget = this.def.fire ? 0.3 : 0.1;
        this.gapeTarget = this.def.fire ? 0.7 : 0;
        if (this.def.fire && this.sub === 0) g.audio.erupt();
        this.shotT -= dt;
        const rs = this.def.rainSockets ?? ['core'];
        const total = 7 + this.phase * 3;
        if (this.shotT <= 0 && this.sub < total) {
          this.shotT = 0.32 / speedUp;
          socketWorld(this.model, rs[this.sub % rs.length], tmp);
          const reach = 4 + Math.random() * 18;             // how far left this one lands
          const vy = 10 + Math.random() * 3, ay = -11;
          const tFlight = (vy + Math.sqrt(vy * vy + 2 * -ay * Math.max(0, tmp.y + 8))) / -ay;
          g.shots.add({ team: 'enemy', kind: this.def.fire ? 'lava' : 'orb', x: tmp.x, y: tmp.y, vx: -reach / tFlight, vy, ay, r: 0.32, dmg: 1, life: 6 });
          g.particles.emit(tmp.x, tmp.y, 1, 0, 2, 0.35, 2.2, this.tint, 3, Shape.Flare);
          g.audio.hit();
          this.sub++;
        }
        if (this.sub >= total && this.shotT < -0.8) this.endAttack();
        break;
      }
      case 'lunge': {
        // each head in turn: draw back, aim at the ship, snap forward and spit
        this.openTarget = 0.1;
        const per = 1.25 / speedUp;
        const h = Math.floor(this.attackT / per);
        if (h >= 3) { this.lunge = [0, 0, 0]; this.endAttack(); break; }
        const k = (this.attackT % per) / per;
        socketWorld(this.model, `head_${h}`, tmp);
        // aim: rotate the neck so the head points toward the ship's height
        this.lungeAim[h] = THREE.MathUtils.clamp((p.y - tmp.y) * -0.04, -0.3, 0.3);
        this.lunge[h] = k < 0.45 ? -0.25 * (k / 0.45) : k < 0.6 ? -0.25 + 1.25 * ((k - 0.45) / 0.15) : 1 - (k - 0.6) / 0.4;
        if (k >= 0.6 && this.sub === h) {
          this.sub++;
          const dx = p.x - tmp.x, dy = p.y - tmp.y, d = Math.hypot(dx, dy) || 1;
          for (const sp of [-0.18, 0, 0.18]) {
            const a = Math.atan2(dy, dx) + sp;
            g.shots.add({ team: 'enemy', kind: 'needle', x: tmp.x, y: tmp.y, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12, r: 0.28, dmg: 1, life: 5 });
          }
          g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.2, 2.2, this.tint, 3, Shape.Flare);
          g.audio.scatter();
        }
        break;
      }
      case 'grab': {
        // THE MAW's pincers: rear back with claws raised (the tell), lunge at the
        // ship and snap them shut, then haul back
        this.openTarget = 0.5;
        const T = this.attackT * speedUp;
        if (T < 1.1) {
          this.surgeTarget = 1.8; this.clawTarget = -1.0;
          if (this.sub === 0) { this.sub = 1; g.audio.charge(1.1); }
        } else if (T < 1.75) {
          this.surgeTarget = -9 * this.grow;
          this.clawTarget = T < 1.4 ? -1.1 : 0.55;
          if (this.sub === 1 && T >= 1.4) { this.sub = 2; g.audio.scatter(); g.stage.addShake(0.35); }
        } else if (T < 3.0) { this.surgeTarget = 0; this.clawTarget = 0; }
        else this.endAttack();
        break;
      }
      case 'chomp': {
        // THE LAST LIGHT's bite: jaws gape and draw back (the tell, and the best shot at its
        // heart), then the whole fish comes at you, and the light goes out as the teeth meet
        const T = this.attackT * speedUp;
        if (T < 0.95) {
          this.openTarget = 1.15; this.surgeTarget = 2.4; this.gapeTarget = 1; this.coilTarget = 1;
          if (this.sub === 0) { this.sub = 1; g.audio.charge(0.95); }
        } else if (T < 1.42) {
          this.surgeTarget = -10.5; this.coilTarget = -0.6;
          if (this.sub === 1) { this.sub = 2; g.audio.roar(); }
        } else {
          this.openTarget = 0; this.open = 0.05; this.gape = this.gapeTarget = 0;
          g.audio.chomp(); g.stage.addShake(0.6);
          this.endAttack();
        }
        break;
      }
      case 'sting': {
        // THE BROOD MOTHER's tail: rear back, whip over her back and spit a fan from the blade
        this.openTarget = 0.2;
        const T = this.attackT * speedUp;
        if (T < 0.9) { this.sweepTarget = -0.5; if (this.sub === 0) { this.sub = 1; g.audio.charge(0.9); } }
        else if (T < 1.6) {
          this.sweepTarget = 0.55;
          if (this.sub === 1 && T > 1.15) {
            this.sub = 2;
            socketWorld(this.model, 'blade', tmp);
            const a0 = Math.atan2(p.y - tmp.y, p.x - tmp.x);
            for (let i = -2; i <= 2; i++) {
              const a = a0 + i * 0.16;
              g.shots.add({ team: 'enemy', kind: 'needle', x: tmp.x, y: tmp.y, vx: Math.cos(a) * 11, vy: Math.sin(a) * 11, r: 0.28, dmg: 1, life: 5 });
            }
            g.particles.emit(tmp.x, tmp.y, 1, 0, 0, 0.25, 2.6, this.tint, 2.2, Shape.Flare);
            g.audio.scatter();
          }
        } else if (T < 2.4) this.sweepTarget = 0;
        else this.endAttack();
        break;
      }
      case 'sweep': {
        // rear the tail back (the tell), slam it over and down across the screen, haul it back
        this.openTarget = 0.2;
        const T = this.attackT * speedUp;
        if (T < 1.0) { this.sweepTarget = -0.45; if (this.sub === 0) { this.sub = 1; g.audio.charge(1.0); } }
        else if (T < 1.9) { this.sweepTarget = 1; if (this.sub === 1) { this.sub = 2; g.audio.beam(); } }
        else if (T < 3.0) this.sweepTarget = 0;
        else this.endAttack();
        if (this.sub === 2 && T > 1.25 && T < 1.5) g.stage.addShake(0.08);
        break;
      }
    }
  }

  /** Is this point (with radius r) in the dragon's fire? A cone from the mouth, only as long as the fire has got. */
  private inFlame(x: number, y: number, r: number) {
    if (this.flame.on <= 0) return false;
    socketWorld(this.model, 'mouth', tmp2);
    const dx = x - tmp2.x, dy = y - tmp2.y, ca = -Math.cos(this.aim), sa = -Math.sin(this.aim);
    const along = dx * ca + dy * sa, off = Math.abs(dx * sa - dy * ca);
    return along > 0 && along < this.flame.reach && off < 0.45 + along * 0.075 + r * 0.6;
  }

  private endAttack() {
    this.attack = null;
    this.surgeTarget = 0; this.clawTarget = 0;
    this.rest = (1.6 - this.phase * 0.3) / this.aggression;
    if (this.def.lightsOut) { this.rest = 1.9 - this.phase * 0.1; this.flare(false); this.goDark(); }
  }

  private dying(dt: number) {
    const g = this.g;
    this.y += Math.sin(this.stateT * 40) * 0.02;
    // in the dark a whole fish flickering white is a strobe: it throbs slowly instead
    this.flash = this.def.lightsOut || this.def.fire ? 0.12 + 0.12 * Math.sin(this.stateT * 6) : 0.5 + Math.random() * 0.5;
    if (Math.random() < dt * 9) {
      const z = this.targetsCache.length ? this.targetsCache[Math.floor(Math.random() * this.targetsCache.length)] : { x: this.x, y: this.y, r: 2 };
      const x = z.x + (Math.random() - 0.5) * z.r * 2, y = z.y + (Math.random() - 0.5) * z.r * 2;
      g.particles.explosion(x, y, 0.7 + Math.random() * 0.6, this.tint.getHex(), 0xffc070);
      g.audio.explode(false);
      g.stage.addShake(0.3);
    }
    if (this.stateT > 2.4) {
      // the final blast
      socketWorld(this.model, 'core', tmp);
      g.particles.explosion(tmp.x, tmp.y, 3.2, this.tint.getHex(), 0xffe0b0);
      for (let i = 0; i < 3; i++) g.rings.push({ x: tmp.x, y: tmp.y, t: -i * 0.12, dur: 0.9, size: 16 + i * 8, color: i ? this.tint.getHex() : 0xffffff });
      g.flash(this.def.lightsOut || this.def.fire ? 0.6 : 0.9, 0xffffff);     // gentler out of the dark
      g.stage.addShake(1.2);
      g.audio.explode(true);
      // throw every detachable part
      const parts: THREE.Object3D[] = [];
      this.model.root.traverse((o) => { if (this.def.fling.test(o.name) && o.parent) parts.push(o); });
      for (const o of parts) {
        o.getWorldPosition(tmp2);
        const dx = tmp2.x - tmp.x, dy = tmp2.y - tmp.y, d = Math.hypot(dx, dy) || 1;
        this.fling(o, dx / d * (6 + Math.random() * 8), dy / d * (6 + Math.random() * 8));
      }
      for (let i = 0; i < 1; i++) {
        const a = Math.random() * Math.PI * 2;
        g.tokens.spawn(tmp.x, tmp.y, Math.cos(a) * 5 - 3, Math.sin(a) * 5);
      }
      this.model.root.visible = false;
      this.state = 'dead';
      this.relief = this.def.lightsOut ? 1 : 0;
      g.course.leaveLair();
      g.addScore(5000, tmp.x, tmp.y);
      g.onBossDefeated();
    }
  }

  private pose(dt: number) {
    const g = this.g, m = this.model, r = m.root;
    this.open += (this.openTarget - this.open) * (1 - Math.exp(-dt * 6));
    this.claw += (this.clawTarget - this.claw) * (1 - Math.exp(-dt * (this.clawTarget > this.claw ? 14 : 5)));
    // the sweep slams fast and hauls back slow
    const sk = this.sweepTarget > this.sweep ? 9 : 2.2;
    this.sweep += (this.sweepTarget - this.sweep) * (1 - Math.exp(-dt * sk));
    for (let i = 0; i < 3; i++) if (this.attack !== 'lunge') this.lunge[i] *= Math.exp(-dt * 5);
    r.position.set(this.x, this.y, 0);
    r.rotation.set(0.12, 0.22 + Math.sin(this.t * 0.5) * 0.05, Math.sin(this.t * 0.7) * 0.04);
    const ease = (v: number, to: number, k: number) => v + (to - v) * (1 - Math.exp(-dt * k));
    this.gape = ease(this.gape, this.gapeTarget, 9);
    this.coil = ease(this.coil, this.coilTarget, this.coilTarget < this.coil ? 9 : 3);
    if (this.attack !== 'breath') {
      this.aim = ease(this.aim, 0, 2);
      if (this.fireUp > -1) { this.fireUp -= dt * 2.4; if (this.fireUp < -0.3) this.fireUp = -1; }   // it goes back down
    }
    this.def.pose(this, m, dt);
    if (this.def.fire) this.drawFlame(dt);
    m.flash((this.def.fire ? 0.45 : 1) * this.flash * 0.8);
    const pulse = 2.6 + Math.sin(this.t * 5) * 0.8 + this.open * 1.8 + this.flash * 3;
    for (const mat of m.mats.get('core') ?? []) (mat as THREE.MeshBasicMaterial).color.copy(this.tint).multiplyScalar(pulse);

    // core glow + beam visuals
    const s = g.sprites;
    socketWorld(m, 'core', tmp);
    if (!this.def.lightsOut) s.push(tmp.x, tmp.y, tmp.z + 0.5, 2.4 + this.open * 1.6, 2.4 + this.open * 1.6, 0, this.tint.r * 0.9, this.tint.g * 0.9, this.tint.b * 0.9, 0.5 + this.open * 0.3, Shape.Orb);
    if (this.beam.warn > 0 || this.beam.fire > 0) {
      socketWorld(m, 'mouth', tmp);
      const len = tmp.x + PLAY.halfW + 4;
      const cx = tmp.x - len / 2;
      if (this.beam.warn > 0) {
        // telegraph: thin flickering line + charging orb
        const a = 0.35 + 0.35 * Math.sin(this.t * 30);
        s.push(cx, this.beam.y, 0.5, len, 0.12, 0, 3, 0.4, 0.6, a, Shape.Bolt);
        const k = 1 - this.beam.warn / 1.6;
        s.push(tmp.x, tmp.y, 0.6, 1 + k * 3, 1 + k * 3, 0, this.tint.r * 3, this.tint.g * 3, this.tint.b * 3, 1, Shape.Orb);
        if (Math.random() < 0.6) {
          const a2 = Math.random() * 6.28;
          g.particles.emit(tmp.x + Math.cos(a2) * 3, tmp.y + Math.sin(a2) * 3, 0.5, -Math.cos(a2) * 8, -Math.sin(a2) * 8, 0.35, 0.3, this.tint, 3, Shape.Spark, { stretch: 0.08, drag: 0 });
        }
      } else {
        const w = 1.9 * Math.min(1, this.beam.fire * 4) * (0.9 + Math.random() * 0.2);
        s.push(cx, this.beam.y, 0.5, len, w * 1.8, 0, this.tint.r * 2, this.tint.g * 2, this.tint.b * 2, 0.8, Shape.Bolt);
        s.push(cx, this.beam.y, 0.55, len, w * 0.6, 0, 4, 3.5, 4, 1, Shape.Bolt);
        g.particles.burst(-PLAY.halfW + Math.random() * 3, this.beam.y, this.tint.getHex(), 1, 6, 0.3, 0.3);
      }
    }
    // damaged: smoke and fire leak from the hull as health drops
    const dmg = 1 - this.hp / this.maxHp;
    if (this.state === 'fight' && this.lit && Math.random() < dt * dmg * 14) {
      const z = this.targetsCache[1 + Math.floor(Math.random() * Math.max(1, this.targetsCache.length - 1))] ?? { x: this.x, y: this.y, r: 2 };
      const x = z.x + (Math.random() - 0.5) * z.r, y = z.y + (Math.random() - 0.5) * z.r;
      g.particles.emit(x, y, 0.8, -2 - Math.random() * 2, 1 + Math.random(), 0.8, 0.5, 0xff8a30, 2.4, Shape.Orb, { grow: 1.2, drag: 1 });
    }
  }

  /**
   * The breath: one stream of soft lobes running out along the cone, white-gold at
   * the lips to deep red at the end. It flows; it never flickers.
   */
  private drawFlame(dt: number) {
    const g = this.g, s = g.sprites, F = this.flame;
    socketWorld(this.model, 'mouth', tmp);
    if (this.attack === 'breath' && F.on <= 0) {
      // the fire gathering behind the teeth
      const k = Math.max(0, this.fireUp - 0.55) / 0.45;
      if (k > 0) s.push(tmp.x + 0.4, tmp.y, tmp.z + 0.4, 0.8 + k * 1.6, 0.8 + k * 1.6, 0, 2.4, 1.1, 0.25, k * 0.8, Shape.Orb);
      if (Math.random() < dt * 30 * k) g.particles.emit(tmp.x, tmp.y, tmp.z + 0.3, -3 - Math.random() * 4, (Math.random() - 0.5) * 4, 0.5, 0.18, 0xffa030, 2, Shape.Spark, { stretch: 0.06, drag: 1 });
      return;
    }
    if (F.on <= 0) return;
    const ca = -Math.cos(this.aim), sa = -Math.sin(this.aim), N = 64;
    const lvl = Math.min(1, F.t * 5) * Math.min(1, F.on * 4);
    for (let i = 0; i < N; i++) {
      const k = (i * 0.61803 + this.t * 1.35) % 1, along = k * F.reach, half = 0.5 + along * 0.08;
      const side = Math.sin(i * 12.9 + Math.floor(i * 0.61803 + this.t * 1.35) * 4.1) * half * 0.62;
      const lick = Math.sin(this.t * 7 + i * 2.3 + along * 0.5) * half * 0.16;
      const x = tmp.x + ca * along + sa * (side + lick), y = tmp.y + sa * along - ca * (side + lick);
      const heat = (1 - k) * (1 - Math.abs(side) / half * 0.6);
      const size = half * (1.7 + 0.5 * Math.sin(i * 7.7));
      s.push(x, y, tmp.z * (1 - k) + 0.4, size * (1.6 + (1 - k) * 2.2), size * (1 + (1 - k) * 0.35), Math.atan2(sa, ca), 1.0 + heat * 1.5, 0.12 + heat * heat * 1.5, 0.01 + heat * heat * heat * 0.8, lvl * (0.2 + heat * 0.2) * Math.min(1, (1 - k) * 4), Shape.Orb);
    }
    s.push(tmp.x, tmp.y, tmp.z + 0.4, 2.6, 2.6, 0, 2.6, 1.5, 0.5, lvl * 0.7, Shape.Orb);
    if (Math.random() < dt * 70) {
      const q = Math.random() * F.reach, v = 14;
      g.particles.emit(tmp.x + ca * q, tmp.y + sa * q, 0.6, ca * v + (Math.random() - 0.5) * 6, sa * v + (Math.random() - 0.5) * 6, 0.6, 0.2, 0xffa038, 2, Shape.Spark, { stretch: 0.05, drag: 1 });
    }
  }

  /** 1 → 0 while the lights come back after a lights-out boss dies. */
  private relief = 0;

  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
      d.vx -= 2 * dt;
      d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      if (d.t > 1.4) d.obj.scale.multiplyScalar(Math.exp(-dt * 3));
      if (Math.random() < dt * 20) {
        d.obj.getWorldPosition(tmp);
        this.g.particles.emit(tmp.x, tmp.y, tmp.z, 0, 0, 0.5, 0.4, 0xff9040, 2, Shape.Orb, { grow: 0.6 });
      }
      if (d.t > 3) { d.obj.removeFromParent(); this.debris.splice(i, 1); }
    }
  }

  reset() {
    this.state = 'off';
    this.relief = 0;
    this.g.stage.darkness.reset();
    this.model.root.visible = false;
    for (const d of this.debris) d.obj.removeFromParent();
    this.debris = [];
  }
}
