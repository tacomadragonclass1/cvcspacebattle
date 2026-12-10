import * as THREE from 'three';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import type { Game } from '../game/Game';

/**
 * HTML overlay: crisp text at any resolution, cheap to animate.
 * Minimal by design — the letters trailing the ship ARE the main word display;
 * the HUD word strip is a quiet echo of it.
 */
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

export class Hud {
  private root: HTMLElement;
  private scoreEl: HTMLElement;
  private multEl: HTMLElement;
  private livesEl: HTMLElement;
  private healthEl: HTMLElement;
  private wordEl: HTMLElement;
  private weaponEl: HTMLElement;
  private bossEl: HTMLElement;
  private bossFill: HTMLElement;
  private bossName: HTMLElement;
  private bannerEl: HTMLElement;
  private centerEl: HTMLElement;
  private pauseEl: HTMLElement;
  private overEl: HTMLElement;
  private statusEl: HTMLElement;
  private floats: { el: HTMLElement; x: number; y: number; t: number; dur: number }[] = [];
  private camera!: THREE.Camera;
  private shownScore = 0;
  private lastLives = -1;
  private lastHealth = -1;

  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = `
      <div class="hud-top">
        <div class="score"><span class="label">SCORE</span><span class="val">0</span><span class="mult"></span></div>
        <div class="boss hidden"><div class="boss-name"></div><div class="boss-bar"><div class="boss-fill"></div></div></div>
        <div class="vitals"><div class="health"></div><div class="lives"></div></div>
      </div>
      <div class="status"></div>
      <div class="hud-bottom">
        <div class="word"><div class="slot s0"></div><div class="slot s1 vowel"></div><div class="slot s2"></div></div>
        <div class="weapon"></div>
      </div>
      <div class="banner hidden"><div class="b1"></div><div class="b2"></div></div>
      <div class="center"></div>
      <div class="pause hidden"><div>PAUSED</div><ul class="menu"><li>RESUME</li><li>RESTART</li></ul><small>Up / Down to choose · Space, Enter or A to pick · Esc, Menu or B to resume · M to mute</small></div>
      <div class="over hidden"><div>GAME OVER</div><ul class="menu"><li>CONTINUE</li><li>RESTART</li></ul><small>Up / Down to choose · Space, Enter, A or Menu to pick</small></div>
      <div class="floats"></div>`;
    const q = (s: string) => root.querySelector(s) as HTMLElement;
    this.scoreEl = q('.score .val'); this.multEl = q('.score .mult');
    this.livesEl = q('.lives'); this.healthEl = q('.health');
    this.wordEl = q('.word'); this.weaponEl = q('.weapon');
    this.bossEl = q('.boss'); this.bossFill = q('.boss-fill'); this.bossName = q('.boss-name');
    this.bannerEl = q('.banner'); this.centerEl = q('.center');
    this.pauseEl = q('.pause'); this.overEl = q('.over'); this.statusEl = q('.status');
  }

  setCamera(c: THREE.Camera) { this.camera = c; }

  update(g: Game, dt: number) {
    this.shownScore += (g.score - this.shownScore) * Math.min(1, dt * 10);
    this.scoreEl.textContent = Math.round(this.shownScore).toLocaleString();
    this.multEl.textContent = g.multiplier > 1 ? `x${g.multiplier}` : '';
    const p = g.player;
    if (p.lives !== this.lastLives || p.health !== this.lastHealth) this.setLives(p.lives, p.health, p.maxHealth);
    if (!this.bossEl.classList.contains('hidden')) {
      this.bossFill.style.width = `${Math.max(0, g.boss.hp / g.boss.maxHp) * 100}%`;
    }
    const st: string[] = [];
    if (p.barrier > 0) st.push(`<span style="color:#6fd8ff">SHIELD ${'◆'.repeat(p.barrier)}</span>`);
    if (p.overcharge > 0) st.push(`<span style="color:#ffb347">OVERCHARGE</span>`);
    if (p.missiles > 0) st.push(`<span style="color:#ff9a40">${p.missiles >= 2 ? 'TWIN MISSILES' : 'MISSILES'}</span>`);
    if (g.multiplier > 1) st.push(`<span style="color:#ffe066">SCORE x${g.multiplier}</span>`);
    if (g.wingmen.length) st.push(`<span style="color:#c6a2ff">WINGMEN ${g.wingmen.length}</span>`);
    const html = st.join('');
    if (this.statusEl.innerHTML !== html) this.statusEl.innerHTML = html;

    const w = window.innerWidth, h = window.innerHeight;
    const v = new THREE.Vector3();
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      if (f.t > f.dur) { f.el.remove(); this.floats.splice(i, 1); continue; }
      v.set(f.x, f.y + f.t * 1.2, 0).project(this.camera);
      f.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%, -50%)`;
      f.el.style.opacity = String(Math.min(1, (f.dur - f.t) * 3));
    }
  }

  setLives(lives: number, health: number, max: number) {
    this.lastLives = lives; this.lastHealth = health;
    this.livesEl.innerHTML = Array.from({ length: Math.max(0, lives) }, () => '<i class="life"></i>').join('');
    this.healthEl.classList.toggle('low', health === 1);
    this.healthEl.innerHTML = Array.from({ length: max }, (_, i) => `<i class="pip ${i < health ? 'on' : ''}"></i>`).join('');
  }

  /** letters: current slots; next: slot index awaiting a letter (-1 none). */
  setWord(letters: string[], next: number) {
    letters.forEach((ch, i) => {
      const el = this.wordEl.querySelector(`.s${i}`) as HTMLElement;
      el.textContent = ch;
      el.classList.toggle('filled', !!ch);
      el.classList.toggle('next', i === next && !ch);
    });
  }

  setWeapon(label: string | null, color = 0xffffff) {
    this.weaponEl.textContent = label ?? '';
    this.weaponEl.style.setProperty('--c', hex(color));
    this.weaponEl.classList.toggle('on', !!label);
    this.wordEl.classList.toggle('charged', !!label);
    this.wordEl.style.setProperty('--c', hex(color));
  }

  bossBar(on: boolean, name = '') {
    this.bossEl.classList.toggle('hidden', !on);
    this.bossName.textContent = name;
  }

  banner(a: string, b: string, seconds: number, danger = false) {
    (this.bannerEl.querySelector('.b1') as HTMLElement).textContent = a;
    (this.bannerEl.querySelector('.b2') as HTMLElement).textContent = b;
    this.bannerEl.classList.remove('hidden', 'warn', 'danger');
    if (danger) this.bannerEl.classList.add('danger');
    this.bannerEl.style.animation = 'none';
    void this.bannerEl.offsetWidth;
    this.bannerEl.style.animation = `banner ${seconds}s ease forwards`;
  }

  warning(seconds: number) {
    this.banner('WARNING', 'GUARDIAN APPROACHING', seconds);
    this.bannerEl.classList.add('warn');
  }

  /** The completed word, big, with what it unlocked. */
  wordCallout(word: string, weapon: string, color: number, invalid = false) {
    const el = document.createElement('div');
    el.className = 'word-callout' + (invalid ? ' invalid' : '');
    el.style.setProperty('--c', hex(color));
    el.innerHTML = `<div class="w">${word}</div>${weapon ? `<div class="p">${weapon}</div>` : ''}`;
    this.centerEl.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  rewardCallout(x: number, y: number, word: string, label: string, color: number) {
    this.floatText(x, y, `<b>${word}</b><span style="color:${hex(color)}">${label}</span>`, 'reward', 1.8);
  }

  floatText(x: number, y: number, html: string, cls: string, dur = 0.9) {
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.innerHTML = html;
    this.root.querySelector('.floats')!.appendChild(el);
    this.floats.push({ el, x, y, t: 0, dur });
  }

  pause(on: boolean, sel = 0) { this.pauseEl.classList.toggle('hidden', !on); if (on) this.menuSelect('pause', sel); }
  gameOver(on: boolean, sel = 0) { this.overEl.classList.toggle('hidden', !on); if (on) this.menuSelect('over', sel); }
  /** Highlight one entry of the pause or game-over menu. */
  menuSelect(which: 'pause' | 'over', sel: number) {
    const el = which === 'pause' ? this.pauseEl : this.overEl;
    el.querySelectorAll('li').forEach((li, i) => li.classList.toggle('sel', i === sel));
  }
}
