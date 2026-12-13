import * as THREE from 'three';
import type { Aabb } from '../collision';
import { ResourceBag } from './kit';

/**
 * The Pierce & Hart office (spec 0015): VESPER's painted room (public/rooms/agency.png) built as a room to walk in.
 *
 * Laid out as in the painting, left to right along the back wall:
 * - the street door, and the filing cabinet with a fan on it;
 * - the city map, over Thomas's desk (banker's lamp, telephone, the answering machine with its red light);
 * - the window: blinds, rain on the glass, a diner's neon across the street; the radiator under it;
 * - Hart's desk (the bottle, two glasses, books), his licence and a photo over it;
 * - the coat rack, and Hart's door.
 *
 * It stands apart from the street, past the river (nothing out there is visible from inside). Thomas is moved in and
 * out through its doors, and the street's sky light and rain are turned down while he is here (Arena.setIndoors).
 */

/** Where the room's floor centre is in the world. */
export const OFFICE_ORIGIN = { x: -49, z: -200 } as const;

const W = 16; // x: -8..8
const D = 7; // z: -3.5..3.5 (the back wall is at -3.5)
const H = 3.6;
const T = 0.3; // wall thickness
const BACK = -D / 2;

/** Spots in the room, in world coordinates. */
const at = (x: number, z: number) => ({ x: OFFICE_ORIGIN.x + x, z: OFFICE_ORIGIN.z + z });
export const OFFICE_SPOTS = {
  /** Where Thomas stands after coming in, and which way he looks (camera yaw). */
  arrive: { ...at(-6.3, 0.3), yaw: -0.55 },
  streetDoor: at(-7, -2.9),
  cabinet: at(-5.6, -2.6),
  map: at(-2.7, -2.4),
  message: at(-1.4, -2.4),
  desk: at(3.1, -2.4),
  bottle: at(4.2, -2.4),
  hartsDoor: at(7, -2.9),
} as const;

/** The walls (with the ceiling), the desks, the cabinet, the radiator, the coat rack and the chairs. */
export function officeBoxes(): Aabb[] {
  const o = OFFICE_ORIGIN;
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): Aabb => ({
    minX: o.x + x0,
    maxX: o.x + x1,
    minZ: o.z + z0,
    maxZ: o.z + z1,
    minY: y0,
    maxY: y1,
  });
  return [
    box(-W / 2 - T, W / 2 + T, BACK - T, BACK, 0, H), // back
    box(-W / 2 - T, W / 2 + T, D / 2, D / 2 + T, 0, H), // front
    box(-W / 2 - T, -W / 2, BACK, D / 2, 0, H), // left
    box(W / 2, W / 2 + T, BACK, D / 2, 0, H), // right
    box(-W / 2, W / 2, BACK, D / 2, H, H + T), // ceiling
    box(-5.9, -5.3, BACK, BACK + 0.62, 0, 1.36), // filing cabinet
    box(-3.15, -1.05, BACK, BACK + 0.82, 0, 0.8), // Thomas's desk
    box(2.55, 4.65, BACK, BACK + 0.82, 0, 0.8), // Hart's desk
    box(-0.05, 1.25, BACK, BACK + 0.24, 0, 0.66), // radiator
    box(5.42, 5.78, BACK + 0.12, BACK + 0.48, 0, 1.95), // coat rack
    box(-2.45, -1.85, BACK + 1.0, BACK + 1.55, 0, 0.95), // Thomas's chair
    box(3.3, 3.9, BACK + 1.0, BACK + 1.55, 0, 0.95), // Hart's chair
  ];
}

export interface Office {
  group: THREE.Group;
  /** Invisible proxies for the camera and bullets (walls, ceiling, floor). */
  colliders: THREE.Object3D[];
  /** The room's own lights: on only while Thomas is inside. */
  setLit(on: boolean): void;
  /** Rain running down the window, the answering machine's light. */
  update(dt: number): void;
}

