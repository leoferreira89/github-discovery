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
 *   │ sink+counter  kitchen table   ☐ armchair│ dresser      │          ││
 *   │ stove         (keys, transfer) (coat)   ·  doorway     └──────────┘│
 *   │                   [TV] (faces the sofa) ·        ✕spawn   [nightst.]│ ← lamp
 *   │                                         ├─────────┬──▒bath door▒───┤ z 1.0
 *   │                                         │  entry  │ toilet    sink │
 *   │ bookshelf                               │  hall   │       (mirror) │ ← bulb
 *   │               rug                       │         │ ═══ tub ═══    │
 *   │              sofa      desk             │         │                │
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
/** The inside doorways' height (bedroom, bathroom). */
const DOOR_H = 2.05;
/** The front door: its right casing just clear of the hall's east wall (x 2.34): 2.34 - 0.10 - 1.04 / 2. */
const FRONT_DOOR_X = 1.72;
const LIV_WIN = { from: -2.8, to: -1.2, y0: 0.75, y1: 2.15 };
const BED_WIN = { from: 2.6, to: 3.6, y0: 0.75, y1: 2.15 };
/** How far the floor is over Garnet Street: a 4th floor (4.2 m ground floor, two of 3.3 m). */
const BELOW = 10.6;

const NIGHTSTAND = { x: 4.2, z: -0.85 };
const ARMCHAIR = { x: 0.2, z: -1.6 };
const SIDE_TABLE = { x: 1.05, z: -3.1 };
const RADIO = { x: -0.7, z: N + 0.25 };
const TABLE = { x: -2.45, z: -1.6 };
const SINK = { x: 4.25, z: 2.25 };
/**
 * The TV (spec 0037 §1b): out in the living room between the radio and the kitchen table, facing south across the rug to
 * the sofa (its screen 2.4 m from the seat). Its prompt is at its front right; the table's chairs, the kitchen run
 * and the armchair stay clear.
 */
const TV = { x: -1.65, z: 0.3 };
/**
 * The TV's screen, in the set's own frame (x across its front, y up from the floor, z out of its front): prop_tv.glb's
 * glass, left of centre, the knobs to its right. Its centre is (-0.124, 0.737, 0.206), just behind the bezel lip (the
 * box's front is at 0.225); 0.30 × 0.245, made a little smaller so the square corners stay inside the round bezel.
 */
const TV_SCREEN = { x: -0.124, y: 0.737, z: 0.206, w: 0.29, h: 0.235 };
/**
 * The crop of clues/tv_bulletin.webp (1536 × 1024) shown on the set: its screen's full height, and as wide as the set's
 * glass is for that (0.29 × 0.235), centred on her face and the headline.
 */
const TV_PICTURE = { x0: 187, x1: 1224, y0: 95, y1: 935, w: 1536, h: 1024 };

/** The apartment's models (models/hy/apartment/prop_<name>.glb): width × depth × height. */
const APARTMENT_PROPS = {
  nightstand: [0.45, 0.41, 0.6],
  clock: [0.13, 0.06, 0.19],
  phone: [0.44, 0.21, 0.11],
  frame: [0.2, 0.1, 0.15], // landscape, the diner snapshot baked in
  coat: [0.79, 0.82, 0.71],
  door: [1.04, 0.18, 2.12],
  tv: [0.74, 0.45, 1.0], // the set on its stand (spec 0037 §1b)
  // Spec 0038's furniture, as each model landed (width × depth × height).
  icebox: [0.83, 0.62, 1.45],
  sink_cabinet: [0.97, 0.55, 1.12],
  stove: [0.79, 0.685, 1.16],
  kitchen_table: [0.9, 0.75, 0.76],
  mattress: [1.34, 1.95, 0.3], // the bedding only, on the bed's procedural iron frame; the pillows at -z
  kitchen_chair: [0.42, 0.45, 0.88], // the seat at 0.42 m; one model for the table's two and the desk's
  wardrobe: [1.0, 0.6, 1.95],
  desk: [1.1, 0.6, 0.76],
  radio: [0.59, 0.4, 0.95],
  sofa: [1.6, 0.8, 0.82],
  floor_lamp: [0.61, 0.63, 1.55], // the shade's drum; its weighted base 0.42 across, its bulb at y 1.25
  // Addendum A, the bedroom and the bathroom (spec sizes until each model lands).
  tub: [1.55, 0.75, 0.7], // its rim at 0.59, its taps (to 0.70) at its local +x: turned to face north, the west end
  pedestal_sink: [0.66, 0.46, 0.86], // the basin floor at 0.55, the rim at 0.69, the splash to 0.86
  medicine_cabinet: [0.42, 0.16, 0.58], // its door glass 0.31 × 0.46 centred at y 0.29, its face at z +0.045
  toilet: [0.4, 0.62, 0.89], // the bowl, its lid up (the seat at 0.45); the high tank, its pipe and chain are code
  towel_bar: [0.62, 0.17, 0.67], // the bar at its top, the towel hanging to its base
  dresser: [0.95, 0.48, 0.86],
  chair_clothes: [0.48, 0.52, 0.9],
  plant: [0.67, 0.55, 1.2], // the rubber plant by the front door (its pot ~0.4 across)
  fedora: [0.3, 0.31, 0.16], // its origin the brim's underside; hung by the crown, 0.10 up inside it
} as const satisfies PropSizes<string>;
/** The apartment's props, placed by name. */
type Hy = ReturnType<typeof hyProps<keyof typeof APARTMENT_PROPS>>;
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
  table: at(TABLE.x, TABLE.z - 0.5),
  /**
   * The TV (spec 0037 §1b): TURN ON THE TV, at the set's front right where its knobs are (straight in front it would
   * share its reach with the table's YOUR KEYS); 2 m from the table's, 2.3 from the coat's.
   */
  tv: at(TV.x + 0.7, TV.z + 0.65),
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
  /** The TV's on: the bulletin on its screen, its cold light on the room (spec 0037 §1b); off again. */
  tvOn(): void;
  tvOff(): void;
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
  // The walls: the trellis-and-rosebud paper (spec 0038) between a dark skirting and a picture rail, smoke-yellowed
  // plaster above the rail, cream beadboard behind the kitchenette, plaster over the bathroom's tiles. The partitions'
  // own blocks are plain plaster (seen only in the doorways' linings); every face is dressed by `dressWalls`.
  const core = k.std(0x9a8e70, 0.95);
  k.partition(PART_X, N, PART_X, PART_Z, 0.12, core, [{ ...BED_DOOR, y1: DOOR_H }]);
  k.partition(PART_X - 0.06, PART_Z, E, PART_Z, 0.12, core, [{ ...BATH_DOOR, y1: DOOR_H }]);
  k.partition(HALL_X, PART_Z, HALL_X, S, 0.12, core);
  dressWalls(k, m);

  // The windows onto Garnet Street, four floors down; the street under them (off the map: the generic row across).
  const frame = k.std(0xd8d0bc, 0.6);
  k.window('n', LIV_WIN.from, LIV_WIN.to, LIV_WIN.y0, LIV_WIN.y1, frame, { mullions: 1, view: null });
  k.window('n', BED_WIN.from, BED_WIN.to, BED_WIN.y0, BED_WIN.y1, frame, { mullions: 0, view: null });
  buildStreetView(k, bag, N - 0.12, LIV_WIN.from, BED_WIN.to, { below: BELOW, road: 9, neon: false });
  // A half-drawn curtain on a wire (the bedroom window has its blind: buildBedroomDressing).
  k.block(g, k.std(0x6a5a48, 0.95), 0.45, 1.5, 0.03, LIV_WIN.from + 0.2, 0.7, N + 0.08);

  // ------------------------------------------------------------ the bedroom
  const hy = hyProps(k, bag, 'apartment', APARTMENT_PROPS);
  const office = hyProps(k, bag, 'office', OFFICE_PROPS);
  buildBed(k, hy);
  // The nightstand (its "drawer" node slides out along its +z), the clock and the frame on its top, turned to the bed.
  hy.prop('nightstand', NIGHTSTAND.x, NIGHTSTAND.z, -Math.PI / 2);
  hy.prop('clock', NIGHTSTAND.x - 0.1, NIGHTSTAND.z - 0.13, -Math.PI / 2 + 0.25, 0.6, false);
  hy.prop('frame', NIGHTSTAND.x - 0.08, NIGHTSTAND.z + 0.11, -Math.PI / 2 - 0.2, 0.6, false);
  const lamp = buildBedsideLamp(k, m);
  buildWardrobe(k, hy);
  const hat = buildBedroomDressing(k, m, hy);

  // ------------------------------------------------------------ the bathroom
  buildBathroomShell(k);
  buildSinkAndMirror(k, m, hy);
  buildToilet(k, hy);
  buildTub(k, hy);
  // The bare bulb on its flex, no shade: shootable (holstered here, spec 0037).
  // A 40 W bulb, not a flare: the tiles are pale, so the light is low and falls off as a real one does, and the glass
  // stays under the bloom threshold (noir-post.ts: 0.85).
  const bathBulb = k.bulb(3.3, 2.0, 0.45, 0xfff0d0, 1.8, 2.6, false);
  bathBulb.light.decay = 2;
  for (const gl of bathBulb.glows) gl.material = k.bag.track(new THREE.MeshBasicMaterial({ color: 0xe0cfa8 }));

  // ------------------------------------------------------------ the living room and the kitchenette
  buildKitchenette(k, m, hy);
  const pocket = buildKitchenTable(k, bag, m, hy);
  // The office's armchair, turned to the radio, his wet coat thrown over it (fitted to that chair).
  office.prop('armchair', ARMCHAIR.x, ARMCHAIR.z, armchairYaw());
  const coatProp = hy.prop('coat', ARMCHAIR.x, ARMCHAIR.z, armchairYaw(), 0, false);
  buildSideTable(k, m);
  // The phone (its x < 0 half) and the answering machine (x > 0), facing the room; its red lamp is the mesh "light".
  hy.prop('phone', SIDE_TABLE.x, SIDE_TABLE.z, 0, 0.7, false);
  buildRadio(k, hy);
  const tv = buildTv(k, bag, hy.prop('tv', TV.x, TV.z, 0));
  buildDesk(k, hy);
  buildBookshelf(k);
  buildFloorLamp(k, hy);
  // A rubber plant in a chipped green pot, on the wall just past the front door (west of it). Only the pot is solid.
  const PLANT = { x: FRONT_DOOR_X - APARTMENT_PROPS.door[0] / 2 - 0.1 - 0.38, z: S - 0.035 - APARTMENT_PROPS.plant[1] / 2 };
  hy.prop('plant', PLANT.x, PLANT.z, Math.PI, 0, false);
  k.solidAt(PLANT.x, PLANT.z, 0.4, 0.4, 0.5);
  k.addLight(new THREE.PointLight(0xffc887, 1.8, 3, 2), PLANT.x + 0.2, 1.9, PLANT.z - 0.8); // enough to read its leaves by the door
  // The two-seater against the south wall west of the desk (x -2.45..-0.85), clear of the skirting, facing the room.
  hy.prop('sofa', -1.65, S - 0.035 - APARTMENT_PROPS.sofa[1] / 2, Math.PI);
  const rug = k.block(g, k.std(0x4a2a26, 0.98), 1.7, 0.008, 1.5, -1.65, 0, 1.85); // between the TV and the sofa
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
    tv.update(t);
  });

  const room = k.finish();
  return {
    ...room,
    openDrawer: () => {
      drawerTarget = 0.25;
    },
    takeCoat: () => {
      coatProp.visible = false;
      hat.visible = false; // he takes his hat off the hook with it
    },
    takeKeys: () => {
      for (const p of pocket) p.visible = false;
    },
    messagesHeard: () => {
      heard = true;
    },
    tvOn: () => tv.set(true),
    tvOff: () => tv.set(false),
    reset: () => {
      tv.set(false);
      drawerOpen = drawerTarget = 0;
      slideDrawer();
      for (const p of pocket) p.visible = true;
      coatProp.visible = true;
      hat.visible = true;
      heard = false;
    },
  };
}

