import * as THREE from 'three';
import type { DockKit } from './dock-kit';
import { dx } from './dock-layout';
import { C, type Foot } from './dock-yard';

/**
 * Dock Seven's dressing (2026-12-19, the user: "the map looks too simple"): the things a working harbour has that the
 * first pass left out. Drainpipes, a bricked-up door and a roller shutter on the long brick wall; telegraph poles
 * along it with their wires; joints, manholes, drains and oil on the slab; a lighter moored off the quay, a rowboat
 * at the ladder and a buoy; a water tower and far cranes on the skyline; clerestory windows, chains and empty pallets
 * in the warehouse; a derrick at the pier's end.
 *
 * Cheap by construction: every piece is a plain mesh on a shared material (kit.add / kit.mesh), so the static batcher
 * folds it into its zone's slab; no lights, and small things cast no shadow. The cable spools and the tyre stacks are
 * solids (dock-layout), dressed here.
 */

const PIPE = 0x26292a;
const WIRE = 0x0c0d0e;
const POLE = 0x2c2620;
const OIL = 0x07080a;
const X = dx;
/** The face of the north wall, and its height. */
const FACE = -10.97;
const WALL_H = 5;
/** The water's surface. */
const WATER = -1.2;

export function dressDock(kit: DockKit, group: THREE.Object3D): void {
  wall(kit, group);
  poles(kit, group);
  ground(kit, group);
  water(kit, group);
  skyline(kit, group);
  warehouse(kit, group);
  pierEnd(kit, group);
}

/** Drainpipes between the pilasters, a bricked-up doorway, a roller-shutter bay with its sign. */
function wall(kit: DockKit, g: THREE.Object3D): void {
  for (const x of [6, 30, 54, 90, 102, 114, 138]) {
    const px = X(x);
    kit.add(g, 'metal', 'cyl6', PIPE, px, WALL_H / 2, FACE + 0.12, 0.13, WALL_H - 0.1, 0.13, { shadow: false });
    // The hopper under the gutter, the brackets, the shoe at its foot, and the stain it leaves.
    kit.add(g, 'metal', 'box', PIPE, px, WALL_H - 0.12, FACE + 0.14, 0.32, 0.26, 0.24, { shadow: false });
    for (const y of [1.2, 2.6, 4.0]) kit.add(g, 'metal', 'box', C.iron, px, y, FACE + 0.06, 0.2, 0.05, 0.1, { shadow: false });
    kit.add(g, 'metal', 'box', PIPE, px + 0.12, 0.1, FACE + 0.14, 0.36, 0.13, 0.14, { shadow: false });
    kit.add(g, 'paint', 'box', 0x15140f, px, WALL_H * 0.45, FACE + 0.012, 0.7, WALL_H * 0.85, 0.01, { shadow: false });
  }
  // A doorway bricked up long ago: the newer brick a shade off, a concrete lintel, a cill.
  for (const x of [17.5, 125]) {
    kit.mesh(g, kit.sizedBox(1.7, 2.6, 0.08, 5, null), kit.m.brick, X(x), 1.3, FACE + 0.04, 1, 1, 1, { shadow: false });
    kit.add(g, 'paint', 'box', 0x55524b, X(x), 2.72, FACE + 0.08, 2.1, 0.24, 0.16, { shadow: false });
    kit.add(g, 'paint', 'box', 0x4a4741, X(x), 0.06, FACE + 0.1, 1.9, 0.12, 0.2, { shadow: false });
  }
  // A loading bay with its shutter down, by the black car.
  const bx = X(37.5);
  kit.mesh(g, kit.sizedBox(3.6, 3.3, 0.1, 3.3, 0x3d4239), kit.m.corr, bx, 1.65, FACE + 0.05, 1, 1, 1, { shadow: false, rz: Math.PI / 2 });
  kit.add(g, 'metal', 'box', C.iron, bx, 3.45, FACE + 0.16, 4.0, 0.36, 0.3, { shadow: false });
  for (const s of [-1, 1]) {
    kit.add(g, 'metal', 'box', C.steel, bx + s * 1.86, 1.7, FACE + 0.08, 0.12, 3.4, 0.16, { shadow: false });
    kit.add(g, 'paint', 'cyl', 0x8a7a1f, bx + s * 2.35, 0.5, FACE + 0.35, 0.18, 1.0, 0.18, { shadow: false });
  }
  kit.decal(g, 'sign', 'union', 0.6, 0.9, X(35.2), 1.7, FACE + 0.02, 0);
}

