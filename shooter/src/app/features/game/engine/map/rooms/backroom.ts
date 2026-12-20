import * as THREE from 'three';
import { ResourceBag, worldBox } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';
import { tagInteractable } from '../../interact-highlight';
import { hyProps, loadProp, PropSizes } from './hy-props';
import { mergeStatic } from '../static-batch';

/**
 * The Eye's back room (spec 0025; a mission in spec 0041; rebuilt as a real stealth space in spec 0053): behind the
 * alley door, the Eye's freight house. 36 × 24 m, six men.
 *
 *    x -18      -12                               6                      18
 * z-12 ┌─▓▓────┬─fuse────[==bench==]─────────────┬──────────────[  D  ]──┐
 *      │arrive │  north lane (dark)              DN  ●bay               │
 *      │locker DVE ●────────────roamer─────────● │   │   ┌truck┐  ●fore ║ shutter
 *      │ rack  │ ▒  R1   R2   R3   R4            │   │   │     │   │    ║
 * z -5 ├─DVS───┤ ▒  ║    ║    ║    ║             │   │   │tarp │   │    │
 *      │chute  │hide     *B2 (cross aisle)       DMain   └─────┘   │    │
 *      │ *B1   DM   ║    ║    ║    ║             │   │             │ J  │
 *      │[card]●│    ║    ║    ║    ║       *B3   │   ●      ●──────●    │
 * z  3 ├──DC───┴wireless─DT1─────────────DT2─────┤        [ E ]         │
 *      │chute        │                  [ H ]    │  [OC]━━rail━━[TD]🔒  │
 *      │☎  counting  │    tin shop               DS       *B5           │
 *      │      cab $  DB        *B4               │                stove │
 *      │[desk] cork key      [==packing==]●tin   │                  cot │
 * z 12 └─────────────┴───────────────────────────┴──────────────────────┘
 *   * bulb (shootable)   ● guard / patrol point   ║ shelving, head high   ▓ alley door
 *
 * He comes in at the north-west, into a vestibule nobody is in: the first thing he has is a room to think in. From it:
 * east into the warehouse (four rows of head-high shelving, a man walking round them), south into the card room, or
 * down the coal chute to the counting room. The trapdoor in the bay is padlocked: the foreman carries the keys, the
 * bookkeeper keeps a spare on his board. Things to work with: the fuse box (the lights go until the roamer mends it),
 * the wireless (men come to turn it down), a locker, a crate and the truck's tarp to hide in, rocks, five bulbs to
 * shoot out.
 */

export const BACKROOM_ORIGIN = { x: -60, z: -280 } as const;

/**
 * The room's own models (spec 0054; tools/blender/backroom_props.py), width × depth × height: the stand-in box each shows
 * until it loads. They are looks only: every solid below is the one spec 0053 laid out, so the stealth plays as tested.
 */
const BACKROOM_PROPS = {
  locker: [1.0, 0.55, 1.95],
  hide_crate: [1.4, 1.2, 1.25],
  rack: [3.0, 0.7, 2.45],
  workbench: [3.0, 0.8, 1.4],
  packing_bench: [3.0, 0.8, 1.4],
  open_crate: [1.2, 0.8, 0.85],
  open_crate_half: [1.2, 0.8, 0.85],
  stove: [0.58, 0.6, 1.0],
  cot: [1.9, 0.75, 0.55],
  hoist: [0.3, 0.3, 1.81],
  pallet_jack: [0.55, 1.2, 1.1],
  truck: [2.4, 6.0, 2.25],
  fuse_box: [0.5, 0.14, 0.65],
  field_phone: [0.28, 0.14, 0.24],
  key_board: [0.6, 0.03, 0.42],
  cash_box: [0.32, 0.22, 0.12],
  chute_door: [0.8, 0.05, 0.7],
  floor_plate: [1.1, 1.1, 0.02],
  padlock: [0.1, 0.05, 0.08],
  shutter: [3.0, 0.1, 2.9],
} as const satisfies PropSizes<string>;
const W = 36;
const D = 24;
const H = 3.4;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const Wst = -W / 2;

const CARD = { x: -15.2, z: -0.8 };
const OPEN_CRATE = { x: 9.5, z: 7.0 };
/** The trapdoor down to the tunnel (tunnel.ts), under the end of the hoist's rail. */
const TRAPDOOR = { x: 14.0, z: 7.0 };
/** The inside walls: the west rooms / the warehouse, the vestibule's floor line, the north half / the south rooms,
 * the counting room / the tin shop, and the west wing / the bay. */
const PW_X = -12;
const PV_Z = -5;
const PS_Z = 3;
const PCT_X = -9;
const PE_X = 6;
/** The doorways through them: along the wall, in room x (PV, PS) or z (PW, PCT, PE). */
const DOORWAYS = {
  /** The vestibule: east into the warehouse's north lane, south into the card room. */
  dve: { from: -10.6, to: -9.4, y1: 2.2 },
  dvs: { from: -16.4, to: -15.2, y1: 2.2 },
  /** The card room: east into the warehouse, south into the counting room. */
  dm: { from: -1.6, to: -0.2, y1: 2.2 },
  dc: { from: -15.6, to: -14.4, y1: 2.2 },
  /** The warehouse's south wall: two doors into the tin shop. */
  dt1: { from: -6.6, to: -5.2, y1: 2.2 },
  dt2: { from: 1.6, to: 3.0, y1: 2.2 },
  /** Counting room / tin shop: the back door. */
  db: { from: 8.6, to: 9.8, y1: 2.2 },
  /** Into the bay: north (dark), the main opening for the pallet jack, south from the tin shop. */
  dn: { from: -11.2, to: -10.0, y1: 2.2 },
  dmain: { from: -3.4, to: -1.0, y1: 2.6 },
  ds: { from: 7.0, to: 8.2, y1: 2.2 },
} as const;
/** The shelving: four rows north to south, each broken by the cross aisle. */
const ROWS = [-9.0, -5.0, -1.0, 3.0] as const;
const ROW_HALF = 0.6;
const ROW_Z = [[-9.4, -5.0], [-3.6, 0.6]] as const;
/** The truck backed into the bay, a tarp over its load. */
const TRUCK = { x0: 9.6, x1: 12.0, z0: -10.5, z1: -4.5 };