export function buildOffice(bag: ResourceBag): Office {
  const group = new THREE.Group();
  group.position.set(OFFICE_ORIGIN.x, 0, OFFICE_ORIGIN.z);
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const cyl = bag.track(new THREE.CylinderGeometry(0.5, 0.5, 1, 16));

  const std = (color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    bag.track(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const wood = std(0x3a2415, 0.55);
  const darkWood = std(0x22150c, 0.6);
  const brass = std(0xb08a4a, 0.35, 0.8);
  const steel = std(0x4c5552, 0.45, 0.55);
  const black = std(0x111111, 0.4);

  /** A box `w × h × d` with its base centre at (x, y, z), local to `parent`. */
  const block = (parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(unit, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const rod = (parent: THREE.Object3D, mat: THREE.Material, r: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(cyl, mat);
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // ------------------------------------------------------------ floor, walls, ceiling
  const floorTex = bag.track(planksTexture());
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(W / 2.4, D / 2.4);
  const floor = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2)),
    std(0xffffff, 0.55, 0, { map: floorTex }),
  );
  floor.position.y = 0.003;
  floor.receiveShadow = true;
  group.add(floor);

  const plasterTex = bag.track(plasterTexture());
  plasterTex.wrapS = plasterTex.wrapT = THREE.RepeatWrapping;
  const plaster = std(0xffffff, 0.92, 0, { map: plasterTex });
  const WAIN = 0.95;
  /** A wall face: plaster above the wainscot, panelled wood below, a rail between. `len` along its own x. */
  const wall = (len: number, x: number, z: number, rotY: number, skip?: { from: number; to: number; y0: number; y1: number }) => {
    const w = new THREE.Group();
    w.position.set(x, 0, z);
    w.rotation.y = rotY;
    const pieces: [number, number, number, number][] = []; // x0, x1, y0, y1 of plaster
    if (skip) {
      pieces.push([-len / 2, skip.from, WAIN, H], [skip.to, len / 2, WAIN, H], [skip.from, skip.to, skip.y1, H], [skip.from, skip.to, WAIN, skip.y0]);
    } else {
      pieces.push([-len / 2, len / 2, WAIN, H]);
    }
    for (const [x0, x1, y0, y1] of pieces) {
      if (x1 - x0 <= 0 || y1 - y0 <= 0) continue;
      const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / 3, (y0 + uv.getY(i) * (y1 - y0)) / 3);
      const m = new THREE.Mesh(bag.track(g), plaster);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
      m.receiveShadow = true;
      w.add(m);
    }
    block(w, darkWood, len, WAIN, 0.04, 0, 0, 0.02); // wainscot
    for (let px = -len / 2 + 0.7; px < len / 2 - 0.3; px += 1.1) block(w, wood, 0.8, 0.5, 0.02, px + 0.2, 0.2, 0.045); // its panels
    block(w, wood, len, 0.06, 0.07, 0, WAIN - 0.03, 0.03); // rail
    block(w, darkWood, len, 0.14, 0.05, 0, 0, 0.04); // skirting
    block(w, darkWood, len, 0.12, 0.08, 0, H - 0.12, 0.04); // cornice
    group.add(w);
    return w;
  };
  const WIN = { from: -0.3, to: 1.5, y0: 0.95, y1: 2.75 };
  wall(W, 0, BACK, 0, WIN);
  wall(W, 0, D / 2, Math.PI);
  wall(D, -W / 2, 0, Math.PI / 2);
  wall(D, W / 2, 0, -Math.PI / 2);
  const ceiling = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2)), std(0x15130f, 0.95));
  ceiling.position.y = H;
  group.add(ceiling);
  // A pendant lamp, switched off (the desk lamp is the light he works by).
  rod(group, black, 0.01, 0.7, -2, H - 0.7, 0);
  const shade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.28, 0.22, 20, 1, true)), std(0x1d2a22, 0.5, 0.3, { side: THREE.DoubleSide }));
  shade.position.set(-2, H - 0.8, 0);
  group.add(shade);

  // ------------------------------------------------------------ the doors
  const door = (x: number, glass: string) => {
    const d = new THREE.Group();
    d.position.set(x, 0, BACK);
    block(d, darkWood, 1.24, 2.36, 0.1, 0, 0, 0.05); // frame
    block(d, wood, 1.04, 2.2, 0.06, 0, 0, 0.1); // leaf
    for (const [py, ph] of [[0.15, 0.75], [1.0, 0.25]] as const) block(d, darkWood, 0.8, ph, 0.02, 0, py, 0.135); // panels
    const tex = bag.track(glassTexture(glass));
    const pane = new THREE.Mesh(
      bag.track(new THREE.PlaneGeometry(0.8, 0.8)),
      bag.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.2, metalness: 0.1, emissive: 0x2a2f38, emissiveMap: tex, emissiveIntensity: 0.6 })),
    );
    pane.position.set(0, 1.68, 0.135);
    pane.scale.x = -1; // read from the street side: backwards from in here
    d.add(pane);
    const knob = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.035, 12, 8)), brass);
    knob.position.set(0.4, 1.0, 0.16);
    d.add(knob);
    group.add(d);
  };
  door(-7, 'PIERCE & HART\nINVESTIGATIONS');
  door(7, 'J. HART\nPRIVATE');

  // ------------------------------------------------------------ the filing cabinet and the fan
  const cab = new THREE.Group();
  cab.position.set(-5.6, 0, BACK + 0.31);
  block(cab, steel, 0.58, 1.34, 0.6, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    block(cab, std(0x5a625e, 0.5, 0.5), 0.5, 0.28, 0.02, 0, 0.08 + i * 0.315, 0.305);
    block(cab, brass, 0.14, 0.025, 0.03, 0, 0.27 + i * 0.315, 0.32);
    block(cab, std(0xd8cfb4, 0.9), 0.1, 0.05, 0.005, 0, 0.32 + i * 0.315, 0.318); // label
  }
  block(cab, std(0x6b5a3c, 0.9), 0.36, 0.12, 0.26, -0.08, 1.34, 0.08); // files on top
  rod(cab, steel, 0.06, 0.04, 0.16, 1.34, -0.05); // the fan: base,
  rod(cab, steel, 0.012, 0.22, 0.16, 1.38, -0.05); // stem,
  const fanCage = new THREE.Mesh(bag.track(new THREE.TorusGeometry(0.15, 0.012, 6, 24)), steel);
  fanCage.position.set(0.16, 1.66, -0.02);
  cab.add(fanCage);
  const blades = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.13, 3)), std(0x2b302e, 0.4, 0.6, { side: THREE.DoubleSide }));
  blades.position.set(0.16, 1.66, -0.015);
  cab.add(blades);
  group.add(cab);

  // ------------------------------------------------------------ the city map
  const mapTex = bag.track(new THREE.TextureLoader().load('clues/city_map.webp'));
  mapTex.colorSpace = THREE.SRGBColorSpace;
  const map = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(1.5, 1.0)), std(0xd8ccb0, 0.9, 0, { map: mapTex }));
  map.position.set(-2.6, 1.95, BACK + 0.02);
  group.add(map);
  for (const [px, py] of [[-3.3, 2.4], [-1.9, 2.4], [-3.3, 1.5], [-1.9, 1.5]]) {
    const pin = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.018, 8, 6)), std(0xa01a14, 0.4));
    pin.position.set(px, py, BACK + 0.035);
    group.add(pin);
  }

  // ------------------------------------------------------------ a desk (Thomas's and Hart's are the same make)
  const desk = (x: number) => {
    const d = new THREE.Group();
    d.position.set(x, 0, BACK + 0.42);
    block(d, wood, 2.1, 0.05, 0.82, 0, 0.74, 0); // top
    for (const side of [-1, 1]) {
      block(d, wood, 0.55, 0.74, 0.76, side * 0.75, 0, 0); // pedestal
      for (let i = 0; i < 3; i++) {
        block(d, darkWood, 0.48, 0.2, 0.02, side * 0.75, 0.06 + i * 0.23, 0.385);
        block(d, brass, 0.1, 0.02, 0.03, side * 0.75, 0.16 + i * 0.23, 0.4);
      }
    }
    block(d, darkWood, 0.95, 0.12, 0.02, 0, 0.6, 0.38); // middle drawer
    group.add(d);
    // The chair, pushed in a little crooked.
    const c = new THREE.Group();
    c.position.set(x + 0.05, 0, BACK + 1.25);
    c.rotation.y = (Math.random() - 0.5) * 0.4;
    rod(c, black, 0.03, 0.42, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const leg = block(c, black, 0.04, 0.03, 0.32, 0, 0.03, 0);
      leg.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      leg.position.set(Math.sin(leg.rotation.y) * 0.16, 0.045, Math.cos(leg.rotation.y) * 0.16);
    }
    block(c, wood, 0.5, 0.06, 0.48, 0, 0.44, 0);
    block(c, wood, 0.5, 0.42, 0.05, 0, 0.52, 0.24);
    for (const s of [-1, 1]) block(c, wood, 0.05, 0.22, 0.4, s * 0.25, 0.5, 0.02); // arms
    group.add(c);
    return d;
  };

  // Thomas's desk: the banker's lamp, the telephone, the answering machine, papers and a cold coffee.
  const tDesk = desk(-2.1);
  const lampShade = new THREE.Mesh(
    bag.track(new THREE.CylinderGeometry(0.1, 0.16, 0.12, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2)),
    std(0x1f6b3a, 0.3, 0.1, { emissive: 0x2f9a55, emissiveIntensity: 0.55, side: THREE.DoubleSide }),
  );
  lampShade.rotation.y = Math.PI / 2;
  lampShade.position.set(-0.8, 1.2, -0.12);
  tDesk.add(lampShade);
  rod(tDesk, brass, 0.07, 0.03, -0.8, 0.79, -0.12);
  rod(tDesk, brass, 0.012, 0.36, -0.8, 0.82, -0.12);
  const bulb = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.035, 10, 8)), bag.track(new THREE.MeshBasicMaterial({ color: 0xfff1c4 })));
  bulb.position.set(-0.8, 1.15, -0.12);
  tDesk.add(bulb);
  block(tDesk, black, 0.2, 0.08, 0.22, 0.25, 0.79, -0.1); // telephone
  const handset = block(tDesk, black, 0.22, 0.04, 0.05, 0.25, 0.88, -0.1);
  handset.rotation.z = 0.05;
  rod(tDesk, black, 0.045, 0.02, 0.25, 0.87, -0.03); // its dial
  block(tDesk, std(0x2a2522, 0.5, 0.3), 0.3, 0.1, 0.2, 0.68, 0.79, -0.12); // the answering machine
  block(tDesk, std(0x1a1817, 0.4), 0.18, 0.012, 0.08, 0.64, 0.89, -0.15); // its tape deck
  const ledMat = bag.track(new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
  const led = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.012, 8, 6)), ledMat);
  led.position.set(0.79, 0.9, -0.03);
  tDesk.add(led);
  const paper = std(0xd9d0b8, 0.95);
  for (let i = 0; i < 3; i++) {
    const p = block(tDesk, paper, 0.22, 0.004, 0.3, -0.35 + i * 0.05, 0.792 + i * 0.004, 0.08 + i * 0.02);
    p.rotation.y = (i - 1) * 0.25;
  }
  rod(tDesk, std(0xe8e2d4, 0.5), 0.04, 0.09, -0.55, 0.79, 0.15); // mug

  // Hart's desk: the bottle, two glasses, books, a blotter.
  const hDesk = desk(3.6);
  block(hDesk, std(0x2d3a2a, 0.9), 0.7, 0.006, 0.45, -0.3, 0.79, 0.05); // blotter
  const bottle = rod(hDesk, std(0x8a4a12, 0.1, 0, { transparent: true, opacity: 0.75 }), 0.045, 0.24, 0.55, 0.79, -0.12);
  bottle.castShadow = false;
  rod(hDesk, std(0x8a4a12, 0.1, 0, { transparent: true, opacity: 0.75 }), 0.016, 0.08, 0.55, 1.03, -0.12); // its neck
  rod(hDesk, std(0x5a2a08, 0.3), 0.042, 0.12, 0.55, 0.79, -0.12); // the half that's left
  for (const gx of [0.72, 0.82]) rod(hDesk, std(0xcfd8e0, 0.05, 0, { transparent: true, opacity: 0.35 }), 0.032, 0.08, gx, 0.79, -0.05);
  for (let i = 0; i < 4; i++) block(hDesk, std([0x4a1d16, 0x1f2c3a, 0x3b3420, 0x2a1a12][i], 0.85), 0.05, 0.22 - i * 0.015, 0.17, -0.85 + i * 0.055, 0.79, -0.2);
  rod(hDesk, brass, 0.03, 0.04, 0.2, 0.79, -0.2); // ashtray

  // ------------------------------------------------------------ the window: blinds, rain, the diner across the street
  const win = new THREE.Group();
  const wx = (WIN.from + WIN.to) / 2;
  const ww = WIN.to - WIN.from;
  const wh = WIN.y1 - WIN.y0;
  win.position.set(wx, 0, BACK);
  // The deep reveal: the wall's thickness round the opening.
  block(win, plaster, ww, 0.02, T, 0, WIN.y0 - 0.02, -T / 2);
  block(win, plaster, ww, 0.02, T, 0, WIN.y1, -T / 2);
  for (const s of [-1, 1]) block(win, plaster, 0.02, wh, T, (s * ww) / 2, WIN.y0, -T / 2);
  const outside = bag.track(nightTexture());
  const view = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(ww * 2.2, wh * 1.9)), bag.track(new THREE.MeshBasicMaterial({ map: outside, fog: false })));
  view.position.set(0, (WIN.y0 + WIN.y1) / 2, -1.6);
  win.add(view);
  const rainTex = bag.track(rainOnGlassTexture());
  rainTex.wrapS = rainTex.wrapT = THREE.RepeatWrapping;
  const glass = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(ww, wh)),
    bag.track(new THREE.MeshBasicMaterial({ map: rainTex, transparent: true, opacity: 0.55, depthWrite: false, fog: false })),
  );
  glass.position.set(0, (WIN.y0 + WIN.y1) / 2, -T / 2);
  win.add(glass);
  block(win, darkWood, ww + 0.16, 0.08, 0.1, 0, WIN.y0 - 0.06, 0.03); // sill
  block(win, darkWood, ww + 0.16, 0.1, 0.06, 0, WIN.y1, 0.03); // head
  for (const s of [-1, 1]) block(win, darkWood, 0.08, wh, 0.06, (s * (ww + 0.08)) / 2, WIN.y0, 0.03);
  block(win, darkWood, 0.04, wh, 0.04, 0, WIN.y0, -T / 2 + 0.02); // mullion
  block(win, darkWood, ww, 0.04, 0.04, 0, WIN.y0 + wh * 0.5, -T / 2 + 0.02); // transom
  // Blinds pulled half down, the slats tilted.
  const slatMat = std(0x2b2016, 0.7);
  for (let i = 0; i < 18; i++) {
    const s = block(win, slatMat, ww - 0.04, 0.008, 0.05, 0, WIN.y1 - 0.06 - i * 0.05, 0.0);
    s.rotation.x = 0.5;
  }
  block(win, darkWood, ww, 0.04, 0.06, 0, WIN.y1 - 0.97, 0.0); // bottom rail
  rod(win, std(0xbfb49a, 0.9), 0.004, 0.75, ww / 2 - 0.12, WIN.y1 - 0.9, 0.03); // cord
  group.add(win);
  // The radiator under it.
  const rad = new THREE.Group();
  rad.position.set(0.6, 0.05, BACK + 0.12);
  for (let i = 0; i < 14; i++) rod(rad, steel, 0.035, 0.58, -0.6 + i * 0.092, 0.02, 0);
  block(rad, steel, 1.3, 0.04, 0.1, 0, 0.0, 0);
  block(rad, steel, 1.3, 0.04, 0.1, 0, 0.56, 0);
  group.add(rad);

  // ------------------------------------------------------------ over Hart's desk: his licence and a photo
  const frame = (x: number, y: number, w: number, h: number, tex: THREE.Texture) => {
    block(group, darkWood, w + 0.06, h + 0.06, 0.03, x, y - (h + 0.06) / 2, BACK + 0.015);
    const pic = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(w, h)), std(0xffffff, 0.6, 0, { map: tex }));
    pic.position.set(x, y, BACK + 0.032);
    group.add(pic);
  };
  frame(3.0, 2.05, 0.5, 0.38, bag.track(licenceTexture()));
  frame(4.1, 1.98, 0.42, 0.5, bag.track(photoTexture()));

  // ------------------------------------------------------------ the coat rack, with Hart's hat still on it
  const rack = new THREE.Group();
  rack.position.set(5.6, 0, BACK + 0.3);
  rod(rack, darkWood, 0.025, 1.85, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const foot = block(rack, darkWood, 0.04, 0.03, 0.34, 0, 0.0, 0);
    foot.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    const hook = block(rack, darkWood, 0.03, 0.03, 0.2, 0, 1.72, 0);
    hook.rotation.set(-0.6, (i * Math.PI) / 2, 0);
    hook.position.set(Math.sin(hook.rotation.y) * 0.08, 1.75, Math.cos(hook.rotation.y) * 0.08);
  }
  rod(rack, darkWood, 0.04, 0.05, 0, 1.85, 0);
  const hat = new THREE.Group();
  hat.position.set(0.06, 1.8, 0.06);
  hat.rotation.z = -0.25;
  rod(hat, std(0x1d1c1a, 0.8), 0.18, 0.015, 0, 0, 0); // brim
  rod(hat, std(0x1d1c1a, 0.8), 0.1, 0.12, 0, 0.01, 0); // crown
  rod(hat, std(0x4a1612, 0.6), 0.102, 0.025, 0, 0.02, 0); // band
  rack.add(hat);
  group.add(rack);

  // ------------------------------------------------------------ light
  const lampLight = new THREE.PointLight(0xffd59a, 9, 9, 1.6);
  lampLight.position.set(-2.95, 1.08, BACK + 0.55);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(512, 512);
  lampLight.shadow.bias = -0.002;
  lampLight.shadow.camera.far = 9;
  const windowLight = new THREE.PointLight(0x5b78ff, 18, 10, 1.3);
  windowLight.position.set(wx, 1.8, BACK + 0.5);
  const neonLight = new THREE.PointLight(0xff3d7f, 6, 6, 1.6);
  neonLight.position.set(wx + 0.5, 2.2, BACK + 0.3);
  // What the room bounces back: one over each half, so Hart's end is not left black.
  const fills = [-4.5, 4.5].map((x) => {
    const f = new THREE.PointLight(0x9a8a74, 12, 14, 1);
    f.position.set(x, 3.2, 1.6);
    return f;
  });
  const lights = [lampLight, windowLight, neonLight, ...fills];
  for (const l of lights) {
    l.visible = false;
    group.add(l);
  }

  // ------------------------------------------------------------ proxies for the camera and bullets
  const proxyMat = bag.track(new THREE.MeshBasicMaterial());
  const colliders: THREE.Object3D[] = [];
  for (const b of [...officeBoxes(), { minX: OFFICE_ORIGIN.x - W / 2, maxX: OFFICE_ORIGIN.x + W / 2, minZ: OFFICE_ORIGIN.z - D / 2, maxZ: OFFICE_ORIGIN.z + D / 2, minY: -0.2, maxY: 0 }]) {
    const p = new THREE.Mesh(unit, proxyMat);
    p.visible = false;
    p.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
    p.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    p.updateMatrixWorld();
    colliders.push(p);
  }

  let time = 0;
  return {
    group,
    colliders,
    setLit: (on) => lights.forEach((l) => (l.visible = on)),
    update: (dt) => {
      time += dt;
      rainTex.offset.y += dt * 0.12;
      ledMat.color.setHex(Math.sin(time * 5) > 0 ? 0xff2a1a : 0x3a0a06); // a message waiting
      blades.rotation.z += dt * 14;
      neonLight.intensity = Math.random() < 0.02 ? 1 : 6; // the neon buzzes now and then
    },
  };
}

