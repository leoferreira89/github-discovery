import * as THREE from 'three';
import { ResourceBag, worldBox } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';
import { tagInteractable } from '../../interact-highlight';

/**
 * The Eye's back room (spec 0025; made a mission in spec 0041): behind the alley door, the Eye's freight rooms.
 *
 *    x -10.5            -4.0               2.5                         10.5
 *  z-7.5 ┌──▓▓┬──────────────────────────────┬─────────────────────────────┐
 *        │door│RACK   fuse    [==bench==]   │[ D  ]               [ J   ] │
 *        │co  │▒gun                          DN                           │
 *        │at  │      [ A  ]  :  [ C  ]       │   bay ●───────────●         ║
 *        │    └─              :  *B2         │      west      shutter      ║ shutter
 *        │  *B1               :              DM       [ E  ]     jack      ║ (chained)
 *        │ [card]●cards [B]   :  [ G  ]      │                             │
 *  z 2.5 ├────DC────────┬─────DT─────────────┤   [OC]━━━━rail━━━━[TD]      │
 *        │ counting rm. │   tin shop         │          *B3                │
 *        │☎       cab $ │ [lined]     [H]    │                             │
 *        │  ●counter    DB  ●tin →           DS               stove   cot  │
 *        │ [desk] cork  │  [==packing==]     │                             │
 *  z 7.5 └──────────────┴────────────────────┴─────────────────────────────┘
 *     * bulb (shootable)   ● guard / patrol point   : aisle beat (north–south)   ▓ alley door
 *
 * He comes in at the north-west corner behind the rack, the first thing he has is cover. The storeroom (the old room)
 * has the card table under its bulb and the crates with the aisle between them; the north wall is dark. South of it the
 * counting room (the bookkeeper, the ledger, the telephone, the night's take) and the tin shop, where the crates are
 * lined. East, through three doorways, the loading bay: the shutter, the hoist, and the trapdoor under its own bulb.
 * Three bare bulbs, each one can be shot out; nothing else in here counts as light to the men.
 */

export const BACKROOM_ORIGIN = { x: -60, z: -280 } as const;
const W = 21;
const D = 15;
const H = 3.4;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const Wst = -W / 2;

const CARD = { x: -7.6, z: -0.7 };
const OPEN_CRATE = { x: 4.4, z: 3.4 };
/** The trapdoor down to the tunnel (tunnel.ts), under the end of the hoist's rail. */
const TRAPDOOR = { x: 8.2, z: 3.4 };
/** The doorways through the inside walls (spec 0041 §3.2): along the wall, in room x (P-S) or z (P-CT, P-E). */
const DOORWAYS = {
  /** P-S, the storeroom's south wall: the counting room's door, and the aisle on into the tin shop. */
  dc: { from: -7.1, to: -6.1, y1: 2.2 },
  dt: { from: -3.3, to: -1.9, y1: 2.2 },
  /** P-CT, counting room / tin shop: the back door. */
  db: { from: 5.9, to: 6.9, y1: 2.2 },
  /** P-E, the west wing / the bay: north (dark), the main opening for the pallet jack, south. */
  dn: { from: -5.0, to: -3.8, y1: 2.2 },
  dm: { from: -1.2, to: 0.8, y1: 2.6 },
  ds: { from: 5.3, to: 6.5, y1: 2.2 },
} as const;
const PS_Z = 2.5;
const PCT_X = -4.0;
const PE_X = 2.5;

const at = (x: number, z: number) => ({ x: BACKROOM_ORIGIN.x + x, z: BACKROOM_ORIGIN.z + z });

export const BACKROOM_SPOTS = {
  arrive: { ...at(-9.3, -6.6), yaw: Math.PI },
  alleyDoor: at(-9.3, -7.2),
  /** The door side of the shelving rack: the trench gun the Eye's men keep on it (spec 0031). */
  gunRack: at(-8.75, -5.1),
  cash: at(CARD.x + 0.75, CARD.z + 0.2),
  corkBoard: at(-6.3, 6.8),
  ledger: at(-8.5, 6.2),
  /** The counting room (spec 0041): the field telephone, the cash box; the tin shop's packing bench. */
  phone: at(-9.7, 4.4),
  cashBox: at(-5.2, 4.0),
  tinning: at(-0.6, 6.2),
  crate: at(OPEN_CRATE.x, OPEN_CRATE.z - 0.9),
  trapdoor: at(TRAPDOOR.x - 0.9, TRAPDOOR.z),
  shutter: at(E - 0.8, -2.6),
  /** Up the ladder from the tunnel: standing by the open trapdoor, out of every man's cone. */
  fromTunnel: { ...at(TRAPDOOR.x - 1.0, TRAPDOOR.z - 0.2), yaw: Math.PI / 2 },
} as const;

