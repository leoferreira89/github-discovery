import * as THREE from 'three';
import { baked, paintedAs } from './baked-textures';
import { FacadeStyle, FLOOR_HEIGHT, mulberry32 } from './layout';

/** Procedural canvas textures for the city (spec 0003). Nothing is loaded from disk. */

/** World metres covered by one facade texture tile (4 bays × 4 floors). */
export const FACADE_TILE = FLOOR_HEIGHT * 4;

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const jitter = (rnd: () => number, base: [number, number, number], amount: number): string => {
  const j = (rnd() - 0.5) * amount;
  return `rgb(${base.map((v) => Math.max(0, Math.min(255, Math.round(v + j + (rnd() - 0.5) * amount * 0.4)))).join(',')})`;
};

const STYLE: Record<FacadeStyle, { kind: 'brick' | 'stone'; base: [number, number, number]; mortar: string; trim: string }> = {
  redBrick: { kind: 'brick', base: [122, 52, 38], mortar: '#4a3a33', trim: '#8f8577' },
  brownBrick: { kind: 'brick', base: [94, 62, 44], mortar: '#3c3029', trim: '#7d7466' },
  darkBrick: { kind: 'brick', base: [64, 42, 38], mortar: '#2a2220', trim: '#5e5850' },
  stone: { kind: 'stone', base: [118, 112, 100], mortar: '#5a554c', trim: '#9b9384' },
};

/**
 * Facade colour map + matching emissive map (lit windows only).
 * The tile is 4 × 4 window bays; v = 0 is street level.
 */
export function facadeTextures(style: FacadeStyle, seed: number): { map: THREE.Texture; emissive: THREE.Texture } {
  const key = `front:${style}:${seed}`;
  const [doneMap, doneLit] = [baked(key), baked(`${key}:lit`)]; // spec 0056 M1: drawn offline, if they were
  if (doneMap && doneLit) return { map: doneMap, emissive: doneLit };
  const size = 1024;
  const [c, ctx] = canvas(size);
  const [ec, ectx] = canvas(size);
  const rnd = mulberry32(seed);
  const s = STYLE[style];
  const pxPerM = size / FACADE_TILE;

  // Wall
  ctx.fillStyle = s.mortar;
  ctx.fillRect(0, 0, size, size);
  if (s.kind === 'brick') {
    const bw = 0.24 * pxPerM;
    const bh = 0.08 * pxPerM;
    for (let row = 0, y = 0; y < size; row++, y += bh) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < size; x += bw) {
        ctx.fillStyle = jitter(rnd, s.base, 34);
        ctx.fillRect(x + 1, y + 1, bw - 1.6, bh - 1.4);
      }
    }
  } else {
    const bw = 0.9 * pxPerM;
    const bh = 0.45 * pxPerM;
    for (let row = 0, y = 0; y < size; row++, y += bh) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < size; x += bw) {
        ctx.fillStyle = jitter(rnd, s.base, 22);
        ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      }
    }
  }
  // Grime: soft vertical streaks.
  for (let i = 0; i < 60; i++) {
    const x = rnd() * size;
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(10,8,6,${0.12 + rnd() * 0.15})`);
    ctx.fillStyle = g;
    ctx.fillRect(x, rnd() * size * 0.5, 4 + rnd() * 18, size);
  }

  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);

  // Window bays (canvas y grows downwards; floor 0 is at the bottom).
  const bay = size / 4;
  const ww = bay * 0.42;
  const wh = bay * 0.56;
  for (let floor = 0; floor < 4; floor++) {
    for (let col = 0; col < 4; col++) {
      const x = col * bay + (bay - ww) / 2;
      const y = size - (floor + 1) * bay + bay * 0.2;
      // Lintel + sill.
      ctx.fillStyle = s.trim;
      ctx.fillRect(x - 8, y - 14, ww + 16, 12);
      ctx.fillRect(x - 10, y + wh + 2, ww + 20, 10);
      // Frame.
      ctx.fillStyle = '#1c1a18';
      ctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);
      const lit = rnd() < 0.32;
      if (lit) {
        const warm = rnd() < 0.8;
        const g = ctx.createLinearGradient(0, y, 0, y + wh);
        g.addColorStop(0, warm ? '#ffd890' : '#cfe3ff');
        g.addColorStop(1, warm ? '#c27a2c' : '#6f8fb8');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, ww, wh);
        // Curtains / blind silhouettes.
        ctx.fillStyle = 'rgba(70,35,20,0.55)';
        if (rnd() < 0.5) {
          ctx.fillRect(x, y, ww * 0.22, wh);
          ctx.fillRect(x + ww * 0.78, y, ww * 0.22, wh);
        } else {
          ctx.fillRect(x, y, ww, wh * (0.2 + rnd() * 0.4));
        }
        ectx.fillStyle = warm ? '#ffcf86' : '#b9d2ff';
        ectx.fillRect(x, y, ww, wh);
        ectx.fillStyle = 'rgba(0,0,0,0.6)';
        ectx.fillRect(x, y, ww, wh * 0.2);
      } else {
        const g = ctx.createLinearGradient(x, y, x + ww, y + wh);
        g.addColorStop(0, '#2a3442');
        g.addColorStop(0.5, '#141b24');
        g.addColorStop(1, '#0b0f15');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, ww, wh);
      }
      // Mullions.
      ctx.fillStyle = '#1c1a18';
      ctx.fillRect(x + ww / 2 - 2, y, 4, wh);
      ctx.fillRect(x, y + wh * 0.45, ww, 4);
    }
  }
  return { map: paintedAs(key, toTexture(c)), emissive: paintedAs(`${key}:lit`, toTexture(ec)) };
}

/** Wet asphalt, 8 m tile. */
export function asphaltTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const rnd = mulberry32(7);
  ctx.fillStyle = '#26292e';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const v = 25 + rnd() * 40;
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.5)`;
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(10,12,15,${0.15 + rnd() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * size, rnd() * size, 20 + rnd() * 60, 10 + rnd() * 40, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(8,9,11,0.8)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 10; i++) {
    let x = rnd() * size;
    let y = rnd() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rnd() - 0.5) * 50;
      y += (rnd() - 0.5) * 50;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c);
}

