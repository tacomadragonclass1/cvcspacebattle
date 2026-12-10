/** Keyboard + gamepad: stick/d-pad fly, A fires, View/Back pauses, Start restarts a dead-ended run. */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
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

  poll() {
    const k = this.keys;
    let x = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let y = (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0) - (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0);
    let fire = k.has('Space') || k.has('KeyZ') || k.has('KeyJ');
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > 0.2) x = ax;
      if (Math.abs(ay) > 0.2) y = -ay;
      const b = (i: number) => pad.buttons[i]?.pressed;
      if (b(15)) x = 1; if (b(14)) x = -1; if (b(12)) y = 1; if (b(13)) y = -1;
      if (b(0)) fire = true;
      // Standard Xbox layout: 8 = View/Back (pause), 9 = Start/Menu (restart a dead run).
      // Latched so each physical press fires once, like a key press.
      if (b(8) && !this.padView) this.pressed.add('GamepadPause');
      this.padView = !!b(8);
      if (b(9) && !this.padStart) this.pressed.add('GamepadStart');
      this.padStart = !!b(9);
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.moveX = x; this.moveY = y; this.fire = fire;
  }
  private padStart = false;
  private padView = false;

  endFrame() { this.pressed.clear(); }
}
