import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tint } from '../dock/dock-kit';
import { HER_FLOOR, ROOF2, ROOF3, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, wx, type WhitlockSolid } from './whitlock-layout';
import { cornice, drainpipe, front, type FrontSpec } from './whitlock-facades';
import { Face, HER_WINDOWS, P, type WKit } from './whitlock-kit';
import { LindenCars, type LindenKind } from './whitlock-cars';
import { dinerCards } from './whitlock-diner';
import { mergeStatic } from '../static-batch';

/**
 * Linden Avenue (map 3): the wet road with its crown and granite kerbs, the flagged pavements and the cross streets at
 * either end (so the avenue turns a corner instead of stopping), the lindens, the bus stop, a hydrant, a bench, the
 * parked cars and the patrol car, the cordon; the fronts of the north side (the corner house, the Whitlock, the Linden
 * Arms, the Mercantile, the end house) and of the far side. World coordinates.
 */

const X = wx;
/** Which street zone a thing at local x goes in. */
const zoneOf = (w: WKit, lx: number): THREE.Group => (lx < 34 ? w.zones.streetW : w.zones.streetE);

export interface Street {
  /** The patrol car's roof lamp: its own material (pulsed), and the turning reflector inside it. */
  /** The patrol car's lamp; and every part of the car that is not merged (hidden together: Whitlock.setPolice). */
  beacon: { mat: THREE.MeshBasicMaterial; spin: THREE.Object3D; parts: THREE.Object3D[] };
  /** The parked cars and the patrol car's body (whitlock-cars.ts): baked in when their GLB loads (Whitlock.kitReady). */
  cars: LindenCars;
  /**
   * The police barriers across the avenue's two ends (2026-12-21), batched in a group of their own: shown only while
   * the camera is down on the avenue (from the landings and her rooms, where the views' budget is spent, they go).
   */
  ends: THREE.Group;
}

export function buildStreet(w: WKit): Street {
  const cars = new LindenCars(w);
  const endBarriers = new THREE.Group();
  endBarriers.name = 'whitlock-avenue-ends';
  w.zones.streetE.add(endBarriers);
  w.keep.push(endBarriers);
  ground(w);
  northFronts(w);
  farFronts(w);
  ends(w);
  for (const s of WHITLOCK_SOLIDS) {
    switch (s.kind) {
      case 'tree':
        linden(w, s);
        break;
      case 'car':
        parkedCar(w, cars, s);
        break;
      case 'busStop':
        busStop(w, s);
        break;
      case 'hydrant':
        hydrant(w, s);
        break;
      case 'bench':
        bench(w, s);
        break;
      case 'fence':
        if (s.tag === 'sawhorse') sawhorse(w, s, s.x0 < 0 || s.x0 > 80 ? endBarriers : undefined);
        break;
      default:
        break;
    }
  }
  mergeStatic(endBarriers, { bag: w.bag });
  cordonTape(w);
  const beacon = policeCar(w, cars, WHITLOCK_SOLIDS.find((s) => s.kind === 'policeCar') as WhitlockSolid);
  streetBits(w);
  return { beacon, cars, ends: endBarriers };
}

// ---------------------------------------------------------------- the ground

function ground(w: WKit): void {
  const shell = w.zones.shell;
  // The avenue: crowned (6 cm), Delancey's wet asphalt; the cross streets at either end the same, along z.
  road(w, shell, X(-3), X(91), -4, 4, false);
  road(w, shell, X(-12), X(-3), -46, 46, true);
  road(w, shell, X(91), X(100), -46, 46, true);
  // Pavements (one mesh: walkable), granite kerbs.
  const walks: [number, number, number, number][] = [
    [X(-3), X(91), -6, -4.25],
    [X(-3), X(91), 4.25, 6],
    [X(-3), X(-1), -46, -6],
    [X(-3), X(-1), 6, 46],
    [X(89), X(91), -46, -6],
    [X(89), X(91), 6, 46],
    [X(-14), X(-12.25), -46, 46],
    [X(100.25), X(102), -46, 46],
  ];
  const walk = floors(w, shell, w.m.slabs, 0xb8b4ac, walks, 0.12, 4);
  w.ground.push(walk);
  w.keep.push(walk);
  const kerb = (x0: number, x1: number, z0: number, z1: number): void => {
    w.tbox(shell, w.m.stone, P.granite, x1 - x0, 0.16, z1 - z0, 2, (x0 + x1) / 2, 0.04, (z0 + z1) / 2);
  };
  kerb(X(-3.25), X(91.25), -4.25, -4.0);
  kerb(X(-3.25), X(91.25), 4.0, 4.25);
  for (const [x, z0, z1] of [
    [-3.125, -46, -4.25],
    [-3.125, 4.25, 46],
    [91.125, -46, -4.25],
    [91.125, 4.25, 46],
    [-12.125, -46, 46],
    [100.125, -46, 46],
  ] as const)
    kerb(X(x) - 0.125, X(x) + 0.125, z0, z1);
  // Gutters: a dark wet strip along each kerb, puddles in them and on the road's low places.
  for (const z of [-3.92, 3.92]) w.add(shell, 'metal', 'box', 0x0c0d0f, X(44), 0.004, z, 94, 0.004, 0.18);
  for (const [x, z, l, ww] of [
    [6, -3.6, 2.6, 0.6],
    [19, 3.55, 1.8, 0.55],
    [31, -3.5, 3.4, 0.8],
    [44, 3.6, 2.2, 0.6],
    [51, -1.0, 1.6, 0.9],
    [63, -3.6, 2.8, 0.7],
    [74, 3.5, 3.0, 0.7],
    [84, -3.55, 1.6, 0.5],
    [24, 1.2, 1.2, 0.7],
    [40, -1.4, 2.0, 1.1],
  ] as const)
    w.puddle(X(x), 0.012, z, l, ww, 0.05);
  for (const [x, z, l] of [
    [10, -5.0, 1.2],
    [37, 5.2, 0.9],
    [66, -5.1, 1.0],
    [80, 4.9, 1.3],
  ] as const)
    w.puddle(X(x), 0.13, z, l, 0.5, 0.2);
  // Manhole covers, a drain grate at each kerb.
  for (const [x, z] of [
    [16, 0.8],
    [58, -0.6],
  ] as const) {
    w.add(shell, 'metal', 'cyl20', 0x1a1b1c, X(x), 0.035, z, 0.8, 0.04, 0.8);
  }
  for (const [x, z] of [
    [21, -3.78],
    [49, 3.78],
    [70, -3.78],
  ] as const)
    w.add(shell, 'metal', 'box', 0x0a0a0b, X(x), 0.012, z, 0.8, 0.012, 0.36);
}

