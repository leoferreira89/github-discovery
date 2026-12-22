import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * The canvas textures, baked (spec 0056 M1). The big painted textures (the street's fronts and road, the dock's and the
 * Whitlock's walls, floors and atlases) are drawn once offline (tools/textures/bake-canvas.mjs) into KTX2 files in
 * public/textures/baked, and loaded before the game is built: on the GPU they stay compressed (BC7 or ASTC, a quarter
 * of an RGBA canvas), and nothing is painted at start. Each painter asks `baked(key)` first and paints only if that
 * key isn't there (no file, an old browser, the tests), so the canvas path is the fallback and stays the source.
 *
 * The files keep the canvas's look: the same pixels, its wrap and filtering (in the manifest), and its flipY baked into
 * the rows (a compressed texture can't be flipped on upload). Repaint a canvas, and run the bake again.
 */
export const BAKED_DIR = 'textures/baked/';

/** One file of the manifest, and the sampler its canvas had. */
interface BakedEntry {
  file: string;
  srgb: boolean;
  wrapS: number;
  wrapT: number;
  anisotropy: number;
  mips: boolean;
}

const ready = new Map<string, THREE.CompressedTexture>();
const handed = new Set<string>();
/** Painted this run (the capture reads them: `?canvas` in the URL paints them all). */
const painted = new Map<string, THREE.Texture>();
let capture = false;

/**
 * Loads every baked texture the manifest names; resolves when they are in, or after `timeoutMs` (a slow one is then
 * painted instead). Never rejects. With `?canvas` in the URL it loads none, so everything paints (the bake's capture).
 */
export async function preloadBakedTextures(timeoutMs = 6000): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return;
  if (new URLSearchParams(window.location.search).has('canvas')) {
    capture = true;
    (window as unknown as { __bakeCapture?: Map<string, THREE.Texture> }).__bakeCapture = painted;
    return;
  }
  // ?baked=<url>: the files from elsewhere (tools/textures/bake-canvas.mjs --serve, before the dev server has them).
  const dir = new URLSearchParams(window.location.search).get('baked') ?? BAKED_DIR;
  let gl: WebGL2RenderingContext | null = null;
  try {
    const res = await fetch(dir + 'manifest.json');
    if (!res.ok) return;
    const manifest = (await res.json()) as Record<string, BakedEntry>;
    // What the GPU takes, asked of a throwaway context on the same (high-performance) adapter as the game's.
    gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) return;
    const ctx = gl;
    const shim = { extensions: { has: (n: string) => !!ctx.getExtension(n), get: (n: string) => ctx.getExtension(n) } };
    const loader = new KTX2Loader().setTranscoderPath('basis/').detectSupport(shim as unknown as THREE.WebGLRenderer);
    let open = true;
    const all = Object.entries(manifest).map(([key, e]) =>
      loader
        .loadAsync(dir + e.file)
        .then((t) => {
          if (!open) return t.dispose();
          t.colorSpace = e.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.wrapS = e.wrapS as THREE.Wrapping;
          t.wrapT = e.wrapT as THREE.Wrapping;
          t.anisotropy = e.anisotropy;
          if (!e.mips) t.minFilter = THREE.LinearFilter;
          t.flipY = false;
          ready.set(key, t);
        })
        .catch(() => undefined),
    );
    await Promise.race([Promise.all(all), new Promise((r) => setTimeout(r, timeoutMs))]);
    open = false;
    void Promise.all(all).then(() => loader.dispose());
  } catch {
    // Painted, then.
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The baked texture for `key`, or null (then paint it). A second ask gets a copy that shares the GPU's one. */
export function baked(key: string): THREE.Texture | null {
  const t = ready.get(key);
  if (!t) return null;
  if (!handed.has(key)) {
    handed.add(key);
    return t;
  }
  return t.clone();
}

/** A painter hands back what it painted under `key` (for the capture); returns it. */
export function paintedAs<T extends THREE.Texture>(key: string, t: T): T {
  if (capture && !painted.has(key)) painted.set(key, t);
  return t;
}
