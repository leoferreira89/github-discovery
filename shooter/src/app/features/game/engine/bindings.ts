/**
 * Key bindings (spec 0024): which key or mouse button does what, the player's to change, kept in localStorage.
 * Codes are KeyboardEvent.code ('KeyW', 'ControlLeft') or 'Mouse0'..'Mouse4' for mouse buttons. Pure: no DOM but
 * storage.
 */
export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'sprint'
  | 'jump'
  | 'crouch'
  | 'dive'
  | 'fire'
  | 'aim'
  | 'slowmo'
  | 'reload'
  | 'interact'
  | 'takedown'
  | 'throw'
  | 'medkit'
  | 'syringe'
  | 'eat'
  | 'detective'
  | 'caseFile';

export type Bindings = Record<Action, string>;

export const ACTIONS: readonly { id: Action; label: string }[] = [
  { id: 'forward', label: 'Forward' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'jump', label: 'Jump' },
  { id: 'crouch', label: 'Crouch' },
  { id: 'dive', label: 'Dive' },
  { id: 'fire', label: 'Shoot · punch' },
  { id: 'aim', label: 'Aim' },
  { id: 'slowmo', label: 'Slow motion' },
  { id: 'reload', label: 'Reload' },
  { id: 'interact', label: 'Examine · use · talk' },
  { id: 'takedown', label: 'Takedown' },
  { id: 'throw', label: 'Throw a rock (hold to aim)' },
  { id: 'syringe', label: 'Syringe (quick, heals a little)' },
  { id: 'medkit', label: 'Medkit (slow, heals a lot)' },
  { id: 'eat', label: 'Eat (bread from the diner)' },
  { id: 'detective', label: 'Detective mode (hold to look)' },
  { id: 'caseFile', label: 'Case file · close' },
];

export const DEFAULT_BINDINGS: Readonly<Bindings> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  jump: 'Space',
  crouch: 'ControlLeft',
  dive: 'KeyQ',
  fire: 'Mouse0',
  aim: 'KeyV',
  slowmo: 'Mouse2',
  reload: 'KeyR',
  interact: 'KeyE',
  takedown: 'KeyF',
  throw: 'KeyG',
  medkit: 'KeyH',
  syringe: 'KeyX',
  eat: 'KeyB',
  detective: 'KeyC',
  caseFile: 'Tab',
};

/** Keys the game keeps for itself: pause, skip, the gun slots. */
export const RESERVED = /^(Escape|Enter|NumpadEnter|Digit[1-5]|Numpad[1-5])$/;

const STORE = 'arena-ops.bindings';

let current: Bindings = load();

function load(): Bindings {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE);
    const saved = raw ? (JSON.parse(raw) as Partial<Bindings>) : {};
    const out = { ...DEFAULT_BINDINGS };
    for (const { id } of ACTIONS) if (typeof saved[id] === 'string') out[id] = saved[id] as string;
    return out;
  } catch {
    return { ...DEFAULT_BINDINGS };
  }
}

export function bindings(): Readonly<Bindings> {
  return current;
}

/** Binds `code` to `action`; whatever had that code before takes the action's old one (a swap, never a hole). */
export function bind(action: Action, code: string): Bindings {
  const next = { ...current };
  const old = next[action];
  for (const { id } of ACTIONS) if (id !== action && next[id] === code) next[id] = old;
  next[action] = code;
  return save(next);
}

export function resetBindings(): Bindings {
  return save({ ...DEFAULT_BINDINGS });
}

function save(b: Bindings): Bindings {
  current = b;
  try {
    localStorage.setItem(STORE, JSON.stringify(b));
  } catch {
    // Private mode: they last the session.
  }
  return b;
}

/** Right-hand twins count as the left-hand key (either Ctrl crouches). */
export function canonical(code: string): string {
  return code.replace(/Right$/, (m) => (/^(Shift|Control|Alt|Meta)/.test(code) ? 'Left' : m));
}

/** The actions bound to `code`. */
export function actionsFor(code: string, b: Readonly<Bindings> = current): Action[] {
  const c = canonical(code);
  return ACTIONS.filter(({ id }) => b[id] === c).map(({ id }) => id);
}

const MOUSE = ['Left click', 'Middle click', 'Right click', 'Mouse 4', 'Mouse 5'];

/** 'KeyW' → 'W', 'ControlLeft' → 'Ctrl', 'Mouse2' → 'Right click'. */
export function codeLabel(code: string): string {
  const m = /^Mouse(\d)$/.exec(code);
  if (m) return MOUSE[Number(m[1])] ?? `Mouse ${m[1]}`;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  const names: Record<string, string> = {
    ControlLeft: 'Ctrl',
    ShiftLeft: 'Shift',
    AltLeft: 'Alt',
    MetaLeft: 'Meta',
    Space: 'Space',
    Tab: 'Tab',
    CapsLock: 'Caps Lock',
    Backquote: '`',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return names[code] ?? code;
}