const at = (x: number, z: number) => ({ x: BACKROOM_ORIGIN.x + x, z: BACKROOM_ORIGIN.z + z });

export const BACKROOM_SPOTS = {
  arrive: { ...at(-16, -11.1), yaw: Math.PI },
  alleyDoor: at(-16, -11.7),
  /** The door side of the shelving rack: the trench gun the Eye's men keep on it (spec 0031). */
  gunRack: at(-13.85, -6.7),
  cash: at(CARD.x + 0.75, CARD.z + 0.2),
  corkBoard: at(-13.2, 11.3),
  ledger: at(-15.8, 10.7),
  /** The counting room: the field telephone, the cash box, the board the spare key hangs on. */
  phone: at(-17.2, 6.4),
  cashBox: at(-10.2, 5.2),
  keyBoard: at(-10.7, 11.3),
  tinning: at(-2.7, 10.6),
  crate: at(OPEN_CRATE.x, OPEN_CRATE.z - 0.9),
  trapdoor: at(TRAPDOOR.x - 0.9, TRAPDOOR.z),
  shutter: at(E - 0.8, -6.5),
  /** Up the ladder from the tunnel: standing by the open trapdoor, out of every man's cone. */
  fromTunnel: { ...at(TRAPDOOR.x - 1.0, TRAPDOOR.z - 0.2), yaw: Math.PI / 2 },
  /** Spec 0053: the fuse box, the wireless, the three places to hide, and the coal chute's two ends. */
  fuse: at(-10.9, -11.2),
  radio: at(-10.5, 2.3),
  locker: at(-16.9, -8.5),
  hideCrate: at(-10.2, -7.4),
  tarp: at(10.8, -3.9),
  chuteTop: { ...at(-17.2, -6.2), yaw: Math.PI },
  chuteFoot: { ...at(-17.2, 4.1), yaw: Math.PI },
  /** A second pile of rocks (the user's rule: every stealth mission has them), in the warehouse's north lane. */
  rocks: at(0.6, -11.5),
} as const;

/** The six men (spec 0053): two at posts, four on beats, each leg a clear straight line (backroom.spec.ts). */
export const BACKROOM_GUARDS = {
  /** At the card table under its bulb, watching the door to the warehouse; he looks round at the vestibule's now and then. */
  table: { ...at(CARD.x + 0.85, CARD.z + 0.1), facing: -Math.PI / 2 },
  /** The roamer: round the shelving, up one lane and down another. The fuse box is his to mend. */
  aisle: [at(-7, -10.5), at(1, -10.5), at(1, 1.8), at(-7, 1.8)],
  /** The bookkeeper: his desk ↔ the counting room's door. */
  desk: [at(-15.3, 9.9), at(-15.0, 4.3)],
  /** The tinsmith at his bench, his back to the shop. */
  tin: { ...at(-1.5, 10.4), facing: Math.PI },
  /** The bay man (the Thompson): up and down between the truck and the doors from the warehouse. */
  bay: [at(8, -9.5), at(8, 0.5)],
  /** The foreman, the keys on his belt: the shutter, the hoist, the truck's tail, round again. */
  foreman: [at(15, -9), at(15, 2.5), at(10.5, 2.5)],
} as const;

/**
 * The corners a man walks through to get round the walls in here (story/nav.ts): each side of every doorway, the ends
 * and middles of the lanes between the shelving, and a few in each room.
 */
export const BACKROOM_NAV = [
  // Doorways, both sides.
  [-12.8, -10], [-11.2, -10], [-15.8, -5.8], [-15.8, -4.2], [-12.8, -0.9], [-11.2, -0.9], [-15, 2.2], [-15, 3.8],
  [-5.9, 2.2], [-5.9, 3.8], [2.3, 2.2], [2.3, 3.8], [-9.8, 9.2], [-8.2, 9.2], [5.2, -10.6], [6.8, -10.6],
  [5.2, -2.2], [6.8, -2.2], [5.2, 7.6], [6.8, 7.6],
  // The lanes: north end, cross aisle, south end.
  ...[-10.8, -7, -3, 1, 4.8].flatMap((x) => [[x, -10.4], [x, -4.3], [x, 1.8]]),
  // The rooms.
  [-15, -8], [-17, -3], [-17, 0.6], [-13, 7], [-12, 10], [-6, 7.5], [1.4, 6.5], [4.5, 9],
  [8, -9.5], [8, 0.5], [8, 4], [15, -9], [15, 2.5], [10.8, -3.4], [11.4, 5.6], [15.5, 7],
].map(([x, z]) => at(x, z));
/** The house's footprint (world), for the nav and for anything that asks "is he in there". */
export const BACKROOM_BOUNDS = { minX: BACKROOM_ORIGIN.x - W / 2, maxX: BACKROOM_ORIGIN.x + W / 2, minZ: BACKROOM_ORIGIN.z - D / 2, maxZ: BACKROOM_ORIGIN.z + D / 2 } as const;