/** Concrete sidewalk slabs, 3 m tile (2 × 2 slabs). */
export function sidewalkTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas(size);
  const rnd = mulberry32(11);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const v = 82 + rnd() * 16;
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
      ctx.fillRect(i * 128, j * 128, 128, 128);
    }
  }
  for (let i = 0; i < 2500; i++) {
    const v = 60 + rnd() * 50;
    ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
    ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
  }
  ctx.strokeStyle = '#3c3e42';
  ctx.lineWidth = 3;
  for (const p of [0, 128, 256]) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  return toTexture(c);
}

/** Vertical awning stripes. */
export function stripeTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(128);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? a : b;
    ctx.fillRect(i * 16, 0, 16, 128);
  }
  return toTexture(c);
}

/** Chain-link mesh (diamond wire on transparent). One tile = 0.5 m. Use with alphaTest. */
export function chainLinkTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = '#8a8f94';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(32, 0);
  ctx.lineTo(64, 32);
  ctx.lineTo(32, 64);
  ctx.closePath();
  ctx.stroke();
  return toTexture(c);
}

/** Glowing sign: coloured neon text on a dark panel. Returns texture + panel aspect ratio. */
export function signTexture(text: string, color: string): { texture: THREE.CanvasTexture; aspect: number } {
  const h = 128;
  const w = Math.max(256, Math.min(1024, text.length * 62 + 80));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = '#120d0b';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.font = 'bold 72px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { texture: t, aspect: w / h };
}

/** Wood planks for crates. */
export function crateTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256);
  const rnd = mulberry32(5);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = jitter(rnd, [134, 96, 58], 30);
    ctx.fillRect(0, i * 43, 256, 41);
  }
  ctx.strokeStyle = '#4a321c';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);
  ctx.beginPath();
  ctx.moveTo(10, 10);
  ctx.lineTo(246, 246);
  ctx.stroke();
  return toTexture(c);
}

