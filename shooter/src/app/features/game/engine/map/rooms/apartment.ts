import * as THREE from 'three';
import { ResourceBag } from '../kit';
import type { ShootableLight } from '../lights';
import { hyProps, PropSizes } from './hy-props';
import { grime, paint, Room, RoomKit } from './room-kit';
import { buildStreetView } from './street-view';

/**
 * Thomas's apartment, 4C in the Calloway Building on Garnet Street (spec 0037): where the game opens, at 23:47. A
 * one-floor walk-up, four floors over a narrow street in the rain. Layout: spec 0037, "Layout (level designer)".
 *
 *                 living window (Garnet St)                bedroom window
 *   ┌──────────────▓▓▓▓▓▓▓▓───────────────────┬─────────────▓▓▓▓──────────┐ z -3.5
 *   │ icebox                  radio    [phone]│ wardrobe     ┌───bed────┐│
 *   │ sink+counter                  ☐ armchair│              │          ││
 *   │ stove                          (coat)   ·  doorway     └──────────┘│
 *   │                         rug             ·        ✕spawn   [nightst.]│ ← lamp
 *   │                                         ├─────────┬──▒bath door▒───┤ z 1.0
 *   │    kitchen table + 2 chairs             │  entry  │ toilet    sink │
 *   │    (keys, transfer)                     │  hall   │       (mirror) │ ← bulb
 *   │                        desk             │         │ ═══ tub ═══    │
 *   └─────────────────────────────────────────┴──▒door▒─┴────────────────┘ z 3.5
 *  x -4.5                                   x 1.4     x 2.4             x 4.5
 *
 * He wakes standing by the bed, the nightstand in front of him: the lamp on, the clock at 23:47, a photograph in a
 * frame he never bought. The bathroom door is ajar on his right, its bare bulb the only cold light in the place. Out
 * through the partition's doorway, the living room: the answering machine's red light blinking by the armchair, his
 * coat thrown over it, the kitchen table with the keys and a bus transfer, and the front door, "4C", in the little
 * entry hall beside the bathroom.
 *
 * The nightstand, the clock, the frame, the coat, the phone and its machine, and the front door are Hunyuan3D models
 * (models/hy/apartment, tools/blender/apartment_props.py), the armchair the office's; each stands in as a box until it
 * loads. The rest is the flat's kit, each piece its own small builder.
 */

export const APARTMENT_ORIGIN = { x: -90, z: -860 } as const;
const W = 9;
const D = 7;
const H = 2.9;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const Wst = -W / 2;
/** The bedroom's west partition and its doorway to the living room (along z). */
const PART_X = 1.4;
const BED_DOOR = { from: -0.3, to: 0.7 };
/** The bedroom's south partition, the bathroom door in it (along x). */
const PART_Z = 1.0;
const BATH_DOOR = { from: 2.9, to: 3.85 };
/** The entry hall's east wall (the bathroom's west), and the front door in the south wall. */
const HALL_X = 2.4;
const FRONT_DOOR_X = 1.9;
const LIV_WIN = { from: -2.8, to: -1.2, y0: 0.75, y1: 2.15 };
const BED_WIN = { from: 2.6, to: 3.6, y0: 0.75, y1: 2.15 };
/** How far the floor is over Garnet Street: a 4th floor (4.2 m ground floor, two of 3.3 m). */
const BELOW = 10.6;

const NIGHTSTAND = { x: 4.2, z: -0.85 };
const ARMCHAIR = { x: 0.2, z: -1.6 };
const SIDE_TABLE = { x: 1.05, z: -3.1 };
const RADIO = { x: -0.7, z: N + 0.25 };
const TABLE = { x: -3.0, z: 1.9 };
const SINK = { x: 4.25, z: 2.25 };

/** The apartment's models (models/hy/apartment/prop_<name>.glb): width × depth × height. */
const APARTMENT_PROPS = {
  nightstand: [0.45, 0.41, 0.6],
  clock: [0.13, 0.06, 0.19],
  phone: [0.44, 0.21, 0.11],
  frame: [0.2, 0.1, 0.15], // landscape, the diner snapshot baked in
  coat: [0.79, 0.82, 0.71],
  door: [1.04, 0.18, 2.12],
} as const satisfies PropSizes<string>;
const OFFICE_PROPS = { armchair: [0.85, 0.85, 0.85] } as const satisfies PropSizes<string>;

