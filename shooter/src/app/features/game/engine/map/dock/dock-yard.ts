import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tagInteractable } from '../../interact-highlight';
import { DOCK_SPOTS, dx, type DockSolid } from './dock-layout';
import { type DockKit, tint } from './dock-kit';
import { BAY } from './dock-textures';

/**
 * The things on Dock Seven's ground (spec 0043), each built over its collision box so what he bumps into is what he
 * sees: stacked steel boxes, crates, pallets, drums, lorries, the forklift, the watchman's hut, the bench, the racks,
 * the gantry crane and the searchlight's mast. World coordinates; everything plain is merged afterwards.
 */

export const C = {
  iron: 0x1b1e21,
  steel: 0x4f5458,
  crane: 0x3a3631,
  rust: 0x5a3220,
  rubber: 0x0e0e0f,
  wood: 0x4b3b2a,
  pallet: 0x6a5a44,
  canvas: 0x3f4436,
  tarp: 0x283229,
  sack: 0x6b5a3f,
  carton: 0x6e5b40,
  cream: 0xb3ab94,
  glass: 0x0e141a,
  chrome: 0x8b8b84,
  red: 0x7d1a14,
  yellow: 0x8a6d22,
  warm: 0xffb060,
  cold: 0xbcd6ff,
} as const;

/** Container colours: rust red, navy, olive, dirty cream, black-brown. */
const BOXES = [0x8a3a28, 0x2a3c58, 0x535a38, 0xb4a888, 0x33292a] as const;
const DRUMS = [0x6b3a1e, 0x1f3550, 0x2c2c2c, 0x4d5a2c, 0x7a6a3a] as const;
const LINES = ['line0', 'line1', 'line2', 'line3', 'line4', 'line5'] as const;

/** A solid's footprint in world coordinates. */
export interface Foot {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  h: number;
  cx: number;
  cz: number;
  l: number;
  w: number;
}

export function foot(s: DockSolid): Foot {
  const x0 = dx(s.x0);
  const x1 = dx(s.x1);
  return { x0, x1, z0: s.z0, z1: s.z1, h: s.h, cx: (x0 + x1) / 2, cz: (s.z0 + s.z1) / 2, l: x1 - x0, w: s.z1 - s.z0 };
}

// ---------------------------------------------------------------- steel boxes

const BOX_L = 6.06;
const BOX_W = 2.44;
const BOX_H = 2.6;

/**
 * A block of stacked steel boxes filling its footprint exactly (no gap to see through), `h` high in 2.6 m tiers.
 * Each box lies the way that bends its size least, the tiers crossed where both ways fit. Doors, bars and
 * stencils on the faces that show.
 */
export function containerBlock(kit: DockKit, parent: THREE.Object3D, f: Foot, hidden: { zMin: boolean }): void {
  const tiers = Math.max(1, Math.round(f.h / BOX_H));
  const th = f.h / tiers;
  const fit = (along: number, across: number): { n: number; m: number; err: number } => {
    const n = Math.max(1, Math.round(along / BOX_L));
    const m = Math.max(1, Math.round(across / BOX_W));
    return { n, m, err: Math.abs(along / n - BOX_L) / BOX_L + Math.abs(across / m - BOX_W) / BOX_W };
  };
  const byX = fit(f.l, f.w);
  const byZ = fit(f.w, f.l);
  const best = byX.err <= byZ.err ? 'x' : 'z';
  const other = best === 'x' ? byZ : byX;
  for (let t = 0; t < tiers; t++) {
    const way = t % 2 === 1 && other.err < 0.3 ? (best === 'x' ? 'z' : 'x') : best;
    const p = way === 'x' ? byX : byZ;
    const bl = (way === 'x' ? f.l : f.w) / p.n;
    const bw = (way === 'x' ? f.w : f.l) / p.m;
    for (let i = 0; i < p.n; i++) {
      for (let j = 0; j < p.m; j++) {
        const colour = kit.pick(BOXES);
        const y = t * th + th / 2;
        const sx = way === 'x' ? bl : bw;
        const sz = way === 'x' ? bw : bl;
        const x = f.x0 + (way === 'x' ? (i + 0.5) * bl : (j + 0.5) * bw);
        const z = f.z0 + (way === 'x' ? (j + 0.5) * bw : (i + 0.5) * bl);
        const geo = kit.sizedBox(bl, th, bw, BOX_H, colour, Math.floor(kit.rnd() * 4) * 0.25);
        kit.mesh(parent, geo, kit.m.corr, x, y, z, 1, 1, 1, { ry: way === 'x' ? 0 : Math.PI / 2 });
        // Corner posts on the four upright edges.
        for (const ex of [-1, 1]) {
          for (const ez of [-1, 1]) kit.add(parent, 'metal', 'box', C.iron, x + ex * (sx / 2 - 0.05), y, z + ez * (sz / 2 - 0.05), 0.11, th, 0.11, { shadow: false });
        }
        // The ends (doors) and sides that show.
        const ends: [number, number, number, number][] = []; // [face x, face z, normal x, normal z]
        const sides: [number, number, number, number][] = [];
        if (way === 'z') {
          if (i === 0 && !hidden.zMin) ends.push([x, f.z0, 0, -1]);
          if (i === p.n - 1) ends.push([x, f.z1, 0, 1]);
          if (j === 0) sides.push([f.x0, z, -1, 0]);
          if (j === p.m - 1) sides.push([f.x1, z, 1, 0]);
        } else {
          if (i === 0) ends.push([f.x0, z, -1, 0]);
          if (i === p.n - 1) ends.push([f.x1, z, 1, 0]);
          if (j === 0 && !hidden.zMin) sides.push([x, f.z0, 0, -1]);
          if (j === p.m - 1) sides.push([x, f.z1, 0, 1]);
        }
        for (const e of ends) containerDoors(kit, parent, e, bw, y, th);
        for (const [sx2, sz2, nx, nz] of sides) {
          if (kit.rnd() < 0.7) {
            const key = kit.pick(LINES);
            kit.decal(parent, 'paint', key, Math.min(bl * 0.55, 3.4), Math.min(bl * 0.55, 3.4) * (48 / 256), sx2 + nx * 0.02, y + th * 0.18, sz2 + nz * 0.02, Math.atan2(nx, nz));
          }
        }
      }
    }
  }
}

