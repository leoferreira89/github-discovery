/**
 * The Graphics setting (spec 0035 #5, #6): High or Low, the player's to change, kept in localStorage. Low draws at
 * three quarters of the resolution, without the moon's shadow, with half the real street lights. Also what the
 * renderer runs on (WEBGL_debug_renderer_info), so the menu can say when it's a weak or integrated GPU. Pure: no DOM
 * but storage.
 */
export type GraphicsQuality = 'high' | 'low';

export interface GraphicsPreset {
  /** Of the capped device pixel ratio. */
  renderScale: number;
  moonShadow: boolean;
  /** Real point lights on the street (the light pool). */
  lightPool: number;
  /** The night sky's clouds drift, in four octaves of noise (else still, in two). */
  skyDrift: boolean;
  /** All the rain's streaks (else half: spec 0056 P1). */
  rainFull: boolean;
  /** Drops splashing round him at once in a downpour (spec 0056 P2). */
  splashes: number;
  /** Puffs of smoke and steam at once, and their size (P3). */
  smokePuffs: number;
  smokeScale: number;
  /** The Thompson's side flames and a second star on the big guns (else one star a shot: P4). */
  flashFull: boolean;
  /** Of the sparks and chips a bullet knocks off (P5); the shell casings stay. */
  debris: number;
  /**
   * The solids' contact bands, the lamps' streaks on the water (spec 0056 L1, W1), the rain's rings, the water's second
   * flow and its swell, and the detail normals close up (M5, W2, M3). Else off: the people's discs and the wet stay.
   */
  groundDetail: boolean;
  /** Every row of the far city round the Whitlock's roofs (else the near and middle ones thinned: spec 0056 A6). */
  farCityFull: boolean;
  /** At Linden Avenue's ends, how many people and cars at once are the full models (whitlock-street-life.ts). */
  streetLife: readonly [people: number, cars: number];
  /** The faces' pores and the eyes' glints (else off; the skin's wrap, the cloth's sheen and the rain stay: spec 0056 C1–C4). */
  characterDetail: boolean;
  /** The camera's blurs: in talks and the opening flights, and in the action beats (spec 0056 X4, X5). */
  cameraBlur: boolean;
  /** Edge smoothing after the grade: SMAA, or the cheaper FXAA (spec 0056 X2). */
  antialias: 'smaa' | 'fxaa';
}

export const GRAPHICS_PRESETS: Readonly<Record<GraphicsQuality, GraphicsPreset>> = {
  // The pool 8 → 6 and 4 → 3 (spec 0056 L6): the far lamps light their walls with cards instead.
  high: { renderScale: 1, moonShadow: true, lightPool: 6, skyDrift: true, rainFull: true, splashes: 420, smokePuffs: 60, smokeScale: 1, flashFull: true, debris: 1, groundDetail: true, farCityFull: true, streetLife: [10, 7], characterDetail: true, cameraBlur: true, antialias: 'smaa' },
  low: { renderScale: 0.75, moonShadow: false, lightPool: 3, skyDrift: false, rainFull: false, splashes: 160, smokePuffs: 28, smokeScale: 0.8, flashFull: false, debris: 0.5, groundDetail: false, farCityFull: false, streetLife: [5, 4], characterDetail: false, cameraBlur: false, antialias: 'fxaa' },
};

/** The device pixel ratio is capped here: the grain and the bloom hide the rest (spec 0035 #4). */
export const MAX_PIXEL_RATIO = 1.25;

/** The renderer's pixel ratio for a device ratio and a preset. */
export function pixelRatio(devicePixelRatio: number, preset: GraphicsPreset): number {
  return Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO) * preset.renderScale;
}

const STORE = 'arena-ops.graphics';
let current: GraphicsQuality = load();
const listeners = new Set<(q: GraphicsQuality) => void>();

function load(): GraphicsQuality {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE);
    return raw === 'low' ? 'low' : 'high';
  } catch {
    return 'high';
  }
}

export function graphicsQuality(): GraphicsQuality {
  return current;
}

export function graphicsPreset(): GraphicsPreset {
  return GRAPHICS_PRESETS[current];
}

export function setGraphicsQuality(q: GraphicsQuality): void {
  if (q === current) return;
  current = q;
  try {
    localStorage.setItem(STORE, q);
  } catch {
    // Private mode: it lasts the session.
  }
  for (const fn of listeners) fn(q);
}

/** Called on every change; returns the unsubscribe. */
export function onGraphicsChange(fn: (q: GraphicsQuality) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const BLUR_STORE = 'arena-ops.motion-blur';
let blurOn = loadBlur();

function loadBlur(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(BLUR_STORE) !== 'off';
  } catch {
    return true;
  }
}

/** The player's motion blur switch (spec 0056 X4). Low has none whatever it says. */
export function motionBlur(): boolean {
  return blurOn;
}

export function setMotionBlur(on: boolean): void {
  blurOn = on;
  try {
    localStorage.setItem(BLUR_STORE, on ? 'on' : 'off');
  } catch {
    // Private mode: it lasts the session.
  }
}

let gpu: string | null = null;

/** The engine reports what the renderer runs on. */
export function setGpuName(name: string | null): void {
  gpu = name;
}

/** What the renderer runs on, or null if the browser won't say. */
export function gpuName(): string | null {
  return gpu;
}

/** An integrated or software GPU: not NVIDIA, and not a known discrete AMD (RX) or Intel (Arc) card. */
export function isWeakGpu(name: string | null): boolean {
  if (!name) return false;
  if (/nvidia|geforce|quadro|rtx|gtx/i.test(name)) return false;
  if (/radeon\s*(\(tm\)\s*)?(rx|pro)\b|\brx\s*\d{3,4}/i.test(name)) return false;
  if (/\barc(\(tm\))?\s*[ab]\d{3}/i.test(name)) return false;
  return true;
}