/** Telegraph poles along the wall, crossarms and insulators, three wires sagging from one to the next. */
function poles(kit: DockKit, g: THREE.Object3D): void {
  const at = [3, 19, 35, 51, 63, 88, 104, 116, 136, 148].map(X);
  const top = 8.6;
  const z = -10.78;
  for (const x of at) {
    kit.add(g, 'paint', 'cyl6', POLE, x, top / 2, z, 0.22, top, 0.22, { shadow: true });
    kit.add(g, 'paint', 'box', POLE, x, top - 0.45, z + 0.05, 0.12, 0.12, 1.6, { shadow: false });
    for (const u of [-0.65, 0, 0.65]) kit.add(g, 'paint', 'box', 0x6a7a74, x, top - 0.33, z + 0.05 + u, 0.06, 0.14, 0.06, { shadow: false });
    // A transformer on every third pole, and the climbing pegs.
    if (Math.round(x) % 3 === 0) kit.add(g, 'metal', 'cyl', 0x3a3d3c, x, top - 1.6, z + 0.32, 0.42, 0.8, 0.42, { shadow: false });
  }
  for (let i = 0; i + 1 < at.length; i++) {
    const span = at[i + 1] - at[i];
    // Each wire as two straight runs to its low point (a box apiece, not a tube): it reads the same from the ground.
    const mid = (at[i] + at[i + 1]) / 2;
    const low = top - 0.2 - span * 0.018;
    for (const u of [-0.65, 0, 0.65]) {
      const wz = z + 0.05 + u;
      kit.strut(g, 'paint', WIRE, [at[i], top - 0.2, wz], [mid, low, wz], 0.016);
      kit.strut(g, 'paint', WIRE, [mid, low, wz], [at[i + 1], top - 0.2, wz], 0.016);
    }
  }
}

/** Expansion joints across the slab, manholes, drains at the quay's edge, oil where the lorries stood. */
function ground(kit: DockKit, g: THREE.Object3D): void {
  for (let x = 3; x < 150; x += 6) {
    // Not under the container blocks (they would only z-fight there).
    if (x > 65 && x < 109) continue;
    kit.add(g, 'paint', 'box', 0x111213, X(x), 0.004, 0, 0.05, 0.006, 21.8, { shadow: false });
  }
  for (let z = -6; z <= 6; z += 12) kit.add(g, 'paint', 'box', 0x111213, X(32.5), 0.004, z, 65, 0.006, 0.05, { shadow: false });
  kit.add(g, 'paint', 'box', 0x111213, X(130), 0.004, 0, 40, 0.006, 0.05, { shadow: false });
  for (const [x, z] of [
    [6, -2.5],
    [26, 4.5],
    [48, 2.8],
    [87, -1.5],
    [119, -4.5],
    [135, 5.8],
    [144, -2],
  ] as const) {
    kit.add(g, 'metal', 'cyl', 0x1a1b1c, X(x), 0.012, z, 0.78, 0.024, 0.78, { shadow: false });
  }
  for (let x = 9; x < 150; x += 17) {
    if (x > 64 && x < 85) continue; // the lanes' south side is a container wall
    kit.add(g, 'metal', 'box', 0x0c0d0e, X(x), 0.012, 10.45, 0.7, 0.02, 0.38, { shadow: false });
  }
  for (const [x, z, s] of [
    [17.5, -8.2, 1.6],
    [41.5, 5.6, 1.4],
    [57.6, -2, 1.7],
    [44.8, -6.6, 1.1],
    [125.2, 7.2, 1.3],
    [22, 0.5, 0.8],
    [140, -1.2, 1.0],
    [167, 2.8, 1.2],
  ] as const) {
    kit.add(g, 'paint', 'disc', OIL, X(x), 0.005, z, s, s * 0.7, 1, { rx: -Math.PI / 2, rz: x * 1.3, shadow: false });
  }
}

