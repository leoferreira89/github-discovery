import * as THREE from 'three';
import { applyInteriors } from '../interiors';
import type { ResourceBag } from '../kit';
import { bakeMerged, mergeStatic } from '../static-batch';
import { markSurface } from '../wetness';
import { buildBack } from './whitlock-back';
import { castersOnly, flatSight, throughFlat } from './whitlock-cull';
import { buildDiner, type Diner, dinerSight } from './whitlock-diner';
import { bakeKit, boxSource, loadKit, P, WKit, ZONE_IDS, type ZoneId } from './whitlock-kit';
import { HER_FLOOR, ROOF, WHITLOCK_LAMPS, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, WX, type WhitlockLamp } from './whitlock-layout';
import { buildRooms } from './whitlock-rooms';
import { buildRoofs } from './whitlock-roofs';
import { loadRoofKit, roofBoxes } from './whitlock-roofkit';
import { buildAvenueEnds } from './whitlock-ends';
import { buildSkyline } from './whitlock-skyline';
import { buildStreetLife, type LifeSources } from './whitlock-street-life';
import { assignWindowLife } from './whitlock-windows';
import { buildStreet } from './whitlock-street';
import { boxCars } from './whitlock-cars';

/**
 * Map 3, the Whitlock (Linden Avenue): the scenery over the layout's solids. The street and its two rows of fronts, the
 * alley behind with the iron fire escape, Dr. Graves's rooms on the Whitlock's top floor, the roofs he crosses, the
 * blocks round about and the city beyond.
 *
 * Performance: everything is sorted into zones as it is built (whitlock-kit.ts), each batched by material into a few
 * meshes; update() shows or hides whole zones by where the camera is (the map folds back on itself as it climbs: from
 * the avenue the alley and the roofs are behind walls, from the alley the avenue is, from inside her rooms the roofs
 * are over the ceiling). Every lit window is one draw (interiors.ts). Lamps are point lights only, none casting.
 */

export interface WhitlockLampBuilt {
  light: THREE.PointLight;
  base: number;
  glass: THREE.Mesh;
  pool?: THREE.Object3D;
  hitCentre: THREE.Vector3;
  hitSize: THREE.Vector3;
}

export interface Whitlock {
  group: THREE.Group;
  /** One per WHITLOCK_LAMPS entry, same order. */
  lamps: WhitlockLampBuilt[];
  /** Walkable surfaces (road, pavements, alley, roofs' tops, her floor) as meshes, for the camera's raycasts. */
  ground: THREE.Mesh[];
  /** Objects that must not be static-batched (anything that moves/hides/is looked up). */
  keep: THREE.Object3D[];
  /** 0 pulled up (its foot about 3 m up), 1 down to the ground at WHITLOCK_SPOTS.ladder. */
  setLadder(down: number): void;
  setRug(moved: boolean): void;
  setBoard(up: boolean): void;
  setWindow(open: boolean): void;
  /**
   * The patrol car and its lamp there or gone (the user, 2026-12-21: off the roofs, "make the policeman disappear and
   * the police car also"). Whatever makes up the car goes in street.beacon.parts: shown or hidden as a whole.
   */
  setPolice(on: boolean): void;
  /** The Graphics setting: all of the far city, or its rows thinned. */
  setFarCity(full: boolean): void;
  /** What makes up the patrol car (so the chapter can wait until it is out of his sight before it goes). */
  readonly policeCar: readonly THREE.Object3D[];
  /** The Linden Diner (whitlock-diner.ts): its room drawn near it, its door that swings for him. */
  diner: Diner;
  /** In the slot under the loose board: hidden until the board is up; the chapter hides it when it is taken. */
  notebook: THREE.Object3D;
  /** In the alley's bins; the chapter hides it when it is taken. */
  broom: THREE.Object3D;
  /** The patrol car's lamp (its glow pulses: no light), and with a camera, hides what cannot be seen from it. */
  update(dt: number, camera?: THREE.Camera | null): void;
  /** Where the people and the cars seen up close at the avenue's ends come from, and how many of each at once. */
  setLife(s: LifeSources): void;
  setLifeSize(people: number, cars: number): void;
  /** The facade kit (whitlock-kit.ts): in when this resolves; the triangles it adds to a zone (for the budget). */
  kitReady: Promise<void>;
  kitTris(id: ZoneId): number;
}

