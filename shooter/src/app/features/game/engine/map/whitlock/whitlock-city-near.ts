import * as THREE from 'three';
import { CHROME, Geo, GLASS, HEAD, IRON, K, LANTERN, placed, TAIL, TYRE } from './whitlock-city-geo';
import { groundAt, LAMP_H, lin, rng, X, type CityLamp } from './whitlock-city-plan';

/**
 * The near models of what the city streets' batch (whitlock-city-streets.ts) puts within a few metres of the avenue's
 * ends (2026-12-22; the user: from the rooftop it is fine, "but up close the detail should be good"): the lamp posts of
 * the two cross streets, and the bus that drives down the west one. Drawn only while the eye is on the street; the cars
 * and the people there are the game's real models (whitlock-street-life.ts). In the batch's shader: not a draw more.
 */

/** A turned shape's geometry (r, y pairs from the foot up), `sides` round. */
function turned(points: readonly (readonly [number, number])[], sides: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    sides,
  );
}

function put(g: Geo, geo: THREE.BufferGeometry, col: readonly number[], kind: number): void {
  g.mesh(geo, col, kind);
  geo.dispose();
}

/** A tube along points. */
function tube(points: readonly (readonly [number, number, number])[], r: number, segs: number, sides: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segs, r, sides, false);
}

/**
 * A cast-iron bishop's crook, the New York post: its bell foot on an octagonal plinth, the fluted shaft with its rings,
 * the crook over the road with the scroll in it, the bell shade and the globe under it. The lantern hangs where the plain
 * post's does (the pools on the ground, the glow and the light are its).
 */
export function crossPosts(g: Geo, l: CityLamp): void {
  const y = groundAt(l.x, l.z);
  const x = X(l.x);
  const len = Math.hypot(l.hx - l.x, l.hz - l.z);
  // (Its own frame: +z out over the road.)
  placed(g, x, y, l.z, Math.atan2(l.hx - l.x, l.hz - l.z), () => {
    g.prism(0, 0, 0, 0.2, 0.25, 0.24, 8, IRON, K.solid, true);
    put(g, turned([[0.225, 0.2], [0.23, 0.24], [0.2, 0.3], [0.205, 0.5], [0.17, 0.72], [0.125, 0.86], [0.14, 0.9], [0.14, 0.94], [0.105, 0.98]], 14), IRON, K.solid);
    // The access door in the foot, its four bolts' boss.
    g.box(0, 0.42, 0.205, 0.13, 0.24, 0.02, lin(0x1c1f22), K.solid);
    const top = LAMP_H + 0.1;
    // The shaft, fluted: eight ribs standing off it.
    put(g, turned([[0.092, 0.98], [0.066, top]], 12), IRON, K.solid);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const at = (r: number, h: number, w: number): number[] => [Math.cos(a) * r - Math.sin(a) * w, h, Math.sin(a) * r + Math.cos(a) * w];
      for (const s of [-1, 1]) {
        g.quad(at(0.104, 1.05, 0), at(0.076, top - 0.5, 0), at(0.066, top - 0.5, s * 0.014), at(0.091, 1.05, s * 0.018), [Math.cos(a) - s * Math.sin(a), 0, Math.sin(a) + s * Math.cos(a)], IRON, K.solid);
      }
    }
    for (const h of [2.3, top - 0.5, top]) put(g, turned([[0.075, h - 0.06], [0.115, h - 0.03], [0.115, h + 0.03], [0.07, h + 0.06]], 12), IRON, K.solid);
    // The crook: up, over in a half round, down to the shade; the scroll inside it, a leaf where it springs.
    const r = len / 2;
    const arc: [number, number, number][] = [[0, top, 0], [0, top + 0.32, 0]];
    for (let i = 1; i <= 8; i++) {
      const a = Math.PI - (i / 8) * Math.PI;
      arc.push([0, top + 0.32 + Math.sin(a) * r * 1.05, r + Math.cos(a) * r]);
    }
    arc.push([0, LAMP_H + 0.3, len]);
    put(g, tube(arc, 0.034, 26, 7), IRON, K.solid);
    const scroll: [number, number, number][] = [];
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI * 1.05 - (i / 14) * Math.PI * 2.4;
      const q = r * 0.74 * (1 - (i / 14) * 0.72);
      scroll.push([0, top + 0.34 + Math.sin(a) * q * 0.9, r * 0.86 + Math.cos(a) * q]);
    }
    put(g, tube(scroll, 0.017, 30, 5), IRON, K.solid);
    put(g, turned([[0.0, top + 0.98 + r * 0.42], [0.03, top + 0.95 + r * 0.42]], 6), IRON, K.solid);
    // The lantern: collar, bell shade (its underside pale), the globe.
    placed(g, 0, 0, len, 0, () => {
      const h = LAMP_H;
      put(g, turned([[0.25, h + 0.1], [0.235, h + 0.15], [0.15, h + 0.21], [0.085, h + 0.27], [0.075, h + 0.36], [0.04, h + 0.4], [0.0, h + 0.41]], 16), IRON, K.solid);
      put(g, turned([[0.0, h - 0.2], [0.06, h - 0.19], [0.115, h - 0.14], [0.14, h - 0.05], [0.13, h + 0.04], [0.1, h + 0.11]], 14), LANTERN, K.glow);
    });
  });
}

