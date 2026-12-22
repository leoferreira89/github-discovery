import * as THREE from 'three';
import { tagInteractable } from '../../interact-highlight';
import { roadPlane } from '../road';
import { DOCK_GATES, DOCK_SOLIDS, DOCK_SPOTS, dx, type DockGate } from './dock-layout';
import { type DockKit, groundGeo, tint } from './dock-kit';
import { bayNumber, C, foot, ladderGeo } from './dock-yard';
import { type FoamMask, type FoamSources, foamMask, markSurface, swellGrid } from '../wetness';

/**
 * Dock Seven's shell (spec 0043): the ground (wet slab, the road in, the warehouse floor, the pier's deck), the north
 * wall and what shows over it, the quay's edge and the water, the fences and the sliding gates, Warehouse Seven, the
 * pier on its piles, the markings, the puddles and the far shore. World coordinates.
 */

export interface Gate {
  leaf: THREE.Object3D;
  /** The leaf's centre (z) open and shut. */
  open: number;
  shut: number;
}

export interface Shell {
  ground: THREE.Mesh[];
  water: THREE.Mesh[];
  waterMat: THREE.MeshStandardMaterial;
  /** Its foam (spec 0056 W3): the hull's goes with the boat. */
  foam: FoamMask;
  gates: Gate[];
  puddles: THREE.InstancedMesh;
  /** Far points of light across the harbour. */
  shore: THREE.Points;
}

const WALL_H = 5;
const SHED_H = 8;
const RIDGE = 10.5;
const EAVE_Z = 11.9;
const PITCH = (RIDGE - (SHED_H - 0.05)) / EAVE_Z;
/** The warehouse roof's underside over a z. */
export const roofY = (z: number): number => RIDGE - Math.abs(z) * PITCH - 0.12;