/** A crowned road plane in Delancey's wet surface (its texture's width over the road's), along x or z. */
function road(w: WKit, p: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, alongZ: boolean): void {
  const len = alongZ ? z1 - z0 : x1 - x0;
  const wid = alongZ ? x1 - x0 : z1 - z0;
  const g = new THREE.PlaneGeometry(len, wid, 1, 6);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * len) / 20);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getZ(i) / (wid / 2);
    pos.setY(i, 0.06 * (1 - t * t));
  }
  if (alongZ) g.rotateY(Math.PI / 2);
  g.translate((x0 + x1) / 2, alongZ ? 0.001 : 0.003, (z0 + z1) / 2);
  g.computeVertexNormals();
  const m = new THREE.Mesh(w.bag.track(g), w.wet);
  m.receiveShadow = true;
  p.add(m);
  if (!alongZ) {
    w.ground.push(m);
    w.keep.push(m);
  }
}

/** Several level rects in one mesh (one draw), tinted. */
export function floors(w: WKit, p: THREE.Object3D, mat: THREE.Material, colour: number, rects: readonly (readonly [number, number, number, number])[], y: number, tile: number): THREE.Mesh {
  const parts = rects.map(([x0, x1, z0, z1]) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, -pos.getZ(i) / tile);
    return tint(g, colour);
  });
  const g = mergeGeometries(parts) ?? new THREE.BufferGeometry();
  for (const q of parts) q.dispose();
  const m = new THREE.Mesh(w.bag.track(g), mat);
  m.receiveShadow = true;
  p.add(m);
  return m;
}

// ---------------------------------------------------------------- the north side

const ROW_ROOMS = ['parlour', 'kitchen', 'bedroom', 'hall', 'parlour'] as const;