/** Warm incandescent (the avenue's lamps are filament, not sodium, in 1946); the reading lamp warmer still. */
const POLE = 0xffc483;
const CAGE = 0xffd8a8;
const READING = 0xffb870;
/** How far up the drop ladder's foot is when it is pulled up (it is 4.2 m long: whitlock-back.ts). */
const LADDER_UP = 3.0;
/** West of this (local x) the whole map is out of sight: the dock ends at -395, its skyline reaches to about -200. */
const AWAY = -300;
/** How far the bedroom window's lower sash rises when it is open. */
const SASH_RISE = 0.72;

/** The part of an end's fronts seen from `eye` between the avenue's two rows, whose corners are at `corner` (world x). */
function endSeen(box: THREE.Box3, eye: THREE.Vector3, corner: number, out: THREE.Box3): THREE.Box3 {
  out.copy(box);
  const plane = (box.min.x + box.max.x) / 2;
  const near = Math.abs(eye.x - corner);
  // (Past the corners, or as good as: all of it.)
  if (near < 0.5 || (plane - corner) * (eye.x - corner) > 0) return out;
  const k = Math.abs(eye.x - plane) / near;
  out.min.z = Math.max(box.min.z, eye.z + (-6 - eye.z) * k);
  out.max.z = Math.min(box.max.z, eye.z + (6 - eye.z) * k);
  if (out.min.z > out.max.z) out.makeEmpty();
  return out;
}