export function buildShell(kit: DockKit, group: THREE.Group, wetMat: THREE.Material): Shell {
  const ground: THREE.Mesh[] = [];
  const X = dx;

  // ---------------------------------------------------------------- ground
  const slab = kit.mesh(group, kit.bag.track(groundGeo(X(-40), X(150), -30, 11, 16)), kit.m.slab, 0, 0, 0, 1, 1, 1, { shadow: false });
  ground.push(slab);
  const floor = kit.mesh(group, kit.bag.track(groundGeo(X(150), X(180.6), -11.6, 11.6, 16)), kit.m.slab, 0, 0.002, 0, 1, 1, 1, { shadow: false });
  ground.push(floor);
  // The road in, in Delancey's own wet asphalt, out through the outer gate to the gate road's end.
  kit.mesh(group, kit.bag.track(roadPlane(70, 7)), wetMat, X(-5), 0.004, 0, 1, 1, 1, { shadow: false });
  // The pier's deck (its top at y = 0), and the strip by the warehouse's corner.
  const deck = kit.mesh(group, kit.sizedBox(25, 0.35, 12.6, 4, null), kit.m.deck, X(193.1), -0.175, 0.7, 1, 1, 1, { shadow: false });
  ground.push(deck);
  kit.mesh(group, kit.sizedBox(3.4, 0.35, 0.6, 4, null), kit.m.deck, X(182.3), -0.175, 7.3, 1, 1, 1, { shadow: false });

  // ---------------------------------------------------------------- the north wall
  const wallLen = 190;
  const wallX = X(-40 + wallLen / 2);
  kit.mesh(group, kit.sizedBox(wallLen, WALL_H, 1, WALL_H, null), kit.m.brick, wallX, WALL_H / 2, -11.5);
  kit.add(group, 'paint', 'box', 0x5d5b55, wallX, WALL_H + 0.12, -11.5, wallLen + 0.2, 0.24, 1.25);
  for (let x = -36; x < 150; x += 12) {
    kit.mesh(group, kit.sizedBox(0.7, WALL_H, 0.14, WALL_H, null), kit.m.brick, X(x), WALL_H / 2, -10.93, 1, 1, 1, { shadow: false });
    kit.add(group, 'paint', 'box', 0x5d5b55, X(x), WALL_H - 0.2, -10.9, 0.8, 0.12, 0.2, { shadow: false });
  }
  barbedRun(kit, group, X(-40), X(150), WALL_H + 0.25, -11.5);
  // Lettering, posters, the Eye, life rings, a hose reel, the tally board.
  const face = -10.97;
  kit.decal(group, 'paint', 'dock7', 5.4, 1.8, X(5), 3.0, face, 0);
  kit.decal(group, 'paint', 'harbour', 12, 1.5, X(16), 4.05, face, 0);
  kit.decal(group, 'paint', 'dock7', 4.5, 1.5, X(122), 3.3, face, 0);
  kit.decal(group, 'paint', 'seven', 3, 3, X(143.5), 2.4, face, 0);
  kit.decal(group, 'paint', 'eye', 1.3, 1.0, X(58.6), 1.9, face, 0);
  kit.decal(group, 'paint', 'harbour', 10, 1.25, X(134), 4.2, face, 0);
  kit.decal(group, 'sign', 'sailings', 0.8, 1.2, X(39.5), 1.75, face + 0.01, 0.02);
  kit.decal(group, 'sign', 'union', 0.8, 1.2, X(40.5), 1.7, face + 0.01, -0.03);
  kit.decal(group, 'sign', 'union', 0.8, 1.2, X(124.8), 1.65, face + 0.01, 0.04);
  kit.decal(group, 'sign', 'smoking', 1.0, 0.5, X(113.5), 2.2, face + 0.01, 0);
  for (const x of [20.5, 55.6, 126.6]) lifeRing(kit, group, X(x), 1.7, face + 0.06, 0);
  hoseReel(kit, group, X(114.8), -10.75);
  {
    const board = new THREE.Group();
    group.add(board);
    const c = DOCK_SPOTS.chalkboard;
    kit.add(board, 'paint', 'box', 0x3a2c1e, c.x, 1.55, -10.95, 1.95, 1.4, 0.05);
    kit.decal(board, 'sign', 'chalk', 1.8, 1.3, c.x, 1.55, -10.92, 0);
    kit.add(board, 'paint', 'box', 0x3a2c1e, c.x, 0.86, -10.88, 1.9, 0.05, 0.12);
    kit.add(board, 'paint', 'box', 0xd8d8d0, c.x + 0.6, 0.9, -10.86, 0.08, 0.02, 0.02);
    tagInteractable('dockChalkboard', board);
  }

  // ---------------------------------------------------------------- behind the wall: roofs and a chimney, black
  const far = kit.m.far;
  const roofs: [number, number, number, number, number][] = [
    [-20, -26, 26, 9, 11],
    [18, -30, 34, 12, 14],
    [62, -24, 22, 8, 9],
    [92, -34, 30, 13, 16],
    [130, -27, 28, 10, 12],
    [170, -32, 40, 14, 15],
  ];
  for (const [x, z, l, h, d] of roofs) {
    kit.mesh(group, kit.unit, far, X(x), h / 2, z, l, h, d, { shadow: false });
    kit.mesh(group, kit.unit, far, X(x), h, z, l, d * 0.5, d * 0.5, { rx: Math.PI / 4, shadow: false });
  }
  kit.mesh(group, kit.geo('cyl', 0), far, X(84), 21, -38, 3.2, 42, 3.2, { shadow: false });
  kit.mesh(group, kit.geo('cyl', 0), far, X(84), 42.4, -38, 3.6, 0.8, 3.6, { shadow: false });
  kit.add(group, 'glow', 'ball', 0xff2a1a, X(84), 43.2, -38, 0.5, 0.5, 0.5, {}, 2.5);
  kit.mesh(group, kit.unit, far, X(40), 15, -44, 1.4, 30, 1.4, { shadow: false });
  kit.mesh(group, kit.unit, far, X(46), 29, -44, 16, 1.2, 1.2, { shadow: false });

  // ---------------------------------------------------------------- the quay's edge
  const quayLen = 220.6;
  kit.mesh(group, kit.sizedBox(quayLen, 2.7, 0.7, 2.7, null), kit.m.quay, X(-40 + quayLen / 2), -2.2 + 1.35, 11.35, 1, 1, 1, { shadow: false });
  kit.add(group, 'metal', 'box', 0x2b2c2d, X(-40 + quayLen / 2), 0.5, 11.02, quayLen, 0.05, 0.06, { shadow: false });
  // Bollards every 8 m, a chain sagging between them, gulls on three.
  const chainProto = kit.rope(new THREE.Group(), [0, 0.86, 0], [8, 0.86, 0], 0.16, 0.028, C.iron, 'metal');
  let n = 0;
  for (let x = -6; x <= 146; x += 8) {
    bollard(kit, group, X(x), 11.35, 0.5);
    if (x + 8 <= 146) kit.mesh(group, chainProto.geometry, kit.m.metal, X(x), 0, 11.35, 1, 1, 1, { shadow: false });
    if (n % 6 === 2) gull(kit, group, X(x), 0.5 + 0.55, 11.35, n);
    n++;
  }
  // Ladders down to the water, iron hoops over the kerb; old tyres for fenders.
  for (const x of [41, 119]) {
    kit.mesh(group, ladderGeo(kit, 3.0, C.iron), kit.m.metal, X(x), -2.5, 11.74, 1, 1, 1, { shadow: false });
    for (const s of [-1, 1]) kit.strut(group, 'metal', C.iron, [X(x) + s * 0.22, 0.5, 11.72], [X(x) + s * 0.22, 1.35, 11.45], 0.05);
    kit.strut(group, 'metal', C.iron, [X(x) - 0.22, 1.35, 11.45], [X(x) + 0.22, 1.35, 11.45], 0.05);
  }
  for (let x = 4; x < 178; x += 11) {
    kit.add(group, 'paint', 'ring', C.rubber, X(x), -0.45, 11.82, 0.95, 0.95, 2.4, { shadow: false });
    kit.rope(group, [X(x), 0.5, 11.6], [X(x), 0.0, 11.8], 0.02, 0.025, C.sack);
  }
  // The tide board, on the face, its post over the kerb.
  kit.decal(group, 'sign', 'tide', 0.32, 3.2, X(22), -0.6, 11.715, 0);
  kit.add(group, 'metal', 'box', C.iron, X(22), 1.0, 11.4, 0.08, 1.0, 0.08, { shadow: false });

  // ---------------------------------------------------------------- water
  const waterMat = kit.bag.track(
    new THREE.MeshStandardMaterial({
      color: 0x060b12,
      roughness: 0.1,
      metalness: 0.88,
      envMap: kit.envMap,
      envMapIntensity: 1.1,
      normalMap: kit.t.water,
      normalScale: new THREE.Vector2(0.35, 0.35),
    }),
  );
  // It moves (spec 0056 W2, W3): two flows, a slow swell by the quay and the pier (the mesh cut fine there, every 2.5 m),
  // foam at the quay's edge, round the piles and at the hull's waterline (wetness.ts).
  const swell = { x0: X(-40), x1: X(240), z0: -14, z1: 24 }; // the swell near the quay only (budget: dock.spec 70k tris a zone)
  const foam = foamMask(waterFoam());
  kit.bag.track(foam.texture);
  markSurface(waterMat, { wet: 'water', ripple: 0.35, swell: new THREE.Vector4(swell.x0, swell.z0, swell.x1, swell.z1), foam });
  const water: THREE.Mesh[] = [];
  for (const [x0, x1, z0, z1] of [
    [X(-40), X(300), 11.7, 160],
    [X(180.6), X(300), -60, 11.7],
  ] as const) {
    const m = kit.mesh(group, kit.bag.track(swellGrid(x0, x1, z0, z1, swell, 2.5, 4, [X(180.6)])), waterMat, 0, -1.2, 0, 1, 1, 1, { shadow: false });
    m.castShadow = false;
    water.push(m);
  }

  // ---------------------------------------------------------------- fences and the fixed gate
  for (const s of DOCK_SOLIDS) {
    if (s.kind !== 'fence') continue;
    fenceRun(kit, group, X((s.x0 + s.x1) / 2), s.z0, s.z1, s.h);
  }
  // The outer gate, shut and padlocked, its sign both ways.
  {
    const x = X(-1);
    for (const z of [-2.2, 2.2]) kit.add(group, 'metal', 'cyl', C.iron, x, 1.6, z, 0.16, 3.2, 0.16);
    kit.add(group, 'metal', 'rod', C.iron, x, 2.85, 0, 0.06, 0.06, 4.3, { shadow: false });
    kit.add(group, 'metal', 'rod', C.iron, x, 0.15, 0, 0.06, 0.06, 4.3, { shadow: false });
    kit.strut(group, 'metal', C.iron, [x, 0.2, -2.1], [x, 2.8, -0.05], 0.05);
    kit.strut(group, 'metal', C.iron, [x, 0.2, 2.1], [x, 2.8, 0.05], 0.05);
    kit.add(group, 'metal', 'cyl', C.iron, x + 0.05, 0.5, 0.3, 0.05, 1.0, 0.05, { shadow: false });
    kit.add(group, 'metal', 'box', 0x3a3a3a, x, 1.2, 0, 0.12, 0.16, 0.1, { shadow: false });
    kit.rope(group, [x + 0.06, 1.35, -0.2], [x + 0.06, 1.35, 0.2], 0.08, 0.02, 0x2a2a2a, 'metal');
    kit.decal(group, 'sign', 'wharf', 1.4, 0.7, x + 0.06, 1.9, 4.2, Math.PI / 2);
    kit.decal(group, 'sign', 'wharf', 1.4, 0.7, x - 0.06, 1.9, -4.2, -Math.PI / 2);
  }
  // Signs on the inner fence (facing him as he comes) and the lanes' fence.
  kit.decal(group, 'sign', 'wharf', 1.4, 0.7, X(29.74), 1.9, -5.2, -Math.PI / 2);
  kit.decal(group, 'sign', 'eyeSign', 0.7, 0.7, X(29.74), 1.6, 5.4, -Math.PI / 2);
  kit.decal(group, 'sign', 'smoking', 1.0, 0.5, X(109.44), 1.9, 2.5, -Math.PI / 2);

  // ---------------------------------------------------------------- the sliding gates
  const gates = DOCK_GATES.map((g, i) => gateLeaf(kit, group, g, i));

  // ---------------------------------------------------------------- Warehouse Seven
  warehouse(kit, group);

  // ---------------------------------------------------------------- the pier
  pier(kit, group);

  // ---------------------------------------------------------------- markings
  markings(kit, group);

  // ---------------------------------------------------------------- puddles
  const puddles = puddleField(kit);
  group.add(puddles);

  // ---------------------------------------------------------------- the far shore
  const shore = farShore(kit, group);

  return { ground, water, waterMat, foam, gates, puddles, shore };
}