/** The back room, the card table's cash (hidden once Thomas takes it), and the spare key on its board. */
export interface Backroom extends Room {
  cashPile: THREE.Object3D;
  spareKey: THREE.Object3D;
  /** The padlock on the floor plate: gone once he has opened it. */
  padlock: THREE.Object3D;
}

export function buildBackroom(bag: ResourceBag): Backroom {
  const k = new RoomKit(bag, BACKROOM_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const darkPine = k.std(0x4a3420, 0.85);
  const steel = k.std(0x4a524e, 0.5, 0.6);
  const rust = k.std(0x5a3220, 0.8, 0.4);
  const black = k.std(0x101010, 0.6);
  const tin = k.std(0xb8c0c6, 0.25, 0.85);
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

  // ------------------------------------------------------------ the props (spec 0054): models, each a box until it loads
  /** The untagged ones live here, and are merged by material once they have all loaded (the batcher skips the group). */
  const props = new THREE.Group();
  props.name = 'backroomProps';
  g.add(props);
  const hy = hyProps(k, bag, 'backroom', BACKROOM_PROPS);
  const apt = hyProps(k, bag, 'apartment', { icebox: [0.83, 0.62, 1.45], radio: [0.59, 0.4, 0.95] });
  const off = hyProps(k, bag, 'office', { desk: [1.7, 0.9, 0.78], cabinet: [0.48, 0.7, 1.35] });
  const pub = hyProps(k, bag, 'bar', { card_table: [0.9, 0.9, 0.78], pubchair: [0.42, 0.46, 0.9] });

  // ------------------------------------------------------------ the shell
  // Relief (spec 0054): normal maps worked out from the same pictures, so the bulbs rake across the brick and the slab.
  const floorMat = k.textured(concreteTex, W / 5, D / 5, { roughness: 0.9 });
  reliefFrom(concreteTex, floorMat, 1.2, bag);
  k.floor(floorMat);
  k.ceiling(k.std(0x141210, 0.95));
  k.lid();
  const brick = k.textured(brickTex, 1, 1, { roughness: 0.9 });
  reliefFrom(brickTex, brick, 2.4, bag);
  const SHUTTER = { from: -8.0, to: -5.0, y0: 0, y1: 2.9 };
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
  brickWall(PW_X, N, PW_X, PS_Z, [Dw.dve, Dw.dm]);
  brickWall(Wst, PV_Z, PW_X, PV_Z, [Dw.dvs]);
  brickWall(Wst, PS_Z, PE_X, PS_Z, [Dw.dc, Dw.dt1, Dw.dt2]);
  brickWall(PCT_X, PS_Z, PCT_X, S, [Dw.db]);
  brickWall(PE_X, N, PE_X, S, [Dw.dn, Dw.dmain, Dw.ds]);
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
  trim(false, PW_X, Dw.dve);
  trim(false, PW_X, Dw.dm);
  trim(true, PV_Z, Dw.dvs);
  trim(true, PS_Z, Dw.dc);
  trim(true, PS_Z, Dw.dt1);
  trim(true, PS_Z, Dw.dt2);
  trim(false, PCT_X, Dw.db);
  trim(false, PE_X, Dw.dn);
  trim(false, PE_X, Dw.dmain);
  trim(false, PE_X, Dw.ds);
  // Ceiling joists, and a pipe along them.
  for (let x = Wst + 1; x < E; x += 1.8) k.block(g, darkPine, 0.14, 0.22, D, x, H - 0.22, 0);
  const pipe = k.rod(g, rust, 0.05, W, 0, H - 0.4, S - 0.6);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(0, H - 0.4, S - 0.6);

  // ------------------------------------------------------------ the vestibule: the alley door, coats, the locker, the chute
  // The alley door: heavy, steel-faced, a bar across it from inside.
  const door = k.door('n', -16, k.std(0x3a3f3c, 0.6, 0.5), steel, undefined, 1.0);
  k.block(door, rust, 1.25, 0.08, 0.06, 0, 1.1, 0.16);
  k.block(door, steel, 0.08, 0.2, 0.1, -0.6, 1.04, 0.12);
  k.block(door, steel, 0.08, 0.2, 0.1, 0.6, 1.04, 0.12);
  // Coats on hooks by it, a hat.
  const hooks = k.onWall('w', -10.6);
  k.block(hooks, darkPine, 1.2, 0.08, 0.04, 0, 1.75, 0.02);
  k.block(hooks, k.std(0x1c1a18, 0.9), 0.4, 0.9, 0.16, -0.3, 0.9, 0.1);
  k.block(hooks, k.std(0x2a1f1a, 0.9), 0.38, 0.8, 0.15, 0.25, 0.98, 0.1);
  // A pair of steel lockers, the left one ajar (spec 0053): a man can stand in it. Its door is what lights up.
  hy.prop('locker', -17.55, -8.5, Math.PI / 2, 0, false, props);
  k.solidAt(-17.55, -8.5, 0.5, 1.0, 1.95);
  /** A cast-iron chute door low in the wall: coal came in this way once, and a man can go the same road. */
  const chute = (z: number, id: string) => {
    const c = k.onWall('w', z);
    tagInteractable(id, hy.attach('chute_door', c, 0, 0.1, 0.025));
    k.block(g, k.std(0x0c0c0c, 1), 0.5, 0.004, 0.5, Wst + 0.5, 0, z); // coal dust on the floor under it
  };
  chute(-6.2, 'brChuteTop');
  chute(4.1, 'brChuteFoot');

  // ------------------------------------------------------------ the rack against the vestibule's east wall
  // The angle-iron rack, stocked (its bottom shelf's south end left clear for the pale crate and the gun).
  hy.prop('rack', -13.0, -7.6, -Math.PI / 2, 0, false, props);
  const rack = k.piece(-13.0, -7.6);
  // A pale crate on the bottom shelf behind the trench gun (spec 0034 §4): the gun reads dark on light.
  k.block(rack, k.std(0xa8987a, 0.9), 0.5, 0.55, 0.5, 0, 0.13, 0.9);
  k.solid(-13.35, -12.65, -9.1, -6.1, 0, 2.45);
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
  /** A bench 3 m long, its tool board along the back (−z of its own frame); the packing bench's goods are its own. */
  const bench = (x: number, z: number, rotY: number, packing = false) =>
    hy.prop(packing ? 'packing_bench' : 'workbench', x, z, rotY, 0, false, props);
  /** A crate with its lid off, lined with tin: in the bay frosted, its lid leaning on it; in the tin shop half done. */
  const openCrate = (x: number, z: number, rotY: number, frost: boolean) => {
    const box = hy.prop(frost ? 'open_crate' : 'open_crate_half', x, z, rotY, 0, false, props);
    if (frost) {
      const rime = k.std(0xe6f0ff, 0.6, 0, { emissive: 0x6a7a90, emissiveIntensity: 0.25 });
      for (let i = 0; i < 5; i++) k.block(box, rime, 0.18, 0.04, 0.14, -0.4 + i * 0.2, 0.81, (Math.random() - 0.5) * 0.4);
    }
    return box;
  };

  // ------------------------------------------------------------ the warehouse: fuse box, workbench, the shelving, the wireless
  const fuse = k.onWall('n', -10.9);
  tagInteractable('brFuse', hy.attach('fuse_box', fuse, 0, 1.4, 0.07)); // the main switch on its side, the conduit up
  bench(-2.0, N + 0.4, 0); // the workbench: a vise, a toolbox, a crowbar, the tool board
  k.solid(-3.5, -0.5, N, N + 0.8, 0, 0.95);
  // Every stacked crate (some ninety) is one instance of one model (spec 0054): two draw calls for all of them.
  const crates: THREE.Matrix4[] = [];
  const yUp = new THREE.Vector3(0, 1, 0);
  const stack = (x0: number, x1: number, z0: number, z1: number, tiers: number) => {
    const cw = (x1 - x0) / Math.round((x1 - x0) / 1.1);
    const cd = (z1 - z0) / Math.round((z1 - z0) / 0.9);
    for (let t = 0; t < tiers; t++)
      for (let x = x0; x < x1 - 0.01; x += cw)
        for (let z = z0; z < z1 - 0.01; z += cd) {
          if (t > 0 && Math.random() < 0.2) continue;
          const turn = new THREE.Quaternion().setFromAxisAngle(yUp, (Math.random() - 0.5) * 0.06);
          crates.push(new THREE.Matrix4().compose(new THREE.Vector3(x + cw / 2, t * 0.9, z + cd / 2), turn, new THREE.Vector3(cw - 0.04, 0.88, cd - 0.04)));
        }
    k.solid(x0, x1, z0, z1, 0, tiers * 0.9);
  };
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const im = new THREE.InstancedMesh(geo, mat, crates.length);
    crates.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = im.receiveShadow = true;
    im.userData['noBatch'] = true;
    g.add(im);
    return im;
  };
  // Four rows, two crates high: a standing man is hidden behind them, and the lanes between are the way through.
  for (const x of ROWS) for (const [z0, z1] of ROW_Z) stack(x - ROW_HALF, x + ROW_HALF, z0, z1, 2);
  // A big crate on its side in the west lane, its lid off: room for a man (spec 0053).
  tagInteractable('brHideCrate', hy.prop('hide_crate', -11.3, -7.4, Math.PI / 2, 0, false)); // its mouth to the lane
  k.solidAt(-11.3, -7.4, 1.2, 1.4, 1.25);
  // The wireless on a table at the south lane's west end: a walnut set, its dial lit.
  tagInteractable('brRadio', apt.prop('radio', -11.4, 2.4, Math.PI / 2, 0, false)); // the console set (Thomas has one too)
  k.solidAt(-11.4, 2.4, 0.8, 0.6, 1.15);
  // Loose rocks swept against the north wall (chapter1 makes the pile itself; this is the broken brick they came from).
  for (let i = 0; i < 5; i++) k.block(g, k.std(0x5a2f22, 0.95), 0.2, 0.07, 0.1, 0.3 + i * 0.22, 0, N + 0.25 + (i % 2) * 0.12, i * 0.7);

  // ------------------------------------------------------------ the card table (the card room), and its chairs
  const ct = CARD;
  pub.prop('card_table', ct.x, ct.z, 0, 0, false, props); // the Last Call's, which the Eye's men would know
  k.solidAt(ct.x, ct.z, 1.1, 0.8, 0.78);
  const chair = (x: number, z: number, rotY: number, tipped = false) => {
    const c = pub.prop('pubchair', x, z, rotY, 0, false, props);
    if (tipped) {
      c.rotation.z = Math.PI / 2;
      c.position.y = 0.22;
    }
    if (!tipped) k.solidAt(x, z, 0.42, 0.42, 0.5);
  };
  chair(ct.x - 0.75, ct.z, -Math.PI / 2);
  chair(ct.x, ct.z + 0.6, Math.PI);
  chair(ct.x + 0.1, ct.z - 0.75, 0.3, true); // knocked over: somebody got up in a hurry
  // An icebox and a crate of empties against the card room's west wall.
  apt.prop('icebox', Wst + 0.36, -4.4, Math.PI / 2, 0, false, props);
  k.solidAt(Wst + 0.36, -4.4, 0.62, 0.83, 1.45);
  // Cards, a pile of cash, a bottle, two glasses, a full ashtray.
  const cardMat = k.std(0xeee8d8, 0.7);
  for (let i = 0; i < 9; i++) {
    const c = k.block(g, cardMat, 0.07, 0.004, 0.1, ct.x + (Math.random() - 0.5) * 0.7, 0.785 + i * 0.001, ct.z + (Math.random() - 0.5) * 0.45);
    c.rotation.y = Math.random() * Math.PI;
  }
  const cash = k.std(0x6f8a5a, 0.85);
  const cashPile = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const b = k.block(cashPile, cash, 0.15, 0.012, 0.07, (Math.random() - 0.5) * 0.08, i * 0.012, (Math.random() - 0.5) * 0.06);
    b.rotation.y = (Math.random() - 0.5) * 0.6;
  }
  cashPile.position.set(ct.x + 0.3, 0.785, ct.z + 0.15);
  g.add(cashPile);
  tagInteractable('cash', cashPile);
  const glass = k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 });
  k.rod(g, k.std(0x5a2a08, 0.1, 0, { transparent: true, opacity: 0.8 }), 0.045, 0.28, ct.x - 0.35, 0.785, ct.z - 0.2);
  k.rod(g, glass, 0.035, 0.09, ct.x - 0.15, 0.785, ct.z - 0.25);
  k.rod(g, glass, 0.035, 0.09, ct.x + 0.1, 0.785, ct.z + 0.28);
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.065, 0.03, ct.x - 0.4, 0.785, ct.z + 0.2);

  // ------------------------------------------------------------ the counting room: desk, ledger, cork board, telephone, cash, the key
  const desk = off.prop('desk', -15.5, 11.55, 0, 0, false, props); // the office's partners' desk: Hart's taste, not his
  k.block(desk, k.std(0x2a3a24, 0.8), 0.32, 0.04, 0.42, -0.35, 0.78, 0.05); // the ledger, open
  k.block(desk, k.std(0xe0d6bc, 0.9), 0.3, 0.012, 0.4, -0.35, 0.82, 0.05);
  k.solid(-16.35, -14.65, 11.2, S, 0, 0.8);
  chair(-15.5, 10.95, Math.PI * 0.05);
  // The desk lamp (not a ceiling bulb: too low and too small to bother shooting, and no light to the men).
  k.rod(desk, steel, 0.06, 0.02, -0.65, 0.78, -0.15);
  k.rod(desk, steel, 0.01, 0.35, -0.65, 0.8, -0.15);
  const deskShade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.1, 0.12, 12, 1, true)), k.std(0x2d3a2a, 0.5, 0.4, { side: THREE.DoubleSide }));
  deskShade.position.set(-0.65, 1.15, -0.15);
  desk.add(deskShade);
  k.addLight(new THREE.PointLight(0xffd090, 2.5, 3.5, 1.8), -16.1, 1.05, 11.4);
  // Filing cabinets inside the door: they screen the chute's foot from the desk.
  for (let i = 0; i < 3; i++) off.prop('cabinet', -16.2, 3.64 + i * 0.48, Math.PI / 2, 0, false, props);
  k.solid(-16.55, -15.85, 3.4, 4.85, 0, 1.35);
  // The cork board: the docks drawn out, Dock Seven circled, "midnight" in pencil; notes, a photo of a ship.
  const cork = k.onWall('s', -13.2);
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
  // The key board beside it: hooks, most of them empty, and the spare to the floor plate on a brass tag.
  const keys = k.onWall('s', -10.7);
  hy.attach('key_board', keys, 0, 1.3, 0.015);
  const spareKey = new THREE.Group();
  k.block(spareKey, k.std(0xc8a040, 0.35, 0.8), 0.03, 0.11, 0.008, 0, 0, 0);
  k.block(spareKey, k.std(0xc8a040, 0.35, 0.8), 0.06, 0.05, 0.008, 0, 0.11, 0);
  spareKey.position.set(0.048, 1.45, 0.05); // on the fourth hook
  keys.add(spareKey);
  tagInteractable('brKeyBoard', spareKey);
  // The field telephone (spec 0041; 309's and the tunnel's set): its wire up the wall, along the top of it to the
  // front, and out over the alley door to the street.
  const phone = k.onWall('w', 6.4);
  hy.attach('field_phone', phone, 0, 1.25, 0.07); // the leather case, the handset on top, the crank
  tagInteractable('brPhone', phone);
  const wireUp = k.rod(g, black, 0.008, H - 0.3 - 1.49, Wst + 0.02, 1.49, 6.4);
  const wireAlong = k.block(g, black, 0.012, 0.012, 6.4 - N, Wst + 0.02, H - 0.3, (6.4 + N) / 2);
  const wireOut = k.block(g, black, -16 - Wst, 0.012, 0.012, (Wst - 16) / 2, H - 0.3, N + 0.02);
  for (const w of [wireUp, wireAlong, wireOut]) w.castShadow = false;
  // The steel cabinet against the tin shop's wall, the night's take in a cash box on top.
  const cab = k.piece(-9.45, 5.2, -Math.PI / 2, props);
  for (const s of [-1, 1]) off.attach('cabinet', cab, s * 0.24, 0, 0); // two of the office's cabinets, side by side
  tagInteractable('brCashBox', hy.attach('cash_box', cab, 0, 1.35, 0));
  k.solidAt(-9.45, 5.2, 0.5, 0.9, 1.3);

  // ------------------------------------------------------------ the tin shop: the packing bench, a crate half lined
  const packing = bench(-1.5, S - 0.4, Math.PI, true);
  const goods = new THREE.Group(); // what the bench's prompt lights up: the tin, the iron, the blowlamp
  packing.add(goods);
  for (let i = 0; i < 3; i++) k.block(goods, tin, 0.8, 0.01, 0.6, -0.5 + i * 0.03, 0.95 + i * 0.011, 0.05, (i - 1) * 0.08);
  k.rod(goods, steel, 0.012, 0.28, 0.45, 0.97, -0.1).rotation.z = Math.PI / 2; // the soldering iron
  k.rod(goods, rust, 0.05, 0.22, 0.95, 0.95, 0.1); // the blowlamp
  const flame = k.block(goods, k.std(0x2a4aff, 0.5, 0, { emissive: 0x4a7aff, emissiveIntensity: 1.5 }), 0.03, 0.06, 0.03, 0.95, 1.17, 0.1);
  flame.castShadow = false;
  tagInteractable('brTinning', goods);
  k.solid(-3.0, 0, S - 0.8, S, 0, 0.95);
  openCrate(-5.0, 6.0, 0.1, false);
  k.solidAt(-5.0, 6.0, 1.25, 0.85, 1.0);
  stack(3.4, 5.6, 4.7, 5.6, 1); // H: low cover inside the east door
  stack(-8.6, -7.5, 10.4, 11.6, 2); // lined crates waiting, in the corner by the back door
  const leaning = k.block(g, tin, 0.04, 1.2, 1.0, PCT_X + 0.15, 0, 5.0); // tin sheets against the wall
  leaning.rotation.z = 0.08;

  // ------------------------------------------------------------ the loading bay: the truck, the open crate, the hoist, the shutter
  const T = TRUCK;
  // The flatbed, nose to the north wall, its load under a tarp; the tarp's loose flap at the tail is the hiding place.
  hy.prop('truck', (T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2, 0, 0, false, props);
  k.solid(T.x0, T.x1, T.z0, T.z1, 0, 2.25);
  stack(13.0, 16.3, -11.8, -10.4, 2); // D, the north-east corner
  stack(12.5, 14.3, 3.6, 5.0, 2); // E: the hiding stack, between the foreman's beat and the hoist
  stack(16.2, 17.8, -3.5, -1.7, 1); // J, waiting by the shutter
  const oc = OPEN_CRATE;
  openCrate(oc.x, oc.z, 0.15, true);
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
  hy.prop('pallet_jack', 16.5, 1.0, 0.3, 0, false, props);
  const sh = k.onWall('e', (SHUTTER.from + SHUTTER.to) / 2, -0.05);
  const sw = SHUTTER.to - SHUTTER.from;
  hy.attach('shutter', sh, 0, 0, 0); // down, its chain padlocked to the guide
  // The yard's light under the shutter (a glow on the floor only: no light of its own, spec 0053's budget).
  const leak = k.plane(g, bag.track(new THREE.MeshBasicMaterial({ color: 0x5a6a8a, transparent: true, opacity: 0.35, depthWrite: false })), sw, 0.6, E - 0.3, 0.004, (SHUTTER.from + SHUTTER.to) / 2, 0);
  leak.rotation.set(-Math.PI / 2, 0, Math.PI / 2);

  // ------------------------------------------------------------ the hoist, and the trapdoor under it (spec 0025)
  // An I-beam on the joists from over the open crate to over bare floor: a crate is packed, hoisted, run along the rail,
  // and lowered through the floor. The floor there is a steel plate on hinges, swept clean of the sawdust round it,
  // and (spec 0053) padlocked to a ring in the concrete.
  const td = TRAPDOOR;
  const rail = k.block(g, steel, td.x - oc.x + 0.8, 0.16, 0.1, (td.x + oc.x) / 2, H - 0.38, td.z);
  rail.castShadow = false;
  hy.prop('hoist', td.x, td.z, 0, H - 0.38 - 1.83, false, props); // the trolley under the rail, the red chain block
  hy.prop('floor_plate', td.x, td.z, 0, 0, false, props); // the tread plate, its ring and its hinges
  const padlock = new THREE.Group();
  hy.attach('padlock', padlock, 0, 0, 0);
  padlock.position.set(td.x - 0.58, 0.014, td.z);
  g.add(padlock);
  tagInteractable('trapdoor', padlock);
  const dust = k.std(0x8a7350, 1.0);
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.75 + Math.random() * 0.5;
    k.block(g, dust, 0.2 + Math.random() * 0.3, 0.004, 0.1 + Math.random() * 0.2, td.x + Math.cos(a) * r, 0, td.z + Math.sin(a) * r).rotation.y = a;
  }

  // ------------------------------------------------------------ the bay's far corner: the stove and the cot
  const stove = hy.prop('stove', 16.5, 11.2, Math.PI, 0, false, props); // a pot-belly, its fire door to the room
  k.rod(stove, black, 0.07, H - 1.0, 0, 1.0, 0); // the flue
  k.solidAt(16.5, 11.2, 0.6, 0.6, 1.0);
  const stoveLight = k.addLight(new THREE.PointLight(0xff6a2a, 2.2, 3.5, 1.8), 16.5, 0.5, 10.8);
  hy.prop('cot', 17.5, 9.0, Math.PI / 2, 0, false, props); // an army cot, a rough blanket
  k.solid(17.1, E, 8.0, 10.0, 0, 0.6);

  // ------------------------------------------------------------ light: five bare bulbs, and the dark between them (7 point lights, none casts shadows)
  k.bulb(ct.x, ct.z, 1.05, 0xffd29a, 8, 3.6); // B1, the card table
  k.bulb(-3.0, -4.3, 0.9, 0xffd8a8, 7, 3.4); // B2, where the cross aisle meets the middle lane
  k.bulb(3.6, 1.9, 0.9, 0xffd8a8, 7, 3.2); // B3, the south lane's east end: the way to the bay's main opening
  k.bulb(-1.5, 9.6, 0.9, 0xffd8a8, 7, 3.2); // B4, over the tinsmith's bench
  k.bulb(11.8, 6.5, 0.9, 0xffd8a8, 7, 3.0); // B5, the bay: the crate and the trapdoor
  k.addLight(new THREE.HemisphereLight(0x2a2c34, 0x0a0806, 0.6), 0, H, 0);

  // ------------------------------------------------------------ dressing (spec 0054): nothing to walk into, a little to read
  dress(k, g, bag, { truck: T, trapdoor: td, openCrate: oc });

  // ------------------------------------------------------------ the models: the crates, then everything, then one merge
  const crateStandIn = instanced(bag.track(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), crate);
  const crateModel = loadProp('backroom', 'crate')
    .then((scene) => {
      scene.updateMatrixWorld(true);
      let parts = 0;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        const geo = bag.track(m.geometry.clone().applyMatrix4(m.matrixWorld));
        instanced(geo, m.material.name === 'crate_face' ? crate : bag.track(m.material));
        parts++;
      });
      if (parts) crateStandIn.removeFromParent();
    })
    .catch(() => undefined);
  const onModel = (name: string, model: THREE.Object3D) => {
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material) && m.material.name === 'crate_face') m.material = crate; // the stencilled pine
    });
    // What lights up when he can use it: the locker's open door, the tarp's loose flap (not the whole truck).
    if (name === 'locker') tagNamed('brLocker', model, 'doorHinge');
    if (name === 'truck') tagNamed('brTarp', model, 'tarp');
  };
  void Promise.all([hy.load(onModel), apt.load(), off.load(), pub.load(), crateModel]).then(() => mergeProps(props, bag));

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
  return { ...k.finish(), cashPile, spareKey, padlock };
}