const at = (x: number, z: number) => ({ x: APARTMENT_ORIGIN.x + x, z: APARTMENT_ORIGIN.z + z });

/** Where things are, in world coordinates (the gameplay wiring: chapter1.ts, rooms/index.ts). */
export const APARTMENT_SPOTS = {
  /** The spawn: standing by the bed, facing the nightstand (east, a touch north). */
  arrive: { ...at(3.2, -0.5), yaw: -1.25 },
  /** The bed's edge (south side), if the bed gets a prompt of its own. */
  bed: at(3.0, -1.0),
  /** 1st [E] the photograph, 2nd [E] the drawer with the .38. */
  nightstand: at(4.0, -0.8),
  /** WASH YOUR HANDS; afterwards LOOK IN THE MIRROR (spec 0037: one spot, two steps). */
  sink: at(3.75, 2.25),
  /** The mirror over the sink, if it gets its own prompt (0.3 m from the sink's: gate it behind the wash). */
  mirror: at(4.05, 2.25),
  /** His wet coat over the armchair. */
  coat: at(0.0, -1.2),
  /** The answering machine (1st [E]: the messages) and the phone (2nd [E]: call the agency), on one side table. */
  machine: at(1.0, -2.55),
  phone: at(1.0, -2.55),
  radio: at(-0.7, -2.8),
  /** The kitchen table: the keys and the bus transfer. */
  table: at(-3.0, 1.45),
  /** The front door, "4C": gated until he has washed and has the .38. */
  frontDoor: at(FRONT_DOOR_X, 3.0),
  /** Back in by the front door, looking into the room (only if the story ever brings him home again). */
  fromDoor: { ...at(FRONT_DOOR_X, 2.6), yaw: 0 },
} as const;

/** The apartment's moving parts, for the chapter to drive. */
export interface Apartment extends Room {
  /** The nightstand's drawer slides open (the .38 taken). */
  openDrawer(): void;
  /** He puts the coat on: it goes from the armchair. */
  takeCoat(): void;
  /** The keys and the transfer go into his pocket. */
  takeKeys(): void;
  /** The machine's red light stops blinking once the messages have played. */
  messagesHeard(): void;
  /** As it was at 23:47, for a new game: the drawer shut, the keys and the transfer on the table, the light blinking. */
  reset(): void;
}

interface Mats {
  pine: THREE.Material;
  darkWood: THREE.Material;
  walnut: THREE.Material;
  enamel: THREE.Material;
  chrome: THREE.Material;
  black: THREE.Material;
  fabric: THREE.Material;
  brass: THREE.Material;
}