function northFronts(w: WKit): void {
  const W = w.zones.streetW;
  const E = w.zones.streetE;
  // The corner house: brown brick, two shops (the pharmacy on the corner, the tailor), its own door between.
  const corner: FrontSpec = {
    dir: '+z',
    a0: X(-1),
    a1: X(26),
    c: -6,
    top: 13,
    brick: 0x7e5444,
    stone: 0xc4baa6,
    groundH: 3.6,
    shops: [
      { a0: X(-0.4), a1: X(8.6), sign: 'pharmacy', room: 'pharmacy', bright: 0.55, door: 'left', awning: 'awning', letters: 'pharmacy' },
      { a0: X(13.2), a1: X(22.6), sign: 'tailor', room: 'store', bright: 0.12, door: 'right', awning: 'awningGreen', letters: 'tailor' },
    ],
    doors: [{ a: X(10.9), w: 1.1, h: 2.5 }],
    groundWins: [{ a: X(24.6), y: 1.0, w: 0.9, h: 1.6 }],
    sills: [4.5, 7.4, 10.2],
    bays: Array.from({ length: 9 }, (_, i) => X(1.2 + i * 2.95)),
    win: [1.05, 1.6],
    panes: 2,
    lintel1: 'hood',
    cornice: 12.3,
    coping: 0.35,
    lit: 0.35,
    rooms: ROW_ROOMS,
  };
  const cf = front(w, W, corner);
  drainpipe(w, cf, cf.u(X(25.7)), 12.6);
  // Its side on the cross street (and the pharmacy's side window), and its side on the alley's mouth (blank, a ghost sign).
  const cs = front(w, W, { ...corner, dir: '-x', a0: -20, a1: -6, c: X(-1), shops: [], doors: [], groundWins: [{ a: -8.2, y: 0.6, w: 1.6, h: 2.0 }], bays: [-18, -15.2, -12.4, -9.6] });
  drainpipe(w, cs, cs.u(-19.6), 12.6);
  const ce = new Face(w, w.zones.alleyW, '+x', -20, -6, X(26));
  ce.window(-16.5, 4.8, 0.7, 1.1, { room: 'hall', bright: 0.07, lintel: 'none' });
  ce.window(-16.5, 7.7, 0.7, 1.1, { room: 'hall', bright: 0.9, curtain: 0xb89a70, lintel: 'none' });
  ce.wall(w.m.brick, 0x6e4a3c, 0, 13);
  w.sign(ce.g, 'ghost', 6.5, 2.4, ce.u(-10.6), 9.4, 0.015, 0, 0, false, 0xb0a8a0);
  w.tbox(ce.g, w.m.stone, 0xc4baa6, ce.len + 0.06, 0.08, 0.41, 2, ce.len / 2, 13.04, -0.15);

  whitlockFront(w);

  // The Linden Arms: buff brick, a residential hotel; its canopy over the pavement, its lit lobby.
  const la = front(w, E, {
    dir: '+z',
    a0: X(50.5),
    a1: X(64),
    c: -6,
    top: 13.2,
    brick: 0xb49c7c,
    stone: 0xd0c6b2,
    groundH: 3.0,
    doors: [{ a: X(57.25), w: 1.7, h: 2.5, double: true, depth: 1.1, colour: 0x3a2414 }],
    groundWins: [
      { a: X(52.2), y: 0.8, w: 1.4, h: 1.7 },
      { a: X(54.6), y: 0.8, w: 1.4, h: 1.7 },
      { a: X(59.9), y: 0.8, w: 1.4, h: 1.7 },
      { a: X(62.3), y: 0.8, w: 1.4, h: 1.7 },
    ],
    sills: [3.8, 6.9, 9.9],
    bays: [X(52.2), X(55.4), X(59.1), X(62.3)],
    win: [1.1, 1.5],
    panes: 1,
    sash: 0x2c3a30,
    lintel: 'key',
    lintel1: 'hood',
    cornice: 12.0,
    coping: 0.35,
    lit: 0.45,
  });
  {
    const u = la.u(X(57.25));
    w.box(la.g, 0x1d3a2c, u, 2.95, 0.95, 3.0, 0.22, 1.9);
    w.sign(la.g, 'lindenArms', 2.9, 0.2, u, 2.95, 1.905, 0, 0, true);
    for (const s of [-1, 1]) w.strut(la.g, 'metal', P.iron, [u + s * 1.4, 3.05, 1.85], [u + s * 1.4, 4.1, 0.02], 0.03);
    w.add(la.g, 'glow', 'ball', 0xfff0c8, u, 2.8, 0.9, 0.22, 0.12, 0.22, {}, 1.3);
    drainpipe(w, la, la.u(X(50.75)), 12.9);
  }

  // The Mercantile: a dry-goods store under three floors of offices (Chicago windows: a wide light between two narrow).
  const mf = front(w, E, {
    dir: '+z',
    a0: X(64),
    a1: X(80),
    c: -6,
    top: 16.4,
    brick: 0x8a4434,
    stone: 0xc8bea8,
    stoneGround: true,
    groundH: 4.2,
    shops: [
      { a0: X(64.6), a1: X(70.6), sign: 'mercantile', room: 'store', bright: 0.14, door: 'right', frame: 0x141414, letters: 'mercantile' },
      { a0: X(73.4), a1: X(79.4), sign: 'hardware', room: 'store', bright: 0.1, door: 'left', frame: 0x141414, letters: 'hardware' },
    ],
    doors: [{ a: X(72), w: 1.9, h: 2.9, double: true, depth: 1.2, colour: 0x141414 }],
    sills: [],
    bays: [],
    win: [1, 1],
    cornice: 15.0,
    coping: 0.35,
    upperWall: false,
  });
  for (const y of [5.0, 8.8, 12.6]) {
    for (const bx of [66, 70, 74, 78]) {
      const lit = w.k.rnd() < 0.18;
      const blinds = w.k.rnd() < 0.5 ? 2 : 1;
      mf.window(X(bx), y, 1.4, 2.0, { room: 'hall', bright: lit ? 0.9 : 0.06, blinds: lit ? blinds : undefined, lintel: 'none', stone: 0xc8bea8 });
      for (const s of [-1, 1]) mf.window(X(bx + s * 1.13), y, 0.62, 2.0, { room: 'hall', bright: lit ? 0.85 : 0.06, lintel: 'none', sill: false, stone: 0xc8bea8 });
      w.tbox(mf.g, w.m.stone, 0xc8bea8, 3.1, 0.3, 0.08, 2, mf.u(X(bx)), y + 2.2, 0.04);
    }
  }
  mf.wall(w.m.brick, 0x8a4434, 4.2, 16.4);
  // Piers between the bays, the name in the frieze.
  for (const px of [64.3, 68, 72, 76, 79.7]) w.tbox(mf.g, w.m.stone, 0xc8bea8, 0.4, 10.6, 0.1, 2, mf.u(X(px)), 4.2 + 5.3, 0.05);

  // The end house: red brick, a barber's, three floors over it.
  const ef = front(w, E, {
    dir: '+z',
    a0: X(80),
    a1: X(89),
    c: -6,
    top: 11,
    brick: 0x9a4c3a,
    groundH: 3.2,
    shops: [{ a0: X(80.5), a1: X(86.4), sign: 'barber', room: 'parlour', bright: 0.3, door: 'right', awning: 'awning', letters: 'barber' }],
    lintel: 'key',
    doors: [{ a: X(87.8), w: 1.0, h: 2.4, depth: 0.6 }],
    sills: [4.2, 7.2],
    bays: [X(82), X(84.5), X(87)],
    win: [1.0, 1.5],
    cornice: 9.9,
    coping: 0.35,
    lit: 0.3,
  });
  barberPole(w, ef.g, ef.u(X(80.35)), 0.25);
  front(w, E, {
    dir: '+x',
    a0: -20,
    a1: -6,
    c: X(89),
    top: 11,
    brick: 0x9a4c3a,
    groundH: 3.2,
    sills: [4.2, 7.2],
    bays: [-17.5, -14.5, -11.5, -8.5],
    win: [1.0, 1.5],
    groundWins: [{ a: -11, y: 1.0, w: 1.0, h: 1.4 }],
    cornice: 9.9,
    coping: 0.35,
    lit: 0.3,
  });

  // The boarded slot between the Whitlock and the Linden Arms (a hand's width, boarded at the front).
  for (let i = 0; i < 3; i++) w.tbox(E, w.m.wood, 0x5a4a3a, 0.17, 3.0, 0.04, 4, X(50.08 + i * 0.17), 1.5, -6.04);
  w.iron(E, X(50.25), 2.2, -6.08, 0.5, 0.06, 0.03);
  w.sign(E, 'poster2', 0.42, 0.62, X(50.25), 1.6, -6.075, 0, 0);
  // Over the boards the slot is bricked up flush with the fronts (and at the back, on the alley), to the Linden Arms's
  // roof, where the planks close it: nothing is seen through between the two houses.
  // (to the Linden Arms's parapet, 13.2: its front's top)
  w.quad(E, w.m.brick, 0x5a3a30, 0.52, 13.2 - 2.95, X(50.25), (13.2 + 2.95) / 2, -6.0, 0, 0, 4);
  w.tbox(E, w.m.stone, 0xc8bea8, 0.52, 0.2, 0.12, 2, X(50.25), 3.5, -5.94);
  w.quad(w.zones.alleyE, w.m.brick, 0x4a3028, 0.52, ROOF2, X(50.25), ROOF2 / 2, -20.0, Math.PI, 0, 4);
  drainpipe(w, new Face(w, E, '+z', X(50), X(50.5), -6), 0.25, ROOF2 - 0.3, 0.1);
  // Behind every front, a dark lining 1.75 m in: whatever a seam between pieces might let through, it shows the
  // inside of a house, not the sky.
  for (const [x0, x1, top, zone] of [
    [-1, 26, 13, W],
    [30, 50, HER_FLOOR - 0.1, E],
    [50.5, 64, ROOF2, E],
    [64, 80, ROOF3, E],
    [80, 89, 11, E],
  ] as const)
    w.quad(zone, w.m.paint, 0x0e0c0a, x1 - x0, top, (X(x0) + X(x1)) / 2, top / 2, -7.75);
}

/**
 * The Whitlock's own front (x 30..50): a rusticated stone ground floor with the entrance in a deep stone surround, the
 * name cut over the doors; four storeys of brick with stone sills and keyed lintels; a rich cornice and the parapet.
 * Her top floor's windows are real openings (her living room is behind them).
 */