/** Tags the node `name` of a loaded model for interactable `id`'s highlight (the whole model if it has none). */
function tagNamed(id: string, model: THREE.Object3D, name: string): void {
  tagInteractable(id, model.getObjectByName(name) ?? model);
}

/**
 * Once every model is in (spec 0054): the materials that are the same colour of the same thing become one, and the props'
 * meshes are merged by material, so forty-odd models cost a few dozen draw calls, not a few hundred. Tagged meshes (the
 * highlight patches them) and anything hidden are left alone.
 */
function mergeProps(props: THREE.Object3D, bag: ResourceBag): void {
  if (!props.parent) return; // the room was torn down first
  const same = new Map<string, THREE.Material>();
  props.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const s = m.material as THREE.MeshStandardMaterial;
    const key = `${s.name}|${s.color?.getHexString()}|${s.roughness}|${s.metalness}|${s.emissive?.getHexString()}|${s.map?.uuid ?? ''}|${s.side}`;
    const first = same.get(key);
    if (first) m.material = first;
    else same.set(key, s);
  });
  mergeStatic(props, { bag, ignoreNames: true });
}

/**
 * Relief for a painted wall or floor: a normal map from the picture's brightness (mortar and cracks are dark, so they
 * sink). Worked out once, on a canvas the size of the picture; nothing if there is no canvas (the tests).
 */