/** A lighter moored off the quay, a rowboat at the ladder, a buoy with its lamp, flotsam. */
function water(kit: DockKit, g: THREE.Object3D): void {
  // The lighter: a long low steel barge, a tarp over her hold, a little wheelhouse aft.
  const lx = X(84);
  const lz = 17.2;
  kit.mesh(g, kit.sizedBox(22, 1.6, 5.2, 4, null), kit.m.hull, lx, WATER + 0.5, lz, 1, 1, 1, { shadow: false });
  kit.add(g, 'metal', 'box', 0x2a2724, lx, WATER + 1.34, lz, 22.2, 0.1, 5.4, { shadow: false });
  kit.add(g, 'paint', 'box', C.tarp, lx - 2, WATER + 1.75, lz, 15, 0.8, 4.4, { shadow: false });
  for (let k = -3; k <= 3; k++) kit.add(g, 'paint', 'box', 0x1b211c, lx - 2 + k * 2.1, WATER + 2.16, lz, 0.08, 0.04, 4.5, { shadow: false });
  kit.add(g, 'paint', 'box', 0x3a3630, lx + 8.6, WATER + 2.4, lz, 2.4, 2, 3, { shadow: false });
  kit.add(g, 'glow', 'box', 0x8a6a40, lx + 7.38, WATER + 2.7, lz - 0.6, 0.02, 0.5, 0.7, {}, 0.6);
  kit.add(g, 'metal', 'cyl6', C.iron, lx + 9.2, WATER + 4, lz + 0.8, 0.14, 1.4, 0.14, { shadow: false });
  for (const s of [-1, 1]) kit.strut(g, 'paint', 0x3a3326, [lx + s * 9, WATER + 1.4, lz - 2.6], [lx + s * 10.5, 0.9, 11.4], 0.05);

  // The rowboat at the ladder, nose to the quay.
  const rx = X(41.6);
  kit.add(g, 'paint', 'box', 0x2e3a3a, rx, WATER + 0.2, 13.4, 1.3, 0.5, 3.2, { shadow: false });
  kit.add(g, 'paint', 'box', 0x4b3b2a, rx, WATER + 0.44, 13.4, 1.1, 0.06, 0.25, { shadow: false });
  kit.add(g, 'paint', 'box', 0x4b3b2a, rx + 0.3, WATER + 0.5, 13.6, 0.05, 0.05, 2.4, { shadow: false, ry: 0.15 });
  kit.strut(g, 'paint', 0x3a3326, [rx, WATER + 0.4, 11.85], [rx, 0.8, 11.5], 0.035);

  // The buoy, its lamp a glow and no light.
  const by = X(122);
  kit.add(g, 'paint', 'cyl', 0x6a1c16, by, WATER + 0.4, 24, 1.1, 0.9, 1.1, { shadow: false });
  kit.add(g, 'paint', 'cone', 0x6a1c16, by, WATER + 1.3, 24, 0.7, 1.0, 0.7, { shadow: false });
  kit.add(g, 'glow', 'box', 0xff5040, by, WATER + 1.95, 24, 0.18, 0.18, 0.18, {}, 1.6);

  // Flotsam by the quay.
  for (const [x, z, r] of [
    [28, 12.6, 0.4],
    [63, 13.2, 1.2],
    [112, 12.4, 2.1],
    [146, 13.6, 0.7],
  ] as const) {
    kit.add(g, 'paint', 'box', 0x3e3426, X(x), WATER + 0.03, z, 1.6, 0.06, 0.22, { ry: r, shadow: false });
  }
}

/** Over the wall: a water tower on its legs, two far cranes, a chimney with a red light. */
function skyline(kit: DockKit, g: THREE.Object3D): void {
  const far = kit.m.far;
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): void => {
    kit.mesh(g, kit.unit, far, x, y, z, sx, sy, sz, { ry, shadow: false });
  };
  // The water tower.
  const tx = X(72);
  const tz = -44;
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    box(tx + a * 2, 9, tz + b * 2, 0.3, 18, 0.3);
  }
  for (const y of [6, 12]) {
    box(tx, y, tz - 2, 4.2, 0.2, 0.2);
    box(tx, y, tz + 2, 4.2, 0.2, 0.2);
  }
  kit.mesh(g, kit.geo('cyl20', 0x000000), far, tx, 21, tz, 6, 5, 6, { shadow: false });
  kit.mesh(g, kit.geo('cone', 0x000000), far, tx, 24.4, tz, 6.4, 1.8, 6.4, { shadow: false });
  // Two cranes on the far side of the yard behind, jibs out over the water.
  for (const [x, z, h, ry] of [
    [150, -62, 34, 0.4],
    [178, -70, 30, -0.3],
  ] as const) {
    box(X(x), h / 2, z, 1.2, h, 1.2);
    box(X(x) + 6 * Math.cos(ry), h + 0.5, z - 6 * Math.sin(ry), 26, 0.9, 0.9, ry);
    box(X(x), h + 3, z, 1.6, 6, 1.6);
    kit.add(g, 'glow', 'box', 0xff3020, X(x), h + 6.2, z, 0.5, 0.5, 0.5, {}, 1.4);
  }
  // A tall chimney and its warning lamp.
  box(X(32), 20, -58, 2.4, 40, 2.4);
  kit.add(g, 'glow', 'box', 0xff3020, X(32), 40.5, -58, 0.5, 0.5, 0.5, {}, 1.4);
}

