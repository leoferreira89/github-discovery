import * as THREE from 'three';
import { mulberry32 } from '../layout';
import { baked, paintedAs } from '../baked-textures';
import { canvas } from '../office-textures';

/**
 * The Whitlock's painted canvas textures (map 3): light, tintable brick and stone (the vertex colours give each house
 * its own), pavement flags, cobbles, tar and gravel, wallpaper, a pattern sheet (her rug, the kitchen's lino, the
 * quilt), an atlas of signs and papers, the cordon's tape, the room sheet behind the lit windows, linden leaves, the
 * fire escape's iron bars and the far fronts. All drawn once with a seeded random; nothing is loaded. Outside a browser
 * (the tests) each is an empty texture.
 */

type Ctx = CanvasRenderingContext2D;
type Rnd = () => number;

function draw(w: number, h: number, seed: number, fn: (g: Ctx, rnd: Rnd) => void, srgb = true, repeat = true, flipY = true): THREE.Texture {
  const done = baked(`wl:${seed}`); // spec 0056 M1: drawn offline, if it was
  if (done) return done;
  const cg = canvas(w, h);
  if (!cg) return new THREE.Texture();
  fn(cg[1], mulberry32(seed));
  const t = new THREE.CanvasTexture(cg[0]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.flipY = flipY;
  return paintedAs(`wl:${seed}`, t);
}

const rgba = (r: number, g: number, b: number, a = 1): string => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

function speckle(g: Ctx, rnd: Rnd, w: number, h: number, n: number, a: number): void {
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = rgba(v, v, v, rnd() * a);
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
}

function blotches(g: Ctx, rnd: Rnd, w: number, h: number, n: number, c: [number, number, number], a0: number, a1: number, r0: number, r1: number): void {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = r0 + rnd() * (r1 - r0);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rgba(...c, a0 + rnd() * (a1 - a0)));
    grad.addColorStop(1, rgba(...c, 0));
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function streaks(g: Ctx, rnd: Rnd, w: number, h: number, n: number, c: [number, number, number], a: number): void {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h * 0.6;
    const len = h * (0.1 + rnd() * 0.5);
    const grad = g.createLinearGradient(0, y, 0, y + len);
    grad.addColorStop(0, rgba(...c, a * (0.4 + rnd() * 0.6)));
    grad.addColorStop(1, rgba(...c, 0));
    g.fillStyle = grad;
    g.fillRect(x, y, 1 + rnd() * 5, len);
  }
}