// ---------------------------------------------------------------- the TV (spec 0037 §1b)

/**
 * The TV's screen on the set `at` (the prop's group; its model replaces the stand-in box but not this): dark glass when
 * off; on, the bulletin (the screen of clues/tv_bulletin.webp, loaded the first time it's on), flickering a little, and
 * a cold blue light on the room. A missing picture leaves a lit blank screen, silently.
 */
function buildTv(k: RoomKit, bag: ResourceBag, at: THREE.Group) {
  const [, depth] = APARTMENT_PROPS.tv;
  const S = TV_SCREEN;
  const mat = bag.track(new THREE.MeshBasicMaterial({ color: 0x0b0d10 }));
  const screen = k.plane(at, mat, S.w, S.h, S.x, S.y, S.z);
  screen.receiveShadow = false;
  // The glow: in front of the screen, at its height, turned with the set (it faces south, rotY 0).
  const glow = k.addLight(new THREE.PointLight(0x9cc0ff, 0, 3.8, 1.6), TV.x + S.x, S.y, TV.z + depth / 2 + 0.35);
  glow.castShadow = false;
  let on = false;
  let picture: THREE.Texture | null = null;
  const loadPicture = () => {
    if (picture || typeof document === 'undefined') return;
    const P = TV_PICTURE;
    picture = bag.track(
      new THREE.TextureLoader().load('clues/tv_bulletin.webp', undefined, undefined, () => undefined),
    );
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.offset.set(P.x0 / P.w, 1 - P.y1 / P.h);
    picture.repeat.set((P.x1 - P.x0) / P.w, (P.y1 - P.y0) / P.h);
  };
  return {
    set(v: boolean): void {
      on = v;
      if (on) loadPicture();
      mat.map = on ? picture : null;
      mat.color.setHex(on ? 0xffffff : 0x0b0d10);
      mat.needsUpdate = true;
      glow.intensity = 0;
    },
    /** The picture's flicker, and its light with it. */
    update(t: number): void {
      if (!on) return;
      const f = 0.9 + 0.06 * Math.sin(t * 23) + 0.04 * Math.sin(t * 61 + 1.3);
      mat.color.setScalar(f);
      glow.intensity = 1.3 * f;
    },
  };
}

// ---------------------------------------------------------------- the bedroom's things

/**
 * The bed, its head against the east wall: an iron frame (1.1 m posts at the head, 0.8 at the foot, brass finials) in
 * code, the bedding the mattress model on its springs, a rust-brown smear on his side where his hand was.
 */