/** High windows grey with the dawn, chains hanging from the trusses, empty pallets in the dark corner. */
function warehouse(kit: DockKit, g: THREE.Object3D): void {
  for (let x = 153; x < 179; x += 4.4) {
    for (const z of [-10.95, 10.95]) {
      kit.add(g, 'glow', 'box', 0x4a5868, X(x), 6.6, z, 2.6, 0.9, 0.04, {}, 0.35);
      kit.add(g, 'paint', 'box', 0x15171a, X(x), 6.6, z * 0.998, 0.06, 0.96, 0.06, { shadow: false });
    }
  }
  for (const [x, z, low] of [
    [156.5, -1.2, 3.2],
    [163, 0.8, 2.6],
    [167.4, -1.4, 3.6],
    [176.5, 7.6, 2.9],
  ] as const) {
    kit.add(g, 'metal', 'cyl6', C.iron, X(x), (7.6 + low) / 2, z, 0.04, 7.6 - low, 0.04, { shadow: false });
    kit.add(g, 'metal', 'box', C.iron, X(x), low - 0.1, z, 0.2, 0.2, 0.2, { shadow: false });
  }
  // Empty pallets stacked against the north wall.
  for (let k = 0; k < 7; k++) {
    const x = X(156) + (k % 2) * 0.06;
    kit.add(g, 'paint', 'box', C.pallet, x, 0.07 + k * 0.15, -9.6, 1.2, 0.12, 1.0, { shadow: false, ry: (k % 3) * 0.04 });
  }
}

/** A hand derrick at the pier's end, over a stack of fish boxes. */
function pierEnd(kit: DockKit, g: THREE.Object3D): void {
  const x = X(204.3);
  const z = -4.5;
  kit.add(g, 'metal', 'cyl6', C.crane, x, 2.2, z, 0.18, 4.4, 0.18, { shadow: false });
  kit.strut(g, 'metal', C.crane, [x, 0.6, z], [x - 3.2, 4.2, z + 1.6], 0.12);
  kit.add(g, 'metal', 'cyl', C.iron, x + 0.28, 1.1, z, 0.3, 0.3, 0.2, { rx: Math.PI / 2, shadow: false });
  kit.strut(g, 'metal', 0x2a2620, [x - 3.2, 4.2, z + 1.6], [x - 3.2, 1.6, z + 1.6], 0.025);
  kit.add(g, 'metal', 'box', C.iron, x - 3.2, 1.5, z + 1.6, 0.18, 0.18, 0.18, { shadow: false });
}

/** A cable spool on its edge, steel cable wound on a timber drum. */
export function spool(kit: DockKit, g: THREE.Object3D, f: Foot): void {
  const r = Math.min(f.h, f.w) / 2;
  for (const s of [-1, 1]) kit.add(g, 'paint', 'cyl', C.wood, f.cx + s * (f.l / 2 - 0.05), r, f.cz, 2 * r, 0.1, 2 * r, { rz: Math.PI / 2, shadow: true });
  kit.add(g, 'metal', 'cyl', 0x3a3d3f, f.cx, r, f.cz, 1.5 * r, f.l - 0.2, 1.5 * r, { rz: Math.PI / 2, shadow: false });
  kit.add(g, 'paint', 'cyl6', 0x24201a, f.cx, r, f.cz, 0.14, f.l + 0.06, 0.14, { rz: Math.PI / 2, shadow: false });
}

/** Old tyres stacked, a couple leaning on the pile. */
export function tyreStack(kit: DockKit, g: THREE.Object3D, f: Foot): void {
  const n = Math.max(1, Math.round(f.h / 0.26));
  // Each tyre a short drum; only the top one shows its hole.
  for (let k = 0; k < n; k++) {
    kit.add(g, 'paint', 'cyl', C.rubber, f.cx + Math.sin(k * 2.1) * 0.05, 0.13 + k * 0.26, f.cz + Math.cos(k * 1.7) * 0.05, f.w * 0.92, 0.24, f.w * 0.92, {
      shadow: k === n - 1,
    });
  }
  kit.add(g, 'paint', 'cyl', 0x050506, f.cx, 0.255 + (n - 1) * 0.26, f.cz, f.w * 0.5, 0.01, f.w * 0.5, { shadow: false });
  kit.add(g, 'paint', 'hoop', C.rubber, f.x1 + 0.12, 0.42, f.cz, f.w * 0.9, f.w * 0.9, 1.2, { rz: 0.3, ry: Math.PI / 2, shadow: false });
}
