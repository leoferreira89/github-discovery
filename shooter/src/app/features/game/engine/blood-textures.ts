import * as THREE from 'three';

/**
 * Blood textures drawn once on small canvases (spec 0014). Each is white-to-grey on transparent: the material
 * tints it, and grey parts come out darker (a pool is darkest where it is deepest). Alpha carries the shape.
 *
 * Texture axes, as they land on a decal plane: +x is the way the shot went, canvas down is world down on a wall.
 */

type Rand = () => number;

function seeded(seed: number): Rand {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    // xorshift32
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function canvas2d(size: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  return g ? { canvas, g } : null;
}

function finish(canvas: HTMLCanvasElement): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

/** A ragged outline: radius as a sum of a few random harmonics, sampled at `n` angles. */
function outline(rand: Rand, n: number, rough: number): Float32Array {
  const out = new Float32Array(n);
  const harmonics: [number, number, number][] = [];
  for (let k = 2; k <= 11; k++) harmonics.push([k, (rough * (0.6 + rand() * 0.8)) / Math.pow(k, 0.9), rand() * Math.PI * 2]);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let r = 1;
    for (const [k, amp, ph] of harmonics) r += amp * Math.sin(k * a + ph);
    out[i] = r;
  }
  return out;
}

function sampleOutline(o: Float32Array, a: number): number {
  const n = o.length;
  const f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * n;
  const i = Math.floor(f);
  const t = f - i;
  return o[i % n] * (1 - t) + o[(i + 1) % n] * t;
}

function blobPath(g: CanvasRenderingContext2D, rand: Rand, x: number, y: number, r: number, rough: number): void {
  const o = outline(rand, 24, rough);
  g.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rr = r * o[i % 24];
    if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

/**
 * A pool under a body, 256 px: irregular outline, dark deep centre, a thin meniscus edge, and outside it a faint
 * diluted fringe where it runs into the rain water on the asphalt.
 */
export function makePoolTexture(seed: number): THREE.Texture {
  const c2 = canvas2d(256);
  if (!c2) return new THREE.Texture();
  const { canvas, g } = c2;
  const rand = seeded(seed + 11);
  const size = 256;
  const c = size / 2;
  const body = outline(rand, 256, 0.22);
  const fringe = outline(rand, 256, 0.35);
  const img = g.createImageData(size, size);
  const px = img.data;
  const R = size * 0.36;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.atan2(dy, dx);
      const d = r / (R * sampleOutline(body, a));
      // A little fine grain so the surface isn't airbrushed.
      const grain = 0.94 + 0.06 * Math.sin(x * 0.9 + Math.sin(y * 0.7) * 2) * Math.sin(y * 1.1 + x * 0.3);
      // Diluted with the rain water round the edge: faint and thin.
      const df = r / (R * 1.18 * sampleOutline(fringe, a));
      let alpha = df < 1 ? 0.2 * (1 - df * df) : 0;
      let lum = grain;
      if (d < 1) {
        // Deep and near-black in the middle, thinner toward the rim; a crisp edge in the last few pixels.
        let body = 0.93 - 0.25 * d * d;
        if (d > 0.94) body = body + (alpha - body) * ((d - 0.94) / 0.06);
        alpha = Math.max(alpha, body);
        lum = (0.42 + 0.58 * d * d) * grain;
      }
      const i = (y * size + x) * 4;
      const v = Math.round(255 * Math.min(1, lum));
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }
  }
  g.putImageData(img, 0, 0);
  // A few small satellite drops that fell before he went down.
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const dist = R * (1.05 + rand() * 0.35);
    g.fillStyle = `rgba(215,215,215,${0.75 + rand() * 0.2})`;
    blobPath(g, rand, c + Math.cos(a) * dist, c + Math.sin(a) * dist, 1.2 + rand() * 2.6, 0.25);
    g.fill();
  }
  return finish(canvas);
}

/**
 * A spatter thrown by a bullet, 128 px. Small irregular core near the left, fine specks fanning out along +x
 * (the shot), elongated the further they flew. `drips`: on a wall, a few runs going down from the core.
 */