// ---------------------------------------------------------------- pieces

/** Two crossed planes of barbed coil along x at height y (on brackets every 3 m). */
function barbedRun(kit: DockKit, group: THREE.Object3D, x0: number, x1: number, y: number, z: number): void {
  const step = 24;
  for (let x = x0; x < x1; x += step) {
    const len = Math.min(step, x1 - x);
    const geo = wireGeo(kit, len);
    for (const tilt of [-0.5, 0.5]) kit.mesh(group, geo, kit.m.wire, x + len / 2, y + 0.18, z, 1, 1, 1, { rx: tilt, shadow: false });
  }
  for (let x = x0 + 1.5; x < x1; x += 3) kit.add(group, 'metal', 'box', C.iron, x, y + 0.05, z, 0.04, 0.5, 0.04, { shadow: false });
}

/** Barbed coil, `len` long and 0.6 high, along its x; the texture is 1.2 m a repeat. */
function wireGeo(kit: DockKit, len: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(len, 0.6);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * len) / 1.2);
  return kit.bag.track(g);
}

/** A chain-link fence along z at x: posts, rails, outriggers and barbed coil on top. */
function fenceRun(kit: DockKit, group: THREE.Object3D, x: number, z0: number, z1: number, h: number): void {
  const len = z1 - z0;
  const cz = (z0 + z1) / 2;
  kit.mesh(group, kit.sizedPlane(len, h - 0.1, 0.5), kit.m.link, x, (h - 0.1) / 2 + 0.05, cz, 1, 1, 1, { ry: Math.PI / 2, shadow: false });
  kit.add(group, 'metal', 'rod', C.steel, x, h - 0.05, cz, 0.05, 0.05, len, { shadow: false });
  kit.add(group, 'metal', 'rod', C.steel, x, 0.12, cz, 0.04, 0.04, len, { shadow: false });
  const posts = Math.max(2, Math.round(len / 2.5) + 1);
  for (let i = 0; i < posts; i++) {
    const z = z0 + (len * i) / (posts - 1);
    const end = i === 0 || i === posts - 1;
    kit.add(group, 'metal', 'cyl', C.steel, x, h / 2, z, end ? 0.12 : 0.07, h, end ? 0.12 : 0.07);
    kit.add(group, 'metal', 'box', C.iron, x, h + 0.15, z, 0.04, 0.4, 0.04, { rx: 0, rz: 0.5, shadow: false });
  }
  for (let z = z0; z < z1; z += 24) {
    const l = Math.min(24, z1 - z);
    const geo = wireGeo(kit, l);
    kit.mesh(group, geo, kit.m.wire, x - 0.12, h + 0.3, z + l / 2, 1, 0.8, 1, { ry: Math.PI / 2, shadow: false });
  }
}