// ---------------------------------------------------------------- the bus

/** Half its outline from the skirt up to the middle of the roof (x, y): the straight sides, the round of the roof. */
const SIDE: readonly (readonly [number, number])[] = [
  [1.14, 0.36],
  [1.225, 0.42],
  [1.25, 0.6],
  [1.25, 1.24],
  [1.25, 1.3],
  [1.235, 2.26],
  [1.21, 2.42],
  [1.12, 2.62],
  [0.93, 2.78],
  [0.6, 2.88],
  [0, 2.92],
];
/** Along it (z, how full it is there across, and how far its top is down): its rounded nose and tail. */
const ALONG: readonly (readonly [number, number, number])[] = [
  [-5.3, 0.8, 0.26],
  [-5.27, 0.86, 0.19],
  [-5.16, 0.925, 0.11],
  [-4.95, 0.975, 0.04],
  [-4.6, 1, 0],
  [4.6, 1, 0],
  [4.95, 0.975, 0.05],
  [5.16, 0.925, 0.13],
  [5.27, 0.86, 0.22],
  [5.3, 0.8, 0.3],
];

/**
 * A transit bus of the forties (GM's "old look"), front −z, 10.6 m, in the far one's place and colours: a rounded shell in
 * green and cream with its bright strip, the lit windows in their rubber (people in some of them), the split windscreen,
 * the number over it, the folding doors on the kerb side, round wheels in their arches, chrome.
 */