function whitlockFront(w: WKit): void {
  const E = w.zones.streetE;
  const f = new Face(w, E, '+z', X(30), X(50), -6);
  const stone = 0xcfc6b4;
  const brick = 0x8e4a3a;
  const her = HER_WINDOWS.front;
  const bays = her.bays;
  const rnd = w.k.rnd;
  // Floors 2 and 3 (fake rooms), hers (real: inner sashes, the room behind is hers).
  for (const [fi, y] of [3.5, 7].entries()) {
    bays.forEach((b, i) => {
      const lit = (fi === 0 && i === 4) || (fi === 1 && i === 1) || rnd() < 0.15;
      f.window(X(b), y + 0.8, 1.1, 1.75, {
        room: (['parlour', 'bedroom', 'kitchen', 'hall'] as const)[(i + fi) % 4],
        bright: lit ? 1.0 : 0.06,
        curtain: lit && i % 2 ? 0xc8a070 : undefined,
        panes: 2,
        lintel: fi === 0 ? 'hood' : 'key',
        stone,
      });
    });
  }
  bays.forEach((b, i) => {
    f.window(X(b), her.y, her.w, her.h, { room: 'hers', bright: i >= 4 ? 1.05 : 0.55, panes: 2, lintel: 'key', stone, depth: 0.3, inner: true });
  });
  // The ground floor: four windows, the entrance between them.
  for (const b of [31.9, 34.3, 45.7, 48.1]) f.window(X(b), 1.0, 1.1, 1.7, { room: 'parlour', bright: 0.06, panes: 2, lintel: 'key', stone, reveal: P.revealStone });
  const door = { u0: f.u(X(38.8)), u1: f.u(X(41.2)), y0: 0.02, y1: 3.0 };
  f.holes.push(door);
  f.wall(w.m.stone, stone, 0, 3.5, 4);
  f.wall(w.m.brick, brick, 3.5, 14.9, 4);
  // The entrance: a stone recess 1.2 m deep, three steps up inside it, the double doors and their transom.
  const D = 1.2;
  const du = f.u(X(40));
  w.quad(f.g, w.m.stone, stone, D, 3.0, door.u0, 1.5, -D / 2, Math.PI / 2, 0, 2);
  w.quad(f.g, w.m.stone, stone, D, 3.0, door.u1, 1.5, -D / 2, -Math.PI / 2, 0, 2);
  w.quad(f.g, w.m.stone, stone, 2.4, D, du, 3.0, -D / 2, 0, Math.PI / 2, 2);
  for (let i = 0; i < 3; i++) w.tbox(f.g, w.m.stone, P.granite, 2.4, 0.15 * (i + 1), 0.34, 2, du, 0.075 * (i + 1), -0.17 - i * 0.34);
  w.tbox(f.g, w.m.stone, P.granite, 2.4, 0.45, D - 1.02, 2, du, 0.225, -1.02 - (D - 1.02) / 2);
  const leafH = 2.15;
  // The back of the recess (closed round the leaves), the kit's panelled leaves, glazed onto the dark hall.
  w.quad(f.g, w.m.stone, stone, 2.42, 3.02, du, 1.5, -D - 0.004, 0, 0, 2);
  for (const s of [-1, 1]) {
    const lu = du + s * 0.6;
    w.piece(f.g, 'door_leaf', lu, 0.45, -D + 0.004, 1.18, leafH, 1, { paint: 0x2a1a10 });
    w.fakeRoom(f.g, lu, 0.45 + leafH * 0.71, -D + 0.02, 0.86, leafH * 0.38, { room: 'hall', bright: 0.12 });
    w.add(f.g, 'metal', 'ball', 0x9a8450, du + s * 0.08, 1.45, -D + 0.1, 0.06, 0.06, 0.06);
  }
  w.box(f.g, 0x2a1a10, du, 0.45 + leafH + 0.03, -D + 0.04, 2.4, 0.06, 0.08);
  w.letter(f.g, 'whitlock', 1.1, du, 2.8, -D + 0.03);
  w.fakeRoom(f.g, du, 2.8, -D + 0.02, 2.3, 0.3, { room: 'hall', bright: 0.3 });
  w.add(f.g, 'glow', 'ball', 0x4a3a2a, du, 2.85, -D / 2, 0.26, 0.26, 0.26, {}, 1);
  // The police notice on the left leaf; the surround, the name over it, a pair of pilasters, the string course.
  w.sign(f.g, 'papers', 0.3, 0.4, du - 0.47, 1.65, -D + 0.071, 0, 0);
  w.tbox(f.g, w.m.stone, stone, 3.2, 0.5, 0.14, 2, du, 3.15, 0.07);
  w.sign(f.g, 'whitlock', 2.6, 0.44, du, 3.15, 0.142, 0, 0);
  for (const s of [-1, 1]) {
    w.tbox(f.g, w.m.stone, stone, 0.38, 3.0, 0.16, 2, du + s * 1.42, 1.5, 0.08);
    w.tbox(f.g, w.m.stone, stone, 0.5, 0.2, 0.22, 2, du + s * 1.42, 3.0, 0.11);
    // Carriage lamps either side (dark: the police turned them off), on brackets.
    w.iron(f.g, du + s * 1.42, 2.4, 0.22, 0.05, 0.05, 0.3);
    w.add(f.g, 'metal', 'cyl6', P.iron, du + s * 1.42, 2.3, 0.4, 0.2, 0.36, 0.2);
    w.add(f.g, 'metal', 'box', P.glass, du + s * 1.42, 2.3, 0.4, 0.17, 0.28, 0.17);
  }
  w.tbox(f.g, w.m.stone, stone, 20.04, 0.24, 0.14, 2, 10, 3.5, 0.07);
  w.tbox(f.g, w.m.stone, stone, 20.04, 0.14, 0.08, 2, 10, 10.42, 0.04);
  w.tbox(f.g, w.m.stone, P.granite, 20.02, 0.36, 0.06, 2, 10, 0.18, 0.03);
  // Quoins up both corners, a cornice with brackets, the parapet's coping.
  for (let i = 0; i < 16; i++) for (const u of [0.25, 19.75]) w.tbox(f.g, w.m.stone, stone, i % 2 ? 0.36 : 0.5, 0.28, 0.05, 2, u, 3.84 + i * 0.6, 0.025);
  cornice(w, f, 13.6, stone, true);
  w.tbox(f.g, w.m.stone, stone, 20.06, 0.1, 0.42, 2, 10, 14.95, -0.15);
  drainpipe(w, f, 0.06, 14.4);
  // The bell plate in the recess; a boot scraper; a milk bottle left on the top step.
  w.add(f.g, 'metal', 'box', 0x9a8450, door.u1 - 0.01, 1.45, -0.5, 0.02, 0.22, 0.12);
  w.add(f.g, 'metal', 'box', P.iron, du + 1.0, 0.2, -0.2, 0.3, 0.1, 0.04);
  w.add(f.g, 'paint', 'cyl', 0xb8b8b0, du - 0.9, 0.57, -0.75, 0.08, 0.24, 0.08);
}

// ---------------------------------------------------------------- the far side