/** A gate's sliding leaf (a chain-link frame, or the warehouse's corrugated door), its rail; open and shut z. */
function gateLeaf(kit: DockKit, group: THREE.Object3D, g: DockGate, i: number): Gate {
  // Which side of the wall line the leaf runs on, and which way it slides open.
  const OFFSET = [-0.35, -0.15, 0.15, -0.16, 0.72];
  const SLIDE = [1, -1, 1, 1, -1];
  const width = g.z1 - g.z0 + 0.2;
  const x = g.x + (OFFSET[i] ?? -0.2);
  const shut = (g.z0 + g.z1) / 2;
  const open = shut + (SLIDE[i] ?? 1) * (width - 0.15);
  const leaf = new THREE.Group();
  leaf.position.set(x, 0, shut);
  group.add(leaf);
  const h = g.height - 0.08;
  if (g.kind === 'fence') {
    kit.mesh(leaf, kit.sizedPlane(width - 0.1, h - 0.25, 0.5), kit.m.link, 0, h / 2 + 0.1, 0, 1, 1, 1, { ry: Math.PI / 2, shadow: false });
    for (const y of [0.12, h - 0.02]) kit.add(leaf, 'metal', 'rod', C.steel, 0, y, 0, 0.06, 0.06, width, { shadow: false });
    for (const s of [-1, 1]) {
      kit.add(leaf, 'metal', 'cyl', C.steel, 0, h / 2 + 0.06, s * (width / 2), 0.07, h, 0.07, { shadow: false });
      kit.add(leaf, 'paint', 'cyl', C.rubber, 0, 0.07, s * (width / 2 - 0.3), 0.14, 0.05, 0.14, { rz: Math.PI / 2, shadow: false });
    }
    kit.strut(leaf, 'metal', C.steel, [0, 0.15, -width / 2 + 0.05], [0, h - 0.05, width / 2 - 0.05], 0.04, 0.04, 'rod');
    if (i === 0) kit.decal(leaf, 'sign', 'eyeSign', 0.5, 0.5, -0.05, 1.7, 0.6, -Math.PI / 2);
  } else {
    const colour = i === 3 ? 0x5a2e22 : 0x3a3f3c;
    kit.mesh(leaf, kit.sizedBox(0.07, h, width, 2.6, colour), kit.m.corr, 0, h / 2 + 0.02, 0, 1, 1, 1, { shadow: true });
    for (const s of [-1, 1]) kit.add(leaf, 'metal', 'box', C.iron, 0, h / 2 + 0.02, s * (width / 2 - 0.04), 0.1, h, 0.08, { shadow: false });
    for (const y of [0.06, h / 2, h - 0.04]) kit.add(leaf, 'metal', 'box', C.iron, 0, y, 0, 0.1, 0.08, width, { shadow: false });
    kit.add(leaf, 'metal', 'box', C.steel, 0, h * 0.45, (SLIDE[i] ?? 1) * -(width / 2 - 0.25), 0.14, 0.4, 0.06, { shadow: false });
    if (i === 3) kit.decal(leaf, 'sign', 'smoking', 0.9, 0.45, -0.045, 2.3, 0, -Math.PI / 2);
  }
  // The rail it runs on (fixed).
  const railZ = (shut + open) / 2;
  const railLen = Math.abs(open - shut) + width;
  if (g.kind === 'door') kit.add(group, 'metal', 'box', C.iron, x, g.height + 0.1, railZ, 0.12, 0.14, railLen, { shadow: false });
  else kit.add(group, 'metal', 'box', C.steel, x, 0.006, railZ, 0.08, 0.012, railLen, { shadow: false });
  return { leaf, open, shut };
}

function bollard(kit: DockKit, group: THREE.Object3D, x: number, z: number, y: number): void {
  kit.add(group, 'metal', 'cyl', C.iron, x, y + 0.22, z, 0.36, 0.44, 0.36);
  kit.add(group, 'metal', 'cyl', C.iron, x, y + 0.47, z, 0.5, 0.08, 0.5, { shadow: false });
  kit.add(group, 'metal', 'cyl', C.iron, x, y + 0.03, z, 0.55, 0.06, 0.55, { shadow: false });
}

/** A gull standing, white-grey with dark wings, turned by its index. */
function gull(kit: DockKit, group: THREE.Object3D, x: number, y: number, z: number, n: number): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = n * 1.3;
  group.add(g);
  kit.add(g, 'paint', 'ball', 0x9a9a94, 0, 0.12, 0, 0.34, 0.17, 0.15, { shadow: false });
  kit.add(g, 'paint', 'ball', 0x3a3c3e, -0.02, 0.15, 0, 0.3, 0.1, 0.17, { shadow: false });
  kit.add(g, 'paint', 'ball', 0xa8a8a2, 0.16, 0.24, 0, 0.11, 0.1, 0.1, { shadow: false });
  kit.add(g, 'paint', 'cone', 0x8a7020, 0.25, 0.23, 0, 0.03, 0.08, 0.03, { rz: -Math.PI / 2, shadow: false });
  kit.add(g, 'paint', 'box', 0x2a2c2e, -0.2, 0.13, 0, 0.12, 0.02, 0.08, { shadow: false });
  for (const s of [-1, 1]) kit.add(g, 'paint', 'box', 0x8a7020, 0.02, 0.03, s * 0.03, 0.01, 0.07, 0.01, { shadow: false });
}

