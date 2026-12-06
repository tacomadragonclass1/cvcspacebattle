import * as THREE from 'three';
import type { Game } from './Game';
import { instance, ModelInstance } from '../render/Models';
import { wordPlateTexture } from '../render/TextTex';
import { SIGHT_WORDS } from '../data/sightwords';
import { REWARDS, RewardDef } from '../data/rewards';
import { Shape } from '../fx/Sprites';
import { PLAY } from '../render/Stage';

/**
 * Sight-word tokens: gold crystal frames that break off the boss.
 * The FRAME tumbles freely; the WORD plate inside always faces the player and
 * only sways a little, so the word stays readable while it spins.
 */
interface Token {
  frame: ModelInstance; plate: THREE.Mesh; group: THREE.Group;
  x: number; y: number; vx: number; vy: number; t: number;
  word: string; reward: RewardDef; spin: number; dying: number;
}

const plateGeo = new THREE.PlaneGeometry(2.3, 1.0);
const rewardById = new Map(REWARDS.map((r) => [r.id, r]));

export class Tokens {
  list: Token[] = [];
  private deck: string[] = [];
  collected = 0;

  constructor(private g: Game) {}

  private draw() {
    if (!this.deck.length) this.deck = SIGHT_WORDS.map((s) => s.word).sort(() => Math.random() - 0.5);
    return { word: this.deck.pop()!, reward: this.rewardForNow() };
  }

  /**
   * What the ship needs right now. The word is just the word; the reward is
   * chosen when it breaks loose: repair if the hull is hurt, a shield if it's
   * down, now and then a wingman, rarely an extra life when lives are low.
   */
  private rewardForNow(): RewardDef {
    const p = this.g.player, g = this.g;
    const hurt = 1 - p.health / p.maxHealth;            // 0 full .. 1 nearly dead
    const w: [string, number][] = [
      ['heal', hurt > 0 ? 0.5 + hurt * 3 : 0],
      ['shield', p.barrier < 3 ? (p.barrier === 0 ? 1.6 : 0.8) : 0],
      ['wingman', g.wingmen.length < 2 ? 0.6 : 0.25],
      ['life', p.lives <= 1 ? 0.5 : 0],
    ];
    const total = w.reduce((a, [, v]) => a + v, 0);
    let r = Math.random() * total;
    for (const [id, v] of w) { if ((r -= v) < 0) return rewardById.get(id)!; }
    return rewardById.get('shield')!;
  }

  spawn(x: number, y: number, vx: number, vy: number) {
    const { word, reward } = this.draw();
    const frame = instance('token');
    frame.root.scale.setScalar(0.72);
    const plate = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({
      map: wordPlateTexture(word), transparent: true, depthWrite: false, depthTest: false,
    }));
    plate.renderOrder = 15;
    plate.position.z = 0.3;
    const group = new THREE.Group();
    group.add(frame.root, plate);
    group.position.set(x, y, 0);
    this.g.stage.scene.add(group);
    this.list.push({ frame, plate, group, x, y, vx, vy, t: 0, word, reward, spin: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random()), dying: -1 });
  }

  update(dt: number) {
    const g = this.g, p = g.player, s = g.sprites;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const k = this.list[i];
      k.t += dt;
      if (k.dying >= 0) {
        k.dying += dt;
        k.group.scale.setScalar(Math.max(0.01, 1 + k.dying * 3) * (1 - k.dying * 2.2));
        if (k.dying > 0.4) this.remove(i);
        continue;
      }
      // burst out fast, then settle into a slow leftward drift
      const drag = Math.exp(-dt * 1.4);
      k.vx = k.vx * drag + (-2.2) * (1 - drag);
      k.vy = k.vy * drag;
      k.x += k.vx * dt;
      k.y += k.vy * dt + Math.sin(k.t * 1.7) * 0.4 * dt;
      // keep them on screen vertically so they can be reached
      if (k.y > PLAY.halfH - 1.2) k.vy -= 8 * dt;
      if (k.y < -PLAY.halfH + 1.2) k.vy += 8 * dt;
      // gentle magnet
      const dx = p.x - k.x, dy = p.y - k.y, d = Math.hypot(dx, dy);
      if (p.alive && d < 3.6 && k.t > 0.5) { k.x += dx * (1 - d / 3.6) * 6 * dt; k.y += dy * (1 - d / 3.6) * 6 * dt; }
      k.group.position.set(k.x, k.y, 0);
      // tumble the frame; the word only sways
      const f = k.frame.root;
      f.rotation.y += k.spin * dt;
      f.rotation.x = Math.sin(k.t * 1.3) * 0.5;
      f.rotation.z = Math.sin(k.t * 0.9) * 0.25;
      k.plate.rotation.z = Math.sin(k.t * 1.1) * 0.08;
      const glow = 0.8 + Math.sin(k.t * 4) * 0.2;
      // a gold RING around the word, not a glow over it (sprites draw on top of the plate)
      s.push(k.x, k.y, -0.2, 3.4 * glow, 3.4 * glow, k.t * 0.6, 0.55, 0.36, 0.1, 0.55, Shape.Ring);
      if (Math.random() < dt * 4) g.particles.emit(k.x + (Math.random() - 0.5) * 2.8, k.y + (Math.random() - 0.5) * 1.6, 0.3, -1, 0.5, 0.6, 0.12, 0xffd27a, 1.6, Shape.Orb);
      if (p.alive && k.t > 0.35 && d < p.grabR + 1.15) { this.collect(k); continue; }
      if (k.x < -PLAY.halfW - 3) this.remove(i);
    }
  }

  private collect(k: Token) {
    const g = this.g;
    k.dying = 0;
    this.collected++;
    g.audio.token();
    g.audio.word(k.word, 0.12);
    g.particles.burst(k.x, k.y, 0xffd27a, 16, 12, 0.26, 0.5);
    g.rings.push({ x: k.x, y: k.y, t: 0, dur: 0.55, size: 6, color: k.reward.color });
    g.applyReward(k.reward, k.word);
  }

  private remove(i: number) {
    const k = this.list[i];
    this.g.stage.scene.remove(k.group);
    (k.plate.material as THREE.Material).dispose();
    this.list.splice(i, 1);
  }

  shift(dx: number, dy: number) { for (const k of this.list) { k.x += dx; k.y += dy; } }

  clear() { while (this.list.length) this.remove(this.list.length - 1); }
}