function farFronts(w: WKit): void {
  const house = (lx0: number, lx1: number, top: number, brick: number, extra: Partial<FrontSpec>): void => {
    const zone = zoneOf(w, (lx0 + lx1) / 2);
    const n = Math.max(2, Math.round((lx1 - lx0) / 2.9));
    const step = (lx1 - lx0) / n;
    const sills = sillsFor(top);
    front(w, zone, {
      dir: '-z',
      a0: X(lx0),
      a1: X(lx1),
      c: 6,
      top,
      brick,
      groundH: 3.4,
      sills,
      bays: Array.from({ length: n }, (_, i) => X(lx0 + step * (i + 0.5))),
      win: [1.0, 1.5],
      panes: 2,
      cornice: top - 0.85,
      coping: 0.35,
      lit: 0.3,
      ...extra,
    });
  };
  // A: a bakery and a hardware store (closed), B: a house and the florist, C: a house and the diner (lit, late),
  // D: two houses with their stoops recessed.
  // The bakery's window is dressed, and the diner is gone into (whitlock-diner.ts, 2026-12-21).
  house(-1, 10, 13, 0x7a4a3a, { lintel: 'arch', shops: [{ a0: X(0), a1: X(8.4), sign: 'bakery', room: 'store', bright: 0.5, door: 'right', awning: 'awningGreen', letters: 'bakery', display: true }], doors: [{ a: X(9.2), w: 1.0, h: 2.5 }] });
  house(10, 22, 13, 0x9a8466, { stone: 0xd0c4ae, lintel: 'key', lintel1: 'hood', doors: [{ a: X(16), w: 1.4, h: 2.6, double: true, depth: 1.0 }], groundWins: [11.6, 13.8, 18.2, 20.4].map((a) => ({ a: X(a), y: 1.0, w: 1.0, h: 1.6 })) });
  house(22, 33, 11, 0x6a4034, { lintel: 'arch', doors: [{ a: X(27.5), w: 1.2, h: 2.5, depth: 1.0 }], groundWins: [23.4, 25.4, 29.6, 31.6].map((a) => ({ a: X(a), y: 1.0, w: 1.0, h: 1.6 })) });
  house(33, 44, 11, 0x8a5a44, { shops: [{ a0: X(34), a1: X(42.6), sign: 'florist', room: 'store', bright: 0.1, door: 'left', awning: 'awning', letters: 'florist' }] });
  house(44, 55, 14, 0xa89070, { stone: 0xd8ccb4, lintel: 'key', lintel1: 'hood', doors: [{ a: X(49.5), w: 1.5, h: 2.7, double: true, depth: 1.1 }], groundWins: [45.4, 47.4, 51.6, 53.6].map((a) => ({ a: X(a), y: 1.0, w: 1.0, h: 1.6 })) });
  house(55, 66, 14, 0x7a3a30, { lintel: 'arch', shops: [{ a0: X(56), a1: X(65), sign: 'diner', room: 'diner', bright: 1.15, door: 'right', lit: true, frame: 0x6a1a14, letters: 'diner', inside: dinerCards(w) }] });
  house(66, 78, 12, 0x6e5244, { lintel: 'arch', doors: [{ a: X(72), w: 1.2, h: 2.5, depth: 1.0 }], groundWins: [67.5, 69.7, 74.3, 76.5].map((a) => ({ a: X(a), y: 1.0, w: 1.0, h: 1.6 })) });
  house(78, 89, 12, 0x946a52, { doors: [{ a: X(83.5), w: 1.2, h: 2.5, depth: 1.0 }], groundWins: [79.4, 81.4, 85.6, 87.6].map((a) => ({ a: X(a), y: 1.0, w: 1.0, h: 1.6 })) });
  // The ends' sides on the cross streets.
  const side = (dir: '-x' | '+x', c: number, top: number, brick: number, zone: THREE.Group): void => {
    front(w, zone, { dir, a0: 6, a1: 18, c, top, brick, groundH: 3.4, sills: sillsFor(top), bays: [8.5, 11.5, 14.5], win: [1.0, 1.5], cornice: top - 0.85, coping: 0.35, groundWins: [{ a: 12, y: 1.0, w: 1.0, h: 1.6 }] });
  };
  side('-x', X(-1), 13, 0x7a4a3a, w.zones.streetW);
  side('+x', X(89), 12, 0x946a52, w.zones.streetE);
  // Their dark lining, 1.75 m in (as the north row's); not behind the diner, whose room is there.
  for (const [x0, x1, top] of [
    [-1, 22, 13],
    [22, 44, 11],
    [44, 55, 14],
    [66, 89, 12],
  ] as const)
    w.quad(zoneOf(w, (x0 + x1) / 2), w.m.paint, 0x0e0c0a, x1 - x0, top - 0.3, (X(x0) + X(x1)) / 2, (top - 0.3) / 2, 7.75, Math.PI);
}

/** Upper floors' sills (2.9 m apart) that fit under a cornice at top − 0.85 with 1.5 m windows. */
function sillsFor(top: number): number[] {
  const out: number[] = [];
  for (let y = 4.2; y + 1.75 < top - 1.15; y += 2.9) out.push(y);
  return out;
}

// ---------------------------------------------------------------- the ends (the cross streets)