/** Two doors on a box's end: the seam, four locking bars, their handles; the line's name on one leaf. */
function containerDoors(kit: DockKit, parent: THREE.Object3D, e: [number, number, number, number], width: number, y: number, th: number): void {
  const [fx, fz, nx, nz] = e;
  const ry = Math.atan2(nx, nz);
  // Across the face: the unit vector (nz, -nx) in xz.
  const ax = nz;
  const az = -nx;
  const o = 0.04;
  kit.add(parent, 'metal', 'box', C.iron, fx + nx * o, y, fz + nz * o, 0.04, th * 0.92, 0.04, { ry, shadow: false });
  for (const u of [-0.36, -0.14, 0.14, 0.36]) {
    const px = fx + nx * (o + 0.02) + ax * u * width;
    const pz = fz + nz * (o + 0.02) + az * u * width;
    kit.add(parent, 'metal', 'cyl6', C.steel, px, y, pz, 0.045, th * 0.86, 0.045, { shadow: false });
    kit.add(parent, 'metal', 'box', C.steel, px + ax * 0.08, y - th * 0.12, pz + az * 0.08, 0.16, 0.04, 0.04, { ry, shadow: false });
  }
  if (kit.rnd() < 0.5) {
    const w = Math.min(width * 0.42, 1.1);
    kit.decal(parent, 'paint', kit.pick(LINES), w, w * (48 / 256), fx + nx * 0.02 - ax * width * 0.25, y + th * 0.25, fz + nz * 0.02 - az * width * 0.25, ry);
  }
}

// ---------------------------------------------------------------- crates, pallets, drums

/** Wooden crates filling a footprint to its height, in one or two tiers, each a touch skewed. */
export function crateStack(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const nx = Math.max(1, Math.round(f.l / 1.0));
  const nz = Math.max(1, Math.round(f.w / 1.0));
  const tiers = f.h > 1.25 && kit.rnd() < 0.6 ? 2 : 1;
  const th = f.h / tiers;
  const cl = f.l / nx;
  const cw = f.w / nz;
  for (let t = 0; t < tiers; t++) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const turn = (kit.rnd() - 0.5) * 0.05;
        kit.mesh(parent, kit.unit, kit.m.crate, f.x0 + (i + 0.5) * cl, t * th + th / 2, f.z0 + (j + 0.5) * cw, cl - 0.06, th - 0.01, cw - 0.06, { ry: turn });
      }
    }
  }
}

/** A pallet's slats and runners, `l` × `w`, its top at y = 0.14. */
function pallet(kit: DockKit, parent: THREE.Object3D, x: number, z: number, l: number, w: number): void {
  for (const u of [-0.4, 0, 0.4]) kit.add(parent, 'paint', 'box', C.pallet, x, 0.05, z + u * w, l, 0.1, 0.1, { shadow: false });
  kit.add(parent, 'paint', 'box', C.pallet, x, 0.12, z, l, 0.04, w, { shadow: false });
}

/** A loaded pallet stack: cartons and sacks, under a tarpaulin lashed with rope, or under netting. */
export function palletStack(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  pallet(kit, parent, f.cx, f.cz, f.l - 0.04, f.w - 0.04);
  const top = f.h;
  if (kit.rnd() < 0.5) {
    // Tarpaulin: the load's shape under it, a fold at the foot, ropes over.
    kit.add(parent, 'paint', 'box', C.tarp, f.cx, (0.14 + top) / 2, f.cz, f.l - 0.06, top - 0.14, f.w - 0.06);
    kit.add(parent, 'paint', 'box', C.tarp, f.cx + 0.05, top - 0.04, f.cz - 0.04, f.l * 0.6, 0.12, f.w * 0.7, { rz: 0.06, ry: 0.1 });
    for (const u of [-0.3, 0.3]) {
      kit.add(parent, 'paint', 'box', C.sack, f.cx + u * f.l, (0.14 + top) / 2, f.cz, 0.03, top - 0.1, f.w + 0.01, { shadow: false });
      kit.add(parent, 'paint', 'box', C.sack, f.cx + u * f.l, top + 0.005, f.cz, 0.03, 0.02, f.w + 0.01, { shadow: false });
    }
  } else {
    // Cartons stacked to the top under a cargo net.
    const tiers = Math.max(1, Math.round((top - 0.14) / 0.42));
    const th = (top - 0.14) / tiers;
    for (let t = 0; t < tiers; t++) {
      for (const [u, v] of [
        [-0.25, -0.25],
        [0.25, -0.25],
        [-0.25, 0.25],
        [0.25, 0.25],
      ]) {
        kit.add(parent, 'paint', 'box', kit.rnd() < 0.5 ? C.carton : 0x5b4c38, f.cx + u * f.l, 0.14 + t * th + th / 2, f.cz + v * f.w, f.l * 0.49, th - 0.01, f.w * 0.49, { ry: (kit.rnd() - 0.5) * 0.04 });
      }
    }
    net(kit, parent, f.cx, 0.14, f.cz, f.l + 0.02, top - 0.12, f.w + 0.02);
  }
}

/** A cargo net over a box (the chain-link texture at a rope's mesh), open at the foot. */
export function net(kit: DockKit, parent: THREE.Object3D, x: number, y0: number, z: number, l: number, h: number, w: number): void {
  const tile = 0.16;
  const sideX = kit.sizedPlane(l, h, tile);
  const sideZ = kit.sizedPlane(w, h, tile);
  for (const s of [-1, 1]) {
    kit.mesh(parent, sideX, kit.m.link, x, y0 + h / 2, z + s * (w / 2), 1, 1, 1, { shadow: false });
    kit.mesh(parent, sideZ, kit.m.link, x + s * (l / 2), y0 + h / 2, z, 1, 1, 1, { ry: Math.PI / 2, shadow: false });
  }
  kit.mesh(parent, kit.sizedPlane(l, w, tile), kit.m.link, x, y0 + h, z, 1, 1, 1, { rx: -Math.PI / 2, shadow: false });
}

