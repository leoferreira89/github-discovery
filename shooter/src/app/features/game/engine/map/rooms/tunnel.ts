import * as THREE from 'three';
import type { Aabb } from '../../collision';
import { ResourceBag } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';
import { tagInteractable } from '../../interact-highlight';

/**
 * The Eye's tunnel (spec 0025): from a trapdoor in the back room, under Delancey Street, to an iron hatch in the Eye's
 * own yard by the river gate, at the end of the street.
 *
 * It's older than the Eye: a rum-runners' tunnel from Prohibition, bricked, with a drain down one side, that brought
 * liquor up from the river into the back of a speakeasy. The Eye's men found it and laid a narrow track in it. This is
 * how the tin-lined crates leave Delancey: packed in the back room, lowered down the hoist shaft, pushed along on a
 * trolley, and hoisted up into the yard by the river where the trucks for Dock Seven load. Nothing crosses the street
 * in front of the police, or of the street's own eyes: the lookouts outside only watch the door.
 *
 *   W  ladder/hoist shaft                                                   ladder/hatch  E
 *   ┌───┬─────────────────────────────────────────────────────────────────────┬───┐
 *   │ ▒ │  barrels(1924)     ║     drain ~~~~~~~~~~~~~~~~~~~~  cave-in ▓▓      │ ▒ │  (north)
 *   │ ▒ │ ══════════════ rails ═══ trolley+crates ══════════════════════════  │ ▒ │
 *   │ ▒ │  hand truck        ║   telephone, stool       ║      tally marks   │crates (south)
 *   └───┴─────────────────────────────────────────────────────────────────────┴───┘
 *
 * Brick piers every few metres stand out of both walls: the only cover, and the bulbs on the cable between them are
 * the only light. Shoot them out and the tunnel is black.
 */

export const TUNNEL_ORIGIN = { x: 40, z: -400 } as const;
const W = 46;
const D = 4;
const H = 3;
const N = -D / 2;
const S = D / 2;
const Wst = -W / 2;
const E = W / 2;

const at = (x: number, z: number) => ({ x: TUNNEL_ORIGIN.x + x, z: TUNNEL_ORIGIN.z + z });

export const TUNNEL_SPOTS = {
  /** At the foot of the back room's ladder, looking down the tunnel. */
  west: { ...at(Wst + 1.6, 0.3), yaw: -Math.PI / 2 },
  westLadder: at(Wst + 0.9, 0.3),
  /** At the foot of the yard's ladder, looking back down it. */
  east: { ...at(E - 1.6, 0.6), yaw: Math.PI / 2 },
  eastLadder: at(E - 0.9, 0.6),
  phone: at(1.2, S - 0.6),
  trolley: at(-6, -0.95),
  barrels: at(-13, N + 0.9),
  tally: at(15.5, S - 0.5),
} as const;

/** The tunnel's floor (world), for the ways round it (story/nav.ts). */
export const TUNNEL_BOUNDS = { minX: TUNNEL_ORIGIN.x - W / 2, maxX: TUNNEL_ORIGIN.x + W / 2, minZ: TUNNEL_ORIGIN.z - D / 2, maxZ: TUNNEL_ORIGIN.z + D / 2, y: 0 } as const;

/** The two men down here: one by the telephone, one walking the track. */
export const TUNNEL_GUARDS = {
  phone: { ...at(1.2, S - 0.7), facing: Math.PI / 2 },
  track: [at(-15, -0.6), at(17, -0.6)],
} as const;

