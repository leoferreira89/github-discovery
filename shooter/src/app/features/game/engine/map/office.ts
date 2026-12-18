import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ResourceBag } from './kit';
import { licenceTexture, photoTexture, planksTexture, plasterTexture } from './office-textures';
import { OUTLOOKS } from './rooms/outlook';
import { grime, paint, Room, RoomKit } from './rooms/room-kit';
import { buildOfficeAlley } from './rooms/office-alley';
import { buildStreetView } from './rooms/street-view';

/**
 * The Pierce & Hart office (spec 0015, redone in spec 0027, re-laid to its facade): the front office on the ground
 * floor, warm and lit, the furniture modelled from ChatGPT's reference sheets by Hunyuan3D
 * (public/models/hy/office/prop_<name>.glb; boxes stand in until they load).
 *
 * The north wall is the street front, as tools/blender/pierce_hart.py builds it: the two big shop windows behind their
 * blinds, and between them the street door (the facade's vestibule is outside, in its recess). Looking out, room +x is
 * world west. The south wall is the back of the building, two small windows over the yard behind it
 * (rooms/office-alley.ts); the west one (room +x) is the way the man in the flat cap left (the office_intruder comic):
 * smashed, its blind torn down, the alley he ran down straight out of it, the El across its far end.
 *
 *      ▓▓▓▓ shop window ▓▓▓▓     ▒street door▒     ▓▓▓▓ shop window ▓▓▓▓
 *   ┌─────────────────────────────────────────────────────────────┐ north (Delancey)
 *   │ (radiator)          coat rack                (radiator)         │
 *   │ city map           rack                                         ▒ Hart's door
 *   │ cabinets       client chair    ← rug →     client chair         │
 *   │ cabinets   ┌─Thomas's desk─┐            ┌──Hart's desk──┐       │
 *   │ cooler       Thomas's chair                Hart's chair         │
 *   │                            coffee table           bookcases safe │
 *   └──────────── ▓▓ window ══ chesterfield ══ window ▓▓ ──────────────┘ south (the back)
 *
 * Two partners' desks side by side, facing the street door, the clients' chairs across them; the waiting corner
 * between the back windows. A ceiling fan turning slow, two pendant lamps over the desks, the desk lamps on: it is
 * never dark in here.
 */

/** Where the room's floor centre is in the world. */
export const OFFICE_ORIGIN = { x: -49, z: -200 } as const;

const W = 13;
const D = 8;
const H = 3.9;
const N = -D / 2;
const S = D / 2;
const Wst = -W / 2;
const E = W / 2;
const DESK_Z = 0.5;
const DESKS = { thomas: -3.2, hart: 3.2 } as const;
const HARTS_DOOR = -1.6;
/** The street front (pierce_hart.py): the shop windows, 4.1 m wide, sill 0.9, head 3.4; the door between. */
const SHOP = [
  { from: -6.1, to: -2.0 },
  { from: 2.0, to: 6.1 },
];
const SHOP_Y = { y0: 0.9, y1: 3.4 } as const;
/** The street door's opening (its vestibule lies outside the wall line, in the facade's recess). */
const VEST = { hw: 1.3 } as const;
/** The street door, flush in the street wall. */
const STREET_DOOR_Z = N;
/** The back wall's two small windows; the smashed one is room +x (world west). */
const BACK = [
  { from: -2.95, to: -1.25 },
  { from: 1.25, to: 2.95 },
];
const BACK_Y = { y0: 0.85, y1: 2.85 } as const;
/** A desk's things, placed by their offset from its centre on the side facing the door (-z). */
const atDesk = (x: number, dx: number, dz: number) => [x - dx, DESK_Z - dz] as const;

const at = (x: number, z: number) => ({ x: OFFICE_ORIGIN.x + x, z: OFFICE_ORIGIN.z + z });

/** Spots in the room, in world coordinates. */
export const OFFICE_SPOTS = {
  /** Where Thomas stands after coming in, and which way he looks (camera yaw). */
  arrive: { ...at(0, STREET_DOOR_Z + 1.2), yaw: Math.PI },
  streetDoor: at(0, STREET_DOOR_Z + 0.5),
  cabinet: at(Wst + 1.0, 0.2),
  map: at(Wst + 0.7, -2.6),
  message: at(...atDesk(DESKS.thomas, 0.75, 0.75)),
  desk: at(...atDesk(DESKS.hart, -0.6, 0.75)),
  bottle: at(...atDesk(DESKS.hart, 0.6, 0.75)),
  hartsDoor: at(E - 0.5, HARTS_DOOR),
} as const;