/** Oil drums packed in a footprint, their hoops and lids, colours mixed. */
export function drumCluster(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const nx = Math.max(1, Math.floor(f.l / 0.6));
  const nz = Math.max(1, Math.floor(f.w / 0.6));
  const cl = f.l / nx;
  const cw = f.w / nz;
  const d = Math.min(cl, cw) - 0.02;
  const h = Math.min(f.h, 0.95);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x = f.x0 + (i + 0.5) * cl;
      const z = f.z0 + (j + 0.5) * cw;
      const colour = kit.pick(DRUMS);
      kit.add(parent, 'metal', 'cyl', colour, x, h / 2, z, d, h, d);
      for (const y of [h * 0.33, h * 0.66]) kit.add(parent, 'metal', 'hoop', colour, x, y, z, d * 1.02, d * 1.02, d * 1.02, { rx: Math.PI / 2, shadow: false });
      kit.add(parent, 'metal', 'cyl', 0x191a1b, x, h + 0.01, z, d * 0.96, 0.02, d * 0.96, { shadow: false });
      kit.add(parent, 'metal', 'cyl6', C.steel, x + d * 0.25, h + 0.025, z, 0.06, 0.02, 0.06, { shadow: false });
    }
  }
}

/** The twelve crates being loaded: identical, 4 along x by 3 along z, each on its pallet, a number stencilled on each. */
export function twelveCrates(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const cl = f.l / 4;
  const cw = f.w / 3;
  let n = 0;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      const x = f.x0 + (i + 0.5) * cl;
      const z = f.z0 + (j + 0.5) * cw;
      pallet(kit, parent, x, z, cl - 0.06, cw - 0.06);
      kit.mesh(parent, kit.unit, kit.m.crate, x, 0.14 + (f.h - 0.14) / 2, z, cl - 0.1, f.h - 0.14, cw - 0.1);
      n++;
      if (j === 0 || j === 2) {
        const s = j === 0 ? -1 : 1;
        kit.mesh(parent, kit.paintRect(BAY((n % 7) + 1)), kit.m.decal, x, 1.6, z + s * (cw / 2 - 0.04), 0.32, 0.4, 1, { ry: s > 0 ? 0 : Math.PI, shadow: false });
      }
    }
  }
}

/** The cold crate, apart from the rest: the same stencil, air holes, rime on its edges and a pale glow at its seams. */
export function frostCrate(kit: DockKit, parent: THREE.Object3D, f: Foot): THREE.Group {
  const g = new THREE.Group();
  parent.add(g);
  const y = f.h / 2;
  kit.mesh(g, kit.unit, kit.m.crate, f.cx, y, f.cz, f.l - 0.04, f.h, f.w - 0.04);
  // Seams: thin cold light where the boards meet, and under the lid.
  const lw = f.l - 0.02;
  const ww = f.w - 0.02;
  for (const s of [-1, 1]) {
    kit.add(g, 'glow', 'box', C.cold, f.cx, f.h - 0.08, f.cz + s * (ww / 2), lw * 0.94, 0.018, 0.012, {}, 0.55);
    kit.add(g, 'glow', 'box', C.cold, f.cx + s * (lw / 2), f.h - 0.08, f.cz, 0.012, 0.018, ww * 0.94, {}, 0.55);
    kit.add(g, 'glow', 'box', C.cold, f.cx + s * (lw / 2), y, f.cz + (f.w / 2) * 0.98, 0.012, f.h * 0.8, 0.012, {}, 0.4);
    kit.add(g, 'glow', 'box', C.cold, f.cx + s * (lw / 4), 0.5, f.cz + ww / 2, 0.012, 0.55, 0.012, {}, 0.35);
  }
  // Air holes on the face he comes to (south).
  for (let i = 0; i < 6; i++) {
    const hx = f.cx - 0.5 + (i % 3) * 0.5;
    const hy = 1.05 - Math.floor(i / 3) * 0.22;
    kit.add(g, 'paint', 'disc', 0x050505, hx, hy, f.z1 - 0.015, 0.06, 0.06, 1, { shadow: false });
  }
  // Rime: a shell a touch larger, its map white towards the edges.
  const frost = kit.bag.track(
    new THREE.MeshStandardMaterial({ map: kit.t.frost, transparent: true, depthWrite: false, roughness: 0.3, emissive: 0x6f8fb8, emissiveIntensity: 0.25, emissiveMap: kit.t.frost }),
  );
  const shell = new THREE.Mesh(kit.unit, frost);
  shell.position.set(f.cx, y + 0.005, f.cz);
  shell.scale.set(f.l + 0.01, f.h + 0.02, f.w + 0.01);
  g.add(shell);
  tagInteractable('dockFrostCrate', g);
  return g;
}

// ---------------------------------------------------------------- vehicles