export function buildApartment(bag: ResourceBag): Apartment {
  const k = new RoomKit(bag, APARTMENT_ORIGIN, W, D, H);
  const g = k.group;
  const m: Mats = {
    pine: k.std(0x6a4a2a, 0.7),
    darkWood: k.std(0x2e1c10, 0.6),
    walnut: k.std(0x3a2414, 0.5),
    enamel: k.std(0xe8e4da, 0.3, 0.1),
    chrome: k.std(0xb8bcc0, 0.25, 0.85),
    black: k.std(0x121212, 0.5),
    fabric: k.std(0x4a3a30, 0.95),
    brass: k.std(0xb08a48, 0.35, 0.8),
  };

  // ------------------------------------------------------------ the shell
  const paperTex = paint(256, 256, (c, w, h) => {
    // A bachelor's paper: a faded stripe, gone yellow by the ceiling.
    c.fillStyle = '#6e6a58';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(40, 36, 28, 0.28)';
      c.fillRect(x, 0, 10, h);
      c.fillStyle = 'rgba(190, 170, 120, 0.12)';
      c.fillRect(x + 16, 0, 2, h);
    }
    const grad = c.createLinearGradient(0, 0, 0, h * 0.4);
    grad.addColorStop(0, 'rgba(90, 70, 30, 0.3)');
    grad.addColorStop(1, 'rgba(90, 70, 30, 0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h * 0.4);
    grime(c, w, h, 1.1);
  });
  const boardsTex = paint(256, 512, (c, w, h) => {
    for (let x = 0; x < w; x += 32) {
      const v = 62 + Math.random() * 18;
      c.fillStyle = `rgb(${v}, ${v * 0.66}, ${v * 0.42})`;
      c.fillRect(x, 0, 32, h);
      c.fillStyle = 'rgba(0, 0, 0, 0.6)';
      c.fillRect(x, 0, 2, h);
      c.fillRect(x, Math.random() * h, 32, 2);
    }
    grime(c, w, h, 1.4);
  });
  k.floor(k.textured(boardsTex, W / 2, D / 3, { roughness: 0.7 }));
  k.ceiling(k.std(0xb4ac9a, 0.95));
  k.lid();
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.9 });
  const skirting = { mat: k.std(0x4a3a2a, 0.8), trim: m.darkWood, height: 0.12 };
  k.wall('n', paper, [LIV_WIN, BED_WIN], skirting);
  k.wall('s', paper, [], skirting);
  k.wall('w', paper, [], skirting);
  k.wall('e', paper, [], skirting);
  k.partition(PART_X, N, PART_X, PART_Z, 0.12, paper, [{ ...BED_DOOR, y1: 2.05 }]);
  k.block(g, m.darkWood, 0.18, 0.08, BED_DOOR.to - BED_DOOR.from + 0.16, PART_X, 2.05, (BED_DOOR.from + BED_DOOR.to) / 2);
  k.partition(PART_X, PART_Z, E, PART_Z, 0.12, paper, [{ ...BATH_DOOR, y1: 2.05 }]);
  k.block(g, m.darkWood, BATH_DOOR.to - BATH_DOOR.from + 0.16, 0.08, 0.18, (BATH_DOOR.from + BATH_DOOR.to) / 2, 2.05, PART_Z);
  k.partition(HALL_X, PART_Z, HALL_X, S, 0.12, paper);

  // The windows onto Garnet Street, four floors down; the street under them (off the map: the generic row across).
  const frame = k.std(0xd8d0bc, 0.6);
  k.window('n', LIV_WIN.from, LIV_WIN.to, LIV_WIN.y0, LIV_WIN.y1, frame, { mullions: 1, view: null });
  k.window('n', BED_WIN.from, BED_WIN.to, BED_WIN.y0, BED_WIN.y1, frame, { mullions: 0, view: null });
  buildStreetView(k, bag, N - 0.12, LIV_WIN.from, BED_WIN.to, { below: BELOW, road: 9, neon: false });
  // Half-drawn curtains on wires.
  k.block(g, k.std(0x6a5a48, 0.95), 0.45, 1.5, 0.03, LIV_WIN.from + 0.2, 0.7, N + 0.08);
  k.block(g, k.std(0x6a5a48, 0.95), 0.4, 1.5, 0.03, BED_WIN.to - 0.18, 0.7, N + 0.08);

  // ------------------------------------------------------------ the bedroom
  const hy = hyProps(k, bag, 'apartment', APARTMENT_PROPS);
  const office = hyProps(k, bag, 'office', OFFICE_PROPS);
  buildBed(k, m);
  // The nightstand (its "drawer" node slides out along its +z), the clock and the frame on its top, turned to the bed.
  hy.prop('nightstand', NIGHTSTAND.x, NIGHTSTAND.z, -Math.PI / 2);
  hy.prop('clock', NIGHTSTAND.x - 0.1, NIGHTSTAND.z - 0.13, -Math.PI / 2 + 0.25, 0.6, false);
  hy.prop('frame', NIGHTSTAND.x - 0.08, NIGHTSTAND.z + 0.11, -Math.PI / 2 - 0.2, 0.6, false);
  const lamp = buildBedsideLamp(k, m);
  buildWardrobe(k, m);

  // ------------------------------------------------------------ the bathroom
  buildBathroomShell(k);
  buildSinkAndMirror(k, m);
  buildToilet(k, m);
  buildTub(k, m);
  // The bare bulb on its flex, no shade: shootable (holstered here, spec 0037).
  // A 40 W bulb, not a flare: the tiles are pale, so the light is low and falls off as a real one does, and the glass
  // stays under the bloom threshold (noir-post.ts: 0.85).
  const bathBulb = k.bulb(3.3, 2.0, 0.45, 0xfff0d0, 1.8, 2.6, false);
  bathBulb.light.decay = 2;
  for (const gl of bathBulb.glows) gl.material = k.bag.track(new THREE.MeshBasicMaterial({ color: 0xe0cfa8 }));

  // ------------------------------------------------------------ the living room and the kitchenette
  buildKitchenette(k, m);
  const pocket = buildKitchenTable(k, bag, m);
  // The office's armchair, turned to the radio, his wet coat thrown over it (fitted to that chair).
  office.prop('armchair', ARMCHAIR.x, ARMCHAIR.z, armchairYaw());
  const coatProp = hy.prop('coat', ARMCHAIR.x, ARMCHAIR.z, armchairYaw(), 0, false);
  buildSideTable(k, m);
  // The phone (its x < 0 half) and the answering machine (x > 0), facing the room; its red lamp is the mesh "light".
  hy.prop('phone', SIDE_TABLE.x, SIDE_TABLE.z, 0, 0.7, false);
  buildRadio(k, m);
  buildDesk(k, m);
  const rug = k.block(g, k.std(0x4a2a26, 0.98), 2.2, 0.008, 1.6, -1.4, 0, 0.3);
  rug.receiveShadow = true;
  // The front door: the model's +z is the inside (the chain, the deadbolt), so it turns to face the room, against the
  // south wall's inner face (the wall itself stays solid: the door is a way out by [E], not walked through).
  hy.prop('door', FRONT_DOOR_X, S - APARTMENT_PROPS.door[1] / 2, Math.PI, 0, false);

  // ------------------------------------------------------------ light
  // The street's cold light through the living-room window, a dim fill. Neither is shootable or casts shadows.
  k.addLight(new THREE.PointLight(0x6a88ff, 2, 6, 1.4), -2.0, 2.2, N + 0.5);
  k.addLight(new THREE.PointLight(0x8a7a6a, 0.9, 10, 1), 0, H - 0.2, 0);
  // The living room's own light: a pendant over the kitchen table and a bare ceiling bulb by the armchair, both warm,
  // left on when he came in. Their shades and bulbs held under the bloom threshold, like the bedside lamp's.
  buildPendant(k, TABLE.x, TABLE.z, 2.05, 3, 6);
  buildPendant(k, -1.0, -1.0, H - 0.22, 3, 8); // short, above the camera
  // The lamp's spill over the bed, soft and high, so the bedroom reads without the lamp itself being hot.
  k.addLight(new THREE.PointLight(0xffc887, 0.5, 4, 2), 3.3, 1.9, -1.2);

  // ------------------------------------------------------------ what moves
  k.keep(...pocket, ...lamp.glows);
  let drawer: THREE.Object3D | null = null;
  let drawerShut = 0;
  let drawerOpen = 0;
  let drawerTarget = 0;
  let heard = false;
  // The machine's red lamp gets a material of its own, to blink (the model's is shared by every copy).
  const ledMat = k.std(0x400a0a, 0.3, 0, { emissive: 0xff2010, emissiveIntensity: 2 });
  const slideDrawer = () => {
    if (drawer) drawer.position.z = drawerShut + drawerOpen;
  };
  hy.load((name, model) => {
    if (name === 'nightstand') {
      drawer = model.getObjectByName('drawer') ?? null;
      drawerShut = drawer?.position.z ?? 0;
      slideDrawer();
    }
    if (name === 'phone') {
      const light = model.getObjectByName('light') as THREE.Mesh | undefined;
      if (light?.isMesh) {
        light.material = ledMat;
        light.castShadow = false;
      }
    }
  });
  office.load();
  k.every((dt, t) => {
    if (drawerOpen !== drawerTarget) {
      drawerOpen = Math.min(drawerTarget, drawerOpen + dt * 0.8);
      slideDrawer();
    }
    ledMat.emissiveIntensity = heard ? 0.15 : Math.sin(t * 5) > 0 ? 2.2 : 0.2;
  });

  const room = k.finish();
  return {
    ...room,
    openDrawer: () => {
      drawerTarget = 0.25;
    },
    takeCoat: () => {
      coatProp.visible = false;
    },
    takeKeys: () => {
      for (const p of pocket) p.visible = false;
    },
    messagesHeard: () => {
      heard = true;
    },
    reset: () => {
      drawerOpen = drawerTarget = 0;
      slideDrawer();
      for (const p of pocket) p.visible = true;
      coatProp.visible = true;
      heard = false;
    },
  };
}