/** Soft radial light pool decal (used additively under lamps). */
export function glowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,190,110,0.9)');
  g.addColorStop(0.4, 'rgba(255,160,80,0.35)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Clock face for the street clock. */
export function clockTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256);
  ctx.fillStyle = '#f3ead2';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a2420';
  ctx.lineWidth = 6;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96);
    ctx.lineTo(128 + Math.sin(a) * 110, 128 - Math.cos(a) * 110);
    ctx.stroke();
  }
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + 50, 128 - 30); // hour hand
  ctx.moveTo(128, 128);
  ctx.lineTo(128 - 10, 128 - 88); // minute hand
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The Herald on the newsstand (spec 0037): its front page on the stand's board and on the stack under the glass.
 * Until the late edition is out (after the notebook or 309: chapter1 calls setLateEdition) it is an ordinary night's
 * paper, nothing about her; then the late edition, the clue card's own picture (public/clues/late_edition.webp: its
 * top, masthead to byline with her portrait, the board's 5:3), so her face is the same everywhere.
 */
export function heraldTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 480;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const draw = (late: boolean) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (late && lateEditionPage?.complete && lateEditionPage.naturalWidth) ctx.drawImage(lateEditionPage, ...HERALD_CROP, 0, 0, c.width, c.height);
    else ordinaryPage(ctx);
    t.needsUpdate = true;
  };
  draw(lateEditionOut);
  heralds.add(draw);
  t.addEventListener('dispose', () => heralds.delete(draw));
  return t;
}

/** The late edition is out (or, on a reset, not yet): every Herald on the stands shows it. */
export function setLateEdition(on: boolean): void {
  lateEditionOut = on;
  if (on && !lateEditionPage && typeof Image !== 'undefined') {
    lateEditionPage = new Image();
    lateEditionPage.onload = () => {
      if (lateEditionOut) for (const d of heralds) d(true);
    };
    lateEditionPage.src = 'clues/late_edition.webp';
  }
  for (const d of heralds) d(on);
}

const heralds = new Set<(late: boolean) => void>();
let lateEditionOut = false;
let lateEditionPage: HTMLImageElement | null = null;

/** The page's top in late_edition.webp (1536 × 1024): x, y, width, height; 5:3 like the board. */
const HERALD_CROP = [205, 75, 1265, 759] as const;

/** An ordinary night's front page: the masthead, the city edition, the dock strike, a photograph of the piers. */
function ordinaryPage(ctx: CanvasRenderingContext2D): void {
  ctx.scale(1.5, 1.5); // drawn at 512 × 320
  const rnd = mulberry32(37);
  ctx.fillStyle = '#d9d1bb';
  ctx.fillRect(0, 0, 512, 320);
  ctx.fillStyle = '#1a1816';
  ctx.textAlign = 'center';
  ctx.font = 'bold 40px Georgia, "Times New Roman", serif';
  ctx.fillText('THE VESPER HERALD', 256, 48);
  ctx.fillRect(16, 58, 480, 3);
  ctx.font = 'bold 13px Georgia, serif';
  ctx.fillText('CITY  EDITION  ·  FIVE CENTS', 256, 76);
  ctx.fillRect(16, 84, 480, 1);
  ctx.font = 'bold 30px Georgia, serif';
  ctx.fillText('DOCK STRIKE TALKS STALL', 256, 118);
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillText('Council meets again Thursday; rain through the week', 256, 144);
  // A photograph of the piers, a half-tone grey, on the left; the columns of type round it.
  ctx.fillStyle = '#6a645a';
  ctx.fillRect(24, 160, 132, 140);
  ctx.fillStyle = '#3a3630';
  ctx.fillRect(24, 250, 132, 50);
  for (let i = 0; i < 4; i++) ctx.fillRect(34 + i * 32, 200 - i * 6, 6, 50 + i * 6);
  ctx.fillStyle = '#1a1816';
  ctx.font = 'italic 9px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('Pier Seven, idle since Monday', 26, 312);
  ctx.fillStyle = 'rgba(30,28,26,0.75)';
  for (let col = 0; col < 3; col++) {
    const x0 = 170 + col * 110;
    for (let y = 166; y < 308; y += 6) {
      const w = 96 - (rnd() < 0.12 ? 30 + rnd() * 40 : rnd() * 6);
      ctx.fillRect(x0, y, w, 2);
    }
  }
}
