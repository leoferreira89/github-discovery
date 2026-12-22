import * as THREE from 'three';
import { mulberry32 } from '../layout';
import { baked, paintedAs } from '../baked-textures';
import { canvas } from '../office-textures';

/**
 * Dock Seven's painted canvas textures (spec 0043): wet concrete, dark brick, corrugated steel, planks, the hull, the
 * lattice of the crane, two atlases (flaking paint on walls and ground; enamel signs and boards) and the soft blobs
 * for glows, mist and smoke. All are drawn once with a seeded random, so the dock looks the same every run. Nothing is
 * loaded. Outside a browser (the tests) each returns an empty texture.
 */

type Ctx = CanvasRenderingContext2D;
type Rnd = () => number;

/** Draws a texture; `srgb` false for data (roughness, normals, alpha masks). */
function draw(w: number, h: number, seed: number, fn: (g: Ctx, rnd: Rnd) => void, srgb = true, repeat = true): THREE.Texture {
  const done = baked(`dock:${seed}`); // spec 0056 M1: drawn offline, if it was
  if (done) return done;
  const cg = canvas(w, h);
  if (!cg) return new THREE.Texture();
  fn(cg[1], mulberry32(seed));
  const t = new THREE.CanvasTexture(cg[0]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return paintedAs(`dock:${seed}`, t);
}

const rgba = (r: number, g: number, b: number, a = 1): string => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

/** Soft round blotches (stains, damp, wear). */
function blotches(g: Ctx, rnd: Rnd, w: number, h: number, n: number, colour: [number, number, number], a0: number, a1: number, r0: number, r1: number): void {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = r0 + rnd() * (r1 - r0);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rgba(...colour, a0 + rnd() * (a1 - a0)));
    grad.addColorStop(1, rgba(...colour, 0));
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Fine grain over the whole canvas. */
function speckle(g: Ctx, rnd: Rnd, w: number, h: number, n: number, a: number): void {
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = rgba(v, v, v, rnd() * a);
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
}

/** Streaks running down from the top (rust, soot, rain). */
function streaks(g: Ctx, rnd: Rnd, w: number, h: number, n: number, colour: [number, number, number], a: number, from = 0): void {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const len = h * (0.15 + rnd() * 0.6);
    const wd = 1 + rnd() * 4;
    const grad = g.createLinearGradient(0, from, 0, from + len);
    grad.addColorStop(0, rgba(...colour, a * (0.5 + rnd() * 0.5)));
    grad.addColorStop(1, rgba(...colour, 0));
    g.fillStyle = grad;
    g.fillRect(x, from, wd, len);
  }
}

/** Knocks holes in what is drawn in a rectangle (flaking paint): read with alphaTest. */
function flake(g: Ctx, rnd: Rnd, x: number, y: number, w: number, h: number, amount: number): void {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  const n = Math.round(w * h * 0.004 * amount);
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(0,0,0,${0.6 + rnd() * 0.4})`;
    g.beginPath();
    g.ellipse(x + rnd() * w, y + rnd() * h, 0.5 + rnd() * 3.5, 0.5 + rnd() * 2, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** The Eye's mark: an almond with a pupil, painted, a couple of drips. */
export function drawEye(g: Ctx, cx: number, cy: number, r: number, colour = 'rgba(168, 20, 16, 0.95)', drips = true): void {
  g.save();
  g.strokeStyle = g.fillStyle = colour;
  g.lineWidth = r * 0.16;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - r, cy);
  g.quadraticCurveTo(cx, cy - r * 0.9, cx + r, cy);
  g.quadraticCurveTo(cx, cy + r * 0.9, cx - r, cy);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
  g.fill();
  if (drips) {
    g.lineWidth = r * 0.06;
    for (const d of [-0.5, 0.05, 0.45]) {
      g.beginPath();
      g.moveTo(cx + d * r, cy + r * 0.38);
      g.lineTo(cx + d * r, cy + r * (0.7 + Math.abs(d) * 0.8));
      g.stroke();
    }
  }
  g.restore();
}

/** Text fitted to a width, centred at (cx, cy). */
function fitText(g: Ctx, text: string, cx: number, cy: number, maxW: number, size: number, family: string): void {
  g.font = `${family.includes('bold') ? '' : 'bold '}${size}px ${family}`;
  const w = g.measureText(text).width;
  const s = w > maxW ? (size * maxW) / w : size;
  g.font = `${family.includes('bold') ? '' : 'bold '}${s}px ${family}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, cx, cy);
}

const STENCIL = '"Arial Narrow", "Franklin Gothic Medium", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const CHALK = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';

// ---------------------------------------------------------------- ground