// ---------------------------------------------------------------- the bedroom's things

/** The bed, its head against the east wall, the covers thrown back on his side (flat.ts's bed). */
function buildBed(k: RoomKit, m: Mats): void {
  const bed = k.piece(3.5, -1.975, -Math.PI / 2);
  k.block(bed, m.darkWood, 1.42, 1.05, 0.06, 0, 0, -1.0); // headboard
  k.block(bed, m.darkWood, 1.42, 0.6, 0.06, 0, 0, 1.0); // footboard
  k.block(bed, m.darkWood, 1.4, 0.2, 1.95, 0, 0.25, 0);
  k.block(bed, k.std(0xe0d8c8, 0.95), 1.34, 0.16, 1.9, 0, 0.45, 0); // mattress
  const blanket = k.block(bed, k.std(0x3a4450, 0.95), 1.36, 0.06, 1.2, 0.05, 0.6, 0.35);
  blanket.rotation.y = -0.06;
  k.block(bed, k.std(0x2e3640, 0.95), 0.7, 0.16, 0.5, -0.3, 0.62, -0.1); // thrown back, the side he got out of
  // The sheet on his side: a rust-brown smear where his hand was.
  k.block(bed, k.std(0x5a1e14, 0.9), 0.2, 0.005, 0.3, -0.35, 0.615, 0.2).rotation.y = 0.4;
  for (const s of [-1, 1]) k.block(bed, k.std(0xf0ece0, 0.95), 0.55, 0.12, 0.35, s * 0.33, 0.6, -0.75); // pillows
  k.solid(2.5, E, -2.7, -1.25, 0, 0.7);
}