function reliefFrom(src: THREE.Texture, mat: THREE.MeshStandardMaterial, strength: number, bag: ResourceBag): void {
  const img = src.image as HTMLCanvasElement | undefined;
  if (!img || typeof img.getContext !== 'function' || typeof document === 'undefined') return;
  const w = img.width;
  const h = img.height;
  const from = img.getContext('2d')?.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!from || !ctx) return;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (from[i * 4] * 0.3 + from[i * 4 + 1] * 0.59 + from[i * 4 + 2] * 0.11) / 255;
  const at = (x: number, y: number) => lum[((y + h) % h) * w + ((x + w) % w)];
  const px = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      px.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      px.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      px.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      px.data[i + 3] = 255;
    }
  ctx.putImageData(px, 0, 0);
  const n = bag.track(new THREE.CanvasTexture(out));
  n.wrapS = n.wrapT = THREE.RepeatWrapping;
  n.repeat.copy(src.repeat);
  mat.normalMap = n;
  mat.normalScale.set(1, 1);
  mat.needsUpdate = true;
}

/**
 * The dressing (spec 0054): an oil stain under the truck, the tally chalked by the open crate, a calendar over the cot,
 * a clock in the card room stopped at a quarter to twelve, a NO SMOKING sign nobody reads, the cables to the bulbs.
 * Flat things and thin rods: no solids, a handful of draw calls.
 */