/** A 1940s lorry along x: bonnet, cab, and a canvas tilt, a stake bed, or (`trailer`) only a flatbed under a load. */
export function lorry(kit: DockKit, parent: THREE.Object3D, f: Foot, o: { cabEast: boolean; bed: 'tilt' | 'stake' | 'trailer'; colour: number }): void {
  const g = new THREE.Group();
  g.position.set(f.cx, 0, f.cz);
  g.rotation.y = o.cabEast ? 0 : Math.PI;
  parent.add(g);
  const L = f.l;
  const W = f.w;
  const H = f.h;
  const half = L / 2;
  const tw = W / 2 - 0.22;
  const wheel = (x: number, dual = false): void => {
    for (const s of [-1, 1]) {
      kit.add(g, 'paint', 'cyl', C.rubber, x, 0.5, s * tw, 1.0, dual ? 0.5 : 0.3, 1.0, { rx: Math.PI / 2 });
      kit.add(g, 'metal', 'cyl6', C.iron, x, 0.5, s * (tw + (dual ? 0.26 : 0.16)), 0.4, 0.04, 0.4, { rx: Math.PI / 2, shadow: false });
    }
  };
  kit.add(g, 'metal', 'box', C.iron, -0.1, 0.8, 0, L - 0.4, 0.22, 1.0);
  if (o.bed === 'trailer') {
    wheel(-half + 1.1, true);
    wheel(-half + 2.2, true);
    // Deck, side rails, landing legs, the kingpin plate.
    kit.add(g, 'paint', 'box', C.wood, 0, 1.25, 0, L - 0.1, 0.16, W - 0.1);
    for (const s of [-1, 1]) kit.add(g, 'metal', 'box', o.colour, 0, 1.12, s * (W / 2 - 0.06), L - 0.1, 0.22, 0.1, { shadow: false });
    for (const s of [-1, 1]) kit.add(g, 'metal', 'box', C.iron, half - 1.9, 0.55, s * 0.6, 0.12, 1.1, 0.12, { shadow: false });
    kit.add(g, 'metal', 'box', C.iron, half - 1.9, 0.04, 0, 0.3, 0.08, 1.4, { shadow: false });
    kit.add(g, 'metal', 'box', C.iron, half - 0.6, 1.05, 0, 1.0, 0.1, 1.2, { shadow: false });
    // The load: three crate stacks under one tarpaulin, ropes over it.
    const y0 = 1.33;
    const lumps = [
      [-half + 1.7, 3.15],
      [0, H - 0.05],
      [half - 1.6, 3.0],
    ] as const;
    for (const [x, top] of lumps) {
      kit.add(g, 'paint', 'box', C.tarp, x, (y0 + top) / 2, 0, 2.95, top - y0, W - 0.22, { ry: (kit.rnd() - 0.5) * 0.03 });
      kit.add(g, 'paint', 'box', C.tarp, x, top - 0.02, 0, 2.6, 0.1, W - 0.4, { rz: (kit.rnd() - 0.5) * 0.06 });
    }
    for (let x = -half + 0.7; x < half - 0.4; x += 1.4) {
      kit.add(g, 'paint', 'box', C.sack, x, 2.3, 0, 0.04, 2.2, W - 0.18, { shadow: false });
    }
    kit.add(g, 'paint', 'box', C.tarp, -half + 0.3, 1.0, 0, 0.12, 0.6, W - 0.4, { rz: 0.15, shadow: false });
    return;
  }
  // Cab end (+x): bonnet, grille, wings, headlamps, the cab, its glass.
  const nose = half - 0.1;
  wheel(nose - 1.15);
  wheel(-half + 1.5);
  if (L > 8) wheel(-half + 2.6);
  kit.add(g, 'paint', 'box', o.colour, nose - 0.8, 1.35, 0, 1.6, 0.75, 1.15);
  kit.add(g, 'metal', 'box', C.chrome, nose + 0.02, 1.32, 0, 0.08, 0.85, 1.0);
  for (let k = -3; k <= 3; k++) kit.add(g, 'metal', 'box', C.iron, nose + 0.07, 1.32, k * 0.13, 0.02, 0.72, 0.04, { shadow: false });
  for (const s of [-1, 1]) {
    kit.add(g, 'paint', 'box', o.colour, nose - 1.05, 1.0, s * (tw - 0.02), 1.5, 0.1, 0.5, { rz: -0.12 });
    kit.add(g, 'paint', 'cyl', o.colour, nose - 1.15, 0.95, s * (tw - 0.02), 1.2, 0.5, 0.55, { rx: Math.PI / 2, shadow: false });
    kit.add(g, 'metal', 'ball', C.chrome, nose - 0.25, 1.55, s * 0.72, 0.26, 0.26, 0.22, { shadow: false });
    kit.add(g, 'metal', 'box', C.iron, nose - 2.4, 0.62, s * (W / 2 - 0.25), 0.9, 0.05, 0.35, { shadow: false });
  }
  const cabX = nose - 2.4;
  kit.add(g, 'paint', 'box', o.colour, cabX, 1.85, 0, 1.6, 1.6, W - 0.45);
  kit.add(g, 'paint', 'box', o.colour, cabX - 0.05, 2.72, 0, 1.75, 0.14, W - 0.38);
  kit.add(g, 'metal', 'box', C.glass, cabX + 0.81, 2.25, 0, 0.04, 0.6, W - 0.65, { shadow: false });
  for (const s of [-1, 1]) kit.add(g, 'metal', 'box', C.glass, cabX + 0.15, 2.25, s * (W / 2 - 0.22), 0.8, 0.55, 0.03, { shadow: false });
  kit.add(g, 'metal', 'box', C.iron, cabX, 2.25, (W / 2 - 0.15) * 1, 0.05, 0.05, 0.25, { shadow: false });
  // The bed.
  const bedL = L - 3.45;
  const bedX = -half + bedL / 2;
  kit.add(g, 'paint', 'box', C.wood, bedX, 1.25, 0, bedL, 0.14, W - 0.1);
  if (o.bed === 'tilt') {
    for (const s of [-1, 1]) kit.add(g, 'paint', 'box', C.wood, bedX, 1.6, s * (W / 2 - 0.08), bedL, 0.6, 0.06);
    kit.add(g, 'paint', 'box', C.wood, -half + 0.03, 1.6, 0, 0.06, 0.6, W - 0.1);
    const r = 0.38;
    kit.add(g, 'paint', 'box', C.canvas, bedX, (1.9 + H - r) / 2, 0, bedL - 0.04, H - r - 1.9, W - 0.12);
    kit.add(g, 'paint', 'cyl20', C.canvas, bedX, H - r, 0, r * 2, bedL - 0.04, W - 0.12, { rz: Math.PI / 2 });
    for (let x = -half + 0.6; x < bedX + bedL / 2 - 0.3; x += 1.25) {
      for (const s of [-1, 1]) kit.add(g, 'paint', 'box', 0x23261f, x, 2.3, s * (W / 2 - 0.05), 0.05, 0.6, 0.02, { shadow: false });
    }
    kit.add(g, 'paint', 'box', 0x23261f, -half + 0.05, 2.4, 0, 0.02, 1.7, W - 0.5, { shadow: false });
  } else {
    // Stakes and slats, and a load piled high under a tarpaulin.
    for (let x = -half + 0.15; x <= bedX + bedL / 2; x += bedL / 4) {
      for (const s of [-1, 1]) kit.add(g, 'paint', 'box', C.wood, x, 1.85, s * (W / 2 - 0.07), 0.09, 1.1, 0.09, { shadow: false });
    }
    for (const y of [1.6, 2.05]) for (const s of [-1, 1]) kit.add(g, 'paint', 'box', C.wood, bedX, y, s * (W / 2 - 0.07), bedL, 0.14, 0.04, { shadow: false });
    kit.add(g, 'paint', 'box', C.tarp, bedX, (1.32 + H - 0.1) / 2, 0, bedL - 0.3, H - 0.1 - 1.32, W - 0.32);
    kit.add(g, 'paint', 'box', C.tarp, bedX, H - 0.08, 0, bedL - 0.8, 0.14, W - 0.7, { rz: 0.04 });
    for (let x = bedX - bedL / 2 + 0.6; x < bedX + bedL / 2; x += 1.3) kit.add(g, 'paint', 'box', C.sack, x, 2.35, 0, 0.04, 2.0, W - 0.28, { shadow: false });
  }
}

