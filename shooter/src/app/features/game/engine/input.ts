import { type Action, actionsFor } from './bindings';

const MAX_MOUSE_DELTA = 250;

/** Keyboard + mouse + pointer-lock input. Accumulates mouse deltas between frames. */
export class InputController {
  private readonly keys = new Set<string>();
  /** Actions held down right now, through the player's bindings (spec 0024). */
  private readonly held = new Set<Action>();
  private mouseDX = 0;
  private mouseDY = 0;
  firing = false;
  aiming = false;
  private reloadQueued = false;
  private jumpQueued = false;
  /** Enter: skips the opening shot. */
  private skipQueued = false;
  private crouchQueued = false;
  private diveQueued = false;
  /** E: examine / use (spec 0011). */
  private interactQueued = false;
  /** F: takedown from behind (spec 0011). */
  private takedownQueued = false;
  private slowQueued = false;
  private medkitQueued = false;
  private syringeQueued = false;
  private eatQueued = false;
  private dryHeld = false;
  private caseFileQueued = false;
  /** Keys 1–4: index into WEAPON_ORDER. */
  private weaponQueued: number | null = null;
  /** Mouse wheel: +1 next gun, -1 previous. */
  private weaponCycle = 0;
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
      e.preventDefault();
      this.press(`Mouse${e.button}`, false);
    }, { signal });
    window.addEventListener('mouseup', (e) => this.release(`Mouse${e.button}`), { signal });
    target.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    target.addEventListener('wheel', (e) => {
      if (this.locked && e.deltaY) this.weaponCycle = Math.sign(e.deltaY);
    }, { signal, passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.clear();
      this.onLockChange(this.locked);
    }, { signal });
  }

  /**
   * True while the game owns the input: either the pointer is locked, or locking was refused (embedded browsers,
   * some webviews) and we fell back to a free cursor. In fallback mode Esc releases input like losing the lock would.
   */
  get locked(): boolean {
    return document.pointerLockElement === this.target || this.freeCursor;
  }

  private freeCursor = false;

  requestLock(): void {
    if (this.freeCursor) {
      // Already in the fallback (no pointer lock here): the game takes the input again at once.
      this.onLockChange(true);
      return;
    }
    const fallback = () => {
      if (document.pointerLockElement === this.target || this.freeCursor) return;
      this.freeCursor = true;
      this.onLockChange(true);
    };
    try {
      const result = this.target.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(fallback);
      document.addEventListener('pointerlockerror', fallback, { once: true, signal: this.abort.signal });
      // Some hosts neither lock nor report an error: give the lock a moment, then fall back.
      setTimeout(fallback, 400);
    } catch {
      fallback();
    }
  }

  private releaseFreeCursor(): void {
    if (!this.freeCursor) return;
    this.freeCursor = false;
    this.clear();
    this.onLockChange(false);
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Is the key bound to `action` held (spec 0024)? */
  has(action: Action): boolean {
    return this.held.has(action);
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

  consumeSkip(): boolean {
    const k = this.skipQueued;
    this.skipQueued = false;
    return k;
  }

  consumeCrouch(): boolean {
    const c = this.crouchQueued;
    this.crouchQueued = false;
    return c;
  }

  consumeDive(): boolean {
    const d = this.diveQueued;
    this.diveQueued = false;
    return d;
  }

  consumeInteract(): boolean {
    const i = this.interactQueued;
    this.interactQueued = false;
    return i;
  }

  /** X: a syringe (spec 0046). */
  consumeSyringe(): boolean {
    const v = this.syringeQueued;
    this.syringeQueued = false;
    return v;
  }

  /** B: something from the Linden Diner (2026-12-21). */
  consumeEat(): boolean {
    const v = this.eatQueued;
    this.eatQueued = false;
    return v;
  }

  /** H: a medkit (spec 0016). */
  consumeMedkit(): boolean {
    const v = this.medkitQueued;
    this.medkitQueued = false;
    return v;
  }

  /** True once per trigger pull (for the empty gun's click). */
  consumeDryPull(firing: boolean): boolean {
    const pull = firing && !this.dryHeld;
    this.dryHeld = firing;
    return pull;
  }


  /** L: slow motion on or off (spec 0013). */
  consumeSlowMotion(): boolean {
    const v = this.slowQueued;
    this.slowQueued = false;
    return v;
  }

  /** Tab: the case file (spec 0013). */
  consumeCaseFile(): boolean {
    const v = this.caseFileQueued;
    this.caseFileQueued = false;
    return v;
  }

  consumeTakedown(): boolean {
    const t = this.takedownQueued;
    this.takedownQueued = false;
    return t;
  }

  /** Index of the slot picked with 1–5 since the last call (4 = bare hands), or null. */
  consumeWeaponSelect(): number | null {
    const w = this.weaponQueued;
    this.weaponQueued = null;
    return w;
  }

  /** +1 / -1 from the mouse wheel since the last call, else 0. */
  consumeWeaponCycle(): number {
    const c = this.weaponCycle;
    this.weaponCycle = 0;
    return c;
  }

  dispose(): void {
    this.abort.abort();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (!this.locked) return;
    if (down && e.code === 'Escape' && this.freeCursor) {
      this.releaseFreeCursor();
      return;
    }
    const bound = actionsFor(e.code);
    // The game's keys don't type into the page or reach the browser (Tab, Space, Ctrl+W in fullscreen…).
    if (bound.length || ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
    if (!down) {
      this.keys.delete(e.code);
      this.release(e.code);
      return;
    }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) this.skipQueued = true;
    const slot = /^(Digit|Numpad)([1-5])$/.exec(e.code);
    if (slot && !e.repeat) this.weaponQueued = Number(slot[2]) - 1;
    this.keys.add(e.code);
    this.press(e.code, e.repeat);
  }

  /** A key or mouse button down: what it's bound to happens. */
  private press(code: string, repeat: boolean): void {
    for (const a of actionsFor(code)) {
      this.held.add(a);
      if (repeat) continue;
      if (a === 'fire') this.firing = true;
      else if (a === 'aim') this.aiming = true;
      else if (a === 'reload') this.reloadQueued = true;
      else if (a === 'jump') this.jumpQueued = true;
      else if (a === 'crouch') this.crouchQueued = true;
      else if (a === 'dive') this.diveQueued = true;
      else if (a === 'interact') this.interactQueued = true;
      else if (a === 'takedown') this.takedownQueued = true;
      else if (a === 'slowmo') this.slowQueued = true;
      else if (a === 'medkit') this.medkitQueued = true;
      else if (a === 'syringe') this.syringeQueued = true;
      else if (a === 'eat') this.eatQueued = true;
      else if (a === 'caseFile') this.caseFileQueued = true;
    }
  }

  private release(code: string): void {
    for (const a of actionsFor(code)) {
      // The other twin may still be down (both Ctrls): only let go when neither is.
      const m = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code);
      if (m && this.keys.has(m[1] + (m[2] === 'Left' ? 'Right' : 'Left'))) continue;
      this.held.delete(a);
      if (a === 'fire') this.firing = false;
      else if (a === 'aim') this.aiming = false;
    }
  }

  private clear(): void {
    this.keys.clear();
    this.held.clear();
    this.firing = false;
    this.aiming = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
