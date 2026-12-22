import * as THREE from 'three';
import { ResourceBag } from '../kit';
import type { ShootableLight } from '../lights';
import type { RoomPerson } from './bar';
import { grime, letters, paint, Room, RoomKit } from './room-kit';
import { OUTLOOKS } from './outlook';
import { buildAlleyView, buildStreetView } from './street-view';
import { tagInteractable } from '../../interact-highlight';

/**
 * The Riverside's third floor (spec 0026): the corridor, and room 305, searched and smashed.
 *
 *            302          304          306          308          310
 *   ┌──┬────╥────────────╥────────────╥────────────╥────────────╥───────┐
 *   │▤ │stairs  hose    · ·  runner  · · · · · · · · · · · tray  cart  ▥│ window,
 *   │  └──╨───────────────╨────────┬──╨/─┬──────────────╨─────────────╨──┤ fire escape
 *  lift      301          303       │ 305 │       307           309
 *                                   │ wardrobe     │
 *                                   │ dresser  lamp │
 *                                   │   bed (eye)  ▥│ window (open)
 *                                   └───────────────┘
 *
 * He comes up in the elevator (or by the stairs) at the west end. The corridor runs east to the window and the fire
 * escape; its doors are the rooms' (each with its brass number and a transom over it, some lit). 305's door has been
 * kicked in and hangs off one hinge. Inside, the room has been taken apart: the mattress slashed, the drawers out, the
 * wardrobe emptied, a lamp on the floor still burning, and the red eye painted over the bed. The window is open on the
 * fire escape, rain blowing in, and bare wet footprints go to it from the bed.
 */

// Interior east = world west (spec 0032): the building stands on the south row and faces north. 309 is its west corner.
export const HOTEL_FLOOR_ORIGIN = { x: 10, z: -540 } as const;
const W = 24;
const D = 8;
const H = 3.1;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const WW = -W / 2;
/** The corridor's south wall, and room 305 (x R0..R1, from the corridor to the outside wall). */
const CZ = -1.4;
/** The corridor's middle. */
const CC = (-4 + CZ) / 2;
const R0 = 0;
const R1 = 5.6;
const DOOR305 = 2.4;
const BED = { x: 1.6, z: 3.0 };
const WIN = { from: 3.2, to: 4.6, y0: 0.75, y1: 2.45 };
/** 309, the Eye's watch room at the east end (spec 0027): x R9..E, behind a locked door. */
const R9 = 8.8;
const DOOR309 = 10.4;
const WIN309 = { from: 10.0, to: 11.0, y0: 0.9, y1: 2.4 };

const at = (x: number, z: number) => ({ x: HOTEL_FLOOR_ORIGIN.x + x, z: HOTEL_FLOOR_ORIGIN.z + z });

/** Where things are, in world coordinates. */
/** The floor's footprint (world), for the ways round it (story/nav.ts). */
export const HOTEL_FLOOR_BOUNDS = { minX: HOTEL_FLOOR_ORIGIN.x - W / 2, maxX: HOTEL_FLOOR_ORIGIN.x + W / 2, minZ: HOTEL_FLOOR_ORIGIN.z - D / 2, maxZ: HOTEL_FLOOR_ORIGIN.z + D / 2, y: 0 } as const;

export const HOTEL_FLOOR_SPOTS = {
  /** Out of the elevator, looking down the corridor (east). */
  fromElevator: { ...at(WW + 1.0, CC), yaw: -Math.PI / 2 },
  elevator: at(WW + 0.6, CC),
  /** Out of the stairwell door. */
  fromStairs: { ...at(WW + 1.6, CC - 0.1), yaw: -Math.PI / 2 },
  stairs: at(WW + 1.0, N + 0.5),
  door305: at(DOOR305, CZ - 0.5),
  underBed: at(BED.x + 0.95, BED.z - 0.3),
  eye: at(BED.x, BED.z - 0.4),
  window: at((WIN.from + WIN.to) / 2, S - 0.5),
  dresser: at(R0 + 0.65, 0.4),
  wardrobe: at(R1 - 0.75, -0.6),
  lamp: at(3.0, 1.4),
  sink: at(R1 - 0.6, 2.3),
  footprints: at(2.9, 2.6),
  tray: at(9.6, CZ - 0.45),
  maidCart: at(8.6, N + 0.7),
  housePhone: at(WW + 1.6, N + 0.45),
  hose: at(-6.0, N + 0.45),
  corridorWindow: at(E - 0.5, CC),
  // 309 (spec 0027): the locked door from the corridor, and what is inside.
  door309: at(DOOR309, CZ - 0.5),
  inside309: { ...at(DOOR309, CZ + 0.75), yaw: Math.PI },
  exit309: at(DOOR309, CZ + 0.45),
  watchLog: at(9.75, 1.2),
  photos309: at(E - 0.55, 1.6),
  binoculars: at((WIN309.from + WIN309.to) / 2, S - 0.55),
  phone309: at(R9 + 0.45, 2.9),
  envelope: at(E - 0.6, 3.3),
} as const;

/** The maid on her night round, by her cart, keeping well out of it. */
export const HOTEL_FLOOR_PEOPLE: readonly RoomPerson[] = [{ name: 'maid', role: 'walker', clip: 'idle', ...at(8.0, N + 0.95), yaw: -Math.PI / 2 - 0.4 }];

/** The Eye's two "cousins" searching 305 (spec 0026), and the third man keeping the corridor. */
export const HOTEL_FLOOR_GUARDS = {
  dresser: at(1.4, 0.2),
  /** The man in the hall walks it, end to end (spec 0027). */
  hallBeat: [at(10.6, CC), at(1.6, CC)],
  window: at(4.4, 2.4),
  corridor: at(4.6, CZ - 0.9),
} as const;