export function busNear(): THREE.BufferGeometry {
  const g = new Geo();
  const r = rng(0xb05);
  const green = lin(0x1e4a32);
  const cream = lin(0xc8c0a0);
  const dark = lin(0x0a0c0c);
  const strip = lin(0x8a8c90);
  // The shell: smooth, coloured by its height (an extra row at the paint's edges keeps them sharp).
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const ring: [number, number][] = [...SIDE.map(([x, y]) => [x, y] as [number, number]), ...[...SIDE].reverse().slice(1).map(([x, y]) => [-x, y] as [number, number])];
  for (const [z, w, d] of ALONG) {
    for (const [x, y] of ring) {
      const up = Math.max(0, (y - 1.2) / 1.72);
      pos.push(x * w, y - d * up * up * 1.6, z);
      const c = y < 1.27 ? green : y < 2.7 ? cream : green;
      col.push(c[0], c[1], c[2]);
    }
  }
  const n = ring.length;
  for (let j = 0; j < ALONG.length - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  }
  // Its two ends, flat fans.
  for (const [j, flip] of [
    [0, false],
    [ALONG.length - 1, true],
  ] as const) {
    const at = j * n;
    for (let i = 1; i < n - 1; i++) idx.push(...(flip ? [at, at + i, at + i + 1] : [at, at + i + 1, at + i]));
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shell.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  shell.setIndex(idx);
  shell.computeVertexNormals();
  g.mesh(shell, 'vertex', K.model);
  shell.dispose();

  // The windows of a side: dark rubber round a pane lit from its ceiling, a head and shoulders at some.
  const lit = (k: number): number[] => [1.0 * k, 0.78 * k, 0.48 * k];
  const pane = (sx: number, z0: number, z1: number, y0: number, y1: number, who: boolean): void => {
    const x = sx * 1.262;
    const c = 0.07;
    const oct = (o: number, xx: number): number[][] => [
      [xx, y0 - o, z0 + c],
      [xx, y0 - o, z1 - c],
      [xx, y0 + c, z1 + o],
      [xx, y1 - c, z1 + o],
      [xx, y1 + o, z1 - c],
      [xx, y1 + o, z0 + c],
      [xx, y1 - c, z0 - o],
      [xx, y0 + c, z0 - o],
    ];
    const fan = (p: number[][], colour: readonly number[], kind: number): void => {
      for (let i = 1; i < p.length - 1; i++) g.tri(p[0], p[i], p[i + 1], [sx, 0, 0], colour, kind);
    };
    fan(oct(0.035, x), dark, K.glass);
    // Brightest up by the lamps: three bands.
    const h = y1 - y0;
    fan(oct(0, x + sx * 0.004), lit(0.5), K.glow);
    g.quad([x + sx * 0.006, y0 + h * 0.4, z0], [x + sx * 0.006, y0 + h * 0.4, z1], [x + sx * 0.006, y1 - c, z1], [x + sx * 0.006, y1 - c, z0], [sx, 0, 0], lit(0.68), K.glow);
    g.quad([x + sx * 0.008, y1 - h * 0.24, z0 + 0.02], [x + sx * 0.008, y1 - h * 0.24, z1 - 0.02], [x + sx * 0.008, y1 - h * 0.13, z1 - 0.02], [x + sx * 0.008, y1 - h * 0.13, z0 + 0.02], [sx, 0, 0], lit(1.25), K.glow);
    // The meeting rail of the sash.
    g.quad([x + sx * 0.01, y0 + h * 0.62, z0], [x + sx * 0.01, y0 + h * 0.62, z1], [x + sx * 0.01, y0 + h * 0.66, z1], [x + sx * 0.01, y0 + h * 0.66, z0], [sx, 0, 0], dark, K.solid);
    if (!who) return;
    const zc = (z0 + z1) / 2 + (r() - 0.5) * 0.3;
    const xx = x + sx * 0.012;
    const coat = [0.05, 0.035, 0.025];
    fan(
      [[-0.27, 0], [0.27, 0], [0.25, 0.14], [0.15, 0.2], [-0.15, 0.2], [-0.25, 0.14]].map(([dz, dy]) => [xx, y0 + dy, zc + dz]),
      coat,
      K.glow,
    );
    const head: number[][] = [];
    for (let i = 0; i < 9; i++) head.push([xx, y0 + 0.31 + Math.sin((i / 9) * Math.PI * 2) * 0.125, zc + Math.cos((i / 9) * Math.PI * 2) * 0.09]);
    fan(head, [0.16, 0.09, 0.06], K.glow);
    // His hat (or her hair).
    g.quad([xx + sx * 0.002, y0 + 0.38, zc - 0.15], [xx + sx * 0.002, y0 + 0.38, zc + 0.15], [xx + sx * 0.002, y0 + 0.405, zc + 0.15], [xx + sx * 0.002, y0 + 0.405, zc - 0.15], [sx, 0, 0], coat, K.glow);
    g.quad([xx + sx * 0.002, y0 + 0.4, zc - 0.1], [xx + sx * 0.002, y0 + 0.4, zc + 0.1], [xx + sx * 0.002, y0 + 0.5, zc + 0.08], [xx + sx * 0.002, y0 + 0.5, zc - 0.08], [sx, 0, 0], coat, K.glow);
  };
  // Its kerb side is +x (its nose to −z): the folding doors front and middle there, windows down the rest.
  for (const sx of [-1, 1]) {
    const doors = sx > 0 ? [-4.25, 0.6] : [];
    for (let i = 0; i < 8; i++) {
      const z0 = -4.62 + i * 1.16;
      const z1 = z0 + 1.02;
      if (doors.some((d) => z1 > d - 0.58 && z0 < d + 0.58)) continue;
      pane(sx, z0, z1, 1.42, 2.2, r() < 0.55);
    }
    for (const d of doors) {
      const x = sx * 1.258;
      g.quad([x, 0.5, d - 0.56], [x, 0.5, d + 0.56], [x, 2.3, d + 0.56], [x, 2.3, d - 0.56], [sx, 0, 0], dark, K.glass);
      for (const s of [-1, 1]) {
        const za = d + s * 0.28;
        g.quad([x + sx * 0.012, 0.85, za - 0.19], [x + sx * 0.012, 0.85, za + 0.19], [x + sx * 0.012, 2.18, za + 0.19], [x + sx * 0.012, 2.18, za - 0.19], [sx, 0, 0], lit(0.5), K.glow);
        g.box(x + sx * 0.03, 1.3, d + s * 0.06, 0.03, 0.7, 0.03, CHROME, K.solid);
      }
    }
    // The bright strip under the windows, the seams of its panels, the gutter over.
    for (const [y, h, c] of [
      [1.27, 0.035, strip],
      [0.62, 0.02, strip],
      [2.34, 0.025, green],
    ] as const)
      g.box(sx * (y > 2 ? 1.235 : 1.258), y, 0, 0.02, h, 9.2, c, K.solid);
    // An advertisement down the side.
    if (sx < 0) {
      g.box(sx * 1.262, 0.95, 0.6, 0.02, 0.48, 3.1, lin(0xb8b0a0), K.solid);
      g.box(sx * 1.268, 0.95, 0.6, 0.02, 0.38, 2.98, lin(0x7a1a16), K.solid);
      for (let i = 0; i < 9; i++) g.box(sx * 1.274, 1.0, -0.55 + i * 0.28, 0.012, 0.15, i % 3 === 2 ? 0.1 : 0.19, lin(0xd8d0b8), K.solid);
      g.box(sx * 1.274, 0.83, 0.6, 0.012, 0.03, 2.4, lin(0xd8d0b8), K.solid);
    }
    // The wheels: the arch's shadow, the tyre, the rim and its hub.
    for (const z of [-3.2, 2.9]) {
      const disc = (rad: number, x: number, colour: readonly number[], kind: number, sides = 20, from = 0, to = Math.PI * 2, y = 0.48): void => {
        for (let k = 0; k < sides; k++) {
          const a = from + ((to - from) * k) / sides;
          const b = from + ((to - from) * (k + 1)) / sides;
          g.tri([sx * x, y, z], [sx * x, y + Math.sin(a) * rad, z + Math.cos(a) * rad], [sx * x, y + Math.sin(b) * rad, z + Math.cos(b) * rad], [sx, 0, 0], colour, kind);
        }
      };
      disc(0.62, 1.256, lin(0x020202), K.solid, 14, -0.25, Math.PI + 0.25);
      disc(0.48, 1.264, TYRE, K.solid);
      disc(0.3, 1.27, lin(0x3a3c3e), K.solid);
      disc(0.22, 1.275, lin(0x161819), K.solid, 16);
      disc(0.11, 1.285, CHROME, K.solid, 10);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        g.box(sx * 1.28, 0.48 + Math.sin(a) * 0.25, z + Math.cos(a) * 0.25, 0.015, 0.045, 0.045, lin(0x101112), K.solid);
      }
      // (The tyre's tread, seen from ahead under the skirt.)
      for (const q of [-1, 1]) g.box(sx * 1.1, 0.24, z + q * 0.2, 0.3, 0.48, 0.5, TYRE, K.solid);
    }
  }
  // The front: the split windscreen, the number lit over it, the lamps in their chrome, the grille, the bumper.
  const F = -5.305;
  const face = (x0: number, x1: number, y0: number, y1: number, z: number, colour: readonly number[], kind: number): void => g.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, Math.sign(z)], colour, kind);
  face(-0.92, 0.92, 1.36, 2.14, F, dark, K.solid);
  for (const s of [-1, 1]) {
    const a = s * 0.04;
    const b = s * 0.88;
    face(Math.min(a, b), Math.max(a, b), 1.41, 2.1, F - 0.008, GLASS, K.glass);
    // The lit saloon seen through it.
    face(Math.min(a, b), Math.max(a, b), 1.93, 2.04, F - 0.01, lit(0.35), K.glow);
    // Wipers.
    g.box(s * 0.42, 1.55, F - 0.02, 0.6, 0.015, 0.015, lin(0x060606), K.solid);
  }
  // The driver, over his wheel.
  face(-0.66, -0.24, 1.41, 1.66, F - 0.012, [0.03, 0.03, 0.035], K.glow);
  face(-0.53, -0.37, 1.66, 1.86, F - 0.012, [0.1, 0.065, 0.045], K.glow);
  face(-0.57, -0.33, 1.83, 1.91, F - 0.014, [0.02, 0.02, 0.025], K.glow);
  face(-0.68, 0.68, 2.2, 2.44, F + 0.005, dark, K.solid);
  face(-0.64, 0.64, 2.23, 2.41, F - 0.004, [1.0, 0.82, 0.5], K.glow);
  const ink = lin(0x101010);
  // "12  CROSSTOWN", as bars at this distance.
  for (const [x, w] of [
    [-0.54, 0.035],
    [-0.44, 0.09],
    [-0.24, 0.07],
    [-0.14, 0.07],
    [-0.04, 0.07],
    [0.06, 0.07],
    [0.16, 0.07],
    [0.26, 0.07],
    [0.36, 0.09],
    [0.49, 0.07],
  ] as const)
    face(x, x + w, 2.27, 2.37, F - 0.008, ink, K.solid);
  for (const [z, s] of [
    [F, -1],
    [-F, 1],
  ] as const) {
    g.box(0, 0.5, z + s * 0.07, 2.2, 0.17, 0.09, CHROME, K.solid, undefined, true);
    for (const x of [-0.7, 0.7]) g.box(x, 0.5, z, 0.08, 0.1, 0.12, IRON, K.solid);
  }
  for (const s of [-1, 1]) {
    const lamp = (x: number, y: number, z: number, rad: number, colour: readonly number[], kind: number): void => {
      const dir = Math.sign(z);
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const b = ((k + 1) / 14) * Math.PI * 2;
        g.tri([x, y, z], [x + Math.cos(a) * rad, y + Math.sin(a) * rad, z], [x + Math.cos(b) * rad, y + Math.sin(b) * rad, z], [0, 0, dir], colour, kind);
      }
    };
    lamp(s * 0.8, 0.8, F - 0.01, 0.15, CHROME, K.solid);
    lamp(s * 0.8, 0.8, F - 0.018, 0.115, HEAD, K.glow);
    lamp(s * 0.86, 0.92, -F + 0.01, 0.09, CHROME, K.solid);
    lamp(s * 0.86, 0.92, -F + 0.018, 0.065, TAIL, K.glow);
  }
  for (let i = 0; i < 5; i++) g.box(0, 0.7 + i * 0.07, F - 0.012, 1.0 - i * 0.05, 0.022, 0.02, CHROME, K.solid);
  // The back: its window, the engine's doors with their louvres, the plate.
  face(-0.72, 0.72, 1.48, 2.12, -F, dark, K.solid);
  face(-0.68, 0.68, 1.52, 2.08, -F + 0.006, lit(0.5), K.glow);
  face(-0.68, 0.68, 1.94, 2.0, -F + 0.009, lit(1.1), K.glow);
  face(-0.02, 0.02, 1.5, 2.1, -F + 0.012, dark, K.solid);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) g.box(s * 0.34, 0.72 + i * 0.075, -F + 0.012, 0.54, 0.025, 0.02, lin(0x0c1c14), K.solid);
  g.box(0, 0.63, -F + 0.03, 0.34, 0.14, 0.02, lin(0xc89a2a), K.solid);
  return g.geometry();
}