/** A small period forklift, forks west, its overhead guard as high as its box. */
export function forklift(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const body = 0x6f5a20;
  const x0 = f.x0;
  const zc = f.cz;
  const w = f.w;
  for (const [x, r] of [
    [x0 + 1.05, 0.62],
    [x0 + 2.0, 0.52],
  ] as const) {
    for (const s of [-1, 1]) kit.add(parent, 'paint', 'cyl', C.rubber, x, r / 2, zc + s * (w / 2 - 0.14), r, 0.26, r, { rx: Math.PI / 2 });
  }
  kit.add(parent, 'paint', 'box', body, x0 + 1.55, 0.6, zc, 1.55, 0.7, w - 0.36);
  kit.add(parent, 'paint', 'box', 0x2a2a28, x0 + 2.25, 0.75, zc, 0.3, 0.95, w - 0.4);
  kit.add(parent, 'paint', 'box', 0x1a1a1a, x0 + 1.7, 1.05, zc, 0.45, 0.12, 0.5);
  kit.add(parent, 'paint', 'box', 0x1a1a1a, x0 + 1.85, 1.32, zc, 0.08, 0.45, 0.5, { rz: 0.15 });
  kit.add(parent, 'metal', 'ring', C.iron, x0 + 1.3, 1.38, zc, 0.36, 0.36, 0.36, { rx: Math.PI / 2, rz: 0.5, shadow: false });
  // Overhead guard.
  for (const ex of [x0 + 1.15, x0 + 2.2]) for (const s of [-1, 1]) kit.add(parent, 'metal', 'box', C.iron, ex, 1.5, zc + s * (w / 2 - 0.2), 0.06, 1.2, 0.06, { shadow: false });
  kit.add(parent, 'metal', 'box', C.iron, x0 + 1.68, 2.08, zc, 1.12, 0.05, w - 0.36);
  // Mast, carriage, forks.
  for (const s of [-1, 1]) kit.add(parent, 'metal', 'box', C.iron, x0 + 0.68, 1.05, zc + s * 0.32, 0.1, 2.1, 0.1);
  kit.add(parent, 'metal', 'box', C.iron, x0 + 0.6, 0.45, zc, 0.06, 0.6, 0.95);
  for (const s of [-1, 1]) kit.add(parent, 'metal', 'box', C.steel, x0 + 0.3, 0.06, zc + s * 0.28, 0.62, 0.05, 0.12, { shadow: false });
  kit.add(parent, 'metal', 'cyl6', C.steel, x0 + 0.7, 1.9, zc, 0.06, 0.3, 0.06, { shadow: false });
}

// ---------------------------------------------------------------- the hut, the bench

/** The watchman's hut: boards, a tin roof, a lit window, a stove pipe; the door on its east side, his clipboard by it. */
export function hut(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const wallH = 2.5;
  kit.mesh(parent, kit.sizedBox(f.l, wallH, f.w, 4, null), kit.m.wood, f.cx, wallH / 2, f.cz);
  const trim = 0x1f2b22;
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) kit.add(parent, 'paint', 'box', trim, f.cx + ex * (f.l / 2), wallH / 2, f.cz + ez * (f.w / 2), 0.1, wallH, 0.1, { shadow: false });
  kit.add(parent, 'paint', 'box', 0x2a2a28, f.cx, 0.08, f.cz, f.l + 0.06, 0.16, f.w + 0.06, { shadow: false });
  // Tin roof, a mono-pitch with an overhang, falling to the north.
  const roof = kit.sizedBox(f.l + 0.5, 0.06, f.w + 0.5, 2.6, 0x7d8286);
  kit.mesh(parent, roof, kit.m.corr, f.cx, wallH + 0.17, f.cz, 1, 1, 1, { rx: -0.09 });
  kit.add(parent, 'paint', 'box', trim, f.cx, wallH + 0.08, f.cz, f.l + 0.04, 0.16, f.w + 0.04, { shadow: false });
  // The window on the south side: warm lamplight inside, a frame and glazing bars.
  const wz = f.z1 + 0.01;
  kit.add(parent, 'glow', 'box', C.warm, f.cx - 0.6, 1.5, wz, 0.95, 0.65, 0.02, {}, 0.95);
  kit.add(parent, 'paint', 'box', trim, f.cx - 0.6, 1.5, wz + 0.02, 0.05, 0.65, 0.03, { shadow: false });
  kit.add(parent, 'paint', 'box', trim, f.cx - 0.6, 1.5, wz + 0.02, 0.95, 0.05, 0.03, { shadow: false });
  kit.add(parent, 'paint', 'box', trim, f.cx - 0.6, 1.14, wz + 0.04, 1.1, 0.06, 0.1, { shadow: false });
  for (const s of [-1, 1]) {
    kit.add(parent, 'paint', 'box', trim, f.cx - 0.6 + s * 0.5, 1.5, wz + 0.02, 0.06, 0.78, 0.04, { shadow: false });
    kit.add(parent, 'paint', 'box', trim, f.cx - 0.6, 1.5 + s * 0.36, wz + 0.02, 1.06, 0.06, 0.04, { shadow: false });
  }
  // A lit window on the west too, smaller.
  kit.add(parent, 'glow', 'box', C.warm, f.x0 - 0.01, 1.55, f.cz, 0.02, 0.5, 0.6, {}, 0.8);
  // The door (east), its knob, a sign over it.
  const ex = f.x1 + 0.02;
  const dz = f.z0 + 1.0;
  kit.add(parent, 'paint', 'box', 0x24302a, ex, 1.0, dz, 0.04, 2.0, 0.85, { shadow: false });
  kit.add(parent, 'metal', 'ball', C.chrome, ex + 0.04, 1.0, dz + 0.32, 0.06, 0.06, 0.06, { shadow: false });
  kit.add(parent, 'glow', 'box', C.warm, ex + 0.005, 2.08, dz, 0.02, 0.06, 0.7, {}, 0.7);
  // The watchman's clipboard on a nail, by the door.
  const clip = new THREE.Group();
  parent.add(clip);
  const log = DOCK_SPOTS.log;
  kit.decal(clip, 'sign', 'clip', 0.26, 0.34, f.x1 + 0.03, 1.4, log.z, Math.PI / 2);
  kit.add(clip, 'metal', 'cyl6', C.steel, f.x1 + 0.04, 1.6, log.z, 0.015, 0.06, 0.015, { rz: Math.PI / 2, shadow: false });
  tagInteractable('dockLog', clip);
  // Stove pipe through the roof, its cap, and the stool by the south wall.
  kit.add(parent, 'metal', 'cyl', 0x161616, f.x0 + 0.6, wallH + 0.7, f.z0 + 0.6, 0.16, 1.4, 0.16);
  kit.add(parent, 'metal', 'cone', 0x161616, f.x0 + 0.6, wallH + 1.5, f.z0 + 0.6, 0.34, 0.2, 0.34, { shadow: false });
  const sx = f.x1 - 0.5;
  const sz = f.z1 + 0.22;
  kit.add(parent, 'paint', 'cyl', C.wood, sx, 0.6, sz, 0.36, 0.05, 0.36, { shadow: false });
  for (const a of [0, 2.1, 4.2]) kit.add(parent, 'paint', 'box', C.wood, sx + Math.cos(a) * 0.12, 0.3, sz + Math.sin(a) * 0.1, 0.04, 0.6, 0.04, { shadow: false });
  // A fire bucket on the west wall.
  kit.add(parent, 'paint', 'cyl', C.red, f.x0 - 0.15, 1.1, f.z1 - 0.6, 0.26, 0.3, 0.26, { shadow: false });
}

