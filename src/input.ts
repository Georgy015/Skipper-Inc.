/** Keyboard (WASD / arrows / number row) plus mouse-drag camera look. Gamepad and touch come later. */
export class Input {
  private keys = new Set<string>();
  look = { yaw: 0, pitch: 0 };
  private dragging = false;
  private pressed: string[] = [];
  anyKey = false;

  constructor(el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.anyKey = true;
      if (!e.repeat) this.pressed.push(e.code);
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointerup', () => (this.dragging = false));
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.look.yaw -= e.movementX * 0.005;
      this.look.pitch = Math.max(-0.5, Math.min(0.8, this.look.pitch + e.movementY * 0.004));
    });
  }

  get throttleDir(): number {
    return (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
  }
  get steerTarget(): number {
    return (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
  }
  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }
  /** One-shot key presses since the last call. */
  takePressed(): string[] {
    const p = this.pressed;
    this.pressed = [];
    return p;
  }
  /** Let the look offset drift back when not dragging. */
  relaxLook(dt: number): void {
    if (this.dragging) return;
    const k = Math.min(1, dt * 1.5);
    this.look.yaw -= this.look.yaw * k;
    this.look.pitch -= this.look.pitch * k;
  }
}