function buildBed(k: RoomKit, hy: Hy): void {
  const BED = { x: 3.5, z: -1.975, rotY: -Math.PI / 2 };
  const [mw, ml] = APARTMENT_PROPS.mattress;
  const springs = 0.3;
  const bed = k.piece(BED.x, BED.z, BED.rotY);
  const iron = k.std(0x2a1e16, 0.45, 0.6);
  const brass = k.std(0xb08a48, 0.3, 0.85);
  const hx = mw / 2 + 0.03;
  const hz = ml / 2 + 0.03;
  for (const [z, post, bars] of [
    [-hz, 1.1, [0.38, 0.72, 1.04]],
    [hz, 0.8, [0.38, 0.74]],
  ] as [number, number, number[]][]) {
    for (const x of [-hx, hx]) {
      k.rod(bed, iron, 0.022, post, x, 0, z);
      k.sphere(bed, brass, 0.034, x, post + 0.02, z).castShadow = false;
    }
    for (const y of bars) k.block(bed, iron, 2 * hx, 0.025, 0.025, 0, y, z);
    // The spindles between the lowest bar and the top one.
    const top = bars[bars.length - 1];
    for (let i = 1; i < 7; i++) k.rod(bed, iron, 0.008, top - 0.38, -hx + (i * 2 * hx) / 7, 0.38, z);
  }
  for (const x of [-hx, hx]) k.block(bed, iron, 0.03, 0.06, 2 * hz, x, springs - 0.08, 0); // side rails
  k.block(bed, k.std(0x3a3430, 0.7, 0.3), mw, 0.04, ml, 0, springs - 0.04, 0); // the spring
  hy.prop('mattress', BED.x, BED.z, BED.rotY, springs, false);
  const smear = k.block(bed, k.std(0x5a1e14, 0.9), 0.2, 0.004, 0.3, -0.35, springs + 0.245, 0.2);
  smear.rotation.y = 0.4;
  smear.castShadow = false;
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
function buildWardrobe(k: RoomKit, hy: Hy): void {
  // Its back to the partition, clear of the skirting; the doors to the bed.
  const [, d, h] = APARTMENT_PROPS.wardrobe;
  const x = PART_X + 0.06 + 0.035 + d / 2;
  hy.prop('wardrobe', x, -2.6, Math.PI / 2);
  k.block(k.group, k.std(0x4a3420, 0.6), 0.45, 0.2, 0.7, x, h, -2.6); // a suitcase on top
}

// ---------------------------------------------------------------- the bathroom's things





// ---------------------------------------------------------------- the living room's things

/** The kitchenette along the west wall: the icebox, the counter and sink, the stove (flat.ts's, shorter). */
function buildKitchenette(k: RoomKit, m: Mats, hy: Hy): void {
  const g = k.group;
  // The oak icebox in the corner, its doors to the room (its collider: x Wst..Wst+0.62, z -3.465..-2.635).
  hy.prop('icebox', Wst + APARTMENT_PROPS.icebox[1] / 2, -3.05, Math.PI / 2);
  // The sink on its cabinet next to the icebox; between it and the stove, a plain work counter level with the drainboard
  // (0.91 m against its 0.92; the model came in at 0.97 m, not the spec's 1.2: the counter takes up the rest of the run).
  const [sw, sd] = APARTMENT_PROPS.sink_cabinet;
  const sinkZ = -2.6 + sw / 2;
  hy.prop('sink_cabinet', Wst + sd / 2, sinkZ, Math.PI / 2);
  const c0 = sinkZ + sw / 2 + 0.01;
  const c1 = -0.92;
  const cd = 0.55;
  k.block(g, k.std(0xd0c6a8, 0.7), cd - 0.03, 0.87, c1 - c0, Wst + (cd - 0.03) / 2, 0, (c0 + c1) / 2);
  k.block(g, k.std(0x4e5048, 0.45), cd, 0.04, c1 - c0 + 0.01, Wst + cd / 2, 0.87, (c0 + c1) / 2); // linoleum top
  k.block(g, k.std(0xb8ae90, 0.7), 0.02, 0.62, c1 - c0 - 0.1, Wst + cd - 0.02, 0.15, (c0 + c1) / 2); // its door
  k.sphere(g, m.chrome, 0.018, Wst + cd, 0.68, c1 - 0.12).castShadow = false;
  k.solid(Wst, Wst + cd, c0, c1, 0, 0.91);
  // The enamel range (z -0.895..-0.105), its cooktop at 0.895 m, a pan nobody washed on the front burner.
  hy.prop('stove', Wst + APARTMENT_PROPS.stove[1] / 2, -0.5, Math.PI / 2);
  k.rod(g, k.std(0x2a2a2a, 0.4, 0.5), 0.1, 0.08, Wst + 0.47, 0.895, -0.33);
}

/** The kitchen table and two chairs; returns the keys and the transfer on it (pocketed later). */
function buildKitchenTable(k: RoomKit, bag: ResourceBag, m: Mats, hy: Hy): THREE.Object3D[] {
  const g = k.group;
  const T = TABLE;
  // The enamel-topped table (its collider from hy.prop); the keys and the transfer lie on its top.
  hy.prop('kitchen_table', T.x, T.z, 0);
  const top = APARTMENT_PROPS.kitchen_table[2] + 0.003;
  hy.prop('kitchen_chair', T.x, T.z + 0.62, Math.PI);
  hy.prop('kitchen_chair', T.x + 0.68, T.z - 0.05, -Math.PI / 2 - 0.25);
  // The keys on their ring, and the bus transfer beside them: LINDEN AV, punched.
  const keys = k.piece(T.x - 0.15, T.z - 0.25, 0.5);
  keys.position.y = top;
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
  const transfer = k.block(g, k.std(0xffffff, 0.9, 0, { map: bag.track(slip) }), 0.12, 0.003, 0.06, T.x + 0.12, top, T.z - 0.22);
  transfer.rotation.y = -0.25;
  return [keys, transfer];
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

/** The radio console's dial window, in the model's own frame (centre, size, its front face). */
const RADIO_DIAL = { x: 0, y: 0.755, w: 0.25, h: 0.09, z: 0.141 };

/** The radio console against the north wall, its dial lit (our plane on the model's window, under the bloom). */
function buildRadio(k: RoomKit, hy: Hy): void {
  const radio = hy.prop('radio', RADIO.x, RADIO.z, 0);
  const D = RADIO_DIAL;
  const dial = k.plane(radio, k.bag.track(new THREE.MeshBasicMaterial({ color: 0xc89048 })), D.w, D.h, D.x, D.y, D.z + 0.003);
  dial.castShadow = false;
}

/** The writing desk against the south wall, a chair pushed in, unpaid bills under a glass. */
function buildDesk(k: RoomKit, hy: Hy): void {
  const dx = -0.2;
  const dz = S - 0.32;
  // The double-pedestal desk, its drawers to the room; the bills and a glass on its top.
  hy.prop('desk', dx, dz, Math.PI);
  const top = APARTMENT_PROPS.desk[2] + 0.002;
  for (let i = 0; i < 3; i++) k.block(k.group, k.std(0xe0d8c0, 0.9), 0.2, 0.004, 0.28, dx - 0.2 + i * 0.03, top + i * 0.004, dz + 0.02).rotation.y = i * 0.2;
  k.rod(k.group, k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 }), 0.035, 0.1, dx + 0.3, top, dz);
  hy.prop('kitchen_chair', dx, dz - 0.6, 0);
}

/**
 * A tall bookcase against the kitchen's west wall, south of the kitchenette, its shelves to the room: paperbacks and
 * cloth spines, a few lying flat, a gap where he took one, a bottle of rye.
 */
function buildBookshelf(k: RoomKit): void {
  const BW = 0.95;
  const BD = 0.32;
  const BH = 1.95;
  const T = 0.025;
  const p = k.piece(Wst + 0.035 + BD / 2, 2.35, Math.PI / 2); // its +z (the open front) to the room, east
  const wood = k.std(0x3e2a1a, 0.62);
  k.block(p, wood, T, BH, BD, -BW / 2 + T / 2, 0, 0);
  k.block(p, wood, T, BH, BD, BW / 2 - T / 2, 0, 0);
  k.block(p, wood, BW, T, BD, 0, BH - T, 0);
  k.block(p, wood, BW - 2 * T, 0.08, 0.02, 0, 0, BD / 2 - 0.02); // the kick board
  k.block(p, k.std(0x2a1c12, 0.8), BW - 2 * T, BH, 0.01, 0, 0, -BD / 2 + 0.005); // the back
  const shelves = [0.08, 0.46, 0.84, 1.22, 1.6];
  for (const y of shelves) k.block(p, wood, BW - 2 * T, T, BD - 0.02, 0, y, 0.01);
  // The spines: a seeded scatter, so the room is the same every night.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const colours = [0x5a1e1a, 0x1e2e44, 0x2c3a24, 0x6a5232, 0x2a2420, 0x7a6a4a, 0x4a2a3a, 0x8a7a5a, 0x3a1a12, 0x24343a];
  const mats = colours.map((c) => k.std(c, 0.85));
  const cream = k.std(0xd8ccb0, 0.9);
  shelves.forEach((y0, row) => {
    const base = y0 + T;
    const room = (row < 4 ? shelves[row + 1] : BH - T) - base;
    let x = -BW / 2 + T + 0.01;
    const end = BW / 2 - T - (row === 4 ? 0.2 : 0.01); // the top shelf keeps its end for the bottle
    while (x < end - 0.03) {
      const r = rnd();
      if (r < 0.06 && row !== 0) { // a gap
        x += 0.06 + rnd() * 0.08;
        continue;
      }
      const mat = mats[Math.floor(rnd() * mats.length)];
      if (r < 0.14 && end - x > 0.24) { // a stack lying flat
        const n = 2 + Math.floor(rnd() * 3);
        let yy = base;
        for (let i = 0; i < n; i++) {
          const bh = 0.025 + rnd() * 0.02;
          k.block(p, mats[Math.floor(rnd() * mats.length)], 0.2 + rnd() * 0.04, bh, 0.15 + rnd() * 0.06, x + 0.11, yy, 0.03).rotation.y = (rnd() - 0.5) * 0.15;
          yy += bh;
        }
        x += 0.25;
        continue;
      }
      const bw = 0.018 + rnd() * 0.035;
      const bh = Math.min(room - 0.03, 0.17 + rnd() * 0.12);
      const bd = 0.15 + rnd() * 0.08;
      if (x + bw > end) break;
      const book = k.block(p, mat, bw, bh, bd, x + bw / 2, base, BD / 2 - 0.02 - bd / 2);
      if (rnd() < 0.08) { // leaning on its neighbour
        book.rotation.z = -0.22;
        book.position.x += 0.02;
        x += 0.03;
      }
      if (rnd() < 0.3) k.block(p, cream, bw + 0.001, 0.012, 0.002, x + bw / 2, base + bh * (0.7 + rnd() * 0.15), BD / 2 - 0.02 + 0.001); // a title band
      x += bw + 0.002;
    }
  });
  // On the top shelf, past the books: a bottle of rye.
  const ry = shelves[4] + T;
  const glass = k.std(0x3a2410, 0.15, 0.1, { transparent: true, opacity: 0.8 });
  k.rod(p, glass, 0.04, 0.2, BW / 2 - 0.1, ry, 0.06);
  k.rod(p, glass, 0.015, 0.06, BW / 2 - 0.1, ry + 0.2, 0.06);
  k.solid(Wst, Wst + 0.035 + BD, 2.35 - BW / 2, 2.35 + BW / 2, 0, BH);
  // The pendant went with the table to the window: a little warm spill so the spines read in the dark corner.
  k.addLight(new THREE.PointLight(0xffc887, 0.7, 3.2, 2), Wst + 1.3, 2.2, 2.35);
}