/** The bedside lamp on the nightstand: the room's key light, the only shadow caster, and shootable. */
/** A hanging lamp: a cord from the ceiling, a dark tin shade, a dim bulb, and a warm light just under it. */
function buildPendant(k: RoomKit, x: number, z: number, y: number, intensity: number, distance: number): void {
  const base = k.piece(x, z);
  const cord = k.bag.track(new THREE.MeshBasicMaterial({ color: 0x111111 }));
  k.rod(base, cord, 0.006, H - y - 0.1, 0, y + 0.1, 0);
  const shade = k.rod(base, k.std(0x2e3a30, 0.6, 0.4, { side: THREE.DoubleSide }), 0.16, 0.12, 0, y - 0.02, 0, 0.03);
  shade.castShadow = false;
  const bulb = new THREE.Mesh(k.ball, k.bag.track(new THREE.MeshBasicMaterial({ color: 0xa88850 })));
  bulb.scale.setScalar(0.05);
  base.add(bulb);
  bulb.position.set(0, y - 0.04, 0);
  k.addLight(new THREE.PointLight(0xffcf96, intensity, distance, 1.2), x, y - 0.12, z);
}

function buildBedsideLamp(k: RoomKit, m: Mats): ShootableLight {
  const lx = NIGHTSTAND.x + 0.08;
  const lz = NIGHTSTAND.z - 0.12;
  const base = k.piece(lx, lz);
  k.rod(base, m.brass, 0.06, 0.03, 0, 0.6, 0);
  k.rod(base, m.brass, 0.012, 0.3, 0, 0.63, 0);
  // A warm 60 W bulb under a parchment shade. The shade is unlit (a lit one, a few centimetres from the light, burned
  // white and flooded the bloom), its glow and the bulb's held under the bloom threshold (noir-post.ts: 0.85).
  const shade = k.rod(base, k.bag.track(new THREE.MeshBasicMaterial({ color: 0xc89858, side: THREE.DoubleSide })), 0.1, 0.16, 0, 0.86, 0, 0.065);
  shade.castShadow = false;
  const glass = new THREE.Mesh(k.ball, k.bag.track(new THREE.MeshBasicMaterial({ color: 0x9a7848 })));
  glass.scale.setScalar(0.07);
  glass.position.set(lx, 0.92, lz);
  k.group.add(glass);
  // The light itself at the shade's open bottom, nudged off the wall (0.22 m behind it would burn the paper white),
  // falling off as a real one does: a pool on the nightstand and the bed, not a flare.
  const light = k.addLight(new THREE.PointLight(0xffc887, 1.4, 4.5, 2), lx - 0.12, 0.86, lz);
  light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  light.shadow.bias = -0.002;
  const w = k.at(lx, lz);
  const l: ShootableLight = { x: w.x, z: w.z, reach: 3.5, light, base: 1.4, glows: [glass, shade], broken: false };
  const hb = new THREE.Mesh(k.unit, k.bag.track(new THREE.MeshBasicMaterial()));
  hb.visible = false;
  hb.scale.set(0.25, 0.25, 0.25);
  hb.position.set(w.x, 0.92, w.z);
  hb.updateMatrixWorld();
  hb.userData['light'] = l;
  k.shootable.push({ light: l, hitbox: hb });
  return l;
}