export function buildHotelFloor(bag: ResourceBag): Room {
  const k = new RoomKit(bag, HOTEL_FLOOR_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials and textures
  const walnut = k.std(0x2e1a0e, 0.45);
  const darkWood = k.std(0x1a0e07, 0.55);
  const brass = k.std(0xc09a52, 0.3, 0.85);
  const oldBrass = k.std(0x8a6a34, 0.45, 0.8);
  const iron = k.std(0x1c1c1c, 0.55, 0.6);
  const whiteIron = k.std(0xd8d4c8, 0.5, 0.3);
  const cream = k.std(0xe6dcc4, 0.75);
  const linen = k.std(0xd8d2c2, 0.95, 0, { side: THREE.DoubleSide });
  const black = k.std(0x0d0d0d, 0.5);
  const stripeTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#6a6448';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(40, 50, 30, 0.35)';
      c.fillRect(x, 0, 12, h);
      c.fillStyle = 'rgba(200, 180, 120, 0.18)';
      c.fillRect(x + 18, 0, 3, h);
    }
    // Small roses in the broad stripes.
    for (let x = 6; x < w; x += 32)
      for (let y = 10; y < h; y += 40) {
        c.fillStyle = 'rgba(120, 40, 40, 0.35)';
        c.beginPath();
        c.arc(x, y + ((x / 32) % 2) * 20, 3, 0, Math.PI * 2);
        c.fill();
      }
    grime(c, w, h, 1.4);
  });
  const boardsTex = paint(256, 512, (c, w, h) => {
    for (let x = 0; x < w; x += 32) {
      const v = 70 + Math.random() * 20;
      c.fillStyle = `rgb(${v}, ${v * 0.68}, ${v * 0.42})`;
      c.fillRect(x, 0, 32, h);
      c.fillStyle = 'rgba(0, 0, 0, 0.6)';
      c.fillRect(x, 0, 2, h);
      const joint = Math.random() * h;
      c.fillRect(x, joint, 32, 2);
    }
    grime(c, w, h, 1.5);
  });
  const corridorRunner = paint(128, 512, (c, w, h) => {
    c.fillStyle = '#3a1a1c';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a5a2a';
    c.fillRect(8, 0, 5, h);
    c.fillRect(w - 13, 0, 5, h);
    for (let y = 0; y < h; y += 48) {
      c.fillStyle = 'rgba(122, 90, 42, 0.45)';
      c.beginPath();
      c.arc(w / 2, y + 24, 14, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(58, 26, 28, 1)';
      c.beginPath();
      c.arc(w / 2, y + 24, 8, 0, Math.PI * 2);
      c.fill();
    }
    const wear = c.createLinearGradient(0, 0, w, 0);
    wear.addColorStop(0.25, 'rgba(80, 70, 60, 0)');
    wear.addColorStop(0.5, 'rgba(80, 70, 60, 0.5)');
    wear.addColorStop(0.75, 'rgba(80, 70, 60, 0)');
    c.fillStyle = wear;
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 1.4);
  });
  const ceilTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#b4aa92';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(60, 50, 40, 0.5)';
    c.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      let x = Math.random() * w;
      let y = Math.random() * h;
      c.moveTo(x, y);
      for (let j = 0; j < 6; j++) c.lineTo((x += (Math.random() - 0.5) * 50), (y += (Math.random() - 0.5) * 50));
      c.stroke();
    }
    grime(c, w, h, 1.2);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(boardsTex, W / 2, D / 2, { roughness: 0.7 }));
  k.ceiling(k.textured(ceilTex, W / 3, D / 3, { roughness: 0.95 }));
  k.lid();
  const paper = k.textured(stripeTex, 1, 1, { roughness: 0.9 });
  const wains = { mat: walnut, trim: darkWood, height: 0.95 };
  const LIFT = { from: CC - 0.6, to: CC + 0.6, y0: 0, y1: 2.3 };
  const CWIN = { from: CC - 0.5, to: CC + 0.5, y0: 0.9, y1: 2.5 };
  k.wall('n', paper, [], wains);
  k.wall('s', paper, [WIN, WIN309], wains);
  k.wall('e', paper, [CWIN], wains);
  k.wall('w', paper, [LIFT], wains);
  // The corridor's south wall, with 305's doorway; 305's side walls.
  const plasterWall = k.textured(stripeTex.clone(), 1, 1.2, { roughness: 0.9 });
  k.partition(WW, CZ, E, CZ, 0.12, plasterWall, [{ from: DOOR305 - 0.5, to: DOOR305 + 0.5, y1: 2.2 }]);
  k.partition(R0, CZ, R0, S, 0.12, plasterWall);
  k.partition(R1, CZ, R1, S, 0.12, plasterWall);
  k.partition(R9, CZ, R9, S, 0.12, plasterWall);
  // Panelling along the corridor's partition (its north face) and inside 305.
  for (const [x0, x1] of [
    [WW, DOOR305 - 0.55],
    [DOOR305 + 0.55, E],
  ]) {
    k.block(g, walnut, x1 - x0, 0.95, 0.02, (x0 + x1) / 2, 0, CZ - 0.07);
    k.block(g, darkWood, x1 - x0, 0.05, 0.05, (x0 + x1) / 2, 0.92, CZ - 0.08);
    k.block(g, darkWood, x1 - x0, 0.12, 0.04, (x0 + x1) / 2, 0, CZ - 0.08);
  }
  // A picture rail and a cornice along the corridor.
  for (const z of [N + 0.02, CZ - 0.07]) {
    k.block(g, darkWood, W, 0.04, 0.03, 0, 2.55, z + (z < -3 ? 0.015 : -0.015));
    k.block(g, cream, W, 0.14, 0.1, 0, H - 0.14, z + (z < -3 ? 0.05 : -0.05));
  }
  const runner = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(1.15, W - 0.6).rotateX(-Math.PI / 2)), k.textured(corridorRunner, 1, W / 3, { roughness: 0.95 }));
  runner.rotation.y = Math.PI / 2;
  runner.position.set(0, 0.006, CC);
  runner.receiveShadow = true;
  g.add(runner);

  // ------------------------------------------------------------ the doors along the corridor
  /** A hotel room door in `wg` (a wall-facing group: +z into the corridor): number, transom, knob, keyhole. */
  const roomDoor = (wg: THREE.Object3D, num: number, opts: { transomLit?: boolean; dnd?: boolean } = {}) => {
    const frame = darkWood;
    k.block(wg, frame, 1.12, 2.22, 0.06, 0, 0, 0.03);
    k.block(wg, walnut, 0.9, 2.08, 0.05, 0, 0, 0.07);
    for (const [y, h2] of [
      [0.2, 0.7],
      [1.05, 0.85],
    ])
      k.block(wg, darkWood, 0.62, h2, 0.015, 0, y, 0.1);
    // The transom: a little hinged window over the door, the room's light behind it or not.
    k.block(wg, frame, 1.12, 0.5, 0.06, 0, 2.22, 0.03);
    const tm = k.std(opts.transomLit ? 0xe8c88a : 0x1a1a1c, 0.2, 0, opts.transomLit ? { emissive: 0xffc070, emissiveIntensity: 0.9 } : {});
    k.block(wg, tm, 0.86, 0.34, 0.01, 0, 2.3, 0.065).castShadow = false;
    k.block(wg, frame, 0.04, 0.34, 0.02, 0, 2.3, 0.075);
    const plate = bag.track(letters(String(num), 128, 64, '#d8c28a', '#1a140c', 'bold 44px Georgia, serif'));
    k.plane(wg, k.std(0xffffff, 0.4, 0.4, { map: plate }), 0.16, 0.08, 0, 1.62, 0.1);
    const knob = k.sphere(wg, brass, 0.035, 0.36, 1.0, 0.13);
    knob.castShadow = false;
    const knobPlate = k.block(wg, oldBrass, 0.06, 0.16, 0.01, 0.36, 0.92, 0.1);
    if (opts.dnd) {
      const tag = bag.track(letters('PLEASE\nDO NOT\nDISTURB', 128, 160, '#7a1212', '#e8dcc0', 'bold 22px Georgia, serif'));
      const t = k.plane(wg, k.std(0xffffff, 0.8, 0, { map: tag, side: THREE.DoubleSide }), 0.1, 0.13, 0.36, 0.86, 0.15);
      t.rotation.z = 0.06;
    }
    return [knob, knobPlate];
  };
  // North side: 302 to 310.
  const NORTH = [
    [-8.6, 302, true],
    [-4.6, 304, false],
    [-0.6, 306, false],
    [3.4, 308, true],
    [7.6, 310, false],
  ] as const;
  for (const [x, num, lit] of NORTH) roomDoor(k.onWall('n', x), num, { transomLit: lit, dnd: num === 308 });
  // South side (the partition's corridor face): 301, 303, 307, 309; 305 is the broken one.
  const southDoor = (x: number) => {
    const sg = new THREE.Group();
    sg.position.set(x, 0, CZ - 0.06);
    sg.rotation.y = Math.PI;
    g.add(sg);
    return sg;
  };
  for (const [x, num, lit] of [
    [-9.6, 301, false],
    [-5.0, 303, true],
    [7.4, 307, false],
    [10.4, 309, true],
  ] as const) {
    const handle = roomDoor(southDoor(x), num, { transomLit: lit });
    if (num === 309) tagInteractable('door309', ...handle);
  }
  // 305: the frame splintered at the lock, the door hanging off its top hinge, swung in.
  {
    const sg = southDoor(DOOR305);
    for (const s of [-1, 1]) k.block(sg, darkWood, 0.1, 2.22, 0.14, s * 0.55, 0, 0);
    k.block(sg, darkWood, 1.2, 0.5, 0.14, 0, 2.2, 0);
    k.block(sg, k.std(0x1a1a1c, 0.2), 0.86, 0.34, 0.01, 0, 2.3, 0.07);
    const plate = bag.track(letters('305', 128, 64, '#d8c28a', '#1a140c', 'bold 44px Georgia, serif'));
    k.plane(sg, k.std(0xffffff, 0.4, 0.4, { map: plate }), 0.16, 0.08, 0, 2.58, 0.075);
    // Splinters at the strike plate.
    for (let i = 0; i < 6; i++) {
      const sp = k.block(sg, k.std(0x8a6a44, 0.8), 0.015, 0.08 + Math.random() * 0.12, 0.02, 0.5 - Math.random() * 0.04, 0.85 + Math.random() * 0.35, 0.08);
      sp.rotation.z = (Math.random() - 0.5) * 0.8;
    }
    // The door itself, swung into the room and sagging off its lower hinge.
    const hinge = new THREE.Group();
    hinge.position.set(DOOR305 - 0.46, 0, CZ + 0.05);
    hinge.rotation.set(0, -1.9, 0.05);
    g.add(hinge);
    k.block(hinge, walnut, 0.9, 2.06, 0.05, 0.45, 0.02, 0);
    k.block(hinge, darkWood, 0.62, 0.7, 0.015, 0.45, 0.22, -0.03);
    k.block(hinge, darkWood, 0.62, 0.85, 0.015, 0.45, 1.07, -0.03);
    // The eye on the door, small, the same red as the wall.
    const eyeSmall = bag.track(eyeTexture(256));
    k.plane(hinge, k.std(0xffffff, 0.8, 0, { map: eyeSmall, transparent: true }), 0.3, 0.3, 0.45, 1.55, -0.04, Math.PI);
    // Its collision box where the slab really is: swung -1.9 rad from the hinge, it runs back along the doorway's west
    // jamb (x 1.65..1.94). The old box stood across the doorway's back and left Thomas (radius 0.45) no way in.
    k.solid(DOOR305 - 0.8, DOOR305 - 0.44, CZ + 0.05, CZ + 0.95, 0, 2.1);
  }

  // ------------------------------------------------------------ the corridor's ends
  // West: the elevator's gate (the car gone down again, the shaft dark), the stairwell door, the house phone.
  {
    const eg = k.onWall('w', CC);
    k.block(eg, k.std(0x0a0a0a, 1), 1.2, 2.3, 0.02, 0, 0, -0.9); // the dark shaft
    for (let i = 0; i < 5; i++) k.block(eg, iron, 1.2, 0.04, 0.04, 0, 0.3 + i * 0.5, -0.5); // its cross-bracing
    k.rod(eg, iron, 0.012, 2.3, 0.3, 0, -0.6); // the cables
    k.rod(eg, iron, 0.012, 2.3, 0.36, 0, -0.6);
    k.block(eg, oldBrass, 1.55, 0.16, 0.08, 0, 2.3, 0.04);
    for (const s of [-1, 1]) k.block(eg, oldBrass, 0.16, 2.3, 0.08, s * 0.68, 0, 0.04);
    for (let i = 0; i < 12; i++) k.block(eg, brass, 0.018, 2.2, 0.025, -0.55 + i * 0.1, 0.05, 0.02);
    k.block(eg, brass, 1.2, 0.04, 0.03, 0, 2.2, 0.02);
    k.block(eg, brass, 1.2, 0.04, 0.03, 0, 1.1, 0.02);
    k.block(eg, oldBrass, 0.08, 0.16, 0.03, 0.85, 1.25, 0.015);
    k.sphere(eg, k.std(0xe8dcc0, 0.4, 0, { emissive: 0xffb060, emissiveIntensity: 0.6 }), 0.018, 0.85, 1.33, 0.035);
    const three = bag.track(letters('3', 64, 64, '#d8c28a', '#1a140c', 'bold 44px Georgia, serif'));
    k.plane(eg, k.std(0xffffff, 0.4, 0.4, { map: three }), 0.16, 0.16, 0, 2.6, 0.02);
  }
  {
    const sd = k.onWall('n', WW + 1.0);
    k.door('n', WW + 1.0, walnut, darkWood, 'STAIRS');
    const exit = bag.track(letters('EXIT', 128, 48, '#ff3a2a', '#1a0806', 'bold 34px Georgia, serif'));
    k.plane(sd, k.std(0xffffff, 0.4, 0, { map: exit, emissive: 0xff2a1a, emissiveMap: exit, emissiveIntensity: 1.2 }), 0.36, 0.13, 0, 2.48, 0.04);
  }
  {
    const hp = k.onWall('n', WW + 2.3);
    k.block(hp, walnut, 0.24, 0.34, 0.1, 0, 1.3, 0.05);
    k.block(hp, black, 0.06, 0.2, 0.06, 0.08, 1.4, 0.13);
    k.rod(hp, black, 0.015, 0.12, -0.06, 1.42, 0.12);
    const hpl = bag.track(letters('HOUSE\nPHONE', 128, 96, '#d8c28a', null, 'bold 24px Georgia, serif'));
    k.plane(hp, k.std(0xffffff, 0.5, 0, { map: hpl, transparent: true }), 0.2, 0.15, 0, 1.78, 0.02);
    // An ashtray stand by the elevator.
    const as = k.piece(WW + 0.55, CZ - 0.35);
    k.rod(as, oldBrass, 0.12, 0.02, 0, 0, 0);
    k.rod(as, oldBrass, 0.015, 0.65, 0, 0, 0);
    k.rod(as, k.std(0x8a8a88, 0.2, 0.6), 0.1, 0.03, 0, 0.65, 0);
    k.solidAt(WW + 0.55, CZ - 0.35, 0.25, 0.25, 0.7);
  }
  // The fire hose in its glass-fronted cabinet.
  {
    const fh = k.onWall('n', -6.0);
    k.block(fh, k.std(0x8a1a14, 0.5, 0.2), 0.7, 0.8, 0.18, 0, 1.0, 0.09);
    k.block(fh, k.std(0x9fb0b8, 0.1, 0.1, { transparent: true, opacity: 0.3 }), 0.6, 0.66, 0.01, 0, 1.07, 0.185).castShadow = false;
    const reel = k.rod(fh, k.std(0xb8a888, 0.8), 0.24, 0.12, 0, 1.4, 0.1);
    reel.rotation.x = Math.PI / 2;
    reel.position.set(0, 1.4, 0.1);
    k.rod(fh, brass, 0.03, 0.25, 0.22, 1.08, 0.12);
    const fl = bag.track(letters('FIRE HOSE', 256, 48, '#e8dcc0', '#7a1212', 'bold 30px Georgia, serif'));
    k.plane(fh, k.std(0xffffff, 0.6, 0, { map: fl }), 0.6, 0.11, 0, 1.92, 0.02);
  }
  // East: the window on the fire escape, the rain on it, a radiator, the sign.
  k.window('e', CWIN.from, CWIN.to, CWIN.y0, CWIN.y1, darkWood, { mullions: 0, view: null });
  // Out of the third floor (spec 0032): the corridor's end looks down into the alley by Sal's (the building line, the
  // fence and the Eye's wire to the right); 305 to 309 look across Delancey at Pierce & Hart.
  buildAlleyView(k, bag, 'e', E + 0.12, CWIN.from, CWIN.to, OUTLOOKS.hotel3.below, S - CC);
  buildStreetView(k, bag, S + 0.12, WIN.from, WIN309.to, { side: 's', below: OUTLOOKS.hotel3.below, neon: false, across: OUTLOOKS.hotel3 });
  {
    const rg = k.onWall('e', CC, 0.12);
    for (let i = 0; i < 10; i++) k.block(rg, k.std(0x5a564e, 0.6, 0.4), 0.07, 0.62, 0.16, -0.4 + i * 0.09, 0.12, 0);
    const fe = bag.track(letters('FIRE ESCAPE', 256, 48, '#ff3a2a', '#1a0806', 'bold 30px Georgia, serif'));
    const s = k.onWall('e', CC);
    k.plane(s, k.std(0xffffff, 0.4, 0, { map: fe, emissive: 0xff2a1a, emissiveMap: fe, emissiveIntensity: 1.0 }), 0.6, 0.11, 0, 2.7, 0.03);
    // The fire escape's grating and rail just outside.
    const out = k.onWall('e', CC);
    k.block(out, iron, 1.8, 0.04, 1.0, 0, 0.82, -0.75);
    k.block(out, iron, 1.8, 0.04, 0.03, 0, 1.75, -1.25);
    for (let i = 0; i < 8; i++) k.rod(out, iron, 0.01, 0.93, -0.85 + i * 0.24, 0.84, -1.25);
  }
  // Outside 309: the room-service tray on the floor, a guest's shoes outside 302, the maid's cart by 310.
  {
    const tr = k.piece(9.6, CZ - 0.45, 0.2);
    k.block(tr, k.std(0xb8b8b0, 0.25, 0.8), 0.55, 0.02, 0.38, 0, 0, 0);
    k.rod(tr, cream, 0.11, 0.012, -0.12, 0.02, 0);
    const cl = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)), k.std(0xc8ccd0, 0.18, 0.9));
    cl.position.set(-0.12, 0.03, 0);
    tr.add(cl);
    k.rod(tr, k.std(0x1a3a1a, 0.15, 0.1, { transparent: true, opacity: 0.85 }), 0.03, 0.22, 0.16, 0.02, 0.08);
    k.rod(tr, cream, 0.035, 0.07, 0.16, 0.02, -0.08);
    k.block(tr, k.std(0xd8d0c0, 0.9), 0.12, 0.005, 0.12, 0.05, 0.022, -0.12); // the bill
    for (const s of [-1, 1]) {
      const shoe = k.block(g, k.std(0x2a1810, 0.35), 0.1, 0.08, 0.27, -8.6 + s * 0.08, 0, N + 0.3);
      shoe.rotation.y = s * 0.08;
    }
    const cart = k.piece(8.6, N + 0.55);
    k.block(cart, k.std(0x3a3a38, 0.6, 0.4), 1.0, 0.03, 0.5, 0, 0.15, 0);
    k.block(cart, k.std(0x3a3a38, 0.6, 0.4), 1.0, 0.03, 0.5, 0, 0.6, 0);
    k.block(cart, k.std(0x3a3a38, 0.6, 0.4), 1.0, 0.03, 0.5, 0, 0.95, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod(cart, iron, 0.012, 0.95, sx * 0.48, 0.03, sz * 0.23);
    for (let i = 0; i < 5; i++) k.block(cart, linen, 0.4, 0.06, 0.36, -0.25 + (i % 2) * 0.48, 0.63 + Math.floor(i / 2) * 0.06, 0);
    for (let i = 0; i < 4; i++) k.block(cart, k.std(0xe8e0d0, 0.9), 0.18, 0.06, 0.12, -0.3 + i * 0.2, 0.98, 0);
    k.block(cart, k.std(0x6a6a70, 0.4, 0.6), 0.3, 0.3, 0.3, 0.3, 0.18, 0); // a pail
    k.solidAt(8.6, N + 0.55, 1.05, 0.55, 1.0);
  }

  // ------------------------------------------------------------ room 305, taken apart
  // A cheaper paper in here: faded roses on cream, peeled where they dug at the wall.
  const roseTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#b8a88a';
    c.fillRect(0, 0, w, h);
    for (let x = 16; x < w; x += 64)
      for (let y = 16; y < h; y += 64) {
        c.fillStyle = 'rgba(140, 60, 60, 0.45)';
        c.beginPath();
        c.arc(x + ((y / 64) % 2) * 32, y, 9, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(70, 90, 50, 0.4)';
        c.fillRect(x + ((y / 64) % 2) * 32 - 1, y + 8, 3, 16);
      }
    grime(c, w, h, 2);
  });
  const rose = k.textured(roseTex, 3, 1.6, { roughness: 0.9 });
  // Line the room with it (planes inside the partitions and on the outside wall's stretch).
  const inset = 0.065;
  k.plane(g, rose, S - CZ, H, R0 + inset, H / 2, (CZ + S) / 2, Math.PI / 2);
  k.plane(g, rose, S - CZ, H, R1 - inset, H / 2, (CZ + S) / 2, -Math.PI / 2);
  for (const [x0, x1] of [
    [R0, DOOR305 - 0.5],
    [DOOR305 + 0.5, R1],
  ])
    k.plane(g, rose, x1 - x0, H, (x0 + x1) / 2, H / 2, CZ + inset, 0);
  k.plane(g, rose, 1.0, H - 2.2, DOOR305, 2.2 + (H - 2.2) / 2, CZ + inset, 0);
  // Its south (outside) wall, round the window.
  for (const [x0, x1] of [
    [R0, WIN.from],
    [WIN.to, R1],
  ])
    k.plane(g, rose, x1 - x0, H, (x0 + x1) / 2, H / 2, S - 0.01, Math.PI);
  k.plane(g, rose, WIN.to - WIN.from, WIN.y0, (WIN.from + WIN.to) / 2, WIN.y0 / 2, S - 0.01, Math.PI);
  k.plane(g, rose, WIN.to - WIN.from, H - WIN.y1, (WIN.from + WIN.to) / 2, (WIN.y1 + H) / 2, S - 0.01, Math.PI);
  // Skirting inside.
  k.block(g, darkWood, 0.03, 0.12, S - CZ, R0 + 0.08, 0, (CZ + S) / 2);
  k.block(g, darkWood, 0.03, 0.12, S - CZ, R1 - 0.08, 0, (CZ + S) / 2);
  k.block(g, darkWood, R1 - R0, 0.12, 0.03, (R0 + R1) / 2, 0, S - 0.03);
  // A hole dug in the plaster by the dresser, lath showing.
  const hole = k.block(g, k.std(0x2a1e14, 1), 0.02, 0.36, 0.5, R0 + 0.075, 1.3, -1.0);
  hole.castShadow = false;
  for (let i = 0; i < 4; i++) k.block(g, k.std(0x5a4028, 0.9), 0.015, 0.02, 0.48, R0 + 0.08, 1.36 + i * 0.08, -1.0);
  for (let i = 0; i < 8; i++) {
    const p = k.block(g, k.std(0xd8ccb0, 1), 0.08 + Math.random() * 0.1, 0.02, 0.06 + Math.random() * 0.08, R0 + 0.15 + Math.random() * 0.4, 0, -1.0 + (Math.random() - 0.5) * 0.6);
    p.rotation.y = Math.random() * 3;
  }

  // The red eye over the bed: painted in a hurry, run where the paint was thick.
  const eye = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(1.3, 1.3)),
    bag.track(new THREE.MeshStandardMaterial({ map: bag.track(eyeTexture(512)), transparent: true, roughness: 0.4, depthWrite: false })),
  );
  eye.position.set(BED.x, 2.15, S - 0.02);
  eye.rotation.y = Math.PI;
  g.add(eye);

  // The bed: an iron bedstead, the mattress slashed and dragged half off, the pillow on the floor.
  {
    const bd = k.piece(BED.x, BED.z, Math.PI);
    for (const [z, hh] of [
      [-0.98, 1.2],
      [0.98, 0.85],
    ]) {
      for (const sx of [-1, 1]) {
        k.rod(bd, whiteIron, 0.025, hh, sx * 0.68, 0, z);
        k.sphere(bd, brass, 0.04, sx * 0.68, hh + 0.02, z);
      }
      const top = k.rod(bd, whiteIron, 0.018, 1.36, 0, hh - 0.04, z);
      top.rotation.z = Math.PI / 2;
      top.position.set(0, hh - 0.04, z);
      const mid = k.rod(bd, whiteIron, 0.014, 1.36, 0, 0.45, z);
      mid.rotation.z = Math.PI / 2;
      mid.position.set(0, 0.45, z);
      for (let i = 1; i < 8; i++) k.rod(bd, whiteIron, 0.008, hh - 0.49, -0.68 + i * 0.17, 0.45, z);
    }
    for (const sx of [-1, 1]) k.block(bd, iron, 0.04, 0.06, 1.96, sx * 0.66, 0.36, 0); // side rails
    // Springs: a grid of wire.
    k.block(bd, k.std(0x3a3a3a, 0.6, 0.6), 1.28, 0.02, 1.9, 0, 0.38, 0);
    // The mattress, slashed, slewed off towards the window side.
    const mat = k.piece(0.2, 0.15, 0.25, bd);
    const ticking = paint(256, 256, (c, w, h) => {
      c.fillStyle = '#d8d2c0';
      c.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) {
        c.fillStyle = 'rgba(60, 70, 110, 0.45)';
        c.fillRect(x, 0, 4, h);
      }
      // The cuts.
      c.strokeStyle = '#3a2a1a';
      c.lineWidth = 5;
      for (const [x0, y0, x1, y1] of [
        [30, 40, 220, 90],
        [50, 150, 200, 210],
        [120, 20, 140, 240],
      ]) {
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      }
      grime(c, w, h, 1.2);
    });
    const mattress = k.block(mat, k.std(0xffffff, 0.95, 0, { map: bag.track(ticking) }), 1.3, 0.18, 1.9, 0, 0.4, 0);
    mattress.rotation.z = -0.18;
    mattress.position.y = 0.42;
    // Stuffing pulled out of the cuts.
    const stuffing = k.std(0xe8e2d2, 1);
    for (let i = 0; i < 18; i++) {
      const s = k.sphere(mat, stuffing, 0.025 + Math.random() * 0.035, (Math.random() - 0.5) * 1.0, 0.56 + Math.random() * 0.06, (Math.random() - 0.5) * 1.6);
      s.scale.y *= 0.35;
      s.scale.x *= 1.6;
    }
    // Ticking and stuffing on the floor too.
    for (let i = 0; i < 10; i++) k.sphere(bd, stuffing, 0.025 + Math.random() * 0.03, 0.9 + Math.random() * 0.4, 0.03, (Math.random() - 0.5) * 1.6).scale.y = 0.4;
    // The sheet dragged off onto the floor.
    const sheet = k.block(bd, linen, 1.1, 0.015, 1.3, -0.9, 0, 0.3);
    sheet.rotation.y = 0.4;
    k.block(bd, linen, 0.5, 0.12, 0.32, -1.1, 0, -0.5).rotation.y = 0.8; // the pillow, cut open
    k.solidAt(BED.x, BED.z, 1.45, 2.05, 0.6);
  }
  // A loose floorboard pried up beside the bed, nothing under it.
  {
    const fb = k.block(g, k.std(0x5a3a22, 0.8), 0.14, 0.025, 0.9, BED.x + 1.05, 0.0, BED.z - 0.4);
    fb.rotation.z = 0.5;
    fb.position.y = 0.1;
    k.block(g, k.std(0x050404, 1), 0.13, 0.004, 0.88, BED.x + 0.88, 0, BED.z - 0.4);
  }
  // The dresser against the west wall: its drawers pulled out, one upside down on the floor, clothes everywhere.
  {
    const dr = k.piece(R0 + 0.3, 0.4, Math.PI / 2);
    k.block(dr, walnut, 1.1, 0.9, 0.5, 0, 0, 0);
    k.block(dr, darkWood, 1.14, 0.03, 0.54, 0, 0.9, 0);
    for (let i = 0; i < 3; i++) {
      const out = i === 2 ? 0 : 0.18 + i * 0.1;
      k.block(dr, k.std(0x050404, 1), 1.0, 0.24, 0.01, 0, 0.08 + i * 0.28, 0.255);
      if (i !== 2) {
        k.block(dr, walnut, 1.0, 0.24, 0.44, 0, 0.08 + i * 0.28, out);
        k.sphere(dr, brass, 0.02, -0.25, 0.2 + i * 0.28, out + 0.23).castShadow = false;
        k.sphere(dr, brass, 0.02, 0.25, 0.2 + i * 0.28, out + 0.23).castShadow = false;
      }
    }
    const fallen = k.block(dr, walnut, 1.0, 0.24, 0.44, 0.15, 0, 0.75);
    fallen.rotation.set(Math.PI, 0.3, 0);
    fallen.position.y = 0.24;
    // Her things: a slip, stockings, a blouse, a scarf.
    const clothes = [0xd8c8c0, 0x3a3a48, 0x8a2a3a, 0xe8e0d0, 0x2a4a5a];
    for (let i = 0; i < 7; i++) {
      const c = k.block(g, k.std(clothes[i % clothes.length], 0.95, 0, { side: THREE.DoubleSide }), 0.3 + Math.random() * 0.3, 0.012, 0.2 + Math.random() * 0.3, R0 + 0.6 + Math.random() * 1.6, 0, -0.6 + Math.random() * 2.0);
      c.rotation.y = Math.random() * 3;
    }
    // The mirror over it, cracked.
    const mg = k.piece(R0 + 0.08, 0.4, Math.PI / 2);
    k.block(mg, darkWood, 0.7, 0.85, 0.03, 0, 1.35, 0);
    const crack = paint(256, 256, (c, w, h) => {
      c.fillStyle = '#5a6670';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(230, 240, 250, 0.7)';
      c.lineWidth = 1.5;
      for (let i = 0; i < 12; i++) {
        c.beginPath();
        c.moveTo(150, 110);
        const a = Math.random() * Math.PI * 2;
        c.lineTo(150 + Math.cos(a) * (60 + Math.random() * 120), 110 + Math.sin(a) * (60 + Math.random() * 120));
        c.stroke();
      }
    });
    k.plane(mg, k.std(0xffffff, 0.08, 0.6, { map: bag.track(crack) }), 0.62, 0.76, 0, 1.775, 0.02);
    k.solidAt(R0 + 0.3, 0.4, 0.5, 1.1, 1.0, true);
  }
  // The wardrobe against the east wall, a door hanging open, the hangers on the floor, her coat thrown down.
  {
    const wd = k.piece(R1 - 0.32, -0.6, -Math.PI / 2);
    k.block(wd, walnut, 1.1, 2.0, 0.55, 0, 0, 0);
    k.block(wd, k.std(0x0a0806, 1), 1.0, 1.8, 0.01, 0, 0.12, 0.28);
    k.block(wd, darkWood, 1.16, 0.08, 0.6, 0, 2.0, 0);
    const d1 = new THREE.Group();
    d1.position.set(-0.53, 0, 0.29);
    d1.rotation.y = -1.9;
    wd.add(d1);
    k.block(d1, walnut, 0.52, 1.84, 0.03, 0.26, 0.1, 0);
    const d2 = new THREE.Group();
    d2.position.set(0.53, 0, 0.29);
    d2.rotation.set(0, 0.9, 0.06); // off its top hinge
    wd.add(d2);
    k.block(d2, walnut, 0.52, 1.84, 0.03, -0.26, 0.06, 0);
    const rail = k.rod(wd, brass, 0.01, 1.0, 0, 1.7, 0);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 1.7, 0);
    for (let i = 0; i < 5; i++) {
      const hg = k.block(g, k.std(0x6a4a2a, 0.7), 0.32, 0.015, 0.03, R1 - 1.0 - Math.random() * 0.7, 0, -0.6 + (Math.random() - 0.5) * 1.0);
      hg.rotation.y = Math.random() * 3;
    }
    const coat = k.block(g, k.std(0x3a2a2a, 0.95), 0.6, 0.06, 0.9, R1 - 1.2, 0, 0.3);
    coat.rotation.y = 0.5;
    k.solidAt(R1 - 0.32, -0.6, 0.55, 1.1, 2.1, true);
  }
  // The open suitcase, emptied, its lining cut.
  {
    const sc = k.piece(3.4, -0.9, 0.3);
    k.block(sc, k.std(0x5a3a22, 0.7), 0.65, 0.12, 0.42, 0, 0, 0);
    k.block(sc, k.std(0x8a2a2a, 0.9), 0.6, 0.01, 0.38, 0, 0.12, 0);
    const lid = k.block(sc, k.std(0x5a3a22, 0.7), 0.65, 0.42, 0.06, 0, 0.12, -0.24);
    lid.rotation.x = -0.4;
    lid.position.set(0, 0.32, -0.3);
    k.block(sc, brass, 0.06, 0.03, 0.03, -0.2, 0.1, 0.22);
    k.block(sc, brass, 0.06, 0.03, 0.03, 0.2, 0.1, 0.22);
    k.solidAt(3.4, -0.9, 0.7, 0.5, 0.3);
  }
  // The table and chair knocked over, the lamp on the floor still burning (the room's only light), papers.
  {
    const ch = k.piece(2.4, 0.4, 0.6);
    const c = new THREE.Group();
    c.rotation.set(Math.PI / 2, 0, 0);
    c.position.set(0, 0.22, 0);
    ch.add(c);
    k.block(c, darkWood, 0.42, 0.04, 0.4, 0, 0.44, 0);
    k.block(c, darkWood, 0.4, 0.48, 0.04, 0, 0.46, -0.19);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k.rod(c, darkWood, 0.015, 0.44, sx * 0.17, 0, sz * 0.16);
    const tb = k.piece(3.6, 1.3, -0.4);
    const t = new THREE.Group();
    t.rotation.set(0, 0, Math.PI / 2 - 0.05);
    t.position.set(0.35, 0.3, 0);
    tb.add(t);
    k.block(t, walnut, 0.7, 0.03, 0.5, 0, 0.7, 0);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k.rod(t, walnut, 0.02, 0.7, sx * 0.3, 0, sz * 0.2);
    k.solidAt(3.6, 1.3, 0.8, 0.8, 0.7);
    // The lamp, on its side, its shade crushed, still lit.
    const lp = k.piece(3.0, 1.4, 1.1);
    const lr = new THREE.Group();
    lr.rotation.set(0, 0, Math.PI / 2);
    lr.position.set(0.2, 0.08, 0);
    lp.add(lr);
    k.rod(lr, brass, 0.07, 0.02, 0, 0, 0);
    k.rod(lr, brass, 0.01, 0.4, 0, 0, 0);
    k.rod(lr, k.std(0xe8d8b0, 0.9, 0, { emissive: 0xffc070, emissiveIntensity: 0.9, side: THREE.DoubleSide }), 0.16, 0.18, 0, 0.36, 0, 0.1).rotation.z = 0.3;
    const papers = new THREE.InstancedMesh(bag.track(new THREE.PlaneGeometry(0.21, 0.28).rotateX(-Math.PI / 2)), k.std(0xe8e0cc, 0.95, 0, { side: THREE.DoubleSide }), 18);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < 18; i++) {
      q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.1, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.1));
      m4.compose(new THREE.Vector3(0.8 + Math.random() * 3.8, 0.004 + i * 0.0004, -1.5 + Math.random() * 3.0), q, new THREE.Vector3(1, 1, 1));
      papers.setMatrixAt(i, m4);
    }
    papers.receiveShadow = true;
    g.add(papers);
  }
  const lampLight = k.addLight(new THREE.PointLight(0xffc070, 5.5, 6, 1.6), 3.35, 0.22, 1.45);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(512, 512);
  lampLight.shadow.bias = -0.003;
  // The sink in the corner, the cracked glass over it, her toothbrush still in the tumbler.
  {
    const sk = k.piece(R1 - 0.3, 2.3, -Math.PI / 2);
    k.block(sk, k.std(0xe8e4dc, 0.25), 0.55, 0.18, 0.42, 0, 0.78, 0);
    k.rod(sk, k.std(0xe8e4dc, 0.25), 0.06, 0.78, 0, 0, -0.08);
    for (const s of [-1, 1]) k.rod(sk, k.std(0xc8ccd0, 0.18, 0.9), 0.012, 0.12, s * 0.1, 0.96, -0.16);
    k.rod(sk, k.std(0x9fb0b8, 0.1, 0.1, { transparent: true, opacity: 0.6 }), 0.03, 0.09, 0.18, 0.96, -0.1);
    k.rod(sk, k.std(0xd85a5a, 0.5), 0.005, 0.14, 0.19, 0.98, -0.1).rotation.z = 0.2;
    k.block(sk, k.std(0x5a6670, 0.08, 0.6), 0.45, 0.55, 0.02, 0, 1.2, -0.2);
    k.solidAt(R1 - 0.3, 2.3, 0.42, 0.55, 1.0, true);
  }
  // A radiator under the window, hissing; the window itself open, its curtains blowing, rain coming in.
  {
    const rg = k.onWall('s', (WIN.from + WIN.to) / 2, 0.12);
    for (let i = 0; i < 12; i++) k.block(rg, k.std(0x6a665e, 0.6, 0.4), 0.07, 0.55, 0.15, -0.5 + i * 0.09, 0.1, 0);
  }
  k.window('s', WIN.from, WIN.to, WIN.y0, WIN.y1, darkWood, { mullions: 0, transom: false, view: null });
  // The lower sash pushed up: a frame across the top half.
  {
    const sg = k.onWall('s', (WIN.from + WIN.to) / 2);
    k.block(sg, darkWood, WIN.to - WIN.from, 0.06, 0.05, 0, WIN.y1 - 0.35, -0.06);
    k.block(sg, darkWood, WIN.to - WIN.from, 0.06, 0.05, 0, WIN.y1 - 0.9, -0.06);
    // The fire escape outside: grating and rail, a ladder going down.
    const fe = k.onWall('s', (WIN.from + WIN.to) / 2);
    k.block(fe, iron, 2.6, 0.04, 1.1, 0, WIN.y0 - 0.1, -0.8);
    k.block(fe, iron, 2.6, 0.04, 0.03, 0, WIN.y0 + 0.9, -1.33);
    for (let i = 0; i < 11; i++) k.rod(fe, iron, 0.01, 1.0, -1.25 + i * 0.25, WIN.y0 - 0.08, -1.33);
    // A woman's shoe left on the grating: she took them off to run.
    k.block(fe, k.std(0x1a0a0a, 0.35), 0.08, 0.07, 0.22, 0.6, WIN.y0 - 0.06, -0.7).rotation.y = 0.7;
  }
  const curtainMat = k.std(0xc8b8a0, 0.95, 0, { side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const curtains: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const geo = bag.track(new THREE.PlaneGeometry(0.55, WIN.y1 - WIN.y0 + 0.4, 6, 8));
    const c = new THREE.Mesh(geo, curtainMat);
    c.position.set((WIN.from + WIN.to) / 2 + s * 0.5, (WIN.y0 + WIN.y1) / 2 + 0.1, S - 0.14);
    c.rotation.y = Math.PI;
    c.userData['base'] = Float32Array.from((geo.getAttribute('position') as THREE.BufferAttribute).array);
    c.userData['side'] = s;
    g.add(c);
    curtains.push(c);
  }
  const rod2 = k.rod(g, brass, 0.012, WIN.to - WIN.from + 0.5, (WIN.from + WIN.to) / 2, WIN.y1 + 0.32, S - 0.12);
  rod2.rotation.z = Math.PI / 2;
  rod2.position.set((WIN.from + WIN.to) / 2, WIN.y1 + 0.32, S - 0.12);
  // Rain blowing in on the sill and the floor: a puddle, and a curtain of streaks just inside.
  const puddle = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2)), k.std(0x101418, 0.05, 0.3, { transparent: true, opacity: 0.8 }));
  puddle.scale.set(1.3, 1, 0.7);
  puddle.position.set((WIN.from + WIN.to) / 2, 0.006, S - 0.6);
  g.add(puddle);
  const dripGeo = new THREE.BufferGeometry();
  const DRIPS = 60;
  const dp = new Float32Array(DRIPS * 6);
  dripGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const drips = new THREE.LineSegments(bag.track(dripGeo), bag.track(new THREE.LineBasicMaterial({ color: 0x9ab0c0, transparent: true, opacity: 0.18 })));
  drips.frustumCulled = false;
  g.add(drips);
  const dripY = Float32Array.from({ length: DRIPS }, () => Math.random() * WIN.y1);
  const dripX = Float32Array.from({ length: DRIPS }, () => WIN.from + Math.random() * (WIN.to - WIN.from));
  // Bare wet footprints from the bed to the window (hers), and wet shoe prints from the door (theirs).
  const printTex = paint(64, 128, (c) => {
    c.clearRect(0, 0, 64, 128);
    c.fillStyle = 'rgba(10, 12, 14, 0.8)';
    c.beginPath();
    c.ellipse(32, 80, 13, 30, 0, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(20 + i * 6, 40 - Math.abs(i - 1) * 3, 3.5, 0, Math.PI * 2);
      c.fill();
    }
  });
  const shoeTex = paint(64, 128, (c) => {
    c.clearRect(0, 0, 64, 128);
    c.fillStyle = 'rgba(14, 12, 10, 0.75)';
    c.beginPath();
    c.ellipse(32, 44, 16, 32, 0, 0, Math.PI * 2);
    c.fill();
    c.fillRect(20, 92, 24, 30);
  });
  const bare = k.std(0xffffff, 0.1, 0.2, { map: bag.track(printTex), transparent: true, depthWrite: false });
  const shod = k.std(0xffffff, 0.6, 0, { map: bag.track(shoeTex), transparent: true, depthWrite: false });
  const prints = (mat: THREE.Material, from: [number, number], to: [number, number], n: number, size: number) => {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const side = i % 2 ? 1 : -1;
      const p = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(size * 0.5, size).rotateX(-Math.PI / 2)), mat);
      p.position.set(from[0] + dx * t + Math.cos(yaw) * side * 0.09, 0.007 + i * 0.0002, from[1] + dz * t - Math.sin(yaw) * side * 0.09);
      p.rotation.y = yaw + Math.PI;
      g.add(p);
    }
  };
  prints(bare, [BED.x + 0.9, 1.7], [(WIN.from + WIN.to) / 2, S - 0.7], 6, 0.24);
  prints(shod, [DOOR305, CZ + 0.3], [1.4, 0.6], 5, 0.3);
  prints(shod, [DOOR305 + 0.2, CZ + 0.3], [4.0, 1.6], 6, 0.3);

  // ------------------------------------------------------------ the corridor's lights: bowls on the ceiling (shootable)
  const bowlMat = k.std(0xf0e0b8, 0.35, 0, { emissive: 0xffc070, emissiveIntensity: 0.45, side: THREE.DoubleSide });
  const sconces: ShootableLight[] = [];
  for (const x of [-8.6, -3.0, 2.6, 8.4]) {
    const l = k.bulb(x, CC, 0.32, 0xffc888, 3.4, 3.2, false);
    l.light.distance = 8;
    const bowl = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.22, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2.5)), bowlMat);
    bowl.position.set(x, H - 0.3, CC);
    g.add(bowl);
    l.glows.push(bowl);
    sconces.push(l);
  }
  // A weak cold light through the corridor's window, and what the walls give back.
  k.addLight(new THREE.PointLight(0x6a7c9a, 2.0, 5, 1.5), E - 0.6, 1.8, CC);
  k.addLight(new THREE.PointLight(0x7a8aa8, 4, 4, 1.5), (WIN.from + WIN.to) / 2, 1.8, S - 0.5); // spec 0034

  k.every((dt, t) => {
    // The sconce by 307 is on its way out.
    const bad = sconces[2];
    if (!bad.broken) bad.light.intensity = Math.random() < 0.06 ? 0.4 : bad.base * (0.85 + Math.sin(t * 31) * 0.05);
    lampLight.intensity = 5.5 + Math.sin(t * 9) * 0.15;
    // The curtains in the wind from the open window.
    for (const c of curtains) {
      const pos = c.geometry.getAttribute('position') as THREE.BufferAttribute;
      const base = c.userData['base'] as Float32Array;
      const side = c.userData['side'] as number;
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const hang = (WIN.y1 - WIN.y0 + 0.4) / 2 - by; // 0 at the rod, more lower down
        const gust = 0.5 + 0.5 * Math.sin(t * 0.7 + side);
        pos.setZ(i, hang * (0.18 + 0.12 * gust) * (1 + 0.3 * Math.sin(t * 3.1 + bx * 6 + by * 2)));
        pos.setX(i, bx + side * hang * 0.05 * gust);
      }
      pos.needsUpdate = true;
    }
    // The rain blowing in: streaks falling just inside the open sash.
    for (let i = 0; i < DRIPS; i++) {
      dripY[i] -= dt * (4 + (i % 5));
      if (dripY[i] < 0) {
        dripY[i] = WIN.y1 - Math.random() * 0.3;
        dripX[i] = WIN.from + Math.random() * (WIN.to - WIN.from);
      }
      const z = S - 0.15 - (WIN.y1 - dripY[i]) * 0.25;
      dp.set([dripX[i], dripY[i], z, dripX[i] - 0.02, dripY[i] + 0.12, z + 0.03], i * 6);
    }
    (dripGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  });

  build309(k, bag, { walnut, darkWood, brass, iron, cream });

  return k.finish();
}