/** A life ring on a hook, its four red bands. */
function lifeRing(kit: DockKit, group: THREE.Object3D, x: number, y: number, z: number, ry: number): void {
  kit.add(group, 'paint', 'ring', 0xc8c0a8, x, y, z, 0.7, 0.7, 0.9, { ry, shadow: false });
  const ax = Math.cos(ry);
  const az = -Math.sin(ry);
  for (const a of [0.8, 2.37, 3.93, 5.5]) {
    const u = Math.cos(a) * 0.35;
    kit.add(group, 'paint', 'box', C.red, x + u * ax, y + Math.sin(a) * 0.35, z + u * az, 0.12, 0.12, 0.12, { ry, rz: a, shadow: false });
  }
  kit.add(group, 'metal', 'box', C.iron, x - Math.sin(ry) * 0.03, y + 0.4, z - Math.cos(ry) * 0.03, 0.05, 0.12, 0.08, { ry, shadow: false });
}

function hoseReel(kit: DockKit, group: THREE.Object3D, x: number, z: number): void {
  kit.add(group, 'metal', 'cyl', C.red, x, 1.25, z, 0.9, 0.08, 0.9, { rx: Math.PI / 2, shadow: false });
  for (let k = 0; k < 4; k++) kit.add(group, 'paint', 'ring', 0x3a1a14, x, 1.25, z + 0.06 + k * 0.05, 0.78 - k * 0.07, 0.78 - k * 0.07, 0.6, { shadow: false });
  kit.add(group, 'metal', 'box', C.iron, x, 1.25, z - 0.12, 0.1, 0.1, 0.2, { shadow: false });
  kit.add(group, 'metal', 'cone', C.chrome, x + 0.42, 0.9, z + 0.12, 0.06, 0.25, 0.06, { shadow: false });
}