/** The wardrobe in the bedroom's north-west corner, against the partition, doors shut. */
function buildWardrobe(k: RoomKit, m: Mats): void {
  const wd = k.piece(PART_X + 0.36, -2.6, Math.PI / 2);
  k.block(wd, m.darkWood, 1.0, 2.0, 0.6, 0, 0, 0);
  for (const s of [-1, 1]) k.block(wd, m.pine, 0.47, 1.8, 0.03, s * 0.245, 0.1, 0.3);
  for (const s of [-1, 1]) k.sphere(wd, m.brass, 0.018, s * 0.04, 1.05, 0.33);
  k.block(wd, k.std(0x4a3420, 0.6), 0.7, 0.2, 0.45, 0, 2.0, 0); // a suitcase on top
  k.solid(PART_X + 0.06, PART_X + 0.66, -3.1, -2.1, 0, 2.2);
}

// ---------------------------------------------------------------- the bathroom's things

/** White tile on the bathroom's floor and halfway up its walls. */
function buildBathroomShell(k: RoomKit): void {
  const tileTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#d8d4c8';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(60, 60, 50, 0.45)';
    c.lineWidth = 2;
    for (let x = 0; x <= w; x += 32) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
      c.beginPath();
      c.moveTo(0, x);
      c.lineTo(w, x);
      c.stroke();
    }
    grime(c, w, h, 1.2);
  });
  const floorTile = k.textured(tileTex.clone(), 2, 2.5, { roughness: 0.35 });
  const wallTile = k.textured(tileTex, 2.5, 1.3, { roughness: 0.3 });
  const bx = (HALL_X + E) / 2;
  const bz = (PART_Z + S) / 2;
  k.block(k.group, floorTile, E - HALL_X, 0.006, S - PART_Z, bx, 0, bz).receiveShadow = true;
  k.plane(k.group, wallTile, S - PART_Z, 1.3, E - 0.01, 0.65, bz, -Math.PI / 2);
  k.plane(k.group, wallTile, S - PART_Z, 1.3, HALL_X + 0.07, 0.65, bz, Math.PI / 2);
  k.plane(k.group, wallTile, E - HALL_X, 1.3, bx, 0.65, S - 0.01, Math.PI);
}

/** The sink on the east wall, a mirror over it (scratched by nothing: the scratches are on his neck). */
function buildSinkAndMirror(k: RoomKit, m: Mats): void {
  const sk = k.piece(SINK.x, SINK.z, -Math.PI / 2);
  k.rod(sk, m.enamel, 0.09, 0.72, 0, 0, 0.02); // the pedestal
  k.block(sk, m.enamel, 0.5, 0.16, 0.42, 0, 0.72, 0.0);
  k.block(sk, k.std(0x9aa0a4, 0.1, 0.4), 0.38, 0.02, 0.28, 0, 0.87, 0.03); // the basin
  k.rod(sk, m.chrome, 0.012, 0.18, 0, 0.88, -0.17);
  // A pink rim of water in the basin, and a thin wash of it on the edge.
  k.block(sk, k.std(0x8a4a44, 0.1, 0.2, { transparent: true, opacity: 0.6 }), 0.2, 0.004, 0.12, 0.04, 0.885, 0.05);
  k.solidAt(SINK.x, SINK.z, 0.45, 0.5, 0.9, true);
  const mirror = k.onWall('e', SINK.z, 0.02);
  k.block(mirror, m.chrome, 0.46, 0.6, 0.02, 0, 1.22, 0);
  k.plane(mirror, k.std(0x4a5458, 0.05, 1.0), 0.42, 0.56, 0, 1.52, 0.012);
  k.block(mirror, k.std(0xe8e4d8, 0.4), 0.5, 0.03, 0.1, 0, 1.15, 0.05); // the glass shelf, a razor and a brush on it
  k.block(mirror, m.chrome, 0.12, 0.012, 0.03, -0.12, 1.18, 0.05);
}

function buildToilet(k: RoomKit, m: Mats): void {
  const t = k.piece(4.15, 1.35, -Math.PI / 2);
  k.block(t, m.enamel, 0.36, 0.4, 0.5, 0, 0, 0.05);
  k.block(t, m.enamel, 0.4, 0.04, 0.48, 0, 0.4, 0.06);
  k.block(t, m.enamel, 0.42, 0.32, 0.18, 0, 0.6, -0.2); // the cistern
  k.solidAt(4.15, 1.35, 0.55, 0.4, 0.8, true);
}