/** The five men (spec 0041 §4): two posts and three beats, each leg a clear straight line (backroom.spec.ts). */
export const BACKROOM_GUARDS = {
  /**
   * At the card table, watching the aisle (east-south-east), his back to the door and the west lane (2026-12-18: he
   * used to face down the west lane, the way in, and never moved). He looks round at the door now and then (his glance, chapter1.ts).
   */
  table: { ...at(-6.75, -0.6), facing: -1.92 },
  /** The bench end ↔ just inside the tin shop. */
  aisle: [at(-2.7, -5.9), at(-2.6, 3.6)],
  /** The bookkeeper: his desk ↔ looking out of DC. */
  desk: [at(-7.9, 5.6), at(-6.6, 3.3)],
  /** The tinsmith, looking east at DS. */
  tin: { ...at(-2.4, 5.4), facing: -Math.PI / 2 },
  /** The bay man: the shutter ↔ watching DN and DM. */
  bay: [at(7.6, -2.6), at(4.2, -2.6)],
} as const;

/** The back room, and the card table's cash (hidden once Thomas takes it). */
export interface Backroom extends Room {
  cashPile: THREE.Object3D;
}

export function buildBackroom(bag: ResourceBag): Backroom {
  const k = new RoomKit(bag, BACKROOM_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const pine = k.std(0x7a5a34, 0.85);
  const darkPine = k.std(0x4a3420, 0.85);
  const steel = k.std(0x4a524e, 0.5, 0.6);
  const rust = k.std(0x5a3220, 0.8, 0.4);
  const black = k.std(0x101010, 0.6);
  const tin = k.std(0xb8c0c6, 0.25, 0.85);
  const toolRed = k.std(0x6a1a14, 0.6, 0.3);
  const brickTex = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#2b1d17';
    c.fillRect(0, 0, w, h);
    const bh = 32;
    for (let row = 0; row < h / bh; row++) {
      const off = row % 2 ? 0 : 48;
      for (let x = -off; x < w; x += 96) {
        const v = 70 + Math.random() * 40;
        c.fillStyle = `rgb(${v}, ${v * 0.55}, ${v * 0.42})`;
        c.fillRect(x + 3, row * bh + 3, 90, bh - 6);
      }
    }
    // The lower half painted green once, long ago.
    c.fillStyle = 'rgba(30, 56, 40, 0.75)';
    c.fillRect(0, h * 0.62, w, h * 0.38);
    grime(c, w, h, 1.4);
  });
  const concreteTex = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#3c3a36';
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 2.2);
    for (let i = 0; i < 6; i++) {
      // Oil stains.
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 20 + Math.random() * 40;
      const grad = c.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(8, 8, 6, 0.55)');
      grad.addColorStop(1, 'rgba(8, 8, 6, 0)');
      c.fillStyle = grad;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.strokeStyle = 'rgba(10, 10, 8, 0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.moveTo(w / 2, 0);
    c.lineTo(w / 2, h);
    c.stroke();
  });
  const crateTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#8a6a3e';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 42) {
      c.fillStyle = `rgba(40, 24, 10, ${0.2 + Math.random() * 0.2})`;
      c.fillRect(0, y, w, 3);
    }
    c.fillStyle = 'rgba(30, 20, 8, 0.85)';
    c.font = 'bold 26px monospace';
    c.textAlign = 'center';
    c.fillText('MACHINE PARTS', w / 2, h / 2 - 8);
    c.font = 'bold 18px monospace';
    c.fillText('THIS SIDE UP  ↑', w / 2, h / 2 + 22);
    c.fillStyle = 'rgba(160, 20, 14, 0.85)';
    c.beginPath();
    c.ellipse(w - 40, 40, 18, 10, 0, 0, Math.PI * 2);
    c.fill();
    grime(c, w, h, 0.8);
  });
  const crate = k.textured(crateTex, 1, 1, { roughness: 0.85 });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(concreteTex, W / 5, D / 5, { roughness: 0.9 }));
  k.ceiling(k.std(0x141210, 0.95));
  k.lid();
  const brick = k.textured(brickTex, 1, 1, { roughness: 0.9 });
  const SHUTTER = { from: -4.0, to: -1.2, y0: 0, y1: 2.9 };
  k.wall('n', brick);
  k.wall('s', brick);
  k.wall('w', brick);
  k.wall('e', brick, [SHUTTER]);
  // The inside walls, in the shell's brick: the kit's blocks are unit boxes, so each piece gets UVs in metres (as the
  // shell's walls have them, 2.5 m to a repeat from the floor up), or the brick would stretch along a 13 m run.
  const brickWall = (x0: number, z0: number, x1: number, z1: number, doors: { from: number; to: number; y1: number }[]) => {
    const before = g.children.length;
    k.partition(x0, z0, x1, z1, 0.2, brick, doors);
    for (const o of g.children.slice(before)) {
      const m = o as THREE.Mesh;
      const { x: sx, y: sy, z: sz } = m.scale;
      const geo = bag.track(worldBox(sx, sy, sz, 2.5));
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      const v0 = (m.position.y - sy / 2) / 2.5;
      for (const face of [0, 1, 4, 5]) for (let i = face * 4; i < face * 4 + 4; i++) uv.setY(i, uv.getY(i) + v0);
      m.geometry = geo;
      m.scale.set(1, 1, 1);
    }
  };
  const Dw = DOORWAYS;
  brickWall(Wst, PS_Z, PE_X, PS_Z, [Dw.dc, Dw.dt]);
  brickWall(PCT_X, PS_Z, PCT_X, S, [Dw.db]);
  brickWall(PE_X, N, PE_X, S, [Dw.dn, Dw.dm, Dw.ds]);
  // Each doorway trimmed in dark pine: a lintel at its head and two jambs (merged into the pine's batch).
  const trim = (alongX: boolean, c: number, d: { from: number; to: number; y1: number }) => {
    const w = d.to - d.from;
    const mid = (d.from + d.to) / 2;
    if (alongX) {
      k.block(g, darkPine, w + 0.2, 0.12, 0.26, mid, d.y1, c);
      for (const e of [d.from - 0.04, d.to + 0.04]) k.block(g, darkPine, 0.08, d.y1, 0.26, e, 0, c);
    } else {
      k.block(g, darkPine, 0.26, 0.12, w + 0.2, c, d.y1, mid);
      for (const e of [d.from - 0.04, d.to + 0.04]) k.block(g, darkPine, 0.26, d.y1, 0.08, c, 0, e);
    }
  };
  trim(true, PS_Z, Dw.dc);
  trim(true, PS_Z, Dw.dt);
  trim(false, PCT_X, Dw.db);
  trim(false, PE_X, Dw.dn);
  trim(false, PE_X, Dw.dm);
  trim(false, PE_X, Dw.ds);
  // The counting room's door stands open, flat against the wall.
  k.block(g, darkPine, 0.9, 2.1, 0.05, -7.65, 0, 2.66);
  // Ceiling joists, and a pipe along them.
  for (let x = Wst + 1; x < E; x += 1.6) k.block(g, darkPine, 0.14, 0.22, D, x, H - 0.22, 0);
  const pipe = k.rod(g, rust, 0.05, W, 0, H - 0.4, S - 0.6);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(0, H - 0.4, S - 0.6);

  // The alley door: heavy, steel-faced, a bar across it from inside.
  const door = k.door('n', -9.3, k.std(0x3a3f3c, 0.6, 0.5), steel, undefined, 1.0);
  k.block(door, rust, 1.25, 0.08, 0.06, 0, 1.1, 0.16);
  k.block(door, steel, 0.08, 0.2, 0.1, -0.6, 1.04, 0.12);
  k.block(door, steel, 0.08, 0.2, 0.1, 0.6, 1.04, 0.12);
  // Coats on hooks by it, a hat.
  const hooks = k.onWall('w', -6.9);
  k.block(hooks, darkPine, 1.2, 0.08, 0.04, 0, 1.75, 0.02);
  k.block(hooks, k.std(0x1c1a18, 0.9), 0.4, 0.9, 0.16, -0.3, 0.9, 0.1);
  k.block(hooks, k.std(0x2a1f1a, 0.9), 0.38, 0.8, 0.15, 0.25, 0.98, 0.1);

  // ------------------------------------------------------------ the rack that screens the door
  const rack = k.piece(-7.9, -6.0);
  for (const [px, pz] of [[-0.3, -1.45], [0.3, -1.45], [-0.3, 1.45], [0.3, 1.45]]) k.block(rack, steel, 0.05, 2.4, 0.05, px, 0, pz);
  for (const y of [0.1, 0.8, 1.5, 2.2]) {
    k.block(rack, steel, 0.65, 0.03, 3.0, 0, y, 0);
    for (let z = -1.2; z < 1.3; z += 0.5 + Math.random() * 0.2) {
      if (Math.random() < 0.25) continue;
      if (y < 0.5 && Math.abs(z - 0.9) < 0.5) continue; // the pale crate behind the trench gun goes here
      const bw = 0.35 + Math.random() * 0.2;
      k.block(rack, Math.random() < 0.6 ? k.std(0x8a7a5a, 0.9) : pine, bw, 0.3 + Math.random() * 0.25, 0.4, (Math.random() - 0.5) * 0.1, y + 0.03, z);
    }
  }
  // A pale crate on the bottom shelf behind the trench gun (spec 0034 §4): the gun reads dark on light.
  k.block(rack, k.std(0xa8987a, 0.9), 0.5, 0.55, 0.5, 0, 0.13, 0.9);
  k.solid(-8.25, -7.55, N, N + 3.0, 0, 2.45);
  // The trench gun (spec 0031), a 1920s pump gun stood against the rack's door side, its muzzle at the edge of the second
  // shelf. Built up its own y from the butt, +z the underside; hidden by name when picked up.
  {
    const gun = new THREE.Group();
    gun.name = 'trenchGunProp';
    gun.position.set(-0.56, 0, 0.9);
    gun.rotation.z = -0.25;
    rack.add(gun);
    tagInteractable('gunRack', gun);
    // Lighter than a real one (spec 0034 §4), so it reads in the back room's dark.
    const wood = k.std(0x8a5a32, 0.6);
    const blued = k.std(0x3a4044, 0.35, 0.8);
    const shield = k.std(0x141616, 0.6, 0.5);
    k.block(gun, wood, 0.04, 0.28, 0.1, 0, 0, 0.025); // buttstock
    k.block(gun, blued, 0.042, 0.01, 0.105, 0, 0, 0.025); // butt plate
    k.block(gun, wood, 0.035, 0.06, 0.05, 0, 0.28, 0.005); // wrist
    k.block(gun, blued, 0.045, 0.16, 0.07, 0, 0.34, 0); // receiver
    k.block(gun, blued, 0.01, 0.06, 0.03, 0, 0.36, 0.045); // trigger guard
    k.rod(gun, blued, 0.011, 0.5, 0, 0.5, -0.012); // barrel
    k.rod(gun, blued, 0.01, 0.32, 0, 0.5, 0.02); // magazine tube
    k.rod(gun, wood, 0.021, 0.14, 0, 0.53, 0.02); // the pump
    k.rod(gun, shield, 0.017, 0.34, 0, 0.62, -0.012); // perforated heat shield
    for (const y of [0.62, 0.95]) k.rod(gun, blued, 0.019, 0.012, 0, y, -0.012); // its clamps
    k.block(gun, blued, 0.012, 0.05, 0.022, 0, 0.92, 0.024); // bayonet lug
    k.rod(gun, blued, 0.013, 0.02, 0, 0.98, -0.012); // muzzle
  }

  // ------------------------------------------------------------ benches and open crates (the storeroom's and the tin shop's)
  /** A bench 3 m long, its board along the back (−z of its own frame). */
  const bench = (x: number, z: number, rotY: number) => {
    const b = k.piece(x, z, rotY);
    k.block(b, pine, 3.0, 0.07, 0.8, 0, 0.88, 0);
    for (const s of [-1, 1]) k.block(b, darkPine, 0.08, 0.88, 0.7, s * 1.4, 0, 0);
    k.block(b, darkPine, 2.9, 0.03, 0.7, 0, 0.25, 0);
    k.block(b, darkPine, 2.4, 0.5, 0.02, 0, 1.2, -0.4);
    return b;
  };
  /** A crate with its lid off, lined with tin: in the bay frosted, its lid leaning on it; in the tin shop half done. */
  const openCrate = (x: number, z: number, rotY: number, opts: { frost: boolean; lid: boolean }) => {
    const box = k.piece(x, z, rotY);
    k.block(box, crate, 1.2, 0.8, 0.85, 0, 0, 0);
    if (opts.frost) {
      k.block(box, tin, 1.08, 0.02, 0.73, 0, 0.78, 0);
      for (const s of [-1, 1]) k.block(box, tin, 1.08, 0.12, 0.02, 0, 0.68, s * 0.37);
      const frost = k.std(0xe6f0ff, 0.6, 0, { emissive: 0x6a7a90, emissiveIntensity: 0.25 });
      for (let i = 0; i < 5; i++) k.block(box, frost, 0.18, 0.04, 0.14, -0.4 + i * 0.2, 0.8, (Math.random() - 0.5) * 0.4);
    } else {
      // Half lined: the tin down one side and over half the floor, the rest bare wood.
      k.block(box, tin, 0.54, 0.02, 0.73, -0.27, 0.78, 0);
      k.block(box, tin, 1.08, 0.12, 0.02, 0, 0.68, -0.37);
    }
    if (opts.lid) {
      const lid = k.block(box, crate, 1.2, 0.06, 0.85, 0, 0, 0);
      lid.position.set(0, 0.42, 0.62);
      lid.rotation.x = -1.2;
    }
    return box;
  };

  // ------------------------------------------------------------ the storeroom's front wall: fuse box and the workbench
  const fuse = k.onWall('n', -6.6);
  k.block(fuse, k.std(0x5a605a, 0.6, 0.5), 0.5, 0.65, 0.14, 0, 1.4, 0.07);
  k.block(fuse, black, 0.06, 0.15, 0.04, 0.12, 1.6, 0.16); // its handle
  const cable = k.rod(fuse, black, 0.015, H - 2.05, 0, 2.05, 0.03);
  cable.castShadow = false;
  const work = bench(-2.0, N + 0.4, 0);
  k.block(work, steel, 0.18, 0.14, 0.12, -1.1, 0.95, 0.25); // the vise
  k.block(work, rust, 0.75, 0.03, 0.04, 0.3, 0.96, 0.15).rotation.y = 0.3; // a crowbar
  k.block(work, toolRed, 0.45, 0.18, 0.22, 0.95, 0.95, -0.1); // a toolbox
  for (let i = 0; i < 6; i++) k.block(work, steel, 0.02, 0.22, 0.02, -0.9 + i * 0.25, 1.35, -0.38); // tools on a board
  k.solid(-3.5, -0.5, N, N + 0.8, 0, 0.95);

  // ------------------------------------------------------------ the crates: stacks with the aisle between them
  const stack = (x0: number, x1: number, z0: number, z1: number, tiers: number) => {
    const cw = (x1 - x0) / Math.round((x1 - x0) / 1.1);
    const cd = (z1 - z0) / Math.round((z1 - z0) / 0.9);
    for (let t = 0; t < tiers; t++)
      for (let x = x0; x < x1 - 0.01; x += cw)
        for (let z = z0; z < z1 - 0.01; z += cd) {
          if (t > 0 && Math.random() < 0.2) continue;
          const b = k.block(g, crate, cw - 0.04, 0.88, cd - 0.04, x + cw / 2, t * 0.9, z + cd / 2);
          b.rotation.y = (Math.random() - 0.5) * 0.06;
        }
    k.solid(x0, x1, z0, z1, 0, tiers * 0.9);
  };
  stack(-5.6, -3.4, -5.2, -3.4, 2); // A
  stack(-4.9, -3.8, -1.5, 0.3, 1); // B: low, the lane behind the card man
  stack(-2.0, 0.2, -4.1, -2.3, 2); // C
  stack(-0.8, 1.4, 0.4, 1.8, 1); // G: low cover by DM
  stack(1.0, 2.2, 2.8, 3.7, 1); // H, in the tin shop
  stack(3.4, 5.2, -7.2, -5.6, 2); // D, the bay's north-west corner
  stack(5.6, 7.4, -0.6, 0.8, 2); // E: the hiding stack, between the bay man's beat and the hoist
  stack(8.6, 10.2, -7.2, -5.6, 1); // J, waiting by the shutter

  // ------------------------------------------------------------ the card table (the storeroom's west lane), and its chairs
  const ct = CARD;
  k.block(g, darkPine, 1.1, 0.05, 0.8, ct.x, 0.72, ct.z);
  for (const [lx, lz] of [[-0.5, -0.35], [0.5, -0.35], [-0.5, 0.35], [0.5, 0.35]]) k.block(g, darkPine, 0.05, 0.72, 0.05, ct.x + lx, 0, ct.z + lz);
  k.solidAt(ct.x, ct.z, 1.1, 0.8, 0.78);
  const chair = (x: number, z: number, rotY: number, tipped = false) => {
    const c = k.piece(x, z, rotY);
    if (tipped) {
      c.rotation.z = Math.PI / 2;
      c.position.y = 0.22;
    }
    for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) k.block(c, pine, 0.04, 0.44, 0.04, lx, 0, lz);
    k.block(c, pine, 0.42, 0.04, 0.42, 0, 0.44, 0);
    k.block(c, pine, 0.42, 0.46, 0.04, 0, 0.48, -0.19);
    if (!tipped) k.solidAt(x, z, 0.42, 0.42, 0.5);
  };
  chair(ct.x - 0.75, ct.z, -Math.PI / 2);
  chair(ct.x, ct.z + 0.6, Math.PI);
  chair(ct.x + 0.1, ct.z - 0.75, 0.3, true); // knocked over: somebody got up in a hurry
  // Cards, a pile of cash, a bottle, two glasses, a full ashtray.
  const cardMat = k.std(0xeee8d8, 0.7);
  for (let i = 0; i < 9; i++) {
    const c = k.block(g, cardMat, 0.07, 0.004, 0.1, ct.x + (Math.random() - 0.5) * 0.7, 0.775 + i * 0.001, ct.z + (Math.random() - 0.5) * 0.45);
    c.rotation.y = Math.random() * Math.PI;
  }
  const cash = k.std(0x6f8a5a, 0.85);
  const cashPile = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const b = k.block(cashPile, cash, 0.15, 0.012, 0.07, (Math.random() - 0.5) * 0.08, i * 0.012, (Math.random() - 0.5) * 0.06);
    b.rotation.y = (Math.random() - 0.5) * 0.6;
  }
  cashPile.position.set(ct.x + 0.3, 0.775, ct.z + 0.15);
  g.add(cashPile);
  tagInteractable('cash', cashPile);
  const glass = k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 });
  k.rod(g, k.std(0x5a2a08, 0.1, 0, { transparent: true, opacity: 0.8 }), 0.045, 0.28, ct.x - 0.35, 0.775, ct.z - 0.2);
  k.rod(g, glass, 0.035, 0.09, ct.x - 0.15, 0.775, ct.z - 0.25);
  k.rod(g, glass, 0.035, 0.09, ct.x + 0.1, 0.775, ct.z + 0.28);
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.065, 0.03, ct.x - 0.4, 0.775, ct.z + 0.2);

  // ------------------------------------------------------------ the counting room: desk, ledger, cork board, telephone, cash
  const desk = k.piece(-8.2, 7.05, Math.PI);
  k.block(desk, darkPine, 1.6, 0.05, 0.7, 0, 0.74, 0);
  for (const s of [-1, 1]) k.block(desk, darkPine, 0.45, 0.74, 0.65, s * 0.55, 0, 0);
  k.block(desk, k.std(0x2a3a24, 0.8), 0.32, 0.04, 0.42, 0.35, 0.79, -0.05); // the ledger, open
  k.block(desk, k.std(0xe0d6bc, 0.9), 0.3, 0.012, 0.4, 0.35, 0.83, -0.05);
  k.solid(-9.05, -7.35, 6.7, S, 0, 0.8);
  chair(-8.2, 6.45, Math.PI * 0.95);
  // The desk lamp (not a ceiling bulb: too low and too small to bother shooting, and no light to the men).
  k.rod(desk, steel, 0.06, 0.02, 0.65, 0.79, 0.15);
  k.rod(desk, steel, 0.01, 0.35, 0.65, 0.81, 0.15);
  const deskShade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.1, 0.12, 12, 1, true)), k.std(0x2d3a2a, 0.5, 0.4, { side: THREE.DoubleSide }));
  deskShade.position.set(0.65, 1.15, 0.15);
  desk.add(deskShade);
  k.addLight(new THREE.PointLight(0xffd090, 2.5, 3.5, 1.8), -8.8, 1.05, 6.9);
  // The cork board: the docks drawn out, Dock Seven circled, "midnight" in pencil; notes, a photo of a ship.
  const cork = k.onWall('s', -6.3);
  k.block(cork, darkPine, 1.5, 1.0, 0.03, 0, 1.35, 0.015);
  const boardTex = paint(512, 340, (c, w, h) => {
    c.fillStyle = '#8a6a3e';
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 0.6);
    // The docks: the river and ten piers.
    c.fillStyle = '#e6dcc0';
    c.fillRect(30, 30, 280, 270);
    c.strokeStyle = '#2a3a5a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(60, 30);
    c.bezierCurveTo(80, 120, 60, 200, 90, 300);
    c.stroke();
    c.strokeStyle = '#2a2a2a';
    c.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const y = 50 + i * 24;
      c.beginPath();
      c.moveTo(90, y);
      c.lineTo(160, y);
      c.stroke();
      c.fillStyle = '#2a2a2a';
      c.font = '12px monospace';
      c.fillText(String(i + 1), 168, y + 4);
    }
    c.strokeStyle = '#b01a14';
    c.lineWidth = 4;
    c.beginPath();
    c.ellipse(125, 50 + 6 * 24, 52, 14, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#3a3a3a';
    c.font = 'italic 22px Georgia, serif';
    c.fillText('midnight', 200, 50 + 6 * 24 + 6);
    // Notes and a photo pinned round it.
    c.fillStyle = '#f0e8c8';
    c.fillRect(340, 40, 140, 90);
    c.fillRect(350, 200, 120, 100);
    c.fillStyle = '#2a2a2a';
    c.font = '14px monospace';
    c.fillText('12 CR. "M. PARTS"', 348, 70);
    c.fillText('NO NAMES', 348, 95);
    c.fillStyle = '#4a4a44';
    c.fillRect(360, 210, 100, 70);
    c.fillStyle = '#b01a14';
    for (const [x, y] of [[40, 36], [300, 36], [410, 46], [410, 206]]) {
      c.beginPath();
      c.arc(x, y, 5, 0, Math.PI * 2);
      c.fill();
    }
  });
  tagInteractable('board', k.plane(cork, k.std(0xffffff, 0.9, 0, { map: bag.track(boardTex) }), 1.4, 0.92, 0, 1.85, 0.035));
  // The field telephone (spec 0041; 309's and the tunnel's set): its wire up the wall, along the top of it to the
  // front, and out over the alley door to the street.
  const phone = k.onWall('w', 4.4);
  k.block(phone, black, 0.28, 0.24, 0.14, 0, 1.25, 0.07);
  k.block(phone, steel, 0.24, 0.05, 0.06, 0, 1.49, 0.08); // the handset, on its cradle
  const crank = k.rod(phone, steel, 0.012, 0.09, 0.18, 1.33, 0.07);
  crank.rotation.z = Math.PI / 2;
  tagInteractable('brPhone', phone);
  const wireUp = k.rod(g, black, 0.008, H - 0.3 - 1.49, Wst + 0.02, 1.49, 4.4);
  const wireAlong = k.block(g, black, 0.012, 0.012, 4.4 - N, Wst + 0.02, H - 0.3, (4.4 + N) / 2);
  const wireOut = k.block(g, black, -9.3 - Wst, 0.012, 0.012, (Wst - 9.3) / 2, H - 0.3, N + 0.02);
  for (const w of [wireUp, wireAlong, wireOut]) w.castShadow = false;
  // The steel cabinet against the tin shop's wall, the night's take in a cash box on top.
  const cab = k.piece(-4.45, 4.0, -Math.PI / 2);
  k.block(cab, steel, 0.9, 1.3, 0.5, 0, 0, 0);
  const cashBox = k.block(cab, toolRed, 0.32, 0.12, 0.22, 0, 1.3, 0);
  tagInteractable('brCashBox', cashBox);
  k.solidAt(-4.45, 4.0, 0.5, 0.9, 1.3);

  // ------------------------------------------------------------ the tin shop: the packing bench, a crate half lined
  const packing = bench(-0.6, S - 0.4, Math.PI);
  const goods = new THREE.Group(); // what the bench's prompt lights up: the tin, the iron, the blowlamp
  packing.add(goods);
  for (let i = 0; i < 3; i++) k.block(goods, tin, 0.8, 0.01, 0.6, -0.5 + i * 0.03, 0.95 + i * 0.011, 0.05, (i - 1) * 0.08);
  k.rod(goods, steel, 0.012, 0.28, 0.45, 0.97, -0.1).rotation.z = Math.PI / 2; // the soldering iron
  k.rod(goods, rust, 0.05, 0.22, 0.95, 0.95, 0.1); // the blowlamp
  const flame = k.block(goods, k.std(0x2a4aff, 0.5, 0, { emissive: 0x4a7aff, emissiveIntensity: 1.5 }), 0.03, 0.06, 0.03, 0.95, 1.17, 0.1);
  flame.castShadow = false;
  tagInteractable('brTinning', goods);
  k.solid(-2.1, 0.9, S - 0.8, S, 0, 0.95);
  openCrate(-0.6, 3.4, 0.1, { frost: false, lid: false });
  k.solidAt(-0.6, 3.4, 1.25, 0.85, 1.0);
  const leaning = k.block(g, tin, 0.04, 1.2, 1.0, PCT_X + 0.15, 0, 4.0); // tin sheets against the wall
  leaning.rotation.z = 0.08;

  // ------------------------------------------------------------ the loading bay: the open crate, the hoist, the shutter
  const oc = OPEN_CRATE;
  openCrate(oc.x, oc.z, 0.15, { frost: true, lid: true });
  k.solidAt(oc.x, oc.z, 1.25, 1.0, 0.85);
  // Cold mist curling off it.
  const mistTex = paint(64, 64, (c) => {
    const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(220, 235, 255, 0.5)');
    grad.addColorStop(1, 'rgba(220, 235, 255, 0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 64, 64);
  });
  bag.track(mistTex);
  const mists = Array.from({ length: 5 }, (_, i) => {
    const s = new THREE.Sprite(bag.track(new THREE.SpriteMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.4 })));
    s.scale.setScalar(0.5);
    g.add(s);
    return { s, t: i / 5 };
  });
  // A pallet jack, and the shutter itself, down and chained.
  const jack = k.piece(9.2, -1.0, 0.3);
  k.block(jack, k.std(0xb0401a, 0.6, 0.4), 0.55, 0.08, 1.2, 0, 0.05, 0.2);
  k.rod(jack, black, 0.03, 1.1, 0, 0.1, -0.35).rotation.x = -0.3;
  const sh = k.onWall('e', (SHUTTER.from + SHUTTER.to) / 2, -0.05);
  const sw = SHUTTER.to - SHUTTER.from;
  for (let y = 0.1; y < SHUTTER.y1; y += 0.12) k.block(sh, steel, sw, 0.1, 0.04, 0, y, 0);
  k.block(sh, rust, sw + 0.3, 0.3, 0.3, 0, SHUTTER.y1, 0); // the roll box
  for (const s of [-1, 1]) k.block(sh, rust, 0.08, SHUTTER.y1, 0.1, (s * (sw + 0.08)) / 2, 0, 0);
  const chain = k.std(0x6a6e70, 0.4, 0.8);
  for (let i = 0; i < 8; i++) k.sphere(sh, chain, 0.025, -sw / 2 + 0.1 + i * 0.05, 0.3 + Math.sin(i * 0.6) * 0.06, 0.08);
  k.block(sh, k.std(0x8a7a3a, 0.4, 0.7), 0.08, 0.1, 0.05, -sw / 2 + 0.5, 0.25, 0.1); // the padlock
  // The yard's light under the shutter.
  const leak = k.plane(g, bag.track(new THREE.MeshBasicMaterial({ color: 0x5a6a8a, transparent: true, opacity: 0.35, depthWrite: false })), sw, 0.6, E - 0.3, 0.004, (SHUTTER.from + SHUTTER.to) / 2, 0);
  leak.rotation.set(-Math.PI / 2, 0, Math.PI / 2);

  // ------------------------------------------------------------ the hoist, and the trapdoor under it (spec 0025)
  // An I-beam on the joists from over the open crate to over bare floor: a crate is packed, hoisted, run along the rail,
  // and lowered through the floor. The floor there is a steel plate on hinges, swept clean of the sawdust round it.
  const td = TRAPDOOR;
  const rail = k.block(g, steel, td.x - oc.x + 0.8, 0.16, 0.1, (td.x + oc.x) / 2, H - 0.38, td.z);
  rail.castShadow = false;
  const trolley = k.piece(td.x, td.z);
  k.block(trolley, steel, 0.3, 0.14, 0.2, 0, H - 0.52, 0);
  k.block(trolley, k.std(0x8a2a1a, 0.6, 0.4), 0.26, 0.3, 0.2, 0, H - 0.85, 0); // the chain block, red
  const hoistChain = k.std(0x5a5e60, 0.4, 0.8);
  for (let y = 1.25; y < H - 0.85; y += 0.06) k.sphere(trolley, hoistChain, 0.02, 0.06, y, 0);
  for (let y = 1.6; y < H - 0.85; y += 0.06) k.sphere(trolley, hoistChain, 0.02, -0.06, y, 0); // the hand chain
  k.block(trolley, rust, 0.08, 0.14, 0.03, 0.06, 1.12, 0); // hook
  k.block(g, steel, 1.1, 0.012, 1.1, td.x, 0, td.z); // the plate
  k.block(g, rust, 0.28, 0.02, 0.06, td.x - 0.38, 0.012, td.z); // its ring, flat
  for (const s of [-1, 1]) k.block(g, rust, 0.16, 0.025, 0.08, td.x + 0.52, 0.006, td.z + s * 0.35); // hinges
  const dust = k.std(0x8a7350, 1.0);
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.75 + Math.random() * 0.5;
    k.block(g, dust, 0.2 + Math.random() * 0.3, 0.004, 0.1 + Math.random() * 0.2, td.x + Math.cos(a) * r, 0, td.z + Math.sin(a) * r).rotation.y = a;
  }

  // ------------------------------------------------------------ the bay's far corner: the stove and the cot
  const stove = k.piece(8.0, 6.7);
  k.rod(stove, k.std(0x1a1a1a, 0.6, 0.6), 0.28, 0.85, 0, 0.1, 0);
  for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.block(stove, black, 0.04, 0.12, 0.04, lx, 0, lz);
  k.rod(stove, black, 0.07, H - 0.95, 0, 0.95, 0);
  const grate = k.block(stove, k.std(0xff5a1a, 0.6, 0, { emissive: 0xff4a10, emissiveIntensity: 1.6 }), 0.2, 0.08, 0.02, 0, 0.35, 0.28);
  grate.castShadow = false;
  k.rod(stove, k.std(0x5a5a58, 0.4, 0.6), 0.12, 0.14, 0, 0.95, 0); // a coffee pot
  k.solidAt(8.0, 6.7, 0.6, 0.6, 1.0);
  const stoveLight = k.addLight(new THREE.PointLight(0xff6a2a, 2.2, 3.5, 1.8), 8.0, 0.5, 7.1);
  const cot = k.piece(10.0, 6.2, Math.PI / 2);
  k.block(cot, k.std(0x3a4a3a, 0.7, 0.4), 1.9, 0.05, 0.75, 0, 0.42, 0);
  for (const s of [-1, 1]) for (const t of [-1, 1]) k.block(cot, steel, 0.04, 0.42, 0.04, s * 0.9, 0, t * 0.33);
  k.block(cot, k.std(0x5a4a3a, 0.95), 1.6, 0.12, 0.72, 0.1, 0.47, 0); // a rough blanket
  k.block(cot, k.std(0xd0c8b0, 0.95), 0.4, 0.1, 0.5, -0.7, 0.5, 0); // pillow
  k.solid(9.6, E, 5.2, 7.2, 0, 0.6);

  // ------------------------------------------------------------ light: three bare bulbs, and the dark (6 point lights, none casts shadows)
  k.bulb(ct.x, ct.z, 1.05, 0xffd29a, 8, 3.6); // B1, the card table: the west lane and DC
  k.bulb(-2.7, -2.3, 0.9, 0xffd8a8, 7, 3.6); // B2, the aisle (its north mouth just outside it)
  k.bulb(6.3, 2.9, 0.9, 0xffd8a8, 7, 3.0); // B3, the bay: the crate and the trapdoor
  k.addLight(new THREE.PointLight(0x5a6a8a, 1.2, 6, 1.5), E - 0.6, 0.4, -2.6); // the yard's light under the shutter
  k.addLight(new THREE.HemisphereLight(0x2a2c34, 0x0a0806, 0.6), 0, H, 0);

  // ------------------------------------------------------------ the room's life: the mist, the stove's flicker
  k.every((dt, t) => {
    for (const m of mists) {
      m.t = (m.t + dt * 0.18) % 1;
      const a = m.t * Math.PI * 2;
      m.s.position.set(oc.x + Math.sin(a * 0.7 + m.t * 5) * 0.25, 0.85 + m.t * 0.6, oc.z + Math.cos(a) * 0.15);
      m.s.scale.setScalar(0.35 + m.t * 0.5);
      m.s.material.opacity = 0.35 * Math.sin(m.t * Math.PI);
    }
    stoveLight.intensity = 1.9 + Math.sin(t * 7) * 0.25 + Math.random() * 0.2;
  });
  return { ...k.finish(), cashPile };
}