// ---------------------------------------------------------------- the walls' dressing (spec 0038)

/** The wallpaper, one tile of it 0.53 m square (tools/blender/tile_wallpaper.py made it seamless). */
const WALLPAPER = 'rooms/apt_wallpaper.webp';
const PAPER_TILE = 0.53;
const SKIRTING_H = 0.18;
const RAIL_Y = 2.3;
/** The kitchenette's beadboard: on the west wall from the north corner to just past the stove. */
const BEADBOARD = { to: 0.1, h: 1.0 };
const CASING = 0.1;

/** A hole in a wall face: `from`..`to` along it (room coordinates), `y0`..`y1` high. */
interface Hole {
  from: number;
  to: number;
  y0: number;
  y1: number;
}

/**
 * One flat face of a wall, as seen from the room: it runs along world x or z at `c`, from `a0` to `a1`, and looks
 * toward +1 or -1 on the other axis.
 */
interface Face {
  axis: 'x' | 'z';
  c: number;
  a0: number;
  a1: number;
  facing: 1 | -1;
  holes?: Hole[];
}

/** The pieces of a rectangle left after cutting holes out of it: [a0, a1, y0, y1] each. */
function pieces(a0: number, a1: number, y0: number, y1: number, holes: Hole[]): [number, number, number, number][] {
  const xs = [a0, a1, ...holes.flatMap((h) => [h.from, h.to])].filter((v) => v >= a0 && v <= a1).sort((p, q) => p - q);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const [p, q] = [xs[i], xs[i + 1]];
    if (q - p < 0.001) continue;
    const over = holes.filter((h) => h.from <= p + 1e-6 && h.to >= q - 1e-6 && h.y1 > y0 && h.y0 < y1).sort((s, t) => s.y0 - t.y0);
    let y = y0;
    for (const h of over) {
      if (h.y0 > y + 0.001) out.push([p, q, y, Math.min(h.y0, y1)]);
      y = Math.max(y, h.y1);
    }
    if (y1 > y + 0.001) out.push([p, q, y, y1]);
  }
  return out;
}

/**
 * A flat sheet on a face from `y0` to `y1`, `out` in front of it, holes cut. UVs in metres over `tile` (u along, v up),
 * or with `band` v runs 0..1 from y0 to y1 (a gradient painted for the band).
 */
function sheet(k: RoomKit, f: Face, mat: THREE.Material, y0: number, y1: number, tile: number, opts: { out?: number; band?: boolean } = {}): void {
  const out = opts.out ?? 0.002;
  const rotY = f.axis === 'x' ? (f.facing === 1 ? 0 : Math.PI) : f.facing === 1 ? Math.PI / 2 : -Math.PI / 2;
  // Which way the plane's own +x runs along the face.
  const s = f.axis === 'x' ? f.facing : -f.facing;
  for (const [p0, p1, q0, q1] of pieces(f.a0, f.a1, y0, y1, f.holes ?? [])) {
    const geo = k.bag.track(new THREE.PlaneGeometry(p1 - p0, q1 - q0));
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const mid = (p0 + p1) / 2;
    for (let i = 0; i < uv.count; i++) {
      const along = mid + s * pos.getX(i);
      const y = (q0 + q1) / 2 + pos.getY(i);
      uv.setXY(i, (s * along) / tile, opts.band ? (y - y0) / (y1 - y0) : y / tile);
    }
    const mesh = new THREE.Mesh(geo, mat);
    const off = f.c + f.facing * out;
    if (f.axis === 'x') mesh.position.set(mid, (q0 + q1) / 2, off);
    else mesh.position.set(off, (q0 + q1) / 2, mid);
    mesh.rotation.y = rotY;
    mesh.receiveShadow = true;
    k.group.add(mesh);
  }
}

/** A box standing on a face: `p0`..`p1` along it, `y0`..`y1` high, `depth` out from it (`out` already in front). */
function onFace(k: RoomKit, f: Face, mat: THREE.Material, p0: number, p1: number, y0: number, y1: number, depth: number, out = 0): THREE.Mesh {
  const n = f.c + f.facing * (out + depth / 2);
  const mid = (p0 + p1) / 2;
  const box = f.axis === 'x' ? k.block(k.group, mat, p1 - p0, y1 - y0, depth, mid, y0, n) : k.block(k.group, mat, depth, y1 - y0, p1 - p0, n, y0, mid);
  box.castShadow = false;
  return box;
}

/** A moulding along a face from a0 to a1 but for `gaps` (along ranges). */
function moulding(k: RoomKit, f: Face, mat: THREE.Material, y0: number, y1: number, depth: number, gaps: { from: number; to: number }[] = []): void {
  for (const [p0, p1] of pieces(f.a0, f.a1, 0, 1, gaps.map((gp) => ({ ...gp, y0: 0, y1: 1 })))) onFace(k, f, mat, p0, p1, y0, y1, depth);
}

/** A flat casing round an opening on a face: two jambs and a head, CASING wide, from `y0` (the floor for a door). */
function casing(k: RoomKit, f: Face, mat: THREE.Material, from: number, to: number, y0: number, top: number, out = 0): void {
  onFace(k, f, mat, from - CASING, from, y0, top + CASING, 0.022, out);
  onFace(k, f, mat, to, to + CASING, y0, top + CASING, 0.022, out);
  onFace(k, f, mat, from, to, top, top + CASING, 0.022, out);
}