// ---------------------------------------------------------------- textures (drawn once)

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? [c, g] : null;
}

export function tex(c: HTMLCanvasElement | undefined): THREE.Texture {
  if (!c) return new THREE.Texture();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Old dark planks: each its own shade, grain lines, nail heads. */
export function planksTexture(): THREE.Texture {
  const cg = canvas(512, 512);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  const n = 6;
  const pw = 512 / n;
  for (let i = 0; i < n; i++) {
    const shade = 34 + Math.random() * 16;
    g.fillStyle = `rgb(${shade + 22}, ${shade + 6}, ${shade - 10})`;
    g.fillRect(0, i * pw, 512, pw);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(20, 10, 4, ${0.1 + Math.random() * 0.25})`;
      g.lineWidth = 0.6 + Math.random();
      const y = i * pw + Math.random() * pw;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(170, y + (Math.random() - 0.5) * 6, 340, y + (Math.random() - 0.5) * 6, 512, y + (Math.random() - 0.5) * 4);
      g.stroke();
    }
    const cut = Math.random() * 512;
    g.fillStyle = 'rgba(8, 4, 2, 0.9)';
    g.fillRect(cut, i * pw, 2, pw); // the joint between two boards
    g.fillRect(0, i * pw, 512, 2);
    for (const nx of [cut - 10, cut + 12]) {
      g.beginPath();
      g.arc(nx, i * pw + pw / 2, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  return tex(c);
}

/** Dark green-grey plaster, mottled, with damp stains. */
export function plasterTexture(): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#454b40';
  g.fillRect(0, 0, 256, 256);
  // Soft blotches (round, wrapping at the edges so the tiles don't show), then a fine speckle.
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 10 + Math.random() * 34;
    const dark = Math.random() < 0.55;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grad.addColorStop(0, dark ? 'rgba(18, 20, 16, 0.22)' : 'rgba(96, 100, 84, 0.13)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = grad;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,240'}, ${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  for (let i = 0; i < 3; i++) {
    const x = Math.random() * 256;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(30, 26, 16, 0.35)');
    grad.addColorStop(1, 'rgba(30, 26, 16, 0)');
    g.fillStyle = grad;
    g.fillRect(x, 0, 18 + Math.random() * 30, 140 + Math.random() * 100);
  }
  return tex(c);
}

/** Frosted glass with gilt letters. */
export function glassTexture(text: string): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#5d6670';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = `rgba(255, 255, 255, ${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.fillStyle = '#c9a14a';
  g.textAlign = 'center';
  const lines = text.split('\n');
  g.font = 'bold 30px Georgia, serif';
  g.fillText(lines[0], 128, 112);
  g.font = '18px Georgia, serif';
  if (lines[1]) g.fillText(lines[1], 128, 146);
  return tex(c);
}

/** Across the street: a dark block, lit windows, a diner's pink neon, the wet street below. */
export function nightTexture(): THREE.Texture {
  const cg = canvas(512, 512);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#05070d');
  sky.addColorStop(1, '#0d1426');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#080b14';
  g.fillRect(0, 90, 512, 330);
  for (let x = 20; x < 500; x += 46) {
    for (let y = 120; y < 380; y += 60) {
      const lit = Math.random() < 0.3;
      g.fillStyle = lit ? `rgba(255, ${190 + Math.random() * 40}, 110, 0.85)` : 'rgba(20, 28, 44, 1)';
      g.fillRect(x, y, 24, 34);
    }
  }
  g.shadowColor = '#ff3d7f';
  g.shadowBlur = 24;
  g.fillStyle = '#ff6fa0';
  g.font = 'bold 64px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('DINER', 300, 250);
  g.shadowBlur = 0;
  const wet = g.createLinearGradient(0, 420, 0, 512);
  wet.addColorStop(0, '#101a30');
  wet.addColorStop(1, '#1d2a4a');
  g.fillStyle = wet;
  g.fillRect(0, 420, 512, 92);
  g.fillStyle = 'rgba(255, 90, 150, 0.25)';
  g.fillRect(220, 430, 160, 60); // the neon in the puddles
  return tex(c);
}

/** Drops and runs of rain on glass (white on clear; scrolled down). */
export function rainOnGlassTexture(): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    g.fillStyle = 'rgba(200, 215, 255, 0.5)';
    g.beginPath();
    g.arc(x, y, 1 + Math.random() * 2, 0, Math.PI * 2);
    g.fill();
    if (Math.random() < 0.3) {
      g.strokeStyle = 'rgba(200, 215, 255, 0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 4, y - 20 - Math.random() * 40);
      g.stroke();
    }
  }
  return tex(c);
}

/** Hart's investigator's licence. */
function licenceTexture(): THREE.Texture {
  const cg = canvas(256, 196);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#d8cca8';
  g.fillRect(0, 0, 256, 196);
  g.strokeStyle = '#7a6638';
  g.lineWidth = 4;
  g.strokeRect(10, 10, 236, 176);
  g.fillStyle = '#3a2a14';
  g.textAlign = 'center';
  g.font = 'bold 18px Georgia, serif';
  g.fillText('STATE LICENSE', 128, 50);
  g.font = '13px Georgia, serif';
  g.fillText('PRIVATE INVESTIGATOR', 128, 74);
  g.font = 'italic 20px Georgia, serif';
  g.fillText('Jack Hart', 128, 112);
  g.fillStyle = '#9e1a14';
  g.beginPath();
  g.arc(200, 150, 16, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

/** A photo: the skyline at night. */
function photoTexture(): THREE.Texture {
  const cg = canvas(196, 236);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#4a4a46';
  g.fillRect(0, 0, 196, 236);
  g.fillStyle = '#1b1b19';
  for (let x = 0; x < 196; x += 18) {
    const h = 60 + Math.random() * 110;
    g.fillRect(x, 236 - h, 16, h);
  }
  g.fillStyle = 'rgba(230, 220, 190, 0.5)';
  for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 196, 120 + Math.random() * 110, 2, 3);
  return tex(c);
}