/**
 * 309 (spec 0027): "Mr. Smith"'s room, the Eye's watch post on the third floor. A cot nobody slept in, a card table
 * with the watch log, a field telephone wired out of the window, binoculars on the sill (the street, the agency's
 * window), and the wall of photographs: the girl, Hart, and Thomas.
 */
function build309(k: RoomKit, bag: ResourceBag, m: Record<'walnut' | 'darkWood' | 'brass' | 'iron' | 'cream', THREE.Material>): void {
  const g = k.group;
  const cx = (R9 + E) / 2;
  // A brown, cheaper paper than the corridor's, and a bare board floor.
  const brown = k.std(0x7a6448, 0.9);
  k.plane(g, brown, S - CZ - 0.1, 2.9, R9 + 0.07, 1.45, (CZ + S) / 2, Math.PI / 2);
  k.plane(g, brown, S - CZ - 0.1, 2.9, E - 0.02, 1.45, (CZ + S) / 2, -Math.PI / 2);
  k.plane(g, brown, E - R9 - 0.1, 2.9, cx, 1.45, CZ + 0.07, 0);
  const boards = k.std(0x2a1d12, 0.7);
  const floor = k.block(g, boards, E - R9 - 0.1, 0.01, S - CZ - 0.1, cx, 0, (CZ + S) / 2);
  floor.receiveShadow = true;
  // The bare bulb, shootable: the only light.
  k.bulb(cx + 0.2, 1.4, 0.55, 0xffd8a0, 8, 6, true);
  // Spec 0034 §5: the street is the key on the sill, and a cold fill through the window. Neither is the bulb's, so with the
  // bulb shot out the binoculars, the camera and the telephone still read. No shadows.
  {
    const midX = (WIN309.from + WIN309.to) / 2;
    const key = k.addLight(new THREE.SpotLight(0xd8c8a0, 5, 3.5, 0.6, 0.5, 1.5), midX, WIN309.y1 + 0.3, S + 0.5);
    key.target.position.set(midX, WIN309.y0, S - 0.25);
    g.add(key.target);
    k.addLight(new THREE.PointLight(0x7a8aa8, 4, 4, 1.5), midX, 1.8, S - 0.5);
  }
  // The door from the inside, shut, the chain off, a chair jammed under the knob gone: a spy hole drilled in it.
  {
    const dg = new THREE.Group();
    dg.position.set(DOOR309, 0, CZ + 0.07);
    g.add(dg);
    k.block(dg, m.darkWood, 0.9, 2.1, 0.05, 0, 0, 0.02);
    // A brass plate behind the knob (spec 0034 §4): the door reads as one to use.
    const plate = k.block(dg, k.std(0x8a6a3a, 0.35, 0.8), 0.07, 0.2, 0.008, 0.36, 0.9, 0.05);
    const knob = k.rod(dg, m.brass, 0.03, 0.05, 0.36, 1.0, 0.07);
    tagInteractable('exit309', plate, knob);
    k.rod(dg, k.std(0x050505, 0.9), 0.012, 0.01, 0, 1.55, 0.05);
    const chair = k.piece(DOOR309 - 0.7, CZ + 0.6, Math.PI * 0.8);
    chairAt(k, chair, m.walnut);
  }
  // The card table and the watch log on it, an ashtray full, a thermos, a hat.
  {
    const t = k.piece(9.75, 1.2, 0.1);
    k.block(t, k.std(0x24402a, 0.85), 0.8, 0.02, 0.8, 0, 0.72, 0);
    for (const [x, z] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) k.block(t, m.darkWood, 0.03, 0.72, 0.03, x, 0, z);
    const log = bag.track(logTexture());
    const logPage = k.plane(t, k.std(0xffffff, 0.8, 0, { map: log }), 0.32, 0.22, 0.02, 0.745, 0.05);
    logPage.rotation.x = -Math.PI / 2;
    k.rod(t, k.std(0x1a1a1a, 0.3, 0.6), 0.008, 0.14, 0.2, 0.745, 0.08).rotation.z = Math.PI / 2;
    tagInteractable('watchLog', logPage);
    k.rod(t, k.std(0x111111, 0.4, 0.5), 0.07, 0.015, -0.25, 0.74, -0.2, 0.06);
    for (let i = 0; i < 9; i++) k.rod(t, m.cream, 0.006, 0.05, -0.25 + Math.sin(i * 2.4) * 0.04, 0.755, -0.2 + Math.cos(i * 2.4) * 0.04).rotation.z = 1.5;
    k.rod(t, k.std(0x3a4a3a, 0.4, 0.5), 0.045, 0.26, 0.28, 0.74, -0.25);
    const hat = k.rod(t, k.std(0x1c1a18, 0.8), 0.16, 0.02, -0.05, 0.74, 0.28, 0.17);
    k.rod(t, k.std(0x1c1a18, 0.8), 0.1, 0.09, -0.05, 0.76, 0.28, 0.095);
    hat.castShadow = true;
    k.solidAt(9.75, 1.2, 0.85, 0.85, 0.8);
    chairAt(k, k.piece(9.75, 0.55, 0), m.walnut);
  }
  // The cot by the east wall, made the army way: nobody has slept in it.
  {
    const c = k.piece(E - 0.5, -0.1, Math.PI / 2);
    k.block(c, m.iron, 1.9, 0.04, 0.75, 0, 0.42, 0);
    for (const [x, z] of [[-0.9, -0.33], [0.9, -0.33], [-0.9, 0.33], [0.9, 0.33]]) k.block(c, m.iron, 0.04, 0.42, 0.04, x, 0, z);
    k.block(c, k.std(0x4a4a3a, 0.95), 1.85, 0.1, 0.72, 0, 0.46, 0);
    k.block(c, m.cream, 0.4, 0.09, 0.55, -0.7, 0.56, 0);
    k.solidAt(E - 0.5, -0.1, 0.8, 1.95, 0.6);
  }
  // The wall of photographs over the cot, strings between them.
  {
    const w = k.onWall('e', 1.6, 0.03);
    const tex = bag.track(photoWallTexture());
    k.plane(w, k.std(0xffffff, 0.85, 0, { map: tex, transparent: true }), 1.7, 1.05, 0, 1.75, 0);
  }
  // The window, a field telephone on the sill side, its wire out under the sash; binoculars on the sill.
  k.window('s', WIN309.from, WIN309.to, WIN309.y0, WIN309.y1, m.darkWood, { mullions: 0, transom: false, view: null });
  {
    const sill = k.onWall('s', (WIN309.from + WIN309.to) / 2, 0.12);
    // Spec 0034 §4: lighter than the sill was, chrome rings on the eyepieces, a pale sill board under them.
    const bino = k.std(0x3a3632, 0.4, 0.5);
    const ringMat = k.std(0x8a8a86, 0.3, 0.8);
    const board = k.block(sill, k.std(0x6a5a48, 0.8), 0.62, 0.012, 0.2, 0.12, WIN309.y0, 0.0);
    board.receiveShadow = true;
    const lit: THREE.Object3D[] = [];
    // Both aim at the agency's west shop window across the street (spec 0032; its centre world x -53.05, 2.1 m up):
    // ~9.5° to the viewer's right (world east is the room's -x; in the sill's frame, the s wall turned π, a negative
    // yaw) and ~17° down from the 3rd floor. The camera, flat on the sill, is only tipped a little.
    const AIM = -0.17;
    const DOWN = 0.3;
    for (const s of [-0.04, 0.04]) {
      // A pivot at the tube's middle; its +y end (the eyepiece) tips toward the room.
      const p = new THREE.Group();
      p.position.set(s, WIN309.y0 + 0.04 + 0.065, 0.02);
      p.rotation.set(Math.PI / 2 - DOWN, AIM, 0, 'YXZ');
      sill.add(p);
      k.rod(p, bino, 0.025, 0.13, 0, -0.065, 0);
      k.rod(p, ringMat, 0.028, 0.02, 0, 0.05, 0).castShadow = false;
      lit.push(p);
    }
    // Beside them a press camera with a long lens (spec 0031 #5), on the sill frame, aimed out across the street. In the
    // camera's frame: origin at the body's foot, -z down the lens (out of the window; the glass is 0.09 past its tip).
    {
      const cam = new THREE.Group();
      cam.position.set(0.28, WIN309.y0 + 0.012, -0.03);
      cam.rotation.set(-0.1, AIM, 0, 'YXZ');
      sill.add(cam);
      lit.push(cam);
      const body = k.std(0x2e2a26, 0.75);
      const chrome = k.std(0x8a8a86, 0.3, 0.8);
      k.block(cam, body, 0.14, 0.1, 0.08, 0, 0, 0);
      k.block(cam, body, 0.09, 0.08, 0.03, 0, 0.01, -0.055); // the lens board
      k.block(cam, chrome, 0.04, 0.025, 0.05, -0.035, 0.1, 0.005); // the finder
      const tube = (r: number, len: number, z: number, mat: THREE.Material): void => {
        k.rod(cam, mat, r, len, 0, 0.05 - len / 2, z).rotation.x = Math.PI / 2;
      };
      tube(0.028, 0.12, -0.13, bino); // barrel
      tube(0.031, 0.012, -0.08, chrome); // focus ring
      // The hood, an open tube (so the glass shows down it), and the glass a few mm inside its rim.
      const hood = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 14, 1, true)), k.std(0x3a3632, 0.4, 0.5, { side: THREE.DoubleSide }));
      hood.position.set(0, 0.05, -0.205);
      hood.rotation.x = Math.PI / 2;
      hood.castShadow = true;
      cam.add(hood);
      tube(0.03, 0.003, -0.2165, k.std(0x0a1418, 0.05, 0.9)); // the glass
    }
    tagInteractable('binoculars', ...lit);
    const ph = k.piece(R9 + 0.3, 2.9, -Math.PI / 2);
    k.block(ph, m.walnut, 0.5, 0.75, 0.4, 0, 0, 0);
    // Olive, with a chalk number on it (spec 0034 §4): it reads on the dark stand.
    const phCase = k.block(ph, k.std(0x5a5a3a, 0.6, 0.3), 0.28, 0.16, 0.2, 0, 0.75, 0);
    k.plane(ph, k.std(0xd8d0b8, 0.9), 0.12, 0.05, 0, 0.83, 0.101);
    tagInteractable('phone309', phCase);
    k.rod(ph, k.std(0x111111, 0.4), 0.025, 0.2, 0.06, 0.93, 0).rotation.z = Math.PI / 2;
    k.solidAt(R9 + 0.3, 2.9, 0.42, 0.52, 0.8);
    const wire = new THREE.Mesh(bag.track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(R9 + 0.35, 0.9, 2.9), new THREE.Vector3(R9 + 0.7, 0.05, 3.4), new THREE.Vector3(WIN309.from + 0.1, 0.4, S - 0.2), new THREE.Vector3(WIN309.from + 0.15, WIN309.y0 + 0.02, S - 0.05)]), 16, 0.008, 4)), k.std(0x111111, 0.6));
    g.add(wire);
  }
  // A coat on a hook by the window, an envelope showing in the pocket.
  {
    const hook = k.onWall('e', 3.3, 0.04);
    const coat = k.std(0x2a2620, 0.9);
    k.block(hook, coat, 0.45, 1.0, 0.12, 0, 0.75, 0.06);
    const env = k.block(hook, k.std(0xd8cfb8, 0.8), 0.14, 0.09, 0.01, 0.1, 1.38, 0.13);
    env.rotation.z = 0.15;
    tagInteractable('envelope', env);
  }
  // A waste bin by the table, ash in it, the edges of burnt paper.
  const bin = k.rod(g, k.std(0x3a3a36, 0.5, 0.6), 0.14, 0.32, 9.1, 0, 1.9, 0.12);
  k.rod(g, k.std(0x0c0b0a, 1), 0.12, 0.01, 9.1, 0.3, 1.9);
  // Cream edges of the burnt pages over the ash (spec 0034 §4), so the bin reads when the log is gone.
  const scrap = k.std(0xd8ccb0, 0.9);
  for (let i = 0; i < 4; i++) k.block(g, scrap, 0.07, 0.004, 0.05, 9.1 + Math.cos(i * 1.7) * 0.06, 0.312, 1.9 + Math.sin(i * 1.7) * 0.06, i * 0.9);
  tagInteractable('watchLog', bin);
}

