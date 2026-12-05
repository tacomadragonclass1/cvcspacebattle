import { Stage } from './render/Stage';
import { loadModels } from './render/Models';
import { preloadBackdrop } from './render/Backdrop';
import { loadFonts } from './render/TextTex';
import { Audio } from './core/Audio';
import { Input } from './core/Input';
import { Hud } from './ui/Hud';
import { Game } from './game/Game';
import { CVC_WORDS } from './data/words';
import { SIGHT_WORDS } from './data/sightwords';

/**
 * Boot: load everything, show the title, then run the game at a fixed 60 Hz
 * simulation step (rendering every animation frame).
 */
const STEP = 1 / 60;

async function boot() {
  const title = document.createElement('div');
  title.className = 'title';
  title.innerHTML = `<h1>CVC <span>SPACE</span> BATTLE</h1><div class="loading">LOADING…</div>`;
  document.body.appendChild(title);

  const stage = new Stage(document.getElementById('game') as HTMLCanvasElement);
  const audio = new Audio();
  const input = new Input();
  const hud = new Hud(document.getElementById('hud')!);
  hud.setCamera(stage.camera);

  await Promise.all([loadModels(), preloadBackdrop(), loadFonts(), audio.loadPhonemes(),
    audio.loadWords([...CVC_WORDS, ...SIGHT_WORDS.map((s) => s.word)])]);
  const game = new Game(stage, audio, input, hud);
  (window as any).__game = game;

  // Look-dev: ?lookdev=boss shows one model slowly turning under game lighting.
  const look = new URLSearchParams(location.search).get('lookdev');
  if (look) {
    const { instance } = await import('./render/Models');
    title.remove();
    game.player.model.root.visible = false;
    const m = instance(look as any);
    const box = new (await import('three')).Box3().setFromObject(m.root);
    const size = box.getSize(new (await import('three')).Vector3());
    const k = 22 / Math.max(size.x, size.y * 1.6);
    m.root.scale.setScalar(k);
    stage.scene.add(m.root);
    let ang = Number(new URLSearchParams(location.search).get('yaw') ?? 0.25);
    const spin = new URLSearchParams(location.search).has('spin');
    const loop = (now: number) => {
      if (spin) ang = now / 3000;
      m.root.rotation.set(0.25, ang, 0);
      m.root.position.set(0, 0, 0);
      game.backdrop.update(1 / 60);
      game.render(1 / 60);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return;
  }

  // Warm up: compile every shader before the player sees anything move.
  stage.renderer.compile(stage.scene, stage.camera);

  title.querySelector('.loading')!.outerHTML =
    `<div class="go">PRESS SPACE OR CLICK TO LAUNCH</div>
     <div class="keys">ARROWS / WASD — FLY &nbsp;·&nbsp; SPACE / Z — FIRE &nbsp;·&nbsp; FLY THROUGH LETTERS TO BUILD A WORD &nbsp;·&nbsp; ESC — PAUSE &nbsp;·&nbsp; M — MUTE</div>`;

  let started = false;
  const launch = () => {
    if (started) return;
    started = true;
    audio.resume();
    audio.startMusic();
    title.classList.add('gone');
    setTimeout(() => title.remove(), 700);
    game.start();
  };
  title.addEventListener('pointerdown', launch);
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') launch(); });
  if (new URLSearchParams(location.search).has('autostart')) launch();

  let last = performance.now();
  let acc = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (started) {
      acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 5) { game.update(STEP); acc -= STEP; steps++; }
      if (steps === 5) acc = 0;
      input.endFrame();
    } else {
      // idle attract: the world scrolls behind the title
      game.backdrop.update(dt);
      game.particles.update(dt);
    }
    game.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;position:fixed;top:0;left:0;padding:20px;z-index:9">${String(e?.stack ?? e)}</pre>`);
});