/** The workbench against the wall where his things are: a top, a vice, a shelf, a tool board above. */
export function bench(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const g = new THREE.Group();
  parent.add(g);
  kit.add(g, 'paint', 'box', C.wood, f.cx, f.h - 0.04, f.cz, f.l, 0.08, f.w);
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) kit.add(g, 'paint', 'box', 0x3a2e22, f.cx + ex * (f.l / 2 - 0.06), (f.h - 0.08) / 2, f.cz + ez * (f.w / 2 - 0.06), 0.08, f.h - 0.08, 0.08, { shadow: false });
  kit.add(g, 'paint', 'box', 0x3a2e22, f.cx, 0.25, f.cz, f.l - 0.1, 0.04, f.w - 0.1, { shadow: false });
  kit.add(g, 'metal', 'box', 0x24343a, f.x1 - 0.2, f.h + 0.08, f.cz + 0.15, 0.22, 0.16, 0.2, { shadow: false });
  kit.add(g, 'metal', 'rod', C.steel, f.x1 - 0.2, f.h + 0.1, f.cz + 0.3, 0.03, 0.03, 0.3, { shadow: false });
  kit.add(g, 'paint', 'box', 0x2e2924, f.cx - 0.4, 0.4, f.cz, 0.5, 0.25, 0.35, { shadow: false });
  kit.add(g, 'paint', 'box', C.red, f.cx + 0.5, 0.36, f.cz, 0.45, 0.18, 0.22, { shadow: false });
  // The tool board on the wall behind it.
  const wz = f.z0 - 0.17;
  kit.add(g, 'paint', 'box', 0x3e3326, f.cx, 1.65, wz, f.l - 0.2, 0.9, 0.03, { shadow: false });
  for (let i = 0; i < 6; i++) {
    const x = f.x0 + 0.35 + i * 0.26;
    kit.add(g, 'metal', 'box', i % 2 ? C.steel : C.iron, x, 1.62 + (i % 3) * 0.06, wz + 0.04, 0.04, 0.32 + (i % 3) * 0.08, 0.03, { shadow: false });
  }
  kit.add(g, 'paint', 'box', 0x221d18, f.x1 - 0.4, 1.95, wz + 0.04, 0.3, 0.06, 0.05, { shadow: false });
  tagInteractable('dockBench', g);
}

// ---------------------------------------------------------------- warehouse racks