export function buildTunnel(bag: ResourceBag): Room {
  const k = new RoomKit(bag, TUNNEL_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const brickTex = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#1e1410';
    c.fillRect(0, 0, w, h);
    const bh = 22;
    for (let row = 0; row < h / bh; row++) {
      const off = row % 2 ? 0 : 32;
      for (let x = -off; x < w; x += 64) {
        const v = 55 + Math.random() * 35;
        c.fillStyle = `rgb(${v}, ${v * 0.5}, ${v * 0.38})`;
        c.fillRect(x + 2, row * bh + 2, 60, bh - 4);
      }
    }
    // Damp coming up from the floor, white salt where it dried.
    const damp = c.createLinearGradient(0, h, 0, h * 0.4);
    damp.addColorStop(0, 'rgba(10, 14, 12, 0.75)');
    damp.addColorStop(1, 'rgba(10, 14, 12, 0)');
    c.fillStyle = damp;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(200, 200, 190, ${Math.random() * 0.12})`;
      c.fillRect(Math.random() * w, h * 0.55 + Math.random() * h * 0.2, 4 + Math.random() * 30, 2 + Math.random() * 4);
    }
    grime(c, w, h, 1.6);
  });
  const brick = k.textured(brickTex, W / 5, 1, { roughness: 0.9 });
  const brickShort = k.textured(brickTex, D / 5, 1, { roughness: 0.9 });
  const floorTex = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#26221e';
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 2.4);
    // Puddles.
    for (let i = 0; i < 8; i++) {
      c.fillStyle = 'rgba(6, 8, 10, 0.6)';
      c.beginPath();
      c.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 40, 8 + Math.random() * 14, 0, 0, Math.PI * 2);
      c.fill();
    }
  });
  const steel = k.std(0x3a3e3c, 0.45, 0.7);
  const rust = k.std(0x5a3220, 0.8, 0.4);
  const timber = k.std(0x3a2a1a, 0.85);
  const crateMat = k.std(0x7a5c36, 0.85);
  const black = k.std(0x0e0e0e, 0.6);

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(floorTex, W / 6, 1, { roughness: 0.55, metalness: 0.1 }));
  k.ceiling(k.textured(brickTex, W / 5, D / 3, { roughness: 0.95 }));
  k.lid();
  k.wall('n', brick);
  k.wall('s', brick);
  k.wall('w', brickShort);
  k.wall('e', brickShort);

  // The drain down the north side: a channel of black water.
  k.block(g, k.std(0x18160f, 0.9), W - 2, 0.12, 0.08, 0, 0, N + 0.55);
  const water = k.plane(g, k.std(0x05070a, 0.05, 0.6), W - 2, 0.42, 0, 0.02, N + 0.3);
  water.rotation.x = -Math.PI / 2;

  // The track: two rails and the sleepers, the length of it.
  for (const rz of [-0.95 - 0.3, -0.95 + 0.3]) k.block(g, steel, W - 3, 0.06, 0.05, 0, 0.05, rz);
  for (let x = Wst + 1.8; x < E - 1.6; x += 0.75) k.block(g, timber, 0.18, 0.05, 0.95, x, 0, -0.95);

  // ------------------------------------------------------------ the piers: brick standing out of both walls, a rib over
  const PIERS = [-16, -9.5, -3, 3.5, 10, 16.5];
  for (const x of PIERS) {
    for (const s of [-1, 1]) {
      const z = s < 0 ? N + 0.2 : S - 0.2;
      k.block(g, brick, 0.5, H, 0.4, x, 0, z);
      k.solid(x - 0.25, x + 0.25, z - 0.2, z + 0.2, 0, H);
    }
    k.block(g, brick, 0.5, 0.3, D, x, H - 0.3, 0);
  }

  // ------------------------------------------------------------ the west end: the shaft up to the back room
  const shaftLight = bag.track(new THREE.MeshBasicMaterial({ color: 0x8a6a40 }));
  k.plane(g, shaftLight, 1.1, 1.1, Wst + 0.9, H - 0.01, 0.3, 0).rotation.x = Math.PI / 2;
  const ladder = (x: number, z: number) => {
    for (const s of [-1, 1]) k.block(g, rust, 0.05, H, 0.05, x, 0, z + s * 0.22);
    for (let y = 0.3; y < H; y += 0.3) k.rod(g, rust, 0.015, 0.44, x, y - 0.22, z).rotation.x = Math.PI / 2;
  };
  ladder(Wst + 0.35, 0.3);
  // The hoist's chain coming down the shaft, a hook on it, a crate on a hand truck waiting under it.
  const chain = k.std(0x5a5e60, 0.4, 0.8);
  for (let y = 1.4; y < H; y += 0.06) k.sphere(g, chain, 0.022, Wst + 0.95, y, 0.3);
  k.block(g, rust, 0.08, 0.14, 0.03, Wst + 0.95, 1.26, 0.3);
  const truck = k.piece(Wst + 1.8, S - 0.7, 0.3);
  k.block(truck, rust, 0.5, 0.04, 0.4, 0, 0.02, 0);
  for (const s of [-1, 1]) k.block(truck, rust, 0.04, 1.2, 0.04, s * 0.22, 0, -0.2);
  k.block(truck, crateMat, 0.75, 0.6, 0.55, 0, 0.06, 0.05);
  k.solidAt(Wst + 1.8, S - 0.7, 0.8, 0.7, 0.7);

  // ------------------------------------------------------------ the rum-runners' leftovers, north side
  const barrel = (x: number, z: number, lying = false) => {
    const b = k.rod(g, k.std(0x4a3420, 0.85), 0.3, 0.85, x, lying ? 0.3 : 0, z, 0.27);
    if (lying) {
      b.rotation.x = Math.PI / 2;
      b.position.set(x, 0.3, z - 0.42);
    }
    for (const y of [0.15, 0.7]) if (!lying) k.rod(g, rust, 0.31, 0.04, x, y, z);
  };
  barrel(-13.6, N + 0.85);
  barrel(-12.9, N + 0.75);
  barrel(-12.2, N + 1.25, true);
  k.solid(-14.0, -11.8, N + 0.4, N + 1.3, 0, 0.9);
  // Painted on the brick above them, under the soot: the year it was dug.
  const year = paint(256, 96, (c, w, h) => {
    c.fillStyle = 'rgba(0, 0, 0, 0)';
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(220, 210, 180, 0.55)';
    c.font = 'bold 56px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('1924', w / 2, h / 2 + 18);
  });
  k.plane(g, k.std(0xffffff, 0.9, 0, { map: bag.track(year), transparent: true }), 0.9, 0.34, -12.9, 2.1, N + 0.01);

  // ------------------------------------------------------------ the trolley, two crates on it
  const tr = k.piece(-6, -0.95);
  k.block(tr, timber, 2.0, 0.1, 1.0, 0, 0.28, 0);
  for (const sx of [-0.7, 0.7]) for (const sz of [-0.3, 0.3]) k.rod(tr, steel, 0.12, 0.05, sx, 0.15, sz).rotation.x = Math.PI / 2;
  k.block(tr, crateMat, 0.85, 0.75, 0.8, -0.45, 0.38, 0);
  k.block(tr, crateMat, 0.85, 0.75, 0.8, 0.48, 0.38, 0.02).rotation.y = 0.05;
  const tin = k.std(0xb8c0c6, 0.25, 0.85);
  k.block(tr, tin, 0.86, 0.03, 0.81, -0.45, 1.13, 0); // tin lining showing at the lid's edge
  k.solid(-7.05, -4.95, -1.5, -0.4, 0, 1.15);
  const frost = k.std(0xe6f0ff, 0.6, 0, { emissive: 0x6a7a90, emissiveIntensity: 0.25 });
  k.block(tr, frost, 0.5, 0.02, 0.3, -0.45, 1.16, 0.1);
  // A rope to push it by.
  k.rod(tr, k.std(0x8a7a5a, 0.9), 0.02, 0.6, 1.05, 0.33, 0).rotation.z = Math.PI / 2;

  // ------------------------------------------------------------ the telephone, south side
  const ph = k.onWall('s', 1.2);
  // Olive, with a cream label (spec 0034 §4), so it reads against the dark wall.
  const phCase = k.block(ph, k.std(0x5a5a3a, 0.5, 0.4), 0.3, 0.42, 0.16, 0, 1.25, 0.08);
  k.plane(ph, k.std(0xd8d0b8, 0.9), 0.16, 0.06, 0, 1.38, 0.161);
  tagInteractable('tunnelPhone', phCase);
  k.block(ph, black, 0.24, 0.07, 0.06, 0, 1.68, 0.14); // the handset on its hook
  k.rod(ph, black, 0.012, 1.25, 0.12, 0, 0.04); // its wire, along the wall both ways
  const wire = k.rod(g, black, 0.01, W - 2, 0, H - 0.5 - (W - 2) / 2, S - 0.06);
  wire.rotation.z = Math.PI / 2;
  wire.castShadow = false;
  // Lines chalked next to it: ROOM, YARD.
  const chalk = (text: string, w: number, h: number) =>
    k.std(0xffffff, 0.9, 0, {
      transparent: true,
      map: bag.track(
        paint(256, Math.round((256 * h) / w), (c, cw, ch) => {
          c.clearRect(0, 0, cw, ch);
          c.strokeStyle = c.fillStyle = 'rgba(230, 230, 220, 0.7)';
          c.lineWidth = 4;
          c.font = `bold ${Math.round(ch * 0.32)}px monospace`;
          c.textAlign = 'center';
          const lines = text.split('\n');
          lines.forEach((t, i) => c.fillText(t, cw / 2, ((i + 1) * ch) / (lines.length + 1) + ch * 0.1));
        }),
      ),
    });
  k.plane(ph, chalk('1 · ROOM\n2 · YARD', 0.5, 0.36), 0.5, 0.36, 0.5, 1.45, 0.02);
  // A stool and a bucket for an ashtray.
  k.rod(g, timber, 0.18, 0.45, 2.0, 0, S - 0.5);
  k.rod(g, rust, 0.14, 0.3, 0.4, 0, S - 0.35, 0.12);
  k.solidAt(2.0, S - 0.5, 0.4, 0.4, 0.5);

  // ------------------------------------------------------------ the cave-in, north side, propped with timber
  for (let i = 0; i < 12; i++) {
    const r = k.block(g, k.std(0x3a2a20, 0.95), 0.3 + Math.random() * 0.4, 0.2 + Math.random() * 0.3, 0.3 + Math.random() * 0.3, 8.4 + Math.random() * 2.6, Math.random() * 0.5, N + 0.4 + Math.random() * 1.0);
    r.rotation.y = Math.random() * Math.PI;
  }
  for (const x of [8.2, 11.2]) {
    k.block(g, timber, 0.2, H - 0.05, 0.2, x, 0, N + 1.4);
    k.block(g, timber, 0.2, 0.2, 1.4, x, H - 0.3, N + 0.7);
  }
  k.solid(8.3, 11.1, N, N + 1.35, 0, 0.9);

  // ------------------------------------------------------------ the tally on the south wall
  const tally = paint(512, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(230, 230, 220, 0.7)';
    c.lineWidth = 4;
    for (let row = 0; row < 3; row++)
      for (let gi = 0; gi < 7; gi++) {
        const x0 = 20 + gi * 68;
        const y0 = 20 + row * 60;
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(x0 + i * 11, y0);
          c.lineTo(x0 + i * 11 + 2, y0 + 40);
          c.stroke();
        }
        c.beginPath();
        c.moveTo(x0 - 6, y0 + 30);
        c.lineTo(x0 + 42, y0 + 8);
        c.stroke();
      }
    c.fillStyle = 'rgba(230, 230, 220, 0.75)';
    c.font = 'bold 34px monospace';
    c.fillText('D7  →', 360, 236);
  });
  k.plane(g, k.std(0xffffff, 0.9, 0, { map: bag.track(tally), transparent: true }), 1.6, 0.8, 15.5, 1.45, S - 0.01, Math.PI);

  // ------------------------------------------------------------ the east end: the ladder up to the yard, crates waiting
  ladder(E - 0.35, 0.6);
  // The hatch overhead: night through the cracks round it.
  const cracks = bag.track(new THREE.MeshBasicMaterial({ color: 0x4a5a7a }));
  for (const [w, d, dx, dz] of [
    [1.1, 0.04, 0, -0.55],
    [1.1, 0.04, 0, 0.55],
    [0.04, 1.1, -0.55, 0],
    [0.04, 1.1, 0.55, 0],
  ]) {
    const m = k.plane(g, cracks, w, d, E - 0.9 + dx, H - 0.01, 0.6 + dz, 0);
    m.rotation.x = Math.PI / 2;
  }
  const moon = k.addLight(new THREE.SpotLight(0x6a7aa0, 6, 5, 0.5, 0.6, 1.4), E - 0.9, H - 0.05, 0.6);
  moon.target.position.set(E - 0.9, 0, 0.6);
  g.add(moon.target);
  for (const [x, z, y] of [
    [E - 2.4, S - 0.5, 0],
    [E - 3.3, S - 0.5, 0],
    [E - 2.8, S - 0.5, 0.78],
  ]) {
    const c = k.block(g, crateMat, 0.85, 0.76, 0.8, x, y, z);
    c.rotation.y = (Math.random() - 0.5) * 0.08;
  }
  k.solid(E - 3.75, E - 1.95, S - 0.9, S, 0, 1.6);

  // ------------------------------------------------------------ light: bulbs on the cable, and the dark between
  for (const x of [-19, -9.5 + 3.2, 1.2, 10 + 3.2, 20]) k.bulb(x, S - 0.55, 0.45, 0xffd29a, 9, 3.6, false);
  k.addLight(new THREE.HemisphereLight(0x1a1c22, 0x060504, 0.7), 0, H, 0);
  // Water dripping from the brick, a ring now and then on the drain.
  const rings = Array.from({ length: 3 }, (_, i) => {
    const m = new THREE.Mesh(
      bag.track(new THREE.RingGeometry(0.03, 0.05, 20)),
      bag.track(new THREE.MeshBasicMaterial({ color: 0x8a96a8, transparent: true, opacity: 0, depthWrite: false })),
    );
    m.rotation.x = -Math.PI / 2;
    g.add(m);
    return { m, t: i * 0.7, x: 0 };
  });
  k.every((dt) => {
    for (const r of rings) {
      r.t -= dt;
      if (r.t <= 0) {
        r.t = 1.5 + Math.random() * 2;
        r.x = Wst + 2 + Math.random() * (W - 4);
      }
      const life = Math.max(0, 1 - r.t / 1.2);
      r.m.position.set(r.x, 0.03, N + 0.3);
      r.m.scale.setScalar(1 + life * 5);
      (r.m.material as THREE.MeshBasicMaterial).opacity = r.t < 1.2 ? 0.5 * (1 - life) : 0;
    }
  });

  return k.finish();
}

/** Where the tunnel comes up (spec 0025): an iron hatch in the Eye's yard, by the river gate at the end of the street. */
export const YARD_HATCH = { x: 86.3, z: 5.4 } as const;

/** The hatch on the street side: a steel plate in the yard's ground, a winch frame over it, crates stacked by it. */
export function buildYardHatch(bag: ResourceBag): { group: THREE.Group; boxes: Aabb[] } {
  const g = new THREE.Group();
  const geo = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const box = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const plate = bag.track(new THREE.MeshStandardMaterial({ color: 0x3a3e3c, roughness: 0.4, metalness: 0.7 }));
  const rust = bag.track(new THREE.MeshStandardMaterial({ color: 0x5a3220, roughness: 0.8, metalness: 0.4 }));
  const wood = bag.track(new THREE.MeshStandardMaterial({ color: 0x7a5c36, roughness: 0.85 }));
  const { x, z } = YARD_HATCH;
  box(plate, 1.2, 0.04, 1.2, x, 0, z);
  box(rust, 0.3, 0.05, 0.08, x, 0.04, z - 0.4); // the ring handle
  for (const s of [-1, 1]) box(rust, 0.12, 0.06, 0.2, x + s * 0.4, 0.02, z + 0.6); // hinges
  // The winch frame: two legs and a beam, a chain hanging.
  for (const s of [-1, 1]) box(rust, 0.12, 3.0, 0.12, x + s * 1.0, 0, z);
  box(rust, 2.2, 0.14, 0.14, x, 3.0, z);
  box(rust, 0.25, 0.3, 0.25, x + 1.0, 1.1, z + 0.12); // the crank drum
  box(bag.track(new THREE.MeshStandardMaterial({ color: 0x5a5e60, roughness: 0.4, metalness: 0.8 })), 0.04, 1.6, 0.04, x, 1.4, z);
  // Crates waiting by it, the next truck's.
  box(wood, 0.85, 0.76, 0.8, x - 0.1, 0, z + 1.6);
  box(wood, 0.85, 0.76, 0.8, x + 0.85, 0, z + 1.55);
  box(wood, 0.85, 0.76, 0.8, x + 0.4, 0.76, z + 1.58);
  const boxes: Aabb[] = [
    { minX: x - 1.08, maxX: x - 0.92, minZ: z - 0.08, maxZ: z + 0.08, minY: 0, maxY: 3.1 },
    { minX: x + 0.92, maxX: x + 1.08, minZ: z - 0.08, maxZ: z + 0.2, minY: 0, maxY: 3.1 },
    { minX: x - 0.55, maxX: x + 1.3, minZ: z + 1.15, maxZ: z + 2.0, minY: 0, maxY: 1.55 },
  ];
  return { group: g, boxes };
}