function ends(w: WKit): void {
  const shell = w.zones.beyond;
  const block = (x0: number, x1: number, z0: number, z1: number, h: number, colour: number): void => {
    // Its ground floor stands back from the street: the recesses of the fronts seen from the avenue (whitlock-ends.ts) go in.
    const back = x0 < X(0) ? -1 : 1;
    w.tbox(shell, w.m.farFront, colour, x1 - x0, h - 3.4, z1 - z0, 8, (x0 + x1) / 2, (h + 3.4) / 2, (z0 + z1) / 2, { shadow: false });
    w.tbox(shell, w.m.farFront, colour, x1 - x0 - 1.75, 3.4, z1 - z0, 8, (x0 + x1 + back * 1.75) / 2, 1.7, (z0 + z1) / 2, { shadow: false });
    w.tbox(shell, w.m.roof, 0x4a4846, x1 - x0, 0.05, z1 - z0, 4, (x0 + x1) / 2, h + 0.03, (z0 + z1) / 2);
    w.tbox(shell, w.m.stone, 0x8a8478, x1 - x0 + 0.3, 0.3, z1 - z0 + 0.3, 2, (x0 + x1) / 2, h - 0.2, (z0 + z1) / 2);
  };
  // Across the west cross street: a row of fronts facing east; across the east one, one facing west.
  block(X(-30), X(-14), -46, -18, 12, 0x9a7a66);
  block(X(-30), X(-14), -18, 8, 14, 0x8a6a5a);
  block(X(-30), X(-14), 8, 46, 11, 0xa08a70);
  block(X(102), X(120), -46, -12, 13, 0x8a6a5a);
  block(X(102), X(120), -12, 20, 11, 0x9a8470);
  block(X(102), X(120), 20, 46, 12, 0x8a7060);
  // Up the cross streets they run on into the city (2026-12-21: their ends were closed by fronts; the user, from the
  // avenue, "the road is blocked with buildings"): the city's own streets carry on from z ±46 (whitlock-city-streets.ts,
  // which faces the step down from these pavements to its own).
  // The yards' walls on the cross streets (between the corner house and the back row), the back row's ends.
  for (const x of [-1.15, 89.15]) {
    w.tbox(w.zones.shell, w.m.brick, 0x6a4a3c, 0.3, 3.0, 5, 4, X(x), 1.5, -22.5);
    w.tbox(w.zones.shell, w.m.stone, 0xa49a88, 0.42, 0.1, 5.1, 2, X(x), 3.05, -22.5);
  }
  for (const [x, dir] of [
    [-1, '-x'],
    [89, '+x'],
  ] as const) {
    front(w, w.zones.shell, { dir, a0: -38, a1: -25, c: X(x), top: 12, brick: 0x6e4c40, groundH: 3.2, sills: [4.0, 7.0], bays: [-35, -31.5, -28], win: [1.0, 1.5], plain: true, lit: 0.25 });
  }
  // Street name signs on the corners, a lamp-less post for them.
  for (const [x, z, ry] of [
    [-2.6, -5.6, 0],
    [90.6, 5.6, Math.PI],
  ] as const) {
    w.add(w.zones.shell, 'metal', 'cyl6', P.iron, X(x), 1.4, z, 0.07, 2.8, 0.07);
    w.sign(w.zones.shell, 'streetSign', 1.1, 0.22, X(x), 2.7, z, ry, 0);
    w.sign(w.zones.shell, 'streetSign', 1.1, 0.22, X(x), 2.7, z, ry + Math.PI, 0);
  }
}

// ---------------------------------------------------------------- trees

/** A linden: the trunk (its solid), a few limbs, the canopy as crossed clumps of leaves, the iron grate at its foot. */
function linden(w: WKit, s: WhitlockSolid): void {
  const lx = (s.x0 + s.x1) / 2;
  const zone = zoneOf(w, lx);
  const x = X(lx);
  const z = (s.z0 + s.z1) / 2;
  const toRoad = z < 0 ? 1 : -1;
  const bark = 0x2e2620;
  w.add(zone, 'paint', 'cyl', bark, x, 1.9, z, 0.32, 3.8, 0.32, { shadow: true });
  w.add(zone, 'paint', 'cyl', bark, x, 0.25, z, 0.42, 0.5, 0.42);
  const rnd = w.k.rnd;
  const heads: [number, number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rnd();
    const r = 1.0 + rnd() * 0.5;
    const hx = x + Math.cos(a) * r;
    const hz = z + toRoad * 0.6 + Math.sin(a) * r * 0.7;
    const hy = 4.6 + rnd() * 0.9;
    heads.push([hx, hy, hz]);
    w.strut(zone, 'paint', bark, [x, 3.2, z], [hx, hy, hz], 0.12, 0.12, 'rod');
  }
  // The canopy: clumps of leaves, each three crossed planes; none past the facade's line.
  const cy = 5.6;
  for (let i = 0; i < 8; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 1.6;
    const px = x + Math.cos(a) * r * 1.2;
    let pz = z + toRoad * 0.8 + Math.sin(a) * r;
    if (z < 0) pz = Math.max(pz, -4.9);
    else pz = Math.min(pz, 4.9);
    const py = cy + (rnd() - 0.4) * 1.6;
    const size = 1.7 + rnd() * 0.9;
    const turn = rnd() * Math.PI;
    for (let k = 0; k < 3; k++) {
      const m = w.quad(zone, w.m.leaves, 0xffffff, size, size * 0.85, px, py, pz, turn + (k * Math.PI) / 3, k === 2 ? -Math.PI / 2 + 0.3 : 0.15);
      m.castShadow = true;
    }
  }
  // The grate (iron, flush) and a planter's kerb round it.
  const gz = z;
  w.add(zone, 'metal', 'box', P.iron, x, 0.125, gz, 1.0, 0.012, 1.0);
  w.add(zone, 'paint', 'cyl', 0x1a1612, x, 0.128, gz, 0.5, 0.012, 0.5);
}

// ---------------------------------------------------------------- cars

/** Which of the 1940s fleet stands on each parked car's solid (whitlock-cars.ts), by its tag. */
const PARKED: Record<string, LindenKind> = { sedan: 'sedan40', coupe: 'coupe40', van: 'van40' };

/**
 * A parked car (a model of the 1940s fleet), parked as traffic runs: facing east on the south side, west on the north;
 * a wet patch under it. All of them in one mesh, in the east zone (one draw): the west one, at x 12, cannot be seen
 * from the alley, the only place the east zone hides from.
 */
function parkedCar(w: WKit, cars: LindenCars, s: WhitlockSolid): void {
  const lx = (s.x0 + s.x1) / 2;
  const facing = (s.z0 + s.z1) / 2 > 0 ? 1 : -1;
  cars.park(w.zones.streetE, s, PARKED[s.tag ?? ''] ?? 'sedan40', facing);
  w.puddle(X(lx) + 0.4, 0.011, (s.z0 + s.z1) / 2, 2.6, 1.0, 0);
}

/**
 * The patrol car: the fleet's prowl car (black, white doors, POLICE, the spotlight, the red lamp and siren on the roof),
 * in a group of its own (Whitlock.setPolice hides it, all of it). Over its painted lamp the beacon: a glowing dome and
 * the reflector's two flares in one additive mesh that turns, its material pulsed in update(). Parked facing west on
 * the north kerb. Two draws, the car and the beacon.
 */