/** The clawfoot tub along the south wall (a Hunyuan3D model may replace it). */
function buildTub(k: RoomKit, m: Mats): void {
  const t = k.piece(3.275, 3.125);
  k.block(t, m.enamel, 1.55, 0.5, 0.65, 0, 0.12, 0);
  k.block(t, k.std(0xd0ccc0, 0.25), 1.45, 0.02, 0.55, 0, 0.6, 0); // the rim's inside
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sphere(t, m.brass, 0.06, sx * 0.66, 0.06, sz * 0.24);
  k.rod(t, m.chrome, 0.012, 0.22, 0.72, 0.6, 0);
  k.solid(2.5, 4.05, 2.8, S, 0, 0.62);
}

// ---------------------------------------------------------------- the living room's things

/** The kitchenette along the west wall: the icebox, the counter and sink, the stove (flat.ts's, shorter). */
function buildKitchenette(k: RoomKit, m: Mats): void {
  const g = k.group;
  const kx = Wst + 0.3;
  const ice = k.piece(Wst + 0.36, -3.05, Math.PI / 2);
  k.block(ice, k.std(0xd8d2c0, 0.4, 0.1), 0.7, 1.45, 0.62, 0, 0, 0);
  k.block(ice, m.chrome, 0.04, 0.2, 0.05, 0.28, 0.9, 0.33);
  k.solid(Wst, Wst + 0.7, -3.4, -2.7, 0, 1.45);
  k.block(g, k.std(0xd8d0b8, 0.7), 0.6, 0.86, 1.6, kx, 0, -1.8);
  k.block(g, k.std(0x5a5a50, 0.4), 0.62, 0.04, 1.62, kx, 0.86, -1.8);
  k.block(g, m.enamel, 0.5, 0.06, 0.55, kx + 0.02, 0.86, -1.9);
  k.rod(g, m.chrome, 0.012, 0.25, Wst + 0.08, 0.9, -1.9);
  for (const z of [-2.3, -1.3]) k.block(g, k.std(0xc8c0a8, 0.7), 0.02, 0.6, 0.6, kx + 0.31, 0.15, z);
  k.solid(Wst, Wst + 0.62, -2.6, -1.0, 0, 0.92);
  k.block(g, m.enamel, 0.6, 0.88, 0.7, kx, 0, -0.5);
  k.block(g, m.black, 0.56, 0.02, 0.66, kx, 0.88, -0.5);
  for (const [dx, dz] of [[-0.12, -0.15], [0.12, -0.15], [-0.12, 0.15], [0.12, 0.15]]) k.rod(g, k.std(0x2a2a2a, 0.5, 0.5), 0.08, 0.01, kx + dx, 0.9, -0.5 + dz);
  k.rod(g, k.std(0x2a2a2a, 0.4, 0.5), 0.1, 0.08, kx + 0.1, 0.9, -0.38); // a pan nobody washed
  k.solid(Wst, Wst + 0.6, -0.85, -0.15, 0, 0.95);
}

