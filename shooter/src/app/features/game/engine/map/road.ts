import * as THREE from 'three';
import { baked, paintedAs } from './baked-textures';
import { CURB, mulberry32 } from './layout';
import { place, ResourceBag } from './kit';
import { markSurface } from './wetness';

/**
 * Delancey Street road surface (spec 0009): worn wet asphalt, gutters, repairs, cracks, worn paint,
 * manholes, storm drains, irregular puddles and a granite curb. Everything is procedural.
 *
 * One road texture tile covers TILE_LEN metres along the street and the full road width, so lane wear,
 * gutters and the centre line sit where they belong across the street.
 */
const TILE_LEN = 20;
const ROAD_W = CURB * 2;
const PX_PER_M = 96;
const W = TILE_LEN * PX_PER_M;
const H = ROAD_W * PX_PER_M;
/** Travel-lane centres (parked cars sit at |z| ≈ 5.6). */
const LANES = [-2.4, 2.4];
const RUT_OFFSET = 0.85;
const CENTRE_PERIOD = 5;
const DASH_LEN = 3;

type Ctx = CanvasRenderingContext2D;
interface Layers {
  col: Ctx;
  rough: Ctx;
  height: Ctx;
}
/** Value per layer: a CSS colour for `col`, 0–1 greys for roughness and height; null skips that layer. */
interface Paint {
  col?: string | null;
  rough?: number | null;
  height?: number | null;
  alpha?: number;
  blur?: number;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function texture(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const grey = (v: number, a = 1): string => {
  const g = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgba(${g},${g},${g},${a})`;
};

const px = (m: number): number => m * PX_PER_M;
/** Road z (metres) to canvas y. */
const zy = (z: number): number => (z + CURB) * PX_PER_M;

/** Runs `draw` on each layer with that layer's fill/stroke style set. */
function paint(l: Layers, p: Paint, draw: (ctx: Ctx) => void): void {
  const jobs: [Ctx, string | null | undefined][] = [
    [l.col, p.col],
    [l.rough, p.rough == null ? null : grey(p.rough)],
    [l.height, p.height == null ? null : grey(p.height)],
  ];
  for (const [ctx, style] of jobs) {
    if (style == null) continue;
    ctx.save();
    ctx.globalAlpha = p.alpha ?? 1;
    ctx.filter = p.blur ? `blur(${p.blur}px)` : 'none';
    ctx.fillStyle = ctx.strokeStyle = style;
    draw(ctx);
    ctx.restore();
  }
}

/** Small random grey canvas: scaled up with smoothing it gives soft blotches. */
function noiseCanvas(w: number, h: number, rnd: () => number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = 128 + (rnd() - 0.5) * 255;
    img.data.set([v, v, v, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Soft-light blend of blotch noise into every layer (tileable: the noise wraps one cell). */
function mottle(l: Layers, rnd: () => number, cells: number, strength: [number, number, number]): void {
  const nw = cells;
  const nh = Math.max(2, Math.round((cells * H) / W));
  const n = noiseCanvas(nw, nh, rnd);
  // Pad by one wrapped cell on each side, then sample from cell edge to cell edge: the result tiles.
  const [pc, pctx] = makeCanvas(nw + 2, nh + 2);
  for (const dx of [-nw, 0, nw]) for (const dy of [-nh, 0, nh]) pctx.drawImage(n, 1 + dx, 1 + dy);
  const ctxs = [l.col, l.rough, l.height];
  ctxs.forEach((ctx, i) => {
    if (!strength[i]) return;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = strength[i];
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pc, 1, 1, nw, nh, 0, 0, W, H);
    ctx.restore();
  });
}

/** Random-walk polyline used for cracks and tar seals. */
function crackPath(ctx: Ctx, rnd: () => number, x: number, y: number, steps: number, step: number, heading: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  let a = heading;
  for (let k = 0; k < steps; k++) {
    a += (rnd() - 0.5) * 1.1;
    x += Math.cos(a) * step * (0.5 + rnd());
    y += Math.sin(a) * step * (0.5 + rnd());
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/** Colour, roughness and normal maps for one road tile. */
export function roadTextures(): { map: THREE.Texture; roughnessMap: THREE.Texture; normalMap: THREE.Texture } {
  // Spec 0056 M1: drawn offline, if they were (the three biggest canvases in the game).
  const done = [baked('road:map'), baked('road:rough'), baked('road:normal')];
  if (done[0] && done[1] && done[2]) return { map: done[0], roughnessMap: done[1], normalMap: done[2] };
  const [cc, col] = makeCanvas(W, H);
  const [rc, rough] = makeCanvas(W, H);
  const [, height] = makeCanvas(W, H);
  const l: Layers = { col, rough, height };
  const rnd = mulberry32(1931);
  const rect = (x: number, y: number, w: number, h: number) => (ctx: Ctx) => ctx.fillRect(x, y, w, h);

  // Base: dark, slightly warm asphalt; damp everywhere.
  paint(l, { col: '#2c2c2e', rough: 0.6, height: 0.5 }, rect(0, 0, W, H));
  mottle(l, rnd, 10, [0.55, 0.6, 0.3]);
  mottle(l, rnd, 48, [0.35, 0.45, 0.25]);

  // Lane wear: an oil-drip strip between the wheels and polished wheel ruts that hold water.
  for (const z of LANES) {
    paint(l, { col: '#151516', rough: 0.3, height: 0.47, alpha: 0.55, blur: 18 }, rect(-50, zy(z) - px(0.35), W + 100, px(0.7)));
    for (const s of [-1, 1]) {
      paint(l, { col: '#1d1e21', rough: 0.22, height: 0.44, alpha: 0.6, blur: 14 }, rect(-50, zy(z + s * RUT_OFFSET) - px(0.3), W + 100, px(0.6)));
    }
  }
  // Gutters: grimy, wet, lower.
  for (const s of [-1, 1]) {
    const y = s < 0 ? 0 : H - px(0.7);
    paint(l, { col: '#1a1814', rough: 0.12, height: 0.38, alpha: 0.85, blur: 10 }, rect(-50, y, W + 100, px(0.7)));
  }

  // Utility-cut patches: rectangles of newer/older asphalt with a tar seal round the edge.
  for (let i = 0; i < 4; i++) {
    const w = px(1.2 + rnd() * 3.5);
    const h = px(0.8 + rnd() * 2.2);
    const x = px(1) + rnd() * (W - w - px(2));
    const y = px(0.9) + rnd() * (H - h - px(1.8));
    const v = rnd() < 0.5 ? 0.14 : 0.19;
    const sealW = 3 + rnd() * 3;
    paint(l, { col: grey(v + rnd() * 0.03), rough: 0.5 + rnd() * 0.2, height: 0.52, alpha: 0.9 }, rect(x, y, w, h));
    paint(l, { col: '#0f0f10', rough: 0.25, height: 0.54, alpha: 0.7 }, (ctx) => {
      ctx.lineWidth = sealW;
      ctx.lineJoin = 'round';
      ctx.strokeRect(x, y, w, h);
    });
  }

  // Cracks (dark, hold water) and tar crack-seal (wide, glossy, raised), drawn wrapped across the tile edge.
  for (let i = 0; i < 34; i++) {
    const sealed = rnd() < 0.35;
    const seed = rnd() * 1e9;
    const x = px(1.5) + rnd() * (W - px(3));
    const y = rnd() * H;
    const heading = rnd() < 0.6 ? (rnd() - 0.5) * 0.6 : Math.PI / 2 + (rnd() - 0.5) * 0.8;
    const steps = 4 + Math.floor(rnd() * 9);
    const width = sealed ? 4 + rnd() * 4 : 1.5 + rnd() * 2;
    const step = px(0.15 + rnd() * 0.2);
    const p: Paint = sealed
      ? { col: '#0b0b0c', rough: 0.18, height: 0.56, alpha: 0.75 }
      : { col: '#0e0e10', rough: 0.25, height: 0.2, alpha: 0.9 };
    paint(l, p, (ctx) => {
      ctx.lineWidth = width;
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const dx of [-W, 0, W]) crackPath(ctx, mulberry32(seed), x + dx, y, steps, step, heading);
    });
  }
  // Alligator cracking in a few ruts.
  for (let i = 0; i < 4; i++) {
    const lane = LANES[Math.floor(rnd() * LANES.length)];
    const cx = px(3) + rnd() * (W - px(6));
    const cy = zy(lane + (rnd() < 0.5 ? -1 : 1) * RUT_OFFSET);
    const seed = rnd() * 1e9;
    paint(l, { col: '#101012', rough: 0.2, height: 0.25, alpha: 0.8 }, (ctx) => {
      const r = mulberry32(seed);
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 14; k++) {
        crackPath(ctx, r, cx + (r() - 0.5) * px(1.6), cy + (r() - 0.5) * px(0.5), 3, px(0.09), r() * Math.PI * 2);
      }
    });
  }

  // Worn dashed centre line: paint with holes, scuffed where wheels cross.
  const dashW = px(0.13);
  const dashL = px(DASH_LEN);
  const [mc, mctx] = makeCanvas(Math.ceil(dashL), Math.ceil(dashW) + 4);
  for (let x = 0; x < W; x += px(CENTRE_PERIOD)) {
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, mc.width, mc.height);
    mctx.fillStyle = '#fff';
    mctx.fillRect(0, 2, dashL, dashW);
    mctx.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 150; k++) {
      mctx.globalAlpha = 0.3 + rnd() * 0.7;
      mctx.beginPath();
      mctx.arc(rnd() * dashL, rnd() * mc.height, 1 + rnd() * 3.5, 0, Math.PI * 2);
      mctx.fill();
    }
    // A worn-through scuff or two.
    for (let k = 0; k < 2; k++) {
      mctx.globalAlpha = 0.5 + rnd() * 0.4;
      mctx.fillRect(rnd() * dashL, 0, px(0.2 + rnd() * 0.5), mc.height);
    }
    mctx.globalAlpha = 1;
    const ox = x + px(0.4);
    const oy = zy(0) - mc.height / 2;
    stamp(l.col, mc, ox, oy, '#b8b19b', 0.82);
    stamp(l.rough, mc, ox, oy, grey(0.4), 1);
    stamp(l.height, mc, ox, oy, grey(0.56), 1);
  }

  // Grain: aggregate speckle in colour, pitting in height, fine roughness noise.
  const ci = col.getImageData(0, 0, W, H);
  const hi = height.getImageData(0, 0, W, H);
  const ri = rough.getImageData(0, 0, W, H);
  const g = mulberry32(77);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    const r = g();
    let dc = (g() - 0.5) * 16;
    let dh = (g() - 0.5) * 34;
    if (r < 0.012) {
      dc += 22 + g() * 26; // light stone
      dh += 30;
    } else if (r < 0.03) {
      dc -= 14; // pit
      dh -= 40;
    }
    ci.data[o] += dc;
    ci.data[o + 1] += dc;
    ci.data[o + 2] += dc + 1;
    hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = hi.data[o] + dh;
    const dr = (g() - 0.5) * 30;
    ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = ri.data[o + 1] + dr;
  }
  col.putImageData(ci, 0, 0);
  rough.putImageData(ri, 0, 0);

  return {
    map: paintedAs('road:map', texture(cc, true)),
    roughnessMap: paintedAs('road:rough', texture(rc, false)),
    normalMap: paintedAs('road:normal', texture(normalFromHeight(hi, W, H, 2.2), false)),
  };
}

/** Draws `mask` (alpha) filled with `style` onto `ctx`. */
function stamp(ctx: Ctx, mask: HTMLCanvasElement, x: number, y: number, style: string, alpha: number): void {
  const [tc, tctx] = makeCanvas(mask.width, mask.height);
  tctx.drawImage(mask, 0, 0);
  tctx.globalCompositeOperation = 'source-in';
  tctx.fillStyle = style;
  tctx.fillRect(0, 0, mask.width, mask.height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(tc, x, y);
  ctx.restore();
}

/** Tangent-space normal map (OpenGL convention) from a height image, wrapping at the edges. */
function normalFromHeight(h: ImageData, w: number, ht: number, strength: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w, ht);
  const out = ctx.createImageData(w, ht);
  const at = (x: number, y: number): number => h.data[(((y + ht) % ht) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < ht; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      // Canvas y grows downward while texture v grows upward.
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * w + x) * 4;
      out.data[o] = (-dx / len) * 127.5 + 127.5;
      out.data[o + 1] = (-dy / len) * 127.5 + 127.5;
      out.data[o + 2] = (1 / len) * 127.5 + 127.5;
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/** Irregular soft-edged puddle mask (white = water). */
function puddleMask(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rnd = mulberry32(5);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.filter = 'blur(9px)';
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * 52;
    ctx.beginPath();
    ctx.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.7, 26 + rnd() * 34, 16 + rnd() * 24, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.filter = 'none';
  // Sharpen the blurred blobs into a soft but defined shoreline with a ragged edge.
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const v = img.data[i * 4] / 255 + (rnd() - 0.5) * 0.12;
    const e = Math.max(0, Math.min(1, (v - 0.35) / 0.25));
    img.data.fill(e * 255, i * 4, i * 4 + 3);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Where the last street built has its manholes (world), for the steam out of them (map/smoke-sources.ts). */
export const MANHOLES: { x: number; z: number }[] = [];

/** Cast-iron manhole cover with a rim, rings and a waffle pattern. */
function manholeTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rnd = mulberry32(19);
  const m = size / 2;
  ctx.fillStyle = '#1b1b1c';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#2a2826';
  ctx.beginPath();
  ctx.arc(m, m, m - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0d0d0e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(m, m, m - 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(m, m, m - 22, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 3;
  for (let p = -m; p < size + m; p += 14) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p - size, size);
    ctx.moveTo(p, 0);
    ctx.lineTo(p + size, size);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#121212';
  ctx.lineWidth = 4;
  for (const r of [34, 60]) {
    ctx.beginPath();
    ctx.arc(m, m, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#3a3733';
  ctx.font = 'bold 15px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('SEWER', m, m + 5);
  for (let i = 0; i < 700; i++) {
    const v = 20 + rnd() * 50;
    ctx.fillStyle = `rgba(${v + 8},${v},${v - 6},0.35)`;
    ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Storm-drain grate: slots in a dark frame. */
function grateTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#242322';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#030303';
  for (let x = 18; x < 240; x += 19) ctx.fillRect(x, 16, 10, 96);
  ctx.strokeStyle = '#141313';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Granite curb blocks, one texture per block (BLOCK_LEN m). */
const BLOCK_LEN = 1.8;
function curbTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 64);
  const rnd = mulberry32(23);
  ctx.fillStyle = '#6a6a6b';
  ctx.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 5000; i++) {
    const v = 60 + rnd() * 90;
    ctx.fillStyle = `rgba(${v},${v},${v + 3},0.5)`;
    ctx.fillRect(rnd() * 512, rnd() * 64, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // Grime toward v = 0 (the bottom of the street-side face).
  const grad = ctx.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, 'rgba(25,22,18,0.75)');
  grad.addColorStop(0.6, 'rgba(25,22,18,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#1f1e1d';
  ctx.fillRect(0, 0, 4, 64);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = 'rgba(20,20,20,0.5)';
    ctx.fillRect(rnd() * 512, rnd() < 0.5 ? 0 : 56, 8 + rnd() * 30, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Small pre-filtered environment for wet reflections: dark sky, a band of lit windows and warm street glow
 * near the horizon. Only the road, puddles and gutters use it.
 */
function cityEnvironment(renderer: THREE.WebGLRenderer, bag: ResourceBag): THREE.Texture {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(100, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 vDir; void main(){
        float y = vDir.y;
        vec3 zen = vec3(0.012, 0.016, 0.03);
        vec3 hor = vec3(0.07, 0.075, 0.1);
        vec3 c = mix(hor, zen, smoothstep(0.0, 0.5, y));
        c = mix(c, vec3(0.02, 0.018, 0.016), smoothstep(0.0, -0.15, y));
        gl_FragColor = vec4(c, 1.);
      }`,
    }),
  );
  env.add(sky);
  const rnd = mulberry32(31);
  const win = new THREE.PlaneGeometry(1, 1);
  const mats = [0xffb35c, 0xffc98a, 0xe8d0a0, 0x9fb8ff].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), side: THREE.DoubleSide }));
  for (let i = 0; i < 160; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 40 + rnd() * 30;
    const m = new THREE.Mesh(win, mats[rnd() < 0.85 ? Math.floor(rnd() * 3) : 3]);
    m.position.set(Math.cos(a) * r, 2 + rnd() * 26, Math.sin(a) * r);
    m.scale.set(1.2 + rnd(), 1.6 + rnd(), 1);
    m.lookAt(0, m.position.y, 0);
    env.add(m);
  }
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb469).multiplyScalar(6) });
  const orb = new THREE.SphereGeometry(0.8, 12, 8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rnd() * 0.3;
    const m = new THREE.Mesh(orb, glow);
    m.position.set(Math.cos(a) * 25, 4.5, Math.sin(a) * 25);
    env.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  env.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  bag.track(rt);
  return rt.texture;
}