function dress(
  k: RoomKit,
  g: THREE.Group,
  bag: ResourceBag,
  at: { truck: { x0: number; x1: number; z0: number; z1: number }; trapdoor: { x: number; z: number }; openCrate: { x: number; z: number } },
): void {
  const decal = (t: THREE.Texture, opacity = 1) =>
    bag.track(new THREE.MeshStandardMaterial({ map: bag.track(t), transparent: true, opacity, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  const onFloor = (m: THREE.Material, w: number, d: number, x: number, z: number, turn = 0) => {
    const p = k.plane(g, m, w, d, x, 0.006, z);
    p.rotation.set(-Math.PI / 2, 0, turn);
    p.castShadow = false;
    p.receiveShadow = true;
    return p;
  };
  // Oil under the truck's engine and its axle.
  const oil = paint(128, 256, (c, w, h) => {
    for (const [y, r] of [[0.2, 0.42], [0.62, 0.3], [0.85, 0.22]] as const) {
      const grad = c.createRadialGradient(w / 2, h * y, 0, w / 2, h * y, w * r);
      grad.addColorStop(0, 'rgba(6, 6, 5, 0.85)');
      grad.addColorStop(1, 'rgba(6, 6, 5, 0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h);
    }
  });
  const T = at.truck;
  onFloor(decal(oil), T.x1 - T.x0 - 0.2, T.z1 - T.z0 - 0.4, (T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2);
  // A tally in chalk by the open crate: crates packed tonight (the clue is the count; nothing to pick up).
  const tally = paint(256, 128, (c) => {
    c.strokeStyle = 'rgba(230, 226, 210, 0.85)';
    c.lineWidth = 4;
    c.lineCap = 'round';
    const group = (x0: number, n: number) => {
      for (let i = 0; i < Math.min(n, 4); i++) {
        c.beginPath();
        c.moveTo(x0 + i * 14, 30 + Math.random() * 4);
        c.lineTo(x0 + i * 14 + 3, 92 + Math.random() * 4);
        c.stroke();
      }
      if (n === 5) {
        c.beginPath();
        c.moveTo(x0 - 8, 80);
        c.lineTo(x0 + 52, 40);
        c.stroke();
      }
    };
    group(20, 5);
    group(90, 5);
    group(160, 2);
    c.font = 'bold 22px monospace';
    c.fillStyle = 'rgba(230, 226, 210, 0.8)';
    c.fillText('12', 210, 70);
  });
  onFloor(decal(tally, 0.9), 0.9, 0.45, at.openCrate.x - 1.15, at.openCrate.z + 0.2, 0.1);
  // A calendar over the cot: a girl on a beach, the month, a date ringed in red.
  const cal = paint(128, 180, (c, w, h) => {
    c.fillStyle = '#d8ccb0';
    c.fillRect(0, 0, w, h);
    const sky = c.createLinearGradient(0, 0, 0, h * 0.55);
    sky.addColorStop(0, '#6a8aa0');
    sky.addColorStop(1, '#d8c090');
    c.fillStyle = sky;
    c.fillRect(8, 8, w - 16, h * 0.5);
    c.fillStyle = '#8a3a2a';
    c.beginPath();
    c.ellipse(w * 0.55, h * 0.36, 9, 22, 0.2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#2a2a2a';
    c.font = 'bold 14px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('OCTOBER', w / 2, h * 0.62);
    c.font = '9px monospace';
    for (let r = 0; r < 5; r++) for (let d = 0; d < 7; d++) c.fillText(String(r * 7 + d + 1).padStart(2, ' '), 14 + d * 16.5, h * 0.7 + r * 11);
    c.strokeStyle = '#b01a14';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(14 + 3 * 16.5, h * 0.7 + 2 * 11 - 3, 7, 0, Math.PI * 2);
    c.stroke();
    grime(c, w, h, 0.6);
  });
  const calWall = k.onWall('s', 15.6);
  k.plane(calWall, k.std(0xffffff, 0.9, 0, { map: bag.track(cal) }), 0.42, 0.6, 0, 1.75, 0.02).castShadow = false;
  // The card room's clock, stopped at a quarter to twelve.
  const clock = paint(128, 128, (c, w, h) => {
    c.fillStyle = '#e8dfc8';
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#1a1a1a';
    c.lineWidth = 5;
    c.stroke();
    c.fillStyle = '#1a1a1a';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.fillRect(w / 2 + Math.sin(a) * 48 - 2, h / 2 - Math.cos(a) * 48 - 2, 4, 4);
    }
    const hand = (a: number, len: number, wd: number) => {
      c.lineWidth = wd;
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w / 2 + Math.sin(a) * len, h / 2 - Math.cos(a) * len);
      c.stroke();
    };
    hand(((11 + 45 / 60) / 12) * Math.PI * 2, 28, 5);
    hand((45 / 60) * Math.PI * 2, 42, 3);
    grime(c, w, h, 0.5);
  });
  const clockWall = k.onWall('w', -1.2);
  const face = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.17, 24)), k.std(0xffffff, 0.6, 0, { map: bag.track(clock) }));
  face.position.set(0, 2.25, 0.035);
  face.castShadow = false;
  clockWall.add(face);
  const rim = k.rod(clockWall, k.std(0x2a1c12, 0.5), 0.185, 0.04, 0, 2.25, 0.015);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 2.25, 0.015);
  // NO SMOKING, stencilled on a tin plate by the shelving (a cigar was smoked here anyway: the detective's trace).
  const sign = paint(256, 96, (c, w, h) => {
    c.fillStyle = '#b8a070';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a1a12';
    c.font = 'bold 40px monospace';
    c.textAlign = 'center';
    c.fillText('NO SMOKING', w / 2, h / 2 + 8);
    c.font = '14px monospace';
    c.fillText('BY ORDER', w / 2, h - 12);
    grime(c, w, h, 1.2);
  });
  const signWall = k.onWall('n', 4.0);
  k.plane(signWall, k.std(0xffffff, 0.7, 0.3, { map: bag.track(sign) }), 0.75, 0.28, 0, 2.15, 0.015).castShadow = false;
  // Cloth-covered cable under the joists, from the fuse box's corner to the bulbs' runs.
  const cable = k.std(0x141414, 0.7);
  const along = k.block(g, cable, 30.5, 0.02, 0.02, -10.9 + 15.25, 3.3, -11.75);
  const across = k.block(g, cable, 0.02, 0.02, 21, -3.0, 3.3, -1.25);
  const across2 = k.block(g, cable, 0.02, 0.02, 21, 11.8, 3.3, -1.25);
  for (const c of [along, across, across2]) c.castShadow = false;
}
