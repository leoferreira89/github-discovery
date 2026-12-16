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
}

export const GRAPHICS_PRESETS: Readonly<Record<GraphicsQuality, GraphicsPreset>> = {
  high: { renderScale: 1, moonShadow: true, lightPool: 8, skyDrift: true },
  low: { renderScale: 0.75, moonShadow: false, lightPool: 4, skyDrift: false },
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