/**
 * Another stretch of road in Delancey's own surface (the avenue, the side street, the river road): `length` along it,
 * the texture's full width (gutters, lanes, centre line) squeezed or stretched to `width`. Along x, or along z when
 * `alongZ`. Lying on the ground at the origin: place it.
 */
export function roadPlane(length: number, width: number, alongZ = false): THREE.PlaneGeometry {
  const g = groundPlane(length, width, TILE_LEN, width);
  if (alongZ) g.rotateY(Math.PI / 2);
  return g;
}

/** Plane lying on the ground whose UVs repeat every `tileU` × `tileV` metres. */
function groundPlane(w: number, d: number, tileU: number, tileV: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tileU, (uv.getY(i) * d) / tileV);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Builds the road surface, curbs and street furniture laid into the road; returns the wet-street environment map. */
export function createRoad(
  group: THREE.Group,
  bag: ResourceBag,
  renderer: THREE.WebGLRenderer,
  /** `southGap`: where the south curb breaks for a side street (spec 0019). */
  opts: { length: number; sidewalkY: number; halfLen: number; southGap?: { x0: number; x1: number } },
): { envMap: THREE.Texture; roadMat: THREE.Material } {
  const envMap = cityEnvironment(renderer, bag);
  const rnd = mulberry32(4242);

  // Road: offset so the tile starts at x = -length/2 and the dashes don't straddle the tile edge.
  const tex = roadTextures();
  for (const t of [tex.map, tex.roughnessMap, tex.normalMap]) bag.track(t);
  const roadMat = bag.track(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.roughnessMap,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 1,
      metalness: 0,
      envMap,
      envMapIntensity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  // Wetter or drier with the rain, pools in a downpour, grit close up (spec 0056 M5, M3): patched once merged.
  markSurface(roadMat, { wet: 'ground', pools: 1, detail: { tile: 1.2, strength: 0.32 } });
  const road = place(group, bag.track(groundPlane(opts.length, ROAD_W, TILE_LEN, ROAD_W)), roadMat, 0, 0.002, 0, { shadow: false });
  road.name = 'road';

  // Granite curbs.
  const curbTex = bag.track(curbTexture());
  curbTex.repeat.set(opts.length / BLOCK_LEN, 1);
  const curbMat = bag.track(new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.55, envMap, envMapIntensity: 0.5 }));
  markSurface(curbMat, { wet: 'ground', detail: { tile: 1.1, strength: 0.25 } });
  const curbGeo = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const curbH = opts.sidewalkY + 0.05;
  const half = opts.length / 2;
  const gap = opts.southGap;
  const runs: [number, number, number][] = gap
    ? [
        [-1, -half, half],
        [1, -half, gap.x0],
        [1, gap.x1, half],
      ]
    : [
        [-1, -half, half],
        [1, -half, half],
      ];
  for (const [s, x0, x1] of runs) {
    // Each run its own copy of the texture, so the blocks keep their length.
    const tex = bag.track(curbTex.clone());
    tex.repeat.set((x1 - x0) / BLOCK_LEN, 1);
    tex.needsUpdate = true;
    const mat =
      x1 - x0 === opts.length
        ? curbMat
        : bag.track(markSurface(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, envMap, envMapIntensity: 0.5 }), curbMat.userData['surface']));
    place(group, curbGeo, mat, (x0 + x1) / 2, curbH / 2, s * (CURB + 0.1), { sx: x1 - x0, sy: curbH, sz: 0.3, shadow: false });
  }

  // Puddles: mostly in the gutters and wheel ruts, where water really collects.
  const puddleMap = bag.track(puddleMask());
  const puddleMat = bag.track(
    new THREE.MeshStandardMaterial({
      color: 0x07090d,
      roughness: 0.02,
      metalness: 0,
      envMap,
      envMapIntensity: 1.4,
      alphaMap: puddleMap,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  markSurface(puddleMat, { wet: 'puddle' });
  const puddleGeo = bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const count = 40;
  const puddles = new THREE.InstancedMesh(puddleGeo, puddleMat, count);
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const r = rnd();
    let z: number;
    let len: number;
    let wid: number;
    if (r < 0.45) {
      z = (rnd() < 0.5 ? -1 : 1) * (CURB - 0.35 - rnd() * 0.15);
      len = 2 + rnd() * 5;
      wid = 0.5 + rnd() * 0.4;
    } else if (r < 0.85) {
      z = LANES[Math.floor(rnd() * LANES.length)] + (rnd() < 0.5 ? -1 : 1) * RUT_OFFSET + (rnd() - 0.5) * 0.3;
      len = 1.2 + rnd() * 3;
      wid = 0.5 + rnd() * 0.5;
    } else {
      z = (rnd() * 2 - 1) * (CURB - 1.5);
      len = 0.8 + rnd() * 2;
      wid = 0.6 + rnd() * 1.2;
    }
    const x = (rnd() * 2 - 1) * (opts.halfLen - 3);
    const turn = r < 0.85 ? (rnd() - 0.5) * 0.2 + (rnd() < 0.5 ? 0 : Math.PI) : rnd() * Math.PI;
    puddles.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, 0.006, z), new THREE.Quaternion().setFromAxisAngle(up, turn), new THREE.Vector3(len, 1, wid)));
  }
  puddles.receiveShadow = true;
  group.add(puddles);

  // Manholes along the lanes.
  const flat = bag.track(new THREE.CircleGeometry(0.36, 32).rotateX(-Math.PI / 2));
  const manholeMat = bag.track(new THREE.MeshStandardMaterial({ map: bag.track(manholeTexture()), roughness: 0.42, metalness: 0.55, envMap, envMapIntensity: 0.8 }));
  const covers: THREE.Matrix4[] = [];
  for (let x = -opts.halfLen + 12; x < opts.halfLen - 6; x += 26 + rnd() * 10) {
    const z = [0.9, -0.9, LANES[0], LANES[1]][Math.floor(rnd() * 4)];
    covers.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.008, z), new THREE.Quaternion().setFromAxisAngle(up, rnd() * Math.PI * 2), new THREE.Vector3(1, 1, 1)));
  }
  const manholes = new THREE.InstancedMesh(flat, manholeMat, covers.length);
  covers.forEach((m, i) => manholes.setMatrixAt(i, m));
  MANHOLES.length = 0;
  for (const m of covers) MANHOLES.push({ x: m.elements[12], z: m.elements[14] });
  manholes.receiveShadow = true;
  group.add(manholes);

  // Storm drains in the gutters, each with a dark inlet in the curb face.
  const grateMat = bag.track(new THREE.MeshStandardMaterial({ map: bag.track(grateTexture()), roughness: 0.5, metalness: 0.5, envMap, envMapIntensity: 0.6 }));
  const inletMat = bag.track(new THREE.MeshBasicMaterial({ color: 0x020202 }));
  const grateGeo = bag.track(new THREE.PlaneGeometry(0.95, 0.42).rotateX(-Math.PI / 2));
  const inletGeo = bag.track(new THREE.PlaneGeometry(1, 0.07));
  for (const s of [-1, 1]) {
    for (let x = -opts.halfLen + 9 + (s > 0 ? 13 : 0); x < opts.halfLen - 4; x += 30) {
      if (s > 0 && gap && x > gap.x0 - 1 && x < gap.x1 + 1) continue;
      place(group, grateGeo, grateMat, x, 0.009, s * (CURB - 0.26), { shadow: false });
      place(group, inletGeo, inletMat, x, 0.06, s * (CURB - 0.051), { ry: s > 0 ? Math.PI : 0, shadow: false, receive: false });
    }
  }
  return { envMap, roadMat };
}