export function makeSpatterTexture(seed: number, drips: boolean): THREE.Texture {
  const c2 = canvas2d(128);
  if (!c2) return new THREE.Texture();
  const { canvas, g } = c2;
  const rand = seeded(seed + 101);
  const ox = 40 + rand() * 8;
  const oy = 52 + rand() * 10;
  // A faint misted halo, pushed along the shot.
  const halo = g.createRadialGradient(ox + 14, oy, 2, ox + 14, oy, 34);
  halo.addColorStop(0, 'rgba(255,255,255,0.22)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 128, 128);
  // The core: a ragged, not round, impact.
  g.fillStyle = 'rgba(200,200,200,0.92)';
  blobPath(g, rand, ox, oy, 6 + rand() * 4, 0.35);
  g.fill();
  g.fillStyle = 'rgba(230,230,230,0.85)';
  blobPath(g, rand, ox + 5, oy + (rand() - 0.5) * 4, 4 + rand() * 3, 0.4);
  g.fill();
  // Specks along the shot: many fine, few large; elongated away from the core.
  for (let i = 0; i < 46; i++) {
    const a = (rand() - 0.5) * (rand() < 0.8 ? 0.9 : 2.2);
    const dist = 6 + Math.pow(rand(), 0.7) * 72;
    const x = ox + Math.cos(a) * dist;
    const y = oy + Math.sin(a) * dist;
    const r = Math.max(0.5, (2.6 - dist * 0.026) * (0.4 + rand() * 0.8));
    const stretch = 1 + dist * 0.025 * (0.5 + rand());
    g.fillStyle = `rgba(${210 + Math.round(rand() * 45)},${210 + Math.round(rand() * 45)},${210 + Math.round(rand() * 45)},${0.55 + rand() * 0.4})`;
    g.beginPath();
    g.ellipse(x, y, r * stretch, r, a, 0, Math.PI * 2);
    g.fill();
  }
  if (drips) {
    const runs = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < runs; i++) {
      const x0 = ox - 4 + rand() * 14;
      const y0 = oy + 3;
      const len = 14 + rand() * 40;
      const w = 1.2 + rand() * 1.4;
      const grad = g.createLinearGradient(0, y0, 0, y0 + len);
      grad.addColorStop(0, 'rgba(205,205,205,0.9)');
      grad.addColorStop(1, 'rgba(225,225,225,0.7)');
      g.strokeStyle = grad;
      g.lineCap = 'round';
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      // A run wanders a little as it goes down.
      g.quadraticCurveTo(x0 + (rand() - 0.5) * 3, y0 + len * 0.5, x0 + (rand() - 0.5) * 2, y0 + len);
      g.stroke();
      g.fillStyle = 'rgba(200,200,200,0.85)';
      g.beginPath();
      g.ellipse(x0, y0 + len, w * 0.9, w * 1.3, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  return finish(canvas);
}

/** A few small specks where a drop hit the street, 64 px. */
export function makeSpeckTexture(seed: number): THREE.Texture {
  const c2 = canvas2d(64);
  if (!c2) return new THREE.Texture();
  const { canvas, g } = c2;
  const rand = seeded(seed + 503);
  g.fillStyle = 'rgba(210,210,210,0.9)';
  blobPath(g, rand, 32, 32, 6 + rand() * 4, 0.3);
  g.fill();
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const dist = 10 + rand() * 16;
    g.fillStyle = `rgba(230,230,230,${0.6 + rand() * 0.35})`;
    g.beginPath();
    g.arc(32 + Math.cos(a) * dist, 32 + Math.sin(a) * dist, 0.8 + rand() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  return finish(canvas);
}

/** A soft puff for the mist at the wound, 64 px. */
export function makeMistTexture(): THREE.Texture {
  const c2 = canvas2d(64);
  if (!c2) return new THREE.Texture();
  const { canvas, g } = c2;
  const rand = seeded(7);
  for (let i = 0; i < 6; i++) {
    const x = 32 + (rand() - 0.5) * 16;
    const y = 32 + (rand() - 0.5) * 16;
    const r = 12 + rand() * 14;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return finish(canvas);
}