function chairAt(k: RoomKit, c: THREE.Group, wood: THREE.Material): void {
  k.block(c, wood, 0.42, 0.04, 0.42, 0, 0.44, 0);
  for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.block(c, wood, 0.03, 0.44, 0.03, x, 0, z);
  k.block(c, wood, 0.42, 0.45, 0.03, 0, 0.48, -0.2);
}

/** The watch log, open on the table: a page of times in pencil. */
function logTexture(): THREE.Texture {
  return paint(256, 176, (c, w, h) => {
    c.fillStyle = '#d9cfae';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(80,110,160,0.5)';
    for (let y = 18; y < h; y += 12) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
    c.fillStyle = '#2a2a2a';
    c.font = 'italic 10px Georgia, serif';
    const rows = ['9:10  V. in', '9:40  big man, lobby', '10:55 V. light out', '11:20 phoned yard', '11:40 big man 3rd fl.', '12:05 ...', '1:30  V. window?', '2:10  told them'];
    rows.forEach((r, i) => c.fillText(r, 10, 28 + i * 12 + Math.sin(i) * 1.5));
  });
}

/** The Eye's wall: three photographs pinned up, red string between them, names under each. */
function photoWallTexture(): THREE.Texture {
  return paint(512, 320, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const pics: [number, number, string, number][] = [
      [40, 40, 'VALE', -0.05],
      [200, 120, 'HART', 0.04],
      [360, 30, 'PIERCE', 0.07],
    ];
    c.strokeStyle = '#a01818';
    c.lineWidth = 2;
    c.beginPath();
    pics.forEach(([x, y], i) => (i ? c.lineTo(x + 55, y + 10) : c.moveTo(x + 55, y + 10)));
    c.stroke();
    for (const [x, y, name, r] of pics) {
      c.save();
      c.translate(x + 55, y + 75);
      c.rotate(r);
      c.fillStyle = '#e8e2d0';
      c.fillRect(-55, -75, 110, 150);
      c.fillStyle = '#3a3a38';
      c.fillRect(-47, -67, 94, 110);
      c.fillStyle = '#151515';
      c.beginPath();
      c.arc(0, -30, 20, 0, Math.PI * 2);
      c.fill();
      c.fillRect(-32, -8, 64, 52);
      c.fillStyle = '#1a1a1a';
      c.font = 'bold 15px Georgia, serif';
      c.textAlign = 'center';
      c.fillText(name, 0, 64);
      c.fillStyle = '#b02020';
      c.beginPath();
      c.arc(0, -70, 5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    // A red eye drawn over the last one, still wet.
    c.strokeStyle = '#c01818';
    c.lineWidth = 4;
    c.beginPath();
    c.ellipse(415, 92, 34, 16, 0.07, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#c01818';
    c.beginPath();
    c.arc(415, 92, 8, 0, Math.PI * 2);
    c.fill();
  });
}

/** The Eye's mark: an eye in red paint, run where it was thick (spec 0026; the intro's panel shows it over her bed). */
function eyeTexture(size: number): THREE.Texture {
  return paint(size, size, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const red = 'rgba(150, 14, 10, 0.92)';
    c.strokeStyle = red;
    c.fillStyle = red;
    c.lineWidth = w * 0.035;
    c.lineCap = 'round';
    // The lids: two arcs meeting at the corners.
    c.beginPath();
    c.moveTo(w * 0.1, h * 0.5);
    c.quadraticCurveTo(w * 0.5, h * 0.12, w * 0.9, h * 0.5);
    c.quadraticCurveTo(w * 0.5, h * 0.86, w * 0.1, h * 0.5);
    c.stroke();
    // The iris, the pupil left bare.
    c.beginPath();
    c.arc(w * 0.5, h * 0.5, w * 0.15, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.arc(w * 0.5, h * 0.5, w * 0.055, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    // Runs.
    for (let i = 0; i < 9; i++) {
      const x = w * (0.2 + Math.random() * 0.6);
      const y0 = h * (0.5 + Math.random() * 0.2);
      c.lineWidth = w * (0.006 + Math.random() * 0.01);
      c.beginPath();
      c.moveTo(x, y0);
      c.lineTo(x + (Math.random() - 0.5) * 4, y0 + h * (0.08 + Math.random() * 0.3));
      c.stroke();
      c.beginPath();
      c.arc(x, y0 + h * (0.08 + Math.random() * 0.3), c.lineWidth * 0.9, 0, Math.PI * 2);
      c.fill();
    }
  });
}