/** The faces, the papers, the trim, the walls' collision (the shell walls are never walked through). */
function dressWalls(k: RoomKit, m: Mats): void {
  const paperTex = new THREE.TextureLoader().load(WALLPAPER, undefined, undefined, () => undefined);
  paperTex.colorSpace = THREE.SRGBColorSpace;
  paperTex.anisotropy = 4;
  // Faded under thirty years of Luckies: the tile's beige a shade down.
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.92, color: 0xf0e4d0 });
  const plasterTex = paint(512, 128, (c, w, h) => {
    // Smoke-yellowed: cream at the bottom of the band, browner by the ceiling.
    const grad = c.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, '#b4a57e');
    grad.addColorStop(1, '#857451');
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);
  });
  const plaster = k.textured(plasterTex, 1, 1, { roughness: 0.95 });
  const beadTex = paint(256, 128, (c, w, h) => {
    // Ten boards to the tile, a groove between each, the cream gone dingy by the stove.
    c.fillStyle = '#d4c9a8';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += w / 10) {
      c.fillStyle = 'rgba(60, 50, 30, 0.55)';
      c.fillRect(x, 0, 2, h);
      c.fillStyle = 'rgba(255, 250, 230, 0.35)';
      c.fillRect(x + 2, 0, 1, h);
    }
    grime(c, w, h, 1.0);
  });
  const beadboard = k.textured(beadTex, 1, 1, { roughness: 0.6 });
  const cream = k.std(0xc8bc98, 0.55);
  const trim = m.darkWood;
  const t = 0.06; // half a partition
  const bedDoor: Hole = { ...BED_DOOR, y0: 0, y1: DOOR_H };
  const bathDoor: Hole = { ...BATH_DOOR, y0: 0, y1: DOOR_H };
  const front = { from: FRONT_DOOR_X - APARTMENT_PROPS.door[0] / 2, to: FRONT_DOOR_X + APARTMENT_PROPS.door[0] / 2, y0: 0, y1: APARTMENT_PROPS.door[2] };

  // The papered faces (living room, kitchenette, hall, bedroom).
  const n: Face = { axis: 'x', c: N, a0: Wst, a1: E, facing: 1, holes: [LIV_WIN, BED_WIN] };
  const wKitchen: Face = { axis: 'z', c: Wst, a0: N, a1: BEADBOARD.to, facing: 1 };
  const wLiving: Face = { axis: 'z', c: Wst, a0: BEADBOARD.to, a1: S, facing: 1 };
  const s: Face = { axis: 'x', c: S, a0: Wst, a1: HALL_X - t, facing: -1, holes: [front] };
  const e: Face = { axis: 'z', c: E, a0: N, a1: PART_Z - t, facing: -1 };
  const bedW: Face = { axis: 'z', c: PART_X - t, a0: N, a1: PART_Z + t, facing: -1, holes: [bedDoor] };
  const bedE: Face = { axis: 'z', c: PART_X + t, a0: N, a1: PART_Z - t, facing: 1, holes: [bedDoor] };
  const bathN: Face = { axis: 'x', c: PART_Z - t, a0: PART_X + t, a1: E, facing: -1, holes: [bathDoor] };
  const hallN: Face = { axis: 'x', c: PART_Z + t, a0: PART_X - t, a1: HALL_X - t, facing: 1 };
  const hallE: Face = { axis: 'z', c: HALL_X - t, a0: PART_Z + t, a1: S, facing: -1 };
  for (const f of [n, wLiving, s, e, bedW, bedE, bathN, hallN, hallE]) sheet(k, f, paper, SKIRTING_H - 0.01, RAIL_Y, PAPER_TILE);
  sheet(k, wKitchen, paper, BEADBOARD.h, RAIL_Y, PAPER_TILE);
  sheet(k, wKitchen, beadboard, 0, BEADBOARD.h, 0.9, { out: 0.012, band: true });
  onFace(k, wKitchen, cream, wKitchen.a0, wKitchen.a1, BEADBOARD.h - 0.04, BEADBOARD.h + 0.01, 0.035); // its cap rail
  const w: Face = { axis: 'z', c: Wst, a0: N, a1: S, facing: 1 };
  for (const f of [n, w, s, e, bedW, bedE, bathN, hallN, hallE]) sheet(k, f, plaster, RAIL_Y, H, 2.4, { band: true });

  const bathDoorSide: Face = { axis: 'x', c: PART_Z + t, a0: HALL_X + t, a1: E, facing: 1, holes: [bathDoor] };

  // Skirting, 0.18 m, dark, with a moulded top; it stops at the door casings.
  const door = (o: { from: number; to: number }) => ({ from: o.from - CASING, to: o.to + CASING });
  for (const [f, gaps] of [
    [n, []],
    [w, []],
    [s, [{ from: front.from - CASING, to: HALL_X }]],
    [e, []],
    [bedW, [door(BED_DOOR)]],
    [bedE, [door(BED_DOOR)]],
    [bathN, [door(BATH_DOOR)]],
    [hallN, []],
    [hallE, []],
  ] as [Face, { from: number; to: number }[]][]) {
    moulding(k, f, trim, 0, SKIRTING_H, f === w ? 0.034 : 0.022, gaps);
    moulding(k, f, trim, SKIRTING_H - 0.02, SKIRTING_H, f === w ? 0.044 : 0.032, gaps);
    // The picture rail, across the window heads' casings.
    moulding(k, f, trim, RAIL_Y - 0.02, RAIL_Y + 0.025, 0.03);
  }

  // Casings, 0.10 m: round the windows' frames (k.window's frame is 0.07 outside the opening) and the doorways,
  // both faces of each inside door, the doorways lined through the partition's thickness.
  for (const win of [LIV_WIN, BED_WIN]) casing(k, n, trim, win.from - 0.07, win.to + 0.07, win.y0 - 0.13, win.y1 + 0.08);
  casing(k, s, trim, front.from, HALL_X - t - CASING, 0, front.y1);
  for (const f of [bedW, bedE]) casing(k, f, trim, BED_DOOR.from, BED_DOOR.to, 0, DOOR_H);
  for (const f of [bathN, bathDoorSide]) casing(k, f, trim, BATH_DOOR.from, BATH_DOOR.to, 0, DOOR_H);
  const lining = 2 * t + 0.01;
  for (const z of [BED_DOOR.from + 0.01, BED_DOOR.to - 0.01]) k.block(k.group, trim, lining, DOOR_H, 0.02, PART_X, 0, z);
  k.block(k.group, trim, lining, 0.02, BED_DOOR.to - BED_DOOR.from, PART_X, DOOR_H - 0.02, (BED_DOOR.from + BED_DOOR.to) / 2);
  for (const x of [BATH_DOOR.from + 0.01, BATH_DOOR.to - 0.01]) k.block(k.group, trim, 0.02, DOOR_H, lining, x, 0, PART_Z);
  k.block(k.group, trim, BATH_DOOR.to - BATH_DOOR.from, 0.02, lining, (BATH_DOOR.from + BATH_DOOR.to) / 2, DOOR_H - 0.02, PART_Z);

  // Collision: the shell's slabs, outside the room's footprint (as RoomKit.wall makes them).
  const th = 0.3;
  k.solid(Wst - th, E + th, N - th, N, 0, H);
  k.solid(Wst - th, E + th, S, S + th, 0, H);
  k.solid(Wst - th, Wst, N, S, 0, H);
  k.solid(E, E + th, N, S, 0, H);
}

/** The floor lamp behind the armchair's back-west corner: dim, warm, its shade's top open to the ceiling. */
function buildFloorLamp(k: RoomKit, hy: Hy): void {
  const L = { x: -0.55, z: -1.85 };
  hy.prop('floor_lamp', L.x, L.z, 0, 0, false);
  k.solidAt(L.x, L.z, 0.42, 0.42, APARTMENT_PROPS.floor_lamp[2]); // the base and the stem: the shade is over his head
  k.addLight(new THREE.PointLight(0xffc887, 0.8, 3.5, 2), L.x, 1.25, L.z);
}

// ---------------------------------------------------------------- the bathroom (spec 0038 addendum A)

/** The bathroom's faces, as seen from inside it (the door's wall has the doorway in it). */
const BATH_FACES: Face[] = [
  { axis: 'z', c: E, a0: PART_Z + 0.06, a1: S, facing: -1 },
  { axis: 'x', c: S, a0: HALL_X + 0.06, a1: E, facing: -1 },
  { axis: 'z', c: HALL_X + 0.06, a0: PART_Z + 0.06, a1: S, facing: 1 },
  { axis: 'x', c: PART_Z + 0.06, a0: HALL_X + 0.06, a1: E, facing: 1, holes: [{ ...BATH_DOOR, y0: 0, y1: DOOR_H }] },
];
const TILE_TOP = 1.3;
/** The white hex floor: one texture tile is 0.6 × 0.606 m (24 × 28 hexagons 2.5 cm across the flats). */
const HEX_TILE = { u: 0.6, v: 0.606 };

/**
 * A 1938 tenement bath: small white hexagons on the floor with a black border band, dirty grout and a few tiles cracked;
 * white subway tile to 1.3 m under a black cap stripe; cream gloss plaster above, peeling over the tub.
 */