/** The quay's concrete: 16 m a tile, 8 m slabs, expansion joints, oil, repairs; with its roughness (wet patches). */
export function concreteTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const S = 1024;
  const half = S / 2;
  const stains: [number, number, number, number][] = [];
  const cracks: [number, number][][] = [];
  const pre = mulberry32(71);
  for (let i = 0; i < 16; i++) stains.push([pre() * S, pre() * S, 14 + pre() * 60, 0.5 + pre() * 0.5]);
  for (let i = 0; i < 10; i++) {
    let x = pre() * S;
    let y = pre() * S;
    const line: [number, number][] = [[x, y]];
    for (let k = 0; k < 7; k++) {
      x += (pre() - 0.5) * 70;
      y += (pre() - 0.5) * 70;
      line.push([x, y]);
    }
    cracks.push(line);
  }
  const joints = (g: Ctx, style: string, w: number): void => {
    g.fillStyle = style;
    for (const p of [0, half]) {
      g.fillRect(p - w / 2, 0, w, S);
      g.fillRect(0, p - w / 2, S, w);
    }
    // The wrap: half of the joint at 0 shows at the far edge.
    g.fillRect(S - w / 2, 0, w / 2, S);
    g.fillRect(0, S - w / 2, S, w / 2);
  };
  const map = draw(S, S, 72, (g, rnd) => {
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const v = 64 + rnd() * 14;
        g.fillStyle = rgba(v, v, v + 3);
        g.fillRect(i * half, j * half, half, half);
      }
    }
    for (let i = 0; i < 14000; i++) {
      const v = 40 + rnd() * 60;
      g.fillStyle = rgba(v, v, v + 2, 0.35);
      g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
    blotches(g, rnd, S, S, 40, [20, 22, 24], 0.12, 0.3, 30, 120);
    // Patched repairs, darker and smoother.
    for (let i = 0; i < 5; i++) {
      const v = 46 + rnd() * 10;
      g.fillStyle = rgba(v, v, v + 2, 0.8);
      g.fillRect(rnd() * S, rnd() * S, 40 + rnd() * 120, 30 + rnd() * 90);
    }
    for (const [x, y, r, a] of stains) {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, rgba(10, 8, 6, 0.75 * a));
      grad.addColorStop(0.6, rgba(14, 12, 10, 0.4 * a));
      grad.addColorStop(1, rgba(14, 12, 10, 0));
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(12, 12, 13, 0.8)';
    g.lineWidth = 1.5;
    for (const line of cracks) {
      g.beginPath();
      line.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
    // Expansion joints: tar-filled, the slab edges chipped.
    joints(g, '#121212', 7);
    joints(g, 'rgba(110, 110, 108, 0.35)', 12);
    joints(g, '#151514', 6);
    for (let i = 0; i < 120; i++) {
      const along = rnd() * S;
      const at = rnd() < 0.5 ? 0 : half;
      g.fillStyle = 'rgba(20, 20, 20, 0.7)';
      if (rnd() < 0.5) g.fillRect(at - 6 + rnd() * 12, along, 2 + rnd() * 5, 2 + rnd() * 6);
      else g.fillRect(along, at - 6 + rnd() * 12, 2 + rnd() * 6, 2 + rnd() * 5);
    }
  });
  const rough = draw(
    S,
    S,
    73,
    (g, rnd) => {
      g.fillStyle = rgba(150, 150, 150);
      g.fillRect(0, 0, S, S);
      // Standing water: smooth patches.
      blotches(g, rnd, S, S, 50, [40, 40, 40], 0.4, 0.8, 30, 140);
      for (const [x, y, r] of stains) {
        g.fillStyle = 'rgba(55,55,55,0.8)';
        g.beginPath();
        g.arc(x, y, r * 0.8, 0, Math.PI * 2);
        g.fill();
      }
      speckle(g, rnd, S, S, 6000, 0.25);
      joints(g, rgba(210, 210, 210), 7);
    },
    false,
  );
  return { map, rough };
}

/** Irregular soft-edged puddle mask (white = water), as the road's. */
export function puddleMask(): THREE.Texture {
  return draw(
    256,
    256,
    5,
    (g, rnd) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, 256, 256);
      g.filter = 'blur(9px)';
      g.fillStyle = '#fff';
      for (let i = 0; i < 9; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * 52;
        g.beginPath();
        g.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.7, 26 + rnd() * 34, 16 + rnd() * 24, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.filter = 'none';
      const img = g.getImageData(0, 0, 256, 256);
      for (let i = 0; i < 256 * 256; i++) {
        const v = img.data[i * 4] / 255 + (rnd() - 0.5) * 0.12;
        const e = Math.max(0, Math.min(1, (v - 0.35) / 0.25));
        img.data.fill(e * 255, i * 4, i * 4 + 3);
      }
      g.putImageData(img, 0, 0);
    },
    false,
    false,
  );
}

// ---------------------------------------------------------------- walls

/** Dark brick, 5 m a tile (one tile is the wall's height): soot from the coping, damp rising from the foot. */
export function brickTexture(): THREE.Texture {
  return draw(512, 512, 81, (g, rnd) => {
    g.fillStyle = '#1f1916';
    g.fillRect(0, 0, 512, 512);
    const bw = 23;
    const bh = 7.7;
    for (let row = 0; row * bh < 512; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < 512; x += bw) {
        const v = rnd();
        const base: [number, number, number] = v < 0.08 ? [40, 30, 28] : v < 0.2 ? [78, 48, 38] : [58, 38, 32];
        const j = (rnd() - 0.5) * 16;
        g.fillStyle = rgba(base[0] + j, base[1] + j * 0.7, base[2] + j * 0.6);
        g.fillRect(x + 1, row * bh + 1, bw - 2, bh - 1.6);
      }
    }
    speckle(g, rnd, 512, 512, 5000, 0.18);
    // Soot and rain from the coping.
    streaks(g, rnd, 512, 512, 70, [8, 7, 6], 0.45);
    // Damp at the foot (v = 0 is the bottom: the canvas's bottom rows).
    const damp = g.createLinearGradient(0, 512, 0, 380);
    damp.addColorStop(0, 'rgba(6, 8, 6, 0.75)');
    damp.addColorStop(1, 'rgba(6, 8, 6, 0)');
    g.fillStyle = damp;
    g.fillRect(0, 380, 512, 132);
    blotches(g, rnd, 512, 512, 18, [210, 205, 190], 0.03, 0.08, 20, 60);
  });
}