export function buildWhitlock(bag: ResourceBag, opts: { envMap: THREE.Texture | null; chainLink: THREE.Texture; wetMat: THREE.Material; shadowMinRadius?: number; kit?: boolean | 'boxes' }): Whitlock {
  const group = new THREE.Group();
  group.name = 'whitlock';
  const w = new WKit(bag, opts.envMap, opts.chainLink, opts.wetMat);
  for (const id of ZONE_IDS) group.add(w.zones[id]);

  const street = buildStreet(w);
  const back = buildBack(w);
  const rooms = buildRooms(w);
  const roofKit = buildRoofs(w);
  const diner = buildDiner(w);
  group.add(diner.group);
  // The city round about is whitlock-skyline.ts's now (the far zone's old masses go).
  w.zones.far.clear();

  // ---------------------------------------------------------------- lamps
  const glass = {
    pole: bag.track(new THREE.MeshStandardMaterial({ color: 0xffe0b0, emissive: 0xffc070, emissiveIntensity: 1.0, roughness: 0.3 })),
    wall: bag.track(new THREE.MeshStandardMaterial({ color: 0xfff0d8, emissive: 0xffd8a0, emissiveIntensity: 2.0, roughness: 0.3 })),
    table: bag.track(new THREE.MeshStandardMaterial({ color: 0xe8d0a0, emissive: 0xffb060, emissiveIntensity: 1.4, roughness: 0.8, side: THREE.DoubleSide })),
  };
  const lamps = WHITLOCK_LAMPS.map((l) => buildLamp(w, l, glass));
  for (const l of lamps) {
    group.add(l.light);
    w.keep.push(l.glass, ...(l.pool ? [l.pool] : []));
  }

  // ---------------------------------------------------------------- puddles (one draw)
  group.add(puddles(w));

  // ---------------------------------------------------------------- what faces the avenue at its two ends (last: the kit's
  // random numbers before it stay as they were)
  const avenueEnds = buildAvenueEnds(w);
  const endList = [avenueEnds.west, avenueEnds.east];
  for (const e of endList) {
    group.add(e.windows);
    assignWindowLife(e.windows);
    applyInteriors(e.windows, bag);
  }

  // ---------------------------------------------------------------- windows: one draw each for the facades and hers
  group.add(w.windows, w.herWindows);
  assignWindowLife(w.windows);
  applyInteriors(w.windows, bag);
  applyInteriors(w.herWindows, bag);
  w.herWindows.name = 'whitlock-her-windows';

  // ---------------------------------------------------------------- batching
  // What moves or hides as a whole is batched inside itself first (a few draws each), then each zone by material.
  const wholes = [back.ladder, back.broom, back.sash, rooms.notebook, ...['whitlock-rug', 'whitlock-rug-moved'].map((n) => group.getObjectByName(n) as THREE.Object3D)];
  for (const o of wholes) mergeStatic(o, { bag });
  const keepSet = new Set<THREE.Object3D>(w.keep);
  // Shadows by material, not by piece: the masonry casts (walls, chimneys, copings), the rest does not, so no material
  // is split into a casting and a non-casting batch (one draw each, not two).
  const casting = new Set<THREE.Material>([w.m.brick, w.m.stone]);
  for (const id of ZONE_IDS) {
    w.zones[id].traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !keepSet.has(m)) m.castShadow = casting.has(m.material as THREE.Material) && id !== 'endW' && id !== 'endE';
    });
  }
  for (const id of ZONE_IDS) {
    mergeStatic(w.zones[id], { keep: keepSet, shadowMinRadius: opts.shadowMinRadius ?? 0, bag });
    mergeGlow(w, w.zones[id], keepSet);
  }
  // The facade kit's pieces go into those batches when it has loaded (tests build without it, or with boxes for it).
  if (opts.kit === 'boxes') bakeKit(w, boxSource());
  // The roof kit's (whitlock-roofkit.ts) the same way.
  if (opts.kit === 'boxes') roofKit.bake(roofBoxes());
  // Linden Avenue's cars (whitlock-cars.ts) the same way: one mesh of a zone's parked cars, the patrol car its own; both LODs.
  if (opts.kit === 'boxes') for (const lod of ['far', 'near'] as const) street.cars.bake(boxCars(), lod);
  const kitReady = opts.kit === false || opts.kit === 'boxes' ? Promise.resolve() : Promise.all([loadKit(w), loadRoofKit(roofKit), street.cars.load()]).then(() => undefined);
  // Its streets' traffic wears the painted cars' low models in the game (tests build without them).
  const skyline = buildSkyline(bag, { models: opts.kit !== false && opts.kit !== 'boxes' });
  group.add(skyline.group);
  // Whoever is near the avenue's ends, in the game's own models (whitlock-street-life.ts).
  const life = buildStreetLife(bag, skyline.streets);
  group.add(life.group);
  const keep = [...w.keep, ...ZONE_IDS.map((id) => w.zones[id]), w.windows, w.herWindows, skyline.group, life.group, ...endList.map((e) => e.windows)];

  // ---------------------------------------------------------------- the moving parts
  const ladderX = WHITLOCK_SPOTS.ladder.x;
  const setLadder = (down: number): void => {
    const k = Math.max(0, Math.min(1, down));
    back.ladder.position.set(ladderX, LADDER_UP * (1 - k), back.ladder.position.z);
  };
  setLadder(0);
  const sashY = back.sash.position.y;
  const setWindow = (open: boolean): void => {
    back.sash.position.y = sashY + (open ? SASH_RISE : 0);
  };
  rooms.setRug(false);
  rooms.setBoard(false);

  // ---------------------------------------------------------------- per frame
  const z = w.zones;
  const beaconMat = street.beacon.mat;
  const spin = street.beacon.spin;
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const proj = new THREE.Matrix4();
  const seen = new THREE.Box3();
  const showEnd = (i: 0 | 1, v: boolean): void => {
    endList[i].zone.visible = endList[i].windows.visible = v;
  };
  let time = 0;
  let policeOn = true;
  /** What rays look for stays on the rays' layer. */
  const solid = new Set<THREE.Object3D>(w.ground);
  const show = (id: ZoneId, v: boolean): void => {
    z[id].visible = v;
  };
  const update = (dt: number, camera?: THREE.Camera | null): void => {
    time += dt;
    skyline.update(dt, camera);
    // The patrol car's lamp: a turning reflector, the dome brightening as it faces round.
    if (policeOn) spin.rotation.y = time * 4.2;
    const k = 0.5 + 0.5 * Math.cos(time * 4.2);
    beaconMat.color.setRGB(0.35 + 0.65 * k * k, 0.04 + 0.08 * k * k, 0.03 + 0.04 * k * k);
    if (!camera) {
      diner.update(dt, null);
      diner.group.visible = true;
      street.cars.setNear(false);
      for (const id of ZONE_IDS) show(id, true);
      w.herWindows.visible = false;
      w.windows.visible = true;
      for (const e of endList) e.windows.visible = true;
      skyline.group.visible = true;
      skyline.setLanding(false);
      life.warm();
      group.visible = true;
      castersOnly(z.alleyE, false, solid);
      castersOnly(z.alleyW, false, solid);
      castersOnly(z.roofHigh, false, solid);
      return;
    }
    camera.getWorldPosition(cam);
    const x = cam.x - WX;
    // From the dock or Delancey all of it is behind their fog (its nearest is 90 m past AWAY). Its lamps are the pool's.
    group.visible = x > AWAY;
    if (!group.visible) return;
    const y = cam.y;
    const zz = cam.z;
    const insideHer = x > 30 && x < 50 && zz > -20 && zz < -6 && y > HER_FLOOR - 0.2 && y < 13.8;
    const inRooms = x > 28.5 && x < 51.5 && zz > -27 && zz < -5.7 && y > 9.8 && y < 14.6;
    const onAvenue = zz > -14 && y < 9;
    const inAlley = zz < -19.5 && y < 13.5;
    diner.update(dt, x, y, zz);
    // From the alley the avenue is behind the north row (under 13.5 m nothing shows over it), but for a slot through the
    // alley's mouth (x 24..32, the west side only) and the view through her rooms from the top landing.
    // Linden Avenue's cars in full while the camera is down on it (the road and its pavements, z −6..6, or the camera swung
    // back into the south row, which has no inside), cut down from anywhere else (the landings, the roofs, indoors).
    street.cars.setNear(y < 4 && zz > -6.5 && zz < 10 && x > -5 && x < 95);
    const thruHer = inRooms && throughFlat(cam);
    show('streetE', !inAlley || thruHer);
    show('streetW', !(inAlley && !thruHer && (x > 32 || x < 24)));
    // (Down the alley's mouth, and past the end house's corner, some of the alley shows from the avenue's side.)
    show('alleyE', !onAvenue || x > 88 || (x > 24 && x < 32 && zz < -5.7));
    show('alleyW', true);
    // The three roofs' dressing shows over their parapets from above the Linden Arms's (13.2 m), its tallest from the upper
    // landings too (spec 0056 E4: measured).
    show('roofLow', (y > 13.3 || (inAlley && y > 8.5)) && !insideHer);
    show('roofHigh', !onAvenue && !(inAlley && y < 5));
    show('rooms', inRooms);
    show('shell', true);
    show('beyond', true);
    show('far', true);
    w.herWindows.visible = !inRooms;
    // The city round about: from the roofs and the landings; not in her flat. And down on the avenue near its ends
    // (2026-12-21, the user: from the ground "the two streets on both ends are lifeless"), where its cross streets are
    // seen running on into it, lived in. From the middle its blocks and towers stand over the rows' ends (2026-12-22: they
    // popped in and out there), its street level is hidden; in the shops of the rows, none of it.
    const nearEnds = onAvenue && (x < 18 || x > 70);
    skyline.group.visible = !insideHer && (y > 6 || nearEnds || (onAvenue && Math.abs(zz) < 6.5));
    // The whole city from the landings too (the user, 2026-12-20: the fire escape's view had "missing buildings"); its
    // street level from the roofs and the avenue's ends (from the landings the near walls hide it all).
    skyline.setLanding(y < 13.3 && !nearEnds);
    street.ends.visible = onAvenue;
    // The fronts facing the avenue across its ends: from its half nearer each (farther, and from above, the plain blocks).
    frustum.setFromProjectionMatrix(proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    showEnd(0, onAvenue && x < 34 && frustum.intersectsBox(endSeen(avenueEnds.west.box, cam, WX - 1, seen)));
    showEnd(1, onAvenue && x > 56 && frustum.intersectsBox(endSeen(avenueEnds.east.box, cam, WX + 89, seen)));
    // The diner and the bakery's window are on the avenue: where its dressing is hidden (the alley), so are they.
    // Nor do they show over the parapet from the back half of the roofs.
    diner.group.visible = (z.streetE.visible || z.streetW.visible) && !(inAlley && !insideHer) && !(y > ROOF && zz < -14);
    // In the Linden Diner (2026-12-21) the eye sees out only through its shopfront: with that out of view, nothing
    // outside; with it framing only the avenue's east, not the street's west zone.
    const sight = dinerSight(camera, cam);
    w.windows.visible = !sight.sealed;
    if (sight.sealed) {
      for (const id of ZONE_IDS) show(id, false);
      for (const e of endList) e.windows.visible = false;
      w.herWindows.visible = false;
      skyline.group.visible = false;
    } else if (sight.noWest) show('streetW', false);
    // Inside her flat the outside is only seen through a window (whitlock-cull.ts).
    const flat = flatSight(camera, cam);
    if (!flat.front) {
      show('streetE', false);
      show('streetW', false);
      diner.group.visible = false;
    }
    if (flat.inside) w.windows.visible = flat.front || flat.back;
    castersOnly(z.alleyE, !flat.back, solid);
    castersOnly(z.alleyW, !flat.back, solid);
    castersOnly(z.roofHigh, !flat.front && !flat.back, solid); // the neighbours' roofs, seen from her windows too
    // Last: the streets have placed everyone.
    life.update(dt, skyline.time(), camera, onAvenue && y < 6 && (x < 24 || x > 64) && skyline.group.visible && !sight.sealed);
  };
  update(0);

  return {
    group,
    lamps,
    ground: w.ground,
    keep,
    setLadder,
    setRug: rooms.setRug,
    setBoard: rooms.setBoard,
    setWindow,
    setPolice: (on: boolean) => {
      policeOn = on;
      for (const o of street.beacon.parts) o.visible = on;
    },
    setFarCity: skyline.setFull,
    setLife: (s: LifeSources) => life.use(s),
    setLifeSize: (people: number, cars: number) => life.setSize(people, cars),
    policeCar: street.beacon.parts,
    diner,
    notebook: rooms.notebook,
    broom: back.broom,
    update,
    kitReady,
    kitTris: (id: ZoneId) => w.kitTris(w.zones[id]) + roofKit.tris(w.zones[id]) + street.cars.tris(w.zones[id]),
  };
}