function buildBathroomShell(k: RoomKit): void {
  const g = k.group;
  // The floor: the field, its black band 0.15 m in from the walls, grime in the corners and along the walls.
  const hexTex = paint(1024, 1035, (c, w, h) => {
    c.fillStyle = '#3e3d38';
    c.fillRect(0, 0, w, h);
    const cols = 24;
    const rows = 28;
    const hw = w / cols;
    const r = h / rows / 1.5;
    const hex = (x: number, y: number, rr: number) => {
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
      }
      c.closePath();
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const yellowed = Math.random() < 0.06;
        const v = 222 + Math.random() * 14;
        const fill = yellowed ? `rgb(${v - 8}, ${v - 22}, ${v - 60})` : `rgb(${v}, ${v - 3}, ${v - 12})`;
        const cracked = Math.random() < 0.02;
        const x0 = i * hw + (j % 2 ? hw / 2 : 0);
        const y0 = j * 1.5 * r + r;
        for (const dx of [-w, 0, w]) {
          for (const dy of [-h, 0, h]) {
            const x = x0 + dx;
            const y = y0 + dy;
            if (x < -hw || x > w + hw || y < -2 * r || y > h + 2 * r) continue;
            hex(x, y, r - 2);
            c.fillStyle = fill;
            c.fill();
            if (cracked) {
              c.strokeStyle = 'rgba(40, 36, 30, 0.8)';
              c.lineWidth = 1;
              c.beginPath();
              c.moveTo(x - r * 0.7, y - r * 0.3);
              c.lineTo(x - r * 0.1, y + r * 0.1);
              c.lineTo(x + r * 0.6, y + r * 0.5);
              c.stroke();
            }
          }
        }
      }
    }
  });
  const floorMat = k.textured(hexTex, 1, 1, { roughness: 0.4 });
  const bandMat = k.textured(hexTex.clone(), 1, 1, { roughness: 0.35, color: 0x262626 });
  const x0 = HALL_X + 0.06;
  const z0 = PART_Z + 0.06;
  floorSheet(k, floorMat, x0, E, z0, S, 0.004);
  const IN = 0.15;
  const BAND = 0.075;
  floorSheet(k, bandMat, x0 + IN, E - IN, z0 + IN, z0 + IN + BAND, 0.005);
  floorSheet(k, bandMat, x0 + IN, E - IN, S - IN - BAND, S - IN, 0.005);
  floorSheet(k, bandMat, x0 + IN, x0 + IN + BAND, z0 + IN + BAND, S - IN - BAND, 0.005);
  floorSheet(k, bandMat, E - IN - BAND, E - IN, z0 + IN + BAND, S - IN - BAND, 0.005);
  const grimeTex = paint(256, 256, (c, w, h) => {
    // Dark at the walls and darker into the corners, clear in the middle.
    for (const [gx, gy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const gr = c.createRadialGradient(gx, gy, 0, gx, gy, w * 0.35);
      gr.addColorStop(0, 'rgba(30, 24, 14, 0.55)');
      gr.addColorStop(1, 'rgba(30, 24, 14, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    }
    for (const [a, b, cc, d] of [[0, 0, 0, 16], [0, 0, 16, 0], [0, h, 0, h - 16], [w, 0, w - 16, 0]]) {
      const gr = c.createLinearGradient(a, b, cc, d);
      gr.addColorStop(0, 'rgba(30, 24, 14, 0.35)');
      gr.addColorStop(1, 'rgba(30, 24, 14, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    }
  });
  const grimeMat = k.bag.track(new THREE.MeshStandardMaterial({ map: k.bag.track(grimeTex), transparent: true, depthWrite: false, roughness: 1 }));
  floorSheet(k, grimeMat, x0, E, z0, S, 0.006, true);

  // The walls: subway tile, its cap stripe, the plaster.
  const subwayTex = paint(512, 512, (c, w, h) => {
    // 7.5 × 15 cm bricks in running bond, four across and eight up the 0.6 m tile.
    c.fillStyle = '#8c8a80';
    c.fillRect(0, 0, w, h);
    const bw = w / 4;
    const bh = h / 8;
    for (let j = 0; j < 8; j++) {
      for (let i = -1; i < 4; i++) {
        const x = i * bw + (j % 2 ? bw / 2 : 0) + 2;
        const y = j * bh + 2;
        const v = 226 + Math.random() * 16;
        const gr = c.createLinearGradient(0, y, 0, y + bh - 4);
        gr.addColorStop(0, `rgb(${v + 8}, ${v + 7}, ${v + 2})`);
        gr.addColorStop(1, `rgb(${v - 14}, ${v - 15}, ${v - 20})`);
        c.fillStyle = gr;
        c.fillRect(x, y, bw - 4, bh - 4);
        if (Math.random() < 0.08) {
          c.strokeStyle = 'rgba(90, 84, 70, 0.5)';
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(x + Math.random() * bw * 0.5, y);
          c.lineTo(x + bw * 0.3 + Math.random() * bw * 0.5, y + bh - 4);
          c.stroke();
        }
      }
    }
  });
  const subway = k.textured(subwayTex, 1, 1, { roughness: 0.22 });
  const cap = k.std(0x161616, 0.25);
  const plasterTex = paint(256, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, '#d6cdb0');
    gr.addColorStop(1, '#b4a888');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
  });
  const plaster = k.textured(plasterTex, 1, 1, { roughness: 0.35 });
  for (const f of BATH_FACES) {
    sheet(k, f, subway, 0, TILE_TOP - 0.06, 0.6, { out: 0.008 });
    moulding(k, f, cap, TILE_TOP - 0.06, TILE_TOP, 0.016, f.holes?.map((hh) => ({ from: hh.from - CASING, to: hh.to + CASING })) ?? []);
    sheet(k, f, plaster, TILE_TOP, H, 2.4, { band: true });
  }
  // The peeling patch over the tub: the paint gone in flakes, the grey-brown coat under it.
  const peelTex = paint(256, 192, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    // Chips clustered toward the middle, small and ragged: the cream gone, the putty-grey coat under it.
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 1.6);
      const x = w / 2 + Math.cos(a) * d * w * 0.42;
      const y = h / 2 + Math.sin(a) * d * h * 0.4;
      const rr = 2 + Math.random() * 7 * (1 - d * 0.6);
      c.fillStyle = `rgba(${150 + Math.random() * 16}, ${140 + Math.random() * 12}, 112, 0.9)`;
      c.beginPath();
      for (let j = 0; j < 7; j++) {
        const t = (j / 7) * Math.PI * 2;
        const q = rr * (0.6 + Math.random() * 0.6);
        c.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q * 0.7);
      }
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(236, 228, 204, 0.7)'; // the lifted edge of the paint
      c.lineWidth = 1;
      c.stroke();
    }
  });
  const peel = k.bag.track(new THREE.MeshStandardMaterial({ map: k.bag.track(peelTex), transparent: true, alphaTest: 0.1, roughness: 0.9 }));
  k.plane(g, peel, 0.8, 0.6, 3.2, 1.85, S - 0.004, Math.PI).receiveShadow = true;
}

/** A flat sheet on the floor from (x0, z0) to (x1, z1), `y` up, its UVs in the hex tile's metres (or 0..1, `whole`). */
function floorSheet(k: RoomKit, mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y: number, whole = false): void {
  const geo = k.bag.track(new THREE.PlaneGeometry(x1 - x0, z1 - z0));
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const x = (x0 + x1) / 2 + pos.getX(i);
    const z = (z0 + z1) / 2 - pos.getY(i);
    if (!whole) uv.setXY(i, x / HEX_TILE.u, -z / HEX_TILE.v);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.receiveShadow = true;
  k.group.add(mesh);
}

/** The basin's water, pink, in the pedestal sink's bowl (its height in the model). */
const SINK_WATER_Y = 0.56;

/**
 * The pedestal sink on the east wall, its nickel supply pipes and trap bare under it; the medicine cabinet over it, our
 * mirror plane on its door (LOOK IN THE MIRROR shows clues/mirror_face.webp, not this), a glass shelf under it.
 */