/** The Hunyuan props: their real size (width × depth × height, metres) for the stand-in boxes and the collision. */
export const PROPS = {
  desk: [1.7, 0.9, 0.78],
  chair: [0.62, 0.62, 1.0],
  armchair: [0.85, 0.85, 0.85],
  cabinet: [0.48, 0.7, 1.35],
  sofa: [2.1, 0.88, 0.8],
  bookcase: [1.0, 0.38, 2.0],
  safe: [0.7, 0.7, 1.0],
  cooler: [0.4, 0.4, 1.35],
  typewriter: [0.45, 0.36, 0.24],
  telephone: [0.2, 0.24, 0.15],
  lamp: [0.32, 0.2, 0.4],
  radiator: [1.1, 0.22, 0.68],
} as const;
export type PropName = keyof typeof PROPS;

export const OFFICE_PROP_URL = (name: PropName) => `models/hy/office/prop_${name}.glb`;

export function buildOffice(bag: ResourceBag): Room {
  const k = new RoomKit(bag, OFFICE_ORIGIN, W, D, H);
  const g = k.group;
  const darkWood = k.std(0x2a1a10, 0.55);
  const brass = k.std(0xb08a4a, 0.35, 0.8);
  const black = k.std(0x111111, 0.4);

  // ------------------------------------------------------------ the shell: oak boards, cream plaster, dark panelling
  const planks = bag.track(planksTexture());
  planks.wrapS = planks.wrapT = THREE.RepeatWrapping;
  planks.repeat.set(W / 2.4, D / 2.4);
  k.floor(k.std(0xffffff, 0.5, 0, { map: planks }));
  k.ceiling(k.std(0xe8e0cc, 0.9));
  k.lid();
  const plasterTex = bag.track(plasterTexture());
  plasterTex.wrapS = plasterTex.wrapT = THREE.RepeatWrapping;
  const plaster = k.std(0xfff4de, 0.92, 0, { map: plasterTex });
  const wains = { mat: k.std(0x3a2416, 0.55), trim: darkWood, height: 0.8 };
  k.wall('n', plaster, SHOP.map((w) => ({ ...w, ...SHOP_Y })), wains);
  k.wall('s', plaster, BACK.map((w) => ({ ...w, ...BACK_Y })), wains);
  k.wall('w', plaster, [], wains);
  k.wall('e', plaster, [], wains);
  // A picture rail (over the shop windows' heads) and a cornice all round.
  for (const side of ['n', 's', 'e', 'w'] as const) {
    const len = side === 'n' || side === 's' ? W : D;
    const r = k.onWall(side, 0);
    k.block(r, darkWood, len, 0.04, 0.04, 0, 3.52, 0.02);
    k.block(r, k.std(0xd8ccb0, 0.8), len, 0.14, 0.1, 0, H - 0.14, 0.05);
  }

  // ------------------------------------------------------------ the street front: the street door and the shop windows
  // The street door, a glazed pair flush in the wall between the shop windows (lettered from the street side, as the
  // facade's is); its casing and the lintel over the pair.
  const doorWood = k.std(0x4a2e1a, 0.6);
  for (const [s, words] of [[-1, 'PIERCE &\nHART'], [1, 'INVESTI-\nGATIONS']] as const) k.door('n', s * 0.56, doorWood, darkWood, words, 1.1);
  const casing = k.onWall('n', 0);
  for (const s of [-1, 1]) k.block(casing, darkWood, 0.1, 2.4, 0.1, s * VEST.hw, 0, 0.05);
  k.block(casing, darkWood, 2 * VEST.hw + 0.1, 0.12, 0.1, 0, 2.3, 0.05);
  k.door('e', HARTS_DOOR, doorWood, darkWood, 'M. HART\nPRIVATE');
  // The shop windows: bronze transom bar and its two mullions above, the blinds let half down, the cords.
  const bronze = k.std(0x8a6a3a, 0.4, 0.7);
  const slat = k.std(0xd8cca8, 0.7);
  for (const w of SHOP) {
    const win = k.window('n', w.from, w.to, SHOP_Y.y0, SHOP_Y.y1, k.std(0xd8ccb0, 0.6), { mullions: 0, transom: false, view: null, rain: 0.22 });
    const ww = w.to - w.from;
    k.block(win, bronze, ww, 0.06, 0.05, 0, SHOP_Y.y1 - 0.62, -0.1);
    for (const mx of [-ww / 2 + 0.03, 0, ww / 2 - 0.03]) k.block(win, bronze, 0.06, 0.56, 0.05, mx, SHOP_Y.y1 - 0.56, -0.1);
    const bl = k.onWall('n', (w.from + w.to) / 2);
    k.block(bl, darkWood, ww - 0.04, 0.06, 0.07, 0, SHOP_Y.y1 - 0.68, 0.05); // the headrail, under the transom
    // Drawn up: the slats stacked tight under the headrail, the street clear below them.
    for (let i = 0; i < 6; i++) k.block(bl, slat, ww - 0.06, 0.012, 0.06, 0, SHOP_Y.y1 - 0.72 - i * 0.016, 0.05);
    k.block(bl, darkWood, ww - 0.06, 0.03, 0.05, 0, SHOP_Y.y1 - 0.84, 0.05); // the bottom rail
    k.rod(bl, k.std(0xe8e0c8, 0.8), 0.003, 1.5, ww / 2 - 0.25, SHOP_Y.y1 - 2.3, 0.08).castShadow = false; // the cord
  }
  // What they look out on (spec 0032): Delancey at the street, the Riverside across, 309's dark corner window in it.
  buildStreetView(k, bag, N - 0.12, SHOP[0].from, SHOP[1].to, { below: OUTLOOKS.office.below, neon: false, across: OUTLOOKS.office });

  // ------------------------------------------------------------ the back windows: the yard, the alley, the El beyond
  // The west one (room +x) is the way the man in the flat cap left (the office_intruder comic): smashed, its blind torn.
  for (const [wi, w] of BACK.entries()) {
    const broken = wi === 1;
    const frame = k.std(0xd8ccb0, 0.6);
    const win = k.window('s', w.from, w.to, BACK_Y.y0, BACK_Y.y1, frame, broken ? { mullions: 0, transom: false, glass: false, view: null } : { mullions: 1, view: null });
    const blinds = k.onWall('s', (w.from + w.to) / 2);
    const ww = w.to - w.from - 0.04;
    if (!broken) {
      for (let i = 0; i < 12; i++) k.block(blinds, slat, ww, 0.012, 0.06, 0, 2.8 - i * 0.07, 0.05).rotation.x = 0.5;
      k.rod(blinds, k.std(0xe8e0c8, 0.8), 0.003, 0.9, w.to - w.from - 0.3 - (w.to - w.from) / 2, 1.9, 0.08).castShadow = false; // the cord
      continue;
    }
    // The blind torn down: its headrail still screwed up at the left end, ripped loose at the right and sagging; three
    // slats left on the ladder tapes, bunched to the left, the lowest hanging off one tape. The rest on the floor below.
    const cord = k.std(0xe8e0c8, 0.8);
    const sag = 0.18;
    const [rx, ry, rz] = [-ww / 2, 2.8, 0.06];
    const rail = new THREE.Group();
    rail.position.set(rx, ry, rz);
    rail.rotation.z = -sag;
    blinds.add(rail);
    k.block(rail, slat, ww, 0.035, 0.05, ww / 2, -0.035, 0);
    k.block(rail, frame, 0.03, 0.05, 0.06, 0.02, -0.04, 0); // the bracket that held
    // The tapes hang plumb from two points along the rail.
    const tapes = [0.3, 0.75].map((a) => ({ x: rx + a * Math.cos(sag), y: ry - 0.035 - a * Math.sin(sag) }));
    const drops = [0.14, 0.23, 0.4];
    tapes.forEach((t, j) => {
      const len = drops[j === 0 ? 2 : 1] + 0.03;
      k.rod(blinds, cord, 0.004, len, t.x, t.y - len, rz).castShadow = false;
    });
    const tilt = Math.atan2(tapes[1].y - tapes[0].y, tapes[1].x - tapes[0].x);
    const mid = (tapes[0].x + tapes[1].x) / 2;
    for (let i = 0; i < 2; i++) {
      const sl = k.block(blinds, slat, 0.56, 0.012, 0.06, mid, (tapes[0].y + tapes[1].y) / 2 - drops[i], rz);
      sl.rotation.set(0.5 - i * 0.35, 0.12 * (i + 1), tilt);
    }
    // The lowest one hangs off the left tape alone, swung down.
    const loose = new THREE.Group();
    loose.position.set(tapes[0].x, tapes[0].y - drops[2], rz);
    loose.rotation.set(0.2, 0.3, -1.1);
    blinds.add(loose);
    k.block(loose, slat, 0.5, 0.012, 0.06, 0.24, -0.006, 0);
    for (let i = 0; i < 6; i++) {
      const sl = k.block(blinds, slat, ww * (0.5 + Math.random() * 0.5), 0.012, 0.06, (Math.random() - 0.5) * 0.6, 0.004, 0.35 + Math.random() * 0.5);
      sl.rotation.y = (Math.random() - 0.5) * 0.8;
      sl.castShadow = false;
    }
    // He went through it: the pane gone but for jagged teeth round the frame (one mesh), the night and the rain straight
    // through the middle.
    const shard = k.std(0xcfe4ff, 0.05, 0.2, { transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    const hx = (w.to - w.from) / 2;
    const { y0, y1 } = BACK_Y;
    // Each tooth: two points on the frame's inner edge and the tip it broke off at.
    const teeth: [number, number, number, number, number, number][] = [
      [-hx, 0.9, -hx, 1.35, -hx + 0.22, 1.08], // left edge
      [-hx, 1.4, -hx, 2.0, -hx + 0.12, 1.75],
      [-hx, 2.25, -hx, y1, -hx + 0.38, 2.6],
      [hx, y0, hx, 1.25, hx - 0.3, 0.98], // right edge
      [hx, 1.6, hx, 2.3, hx - 0.15, 1.92],
      [-hx, y0, -0.3, y0, -hx + 0.18, 1.28], // the sill, the lower corners
      [0.12, y0, 0.62, y0, 0.36, 1.06],
      [0.62, y0, hx, y0, hx - 0.06, 1.12],
      [-hx, y1, -0.2, y1, -hx + 0.3, 2.42], // the head
      [0.3, y1, hx, y1, hx - 0.12, 2.32],
      [-0.1, y1, 0.3, y1, 0.06, 2.66],
    ];
    const pos: number[] = [];
    teeth.forEach(([ax, ay, bx, by, tx, ty], i) => pos.push(ax, ay, -0.12, bx, by, -0.12, tx, ty, -0.12 + (i % 3) * 0.004));
    const teethGeo = bag.track(new THREE.BufferGeometry());
    teethGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    teethGeo.computeVertexNormals();
    const glassTeeth = new THREE.Mesh(teethGeo, shard);
    glassTeeth.renderOrder = 1;
    win.add(glassTeeth);
    // The cross bars snapped: stubs at the sill and the head, splintered; the left end of the transom still in its
    // mortise, the right half hanging off its end by a splinter.
    const tY = y0 + (y1 - y0) * 0.55;
    k.block(win, frame, 0.04, 0.34, 0.04, 0, y0, -0.1);
    k.block(win, frame, 0.02, 0.09, 0.03, 0.008, y0 + 0.31, -0.1).rotation.z = -0.3;
    k.block(win, frame, 0.04, 0.22, 0.04, 0, y1 - 0.22, -0.1);
    k.block(win, frame, 0.018, 0.08, 0.03, -0.01, y1 - 0.28, -0.1).rotation.z = 0.35;
    k.block(win, frame, 0.26, 0.04, 0.04, -hx + 0.13, tY, -0.1);
    k.block(win, frame, 0.08, 0.018, 0.03, -hx + 0.29, tY + 0.012, -0.1).rotation.z = 0.25;
    const hang = new THREE.Group();
    hang.position.set(hx - 0.01, tY + 0.02, -0.1);
    hang.rotation.z = 1.05;
    win.add(hang);
    k.block(hang, frame, 0.5, 0.04, 0.04, -0.25, -0.04, 0);
    // A little of the glass fell in, on the sill and just under it; most of it is in the alley.
    for (let i = 0; i < 12; i++) {
      const onSill = i < 4;
      const sx = (Math.random() - 0.5) * (onSill ? ww : ww * 0.8);
      const sz = onSill ? 0.03 + (Math.random() - 0.5) * 0.08 : 0.12 + Math.random() * 0.4;
      const sh = k.block(blinds, shard, 0.02 + Math.random() * 0.06, 0.004, 0.015 + Math.random() * 0.04, sx, onSill ? 0.861 : 0.003, sz);
      sh.rotation.y = Math.random() * Math.PI;
      sh.castShadow = false;
    }
  }
  // What they look out on: the yard, and the alley he ran down straight out of the smashed one; the El at its end.
  buildOfficeAlley(k, bag, S + 0.12, (BACK[1].from + BACK[1].to) / 2);

  // ------------------------------------------------------------ the props (Hunyuan models, boxes until they load)
  const { prop, load } = propPlacer(k, bag);
  const TOP = PROPS.desk[2];
  // The desks face the street door (their fronts to -z), the knee-holes and the partners' chairs to the back.
  for (const [who, x] of Object.entries(DESKS)) {
    prop('desk', x, DESK_Z, 0);
    prop('chair', ...atDesk(x, 0, -0.95), Math.PI);
    prop('armchair', ...atDesk(x, 0, 1.25), 0);
    prop('lamp', ...atDesk(x, -0.55, -0.15), 0, TOP, false);
    if (who === 'thomas') {
      prop('typewriter', ...atDesk(x, 0.05, -0.05), 0, TOP, false);
      prop('telephone', ...atDesk(x, 0.6, -0.2), -0.4, TOP, false);
    } else {
      prop('telephone', ...atDesk(x, -0.25, -0.25), 0.3, TOP, false);
    }
  }
  for (const w of SHOP) prop('radiator', (w.from + w.to) / 2, N + 0.13, 0); // under the shop windows
  for (const z of [-0.4, 0.2, 0.8]) prop('cabinet', Wst + 0.37, z, Math.PI / 2);
  prop('cooler', Wst + 0.3, 1.7, Math.PI / 2);
  prop('sofa', 0, S - 0.48, Math.PI); // between the back windows, under their sills
  prop('bookcase', 3.75, S - 0.21, Math.PI);
  prop('bookcase', 4.8, S - 0.21, Math.PI);
  prop('safe', E - 0.4, S - 0.5, -Math.PI / 2);
  load();
  // What he pulled out: a drawer left open in the middle cabinet, files all over the floor.
  const drawer = k.piece(Wst + 0.37 + 0.42, 0.2, Math.PI / 2);
  k.block(drawer, k.std(0x4a5236, 0.6, 0.3), 0.44, 0.26, 0.5, 0, 0.95, 0);
  const sheet = [0xe8e0cc, 0xd8ccae, 0xc8b890, 0xefe8d8];
  for (let i = 0; i < 34; i++) {
    const px = Wst + 0.75 + Math.random() * 1.5;
    const pz = -1.2 + Math.random() * 2.6;
    const pg = k.block(g, k.std(sheet[i % 4], 0.95), 0.21, 0.002, 0.29, px, 0.003 + i * 0.0004, pz);
    pg.rotation.y = Math.random() * Math.PI;
    pg.castShadow = false;
  }
  for (let i = 0; i < 4; i++) {
    const f = k.block(g, k.std(0xb89a5a, 0.9), 0.24, 0.012, 0.32, Wst + 0.9 + i * 0.4, 0.004, -0.9 + Math.random() * 1.8);
    f.rotation.y = Math.random() * Math.PI; // the manila folders, emptied
    f.castShadow = false;
  }

  // ------------------------------------------------------------ on the desks
  // Thomas's: the answering machine, its red light blinking, a cold coffee, files; Hart's: the bottle, two glasses.
  const tx = DESKS.thomas;
  const machine = k.piece(...atDesk(tx, -0.2, 0.2), 0);
  machine.position.y = TOP;
  k.block(machine, k.std(0x2a2522, 0.5, 0.3), 0.3, 0.09, 0.2, 0, 0, 0);
  for (const s of [-1, 1]) k.rod(machine, black, 0.045, 0.012, s * 0.07, 0.09, -0.02);
  const redLight = k.sphere(machine, k.std(0x400000, 0.4, 0, { emissive: 0xff2020, emissiveIntensity: 2 }), 0.01, 0.12, 0.07, 0.1);
  redLight.castShadow = false;
  const [cupX, cupZ] = atDesk(tx, 0.45, 0.2);
  k.rod(g, k.std(0xe8e4da, 0.3), 0.045, 0.09, cupX, TOP, cupZ);
  k.rod(g, k.std(0x2a1a0a, 0.3), 0.04, 0.004, cupX, TOP + 0.085, cupZ);
  const [fileX, fileZ] = atDesk(tx, -0.55, 0.25);
  for (let i = 0; i < 3; i++) k.block(g, k.std([0xc8b88a, 0xb8a878, 0xd0c098][i], 0.9), 0.32, 0.02, 0.24, fileX, TOP + i * 0.02, fileZ).rotation.y = i * 0.12;
  const hx = DESKS.hart;
  const glassMat = k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.4 });
  const [btX, btZ] = atDesk(hx, 0.5, 0.15);
  k.rod(g, k.std(0x5a2a0a, 0.15, 0.1, { transparent: true, opacity: 0.85 }), 0.04, 0.26, btX, TOP, btZ);
  k.rod(g, k.std(0x5a2a0a, 0.15), 0.014, 0.06, btX, TOP + 0.26, btZ);
  for (const dx of [0.3, 0.65]) {
    const [gx, gz] = atDesk(hx, dx, 0.3);
    k.rod(g, glassMat, 0.035, 0.08, gx, TOP, gz);
  }
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.07, 0.02, hx - 0.1, TOP, DESK_Z - 0.25); // his ashtray
  k.block(g, k.std(0x2a3a5a, 0.7), 0.22, 0.04, 0.3, hx + 0.6, TOP, DESK_Z - 0.2); // a ledger, shut

  // ------------------------------------------------------------ the walls: the city map, Hart's licence, the coat rack
  const mapTex = paint(512, 340, (c, w, h) => {
    c.fillStyle = '#d8ccaa';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(90, 70, 40, 0.55)';
    c.lineWidth = 1;
    for (let x = 0; x < w; x += 22) {
      c.beginPath();
      c.moveTo(x + Math.sin(x) * 6, 0);
      c.lineTo(x - 10, h);
      c.stroke();
    }
    for (let y = 0; y < h; y += 20) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y + Math.cos(y) * 8);
      c.stroke();
    }
    c.fillStyle = '#6a8aa8';
    c.beginPath();
    c.moveTo(0, h * 0.72);
    c.bezierCurveTo(w * 0.3, h * 0.62, w * 0.6, h * 0.85, w, h * 0.7);
    c.lineTo(w, h);
    c.lineTo(0, h);
    c.fill(); // the river
    for (const [x, y] of [[0.3, 0.4], [0.72, 0.66]]) {
      c.fillStyle = '#b01a14';
      c.beginPath();
      c.arc(x * w, y * h, 6, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = '#b01a14';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0.72 * w, 0.66 * h, 22, 0, Math.PI * 2);
    c.stroke();
    grime(c, w, h, 0.5);
  });
  const mapG = k.onWall('w', -2.6);
  k.block(mapG, darkWood, 1.5, 1.04, 0.03, 0, 1.38, 0.015);
  k.plane(mapG, k.std(0xffffff, 0.85, 0, { map: bag.track(mapTex) }), 1.4, 0.94, 0, 1.9, 0.032);
  const lic = k.onWall('e', HARTS_DOOR - 1.2);
  k.block(lic, darkWood, 0.42, 0.32, 0.025, 0, 1.55, 0.012);
  k.plane(lic, k.std(0xffffff, 0.6, 0, { map: bag.track(licenceTexture()) }), 0.36, 0.26, 0, 1.71, 0.026);
  const ph = k.onWall('e', HARTS_DOOR - 1.75);
  k.block(ph, darkWood, 0.3, 0.38, 0.025, 0, 1.5, 0.012);
  k.plane(ph, k.std(0xffffff, 0.6, 0, { map: bag.track(photoTexture()) }), 0.24, 0.32, 0, 1.69, 0.026);
  // The coat rack by the street door, Hart's hat still on it.
  const RACK = { x: -VEST.hw - 0.35, z: STREET_DOOR_Z + 0.35 }; // on the pier between the door and the window
  const rack = k.piece(RACK.x, RACK.z);
  k.rod(rack, darkWood, 0.2, 0.03, 0, 0, 0);
  k.rod(rack, darkWood, 0.025, 1.85, 0, 0.03, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    k.rod(rack, darkWood, 0.012, 0.2, Math.cos(a) * 0.08, 1.7, Math.sin(a) * 0.08).rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
  }
  k.rod(rack, k.std(0x3a3228, 0.85), 0.16, 0.02, 0.1, 1.86, 0); // Hart's hat: the brim
  k.rod(rack, k.std(0x3a3228, 0.85), 0.1, 0.1, 0.1, 1.88, 0);
  k.solidAt(RACK.x, RACK.z, 0.4, 0.4, 1.9);

  // ------------------------------------------------------------ the waiting corner: the low table, the magazines
  const T = { x: 0, z: S - 1.5 };
  k.block(g, darkWood, 1.0, 0.04, 0.55, T.x, 0.42, T.z);
  for (const [lx, lz] of [[-0.45, -0.23], [0.45, -0.23], [-0.45, 0.23], [0.45, 0.23]]) k.block(g, darkWood, 0.04, 0.42, 0.04, T.x + lx, 0, T.z + lz);
  for (let i = 0; i < 3; i++) {
    const cover = paint(64, 84, (c, w, h) => {
      c.fillStyle = ['#a03a2a', '#2a4a7a', '#d8b040'][i];
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f0e8d0';
      c.fillRect(6, 6, w - 12, 14);
      c.fillStyle = 'rgba(0, 0, 0, 0.3)';
      c.fillRect(10, 28, w - 20, h - 40);
    });
    k.block(g, k.std(0xffffff, 0.8, 0, { map: bag.track(cover) }), 0.22, 0.01, 0.3, T.x - 0.25 + i * 0.12, 0.46 + i * 0.01, T.z + (i - 1) * 0.04).rotation.y = (i - 1) * 0.3;
  }
  k.solidAt(T.x, T.z, 1.0, 0.55, 0.46);
  // The rug under the desks.
  const rugTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#6a2018';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c8a050';
    c.lineWidth = 6;
    c.strokeRect(14, 14, w - 28, h - 28);
    c.strokeStyle = '#2a1a3a';
    c.lineWidth = 10;
    c.strokeRect(34, 34, w - 68, h - 68);
    c.fillStyle = 'rgba(200, 160, 80, 0.5)';
    c.beginPath();
    c.ellipse(w / 2, h / 2, 50, 30, 0, 0, Math.PI * 2);
    c.fill();
    grime(c, w, h, 1.2);
  });
  const rug = k.block(g, k.std(0xffffff, 0.98, 0, { map: bag.track(rugTex) }), 8.6, 0.01, 3.6, 0, 0, DESK_Z - 0.3);
  rug.castShadow = false;

  // ------------------------------------------------------------ light: never dark in here
  // The ceiling fan, turning slow, its glass bowl lit.
  const fan = new THREE.Group();
  fan.position.set(0, H - 0.45, DESK_Z - 0.6);
  g.add(fan);
  k.rod(g, brass, 0.02, 0.35, 0, H - 0.35, DESK_Z - 0.6);
  k.rod(fan, brass, 0.12, 0.12, 0, 0, 0);
  const blades = new THREE.Group();
  fan.add(blades);
  for (let i = 0; i < 4; i++) {
    const b = k.block(blades, darkWood, 0.6, 0.012, 0.13, 0, 0.04, 0);
    b.position.set(Math.cos((i * Math.PI) / 2) * 0.42, 0.05, Math.sin((i * Math.PI) / 2) * 0.42);
    b.rotation.y = -(i * Math.PI) / 2;
  }
  const bowl = k.sphere(fan, k.std(0xfff0d0, 0.3, 0, { emissive: 0xffe0a8, emissiveIntensity: 1.4 }), 0.14, 0, -0.06, 0);
  bowl.castShadow = false;
  // The bowl throws its light down (spec 0036 QA): a spot, so the ceiling over it isn't lit white and blooming, and one
  // shadow map instead of a point light's six.
  const main = k.addLight(new THREE.SpotLight(0xffe2b8, 7, 12, 1.25, 0.8, 1.4), 0, H - 0.7, DESK_Z - 0.6);
  main.target.position.set(0, 0, DESK_Z - 0.6);
  g.add(main.target);
  main.castShadow = true;
  main.shadow.mapSize.set(1024, 1024);
  main.shadow.camera.near = 0.2;
  main.shadow.bias = -0.002;
  // A green-shaded pendant over each desk.
  for (const x of Object.values(DESKS)) {
    k.rod(g, black, 0.006, 0.9, x, H - 0.9, DESK_Z);
    const shade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.24, 0.2, 18, 1, true)), k.std(0x1e4a2e, 0.4, 0.3, { side: THREE.DoubleSide }));
    shade.position.set(x, H - 1.0, DESK_Z);
    g.add(shade);
    k.sphere(g, k.std(0xfff4d8, 0.3, 0, { emissive: 0xfff0c8, emissiveIntensity: 2 }), 0.05, x, H - 1.08, DESK_Z).castShadow = false;
    // Down only, under the shade (the ceiling over it stays dark).
    const pend = k.addLight(new THREE.SpotLight(0xffdca0, 3.5, 5, 1.05, 0.7, 1.6), x, H - 1.15, DESK_Z);
    pend.target.position.set(x, 0, DESK_Z);
    g.add(pend.target);
    // The desk lamp's pool of light.
    k.addLight(new THREE.PointLight(0xffd59a, 1.0, 2.2, 1.6), x + 0.55, TOP + 0.45, DESK_Z - 0.1);
  }
  // The street's light through the blinds, the Riverside's red marquee across the way; a warm fill for the corners.
  k.addLight(new THREE.PointLight(0x6a88ff, 3, 6, 1.4), 4.05, 2.2, N + 0.6);
  const neon = k.addLight(new THREE.PointLight(0xff3a30, 3, 5, 1.6), -2.9, 2.3, N + 0.5);
  // The fills hang lower than the ceiling's reach, so no wall or ceiling passes the bloom threshold (spec 0036 QA).
  k.addLight(new THREE.PointLight(0xffe8c8, 3, 9, 1.2), -3.4, 2.1, 2.2);
  k.addLight(new THREE.PointLight(0xffe8c8, 3, 9, 1.2), 3.4, 2.1, 2.2);
  k.addLight(new THREE.PointLight(0xffe8c8, 2.6, 8, 1.2), E - 1.2, 2.1, HARTS_DOOR);
  k.addLight(new THREE.PointLight(0xffe8c8, 2.2, 8, 1.2), Wst + 1.2, 2.1, -1.5);

  let blink = 0;
  k.every((dt, t) => {
    blades.rotation.y += dt * 1.6;
    blink += dt;
    (redLight.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.floor(blink * 1.5) % 2 ? 0.15 : 2.5;
    neon.intensity = Math.random() < 0.02 ? 0.6 : 3 + Math.sin(t * 30) * 0.2; // the neon buzzes now and then
  });

  return k.finish();
}