/** The kitchen table and two chairs; returns the keys and the transfer on it (pocketed later). */
function buildKitchenTable(k: RoomKit, bag: ResourceBag, m: Mats): THREE.Object3D[] {
  const g = k.group;
  const T = TABLE;
  k.block(g, m.pine, 0.9, 0.04, 0.75, T.x, 0.73, T.z);
  for (const [lx, lz] of [[-0.4, -0.32], [0.4, -0.32], [-0.4, 0.32], [0.4, 0.32]]) k.block(g, m.pine, 0.04, 0.73, 0.04, T.x + lx, 0, T.z + lz);
  k.block(g, k.std(0xe0d8c8, 0.85), 0.92, 0.005, 0.77, T.x, 0.77, T.z);
  k.solidAt(T.x, T.z, 0.9, 0.75, 0.78);
  chair(k, m, T.x, T.z + 0.62, Math.PI);
  chair(k, m, T.x + 0.68, T.z - 0.05, -Math.PI / 2 - 0.25);
  // The keys on their ring, and the bus transfer beside them: LINDEN AV, punched.
  const keys = k.piece(T.x - 0.15, T.z - 0.25, 0.5);
  keys.position.y = 0.775;
  k.rod(keys, m.chrome, 0.025, 0.005, 0, 0, 0);
  for (const a of [0, 0.7, 1.5]) k.block(keys, m.brass, 0.06, 0.004, 0.014, Math.cos(a) * 0.04, 0.002, Math.sin(a) * 0.04).rotation.y = -a;
  const slip = paint(128, 64, (c, w, h) => {
    c.fillStyle = '#d8c890';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2a2a2a';
    c.font = 'bold 14px Arial, sans-serif';
    c.fillText('TRANSFER', 8, 18);
    c.font = 'bold 18px Arial, sans-serif';
    c.fillText('LINDEN AV', 8, 42);
    for (const x of [96, 108]) {
      c.beginPath();
      c.arc(x, 48, 3, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = 'rgba(100, 30, 20, 0.5)'; // the smudge
    c.fillRect(70, 20, 22, 12);
  });
  const transfer = k.block(g, k.std(0xffffff, 0.9, 0, { map: bag.track(slip) }), 0.12, 0.003, 0.06, T.x + 0.12, 0.775, T.z - 0.22);
  transfer.rotation.y = -0.25;
  return [keys, transfer];
}

/** A plain kitchen chair (flat.ts's). */
function chair(k: RoomKit, m: Mats, x: number, z: number, rotY: number): void {
  const c = k.piece(x, z, rotY);
  for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) k.block(c, m.pine, 0.035, 0.45, 0.035, lx, 0, lz);
  k.block(c, m.pine, 0.4, 0.035, 0.4, 0, 0.45, 0);
  for (const lx of [-0.17, 0.17]) k.block(c, m.pine, 0.035, 0.45, 0.035, lx, 0.48, -0.18);
  k.block(c, m.pine, 0.4, 0.08, 0.03, 0, 0.82, -0.18);
  k.solidAt(x, z, 0.4, 0.4, 0.5);
}

/** The chair faces the radio. */
function armchairYaw(): number {
  return Math.atan2(RADIO.x - ARMCHAIR.x, RADIO.z - ARMCHAIR.z);
}

function buildSideTable(k: RoomKit, m: Mats): void {
  const S2 = SIDE_TABLE;
  k.block(k.group, m.walnut, 0.5, 0.04, 0.45, S2.x, 0.66, S2.z);
  for (const [lx, lz] of [[-0.21, -0.18], [0.21, -0.18], [-0.21, 0.18], [0.21, 0.18]]) k.block(k.group, m.walnut, 0.035, 0.66, 0.035, S2.x + lx, 0, S2.z + lz);
  k.solidAt(S2.x, S2.z, 0.5, 0.45, 0.75);
}

/** The radio console against the north wall (flat.ts's), its dial lit. */
function buildRadio(k: RoomKit, m: Mats): void {
  const radio = k.piece(RADIO.x, RADIO.z);
  k.block(radio, k.std(0x4a2a14, 0.35), 0.7, 0.9, 0.4, 0, 0, 0);
  k.block(radio, m.darkWood, 0.72, 0.06, 0.42, 0, 0.9, 0);
  const dial = k.block(radio, k.std(0xe8c070, 0.4, 0, { emissive: 0xffa040, emissiveIntensity: 0.9 }), 0.3, 0.08, 0.02, 0, 0.72, 0.2);
  dial.castShadow = false;
  k.block(radio, k.std(0x3a3020, 0.95), 0.5, 0.35, 0.02, 0, 0.22, 0.2);
  for (const dx of [-0.25, 0.25]) k.rod(radio, k.std(0x1a1a1a, 0.4), 0.03, 0.02, dx, 0.6, 0.2).rotation.x = Math.PI / 2;
  k.solidAt(RADIO.x, RADIO.z, 0.7, 0.4, 0.95);
}

/** The writing desk against the south wall, a chair pushed in, unpaid bills under a glass. */
function buildDesk(k: RoomKit, m: Mats): void {
  const dx = -0.2;
  const dz = S - 0.32;
  k.block(k.group, m.walnut, 1.1, 0.04, 0.6, dx, 0.74, dz);
  for (const s of [-1, 1]) k.block(k.group, m.walnut, 0.4, 0.74, 0.56, dx + s * 0.35, 0, dz);
  for (let i = 0; i < 3; i++) k.block(k.group, k.std(0xe0d8c0, 0.9), 0.2, 0.004, 0.28, dx - 0.2 + i * 0.03, 0.78 + i * 0.004, dz + 0.02).rotation.y = i * 0.2;
  k.rod(k.group, k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 }), 0.035, 0.1, dx + 0.3, 0.78, dz);
  k.solidAt(dx, dz, 1.1, 0.6, 0.8);
  chair(k, m, dx, dz - 0.6, 0);
}