/** The quay's face: granite blocks over a band of weed and slime where the tide reaches (2.7 m a tile, bottom = -2.2). */
export function quayStoneTexture(): THREE.Texture {
  return draw(256, 256, 91, (g, rnd) => {
    g.fillStyle = '#262624';
    g.fillRect(0, 0, 256, 256);
    const rows = 6;
    const rh = 256 / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 40;
      while (x < 256) {
        const w = 40 + rnd() * 30;
        const v = 70 + rnd() * 24;
        g.fillStyle = rgba(v, v - 2, v - 5);
        g.fillRect(x + 2, r * rh + 2, w - 4, rh - 4);
        x += w;
      }
    }
    speckle(g, rnd, 256, 256, 3000, 0.3);
    // The tide: from the water (-1.2, v = 0.37) down, dark weed; above it, a wet dark band.
    const wl = 256 * (1 - 0.37);
    const wet = g.createLinearGradient(0, wl - 70, 0, wl);
    wet.addColorStop(0, 'rgba(10, 12, 10, 0)');
    wet.addColorStop(1, 'rgba(10, 12, 10, 0.75)');
    g.fillStyle = wet;
    g.fillRect(0, wl - 70, 256, 70);
    g.fillStyle = 'rgba(12, 22, 14, 0.92)';
    g.fillRect(0, wl, 256, 256 - wl);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = rgba(20 + rnd() * 20, 40 + rnd() * 30, 18, 0.6);
      g.fillRect(rnd() * 256, wl - 6 + rnd() * 10, 2 + rnd() * 3, 6 + rnd() * 18);
    }
    streaks(g, rnd, 256, 256, 30, [10, 10, 9], 0.4);
  });
}

/** Weathered planks 4 m a tile: boards run along v; gaps, butt joints, tar, nails. */
export function planksTexture(): THREE.Texture {
  return draw(512, 512, 101, (g, rnd) => {
    g.fillStyle = '#0c0a08';
    g.fillRect(0, 0, 512, 512);
    const boards = 16;
    const bw = 512 / boards;
    for (let b = 0; b < boards; b++) {
      let y = -rnd() * 300;
      while (y < 512) {
        const len = 180 + rnd() * 260;
        const v = 70 + rnd() * 30;
        g.fillStyle = rgba(v, v * 0.88, v * 0.74);
        g.fillRect(b * bw + 1.5, y + 1.5, bw - 3, len - 3);
        // Grain.
        for (let k = 0; k < 6; k++) {
          g.fillStyle = rgba(30, 24, 18, 0.12 + rnd() * 0.12);
          g.fillRect(b * bw + 3 + rnd() * (bw - 6), y, 1, len);
        }
        g.fillStyle = 'rgba(20, 18, 16, 0.8)';
        for (const ny of [y + 8, y + len - 10]) {
          g.fillRect(b * bw + 6, ny, 2, 2);
          g.fillRect(b * bw + bw - 8, ny, 2, 2);
        }
        y += len;
      }
    }
    blotches(g, rnd, 512, 512, 26, [8, 6, 4], 0.25, 0.5, 10, 50);
    speckle(g, rnd, 512, 512, 4000, 0.15);
  });
}

/**
 * Corrugated steel, 2.6 m a tile (one tile is a container's height): 13 ridges, rust from the top rail, chipped paint;
 * light grey so the vertex colours tint it. With its normal map.
 */