/** Warehouse Seven: corrugated walls on a brick plinth, the gables, a pitched roof on trusses, skylights, lettering. */
function warehouse(kit: DockKit, group: THREE.Object3D): void {
  const X = dx;
  const wallColour = 0x484c4b;
  const plinth = 1.2;
  for (const s of DOCK_SOLIDS) {
    if (s.kind !== 'shed') continue;
    const f = foot(s);
    const alongX = f.l > f.w;
    const thick = alongX ? f.w : f.l;
    const len = alongX ? f.l : f.w;
    const ry = alongX ? 0 : Math.PI / 2;
    kit.mesh(group, kit.sizedBox(len, plinth, thick + 0.06, 5, null), kit.m.brick, f.cx, plinth / 2, f.cz, 1, 1, 1, { ry });
    kit.mesh(group, kit.sizedBox(len, SHED_H - plinth, thick, 2.6, wallColour, kit.rnd()), kit.m.corr, f.cx, plinth + (SHED_H - plinth) / 2, f.cz, 1, 1, 1, { ry });
  }
  // Over the doors: the walls carry on above them.
  for (const g of DOCK_GATES) {
    if (g.kind !== 'door') continue;
    const len = g.z1 - g.z0;
    const h = SHED_H - g.height;
    kit.mesh(group, kit.sizedBox(len, h, 0.6, 2.6, wallColour), kit.m.corr, g.x + 0.3, g.height + h / 2, (g.z0 + g.z1) / 2, 1, 1, 1, { ry: Math.PI / 2 });
    kit.add(group, 'metal', 'box', C.iron, g.x + 0.3, g.height + 0.05, (g.z0 + g.z1) / 2, 0.7, 0.1, len + 0.1, { shadow: false });
  }
  const x0 = X(150);
  const x1 = X(180.6);
  const cx = (x0 + x1) / 2;
  const L = x1 - x0 + 0.8;
  // Gables.
  for (const gx of [x0, x1 - 0.6]) {
    const shape = new THREE.Shape([new THREE.Vector2(-11.6, SHED_H), new THREE.Vector2(11.6, SHED_H), new THREE.Vector2(0, RIDGE + 0.02)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false });
    geo.rotateY(Math.PI / 2).translate(gx, 0, 0);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.6, uv.getY(i) / 2.6);
    kit.mesh(group, kit.bag.track(tint(geo, wallColour)), kit.m.corr, 0, 0, 0, 1, 1, 1, { shadow: true });
  }
  // Roof: two slopes of corrugated iron, a ridge cap, skylights through it.
  const slope = Math.hypot(EAVE_Z, RIDGE - SHED_H + 0.05);
  const tilt = Math.atan2(RIDGE - SHED_H + 0.05, EAVE_Z);
  for (const s of [-1, 1]) {
    const cz = (s * EAVE_Z) / 2;
    const cy = (RIDGE + SHED_H - 0.05) / 2 + 0.05;
    kit.mesh(group, kit.sizedBox(L, 0.1, slope, 2.6, 0x3e403f), kit.m.corr, cx, cy, cz, 1, 1, 1, { rx: s * tilt, shadow: true });
    for (const sx of [156, 163, 170, 177]) {
      kit.add(group, 'metal', 'box', 0x0c1216, X(sx), cy, cz, 2.2, 0.26, 3.2, { rx: s * tilt, shadow: false });
      kit.add(group, 'metal', 'box', C.iron, X(sx), cy, cz, 2.36, 0.28, 0.08, { rx: s * tilt, shadow: false });
    }
  }
  kit.add(group, 'metal', 'box', 0x2a2c2d, cx, RIDGE + 0.06, 0, L, 0.12, 0.5, { shadow: false });
  // Trusses every 5 m, purlins, the hoist rail and its chains.
  for (let x = 155; x < 180; x += 5) {
    const tx = X(x);
    kit.add(group, 'metal', 'box', C.iron, tx, 7.9, 0, 0.12, 0.18, 23);
    for (const s of [-1, 1]) {
      kit.strut(group, 'metal', C.iron, [tx, 7.95, s * 11.3], [tx, RIDGE - 0.15, 0], 0.12, 0.16);
      kit.strut(group, 'metal', C.iron, [tx, 7.95, s * 5.6], [tx, roofY(2.8), s * 2.8], 0.07);
      kit.strut(group, 'metal', C.iron, [tx, 7.95, s * 5.6], [tx, roofY(8.2), s * 8.2], 0.07);
    }
    kit.add(group, 'metal', 'box', C.iron, tx, (7.9 + RIDGE - 0.15) / 2, 0, 0.1, RIDGE - 0.15 - 7.9, 0.1, { shadow: false });
  }
  for (const z of [-9, -6, -3, 3, 6, 9]) kit.add(group, 'metal', 'box', C.iron, cx, roofY(z) - 0.06, z, L - 0.8, 0.1, 0.08, { shadow: false });
  kit.add(group, 'metal', 'box', 0x3a3631, X(165), 7.55, -0.5, 29, 0.25, 0.14, { shadow: false });
  for (let x = 155; x < 180; x += 5) kit.add(group, 'metal', 'box', C.iron, X(x), 7.72, -0.5, 0.05, 0.3, 0.05, { shadow: false });
  for (const [x, low] of [
    [171.5, 3.4],
    [158, 4.6],
  ] as const) {
    kit.add(group, 'paint', 'box', C.yellow, X(x), 7.25, -0.5, 0.5, 0.35, 0.4, { shadow: false });
    kit.add(group, 'metal', 'cyl6', 0x222222, X(x) - 0.1, (7.1 + low) / 2, -0.5, 0.04, 7.1 - low, 0.04, { shadow: false });
    kit.add(group, 'metal', 'cyl6', 0x222222, X(x) + 0.1, (7.1 + low + 1) / 2, -0.5, 0.04, 7.1 - low - 1, 0.04, { shadow: false });
    kit.add(group, 'metal', 'ring', C.iron, X(x) - 0.1, low - 0.15, -0.5, 0.3, 0.3, 0.6, { shadow: false });
  }
  // Lettering on the west face, the stopped clock by the door, a life ring by the east door.
  const wf = x0 - 0.04;
  kit.decal(group, 'paint', 'warehouse', 11, 1.4, wf, 6.3, 0, -Math.PI / 2);
  kit.decal(group, 'paint', 'seven', 3.2, 3.2, wf, 3.0, -6.6, -Math.PI / 2);
  kit.decal(group, 'paint', 'seven', 2.4, 2.4, x1 + 0.04, 5.6, -4, Math.PI / 2);
  {
    const z = 2.4;
    const y = 5.35;
    kit.add(group, 'metal', 'cyl20', 0x1e2f27, wf - 0.04, y, z, 0.95, 0.1, 0.95, { rz: Math.PI / 2, shadow: false });
    kit.decal(group, 'sign', 'clock', 0.8, 0.8, wf - 0.1, y, z, -Math.PI / 2);
    kit.add(group, 'metal', 'box', C.iron, wf - 0.03, y + 0.55, z, 0.08, 0.3, 0.08, { shadow: false });
  }
  kit.decal(group, 'sign', 'smoking', 1.0, 0.5, wf - 0.01, 2.2, -3.0, -Math.PI / 2);
  lifeRing(kit, group, x1 + 0.08, 1.6, -2.2, Math.PI / 2);
  // Inside: painted aisles on the floor, the foreman's desk on the south wall.
  const yellow = 0x8a7020;
  for (const z of [-2.9, 1.9]) kit.add(group, 'paint', 'box', yellow, X(165), 0.006, z, 27, 0.008, 0.12, { shadow: false });
  for (const x of [151.4, 178.6]) kit.add(group, 'paint', 'box', yellow, X(x), 0.006, -0.5, 0.12, 0.008, 4.9, { shadow: false });
  for (let k = 0; k < 5; k++) kit.add(group, 'paint', 'box', yellow, X(177.2 + (k % 2) * 0.1), 0.006, 3.4 + k * 0.6, 1.4, 0.008, 0.12, { ry: 0.7, shadow: false });
  {
    const dx0 = X(165);
    const wz = 11 - 0.22;
    kit.add(group, 'paint', 'box', C.wood, dx0, 1.12, wz, 1.4, 0.05, 0.42, { rx: 0.18 });
    for (const s of [-1, 1]) kit.add(group, 'paint', 'box', 0x3a2e22, dx0 + s * 0.6, 0.85, 11 - 0.12, 0.05, 0.5, 0.2, { shadow: false });
    kit.add(group, 'paint', 'box', 0xd2c8ae, dx0 - 0.15, 1.15, wz, 0.5, 0.01, 0.32, { rx: 0.18, ry: 0.1, shadow: false });
    kit.add(group, 'paint', 'box', 0xd2c8ae, dx0 + 0.3, 1.16, wz + 0.02, 0.3, 0.01, 0.25, { rx: 0.18, ry: -0.2, shadow: false });
    kit.add(group, 'metal', 'cyl6', C.iron, dx0 + 0.55, 1.35, wz + 0.1, 0.02, 0.45, 0.02, { shadow: false });
    kit.add(group, 'paint', 'cone', 0x1f2a22, dx0 + 0.45, 1.6, wz, 0.22, 0.16, 0.22, { shadow: false });
    kit.add(group, 'glow', 'disc', C.warm, dx0 + 0.45, 1.52, wz, 0.18, 0.18, 1, { rx: Math.PI / 2 }, 1.4);
    kit.add(group, 'glow', 'disc', 0x6a4a28, dx0 + 0.4, 1.165, wz - 0.03, 0.5, 0.35, 1, { rx: -Math.PI / 2 + 0.18 }, 0.9);
    kit.decal(group, 'sign', 'sailings', 0.55, 0.82, dx0 - 0.3, 1.9, 10.97, Math.PI);
  }
}