function policeCar(w: WKit, cars: LindenCars, s: WhitlockSolid): Street['beacon'] {
  const zone = zoneOf(w, (s.x0 + s.x1) / 2);
  const g = cars.own(zone, s, 'police40', -1, 'whitlock-police-car');
  const mat = w.bag.track(
    new THREE.MeshBasicMaterial({ color: 0x5a0a06, map: w.k.t.glow, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const at = (x: number, z: number, turn: number, sx: number, sy: number, sz: number): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(sx, sy, sz));
  // The dome: every UV at the glow's bright centre, so it shines evenly; the flares out either side of it.
  const dome = w.k.geo('ball', 0xffffff).toNonIndexed().applyMatrix4(at(0, 0, 0, LAMP.d, LAMP.d * 0.9, LAMP.d));
  const uv = dome.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.5);
  const parts = [dome, ...[0, Math.PI].map((a) => w.k.geo('disc', 0xff2a10, 1.2).toNonIndexed().applyMatrix4(at(Math.cos(a) * 0.12, Math.sin(a) * 0.12, -a + Math.PI / 2, 0.9, 0.5, 1)))];
  const spin = new THREE.Mesh(w.bag.track(mergeGeometries(parts) ?? new THREE.BufferGeometry()), mat);
  for (const p of parts) p.dispose();
  spin.position.set(0, LAMP.y, LAMP.z);
  spin.name = 'whitlock-police-lamp';
  g.add(spin);
  w.keep.push(spin);
  w.puddle(X((s.x0 + s.x1) / 2), 0.011, (s.z0 + s.z1) / 2, 3.0, 1.1, 0);
  return { mat, spin, parts: [g] };
}

/** The prowl car's roof lamp in its model (car_police40, front at −z): its centre, and the dome's size over it. */
const LAMP = { y: 1.99, z: 0.2, d: 0.2 } as const;

// ---------------------------------------------------------------- the avenue's furniture

function busStop(w: WKit, s: WhitlockSolid): void {
  const zone = zoneOf(w, (s.x0 + s.x1) / 2);
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  const cx = (x0 + x1) / 2;
  const back = s.z1 - 0.05;
  const green = 0x1e3a2c;
  for (const x of [x0 + 0.06, x1 - 0.06]) {
    w.add(zone, 'metal', 'box', green, x, 1.25, back, 0.08, 2.5, 0.08);
    w.add(zone, 'metal', 'box', green, x, 1.25, s.z0 + 0.06, 0.07, 2.5, 0.07);
  }
  // Back panels of glass in a frame, the roof with its overhang over the pavement, the perch.
  w.add(zone, 'metal', 'box', P.glass, cx, 1.35, back, x1 - x0 - 0.14, 1.7, 0.02);
  for (const y of [0.45, 2.22]) w.add(zone, 'metal', 'box', green, cx, y, back, x1 - x0, 0.07, 0.06);
  w.add(zone, 'metal', 'box', green, cx, 2.55, (s.z0 + s.z1) / 2 - 0.2, x1 - x0 + 0.3, 0.08, 1.1);
  w.add(zone, 'metal', 'box', 0x2a3a30, cx, 2.62, (s.z0 + s.z1) / 2 - 0.2, x1 - x0 + 0.34, 0.05, 1.14);
  w.box(zone, 0x4a3a2a, cx, 0.62, back - 0.18, x1 - x0 - 0.3, 0.05, 0.24);
  // The timetable in its frame on the front post, facing the road; the pole and its sign at the kerb.
  const t = WHITLOCK_SPOTS.busStop;
  w.add(zone, 'metal', 'box', green, t.x, 1.55, s.z0 + 0.02, 0.5, 0.66, 0.04);
  w.sign(zone, 'timetable', 0.42, 0.56, t.x, 1.55, s.z0 - 0.002, Math.PI, 0);
  w.add(zone, 'metal', 'cyl6', P.iron, X(20.4), 1.3, 4.45, 0.06, 2.6, 0.06);
  w.sign(zone, 'busSign', 0.45, 0.45, X(20.4), 2.6, 4.42, Math.PI, 0);
  w.sign(zone, 'busSign', 0.45, 0.45, X(20.4), 2.6, 4.48, 0, 0);
  // A bin by it, a newspaper left on the perch.
  w.piece(zone, 'ashcan', X(23.9), 0.12, 5.55, 0.85, 0.95, 0.85, { ry: 0.6 });
  w.sign(zone, 'newspaper', 0.36, 0.24, cx - 0.4, 0.652, back - 0.18, 0.3, -Math.PI / 2);
  // The linden's planter by the bus stop (a rock pile lies in it).
  w.tbox(zone, w.m.stone, P.granite, 1.0, 0.26, 0.7, 2, X(17.6), 0.25, 4.85);
  w.box(zone, 0x1e1610, X(17.6), 0.385, 4.85, 0.86, 0.02, 0.56);
  w.add(zone, 'paint', 'cyl6', 0x2e2620, X(17.75), 0.9, 4.9, 0.05, 1.1, 0.05);
}

function hydrant(w: WKit, s: WhitlockSolid): void {
  const zone = zoneOf(w, (s.x0 + s.x1) / 2);
  const x = X((s.x0 + s.x1) / 2);
  const z = (s.z0 + s.z1) / 2;
  // The kit's hydrant on the pavement, its pumper nozzle to the road.
  w.piece(zone, 'hydrant', x, 0.12, z, 1, 1, 1, { ry: z < 0 ? 0 : Math.PI });
}

function bench(w: WKit, s: WhitlockSolid): void {
  const zone = zoneOf(w, (s.x0 + s.x1) / 2);
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  const cx = (x0 + x1) / 2;
  const z = (s.z0 + s.z1) / 2;
  for (const x of [x0 + 0.15, x1 - 0.15]) {
    w.iron(zone, x, 0.22, z - 0.12, 0.06, 0.44, 0.06);
    w.iron(zone, x, 0.22, z + 0.15, 0.06, 0.44, 0.06);
    w.iron(zone, x, 0.44, z, 0.06, 0.05, 0.42);
    w.strut(zone, 'metal', P.iron, [x, 0.44, z + 0.18], [x, 0.88, z + 0.26], 0.05);
  }
  for (let i = 0; i < 3; i++) w.tbox(zone, w.m.wood, 0x6a4a30, x1 - x0, 0.03, 0.1, 4, cx, 0.47, z - 0.15 + i * 0.12);
  for (let i = 0; i < 2; i++) w.tbox(zone, w.m.wood, 0x6a4a30, x1 - x0, 0.1, 0.03, 4, cx, 0.62 + i * 0.16, z + 0.22 + i * 0.03, { rx: -0.2 });
}

/** A police sawhorse: an A-frame each end, the striped top rail along its length (z). */
function sawhorse(w: WKit, s: WhitlockSolid, into?: THREE.Object3D): void {
  const zone = into ?? zoneOf(w, (s.x0 + s.x1) / 2);
  const x = X((s.x0 + s.x1) / 2);
  const z0 = s.z0 + 0.12;
  const z1 = s.z1 - 0.12;
  for (const z of [z0, z1]) {
    for (const sx of [-1, 1]) w.strut(zone, 'paint', 0xc8c0a8, [x + sx * 0.18, 0, z], [x, 0.92, z], 0.05, 0.08);
  }
  w.box(zone, 0xd8d0b8, x, 0.94, (z0 + z1) / 2, 0.05, 0.2, s.z1 - s.z0);
  // Striped and signed on the face he sees (the far end's barrier faces back west along the avenue).
  const f = s.x0 > 80 ? -1 : 1;
  // (Painted slanting on the rail and within it: they were turned boxes whose corners stood off it.)
  const n = Math.max(4, Math.round((s.z1 - s.z0 - 0.4) / 0.36));
  let slant: THREE.BufferGeometry | null = null;
  for (let i = 0; i < n; i++) {
    const q = w.quad(zone, w.m.paint, 0x141414, 0.16, 0.2, x + f * 0.0275, 0.94, s.z0 + 0.2 + ((s.z1 - s.z0 - 0.4) * i) / (n - 1), (f * Math.PI) / 2);
    slant ??= w.bag.track(q.geometry.clone().applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0.75, 0, 0, 0)));
    q.geometry = slant;
  }
  w.sign(zone, 'noParking', 0.56, 0.14, x + f * 0.028, 0.72, (z0 + z1) / 2, (f * Math.PI) / 2, 0);
}