function text(g: Ctx, s: string, cx: number, cy: number, maxW: number, size: number, font: string, fill: string): void {
  g.font = `${size}px ${font}`;
  const w = g.measureText(s).width;
  if (w > maxW) g.font = `${(size * maxW) / w}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fill;
  g.fillText(s, cx, cy);
}

const SERIF = 'Georgia, "Times New Roman", serif';
const BOLD_SERIF = `bold ${SERIF}`;
const SANS = '"Franklin Gothic Medium", "Arial Narrow", Arial, sans-serif';
const BOLD_SANS = `bold ${SANS}`;
const SCRIPT = '"Brush Script MT", "Segoe Script", cursive';

// ---------------------------------------------------------------- walls

/** Brick, 4 m a tile, pale so the vertex colour makes it red, brown or buff: sooty mortar, streaks from the sills. */
export function brickTexture(): THREE.Texture {
  return draw(512, 512, 301, (g, rnd) => {
    g.fillStyle = '#6e6862';
    g.fillRect(0, 0, 512, 512);
    const bw = 28;
    const bh = 9.6;
    for (let row = 0; row * bh < 512; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < 512; x += bw) {
        const v = 170 + rnd() * 55;
        const burnt = rnd() < 0.07 ? 0.62 : 1;
        g.fillStyle = rgba(v * burnt, (v - 8 + rnd() * 10) * burnt, (v - 14 + rnd() * 10) * burnt);
        g.fillRect(x + 1.2, row * bh + 1.2, bw - 2.2, bh - 2);
      }
    }
    speckle(g, rnd, 512, 512, 6000, 0.16);
    streaks(g, rnd, 512, 512, 80, [20, 16, 14], 0.35);
    blotches(g, rnd, 512, 512, 22, [30, 28, 26], 0.08, 0.22, 20, 70);
  });
}

/** Ashlar, 4 m a tile: big pale blocks, V-cut joints (rusticated), weathering; tintable (limestone, granite). */
export function stoneTexture(): THREE.Texture {
  return draw(512, 512, 311, (g, rnd) => {
    g.fillStyle = '#625f5a';
    g.fillRect(0, 0, 512, 512);
    const bh = 51.2;
    for (let row = 0; row * bh < 512; row++) {
      let x = row % 2 ? -77 : 0;
      while (x < 512) {
        const w = 120 + rnd() * 50;
        const v = 196 + rnd() * 30;
        g.fillStyle = rgba(v, v - 3, v - 9);
        g.fillRect(x + 3, row * bh + 3, w - 6, bh - 6);
        // The joint's shadowed lower lip.
        g.fillStyle = 'rgba(40,38,34,0.35)';
        g.fillRect(x + 3, row * bh + bh - 6, w - 6, 3);
        x += w;
      }
    }
    speckle(g, rnd, 512, 512, 9000, 0.2);
    streaks(g, rnd, 512, 512, 50, [30, 28, 24], 0.3);
    blotches(g, rnd, 512, 512, 18, [40, 44, 36], 0.06, 0.18, 20, 80);
  });
}

// ---------------------------------------------------------------- ground

/** Pavement flags, 4 m a tile (1 m flags in rows, a broken one, oil and wet). */
export function slabsTexture(): THREE.Texture {
  return draw(512, 512, 321, (g, rnd) => {
    g.fillStyle = '#3a3a3a';
    g.fillRect(0, 0, 512, 512);
    const s = 128;
    for (let r = 0; r < 4; r++) {
      const off = r % 2 ? s / 2 : 0;
      for (let c = -1; c < 5; c++) {
        const v = 150 + rnd() * 40;
        g.fillStyle = rgba(v, v, v + 3);
        g.fillRect(c * s + off + 2, r * s + 2, s - 4, s - 4);
      }
    }
    speckle(g, rnd, 512, 512, 9000, 0.25);
    blotches(g, rnd, 512, 512, 30, [20, 20, 22], 0.15, 0.35, 10, 50);
    g.strokeStyle = 'rgba(30,30,30,0.8)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      let x = rnd() * 512;
      let y = rnd() * 512;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) g.lineTo((x += (rnd() - 0.5) * 60), (y += (rnd() - 0.5) * 60));
      g.stroke();
    }
  });
}

/** Granite setts in rows, 3 m a tile, with tarred patches where the alley was mended. */
export function cobblesTexture(): THREE.Texture {
  return draw(512, 512, 331, (g, rnd) => {
    g.fillStyle = '#1e1d1c';
    g.fillRect(0, 0, 512, 512);
    const rh = 512 / 30;
    for (let r = 0; r < 30; r++) {
      let x = -rnd() * 20;
      while (x < 512) {
        const w = 24 + rnd() * 14;
        const v = 92 + rnd() * 50;
        g.fillStyle = rgba(v, v - 2, v - 4);
        g.beginPath();
        g.ellipse(x + w / 2, r * rh + rh / 2, w / 2 - 1.5, rh / 2 - 1.5, 0, 0, Math.PI * 2);
        g.fill();
        x += w;
      }
    }
    speckle(g, rnd, 512, 512, 6000, 0.2);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = rgba(24, 25, 27, 0.92);
      g.beginPath();
      const x = rnd() * 512;
      const y = rnd() * 512;
      g.moveTo(x, y);
      for (let k = 0; k < 7; k++) g.lineTo(x + (rnd() - 0.3) * 140, y + (rnd() - 0.3) * 110);
      g.fill();
    }
    blotches(g, rnd, 512, 512, 20, [8, 8, 9], 0.2, 0.45, 15, 60);
  });
}

/** Tar and gravel, 4 m a tile: grit, the seams of the felt, tar patches, a damp ring or two. Tintable. */
export function roofTexture(): THREE.Texture {
  return draw(512, 512, 341, (g, rnd) => {
    g.fillStyle = '#5a5856';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26000; i++) {
      const v = 60 + rnd() * 120;
      g.fillStyle = rgba(v, v - 4, v - 8, 0.8);
      g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 2.5, 1 + rnd() * 2);
    }
    g.fillStyle = 'rgba(20,20,20,0.55)';
    for (let y = 0; y < 512; y += 128) g.fillRect(0, y, 512, 3);
    blotches(g, rnd, 512, 512, 14, [16, 16, 18], 0.4, 0.75, 20, 70);
    blotches(g, rnd, 512, 512, 10, [120, 118, 110], 0.08, 0.16, 30, 80);
  });
}

// ---------------------------------------------------------------- her rooms

/** Damask-ish wallpaper, 0.6 m a tile: pale (tinted per room), a stripe and a motif, faded. */
export function wallpaperTexture(): THREE.Texture {
  return draw(256, 256, 351, (g, rnd) => {
    g.fillStyle = '#d8d4c8';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(150,140,120,0.35)';
    for (const x of [0, 128]) g.fillRect(x + 58, 0, 12, 256);
    g.strokeStyle = 'rgba(120,110,95,0.5)';
    g.lineWidth = 3;
    for (const [cx, cy] of [
      [0, 0],
      [128, 128],
      [256, 0],
      [0, 256],
      [256, 256],
    ] as const) {
      for (const s of [1, -1]) {
        g.beginPath();
        g.moveTo(cx, cy - 40);
        g.bezierCurveTo(cx + 34 * s, cy - 30, cx + 30 * s, cy + 10, cx, cy + 40);
        g.stroke();
        g.beginPath();
        g.arc(cx + 18 * s, cy - 4, 6, 0, Math.PI * 2);
        g.stroke();
      }
    }
    speckle(g, rnd, 256, 256, 1500, 0.08);
  });
}

export type Rect = readonly [number, number, number, number];

/** The pattern sheet's parts (pixels of a 1024 sheet, top-left origin). */
export const PATTERN = {
  rug: [0, 0, 512, 352],
  lino: [512, 0, 512, 512],
  quilt: [0, 352, 512, 160],
  curtain: [0, 512, 512, 256],
  shade: [512, 512, 256, 256],
  velvet: [768, 512, 256, 256],
  plaster: [0, 768, 512, 256],
  leather: [512, 768, 256, 256],
} as const satisfies Record<string, Rect>;
export const PATTERN_SIZE = 1024;

/** Her rug (a worn Persian), the kitchen's checked lino, the quilt, curtain stuff, the lamp's silk, velvet, plaster. */
export function patternTexture(): THREE.Texture {
  return draw(PATTERN_SIZE, PATTERN_SIZE, 361, (g, rnd) => {
    // The rug.
    {
      const [x, y, w, h] = PATTERN.rug;
      g.fillStyle = '#5a1a18';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#1a1f3a';
      g.lineWidth = 22;
      g.strokeRect(x + 22, y + 22, w - 44, h - 44);
      g.strokeStyle = '#b08a4a';
      g.lineWidth = 4;
      g.strokeRect(x + 8, y + 8, w - 16, h - 16);
      g.strokeRect(x + 38, y + 38, w - 76, h - 76);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = i % 2 ? '#b08a4a' : '#d0c090';
        const t = i / 40;
        g.fillRect(x + 22 + t * (w - 44), y + 18, 6, 8);
        g.fillRect(x + 22 + t * (w - 44), y + h - 26, 6, 8);
      }
      const cx = x + w / 2;
      const cy = y + h / 2;
      g.fillStyle = '#1a1f3a';
      g.beginPath();
      g.moveTo(cx - 130, cy);
      g.lineTo(cx, cy - 90);
      g.lineTo(cx + 130, cy);
      g.lineTo(cx, cy + 90);
      g.closePath();
      g.fill();
      g.fillStyle = '#8a3a22';
      g.beginPath();
      g.moveTo(cx - 80, cy);
      g.lineTo(cx, cy - 55);
      g.lineTo(cx + 80, cy);
      g.lineTo(cx, cy + 55);
      g.closePath();
      g.fill();
      g.fillStyle = '#c9a860';
      g.beginPath();
      g.arc(cx, cy, 18, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 70; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(176,138,74,0.7)' : 'rgba(30,36,70,0.7)';
        const a = rnd() * Math.PI * 2;
        const r = 110 + rnd() * 40;
        g.fillRect(cx + Math.cos(a) * r * 1.3 - 3, cy + Math.sin(a) * r * 0.75 - 3, 6, 6);
      }
      // Wear down the middle, where she walked.
      const wear = g.createRadialGradient(cx, cy, 10, cx, cy, 220);
      wear.addColorStop(0, 'rgba(170,140,110,0.28)');
      wear.addColorStop(1, 'rgba(170,140,110,0)');
      g.fillStyle = wear;
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = rgba(0, 0, 0, rnd() * 0.25);
        g.fillRect(x + rnd() * w, y + rnd() * h, 1, 2);
      }
    }
    // Lino: cream and oxblood checks, 16 to the tile.
    {
      const [x, y, w] = PATTERN.lino;
      const s = w / 16;
      for (let r = 0; r < 16; r++)
        for (let c = 0; c < 16; c++) {
          const v = (r + c) % 2 ? [190, 180, 150] : [92, 40, 34];
          const j = (rnd() - 0.5) * 14;
          g.fillStyle = rgba(v[0] + j, v[1] + j, v[2] + j);
          g.fillRect(x + c * s, y + r * s, s, s);
        }
      blotches(g, rnd, w, w, 0, [0, 0, 0], 0, 0, 1, 2);
      for (let i = 0; i < 3000; i++) {
        g.fillStyle = rgba(30, 20, 10, rnd() * 0.15);
        g.fillRect(x + rnd() * w, y + rnd() * w, 2, 2);
      }
    }
    // The quilt: patches.
    {
      const [x, y, w, h] = PATTERN.quilt;
      const cols = ['#7a6a8a', '#a89070', '#6a7a6a', '#b0a080', '#8a5a5a', '#5a6a8a'];
      const s = 32;
      for (let r = 0; r < h / s; r++)
        for (let c = 0; c < w / s; c++) {
          g.fillStyle = cols[Math.floor(rnd() * cols.length)];
          g.fillRect(x + c * s, y + r * s, s, s);
          g.strokeStyle = 'rgba(240,230,210,0.35)';
          g.lineWidth = 1;
          g.strokeRect(x + c * s + 2, y + r * s + 2, s - 4, s - 4);
        }
    }
    // Curtain stuff: heavy, folds.
    {
      const [x, y, w, h] = PATTERN.curtain;
      for (let i = 0; i < w; i++) {
        const v = 0.7 + 0.3 * Math.sin(i * 0.19 + Math.sin(i * 0.05) * 2);
        g.fillStyle = rgba(200 * v, 190 * v, 170 * v);
        g.fillRect(x + i, y, 1, h);
      }
      speckle(g, rnd, w, h, 0, 0);
    }
    // The lamp's silk shade: pleats.
    {
      const [x, y, w, h] = PATTERN.shade;
      for (let i = 0; i < w; i++) {
        const v = 0.82 + 0.18 * Math.sin(i * 0.8);
        g.fillStyle = rgba(250 * v, 225 * v, 175 * v);
        g.fillRect(x + i, y, 1, h);
      }
    }
    // Velvet.
    {
      const [x, y, w, h] = PATTERN.velvet;
      g.fillStyle = '#bdb8b0';
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 5000; i++) {
        g.fillStyle = rgba(255, 255, 255, rnd() * 0.12);
        g.fillRect(x + rnd() * w, y + rnd() * h, 2, 1);
      }
    }
    // Plaster: soft, a water stain.
    {
      const [x, y, w, h] = PATTERN.plaster;
      g.fillStyle = '#d6d0c4';
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 6000; i++) {
        g.fillStyle = rgba(120, 110, 95, rnd() * 0.08);
        g.fillRect(x + rnd() * w, y + rnd() * h, 2, 2);
      }
    }
    // Leather (the notebook, the desk's blotter).
    {
      const [x, y, w, h] = PATTERN.leather;
      g.fillStyle = '#b8a890';
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = rgba(60, 40, 20, rnd() * 0.2);
        g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 1);
      }
    }
  });
}

// ---------------------------------------------------------------- signs and papers

export const SIGN_SIZE = 1024;
export const SIGNS = {
  whitlock: [0, 0, 512, 96],
  lindenArms: [512, 0, 512, 96],
  mercantile: [0, 96, 512, 96],
  pharmacy: [512, 96, 512, 96],
  tailor: [0, 192, 512, 96],
  diner: [512, 192, 512, 96],
  barber: [0, 288, 256, 96],
  bakery: [256, 288, 256, 96],
  florist: [512, 288, 256, 96],
  hardware: [768, 288, 256, 96],
  timetable: [0, 384, 192, 256],
  busSign: [192, 384, 128, 128],
  police: [320, 384, 192, 96],
  plate: [320, 480, 128, 64],
  streetSign: [192, 576, 320, 64],
  diploma: [512, 384, 256, 192],
  poster1: [768, 384, 128, 192],
  poster2: [896, 384, 128, 192],
  ghost: [0, 640, 512, 192],
  books: [512, 576, 512, 128],
  papers: [512, 704, 256, 128],
  folder: [768, 704, 256, 128],
  noParking: [0, 832, 256, 64],
  newspaper: [256, 832, 256, 128],
  calendar: [512, 832, 128, 192],
  picture: [640, 832, 192, 160],
  print: [832, 832, 192, 192],
  awning: [0, 896, 256, 64],
  awningGreen: [0, 960, 256, 64],
  dial: [256, 960, 128, 64],
  letters: [384, 960, 128, 64],
} as const satisfies Record<string, Rect>;
export type SignKey = keyof typeof SIGNS;

/** Every sign and paper of the map on one sheet (one material, one batch). */
export function signTexture(): THREE.Texture {
  return draw(SIGN_SIZE, SIGN_SIZE, 371, (g, rnd) => {
    g.fillStyle = '#222';
    g.fillRect(0, 0, SIGN_SIZE, SIGN_SIZE);
    const board = (r: Rect, bg: string, s: string, ink: string, font = BOLD_SERIF, border = ''): void => {
      const [x, y, w, h] = r;
      g.fillStyle = bg;
      g.fillRect(x, y, w, h);
      if (border) {
        g.strokeStyle = border;
        g.lineWidth = 4;
        g.strokeRect(x + 6, y + 6, w - 12, h - 12);
      }
      text(g, s, x + w / 2, y + h / 2 + 2, w - 40, h * 0.55, font, ink);
    };
    // Carved in the lintel: pale stone, letters cut (dark below, lit above).
    {
      const [x, y, w, h] = SIGNS.whitlock;
      g.fillStyle = '#c9c3b5';
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 2000; i++) {
        g.fillStyle = rgba(80, 76, 70, rnd() * 0.2);
        g.fillRect(x + rnd() * w, y + rnd() * h, 2, 2);
      }
      text(g, 'THE  WHITLOCK', x + w / 2 + 1.5, y + h / 2 + 3, w - 50, 54, `bold ${SERIF}`, 'rgba(255,255,250,0.55)');
      text(g, 'THE  WHITLOCK', x + w / 2, y + h / 2 + 1, w - 50, 54, `bold ${SERIF}`, '#3c3832');
      g.strokeStyle = '#8a8478';
      g.lineWidth = 3;
      g.strokeRect(x + 10, y + 10, w - 20, h - 20);
    }
    board(SIGNS.lindenArms, '#1d3a2c', 'LINDEN ARMS · HOTEL', '#e8c070', BOLD_SERIF, '#c8a050');
    board(SIGNS.mercantile, '#121212', 'LINDEN MERCANTILE CO.', '#d8b060', BOLD_SERIF, '#a88040');
    board(SIGNS.pharmacy, '#5a1414', 'ASHGROVE PHARMACY', '#f0e8d8', BOLD_SANS, '#e0d0b0');
    board(SIGNS.tailor, '#1c2230', 'M. KESSLER · TAILOR', '#e0d8c0', BOLD_SERIF, '#a09878');
    // The diner's sign is lit: cream ground, red letters.
    board(SIGNS.diner, '#f0e2c0', 'LINDEN DINER', '#b0201a', BOLD_SANS, '#b0201a');
    board(SIGNS.barber, '#e8e2d4', 'BARBER', '#1a2a5a', BOLD_SANS, '#a01a1a');
    board(SIGNS.bakery, '#3a2a1a', 'BAKERY', '#e8d0a0', BOLD_SERIF);
    board(SIGNS.florist, '#24341f', 'FLOWERS', '#e8e0c8', `italic ${BOLD_SERIF}`);
    board(SIGNS.hardware, '#2a2a30', 'HARDWARE', '#e0c060', BOLD_SANS);
    // The bus timetable: a frame, the route, ruled lines and no times on them.
    {
      const [x, y, w, h] = SIGNS.timetable;
      g.fillStyle = '#e8e2d2';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#1a3a6a';
      g.fillRect(x, y, w, 40);
      text(g, 'ROUTE 7 · LINDEN AV', x + w / 2, y + 21, w - 16, 18, BOLD_SANS, '#f0f0f0');
      g.strokeStyle = 'rgba(40,40,40,0.6)';
      g.lineWidth = 1;
      for (let k = 0; k < 9; k++) {
        g.beginPath();
        g.moveTo(x + 12, y + 64 + k * 20);
        g.lineTo(x + w - 12, y + 64 + k * 20);
        g.stroke();
      }
      text(g, 'WEEKDAYS', x + w / 2, y + 52, w, 12, BOLD_SANS, '#333');
    }
    {
      const [x, y, w, h] = SIGNS.busSign;
      g.fillStyle = '#222';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#c8b030';
      g.beginPath();
      g.arc(x + w / 2, y + h / 2, w / 2 - 4, 0, Math.PI * 2);
      g.fill();
      text(g, 'BUS', x + w / 2, y + h / 2 - 16, w - 30, 34, BOLD_SANS, '#1a1a1a');
      text(g, 'STOP', x + w / 2, y + h / 2 + 18, w - 30, 30, BOLD_SANS, '#1a1a1a');
    }
    {
      const [x, y, w, h] = SIGNS.police;
      g.fillStyle = '#e8e8e4';
      g.fillRect(x, y, w, h);
      text(g, 'POLICE', x + w / 2, y + h * 0.7, w - 30, 30, BOLD_SANS, '#111');
      g.fillStyle = '#b89a3a';
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
        const r = k % 2 ? 9 : 20;
        g.lineTo(x + w / 2 + Math.cos(a) * r, y + 26 + Math.sin(a) * r);
      }
      g.fill();
    }
    board(SIGNS.plate, '#e0c030', '4N·2217', '#111', BOLD_SANS, '#111');
    board(SIGNS.streetSign, '#1e4a2e', 'LINDEN AV', '#f0f0e8', BOLD_SANS);
    // The diploma: parchment, a seal, her name.
    {
      const [x, y, w, h] = SIGNS.diploma;
      g.fillStyle = '#e6dcc0';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#8a7a50';
      g.lineWidth = 3;
      g.strokeRect(x + 8, y + 8, w - 16, h - 16);
      text(g, 'VESPER MEDICAL COLLEGE', x + w / 2, y + 34, w - 30, 18, BOLD_SERIF, '#2a2418');
      text(g, 'Doctor of Medicine', x + w / 2, y + 66, w - 40, 16, `italic ${SERIF}`, '#3a3020');
      text(g, 'Eleanor Margaret Graves', x + w / 2, y + 100, w - 40, 24, SCRIPT, '#1a1408');
      g.fillStyle = '#9a2a1a';
      g.beginPath();
      g.arc(x + w - 46, y + h - 40, 18, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#3a3020';
      g.lineWidth = 1;
      for (const lx of [x + 30, x + 110]) {
        g.beginPath();
        g.moveTo(lx, y + h - 36);
        g.lineTo(lx + 70, y + h - 36);
        g.stroke();
      }
    }
    // A theatre bill and a notice, half torn.
    {
      const [x, y, w, h] = SIGNS.poster1;
      g.fillStyle = '#c8a050';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#1a1a1a';
      g.fillRect(x + 8, y + 50, w - 16, 80);
      text(g, 'TONIGHT', x + w / 2, y + 24, w - 12, 22, BOLD_SANS, '#5a1010');
      text(g, 'ORPHEUM', x + w / 2, y + 150, w - 12, 20, BOLD_SERIF, '#1a1a1a');
      text(g, 'DANCE BAND', x + w / 2, y + 172, w - 12, 14, BOLD_SANS, '#1a1a1a');
    }
    {
      const [x, y, w, h] = SIGNS.poster2;
      g.fillStyle = '#dcd8c8';
      g.fillRect(x, y, w, h);
      text(g, 'ROOMS', x + w / 2, y + 40, w - 16, 28, BOLD_SERIF, '#222');
      text(g, 'TO LET', x + w / 2, y + 74, w - 16, 26, BOLD_SERIF, '#222');
      text(g, 'Apply within', x + w / 2, y + 120, w - 16, 14, `italic ${SERIF}`, '#333');
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(x + w, y + h - 50);
      g.lineTo(x + w - 40, y + h);
      g.lineTo(x + w, y + h);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }
    // A painted advertisement on brick, faded nearly away.
    {
      const [x, y, w, h] = SIGNS.ghost;
      g.fillStyle = '#7a6e66';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(40,52,74,0.55)';
      g.fillRect(x + 10, y + 10, w - 20, h - 20);
      text(g, "MORRELL'S DAIRY", x + w / 2, y + 70, w - 50, 56, BOLD_SERIF, 'rgba(230,220,190,0.7)');
      text(g, 'FRESH MILK DAILY', x + w / 2, y + 136, w - 90, 36, BOLD_SANS, 'rgba(220,180,120,0.65)');
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = rgba(110, 100, 92, rnd() * 0.5);
        g.fillRect(x + rnd() * w, y + rnd() * h, 2 + rnd() * 3, 1 + rnd() * 2);
      }
    }
    // Book spines.
    {
      const [x, y, w, h] = SIGNS.books;
      let bx = x;
      const cols = ['#5a1a14', '#1a2a44', '#2a3a22', '#6a5a3a', '#3a2a2a', '#7a6a50', '#22222a', '#4a3a5a'];
      while (bx < x + w) {
        const bw = 10 + rnd() * 16;
        const bh = h * (0.7 + rnd() * 0.3);
        g.fillStyle = cols[Math.floor(rnd() * cols.length)];
        g.fillRect(bx, y + h - bh, bw - 1, bh);
        g.fillStyle = 'rgba(210,180,100,0.7)';
        g.fillRect(bx + 2, y + h - bh + 10, bw - 5, 3);
        g.fillRect(bx + 2, y + h - 18, bw - 5, 2);
        bx += bw;
      }
    }
    // A typed sheet; a manila folder with its tab.
    {
      const [x, y, w, h] = SIGNS.papers;
      g.fillStyle = '#e8e4d8';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(30,30,30,0.6)';
      for (let k = 0; k < 10; k++) g.fillRect(x + 16, y + 14 + k * 11, (w - 32) * (0.5 + rnd() * 0.5), 3);
    }
    {
      const [x, y, w, h] = SIGNS.folder;
      g.fillStyle = '#c8a870';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#e8e0c8';
      g.fillRect(x + 20, y + 16, 100, 26);
      text(g, 'No. 0417', x + 70, y + 30, 90, 16, BOLD_SANS, '#2a2a2a');
      g.strokeStyle = 'rgba(90,70,40,0.6)';
      g.strokeRect(x + 4, y + 4, w - 8, h - 8);
    }
    board(SIGNS.noParking, '#e8e8e0', 'NO PARKING', '#a01010', SANS, '#a01010');
    {
      const [x, y, w, h] = SIGNS.newspaper;
      g.fillStyle = '#d0ccbc';
      g.fillRect(x, y, w, h);
      text(g, 'THE HERALD', x + w / 2, y + 18, w - 20, 22, BOLD_SERIF, '#111');
      g.fillStyle = '#111';
      g.fillRect(x + 10, y + 32, w - 20, 2);
      text(g, 'DOCTOR FOUND DEAD', x + w / 2, y + 50, w - 20, 18, BOLD_SANS, '#111');
      g.fillStyle = 'rgba(30,30,30,0.5)';
      for (let k = 0; k < 6; k++) for (let c = 0; c < 3; c++) g.fillRect(x + 12 + c * 80, y + 68 + k * 9, 70, 3);
    }
    {
      const [x, y, w, h] = SIGNS.calendar;
      g.fillStyle = '#e8e2d0';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#8a2a1a';
      g.fillRect(x, y, w, 70);
      text(g, 'DECEMBER', x + w / 2, y + 84, w - 10, 14, BOLD_SANS, '#222');
      g.fillStyle = 'rgba(30,30,30,0.6)';
      for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) g.fillRect(x + 8 + c * 16, y + 100 + r * 17, 10, 8);
    }
    {
      const [x, y, w, h] = SIGNS.picture;
      const sky = g.createLinearGradient(0, y, 0, y + h);
      sky.addColorStop(0, '#6a7a8a');
      sky.addColorStop(1, '#c8b890');
      g.fillStyle = sky;
      g.fillRect(x, y, w, h);
      g.fillStyle = '#3a4a32';
      g.beginPath();
      g.moveTo(x, y + h * 0.7);
      g.quadraticCurveTo(x + w * 0.4, y + h * 0.45, x + w, y + h * 0.65);
      g.lineTo(x + w, y + h);
      g.lineTo(x, y + h);
      g.fill();
    }
    {
      const [x, y, w, h] = SIGNS.print;
      g.fillStyle = '#d8d0b8';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#4a4438';
      g.beginPath();
      g.ellipse(x + w / 2, y + h * 0.42, 34, 44, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(x + w / 2 - 50, y + h * 0.62, 100, 60);
    }
    for (const [r, a, b] of [
      [SIGNS.awning, '#7a1d1d', '#d9cdb5'],
      [SIGNS.awningGreen, '#1d4a3a', '#d9cdb5'],
    ] as const) {
      const [x, y, w, h] = r;
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? a : b;
        g.fillRect(x + (i * w) / 8, y, w / 8, h);
      }
    }
    {
      const [x, y, w, h] = SIGNS.dial;
      g.fillStyle = '#d8b878';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#3a2a1a';
      for (let k = 0; k < 12; k++) g.fillRect(x + 10 + k * 9, y + 20, 2, 18);
      g.fillStyle = '#a01010';
      g.fillRect(x + 70, y + 12, 2, 36);
    }
    {
      const [x, y, w, h] = SIGNS.letters;
      g.fillStyle = '#e0d8c4';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(30,30,60,0.6)';
      for (let k = 0; k < 4; k++) g.fillRect(x + 14, y + 12 + k * 11, w - 40, 2);
    }
  });
}

/** The cordon's tape: POLICE LINE, over and over (2 m a repeat along u). */
export function tapeTexture(): THREE.Texture {
  return draw(512, 32, 381, (g) => {
    g.fillStyle = '#d8cfa8';
    g.fillRect(0, 0, 512, 32);
    for (const x of [128, 384]) text(g, 'POLICE LINE', x, 17, 230, 22, BOLD_SANS, '#141414');
    g.fillStyle = '#141414';
    g.fillRect(0, 0, 512, 2);
    g.fillRect(0, 30, 512, 2);
  });
}

// ---------------------------------------------------------------- the lit windows

/** The room sheet's panels, as interiors.ts takes them ([u0, v0, u1, v1], top-down). */
export const ROOMS = {
  parlour: [0, 0, 0.25, 0.5],
  kitchen: [0.25, 0, 0.5, 0.5],
  bedroom: [0.5, 0, 0.75, 0.5],
  hall: [0.75, 0, 1, 0.5],
  hers: [0, 0.5, 0.25, 1],
  pharmacy: [0.25, 0.5, 0.5, 1],
  store: [0.5, 0.5, 0.75, 1],
  diner: [0.75, 0.5, 1, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type RoomKey = keyof typeof ROOMS;

/**
 * The rooms behind the windows (interiors.ts draws one, with parallax, in each lit or dark window): eight panels of
 * 256 px, top-down (flipY off, as the glTF photos are).
 */
export function roomSheetTexture(): THREE.Texture {
  return draw(
    1024,
    512,
    391,
    (g) => {
      const panel = (i: number, wall: [string, string], floor: string, fn: (x: number, y: number) => void): void => {
        const x = (i % 4) * 256;
        const y = Math.floor(i / 4) * 256;
        const grad = g.createLinearGradient(0, y, 0, y + 256);
        grad.addColorStop(0, wall[0]);
        grad.addColorStop(1, wall[1]);
        g.fillStyle = grad;
        g.fillRect(x, y, 256, 256);
        g.fillStyle = floor;
        g.fillRect(x, y + 200, 256, 56);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x, y + 196, 256, 6);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(x, y, 256, 14);
        fn(x, y);
      };
      const lamp = (x: number, y: number, r: number, c: string): void => {
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, c);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      };
      const frame = (x: number, y: number, w: number, h: number): void => {
        g.fillStyle = '#3a2a1a';
        g.fillRect(x, y, w, h);
        g.fillStyle = '#7a6a50';
        g.fillRect(x + 4, y + 4, w - 8, h - 8);
      };
      panel(0, ['#8a6a3a', '#5a4024'], '#3a2416', (x, y) => {
        frame(x + 40, y + 70, 50, 40);
        g.fillStyle = '#3a1a14';
        g.fillRect(x + 110, y + 150, 120, 50);
        g.fillRect(x + 110, y + 130, 120, 24);
        lamp(x + 200, y + 110, 90, 'rgba(255,210,140,0.85)');
        g.fillStyle = '#2a1a10';
        g.fillRect(x + 196, y + 120, 6, 80);
      });
      panel(1, ['#c8c8b8', '#9a9a8a'], '#5a4a3a', (x, y) => {
        g.fillStyle = '#e8e8e0';
        g.fillRect(x + 20, y + 140, 120, 60);
        g.fillStyle = '#d8d8d0';
        g.fillRect(x + 20, y + 40, 100, 60);
        g.fillStyle = '#4a4a4a';
        g.fillRect(x + 170, y + 120, 60, 80);
        lamp(x + 128, y + 20, 110, 'rgba(240,240,220,0.7)');
      });
      panel(2, ['#9a7a7a', '#6a4a4a'], '#3a2a20', (x, y) => {
        g.fillStyle = '#e0d8c8';
        g.fillRect(x + 60, y + 160, 150, 40);
        g.fillStyle = '#4a2a20';
        g.fillRect(x + 60, y + 120, 12, 80);
        frame(x + 150, y + 60, 40, 50);
        lamp(x + 40, y + 140, 70, 'rgba(255,200,150,0.7)');
      });
      panel(3, ['#5a4a3a', '#3a2a20'], '#2a1a10', (x, y) => {
        g.fillStyle = '#1a120c';
        g.fillRect(x + 90, y + 50, 70, 150);
        lamp(x + 128, y + 24, 60, 'rgba(255,200,120,0.6)');
      });
      // Hers: the green paper, the bookcase, the lamp on the desk, the diploma.
      panel(4, ['#4a5a44', '#2e3a2a'], '#3a2416', (x, y) => {
        g.fillStyle = '#2a1a10';
        g.fillRect(x + 10, y + 60, 60, 140);
        for (let k = 0; k < 4; k++) {
          for (let b = 0; b < 8; b++) {
            g.fillStyle = ['#5a1a14', '#1a2a44', '#6a5a3a', '#2a3a22'][(b + k) % 4];
            g.fillRect(x + 14 + b * 7, y + 70 + k * 32, 5, 26);
          }
        }
        frame(x + 120, y + 80, 44, 34);
        lamp(x + 200, y + 130, 80, 'rgba(255,214,150,0.9)');
        g.fillStyle = '#2a1a10';
        g.fillRect(x + 160, y + 160, 90, 40);
      });
      panel(5, ['#3a3a34', '#22221e'], '#1a1a18', (x, y) => {
        for (let k = 0; k < 4; k++) {
          g.fillStyle = '#4a3a2a';
          g.fillRect(x + 10, y + 50 + k * 36, 236, 4);
          for (let b = 0; b < 22; b++) {
            g.fillStyle = ['#a08050', '#5a7a8a', '#d8d0b0', '#8a3a2a'][(b + k) % 4];
            g.fillRect(x + 14 + b * 10, y + 30 + k * 36, 6, 20);
          }
        }
        g.fillStyle = '#2a1e14';
        g.fillRect(x + 30, y + 170, 196, 30);
        lamp(x + 128, y + 60, 120, 'rgba(200,220,255,0.35)');
      });
      panel(6, ['#2a2620', '#1a1612'], '#141210', (x, y) => {
        for (let b = 0; b < 9; b++) {
          g.fillStyle = ['#6a3a2a', '#3a4a6a', '#7a7050', '#4a5a3a'][b % 4];
          g.fillRect(x + 12 + b * 26, y + 90, 22, 80);
        }
        g.fillStyle = '#1a140e';
        g.fillRect(x, y + 170, 256, 30);
        lamp(x + 60, y + 40, 70, 'rgba(255,200,120,0.25)');
      });
      panel(7, ['#d8c8a0', '#a89060'], '#6a2a20', (x, y) => {
        g.fillStyle = '#8a2a20';
        g.fillRect(x, y + 150, 256, 50);
        g.fillStyle = '#d8d0c0';
        g.fillRect(x, y + 146, 256, 6);
        for (let k = 0; k < 6; k++) {
          g.fillStyle = '#c8c8c0';
          g.fillRect(x + 20 + k * 40, y + 200, 6, 40);
          g.fillStyle = '#a01a14';
          g.beginPath();
          g.ellipse(x + 23 + k * 40, y + 198, 14, 5, 0, 0, Math.PI * 2);
          g.fill();
        }
        lamp(x + 128, y + 30, 140, 'rgba(255,250,220,0.8)');
      });
    },
    true,
    false,
    false,
  );
}

// ---------------------------------------------------------------- leaves, iron, far fronts

/** A clump of linden leaves (heart-shaped, two greens and the yellow of December's last), alpha for alphaTest. */
export function leavesTexture(): THREE.Texture {
  return draw(
    256,
    256,
    401,
    (g, rnd) => {
      g.clearRect(0, 0, 256, 256);
      for (let i = 0; i < 160; i++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * 112;
        const x = 128 + Math.cos(a) * d;
        const y = 128 + Math.sin(a) * d;
        const s = 7 + rnd() * 8;
        const k = rnd();
        g.fillStyle = k < 0.15 ? rgba(150, 130, 50) : k < 0.6 ? rgba(52 + rnd() * 20, 72 + rnd() * 26, 32) : rgba(36, 54, 26);
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * Math.PI * 2);
        g.beginPath();
        g.moveTo(0, s);
        g.bezierCurveTo(-s * 1.3, 0, -s * 0.6, -s * 1.1, 0, -s * 0.5);
        g.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, 0, 0, s);
        g.fill();
        g.restore();
      }
      g.strokeStyle = 'rgba(40,30,20,1)';
      g.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(128, 128);
        g.lineTo(128 + (rnd() - 0.5) * 200, 128 + (rnd() - 0.5) * 200);
        g.stroke();
      }
    },
    true,
    false,
  );
}

/** Iron bars, 16 to the tile along u (the escape's slatted floors and its railings), alpha for alphaTest. */
export function barsTexture(): THREE.Texture {
  return draw(
    128,
    16,
    411,
    (g) => {
      g.clearRect(0, 0, 128, 16);
      for (let i = 0; i < 16; i++) {
        g.fillStyle = '#2a2c2e';
        g.fillRect(i * 8 + 1, 0, 4, 16);
        g.fillStyle = '#4a4c4e';
        g.fillRect(i * 8 + 1, 0, 1, 16);
      }
    },
    true,
    true,
  );
}

// ---------------------------------------------------------------- relief (normal maps)

/** A tangent-space normal map from a height field drawn on a canvas (white high), wrapping at the edges. */
function normalsFrom(key: string, size: number, strength: number, paint: (g: Ctx) => void): THREE.Texture {
  const done = baked(`wl:${key}`);
  if (done) return done;
  const hg = canvas(size, size);
  const ng = canvas(size, size);
  if (!hg || !ng) return new THREE.Texture();
  paint(hg[1]);
  const src = hg[1].getImageData(0, 0, size, size).data;
  const out = ng[1].createImageData(size, size);
  const h = (x: number, y: number): number => src[((((y + size) % size) * size + ((x + size) % size)) * 4)] / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Canvas rows run down, the texture's v up (flipY): a rise down the rows is a fall in v.
      const nx = (h(x - 1, y) - h(x + 1, y)) * strength;
      const ny = (h(x, y + 1) - h(x, y - 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      out.data[o] = (nx / l) * 127.5 + 127.5;
      out.data[o + 1] = (ny / l) * 127.5 + 127.5;
      out.data[o + 2] = (1 / l) * 127.5 + 127.5;
      out.data[o + 3] = 255;
    }
  }
  ng[1].putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(ng[0]);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return paintedAs(`wl:${key}`, t);
}

/** The brick's relief: each brick proud of its raked joint, its face a little uneven (the same courses as brickTexture). */
export function brickNormalTexture(): THREE.Texture {
  return normalsFrom('brickN', 512, 2.4, (g) => {
    const rnd = mulberry32(302);
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    const bw = 28;
    const bh = 9.6;
    for (let row = 0; row * bh < 512; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < 512; x += bw) {
        const v = 190 + rnd() * 50;
        g.fillStyle = rgba(v * 0.8, v * 0.8, v * 0.8);
        g.fillRect(x + 1.2, row * bh + 1.2, bw - 2.2, bh - 2);
        g.fillStyle = rgba(v, v, v);
        g.fillRect(x + 2, row * bh + 1.8, bw - 3.6, bh - 3.2);
        // Chipped arrises here and there.
        if (rnd() < 0.2) {
          g.fillStyle = rgba(v * 0.6, v * 0.6, v * 0.6);
          g.fillRect(x + 1.2 + rnd() * (bw - 6), row * bh + 1.2, 3 + rnd() * 3, 1.5);
        }
      }
    }
    speckle(g, rnd, 512, 512, 4000, 0.12);
  });
}

/** The ashlar's relief: the V-cut joints round each block (the same blocks as stoneTexture), a tooled face. */
export function stoneNormalTexture(): THREE.Texture {
  return normalsFrom('stoneN', 512, 1.8, (g) => {
    const rnd = mulberry32(311);
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    const bh = 51.2;
    for (let row = 0; row * bh < 512; row++) {
      let x = row % 2 ? -77 : 0;
      while (x < 512) {
        const w = 120 + rnd() * 50;
        rnd();
        // The V: three steps up from the joint to the face.
        for (const [d, v] of [
          [2, 90],
          [4, 170],
          [6, 225],
        ] as const) {
          g.fillStyle = rgba(v, v, v);
          g.fillRect(x + d, row * bh + d, w - 2 * d, bh - 2 * d);
        }
        x += w;
      }
    }
    speckle(g, mulberry32(312), 512, 512, 9000, 0.1);
  });
}

// ---------------------------------------------------------------- gold leaf

/** Gold leaf on the shops' glass (512 × 128 each, transparent between the letters). */
export const LETTERS_SIZE = 1024;
export const LETTERS = {
  pharmacy: [0, 0, 512, 128],
  tailor: [512, 0, 512, 128],
  bakery: [0, 128, 512, 128],
  florist: [512, 128, 512, 128],
  diner: [0, 256, 512, 128],
  barber: [512, 256, 512, 128],
  mercantile: [0, 384, 512, 128],
  hardware: [512, 384, 512, 128],
  whitlock: [0, 512, 512, 128],
  lindenArms: [512, 512, 512, 128],
  cafe: [0, 640, 512, 128],
  laundry: [512, 640, 512, 128],
  liquors: [0, 768, 512, 128],
  loans: [512, 768, 512, 128],
  radio: [0, 896, 512, 128],
  cobbler: [512, 896, 512, 128],
} as const satisfies Record<string, Rect>;
export type LetterKey = keyof typeof LETTERS;

/** The sheet of gold leaf: shaded gold letters with their black outline (as a sign-writer gilds glass), clear round them. */
export function lettersTexture(): THREE.Texture {
  return draw(
    LETTERS_SIZE,
    LETTERS_SIZE,
    431,
    (g) => {
      g.clearRect(0, 0, LETTERS_SIZE, LETTERS_SIZE);
      const lines: Record<LetterKey, [string, string]> = {
        pharmacy: ['PRESCRIPTIONS', 'SODA  ·  CANDY  ·  CIGARS'],
        tailor: ['FINE TAILORING', 'CLEANING  ·  PRESSING'],
        bakery: ['FRESH BREAD', 'CAKES  ·  PIES  ·  ROLLS'],
        florist: ['CUT FLOWERS', 'WREATHS  ·  WEDDINGS'],
        diner: ['OPEN ALL NIGHT', 'BREAKFAST AT ANY HOUR'],
        barber: ['HAIRCUTS  ·  SHAVES', 'EST. 1911'],
        mercantile: ['DRY GOODS', 'NOTIONS  ·  LINENS'],
        hardware: ['HARDWARE', 'PAINTS  ·  TOOLS  ·  KEYS'],
        whitlock: ['THE WHITLOCK', 'APARTMENTS'],
        lindenArms: ['LINDEN ARMS', 'ROOMS BY THE WEEK'],
        cafe: ['LUNCHEONETTE', 'COFFEE  ·  PIE  ·  CHOPS'],
        laundry: ['LAUNDRY', 'SHIRTS  ·  HAND FINISHED'],
        liquors: ['LIQUORS', 'WINES  ·  SPIRITS  ·  BEER'],
        loans: ['LOANS', 'WATCHES  ·  JEWELRY'],
        radio: ['RADIOS', 'SALES  ·  TUBES  ·  REPAIRS'],
        cobbler: ['SHOE REPAIR', 'WHILE YOU WAIT'],
      };
      for (const [k, [a, b]] of Object.entries(lines) as [LetterKey, [string, string]][]) {
        const [x, y, w] = LETTERS[k];
        const cx = x + w / 2;
        const gold = g.createLinearGradient(0, y + 10, 0, y + 80);
        gold.addColorStop(0, '#fff2b8');
        gold.addColorStop(0.45, '#e0b050');
        gold.addColorStop(0.55, '#a87020');
        gold.addColorStop(1, '#f0d078');
        g.lineJoin = 'round';
        for (const [s, cy, size] of [
          [a, y + 50, 62],
          [b, y + 103, 30],
        ] as const) {
          g.font = `bold ${size}px ${SERIF}`;
          const m = g.measureText(s).width;
          if (m > w - 40) g.font = `bold ${(size * (w - 40)) / m}px ${SERIF}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.strokeStyle = 'rgba(16,10,4,0.95)';
          g.lineWidth = size > 40 ? 7 : 4;
          g.strokeText(s, cx, cy);
          g.fillStyle = gold;
          g.fillText(s, cx, cy);
        }
      }
    },
    true,
    false,
  );
}