export function corrugatedTextures(): { map: THREE.Texture; normal: THREE.Texture } {
  const S = 256;
  const ridges = 13;
  const profile = (x: number): number => Math.sin((x / S) * ridges * Math.PI * 2);
  const map = draw(S, S, 111, (g, rnd) => {
    for (let x = 0; x < S; x++) {
      const v = 182 + profile(x) * 26;
      g.fillStyle = rgba(v, v, v);
      g.fillRect(x, 0, 1, S);
    }
    speckle(g, rnd, S, S, 3000, 0.2);
    // Rust: runs from the top rail and the corner castings, patches along the foot.
    streaks(g, rnd, S, S, 26, [92, 46, 22], 0.6);
    blotches(g, rnd, S, S, 10, [96, 52, 26], 0.4, 0.7, 6, 22);
    const foot = g.createLinearGradient(0, S, 0, S - 40);
    foot.addColorStop(0, 'rgba(70, 40, 20, 0.7)');
    foot.addColorStop(1, 'rgba(70, 40, 20, 0)');
    g.fillStyle = foot;
    g.fillRect(0, S - 40, S, 40);
    blotches(g, rnd, S, S, 14, [30, 28, 26], 0.2, 0.4, 10, 40);
    g.fillStyle = 'rgba(40, 36, 32, 0.9)';
    g.fillRect(0, 0, S, 5);
    g.fillRect(0, S - 5, S, 5);
  });
  const normal = draw(
    S,
    S,
    112,
    (g) => {
      const img = g.createImageData(S, S);
      for (let x = 0; x < S; x++) {
        const d = Math.cos((x / S) * ridges * Math.PI * 2) * 0.75;
        const len = Math.hypot(d, 1);
        const r = (-d / len) * 127.5 + 127.5;
        const b = (1 / len) * 127.5 + 127.5;
        for (let y = 0; y < S; y++) {
          const o = (y * S + x) * 4;
          img.data[o] = r;
          img.data[o + 1] = 127.5;
          img.data[o + 2] = b;
          img.data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    },
    false,
  );
  return { map, normal };
}

/** Coils of barbed wire seen from the side, on transparent (alphaTest): 1.2 m by 0.6 m a tile. */
export function wireTexture(): THREE.Texture {
  return draw(
    128,
    64,
    121,
    (g, rnd) => {
      g.clearRect(0, 0, 128, 64);
      g.strokeStyle = '#8f9397';
      g.lineWidth = 1.6;
      for (let x = -24; x < 152; x += 11) {
        g.beginPath();
        g.ellipse(x, 32, 13, 28, 0.25, 0, Math.PI * 2);
        g.stroke();
      }
      g.lineWidth = 1.4;
      for (let i = 0; i < 40; i++) {
        const x = rnd() * 128;
        const y = 4 + rnd() * 56;
        g.beginPath();
        g.moveTo(x - 3, y - 3);
        g.lineTo(x + 3, y + 3);
        g.moveTo(x + 3, y - 3);
        g.lineTo(x - 3, y + 3);
        g.stroke();
      }
    },
    true,
  );
}

/** One bay of steel lattice (a frame and its cross-bracing) on transparent (alphaTest), rust on dark paint. */
export function latticeTexture(): THREE.Texture {
  return draw(128, 128, 131, (g, rnd) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = '#4a4540';
    g.lineCap = 'square';
    g.lineWidth = 12;
    g.strokeRect(6, 6, 116, 116);
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(8, 8);
    g.lineTo(120, 120);
    g.moveTo(120, 8);
    g.lineTo(8, 120);
    g.stroke();
    g.globalCompositeOperation = 'source-atop';
    blotches(g, rnd, 128, 128, 14, [100, 50, 24], 0.3, 0.6, 6, 20);
    speckle(g, rnd, 128, 128, 600, 0.3);
    g.fillStyle = 'rgba(160, 160, 150, 0.25)';
    g.fillRect(0, 0, 128, 3);
    g.globalCompositeOperation = 'source-over';
  });
}

/** A wooden crate's side: boards, a frame and a brace, "MACHINE PARTS" stencilled, the Eye small in a corner. */
export function crateTexture(): THREE.Texture {
  return draw(256, 256, 141, (g, rnd) => {
    for (let i = 0; i < 6; i++) {
      const v = 112 + rnd() * 30;
      g.fillStyle = rgba(v, v * 0.76, v * 0.5);
      g.fillRect(0, i * 43, 256, 41);
      g.fillStyle = 'rgba(40, 26, 14, 0.25)';
      for (let k = 0; k < 8; k++) g.fillRect(0, i * 43 + rnd() * 41, 256, 1);
    }
    g.fillStyle = '#2a1c10';
    for (let i = 1; i < 6; i++) g.fillRect(0, i * 43 - 2, 256, 2);
    g.strokeStyle = '#5a3c22';
    g.lineWidth = 16;
    g.strokeRect(8, 8, 240, 240);
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(14, 242);
    g.lineTo(242, 14);
    g.stroke();
    g.fillStyle = '#1c140c';
    for (const [x, y] of [
      [8, 8],
      [248, 8],
      [8, 248],
      [248, 248],
      [128, 8],
      [128, 248],
    ]) {
      g.fillRect(x - 2, y - 2, 4, 4);
    }
    g.fillStyle = 'rgba(18, 14, 10, 0.88)';
    fitText(g, 'MACHINE PARTS', 128, 104, 190, 34, STENCIL);
    g.font = `bold 18px ${STENCIL}`;
    g.fillText('THIS WAY UP  ↑', 128, 140);
    g.fillText('No. 7  ·  HANDLE WITH CARE', 128, 162);
    drawEye(g, 200, 204, 18, 'rgba(160, 22, 16, 0.9)', false);
    flake(g, rnd, 40, 80, 180, 90, 0.3);
    blotches(g, rnd, 256, 256, 10, [20, 14, 8], 0.15, 0.35, 10, 40);
  });
}

/** The tramp's hull plating, 8 m by 4.8 m a tile (waterline at -1.2): red boot-topping, black plates, rivets, rust. */
export function hullTexture(): THREE.Texture {
  return draw(512, 512, 151, (g, rnd) => {
    const H = 512;
    const vy = (y: number): number => H * (1 - (y + 1.6) / 4.8);
    g.fillStyle = '#111214';
    g.fillRect(0, 0, 512, H);
    // Boot-topping from below the water to 0.6 above it.
    g.fillStyle = '#5a1712';
    g.fillRect(0, vy(-0.6), 512, H - vy(-0.6));
    g.fillStyle = '#d6d2c4';
    g.fillRect(0, vy(3.12), 512, H - vy(3.12) - (H - vy(3.2)));
    // Plates: strakes 1.2 m high, butts every 2 m; rivets along the seams.
    g.strokeStyle = 'rgba(0, 0, 0, 0.7)';
    g.lineWidth = 2;
    for (let y = -1.6; y < 3.2; y += 1.2) {
      g.beginPath();
      g.moveTo(0, vy(y));
      g.lineTo(512, vy(y));
      g.stroke();
    }
    g.fillStyle = 'rgba(160, 160, 160, 0.22)';
    for (let y = -1.6; y < 3.2; y += 1.2) for (let x = 2; x < 512; x += 7) g.fillRect(x, vy(y) - 4, 2, 2);
    for (let b = 0; b < 4; b++) {
      for (let k = 0; k < 4; k++) {
        const x = b * 128 + (k % 2) * 64 + 20;
        const y0 = vy(-1.6 + k * 1.2 + 1.2);
        g.fillStyle = 'rgba(0, 0, 0, 0.6)';
        g.fillRect(x, y0, 2, 512 * (1.2 / 4.8));
        g.fillStyle = 'rgba(160, 160, 160, 0.2)';
        for (let y = y0; y < y0 + 128; y += 7) g.fillRect(x + 5, y, 2, 2);
      }
    }
    // Rust from the scuppers and along the waterline; a scrape where the fenders rub.
    for (let i = 0; i < 6; i++) {
      const x = 30 + rnd() * 460;
      g.fillStyle = '#1a1a1a';
      g.fillRect(x - 4, vy(2.9), 9, 5);
      const grad = g.createLinearGradient(0, vy(2.9), 0, vy(0.4));
      grad.addColorStop(0, 'rgba(120, 58, 26, 0.85)');
      grad.addColorStop(1, 'rgba(120, 58, 26, 0)');
      g.fillStyle = grad;
      g.fillRect(x - 3 - rnd() * 3, vy(2.9), 5 + rnd() * 6, vy(0.4) - vy(2.9));
    }
    streaks(g, rnd, 512, H, 40, [100, 50, 24], 0.35, vy(3.1));
    blotches(g, rnd, 512, 70, 30, [110, 56, 28], 0.3, 0.6, 6, 30);
    g.save();
    g.translate(0, vy(-0.6) - 30);
    blotches(g, rnd, 512, 40, 30, [90, 44, 20], 0.3, 0.6, 6, 26);
    g.restore();
    speckle(g, rnd, 512, H, 4000, 0.12);
  });
}

// ---------------------------------------------------------------- atlases

/** A rectangle of an atlas, in its pixels (top-left origin). */
export type Rect = readonly [number, number, number, number];
export const ATLAS = 512;

/** Where each painted thing lies in the paint atlas. */
export const PAINT: Record<
  'dock7' | 'seven' | 'eye' | 'harbour' | 'warehouse' | 'marigold' | 'tyres' | 'line0' | 'line1' | 'line2' | 'line3' | 'line4' | 'line5' | 'arrow',
  Rect
> = {
  dock7: [0, 0, 288, 96],
  seven: [288, 0, 96, 96],
  eye: [384, 0, 128, 96],
  harbour: [0, 96, 512, 64],
  warehouse: [0, 160, 512, 64],
  marigold: [0, 224, 320, 64],
  tyres: [320, 224, 192, 64],
  line0: [0, 288, 256, 48],
  line1: [256, 288, 256, 48],
  line2: [0, 336, 256, 48],
  line3: [256, 336, 256, 48],
  line4: [0, 384, 256, 48],
  line5: [256, 384, 256, 48],
  arrow: [448, 432, 64, 80],
};
/** Bay numbers 1..7, yellow stencils, each 64 × 80 along the atlas's foot. */
export const BAY = (n: number): Rect => [(n - 1) * 64, 432, 64, 80];

const SHIPPING = [
  ['ATLAS LINE', 'ALU 4471'],
  ['NORTH STAR S.S. CO.', 'NS 2093'],
  ['HOLLIS & KANE', 'HK 118'],
  ['MERIDIAN', 'MRD 7750'],
  ['CAPE LINES', 'CL 3302'],
  ['ORIENT FREIGHT', 'OF 615'],
] as const;

/** Flaking paint and stencils on transparent, read with alphaTest: wall lettering, ground markings, the boat's name. */
export function paintAtlas(): THREE.Texture {
  return draw(
    ATLAS,
    ATLAS,
    161,
    (g, rnd) => {
      g.clearRect(0, 0, ATLAS, ATLAS);
      const cream = '#cfc6ad';
      const yellow = '#c9a227';
      const text = (r: Rect, s: string, colour: string, size: number, family: string, amount: number): void => {
        g.fillStyle = colour;
        fitText(g, s, r[0] + r[2] / 2, r[1] + r[3] / 2 + 2, r[2] - 16, size, family);
        flake(g, rnd, r[0], r[1], r[2], r[3], amount);
      };
      text(PAINT.dock7, 'DOCK 7', cream, 84, STENCIL, 1.2);
      text(PAINT.seven, '7', '#d8cfa8', 96, STENCIL, 1);
      text(PAINT.harbour, 'HARBOUR BOARD  ·  NO ADMITTANCE', cream, 44, STENCIL, 1.5);
      text(PAINT.warehouse, 'WAREHOUSE  SEVEN', cream, 52, SERIF, 1.2);
      text(PAINT.marigold, 'MARIGOLD', '#dcd8cc', 54, SERIF, 0.5);
      // The Eye, sprayed.
      const e = PAINT.eye;
      drawEye(g, e[0] + e[2] / 2, e[1] + e[3] / 2 - 8, 44);
      // Tyre marks: arcs of dark rubber.
      const t = PAINT.tyres;
      g.strokeStyle = 'rgba(8, 8, 8, 0.9)';
      for (const off of [0, 22]) {
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(t[0] + 4, t[1] + 14 + off);
        g.bezierCurveTo(t[0] + 70, t[1] + 6 + off, t[0] + 120, t[1] + 30 + off, t[0] + t[2] - 4, t[1] + 20 + off);
        g.stroke();
      }
      flake(g, rnd, t[0], t[1], t[2], t[3], 2.5);
      // Shipping lines on the containers, with their numbers and some chalk.
      const lines = [PAINT.line0, PAINT.line1, PAINT.line2, PAINT.line3, PAINT.line4, PAINT.line5];
      lines.forEach((r, i) => {
        g.fillStyle = '#d9d3c0';
        fitText(g, SHIPPING[i][0], r[0] + r[2] / 2, r[1] + 16, r[2] - 20, 24, STENCIL);
        g.font = `bold 16px ${STENCIL}`;
        g.fillText(SHIPPING[i][1], r[0] + r[2] * 0.3, r[1] + 38);
        g.strokeStyle = 'rgba(225, 225, 215, 0.85)';
        g.lineWidth = 2;
        g.beginPath();
        const cx = r[0] + r[2] * 0.72;
        for (let k = 0; k < 3 + (i % 3); k++) {
          g.moveTo(cx + k * 6, r[1] + 30);
          g.lineTo(cx + k * 6 + 2, r[1] + 44);
        }
        g.moveTo(cx - 3, r[1] + 40);
        g.lineTo(cx + 26, r[1] + 33);
        g.stroke();
        flake(g, rnd, r[0], r[1], r[2], r[3], 1);
      });
      for (let n = 1; n <= 7; n++) {
        const r = BAY(n);
        g.fillStyle = yellow;
        fitText(g, String(n), r[0] + r[2] / 2, r[1] + r[3] / 2 + 3, r[2] - 6, 76, STENCIL);
        flake(g, rnd, r[0], r[1], r[2], r[3], 2);
      }
      const a = PAINT.arrow;
      g.fillStyle = yellow;
      g.beginPath();
      g.moveTo(a[0] + 32, a[1] + 4);
      g.lineTo(a[0] + 60, a[1] + 36);
      g.lineTo(a[0] + 42, a[1] + 36);
      g.lineTo(a[0] + 42, a[1] + 76);
      g.lineTo(a[0] + 22, a[1] + 76);
      g.lineTo(a[0] + 22, a[1] + 36);
      g.lineTo(a[0] + 4, a[1] + 36);
      g.closePath();
      g.fill();
      flake(g, rnd, a[0], a[1], a[2], a[3], 2);
    },
    true,
    false,
  );
}

/** Where each board lies in the sign atlas. */
export const SIGN: Record<'wharf' | 'smoking' | 'eyeSign' | 'sailings' | 'union' | 'clock' | 'tide' | 'chalk' | 'clip' | 'hatch', Rect> = {
  wharf: [0, 0, 256, 128],
  smoking: [256, 0, 256, 128],
  eyeSign: [0, 128, 128, 128],
  sailings: [128, 128, 128, 192],
  union: [256, 128, 128, 192],
  clock: [384, 128, 128, 128],
  tide: [448, 256, 64, 256],
  chalk: [0, 320, 256, 192],
  clip: [256, 320, 96, 128],
  hatch: [352, 320, 96, 192],
};

/** Enamel signs, posters, the stopped clock, the tide board, the tally board, the watchman's clipboard (opaque). */
export function signAtlas(): THREE.Texture {
  return draw(
    ATLAS,
    ATLAS,
    171,
    (g, rnd) => {
      g.fillStyle = '#222';
      g.fillRect(0, 0, ATLAS, ATLAS);
      const chips = (r: Rect, n: number, colour = 'rgba(70, 40, 20, 0.6)'): void => {
        g.fillStyle = colour;
        for (let i = 0; i < n; i++) g.fillRect(r[0] + rnd() * r[2], r[1] + rnd() * r[3], 2 + rnd() * 6, 2 + rnd() * 4);
      };
      const enamel = (r: Rect, ground: string, border: string): void => {
        g.fillStyle = ground;
        g.fillRect(r[0], r[1], r[2], r[3]);
        g.strokeStyle = border;
        g.lineWidth = 6;
        g.strokeRect(r[0] + 6, r[1] + 6, r[2] - 12, r[3] - 12);
      };
      // PRIVATE WHARF.
      let r = SIGN.wharf;
      enamel(r, '#d9d1b8', '#1d2a44');
      g.fillStyle = '#1d2a44';
      fitText(g, 'PRIVATE WHARF', r[0] + 128, r[1] + 38, 220, 34, SERIF);
      g.font = `bold 16px ${STENCIL}`;
      g.fillText('HARBOUR BOARD  ·  DOCK No. 7', r[0] + 128, r[1] + 70);
      g.font = `13px ${STENCIL}`;
      g.fillText('TRESPASSERS WILL BE PROSECUTED', r[0] + 128, r[1] + 96);
      chips(r, 30);
      drawEye(g, r[0] + 214, r[1] + 92, 20);
      // NO SMOKING.
      r = SIGN.smoking;
      enamel(r, '#e1ddd0', '#8e1a14');
      g.fillStyle = '#8e1a14';
      fitText(g, 'NO SMOKING', r[0] + 128, r[1] + 52, 220, 44, STENCIL);
      g.font = `bold 15px ${STENCIL}`;
      g.fillText('BY ORDER  ·  HARBOUR BOARD', r[0] + 128, r[1] + 92);
      chips(r, 24);
      // The Eye on a rusty plate.
      r = SIGN.eyeSign;
      g.fillStyle = '#4a3d33';
      g.fillRect(r[0], r[1], r[2], r[3]);
      chips(r, 60, 'rgba(110, 60, 30, 0.7)');
      drawEye(g, r[0] + 64, r[1] + 60, 46);
      // Sailings notice.
      r = SIGN.sailings;
      g.fillStyle = '#cfc5a6';
      g.fillRect(r[0], r[1], r[2], r[3]);
      g.fillStyle = '#1c1a16';
      fitText(g, 'SAILINGS', r[0] + 64, r[1] + 22, 110, 22, SERIF);
      g.font = `10px ${STENCIL}`;
      g.textAlign = 'left';
      const ships = ['MARIGOLD   5.00 a.m.', 'CORA BELLE   tide', 'ST. ANSELM   Thurs', 'NORTHFIELD   —', 'LADY GREY   Sat'];
      ships.forEach((s, i) => g.fillText(s, r[0] + 10, r[1] + 52 + i * 18));
      g.fillRect(r[0] + 10, r[1] + 150, 108, 2);
      g.fillText('ALL CARGO TO BE', r[0] + 10, r[1] + 166);
      g.fillText('CLEARED BY FOREMAN', r[0] + 10, r[1] + 180);
      chips(r, 30, 'rgba(90, 70, 40, 0.4)');
      // Union meeting poster.
      r = SIGN.union;
      g.fillStyle = '#b8ac8a';
      g.fillRect(r[0], r[1], r[2], r[3]);
      g.fillStyle = '#7a1b14';
      fitText(g, 'DOCKERS!', r[0] + 64, r[1] + 30, 112, 30, STENCIL);
      g.fillStyle = '#1c1a16';
      g.font = `bold 13px ${STENCIL}`;
      g.textAlign = 'center';
      g.fillText('MASS MEETING', r[0] + 64, r[1] + 70);
      g.fillText('FRIDAY 8 P.M.', r[0] + 64, r[1] + 90);
      g.font = `11px ${STENCIL}`;
      g.fillText('LOCAL 1199 HALL', r[0] + 64, r[1] + 112);
      g.fillText('A FAIR DAY FOR', r[0] + 64, r[1] + 140);
      g.fillText('A FAIR WAGE', r[0] + 64, r[1] + 156);
      g.fillStyle = 'rgba(30, 20, 10, 0.5)';
      g.beginPath();
      g.moveTo(r[0] + 100, r[1] + r[3]);
      g.lineTo(r[0] + r[2], r[1] + r[3] - 50);
      g.lineTo(r[0] + r[2], r[1] + r[3]);
      g.fill();
      chips(r, 30, 'rgba(60, 50, 30, 0.5)');
      // The clock, stopped at ten to five.
      r = SIGN.clock;
      {
        const cx = r[0] + 64;
        const cy = r[1] + 64;
        g.fillStyle = '#1a1a1a';
        g.fillRect(r[0], r[1], r[2], r[3]);
        g.fillStyle = '#e4dcc4';
        g.beginPath();
        g.arc(cx, cy, 58, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#1e1a16';
        g.lineWidth = 3;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          g.beginPath();
          g.moveTo(cx + Math.sin(a) * 44, cy - Math.cos(a) * 44);
          g.lineTo(cx + Math.sin(a) * 52, cy - Math.cos(a) * 52);
          g.stroke();
        }
        const hand = (a: number, len: number, w: number): void => {
          g.lineWidth = w;
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
          g.stroke();
        };
        hand(((4 + 50 / 60) / 12) * Math.PI * 2, 30, 5);
        hand((50 / 60) * Math.PI * 2, 46, 3);
        g.fillStyle = 'rgba(80, 60, 30, 0.25)';
        g.beginPath();
        g.arc(cx + 12, cy + 18, 30, 0, Math.PI * 2);
        g.fill();
      }
      // The tide board: metres and tenths, 3.2 m of it, the foot under the water.
      r = SIGN.tide;
      g.fillStyle = '#d8d4c6';
      g.fillRect(r[0], r[1], r[2], r[3]);
      g.fillStyle = '#141414';
      const perM = r[3] / 3.2;
      for (let k = 0; k <= 32; k++) {
        const y = r[1] + r[3] - k * (perM / 10);
        g.fillRect(r[0] + (k % 5 ? 36 : 22), y - 1.5, k % 5 ? 20 : 34, 3);
        if (k % 10 === 0) {
          g.font = `bold 18px ${STENCIL}`;
          g.textAlign = 'center';
          g.fillText(String(k / 10), r[0] + 12, y - 8);
        }
      }
      g.fillStyle = 'rgba(20, 40, 24, 0.85)';
      g.fillRect(r[0], r[1] + r[3] - perM * 0.8, r[2], perM * 0.8);
      chips(r, 20, 'rgba(70, 60, 40, 0.5)');
      // The foreman's tally board.
      r = SIGN.chalk;
      {
        g.fillStyle = '#1b231e';
        g.fillRect(r[0], r[1], r[2], r[3]);
        g.save();
        g.translate(r[0], r[1]);
        for (let i = 0; i < 14; i++) {
          const x = rnd() * 256;
          const y = rnd() * 192;
          const grad = g.createRadialGradient(x, y, 0, x, y, 30);
          grad.addColorStop(0, 'rgba(200, 205, 200, 0.07)');
          grad.addColorStop(1, 'rgba(200, 205, 200, 0)');
          g.fillStyle = grad;
          g.fillRect(x - 30, y - 30, 60, 60);
        }
        g.fillStyle = g.strokeStyle = 'rgba(225, 228, 220, 0.88)';
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.font = `bold 15px ${CHALK}`;
        g.fillText('DOCK 7 — TALLY', 12, 16);
        g.font = `11px ${CHALK}`;
        g.fillText('BAY', 12, 38);
        g.fillText('CRATES', 52, 38);
        g.fillText('CONSIGNEE', 120, 38);
        g.fillText('FOR', 200, 38);
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(10, 46);
        g.lineTo(246, 46);
        g.stroke();
        const tally = (x: number, y: number, n: number): void => {
          g.lineWidth = 1.6;
          for (let k = 0; k < n; k++) {
            const gx = x + Math.floor(k / 5) * 22 + (k % 5) * 4;
            g.beginPath();
            if (k % 5 === 4) {
              g.moveTo(gx - 17, y + 5);
              g.lineTo(gx + 1, y - 5);
            } else {
              g.moveTo(gx, y - 6);
              g.lineTo(gx + 1, y + 6);
            }
            g.stroke();
          }
        };
        const rows: [string, number, string, string][] = [
          ['3', 8, 'KESSLER & CO', 'PIER 4'],
          ['5', 4, 'H. VOGT', 'RAIL'],
          ['7', 12, '', ''],
        ];
        rows.forEach(([bay, n, who, to], i) => {
          const y = 64 + i * 30;
          g.font = `12px ${CHALK}`;
          g.fillText(bay, 18, y);
          tally(52, y, n);
          if (who) g.fillText(who, 120, y);
          if (to) g.fillText(to, 200, y);
        });
        // The last row: the consignee is the Eye, the destination rubbed out, "+1" beside the twelve.
        const y = 124;
        drawEye(g, 146, y, 14, 'rgba(190, 40, 30, 0.95)', false);
        const smear = g.createLinearGradient(190, 0, 250, 0);
        smear.addColorStop(0, 'rgba(160, 168, 160, 0.35)');
        smear.addColorStop(1, 'rgba(160, 168, 160, 0.15)');
        g.fillStyle = smear;
        g.fillRect(192, y - 10, 54, 20);
        g.fillStyle = 'rgba(225, 228, 220, 0.9)';
        g.font = `bold 30px ${CHALK}`;
        g.fillText('+1', 100, y + 30);
        g.font = `11px ${CHALK}`;
        g.fillText('12 — MARIGOLD — 5 a.m.', 12, 178);
        g.restore();
      }
      // The watchman's clipboard.
      r = SIGN.clip;
      g.fillStyle = '#6b4a2c';
      g.fillRect(r[0], r[1], r[2], r[3]);
      g.fillStyle = '#ddd6c2';
      g.fillRect(r[0] + 8, r[1] + 18, r[2] - 16, r[3] - 26);
      g.fillStyle = '#2b2b2b';
      g.fillRect(r[0] + 30, r[1] + 8, 36, 14);
      g.fillStyle = 'rgba(30, 30, 60, 0.75)';
      for (let i = 0; i < 9; i++) g.fillRect(r[0] + 14, r[1] + 34 + i * 10, 20 + rnd() * 46, 1.5);
      // The hatch's steel door: plates, rivets, a dogged handle (the porthole is built over it).
      r = SIGN.hatch;
      g.fillStyle = '#1a1b1d';
      g.fillRect(r[0], r[1], r[2], r[3]);
      g.strokeStyle = '#0a0a0b';
      g.lineWidth = 6;
      g.strokeRect(r[0] + 6, r[1] + 6, r[2] - 12, r[3] - 12);
      g.fillStyle = 'rgba(150, 150, 150, 0.35)';
      for (let y = r[1] + 12; y < r[1] + r[3] - 8; y += 9) {
        g.fillRect(r[0] + 10, y, 3, 3);
        g.fillRect(r[0] + r[2] - 13, y, 3, 3);
      }
      g.fillStyle = 'rgba(110, 56, 26, 0.6)';
      for (let i = 0; i < 6; i++) g.fillRect(r[0] + 14 + rnd() * 60, r[1] + 100 + rnd() * 20, 3, 30 + rnd() * 50);
      g.fillStyle = '#3a3a3a';
      g.fillRect(r[0] + 70, r[1] + 110, 10, 30);
      speckle(g, rnd, ATLAS, ATLAS, 3000, 0.08);
    },
    true,
    false,
  );
}

// ---------------------------------------------------------------- soft things

/** A white radial blob (pools of light, the searchlight's disc, the far lights). */
export function glowTexture(): THREE.Texture {
  return draw(
    128,
    128,
    181,
    (g) => {
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    },
    true,
    false,
  );
}

/** A soft, lumpy bank of mist (also the funnel's smoke). */
export function mistTexture(): THREE.Texture {
  return draw(
    256,
    128,
    191,
    (g, rnd) => {
      g.clearRect(0, 0, 256, 128);
      for (let i = 0; i < 26; i++) {
        const x = 40 + rnd() * 176;
        const y = 44 + rnd() * 40;
        const r = 20 + rnd() * 34;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(255,255,255,0.22)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    true,
    false,
  );
}

/** Rime on the cold crate's edges: white towards the rims, clear in the middle (transparent, alpha in the map). */
export function frostTexture(): THREE.Texture {
  return draw(128, 128, 201, (g, rnd) => {
    g.clearRect(0, 0, 128, 128);
    const edge = g.createLinearGradient(0, 0, 0, 128);
    edge.addColorStop(0, 'rgba(225,238,255,0.75)');
    edge.addColorStop(0.18, 'rgba(225,238,255,0)');
    edge.addColorStop(0.82, 'rgba(225,238,255,0)');
    edge.addColorStop(1, 'rgba(225,238,255,0.8)');
    g.fillStyle = edge;
    g.fillRect(0, 0, 128, 128);
    const side = g.createLinearGradient(0, 0, 128, 0);
    side.addColorStop(0, 'rgba(225,238,255,0.6)');
    side.addColorStop(0.15, 'rgba(225,238,255,0)');
    side.addColorStop(0.85, 'rgba(225,238,255,0)');
    side.addColorStop(1, 'rgba(225,238,255,0.6)');
    g.fillStyle = side;
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i++) {
      const x = rnd() * 128;
      const y = rnd() * 128;
      const edgeness = Math.max(Math.abs(x - 64), Math.abs(y - 64)) / 64;
      g.fillStyle = `rgba(235,245,255,${edgeness * edgeness * 0.6 * rnd()})`;
      g.fillRect(x, y, 1.5, 1.5);
    }
  });
}

/** Small ripples for the harbour (tangent-space normals). */
export function waterNormalTexture(): THREE.Texture {
  return draw(
    256,
    256,
    211,
    (g, rnd) => {
      const S = 256;
      const hgt = new Float32Array(S * S);
      const waves: [number, number, number, number][] = [];
      for (let i = 0; i < 9; i++) waves.push([1 + Math.floor(rnd() * 5), Math.floor(rnd() * 7) - 3, rnd() * Math.PI * 2, 0.4 + rnd() * 0.6]);
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          let v = 0;
          for (const [kx, ky, ph, a] of waves) v += a * Math.sin(((kx * x + ky * y) / S) * Math.PI * 2 + ph);
          hgt[y * S + x] = v;
        }
      }
      const img = g.createImageData(S, S);
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const dx = (hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x + S - 1) % S)]) * 0.6;
          const dy = (hgt[((y + S - 1) % S) * S + x] - hgt[((y + 1) % S) * S + x]) * 0.6;
          const len = Math.hypot(dx, dy, 1);
          const o = (y * S + x) * 4;
          img.data[o] = (-dx / len) * 127.5 + 127.5;
          img.data[o + 1] = (-dy / len) * 127.5 + 127.5;
          img.data[o + 2] = (1 / len) * 127.5 + 127.5;
          img.data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    },
    false,
  );
}