/** The tape: from one sawhorse to the other in front of the steps, and a cross over the Whitlock's doors. */
function cordonTape(w: WKit): void {
  const zone = w.zones.streetE;
  tape(w, zone, [X(33.4), 0.95, -4.5], [X(46.6), 0.95, -4.5], 0.14);
  // From each sawhorse to the facade, closing the steps in.
  tape(w, zone, [X(33.4), 0.95, -5.86], [X(33.4), 0.9, -6.02], 0.01);
  // The doors: a cross of tape over the recess's mouth.
  tape(w, zone, [X(38.85), 2.4, -6.03], [X(41.15), 0.75, -6.03], 0.03);
  tape(w, zone, [X(41.15), 2.4, -6.03], [X(38.85), 0.75, -6.03], 0.03);
  tape(w, zone, [X(38.85), 1.7, -6.04], [X(41.15), 1.65, -6.04], 0.05);
}

/** One run of tape: a ribbon 7 cm wide sagging from a to b, a little twisted. */
function tape(w: WKit, p: THREE.Object3D, a: readonly [number, number, number], b: readonly [number, number, number], sag: number): void {
  const n = 14;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const dx = (b[0] - a[0]) / len;
  const dz = (b[2] - a[2]) / len;
  // Across the ribbon: up, tipped a little about its length.
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    const y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
    const tw = Math.sin(t * Math.PI * 2) * 0.5;
    const ox = -dz * Math.sin(tw) * 0.035;
    const oz = dx * Math.sin(tw) * 0.035;
    const oy = Math.cos(tw) * 0.035;
    pos.push(x - ox, y - oy, z - oz, x + ox, y + oy, z + oz);
    uv.push((t * len) / 2, 0, (t * len) / 2, 1);
    if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(w.bag.track(g), w.m.tape);
  m.receiveShadow = true;
  p.add(m);
}

/** A barber's pole: a glass cylinder of red, white and blue bands in a brass cap and foot, on a bracket. */
function barberPole(w: WKit, p: THREE.Object3D, u: number, d: number): void {
  const cols = [0xa01a14, 0xe8e4dc, 0x1a2a6a, 0xe8e4dc];
  for (let i = 0; i < 8; i++) w.add(p, 'paint', 'cyl', cols[i % 4], u, 1.7 + i * 0.1, d, 0.16, 0.1, 0.16, { rz: 0.25 });
  for (const y of [1.62, 2.5]) w.add(p, 'metal', 'cyl', 0x9a8450, u, y, d, 0.2, 0.08, 0.2);
  w.add(p, 'metal', 'box', P.iron, u, 2.1, d / 2, 0.04, 0.04, d);
}

/** Small things along the avenue: a mailbox, a phone pole-less fire alarm, leaves by the steps, a dropped paper. */
function streetBits(w: WKit): void {
  const E = w.zones.streetE;
  const W = w.zones.streetW;
  // A mailbox at the corner house; a fire-alarm post by the Linden Arms (the kit's): where they always stood.
  w.piece(W, 'mailbox', X(25.2), 0.12, -5.6);
  w.piece(E, 'alarm', X(64.8), 0.12, -4.45);
  // The newsdealer's box against the far side, by the diner; ash cans out for the morning; the florist's crates,
  // stacked by its door; sidewalk cellar doors (steel, flush) at the hardware store and the bakery's neighbour.
  w.piece(E, 'newsstand', X(67.4), 0.12, 5.99, 1, 1, 1, { ry: Math.PI });
  for (const [x, z, ry] of [
    [19.6, -5.66, 0.4],
    [20.2, -5.7, 2.1],
    [87.3, 5.64, 1.0],
  ] as const)
    w.piece(zoneOf(w, x), 'ashcan', X(x), 0.12, z, 1, 1, 1, { ry });
  for (const [x, y, z, ry] of [
    [43.25, 0.12, 5.72, 0.1],
    [43.3, 0.44, 5.74, -0.06],
    [43.9, 0.12, 5.7, -0.2],
  ] as const)
    w.piece(E, 'crate', X(x), y, z, 1, 1, 1, { ry: Math.PI + ry, tint: 0x8a7458 });
  for (const [x, z] of [
    [76.6, -5.25],
    [14.4, 5.25],
  ] as const) {
    const zone = zoneOf(w, x);
    w.add(zone, 'metal', 'box', 0x2a2c2a, X(x), 0.124, z, 1.6, 0.012, 0.95);
    w.add(zone, 'metal', 'box', 0x111111, X(x), 0.131, z, 0.02, 0.004, 0.95);
    for (const s of [-1, 1]) for (const k of [-0.3, 0.3]) w.add(zone, 'metal', 'box', 0x3a3a36, X(x) + s * 0.7, 0.132, z + k, 0.12, 0.006, 0.05);
  }
  // The linden leaves on the pavement by the steps (detective mode shows them).
  const l = WHITLOCK_SPOTS.leaves;
  const rnd = w.k.rnd;
  for (let i = 0; i < 9; i++) {
    const s = 0.22 + rnd() * 0.12;
    w.quad(E, w.m.leaves, 0xb0a070, s, s, l.x + (rnd() - 0.5) * 1.2, 0.125 + i * 0.0005, l.z + (rnd() - 0.5) * 0.5, rnd() * 6, -Math.PI / 2);
  }
  // A dropped newspaper in the gutter, soaked.
  w.sign(W, 'newspaper', 0.5, 0.34, X(27.5), 0.015, -3.7, 0.6, -Math.PI / 2, false, 0x8a8a84);
}