// ---------------------------------------------------------------- lamps

/** The solid a wall lamp is fixed to (the nearest face at its height), and the way out from it. */
function mountFor(l: WhitlockLamp): { cx: number; cz: number; nx: number; nz: number } {
  let best: { cx: number; cz: number; d: number } | null = null;
  for (const s of WHITLOCK_SOLIDS) {
    if (!['facade', 'whitlock', 'stairhead', 'back', 'wall'].includes(s.kind)) continue;
    if (l.y < s.y0 || l.y > s.y1 + 1) continue;
    const cx = Math.max(WX + s.x0, Math.min(WX + s.x1, l.x));
    const cz = Math.max(s.z0, Math.min(s.z1, l.z));
    const d = Math.hypot(l.x - cx, l.z - cz);
    if (d > 0 && (!best || d < best.d)) best = { cx, cz, d };
  }
  if (!best) return { cx: l.x, cz: l.z, nx: 0, nz: 1 };
  const ox = l.x - best.cx;
  const oz = l.z - best.cz;
  return Math.abs(ox) >= Math.abs(oz) ? { cx: best.cx, cz: best.cz, nx: Math.sign(ox), nz: 0 } : { cx: best.cx, cz: best.cz, nx: 0, nz: Math.sign(oz) };
}

/** Which zone a lamp's iron goes in (its light is the group's: always on). */
function lampZone(w: WKit, l: WhitlockLamp): THREE.Group {
  const lx = l.x - WX;
  if (l.kind === 'table') return w.zones.rooms;
  if (l.floor > 11) return w.zones.roofLow;
  if (l.z < -19) return lx < 34 ? w.zones.alleyW : w.zones.alleyE;
  return lx < 34 ? w.zones.streetW : w.zones.streetE;
}