/**
 * Places the Hunyuan office props in a room (the office, Hart's room): `prop()` puts a stand-in box and its collision
 * where one goes, its front turned `rotY` (0: facing +z), on the floor or on something (`y`); `load()` then swaps
 * the boxes for the models as they come in.
 */
export function propPlacer(k: RoomKit, bag: ResourceBag) {
  const slots: { name: PropName; at: THREE.Group }[] = [];
  const standIn = k.std(0x3a2a1e, 0.8);
  const prop = (name: PropName, x: number, z: number, rotY: number, y = 0, solid = true) => {
    const p = k.piece(x, z, rotY);
    p.position.y = y;
    const [w, d, h] = PROPS[name];
    const box = k.block(p, standIn, w, h, d, 0, 0, 0);
    box.name = 'standIn';
    slots.push({ name, at: p });
    if (solid) k.solidAt(x, z, w, d, y + h, Math.abs(Math.sin(rotY)) > 0.5);
    return p;
  };
  return { prop, load: () => loadProps(slots, bag) };
}

/** Swaps each stand-in box for its Hunyuan model as the models load (keeps the boxes where one fails). */
function loadProps(slots: { name: PropName; at: THREE.Group }[], bag: ResourceBag): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return;
  const draco = new DRACOLoader().setDecoderPath('draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const names = [...new Set(slots.map((s) => s.name))];
  for (const name of names) {
    loader
      .loadAsync(OFFICE_PROP_URL(name))
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = m.receiveShadow = true;
          bag.track(m.geometry);
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) bag.track(mat);
        });
        for (const s of slots) {
          if (s.name !== name) continue;
          const old = s.at.getObjectByName('standIn');
          if (old) s.at.remove(old);
          s.at.add(gltf.scene.clone());
        }
      })
      .catch(() => console.warn(`Office prop ${name} failed to load; keeping its stand-in.`));
  }
}
