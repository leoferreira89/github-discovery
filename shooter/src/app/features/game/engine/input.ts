const MAX_MOUSE_DELTA = 250;

/** Keyboard + mouse + pointer-lock input. Accumulates mouse deltas between frames. */
export class InputController {
  private readonly keys = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  firing = false;
  aiming = false;
  private reloadQueued = false;
  private jumpQueued = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly target: HTMLElement,
    private readonly onLockChange: (locked: boolean) => void,
  ) {
    const signal = this.abort.signal;
    window.addEventListener('keydown', (e) => this.onKey(e, true), { signal });
    window.addEventListener('keyup', (e) => this.onKey(e, false), { signal });
    window.addEventListener('blur', () => this.clear(), { signal });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Browsers occasionally emit huge bogus deltas around pointer-lock changes; drop them.
      if (Math.abs(e.movementX) > MAX_MOUSE_DELTA || Math.abs(e.movementY) > MAX_MOUSE_DELTA) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    }, { signal });
    target.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.firing = true;
      if (e.button === 2) this.aiming = true;
    }, { signal });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.aiming = false;
    }, { signal });
    target.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.clear();
      this.onLockChange(this.locked);
    }, { signal });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  requestLock(): void {
    const result = this.target.requestPointerLock() as unknown;
    if (result instanceof Promise) result.catch(() => undefined);
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Returns and resets the accumulated mouse movement. */
  consumeMouse(): { dx: number; dy: number } {
    const delta = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return delta;
  }

  consumeReload(): boolean {
    const r = this.reloadQueued;
    this.reloadQueued = false;
    return r;
  }

  consumeJump(): boolean {
    const j = this.jumpQueued;
    this.jumpQueued = false;
    return j;
  }

  dispose(): void {
    this.abort.abort();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (!this.locked) return;
    if (down) {
      if (e.code === 'KeyR') this.reloadQueued = true;
      if (e.code === 'Space') this.jumpQueued = true;
      this.keys.add(e.code);
    } else {
      this.keys.delete(e.code);
    }
    if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
  }

  private clear(): void {
    this.keys.clear();
    this.firing = false;
    this.aiming = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
