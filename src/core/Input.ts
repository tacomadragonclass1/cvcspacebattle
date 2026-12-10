/**
 * Keyboard + gamepad. Stick/d-pad fly, A fires.
 *
 * Menu events (each fires once per physical press, like a key press):
 *   GamepadStart  Menu/Start (button 9): launch from the title, pause, confirm in a menu
 *   GamepadBack   View/Back (button 8): pause
 *   GamepadA      A (button 0): launch, confirm in a menu
 *   GamepadB      B (button 1): back out of the pause menu
 *   GamepadUp / GamepadDown   d-pad or stick flick: move through a menu
 */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  /** Previous frame's state per pad event, so a held button registers once. */
  private padHeld = new Map<string, boolean>();
  moveX = 0;
  moveY = 0;
  fire = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** True once per physical key press. */
  hit(code: string) {
    if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
    return false;
  }

  /** True if any of these was pressed this frame (consumes all of them). */
  any(...codes: string[]) {
    let r = false;
    for (const c of codes) if (this.hit(c)) r = true;
    return r;
  }

  poll() {
    const k = this.keys;
    let x = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let y = (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0) - (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0);
    let fire = k.has('Space') || k.has('KeyZ') || k.has('KeyJ');
    const now = new Map<string, boolean>();
    const or = (name: string, v: boolean) => now.set(name, (now.get(name) ?? false) || v);
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > 0.2) x = ax;
      if (Math.abs(ay) > 0.2) y = -ay;
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      if (b(15)) x = 1; if (b(14)) x = -1; if (b(12)) y = 1; if (b(13)) y = -1;
      if (b(0)) fire = true;
      // Standard (Xbox) layout: 0 A, 1 B, 8 View/Back, 9 Menu/Start, 12/13 d-pad up/down.
      or('GamepadA', b(0));
      or('GamepadB', b(1));
      or('GamepadBack', b(8));
      or('GamepadStart', b(9));
      or('GamepadUp', b(12) || ay < -0.6);
      or('GamepadDown', b(13) || ay > 0.6);
    }
    for (const [name, down] of now) {
      if (down && !this.padHeld.get(name)) this.pressed.add(name);
    }
    this.padHeld = now;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.moveX = x; this.moveY = y; this.fire = fire;
  }

  endFrame() { this.pressed.clear(); }
}