/** The pier: piles going into the water, beams under the deck, a timber kerb, bitts, rope, a net heap. */
function pier(kit: DockKit, group: THREE.Object3D): void {
  const X = dx;
  const pile = 0x2a241e;
  for (let x = 181.6; x < 205.5; x += 3) {
    for (const z of [-5.35, 0.8, 6.75]) kit.add(group, 'paint', 'cyl', pile, X(x), -2.0, z, 0.36, 3.9, 0.36);
    kit.add(group, 'paint', 'box', pile, X(x), -0.5, 0.7, 0.28, 0.3, 12.6, { shadow: false });
  }
  for (let x = 181.6; x < 202.5; x += 3) {
    kit.strut(group, 'paint', pile, [X(x), -0.5, -5.45], [X(x + 3), -1.9, -5.45], 0.12, 0.05);
  }
  kit.add(group, 'paint', 'box', pile, X(193.1), -0.45, -5.5, 25, 0.25, 0.14, { shadow: false });
  // The timber kerb on the open edges.
  kit.add(group, 'paint', 'box', 0x3a3026, X(193.1), 0.1, -5.45, 25, 0.2, 0.22);
  kit.add(group, 'paint', 'box', 0x3a3026, X(205.45), 0.1, 1.0, 0.22, 0.2, 12);
  // Bitts on the edges, rope coiled by them.
  for (const [x, z] of [
    [184, -5.3],
    [195, -5.3],
    [182.3, 7.3],
    [205.3, 6.4],
  ] as const) {
    for (const s of [-1, 1]) kit.add(group, 'metal', 'cyl', C.iron, X(x) + s * 0.22, 0.32, z, 0.26, 0.5, 0.26);
    kit.add(group, 'metal', 'box', C.iron, X(x), 0.03, z, 0.8, 0.06, 0.34, { shadow: false });
    kit.add(group, 'metal', 'rod', C.iron, X(x), 0.45, z, 0.08, 0.08, 0.4, { ry: Math.PI / 2, shadow: false });
  }
  for (const [x, z] of [
    [185.0, -5.3],
    [196.0, -5.3],
    [205.3, 4.5],
  ] as const) {
    for (let k = 0; k < 4; k++) kit.add(group, 'paint', 'ring', 0x6a5a40, X(x), 0.03 + k * 0.045, z, 0.6 - k * 0.04, 0.6 - k * 0.04, 0.7, { rx: Math.PI / 2, shadow: false });
  }
  kit.add(group, 'paint', 'ball', 0x2b2f2e, X(205.3), 0.12, 1.6, 0.55, 0.3, 0.55, { shadow: false });
  kit.add(group, 'paint', 'ball', 0x2b2f2e, X(203.5), 0.1, -5.35, 0.7, 0.22, 0.45, { shadow: false });
}

/** Lines, bay numbers, rails and tyre marks on the ground. */
function markings(kit: DockKit, group: THREE.Object3D): void {
  const X = dx;
  const yellow = 0x8a7020;
  const paintLine = (x0: number, x1: number, z: number, w = 0.12, colour = yellow): void => {
    kit.add(group, 'paint', 'box', colour, X((x0 + x1) / 2), 0.005, z, x1 - x0, 0.008, w, { shadow: false });
  };
  // The quay's safety line, all along.
  paintLine(0.5, 150, 10.3, 0.16);
  // Car park bays against the wall, numbered.
  for (let k = 0; k <= 8; k++) kit.add(group, 'paint', 'box', 0x9a9890, X(32 + k * 3.6), 0.005, -8.6, 0.1, 0.008, 4.4, { shadow: false });
  for (let k = 0; k < 8; k++) if (k !== 3) bayNumber(kit, group, (k % 7) + 1, X(33.8 + k * 3.6), -10.1, Math.PI);
  paintLine(32, 64.8, -6.4, 0.1);
  // The lanes' mouths and the apron: numbers, arrows.
  bayNumber(kit, group, 3, X(68.5), 8.5, Math.PI / 2);
  bayNumber(kit, group, 5, X(92), -8, -Math.PI / 2);
  for (const [x, n] of [
    [114, 1],
    [126, 2],
    [138, 3],
  ] as const) {
    bayNumber(kit, group, n, X(x), 6.2, Math.PI);
  }
  for (const x of [70, 86, 133]) kit.mesh(group, kit.atlasPlane('paint', 'arrow'), kit.m.decal, X(x), 0.012, x === 133 ? 0 : 8.2, 0.8, 1.0, 1, { rx: -Math.PI / 2, rz: -Math.PI / 2, shadow: false });
  // The crane's rails, flush in the apron: a pair under each line of legs.
  for (const z of [-9, 9]) {
    for (const o of [-0.25, 0.25]) {
      kit.add(group, 'metal', 'box', 0x6a6e70, X(130), 0.008, z + o, 39.6, 0.016, 0.07, { shadow: false });
      kit.add(group, 'paint', 'box', 0x121212, X(130), 0.004, z + o, 39.6, 0.008, 0.2, { shadow: false });
    }
  }
  // Tyre marks in the car park and through the gate road.
  for (const [x, z, r] of [
    [33, 1.5, 0.1],
    [38, -2.5, -0.3],
    [47, 1.0, 0.25],
    [52, 4.5, -0.15],
    [60, 2.2, 0.5],
    [24, 0.5, 0.05],
  ] as const) {
    kit.mesh(group, kit.atlasPlane('paint', 'tyres'), kit.m.decal, X(x), 0.01, z, 6, 2, 1, { rx: -Math.PI / 2, rz: r, shadow: false });
  }
}