/**
 * The lamps, as the dock's: 'pole' a cast-iron post against the fronts with a short arm and an enamel shade over the
 * glass; 'wall' a caged bulkhead lamp on a bracket; 'hang' a shaded bulb on a flex; 'table' her reading lamp on the
 * desk (a brass stand, a parchment shade: the shade is its glass).
 */
function buildLamp(w: WKit, l: WhitlockLamp, glass: Record<'pole' | 'wall' | 'table', THREE.MeshStandardMaterial>): WhitlockLampBuilt {
  const k = w.k;
  const zone = lampZone(w, l);
  const root = new THREE.Group();
  zone.add(root);
  const enamel = 0x1f2a22;
  const ballGeo = k.geo('ball', 0xffffff);
  let g: THREE.Mesh;
  let base: number;
  let colour = CAGE;
  let poolY = l.floor + 0.03;
  let poolSize = l.reach * 2.0;
  let hitSize = new THREE.Vector3(0.5, 0.5, 0.5);
  if (l.kind === 'table') {
    root.position.set(l.x, 0, l.z);
    const top = l.floor + 0.8;
    w.add(root, 'metal', 'cyl', 0x9a8450, 0, top + 0.015, 0, 0.18, 0.03, 0.18);
    w.add(root, 'metal', 'cyl6', 0x9a8450, 0, (top + l.y - 0.05) / 2, 0, 0.025, l.y - 0.05 - top, 0.025);
    w.add(root, 'metal', 'ball', 0x9a8450, 0, top + 0.12, 0, 0.07, 0.06, 0.07);
    // The bulb under the shade (glow), the shade itself (the glass, so a shot puts it out).
    w.add(root, 'glow', 'ball', 0xfff0d0, 0, l.y - 0.04, 0, 0.07, 0.09, 0.07, {}, 1.5);
    g = new THREE.Mesh(k.geo('cyl', 0xffffff), glass.table);
    g.position.set(0, l.y, 0);
    g.scale.set(0.36, 0.24, 0.36);
    root.add(g);
    // Its chain pull.
    w.add(root, 'metal', 'cyl6', 0x9a8450, 0.08, l.y - 0.2, 0, 0.006, 0.18, 0.006);
    base = 14;
    colour = READING;
    poolY = top + 0.004;
    poolSize = 1.6;
    hitSize = new THREE.Vector3(0.4, 0.35, 0.4);
  } else if (l.kind === 'hang') {
    root.position.set(l.x, 0, l.z);
    w.add(root, 'metal', 'cyl6', 0x111111, 0, l.y + 0.6, 0, 0.02, 1.0, 0.02);
    w.add(root, 'paint', 'cone', enamel, 0, l.y + 0.18, 0, 0.6, 0.24, 0.6);
    g = k.mesh(root, ballGeo, glass.wall, 0, l.y, 0, 0.16, 0.2, 0.16, { shadow: false });
    base = 30;
  } else if (l.kind === 'pole') {
    // Against the fronts (0.12 m off the face), its arm out to the glass.
    const faceZ = l.z < 0 ? -6 : 6;
    root.position.set(l.x, 0, faceZ + Math.sign(l.z - faceZ) * 0.12);
    const d = Math.abs(l.z - root.position.z);
    root.rotation.y = l.z < root.position.z ? Math.PI / 2 : -Math.PI / 2;
    const H = l.y - 0.05;
    w.add(root, 'metal', 'cyl20', enamel, 0, 0.35, 0, 0.34, 0.7, 0.34);
    w.add(root, 'metal', 'cyl', enamel, 0, H / 2, 0, 0.14, H, 0.14);
    w.add(root, 'metal', 'ring', enamel, 0, 1.0, 0, 0.22, 0.22, 0.3, { rx: Math.PI / 2 });
    w.add(root, 'metal', 'ring', enamel, 0, H - 0.6, 0, 0.2, 0.2, 0.3, { rx: Math.PI / 2 });
    w.add(root, 'metal', 'bend', enamel, 0, H, 0, 1, 1, 1);
    const armFrom = 0.35;
    if (d > armFrom + 0.02) w.add(root, 'metal', 'rod', enamel, (armFrom + d) / 2, H + 0.35, 0, 0.07, 0.07, d - armFrom, { ry: Math.PI / 2 });
    w.add(root, 'metal', 'cyl6', enamel, d, l.y + 0.27, 0, 0.05, 0.12, 0.05);
    w.add(root, 'paint', 'cone', enamel, d, l.y + 0.14, 0, 0.66, 0.2, 0.66);
    w.add(root, 'paint', 'disc', 0xd8d4c4, d, l.y + 0.045, 0, 0.6, 0.6, 1, { rx: Math.PI / 2 });
    g = k.mesh(root, ballGeo, glass.pole, d, l.y - 0.02, 0, 0.24, 0.17, 0.24, { shadow: false });
    base = 26; // night two is darker than the dock: pale stone throws the light back
    colour = POLE;
    poolY = 0.135;
    poolSize = l.reach * 2.1;
    hitSize = new THREE.Vector3(0.55, 0.5, 0.55);
  } else {
    const m = mountFor(l);
    root.position.set(m.cx + m.nx * 0.02, 0, m.cz + m.nz * 0.02);
    const d = Math.max(0.12, Math.hypot(l.x - root.position.x, l.z - root.position.z));
    root.rotation.y = Math.atan2(-m.nz, m.nx);
    w.add(root, 'metal', 'box', P.iron, 0.02, l.y + 0.2, 0, 0.04, 0.42, 0.26);
    w.add(root, 'metal', 'box', P.iron, d / 2, l.y + 0.3, 0, d, 0.06, 0.06);
    w.add(root, 'metal', 'cyl6', P.iron, d, l.y + 0.22, 0, 0.05, 0.16, 0.05);
    w.add(root, 'paint', 'cone', enamel, d, l.y + 0.12, 0, 0.44, 0.14, 0.44);
    for (const ry of [0, Math.PI / 2]) w.add(root, 'metal', 'ring', P.iron, d, l.y - 0.02, 0, 0.26, 0.3, 0.26, { ry });
    w.add(root, 'metal', 'ring', P.iron, d, l.y - 0.02, 0, 0.27, 0.27, 0.27, { rx: Math.PI / 2 });
    g = k.mesh(root, ballGeo, glass.wall, d, l.y - 0.02, 0, 0.2, 0.22, 0.2, { shadow: false });
    base = 45;
    poolSize = l.reach * 1.8;
  }
  const light = new THREE.PointLight(colour, base, 2.3 * l.reach, 1.6);
  light.castShadow = false;
  light.position.set(l.x, l.y - (l.kind === 'table' ? 0.1 : 0.2), l.z);
  const pool = new THREE.Mesh(k.geo('disc', colour, l.kind === 'pole' ? 0.55 : 0.6), w.m.pool);
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(poolSize, poolSize, 1);
  pool.position.set(l.x, poolY, l.z);
  zone.add(pool);
  return { light, base, glass: g, pool, hitCentre: new THREE.Vector3(l.x, l.y, l.z), hitSize };
}