/** Tall steel shelving along its longer side: uprights, beams, plank shelves, cartons, crates and sacks on them. */
export function rack(kit: DockKit, parent: THREE.Object3D, f: Foot): void {
  const alongX = f.l >= f.w;
  const len = alongX ? f.l : f.w;
  const dep = alongX ? f.w : f.l;
  const g = new THREE.Group();
  g.position.set(f.cx, 0, f.cz);
  g.rotation.y = alongX ? 0 : Math.PI / 2;
  parent.add(g);
  const bays = Math.max(1, Math.round(len / 2.4));
  const bl = len / bays;
  const frame = 0x2f3b36;
  const levels = [0.12, 1.42, 2.72, 3.96];
  for (let b = 0; b <= bays; b++) {
    const x = -len / 2 + b * bl;
    for (const s of [-1, 1]) kit.add(g, 'metal', 'box', frame, x + (b === bays ? -0.04 : b === 0 ? 0.04 : 0), f.h / 2, s * (dep / 2 - 0.04), 0.08, f.h, 0.08);
  }
  for (const y of levels) {
    for (const s of [-1, 1]) kit.add(g, 'metal', 'box', 0x6a3a1a, 0, y, s * (dep / 2 - 0.04), len - 0.02, 0.1, 0.05, { shadow: false });
    if (y < 3.9) kit.add(g, 'paint', 'box', C.wood, 0, y + 0.06, 0, len - 0.1, 0.03, dep - 0.08, { shadow: false });
  }
  for (let b = 0; b < bays; b++) {
    const x = -len / 2 + (b + 0.5) * bl;
    kit.strut(g, 'metal', frame, [x - bl / 2, 0.2, -dep / 2 + 0.02], [x + bl / 2, 1.4, -dep / 2 + 0.02], 0.03);
    for (let l = 0; l < 3; l++) {
      const y = levels[l] + 0.08;
      const room = (levels[l + 1] - levels[l]) * 0.85;
      let u = -bl / 2 + 0.08;
      while (u < bl / 2 - 0.4) {
        const w = Math.min(0.5 + kit.rnd() * 0.6, bl / 2 - u - 0.02);
        const h = room * (0.45 + kit.rnd() * 0.5);
        const r = kit.rnd();
        if (r < 0.15) {
          u += w;
          continue;
        }
        if (r < 0.45) kit.mesh(g, kit.unit, kit.m.crate, x + u + w / 2, y + h / 2, 0, w - 0.03, h, dep - 0.2);
        else if (r < 0.8) kit.add(g, 'paint', 'box', kit.rnd() < 0.5 ? C.carton : 0x5b4c38, x + u + w / 2, y + h / 2, 0, w - 0.03, h, dep - 0.25, { ry: (kit.rnd() - 0.5) * 0.05 });
        else kit.add(g, 'paint', 'ball', C.sack, x + u + w / 2, y + h * 0.35, 0, w, h * 0.7, dep - 0.2);
        u += w;
      }
    }
  }
}

// ---------------------------------------------------------------- ladders

/** A steel ladder `h` high and 0.45 wide (rails and rungs merged), its foot at the origin, facing ±z. */
export function ladderGeo(kit: DockKit, h: number, colour: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) parts.push(new THREE.BoxGeometry(0.05, h, 0.05).translate(s * 0.22, h / 2, 0));
  for (let y = 0.3; y < h - 0.1; y += 0.3) parts.push(new THREE.BoxGeometry(0.44, 0.03, 0.03).translate(0, y, 0));
  const g = mergeGeometries(parts) ?? new THREE.BoxGeometry(0.45, h, 0.05);
  for (const p of parts) p.dispose();
  return kit.bag.track(tint(g, colour));
}

// ---------------------------------------------------------------- the gantry crane

export interface Crane {
  /** The red lamp on top (blinks). */
  beacon: THREE.Mesh;
  /** The hook and its block (sways a little). */
  hook: THREE.Group;
}

/**
 * The gantry crane over the apron: four lattice legs on the rails (the solids), end carriages along x on top, two
 * bridge girders across at y 20, the trolley and its hook, the driver's cab hung under the bridge with one dim window,
 * a ladder up a leg, a red lamp on top.
 */
export function gantry(kit: DockKit, parent: THREE.Object3D, legs: readonly Foot[]): Crane {
  const top = 20;
  const xs = [Math.min(...legs.map((l) => l.x0)), Math.max(...legs.map((l) => l.x1))];
  const zs = [Math.min(...legs.map((l) => l.cz)), Math.max(...legs.map((l) => l.cz))];
  const latticeBox = (cx: number, cy: number, cz: number, w: number, h: number, d: number): void => {
    kit.mesh(parent, kit.sizedBox(w, h, d, Math.min(w, h, d) > 1.1 ? 1.2 : 1.0, null), kit.m.lattice, cx, cy, cz, 1, 1, 1, { shadow: true });
    for (const ea of [-1, 1]) {
      for (const eb of [-1, 1]) {
        if (h >= w && h >= d) kit.add(parent, 'metal', 'box', C.crane, cx + ea * (w / 2 - 0.05), cy, cz + eb * (d / 2 - 0.05), 0.1, h, 0.1);
        else if (w >= d) kit.add(parent, 'metal', 'box', C.crane, cx, cy + ea * (h / 2 - 0.05), cz + eb * (d / 2 - 0.05), w, 0.1, 0.1);
        else kit.add(parent, 'metal', 'box', C.crane, cx + ea * (w / 2 - 0.05), cy + eb * (h / 2 - 0.05), cz, 0.1, 0.1, d);
      }
    }
  };
  for (const l of legs) {
    latticeBox(l.cx, top / 2, l.cz, l.l, top, l.w);
    kit.add(parent, 'metal', 'box', C.crane, l.cx, 0.35, l.cz, l.l, 0.7, l.w);
    for (const s of [-1, 1]) kit.add(parent, 'metal', 'cyl', C.iron, l.cx + s * 0.35, 0.22, l.cz, 0.4, l.w + 0.02, 0.4, { rx: Math.PI / 2, shadow: false });
  }
  // End carriages along x, on the legs' heads.
  for (const z of zs) latticeBox((xs[0] + xs[1]) / 2, top + 0.8, z, xs[1] - xs[0], 1.6, 1.2);
  // Two bridge girders across, a walkway beside them.
  const bx = [(xs[0] + xs[1]) / 2 - 0.9, (xs[0] + xs[1]) / 2 + 0.9];
  for (const x of bx) latticeBox(x, top + 2.4, (zs[0] + zs[1]) / 2, 1.0, 1.6, zs[1] - zs[0] + 1.2);
  kit.add(parent, 'metal', 'box', C.iron, bx[1] + 0.9, top + 1.65, (zs[0] + zs[1]) / 2, 0.8, 0.06, zs[1] - zs[0]);
  kit.add(parent, 'metal', 'box', C.iron, bx[1] + 1.28, top + 2.2, (zs[0] + zs[1]) / 2, 0.04, 0.04, zs[1] - zs[0]);
  // The trolley on the girders, its winch house.
  const tz = 1.5;
  const tx = (bx[0] + bx[1]) / 2;
  kit.add(parent, 'paint', 'box', C.crane, tx, top + 3.55, tz, 2.6, 0.7, 2.2);
  kit.add(parent, 'paint', 'box', 0x2a2724, tx, top + 4.3, tz - 0.2, 1.6, 0.8, 1.4);
  // The hook: cables down to the block.
  const hook = new THREE.Group();
  hook.position.set(tx, top + 3.2, tz);
  parent.add(hook);
  const hookY = -12.5;
  for (const s of [-1, 1]) kit.add(hook, 'metal', 'cyl6', C.steel, s * 0.18, hookY / 2, 0, 0.03, -hookY, 0.03, { shadow: false });
  kit.add(hook, 'paint', 'box', C.yellow, 0, hookY - 0.25, 0, 0.6, 0.5, 0.35);
  for (const s of [-1, 1]) kit.add(hook, 'metal', 'cyl', C.iron, s * 0.18, hookY, 0, 0.3, 0.38, 0.3, { rx: Math.PI / 2, shadow: false });
  kit.add(hook, 'metal', 'ring', C.iron, 0, hookY - 0.85, 0, 0.55, 0.55, 1.3, { shadow: false });
  kit.add(hook, 'metal', 'cyl6', C.iron, 0, hookY - 0.6, 0, 0.1, 0.35, 0.1, { shadow: false });
  // The cab, hung under the bridge on the north side; one dim window.
  const cz = zs[0] + 2.2;
  kit.add(parent, 'paint', 'box', 0x3c3a34, tx, top - 1.6, cz, 2.0, 2.0, 1.8);
  kit.add(parent, 'paint', 'box', 0x2a2724, tx, top - 0.5, cz, 2.2, 0.15, 2.0);
  kit.add(parent, 'glow', 'box', 0xd8c08a, tx, top - 1.35, cz + 0.91, 1.5, 0.8, 0.02, {}, 0.5);
  kit.add(parent, 'metal', 'box', C.glass, tx + 1.01, top - 1.35, cz, 0.02, 0.8, 1.3, { shadow: false });
  for (const s of [-1, 1]) kit.add(parent, 'metal', 'box', C.iron, tx + s * 0.8, top + 0.5, cz, 0.08, 2.2, 0.08, { shadow: false });
  // A ladder up the north-west leg's inside face.
  const nw = legs.reduce((a, b) => (b.cx + b.cz < a.cx + a.cz ? b : a));
  const lad = ladderGeo(kit, top, C.crane);
  kit.mesh(parent, lad, kit.m.metal, nw.cx, 0, nw.z1 + 0.04, 1, 1, 1, { shadow: false });
  // The red lamp on top.
  const beacon = kit.add(parent, 'glow', 'ball', 0xff2a1a, tx, top + 4.9, tz - 0.2, 0.28, 0.28, 0.28, {}, 3);
  kit.add(parent, 'metal', 'cyl6', C.iron, tx, top + 4.75, tz - 0.2, 0.12, 0.2, 0.12, { shadow: false });
  return { beacon, hook };
}