function buildSinkAndMirror(k: RoomKit, m: Mats, hy: Hy): void {
  const g = k.group;
  hy.prop('pedestal_sink', SINK.x, SINK.z, -Math.PI / 2);
  // A pink rim of water in the basin.
  k.block(g, k.std(0x8a4a44, 0.1, 0.2, { transparent: true, opacity: 0.6 }), 0.12, 0.004, 0.2, SINK.x - 0.02, SINK_WATER_Y, SINK.z);
  const nickel = k.std(0xa8a49a, 0.3, 0.85);
  for (const dz of [-0.14, 0.14]) {
    k.rod(g, nickel, 0.009, 0.26, E - 0.12, 0.3, SINK.z + dz);
    k.block(g, nickel, 0.12, 0.018, 0.018, E - 0.06, 0.3, SINK.z + dz); // into the wall
    k.sphere(g, nickel, 0.02, E - 0.12, 0.4, SINK.z + dz).castShadow = false; // the stop valve
  }
  // The trap behind the pedestal: down from the basin, round the bend, into the wall.
  k.rod(g, nickel, 0.016, 0.22, E - 0.17, 0.33, SINK.z);
  const bend = new THREE.Mesh(k.bag.track(new THREE.TorusGeometry(0.04, 0.016, 8, 12, Math.PI)), nickel);
  bend.position.set(E - 0.13, 0.33, SINK.z);
  bend.rotation.set(Math.PI, 0, 0);
  g.add(bend);
  k.block(g, nickel, 0.09, 0.03, 0.03, E - 0.045, 0.35, SINK.z);
  // The medicine cabinet on the wall, its centre at 1.5 m; the mirror plane just proud of its door's glass.
  const [, cd, ch] = APARTMENT_PROPS.medicine_cabinet;
  hy.prop('medicine_cabinet', E - cd / 2, SINK.z, -Math.PI / 2, 1.5 - ch / 2, false);
  k.plane(g, k.std(0x4a5458, 0.05, 1.0), 0.3, 0.45, E - cd / 2 - 0.047, 1.5, SINK.z, -Math.PI / 2);
  const shelf = k.onWall('e', SINK.z, 0.02);
  k.block(shelf, k.std(0xe8e4d8, 0.4), 0.46, 0.02, 0.1, 0, 1.08, 0.05); // the glass shelf, a razor and a brush on it
  k.block(shelf, m.chrome, 0.12, 0.012, 0.03, -0.12, 1.1, 0.05);
  // The towel bar on the opposite wall, one grey towel over it.
  const [, td, th] = APARTMENT_PROPS.towel_bar;
  hy.prop('towel_bar', HALL_X + 0.07 + td / 2, 2.0, Math.PI / 2, 1.15 - th, false);
}

/** The toilet bowl, and the high wooden tank up the wall over it, its long flush pipe and the pull chain. */
function buildToilet(k: RoomKit, hy: Hy): void {
  const g = k.group;
  const T = { x: 4.15, z: 1.35 };
  hy.prop('toilet', T.x, T.z, -Math.PI / 2);
  const oak = k.std(0x5a3a20, 0.55);
  const nickel = k.std(0xa8a49a, 0.3, 0.85);
  k.block(g, oak, 0.2, 0.3, 0.45, E - 0.1, 1.9, T.z);
  k.block(g, oak, 0.22, 0.03, 0.47, E - 0.1, 2.2, T.z); // its lid
  for (const dz of [-0.16, 0.16]) k.block(g, k.std(0x2a2620, 0.5, 0.6), 0.16, 0.03, 0.03, E - 0.08, 1.86, T.z + dz); // brackets
  k.rod(g, nickel, 0.018, 1.2, T.x + 0.25, 0.7, T.z); // down into the bowl's spigot, its back at local z -0.25
  k.block(g, nickel, 0.12, 0.012, 0.02, E - 0.21, 2.0, T.z + 0.17); // the lever
  k.rod(g, nickel, 0.003, 0.62, E - 0.26, 1.38, T.z + 0.17); // the chain
  k.rod(g, k.std(0x2a1a10, 0.5), 0.012, 0.09, E - 0.26, 1.29, T.z + 0.17); // its wooden pull
}

/** The clawfoot tub along the south wall, the shower: a riser from its taps, a ring rod, the curtain half drawn. */
function buildTub(k: RoomKit, hy: Hy): void {
  const g = k.group;
  hy.prop('tub', 3.275, S - 0.005 - APARTMENT_PROPS.tub[1] / 2, Math.PI, 0, false);
  k.solid(2.5, 4.05, 2.8, S, 0, 0.6);
  const nickel = k.std(0xa8a49a, 0.3, 0.85);
  const RING_Y = 2.0;
  const rx0 = 2.53;
  const rx1 = 4.03;
  const rz = 2.8;
  // The riser from the taps at the west end, its arm and head over the tub.
  const TAPS_X = 2.6;
  k.rod(g, nickel, 0.012, RING_Y - 0.66, TAPS_X, 0.66, S - 0.06);
  k.block(g, nickel, 0.02, 0.02, 0.3, TAPS_X, RING_Y - 0.02, S - 0.2);
  k.rod(g, nickel, 0.05, 0.06, TAPS_X, RING_Y - 0.08, S - 0.36, 0.014).castShadow = false;
  // The ring rod: along the room side and both ends to the wall, hung from the ceiling.
  k.block(g, nickel, rx1 - rx0, 0.016, 0.016, (rx0 + rx1) / 2, RING_Y, rz);
  for (const x of [rx0, rx1]) k.block(g, nickel, 0.016, 0.016, S - rz, x, RING_Y, (rz + S) / 2);
  k.rod(g, nickel, 0.006, H - RING_Y, (rx0 + rx1) / 2, RING_Y, rz);
  // The curtain: off-white, mildew grey at the hem, folded; drawn along the west half of the long side and the west end.
  const curtainTex = paint(128, 256, (c, w, h) => {
    c.fillStyle = '#d8d4c4';
    c.fillRect(0, 0, w, h);
    const gr = c.createLinearGradient(0, h, 0, h * 0.78);
    gr.addColorStop(0, 'rgba(70, 76, 60, 0.75)');
    gr.addColorStop(1, 'rgba(70, 76, 60, 0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = 'rgba(50, 56, 40, 0.3)';
      c.beginPath();
      c.arc(Math.random() * w, h - Math.random() * h * 0.18, 0.5 + Math.random() * 1.2, 0, Math.PI * 2);
      c.fill();
    }
  });
  const curtain = k.bag.track(new THREE.MeshStandardMaterial({ map: k.bag.track(curtainTex), roughness: 0.9, side: THREE.DoubleSide }));
  const drop = RING_Y - 0.72;
  const folds = (w: number, pleat: number) => {
    const geo = k.bag.track(new THREE.PlaneGeometry(w, drop, Math.max(8, Math.round(w / 0.03)), 1));
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pleat * Math.sin((pos.getX(i) / 0.11) * Math.PI * 2));
    geo.computeVertexNormals();
    return geo;
  };
  const side = new THREE.Mesh(folds(0.75, 0.025), curtain);
  side.position.set(rx0 + 0.4, 0.72 + drop / 2, rz + 0.02);
  const end = new THREE.Mesh(folds(S - rz - 0.06, 0.03), curtain);
  end.position.set(rx0 + 0.02, 0.72 + drop / 2, (rz + S) / 2);
  end.rotation.y = Math.PI / 2;
  for (const c of [side, end]) {
    c.castShadow = true;
    c.receiveShadow = true;
    g.add(c);
  }
}

// ---------------------------------------------------------------- the bedroom's dressing (spec 0038 addendum A)

/** The framed print over the bed's head (rooms/apt_print.webp): a harbour at dusk, gone brown, hung a little crooked. */
const PRINT = 'rooms/apt_print.webp';

/**
 * What says a man lives here alone: the rag rug where his feet land, the radiator under the window, the blind half down,
 * the print over the bed and the paler square where something else hung, the dresser and its mirror and the litter of
 * his pockets on it, yesterday's clothes on a chair, his hat on its hook (returned for takeCoat/reset).
 */