/** Far fronts (the cross streets' ends, the blocks beyond): brick, a grid of windows, some lit; with its emissive map. */
export function farFrontTextures(): { map: THREE.Texture; emissive: THREE.Texture } {
  const S = 512;
  const [doneMap, doneLit] = [baked('wl:far'), baked('wl:farLit')];
  if (doneMap && doneLit) return { map: doneMap, emissive: doneLit };
  const cg = canvas(S, S);
  const eg = canvas(S, S);
  if (!cg || !eg) return { map: new THREE.Texture(), emissive: new THREE.Texture() };
  const g = cg[1];
  const e = eg[1];
  const rnd = mulberry32(421);
  g.fillStyle = '#8a8480';
  g.fillRect(0, 0, S, S);
  speckle(g, rnd, S, S, 8000, 0.2);
  streaks(g, rnd, S, S, 50, [20, 18, 16], 0.3);
  e.fillStyle = '#000';
  e.fillRect(0, 0, S, S);
  // 8 m a tile: 3 bays across, 3 floors up (each 2.67 m).
  const bay = S / 3;
  for (let f = 0; f < 3; f++)
    for (let c = 0; c < 3; c++) {
      const x = c * bay + bay * 0.3;
      const y = f * bay + bay * 0.22;
      const w = bay * 0.4;
      const h = bay * 0.55;
      g.fillStyle = '#c8c0b0';
      g.fillRect(x - 5, y + h, w + 10, 6);
      const lit = rnd() < 0.3;
      g.fillStyle = lit ? '#ffcf86' : '#10141a';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#1a1816';
      g.fillRect(x + w / 2 - 2, y, 4, h);
      g.fillRect(x, y + h / 2 - 2, w, 4);
      if (lit) {
        e.fillStyle = rnd() < 0.8 ? '#ffc070' : '#b0c8ff';
        e.fillRect(x, y, w, h);
        e.fillStyle = 'rgba(0,0,0,0.55)';
        e.fillRect(x, y, w * 0.25, h);
      }
    }
  const map = new THREE.CanvasTexture(cg[0]);
  const emissive = new THREE.CanvasTexture(eg[0]);
  for (const t of [map, emissive]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  return { map: paintedAs('wl:far', map), emissive: paintedAs('wl:farLit', emissive) };
}