// ---------------------------------------------------------------- the searchlight's mast

export interface Mast {
  /** The lamp's head: turned each frame to face where its pool falls (+z is the lens). */
  head: THREE.Group;
}

/** The searchlight's lattice mast, its platform and rail, a ladder up its south face, and the lamp head at `head`. */
export function mast(kit: DockKit, parent: THREE.Object3D, f: Foot, headAt: { x: number; y: number; z: number }): Mast {
  const ph = f.h - 0.6;
  kit.mesh(parent, kit.sizedBox(f.l, ph, f.w, 1.4, null), kit.m.lattice, f.cx, ph / 2, f.cz);
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) kit.add(parent, 'metal', 'box', C.crane, f.cx + ex * (f.l / 2 - 0.05), ph / 2, f.cz + ez * (f.w / 2 - 0.05), 0.1, ph, 0.1);
  kit.add(parent, 'metal', 'box', C.crane, f.cx, 0.2, f.cz, f.l, 0.4, f.w);
  // Platform, rail.
  const py = ph + 0.06;
  kit.add(parent, 'metal', 'box', C.iron, f.cx, py, f.cz, f.l + 0.8, 0.12, f.w + 0.8);
  const rl = f.l + 0.7;
  const rw = f.w + 0.7;
  for (const s of [-1, 1]) {
    kit.add(parent, 'metal', 'box', C.iron, f.cx, py + 1.0, f.cz + s * (rw / 2), rl, 0.05, 0.05, { shadow: false });
    kit.add(parent, 'metal', 'box', C.iron, f.cx + s * (rl / 2), py + 1.0, f.cz, 0.05, 0.05, rw, { shadow: false });
    for (const t of [-1, 1]) kit.add(parent, 'metal', 'box', C.iron, f.cx + s * (rl / 2), py + 0.5, f.cz + t * (rw / 2), 0.05, 1.0, 0.05, { shadow: false });
  }
  kit.mesh(parent, ladderGeo(kit, ph, C.crane), kit.m.metal, f.cx, 0, f.z1 + 0.04, 1, 1, 1, { shadow: false });
  // The yoke (fixed) and the head (turned).
  kit.add(parent, 'metal', 'cyl', C.iron, headAt.x, py + 0.3, headAt.z, 0.3, 0.5, 0.3);
  const head = new THREE.Group();
  head.position.set(headAt.x, headAt.y, headAt.z);
  parent.add(head);
  kit.add(head, 'metal', 'rod', 0x2a2d30, 0, 0, 0, 0.84, 0.84, 0.8);
  kit.add(head, 'metal', 'rod', 0x1a1c1e, 0, 0, -0.45, 0.6, 0.6, 0.15, { shadow: false });
  kit.add(head, 'metal', 'ring', C.steel, 0, 0, 0.41, 0.86, 0.86, 0.5, { shadow: false });
  kit.add(head, 'glow', 'disc', 0xe6efff, 0, 0, 0.405, 0.74, 0.74, 1, {}, 3.2);
  for (let k = -2; k <= 2; k++) kit.add(head, 'metal', 'box', 0x1a1c1e, 0, 0.44, k * 0.12, 0.5, 0.04, 0.03, { shadow: false });
  return { head };
}

/** A bay number stencilled on the ground. */
export function bayNumber(kit: DockKit, parent: THREE.Object3D, n: number, x: number, z: number, turn = 0): void {
  kit.mesh(parent, kit.paintRect(BAY(n)), kit.m.decal, x, 0.012, z, 1.0, 1.25, 1, { rx: -Math.PI / 2, rz: turn, shadow: false });
}