function buildBedroomDressing(k: RoomKit, m: Mats, hy: Hy): THREE.Object3D {
  const g = k.group;
  // The rag rug: braided rings, rust, grey and oatmeal, under the spawn.
  const rugTex = paint(256, 170, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#5a4a3c';
    c.beginPath();
    c.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
    c.fill();
    const colours = ['#6a3426', '#5a5a56', '#8a7c62', '#4a3e32', '#74503a', '#7a766c'];
    for (let i = 0; i < 16; i++) {
      const t = 1 - i / 16;
      c.strokeStyle = colours[Math.floor(Math.random() * colours.length)];
      c.lineWidth = 7;
      c.setLineDash([6, 2]);
      c.beginPath();
      c.ellipse(w / 2, h / 2, (w / 2 - 4) * t, (h / 2 - 4) * t, 0, 0, Math.PI * 2);
      c.stroke();
    }
    grime(c, w, h, 0.4);
  });
  const rug = k.bag.track(new THREE.MeshStandardMaterial({ map: k.bag.track(rugTex), transparent: true, alphaTest: 0.5, roughness: 1 }));
  const rugMesh = new THREE.Mesh(k.bag.track(new THREE.PlaneGeometry(1.2, 0.8)), rug);
  rugMesh.rotation.x = -Math.PI / 2;
  rugMesh.position.set(3.0, 0.004, -0.6);
  rugMesh.receiveShadow = true;
  g.add(rugMesh);

  // The radiator: ten cast-iron columns painted silver-brown over and over, its pipe into the floor, a valve wheel.
  const RAD = { x: 3.1, z: -3.36 };
  const iron = k.std(0x7a7262, 0.55, 0.5);
  const rad = k.piece(RAD.x, RAD.z);
  for (let i = 0; i < 10; i++) for (const dz of [-0.045, 0.045]) k.rod(rad, iron, 0.028, 0.46, -0.3375 + i * 0.075, 0.08, dz);
  for (const y of [0.06, 0.53]) k.block(rad, iron, 0.76, 0.05, 0.15, 0, y, 0);
  for (const s of [-1, 1]) k.block(rad, iron, 0.06, 0.06, 0.18, s * 0.33, 0, 0);
  k.rod(rad, iron, 0.02, 0.14, 0.44, 0, 0);
  k.block(rad, iron, 0.06, 0.03, 0.03, 0.4, 0.12, 0);
  const wheel = new THREE.Mesh(k.bag.track(new THREE.TorusGeometry(0.035, 0.007, 6, 16)), k.std(0x3a2a20, 0.6, 0.4));
  wheel.position.set(0.44, 0.2, 0);
  wheel.rotation.x = Math.PI / 2;
  rad.add(wheel);
  k.solidAt(RAD.x, RAD.z, 0.8, 0.2, 0.6);

  // The roller blind, dark green, down to 60%: its roller, the slat at its hem, the cord and ring.
  const W0 = BED_WIN.from - 0.01;
  const W1 = BED_WIN.to + 0.01;
  const bx = (W0 + W1) / 2;
  const blindTop = BED_WIN.y1 + 0.02;
  const blindDrop = 0.6 * (BED_WIN.y1 - BED_WIN.y0);
  const blindTex = paint(128, 128, (c, w, h) => {
    c.fillStyle = '#253427';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 3) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '90,110,80'}, 0.08)`;
      c.fillRect(x, 0, 2, h);
    }
    grime(c, w, h, 0.5);
  });
  const blind = k.bag.track(new THREE.MeshStandardMaterial({ map: k.bag.track(blindTex), roughness: 0.85, side: THREE.DoubleSide }));
  k.plane(g, blind, W1 - W0, blindDrop, bx, blindTop - blindDrop / 2, N + 0.075).castShadow = true;
  k.block(g, k.std(0x3a3a34, 0.5, 0.3), W1 - W0 + 0.06, 0.05, 0.05, bx, blindTop, N + 0.085); // the roller
  k.block(g, m.darkWood, W1 - W0 + 0.02, 0.02, 0.02, bx, blindTop - blindDrop - 0.02, N + 0.08); // the slat
  k.block(g, k.std(0xb8ac90, 0.9), 0.004, 0.12, 0.004, bx, blindTop - blindDrop - 0.14, N + 0.08); // the cord
  const ring = new THREE.Mesh(k.bag.track(new THREE.TorusGeometry(0.018, 0.004, 6, 14)), m.brass);
  ring.position.set(bx, blindTop - blindDrop - 0.16, N + 0.08);
  g.add(ring);

  // The print over the bed's head, crooked; north of it the nail hole and the paler square of something gone.
  const PZ = -1.975;
  const printMat = k.std(0x6a5a44, 0.85);
  if (typeof document !== 'undefined') {
    new THREE.TextureLoader().load(
      PRINT,
      (t) => {
        k.bag.track(t);
        t.colorSpace = THREE.SRGBColorSpace;
        printMat.map = t;
        printMat.color.set(0xffffff);
        printMat.needsUpdate = true;
      },
      undefined,
      () => undefined,
    );
  }
  const print = new THREE.Group();
  print.position.set(E - 0.012, 1.65, PZ);
  print.rotation.set(0, -Math.PI / 2, 0.035);
  k.block(print, k.std(0x1e140c, 0.6), 0.5, 0.38, 0.02, 0, -0.19, 0);
  k.plane(print, printMat, 0.44, 0.33, 0, 0, 0.0105);
  g.add(print);
  k.keep(print); // its picture arrives after the merge
  k.plane(g, k.std(0xa89c84, 0.92), 0.3, 0.24, E - 0.003, 1.72, PZ - 0.55, -Math.PI / 2);
  k.plane(g, k.std(0x1a1410, 0.9), 0.006, 0.006, E - 0.004, 1.82, PZ - 0.55, -Math.PI / 2); // the nail hole

  // The dresser against the west partition, between the wardrobe and the doorway, facing the bed; the mirror over it;
  // his pockets on top. (Against the bathroom partition it stood in the doorway's way: the doorway is 1.0 m, he is 0.9.)
  const [, dd, dh] = APARTMENT_PROPS.dresser;
  const wallX = PART_X + 0.06;
  const D = { x: wallX + 0.032 + dd / 2, z: -1.55 };
  hy.prop('dresser', D.x, D.z, Math.PI / 2);
  k.block(g, m.darkWood, 0.025, 0.56, 0.66, wallX + 0.0125, 1.17, D.z);
  k.plane(g, k.std(0x9aa4a8, 0.25, 0.3), 0.6, 0.5, wallX + 0.026, 1.45, D.z, Math.PI / 2);
  const top = dh + 0.002;
  /** Along the dresser's width (`a`, north to south) and out from the wall (`b`). */
  const on = (a: number, b: number): [number, number] => [D.x + b, D.z + a];
  const china = k.std(0xe8e2d4, 0.35);
  const mug = on(-0.33, -0.04);
  k.rod(g, china, 0.04, 0.09, mug[0], top, mug[1]); // the shaving mug
  k.rod(g, k.std(0x2a2018, 0.5), 0.016, 0.06, mug[0], top + 0.09, mug[1]); // the brush in it
  k.sphere(g, k.std(0xc8bca0, 0.95), 0.024, mug[0], top + 0.155, mug[1]).castShadow = false;
  const sau = on(-0.02, 0.06);
  k.rod(g, china, 0.075, 0.012, sau[0], top, sau[1]); // the saucer
  for (const [cx, cz, mat] of [[-0.01, 0.07, m.brass], [0.02, 0.04, m.chrome], [0.0, 0.09, m.brass], [0.04, 0.07, m.chrome]] as [number, number, THREE.Material][]) {
    k.rod(g, mat, 0.011, 0.003, sau[0] + cz - 0.06, top + 0.012, sau[1] + cx).castShadow = false;
  }
  const pk = on(0.22, 0.04);
  const pack = k.block(g, k.std(0xe8e4d8, 0.7), 0.085, 0.02, 0.055, pk[0], top, pk[1]); // Luckies
  pack.rotation.y = 0.35;
  k.rod(g, k.std(0xa02018, 0.6), 0.016, 0.001, pk[0], top + 0.02, pk[1]).castShadow = false;
  const cb = on(0.34, -0.08);
  k.block(g, k.std(0x141414, 0.4), 0.03, 0.006, 0.13, cb[0], top, cb[1]).rotation.y = -0.2; // the comb

  // Yesterday's clothes on a chair against the bathroom partition, west of its door, turned to the bed.
  hy.prop('chair_clothes', 2.45, 0.68, Math.PI);

  // His hat on a hook by the doorway, on the bedroom face of the bathroom partition.
  const HOOK = { x: 1.7, y: 1.7 };
  const wallZ = PART_Z - 0.06;
  const [, fd] = APARTMENT_PROPS.fedora;
  // A long peg, so the brim's back just clears the wall with the crown over the peg's end.
  const peg = fd / 2 + 0.01;
  k.block(g, m.brass, 0.015, 0.015, peg, HOOK.x, HOOK.y - 0.0075, wallZ - peg / 2);
  const hat = hy.prop('fedora', HOOK.x, wallZ - peg, Math.PI, HOOK.y - 0.1, false);
  return hat;
}