/**
 * What stands in the water, for its foam (spec 0056 W3): the quay's edge and the warehouse's east wall, the pier's
 * piles, and the boat's waterline as she lies moored (port side on the pier at z 7.05, 6 m of beam, x 184 to 216.5).
 */
function waterFoam(): FoamSources {
  const X = dx;
  const piles: [number, number, number][] = [];
  for (let x = 181.6; x < 205.5; x += 3) for (const z of [-5.35, 0.8, 6.75]) piles.push([X(x), z, 0.18]);
  return {
    rect: { x0: X(-40), z0: -14, x1: X(240), z1: 34 },
    edges: [
      [X(-40), 11.7, X(180.6), 11.7],
      [X(180.6), -14, X(180.6), 11.7],
    ],
    piles,
    hull: [
      [X(184), 7.05],
      [X(209), 7.05],
      [X(214), 8.4],
      [X(216.5), 10.05],
      [X(214), 11.7],
      [X(209), 13.05],
      [X(184), 13.05],
      [X(183.4), 10.05],
    ],
  };
}

/** Puddles on the quay and the pier (the road's technique: dark, glassy, the env map in them). */
function puddleField(kit: DockKit): THREE.InstancedMesh {
  const mat = kit.bag.track(
    markSurface(
      new THREE.MeshStandardMaterial({
        color: 0x07090d,
        roughness: 0.03,
        metalness: 0,
        envMap: kit.envMap,
        envMapIntensity: 1.4,
        alphaMap: kit.t.puddle,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      { wet: 'puddle' },
    ),
  );
  const geo = kit.bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const spots: [number, number, number, number, number][] = [];
  const solids = DOCK_SOLIDS.filter((s) => s.kind !== 'edge' && s.kind !== 'quay').map(foot);
  const clear = (x: number, z: number, r: number): boolean => solids.every((f) => x < f.x0 - r || x > f.x1 + r || z < f.z0 - r || z > f.z1 + r);
  let tries = 0;
  while (spots.length < 64 && tries++ < 2000) {
    const onPier = spots.length >= 54;
    const x = onPier ? dx(kit.range(181.5, 204)) : dx(kit.range(0.5, 149));
    const z = onPier ? kit.range(-4.5, 6.4) : kit.range(-10.4, 10.2);
    const len = kit.range(1.0, onPier ? 2.2 : 4.2);
    const wid = kit.range(0.5, 1.6);
    if (!clear(x, z, Math.max(len, wid) * 0.5)) continue;
    spots.push([x, z, len, wid, kit.rnd() * Math.PI]);
  }
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([x, z, len, wid, turn], i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.008, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(len, 1, wid))));
  mesh.receiveShadow = true;
  return mesh;
}

/** The far shore's lights (one draw: points past the fog) and two black ships riding at anchor. */
function farShore(kit: DockKit, group: THREE.Object3D): THREE.Points {
  const pos: number[] = [];
  const col: number[] = [];
  const add = (x: number, y: number, z: number, c: number, k: number): void => {
    const colour = new THREE.Color(c).multiplyScalar(k);
    pos.push(x, y, z);
    col.push(colour.r, colour.g, colour.b);
  };
  for (let x = -60; x < 330; x += kit.range(2, 7)) {
    const warm = kit.rnd() < 0.8;
    add(dx(x), kit.range(0.3, 3) + (kit.rnd() < 0.15 ? kit.range(4, 12) : 0), kit.range(150, 158), warm ? 0xffb469 : 0xcfe0ff, kit.range(0.5, 1.2));
  }
  for (const [x, z, l] of [
    [60, 112, 46],
    [235, 128, 38],
  ] as const) {
    const X = dx(x);
    kit.mesh(group, kit.unit, kit.m.far, X, 1.0, z, l, 3.4, 7, { shadow: false });
    kit.mesh(group, kit.unit, kit.m.far, X - l * 0.3, 4.2, z, l * 0.18, 3.4, 5, { shadow: false });
    kit.mesh(group, kit.unit, kit.m.far, X - l * 0.33, 7.4, z, 1.6, 3.0, 1.6, { shadow: false });
    for (const u of [-0.05, 0.3]) kit.mesh(group, kit.unit, kit.m.far, X + l * u, 7, z, 0.3, 12, 0.3, { shadow: false });
    add(X + l * 0.3, 13.2, z, 0xfff0d0, 1.4);
    add(X - l * 0.45, 3.5, z - 3.6, 0xfff0d0, 0.9);
    add(X - l * 0.25, 4.4, z - 2.6, 0xffb469, 0.7);
  }
  const geo = kit.bag.track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = kit.bag.track(
    new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, map: kit.t.glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  group.add(points);
  return points;
}