// ---------------------------------------------------------------- puddles

/**
 * The soft additive light quads of a zone (light through windows on the ceiling, on the landings, the scrubbed patch)
 * are transparent, so the static pass leaves them: one mesh of them all per zone (additive: no order to keep).
 */
function mergeGlow(w: WKit, zone: THREE.Group, keep: ReadonlySet<THREE.Object3D>): void {
  const parts: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  zone.updateMatrixWorld(true);
  const toZone = zone.matrixWorld.clone().invert();
  const kept = (o: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = o; p && p !== zone; p = p.parent) if (keep.has(p) || (p !== o && p.name)) return true;
    return false;
  };
  zone.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.material !== w.m.pool || kept(m)) return;
    parts.push({ mesh: m, matrix: toZone.clone().multiply(m.matrixWorld) });
  });
  if (parts.length < 2) return;
  const geo = bakeMerged(parts);
  if (!geo) return;
  const glow = new THREE.Mesh(w.bag.track(geo), w.m.pool);
  glow.name = `${zone.name}-glow`;
  zone.add(glow);
  for (const p of parts) p.mesh.removeFromParent();
}

/** Every puddle the builders asked for, in one instanced draw (dark, glassy, the env map in them). */
function puddles(w: WKit): THREE.InstancedMesh {
  const mat = w.bag.track(
    markSurface(
      new THREE.MeshStandardMaterial({
        color: 0x07090d,
        roughness: 0.03,
        metalness: 0,
        envMap: w.k.envMap,
        envMapIntensity: 1.4,
        alphaMap: w.k.t.puddle,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      { wet: 'puddle' }, // they shrink as it dries, and ring in the rain (spec 0056 M5)
    ),
  );
  const geo = w.bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, w.puddles.length));
  mesh.name = 'whitlock-puddles';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  w.puddles.forEach(([x, y, z, len, wid, turn], i) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromAxisAngle(up, turn), s.set(len, 1, wid))));
  mesh.count = w.puddles.length;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  return mesh;
}
