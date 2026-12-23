import { warmUp } from './render/Warmup';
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
  // ?pad: live readout of what the controller sends (button numbers, axes, layout).
  if (new URLSearchParams(location.search).has('pad')) {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:30;font:14px/1.4 monospace;color:#cfe;background:rgba(0,10,20,.8);border:1px solid #5fe3ff;padding:8px 10px;white-space:pre;pointer-events:none';
    document.body.appendChild(el);
    const show = () => {
      const p = input.lastPad;
      el.textContent = p ? `${p.id.slice(0, 48)}\nlayout: ${p.mapping}\nbuttons down: ${p.down.join(' ') || '-'}\naxes: ${p.axes.join(' ')}` : 'No controller yet: press any button on it';
      requestAnimationFrame(show);
    };
    requestAnimationFrame(show);
  }
  const hud = new Hud(document.getElementById('hud')!);
  hud.setCamera(stage.camera);

  await Promise.all([loadModels(), preloadBackdrop(), loadFonts(), audio.loadPhonemes(),
    audio.loadWords([...CVC_WORDS, ...SIGHT_WORDS.map((s) => s.word)])]);
  const game = new Game(stage, audio, input, hud);
  (window as any).__game = game;

  // Look-dev: ?lookdev=boss shows one model slowly turning under game lighting.
  const params = new URLSearchParams(location.search);
  const look = params.get('lookdev');
  if (look) {
    const { instance } = await import('./render/Models');
    const { plasmaTime } = await import('./render/Materials');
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
      plasmaTime.value = now / 1000;            // living creatures move here too
      m.root.rotation.set(0.25, ang, 0);
      m.root.position.set(0, 0, 0);
      (globalThis as any).__pose?.(m, now / 1000);
      // ?lamp=1 : seen by its own lure, in the dark
      if (params.has('lamp')) {
        const D = stage.darkness;
        D.dark = 1; D.power = Number(params.get('lamp'));
        m.socket('lure')?.getWorldPosition(D.pos);
        for (const l of m.living) l.uFlare.value = D.power;
      }
      game.backdrop.update(1 / 60);
      game.render(1 / 60);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return;
  }

  // Warm up: compile every shader the game will need before the player sees anything move
  // (cheap school laptops stall on each compile). See render/Warmup.ts.
  await warmUp(stage, stage.composer.readBuffer, game.sector.cave, game.sector.fog);

  title.querySelector('.loading')!.outerHTML =
    `<div class="go">PRESS SPACE, CLICK, OR PRESS A / MENU TO LAUNCH</div>
     <div class="keys">ARROWS / WASD / STICK — FLY &nbsp;·&nbsp; SPACE / Z / A — FIRE &nbsp;·&nbsp; FLY THROUGH LETTERS TO BUILD A WORD &nbsp;·&nbsp; ESC / MENU / VIEW — PAUSE &nbsp;·&nbsp; M — MUTE</div>`;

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
      while (acc >= STEP && steps < 5) {
        // One bad frame must never freeze the game: report it and keep going.
        try { game.update(STEP); } catch (e) { reportError(e); }
        acc -= STEP; steps++;
      }
      if (steps === 5) acc = 0;
      input.endFrame();
    } else {
      // title screen: a controller can launch too (A or Menu)
      input.poll();
      if (input.any('GamepadA', 'GamepadStart', 'GamepadBack', 'GamepadSystem')) launch();
      input.endFrame();
      // idle attract: the world scrolls behind the title
      game.backdrop.update(dt);
      game.particles.update(dt);
    }
    try { game.render(dt); } catch (e) { reportError(e); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/**
 * Error box: if anything throws, show it in the corner (and keep it in
 * window.__errors) so a crash can be reported exactly, instead of the game
 * silently freezing. Each distinct message is shown once.
 */
const seen = new Map<string, number>();
function reportError(e: unknown) {
  const err = e as Error;
  const msg = String(err?.message ?? e);
  const n = (seen.get(msg) ?? 0) + 1;
  seen.set(msg, n);
  if (n > 1) { const el = document.getElementById('err-' + btoa(encodeURIComponent(msg)).slice(0, 16)); if (el) el.dataset.n = String(n); return; }
  console.error('[game error]', err);
  const g = (window as any).__game;
  const ctx = g ? `phase ${g.director.phase}, t=${g.time.toFixed(1)}s, tokens ${g.tokens.collected}` : 'during boot';
  ((window as any).__errors ??= []).push({ msg, stack: err?.stack, ctx });
  let box = document.getElementById('errors');
  if (!box) {
    box = document.createElement('div');
    box.id = 'errors';
    box.style.cssText = 'position:fixed;left:12px;bottom:12px;max-width:46vw;z-index:20;font:12px/1.35 monospace;color:#ffd6d6;';
    document.body.appendChild(box);
  }
  const line = document.createElement('div');
  line.id = 'err-' + btoa(encodeURIComponent(msg)).slice(0, 16);
  line.style.cssText = 'background:rgba(60,0,10,.85);border:1px solid #ff6a7a;padding:6px 8px;margin-top:4px;white-space:pre-wrap;';
  const where = (err?.stack ?? '').split('\n').slice(1, 3).map((s) => s.trim()).join(' | ');
  line.textContent = `Game error (kept running) — ${msg}\n${ctx}\n${where}`;
  box.appendChild(line);
}
window.addEventListener('error', (e) => reportError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

boot().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;position:fixed;top:0;left:0;padding:20px;z-index:9">${String(e?.stack ?? e)}</pre>`);
});
