import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { Aabb, Vec2 } from './collision';
import { FOG_UNIFORMS, heightFogFor } from './height-fog';
import { createBuildings } from './map/buildings';
import { farModels, lowOf } from './index-lod';
import { CAR_FAR, loadCarModels } from './map/cars';
import { applyInteriors, mergeInteriors, tickInteriors } from './map/interiors';
import { applyShopInteriors, setShopDetail } from './map/shop-interiors';
import { resignModel } from './map/resign';
import { buildAvenue, buildSideStreet } from './map/avenue';
import { holedPlane, place, ResourceBag } from './map/kit';
import {
  BuildingDef,
  collisionBoxes,
  CURB,
  SIDEWALK_Y,
  FENCE_HEIGHT,
  FENCES,
  FRONT,
  AVENUE,
  AVENUE_LAMPS,
  HALF_LEN,
  LAMPS,
  LOOSE_PROPS,
  PropKind,
  PROPS,
  RIVER_LAMPS,
  RIVER_PROPS,
  RAILWAY,
  SIDE_STREET,
  SPAWN_POINTS,
  SUBWAY,
} from './map/layout';
import { buildSubwayEntrance } from './map/subway';
import { buildOffice } from './map/office';
import { LightSet, lightHitbox, ShootableLight } from './map/lights';
import { Backroom, buildBackroom } from './map/rooms/backroom';
import { Bar, buildBar } from './map/rooms/bar';
import { buildGunsmith, Gunsmith } from './map/rooms/gunsmith';
import { buildRange, Range } from './map/rooms/range';
import { buildFlat } from './map/rooms/flat';
import { buildFlat2 } from './map/rooms/flat2';
import { Apartment, buildApartment } from './map/rooms/apartment';
import { buildHall } from './map/rooms/hall';
import { buildHartsRoom } from './map/rooms/harts-room';
import { buildShaft } from './map/rooms/shaft';
import { buildHotel, Hotel } from './map/rooms/hotel';
import { buildHotelFloor } from './map/rooms/hotel-floor';
import { buildTunnel, buildYardHatch } from './map/rooms/tunnel';
import type { RoomId } from './map/rooms';
import type { Room } from './map/rooms/room-kit';
import { Lamp, PropFactory } from './map/props';
import { SightGrid } from './story/sight-grid';
import { Rain, RAIN_CLOCK } from './map/rain';
import { createRoad } from './map/road';
import { addStoryDressing, RIVER_FERRY } from './map/story-dressing';
import { buildDock, type Dock } from './map/dock/dock';
import { DOCK_LAMPS, DOCK_X, dockBoxes } from './map/dock/dock-layout';
import { streetFigure } from './map/pedestrians';
import { buildWhitlock, type Whitlock } from './map/whitlock/whitlock';
import { lightParticles } from './particles';
import { WHITLOCK_LAMPS, whitlockBoxes, WX } from './map/whitlock/whitlock-layout';
import { fogLift } from './map/whitlock/whitlock-skyline';
import { herBoxes } from './map/whitlock/whitlock-rooms';
import { DINER, dinerBoxes } from './map/whitlock/whitlock-diner';
import { addStreetDogs, type StreetDogs } from './map/street-dogs';
import { FireLadder } from './map/fire-ladder';
import { asphaltTexture, chainLinkTexture, sidewalkTexture } from './map/textures';
import { LightPool } from './map/light-pool';
import { ProbeField, type ProbeMap } from './map/probes';
import { mergeStatic } from './map/static-batch';
import { PlainFold } from './map/plain-batch';
import { shareMaterials } from './map/share-materials';
import type { GraphicsPreset } from './graphics';
import { MOON, MOON_CASTERS, MOON_DIR, snapToTexel } from './map/moon-shadow';
import { createNightSky, SKY_HORIZON } from './map/night-sky';
import { GlowLamp, Halos } from './map/halos';
import { WaterStreaks, WaterRect } from './map/water-streaks';
import { applySurfaces, markSurface, Wetness } from './map/wetness';
import { LightCards } from './map/light-cards';
import { BEAM_UNIFORMS } from './map/beam-mist';
import { waterNormalTexture } from './map/dock/dock-textures';
import { setPropRenderer } from './prop-loader';

export interface Arena {
  group: THREE.Group;
  /** Collision boxes (buildings, fences, lamps, props) used by movement, projectiles and line of sight. */
  boxes: Aabb[];
  /** Invisible proxy meshes (one per box) + the ground, used for raycasts (bullets, camera). */
  colliders: THREE.Object3D[];
  /** Props that are loose physics bodies (spec 0006), each a group with its origin at its base. */
  looseProps: { kind: PropKind; root: THREE.Group }[];
  /** Enemy spawn points (spec 0004 D-4). */
  spawnPoints: readonly Vec2[];
  /** The 90s car models by name (spec 0010), once loaded; null if they failed. */
  carModels: Promise<THREE.Object3D | null>;
  /** Where the middle of the elevated train is now (for its rumble, spec 0012). */
  trainCentre(): { x: number; z: number };
  /**
   * Inside one of the rooms (the office, spec 0015; the bar, the back room, the flat, spec 0025), or back on the street
   * (null): the sky light, the moon and the rain off, that room's lamps on and the room shown.
   */
  setRoom(room: RoomId | null): void;
  /** The Tenement's drop ladder, up the east fire escape to the flat. */
  fireLadder: FireLadder;
  /** The Eye's back room (for its card table's cash). */
  backroom: Backroom;
  /** The Last Call (for its jukebox). */
  bar: Bar;
  /** Morelli & Sons, gunsmith (for Hart's parcel on the counter). */
  gunsmith: Gunsmith;
  /** Morelli's range under the shop (its targets: holes, cans, the gong; the engine drives its update). */
  range: Range;
  hotel: Hotel;
  /** Thomas's apartment (spec 0037: the drawer, the keys, the machine's light). */
  apartment: Apartment;
  /** What the lamps give the people where they stand (spec 0056 L5): laid behind the title, read each frame. */
  probes: ProbeField;
  /** Lamps a bullet can put out (spec 0025), the street's and the rooms'; and whether a spot is in their light. */
  lights: LightSet;
  /**
   * Roughly how much light falls at (x, y, z) in the room Thomas is in (the sky light, and its lamps by distance), or
   * null on the street. For his eyes (the grade's dark adaptation), never for the guards' eyes.
   */
  lightAt(x: number, y: number, z: number): number | null;
  /** The two dogs by the diner's doorway: the engine moves them, with everyone on foot to keep clear of. */
  dogs: StreetDogs;
  /**
   * Per-frame ambience: rain follows `focus`, a lamp flickers, the train runs; the moon's shadow and the street's real
   * lights follow the view (spec 0035).
   */
  update(dt: number, focus: THREE.Vector3, camera?: THREE.Camera, frustum?: THREE.Frustum | null): void;
  /** How hard it rains, 0..1 (spec 0042). */
  setRain(level: number): void;
  /** Dock Seven (spec 0043): built far east of the street, in the same world; the chapter works its gates and boat. */
  dock: Dock;
  /** The Whitlock and Linden Avenue (spec 0055): far east of the dock; the chapter works its ladder, rug and window. */
  whitlock: Whitlock;
  /**
   * The air outdoors (spec 0043): `fog` is its density (the street's own is 0.016; the harbour's mist is thicker), and
   * `dawn` 0..1 lets the first grey light into the sky, the fog and the sky light.
   */
  setAtmosphere(fog: number, dawn: number): void;
  /** How far into the blue hour the sky outside is (0 night .. 1), and 0 indoors: for the grade to keep the blue. */
  readonly blueHour: number;
  /** The colliders where Thomas is now: the street's, or the room's (bullets and the camera skip the rest). */
  readonly activeColliders: readonly THREE.Object3D[];
  /** The Graphics setting (spec 0035 #6): the moon's shadow, and how many real lights the street gets. */
  setQuality(preset: GraphicsPreset): void;
  /** What is drawn in a room (or on the street, null), for compiling its shaders ahead (spec 0035 #7). */
  warmupRoots(room: RoomId | null): THREE.Object3D[];
  /** The ids of every room, for the warm-up. */
  readonly roomIds: readonly RoomId[];
  dispose(): void;
}

/** Street meshes smaller than this (bounding radius, m) cast no shadow; in the rooms, smaller than ROOM_SHADOW_MIN. */
export const STREET_SHADOW_MIN = 1.5;
/** Faster than this (m/s: a run, a fall) and the moon's shadow is drawn every frame (spec 0056 L3). */
const MOON_EVERY_FRAME_SPEED = 4.5;
/** The light probes' grids (spec 0056 L5). The warehouse's roof stops the sky and has no collision box. */
const PROBE_MAPS: readonly ProbeMap[] = [
  { name: 'street', x0: -112, x1: 178, z0: -44, z1: 44, step: 4, top: 12 },
  { name: 'dock', x0: DOCK_X - 6, x1: DOCK_X + 206, z0: -12, z1: 12, step: 3, top: 4, also: [{ minX: DOCK_X + 150, maxX: DOCK_X + 180.6, minZ: -11.6, maxZ: 11.6, minY: 8, maxY: 8.4 }] },
  { name: 'whitlock', x0: WX - 1, x1: WX + 89, z0: -25, z1: 19, step: 2, top: 16 },
];
/** Merge cell (m): the street's static meshes are merged per material within each cell, so far cells still cull. */
const STREET_CELL = 60;

const STREET_LEN = HALF_LEN * 2 + 20;
const TRAIN = { cars: 4, carLength: 13, gap: 0.8, speed: 16 };
/**
 * How far the El's deck runs, west and east (2026-12-22; the user: from the end of the street the train flew off the end
 * of it into the air): past what the camera draws (250 m) from anywhere he can stand, over the river and all. The train
 * comes and goes on it, out of sight.
 */
const EL_RUN = { west: -385, east: 400 } as const;

/** Builds Delancey Street (spec 0004). */
export function createArena(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Arena {
  setPropRenderer(renderer); // the props' KTX2 textures (spec 0056 M1)
  const bag = new ResourceBag();
  // The street's plain materials in one draw a cell (spec 0056 E5): nothing here changes them once built.
  const fold = bag.track(new PlainFold());
  const group = new THREE.Group();
  let disposed = false;

  // ---------------------------------------------------------------- sky, fog, light
  // The street's fog is the sky's horizon colour, so its far ends go into the city's glow; indoors the old cold one.
  const ROOM_FOG = new THREE.Color(0x0a0f1a);
  /** The street's fog, and the first grey of morning it turns to at the dock (spec 0043). */
  const STREET_FOG = 0.016;
  // The dock's dawn is the blue hour (the user, 2026-12-20): the sun under the sea, the whole sky one deep cobalt, the
  // fog blue with it, and the sodium lamps the only warm thing left.
  const DAWN_FOG = new THREE.Color(0x263c6a);
  const HEMI_NIGHT = { sky: new THREE.Color(0x6a7ca8), ground: new THREE.Color(0x1e1812) };
  const HEMI_DAWN = { sky: new THREE.Color(0x5874c4), ground: new THREE.Color(0x141a2c) };
  const MOON_NIGHT = new THREE.Color(0x9fb2ff);
  const MOON_DAWN = new THREE.Color(0x6f8eff);
  /** The moon's light: in the blue hour the sky is the light, there is little direct left. */
  const moonAt = (k: number): number => 1.25 * (1 - 0.55 * k);
  let outdoorFog = STREET_FOG;
  let dawn = 0;
  const outdoorColour = new THREE.Color().copy(SKY_HORIZON);
  scene.background = SKY_HORIZON.clone();
  scene.fog = new THREE.FogExp2(SKY_HORIZON.getHex(), STREET_FOG);

  const hemi = new THREE.HemisphereLight(0x6a7ca8, 0x1e1812, 1.25);
  const moonLight = new THREE.DirectionalLight(0x9fb2ff, 1.25);
  moonLight.position.copy(MOON_DIR).multiplyScalar(MOON.distance);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(MOON.map, MOON.map);
  const sc = moonLight.shadow.camera;
  sc.left = sc.bottom = -MOON.half;
  sc.right = sc.top = MOON.half;
  sc.near = 1;
  sc.far = 320;
  sc.updateProjectionMatrix();
  // The same world-space bias as the old 4096² over ±110 m (a texel is now 4.4 cm, it was 5.4).
  moonLight.shadow.bias = -0.0006;
  moonLight.shadow.normalBias = 0.03;
  moonLight.shadow.camera.layers.enable(MOON_CASTERS); // the scenery's casters, merged for it alone (spec 0056 E5)
  group.add(hemi, moonLight, moonLight.target);
  const moonTexel = (MOON.half * 2) / MOON.map;
  const moonCentre = new THREE.Vector3();
  const moonAhead = new THREE.Vector3();
  // Its map is drawn every other frame (spec 0056 L3): the still scenery's part changes only when the box moves a texel,
  // and a man walking moves under a texel in a frame. Every frame while the box moves, or he runs or falls.
  moonLight.shadow.autoUpdate = false;
  const moonStep = moonTexel * Math.round(2 / moonTexel);
  const moonWas = new THREE.Vector3(NaN, NaN, NaN);
  const focusWas = new THREE.Vector3();
  let moonOdd = false;

  // The overcast night sky, the moon a smudge behind it where its light comes from (map/night-sky.ts).
  const sky = createNightSky(bag, MOON_DIR, (scene.fog as THREE.FogExp2).color);
  /** How much of the height fog is on (height-fog.ts): set with the atmosphere. */
  let heavyFog = 0;
  group.add(sky.mesh);

  // ---------------------------------------------------------------- ground, sidewalks, river
  const asphalt = bag.track(asphaltTexture());
  const groundMat = bag.track(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.38, metalness: 0.05 }));
  markSurface(groundMat, { wet: 'ground', pools: 0.6, detail: { tile: 1.2, strength: 0.3 } }); // spec 0056 M5, M3
  const groundDepth = 82;
  // The subway's stairwell goes down through the ground and the north sidewalk (spec 0021).
  const well = [{ x0: SUBWAY.x0, x1: SUBWAY.x1, z0: SUBWAY.z0, z1: SUBWAY.z1 }];
  const gx = (STREET_LEN + 60) / 2;
  const ground = place(group, bag.track(holedPlane(-gx, gx, -1 - groundDepth / 2, -1 + groundDepth / 2, 8, well)), groundMat, 0, 0, 0, { shadow: false });
  ground.name = 'ground';

  const river = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(STREET_LEN + 200, 120).rotateX(-Math.PI / 2)),
    bag.track(markSurface(new THREE.MeshStandardMaterial({ color: 0x0b1624, roughness: 0.08, metalness: 0.6 }), { wet: 'water', ripple: 0.3 })),
  );
  river.position.set(0, -0.6, -42 - 60);
  group.add(river);

  const slab = bag.track(sidewalkTexture());
  const walkMat = bag.track(markSurface(new THREE.MeshStandardMaterial({ map: slab, roughness: 0.85 }), { wet: 'ground', pools: 0.25, detail: { tile: 1.5, strength: 0.3 } }));
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  // (SIDEWALK_Y, from the layout: the physics stand people on it.)
  // The south sidewalk breaks for the side street (spec 0019).
  const sideGap = { x0: SIDE_STREET.x - SIDE_STREET.half, x1: SIDE_STREET.x + SIDE_STREET.half };
  for (const [s, x0, x1] of [
    [-1, -STREET_LEN / 2, STREET_LEN / 2],
    [1, -STREET_LEN / 2, sideGap.x0],
    [1, sideGap.x1, STREET_LEN / 2],
  ] as const) {
    const za = s * (CURB + 0.25);
    const zb = s * FRONT;
    place(group, bag.track(holedPlane(x0, x1, Math.min(za, zb), Math.max(za, zb), 3, s < 0 ? well : [])), walkMat, 0, SIDEWALK_Y, 0, { shadow: false });
  }

  // Road surface, curbs, puddles, manholes and drains (spec 0009).
  const { envMap, roadMat } = createRoad(group, bag, renderer, { length: STREET_LEN, sidewalkY: SIDEWALK_Y, halfLen: HALF_LEN, southGap: sideGap });
  // The avenue across the open west end, and its bridge (spec 0018).
  buildAvenue(group, bag, { asphalt: groundMat, road: roadMat, walk: walkMat, chainLink: bag.track(chainLinkTexture()), sidewalkY: SIDEWALK_Y });
  buildSideStreet(group, bag, { asphalt: groundMat, road: roadMat, walk: walkMat, sidewalkY: SIDEWALK_Y });
  const subway = buildSubwayEntrance(group, bag, envMap, fold);

  // ---------------------------------------------------------------- buildings, fences, lamps, props
  const placeholders = createBuildings(group, bag);
  // The Blender buildings, merged by material once the last has loaded (spec 0035 #6).
  const models = new THREE.Group();
  group.add(models);
  loadBuildingModels([...placeholders]);

  const metal = bag.track(new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.55, metalness: 0.7 }));
  const link = bag.track(chainLinkTexture());
  const linkMats = new Map<number, THREE.MeshStandardMaterial>();
  for (const f of FENCES) {
    const len = f.x1 - f.x0;
    const cx = (f.x0 + f.x1) / 2;
    let mat = linkMats.get(len);
    if (!mat) {
      const map = link.clone();
      map.repeat.set(len / 0.5, FENCE_HEIGHT / 0.5);
      bag.track(map);
      mat = bag.track(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }));
      linkMats.set(len, mat);
    }
    place(group, bag.track(new THREE.PlaneGeometry(len, FENCE_HEIGHT)), mat, cx, FENCE_HEIGHT / 2, f.z, { receive: false });
    place(group, unit, metal, cx, FENCE_HEIGHT, f.z, { sx: len, sy: 0.06, sz: 0.06 });
    const posts = Math.max(2, Math.round(len / 1.5) + 1);
    for (let i = 0; i < posts; i++) {
      place(group, unit, metal, f.x0 + (len * i) / (posts - 1), FENCE_HEIGHT / 2, f.z, { sx: 0.08, sy: FENCE_HEIGHT, sz: 0.08 });
    }
  }

  const riverFlow = addStoryDressing(group, bag, link, roadMat, envMap);
  let riverClock = 0;
  // The ferry, her ramp and her lines each move as a whole: a draw or two each.
  for (const n of [RIVER_FERRY.name, RIVER_FERRY.ramp, RIVER_FERRY.lines]) mergeStatic(group.getObjectByName(n) as THREE.Object3D, { bag, fold });
  const dogs = addStreetDogs(group, bag, SIDEWALK_Y);
  const fireLadder = new FireLadder(bag);
  group.add(fireLadder.group);

  const factory = new PropFactory(bag);
  const lamps: Lamp[] = [...LAMPS, ...AVENUE_LAMPS, ...RIVER_LAMPS].map((l) => factory.lamp(group, l.x, l.z));
  // Each lamp's glass can be shot out (spec 0025): a hitbox round the lantern, over the pole's own collision box.
  const lights = new LightSet(bag.track(new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.3, metalness: 0.4 })));
  const lampFor = new Map<Lamp, ShootableLight>();
  const hitboxMat = bag.track(new THREE.MeshBasicMaterial());
  const lightHitboxes: THREE.Object3D[] = [];
  [...LAMPS, ...AVENUE_LAMPS, ...RIVER_LAMPS].forEach((p, i) => {
    const lamp = lamps[i];
    const l = lights.add({ x: p.x, z: p.z, reach: 7, light: lamp.light, base: lamp.baseIntensity, glows: [lamp.lantern], pool: lamp.pool, broken: false });
    lampFor.set(lamp, l);
    lightHitboxes.push(lightHitbox(l, new THREE.Vector3(p.x, 4.55, p.z), new THREE.Vector3(0.55, 0.65, 0.55), unit, hitboxMat));
  });
  // Dock Seven (spec 0043): far east of the street's end, its lamps shot out and pooled like the street's own.
  const dock = buildDock(bag, { envMap, chainLink: link, wetMat: roadMat, shadowMinRadius: STREET_SHADOW_MIN });
  group.add(dock.group);
  DOCK_LAMPS.forEach((p, i) => {
    const b = dock.lamps[i];
    if (!b) return;
    const l = lights.add({ x: p.x, z: p.z, reach: p.reach, light: b.light, base: b.base, glows: [b.glass], pool: b.pool, broken: false });
    lightHitboxes.push(lightHitbox(l, b.hitCentre, b.hitSize, unit, hitboxMat));
  });
  // The Whitlock (spec 0055): past the dock, out of its view; its lamps pooled like the street's.
  const whitlock = buildWhitlock(bag, { envMap, chainLink: link, wetMat: roadMat, shadowMinRadius: STREET_SHADOW_MIN });
  group.add(whitlock.group);
  WHITLOCK_LAMPS.forEach((p, i) => {
    const b = whitlock.lamps[i];
    if (!b) return;
    const l = lights.add({ x: p.x, z: p.z, reach: p.reach, light: b.light, base: b.base, glows: [b.glass], pool: b.pool, broken: false });
    lightHitboxes.push(lightHitbox(l, b.hitCentre, b.hitSize, unit, hitboxMat));
  });
  const looseProps: Arena['looseProps'] = [];
  const cars: { root: THREE.Group; variant: number }[] = [];
  // The parked cars, in their own group: their models come in later, and are merged by material then.
  const parked = new THREE.Group();
  group.add(parked);
  for (const p of [...PROPS, ...RIVER_PROPS]) {
    const root = factory.build(p.kind === 'car' ? parked : group, p);
    if (LOOSE_PROPS.has(p.kind)) {
      looseProps.push({ kind: p.kind, root });
      // One mesh per material, moving with its root; a trash can, a drum, a crate: no shadow (spec 0035 #3, #6).
      mergeStatic(root, { shadowMinRadius: STREET_SHADOW_MIN, bag });
    }
    if (p.kind === 'car') cars.push({ root, variant: p.variant ?? 0 });
  }
  // 90s cars (spec 0010) replace the procedural placeholders once loaded.
  const carModels = loadCarModels(cars, envMap, bag, () => disposed);
  whitlock.setLife({ figure: streetFigure, cars: carModels });
  void carModels.then((scene) => {
    if (!scene || disposed) return;
    mergeStatic(parked, { cell: STREET_CELL, ignoreNames: true, bag });
    parked.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (g && lowOf(g)) farModels.add(o, CAR_FAR, g.boundingSphere?.radius ?? 2.6);
    });
  });

  // ---------------------------------------------------------------- elevated railway + train (spec 0004 D-5)
  const stone = bag.track(new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.95 }));
  const steel = bag.track(new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.5, metalness: 0.8 }));
  const { z: rz, deckY, width: rw } = RAILWAY;
  const railLen = EL_RUN.east - EL_RUN.west;
  const railMid = (EL_RUN.east + EL_RUN.west) / 2;
  place(group, unit, stone, railMid, deckY - 0.6, rz, { sx: railLen, sy: 1.2, sz: rw });
  for (const s of [-1, 1]) {
    place(group, unit, stone, railMid, deckY + 0.4, rz + s * (rw / 2 - 0.2), { sx: railLen, sy: 0.8, sz: 0.4 });
    place(group, unit, steel, railMid, deckY + 0.08, rz + s * 0.75, { sx: railLen, sy: 0.16, sz: 0.12 });
  }
  const deckLampMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffb347, emissiveIntensity: 2.2 }));
  // (From -154 on as before, so the piers keep clear of the avenue and the back row; then out both ways.)
  for (let x = -154 - 12 * Math.floor((-154 - EL_RUN.west) / 12); x < EL_RUN.east; x += 12) {
    // The avenue passes under the railway (spec 0018): no pier in the road.
    if (Math.abs(x - AVENUE.x) > AVENUE.half + 1) place(group, unit, stone, x, (deckY - 1.2) / 2, rz, { sx: 1.8, sy: deckY - 1.2, sz: rw - 1 });
    place(group, unit, deckLampMat, x + 6, deckY - 1.35, rz + rw / 2 - 0.4, { sx: 0.3, sy: 0.2, sz: 0.3, shadow: false });
  }

  const train = new THREE.Group();
  const carMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.6, metalness: 0.4 }));
  const windowMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc46b, emissiveIntensity: 1.8 }));
  for (let i = 0; i < TRAIN.cars; i++) {
    const x = i * (TRAIN.carLength + TRAIN.gap);
    place(train, unit, carMat, x, 2.1, 0, { sx: TRAIN.carLength, sy: 3.2, sz: 2.9 });
    place(train, unit, carMat, x, 3.8, 0, { sx: TRAIN.carLength - 0.6, sy: 0.3, sz: 2.5 });
    place(train, unit, windowMat, x, 2.5, 0, { sx: TRAIN.carLength - 1.2, sy: 0.8, sz: 2.95, shadow: false });
  }
  const headlight = new THREE.SpotLight(0xffe2a8, 60, 50, 0.5, 0.6, 1.5);
  headlight.position.set((TRAIN.cars - 1) * (TRAIN.carLength + TRAIN.gap) + TRAIN.carLength / 2, 2.2, 0);
  headlight.target.position.set(headlight.position.x + 10, 1, 0);
  train.add(headlight, headlight.target);
  train.position.set(-170, deckY, rz);
  group.add(train);

  // ---------------------------------------------------------------- collision + raycast proxies
  const office = buildOffice(bag);
  group.add(office.group);
  // The rooms off the street (spec 0025), each far off on its own, shown only while he's in it.
  const backroom = buildBackroom(bag);
  const bar = buildBar(bag);
  const gunsmith = buildGunsmith(bag);
  const range = buildRange(bag);
  const hotel = buildHotel(bag);
  const apartment = buildApartment(bag);
  const rooms: Record<Exclude<RoomId, 'office'>, Room> = {
    bar,
    backroom,
    flat: buildFlat(bag),
    tunnel: buildTunnel(bag),
    hotel,
    hotel3: buildHotelFloor(bag),
    shaft: buildShaft(bag),
    flat2: buildFlat2(bag),
    hall: buildHall(bag),
    hartsRoom: buildHartsRoom(bag),
    apartment,
    gunsmith,
    // The engine calls range.update itself while he is down there: here it would run twice a frame.
    range: { ...range, update: () => undefined },
  };
  // Where the tunnel comes up: the hatch in the Eye's yard (spec 0025).
  const hatch = buildYardHatch(bag);
  group.add(hatch.group);
  const roomList = Object.values(rooms);
  // Each room's own lamps, found once: what lightAt adds up.
  const roomLamps = new Map<RoomId, (THREE.PointLight | THREE.SpotLight)[]>();
  for (const [id, r] of [...Object.entries(rooms), ['office', office] as const]) {
    const found: (THREE.PointLight | THREE.SpotLight)[] = [];
    r.group.traverse((o) => {
      if (o instanceof THREE.PointLight || o instanceof THREE.SpotLight) found.push(o);
    });
    roomLamps.set(id as RoomId, found);
  }
  const lampAt = new THREE.Vector3();
  for (const r of roomList) {
    group.add(r.group);
    for (const s of r.shootable) lights.add(s.light);
  }
  const outdoorBoxes = [...collisionBoxes(), ...dockBoxes(), ...whitlockBoxes(), ...herBoxes(), ...dinerBoxes()];
  const boxes = [...outdoorBoxes, ...office.boxes, ...roomList.flatMap((r) => r.boxes), ...hatch.boxes];
  lights.world = new SightGrid(() => boxes);
  const proxyMat = bag.track(new THREE.MeshBasicMaterial());
  const streetProxies: THREE.Object3D[] = [];
  const colliders: THREE.Object3D[] = [ground, ...dock.ground, ...whitlock.ground, ...office.colliders, ...lightHitboxes, ...roomList.flatMap((r) => r.colliders)];
  for (const b of outdoorBoxes) {
    const proxy = new THREE.Mesh(unit, proxyMat);
    proxy.visible = false; // raycasts still hit invisible meshes
    proxy.userData['box'] = b; // a shot looks for what is drawn in it (bullet-shapes.ts)
    if (b.surface) proxy.userData['surface'] = b.surface; // what a bullet knocks off it (effects.ts)
    if (b.unseen) proxy.userData['unseen'] = true; // nothing drawn there: no blood sticks to it (effects.ts)
    proxy.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
    proxy.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    proxy.updateMatrixWorld();
    group.add(proxy);
    colliders.push(proxy);
    streetProxies.push(proxy);
  }

  const rain = new Rain();
  group.add(rain.mesh);
  const rainSkip = new Set<THREE.Object3D>([sky.mesh]);
  // No rain inside the Linden Diner (its door is on the street: the rest of the street's rain goes on).
  rain.dry.push({ x0: WX + DINER.x0, x1: WX + DINER.x1, z0: DINER.z0 - 0.05, z1: DINER.z1 + 2, y1: DINER.ceiling });

  scene.add(group);

  // ---------------------------------------------------------------- halos and streaks (spec 0056 A3, W1)
  // The fog lit round each lamp outdoors (the dock has its own), and each lamp near open water streaked on it.
  group.updateMatrixWorld(true);
  const glowOf = (glass: THREE.Object3D, light: THREE.PointLight, base: number): GlowLamp => ({ at: glass.getWorldPosition(new THREE.Vector3()), light, base });
  const streetGlows = lamps.map((l) => glowOf(l.lantern, l.light, l.baseIntensity));
  const whitlockGlows = whitlock.lamps.filter((_, i) => WHITLOCK_LAMPS[i]?.kind !== 'table' && WHITLOCK_LAMPS[i]?.kind !== 'hang').map((b) => glowOf(b.glass, b.light, b.base));
  const halos = new Halos([...streetGlows, ...whitlockGlows]);
  group.add(halos.points);
  const waters: WaterRect[] = [river, ...dock.water].map((m) => {
    const b = new THREE.Box3().setFromObject(m);
    return { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y: b.max.y };
  });
  const dockGlows = dock.lamps.map((b) => glowOf(b.glass, b.light, b.base));
  const streaks = new WaterStreaks([...streetGlows, ...dockGlows], waters);
  group.add(streaks.mesh);

  // Flickering lamp state.
  const flicker = lamps[6];
  const flickerMat = bag.track((flicker.lantern.material as THREE.MeshStandardMaterial).clone());
  flicker.lantern.material = flickerMat; // own material so only this lantern flickers
  let flickerTimer = 0;

  // ---------------------------------------------------------------- the light pool (spec 0035 #2, #3)
  // The street's point lights (lamps, the subway's) are stood in for by a few real ones near the view; the rooms keep
  // their own. Their glass, glow and pools stay as they are.
  const indoorRoots = new Set<THREE.Object3D>([office.group, hatch.group, ...roomList.map((r) => r.group)]);
  const streetLights: THREE.PointLight[] = [];
  const collectLights = (o: THREE.Object3D): void => {
    if (indoorRoots.has(o)) return;
    if (o instanceof THREE.PointLight && !o.castShadow) streetLights.push(o);
    for (const c of o.children) collectLights(c);
  };
  collectLights(group);
  // Six real lights on High, three on Low (spec 0056 L6): the lamps past them light their walls with cards.
  const pool = new LightPool(streetLights, 6);
  group.add(pool.group);
  // The people's light from every lamp the pool leaves out (spec 0056 L5); the searchlight's moves, and is always real.
  const probes = new ProbeField(PROBE_MAPS, streetLights.filter((l) => l !== dock.searchlight.light), (l) => pool.weightOf(l), outdoorBoxes);
  const cards = new LightCards(
    [...streetGlows, ...whitlockGlows, ...dockGlows].map((g) => ({ ...g, real: () => pool.weightOf(g.light) })),
    outdoorBoxes,
  );
  group.add(cards.mesh);

  // ---------------------------------------------------------------- static batching (spec 0035 #6)
  // Everything that moves, hides, is swapped or is looked up stays a mesh of its own.
  const keep = new Set<THREE.Object3D>([
    ...indoorRoots,
    train,
    fireLadder.group,
    rain.mesh,
    halos.points,
    streaks.mesh,
    cards.mesh,
    parked,
    models,
    pool.group,
    moonLight.target,
    ...dock.keep,
    ...whitlock.keep,
    ...placeholders.values(),
    ...looseProps.map((p) => p.root),
    ...lamps.flatMap((l) => [l.lantern, l.pool]),
    ...colliders,
  ]);
  mergeStatic(group, { keep, cell: STREET_CELL, shadowMinRadius: STREET_SHADOW_MIN, bag, fold, casterLayer: MOON_CASTERS });
  // Wet ground, rain rings, moving water, grit close up (spec 0056 M5, W2, W3, W6, M3): put on the marked materials
  // now they are merged (a patched material isn't batched).
  const wet = new Wetness();
  wet.setFlow(bag.track(waterNormalTexture()));
  applySurfaces(group);

  let inRoom: RoomId | null = null;
  const streetColliders: THREE.Object3D[] = [ground, ...dock.ground, ...whitlock.ground, ...lightHitboxes, ...streetProxies];
  const roomColliders = new Map<RoomId, THREE.Object3D[]>([
    ['office', office.colliders],
    ...Object.entries(rooms).map(([id, r]) => [id as RoomId, r.colliders] as [RoomId, THREE.Object3D[]]),
  ]);
  let activeColliders: readonly THREE.Object3D[] = streetColliders;

  /**
   * Swaps each procedural placeholder for its Blender glTF once loaded; keeps the placeholder if loading fails.
   * Models are Draco + KTX2 compressed. One loader with one pair of decoders (copied from three/examples, served from
   * public/draco and public/basis) serves every model: each decoder runs WASM workers, and a pair per building ran the
   * browser out of WASM memory. The decoders are released once the last model has settled.
   */
  function loadBuildingModels(list: [BuildingDef, THREE.Group][]): void {
    if (!list.length) return;
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
    const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
    let pending = list.length;
    const settle = (): void => {
      if (--pending === 0) {
        draco.dispose();
        ktx2.dispose();
        // All in: one mesh per material per cell, small parts no shadow (spec 0035 #3, #6), the files' copies of the
        // same brass and stone made one first (spec 0056 E5).
        if (!disposed) {
          shareMaterials(models);
          mergeInteriors(models, STREET_CELL, bag);
          mergeStatic(models, { cell: STREET_CELL, ignoreNames: true, shadowMinRadius: STREET_SHADOW_MIN, bag, fold, casterLayer: MOON_CASTERS });
        }
      }
    };
    for (const [def, placeholder] of list) {
      loader.load(
        `models/${def.model}.glb`,
        (gltf) => {
          try {
            addBuildingModel(def, placeholder, gltf.scene);
          } finally {
            settle(); // after it is in: the last one in starts the merge
          }
        },
        undefined,
        (err) => {
          settle();
          console.warn(`Building model "${def.model}" failed to load; keeping the placeholder.`, err);
        },
      );
    }
  }

  function addBuildingModel(def: BuildingDef, placeholder: THREE.Group, model: THREE.Group): void {
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        bag.track(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          bag.track(m);
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) bag.track(v);
        }
      }
    });
    applyShopInteriors(def.model, model, bag); // the shops he can walk into: the room itself behind the glass
    applyInteriors(model, bag);
    resignModel(def, model, bag);
    if (disposed) {
      bag.dispose();
      return;
    }
    // Model origin = centre of the street-facing wall at ground level, facing +z.
    const north = def.maxZ <= 0;
    model.position.set((def.minX + def.maxX) / 2, 0, north ? def.maxZ : def.minZ);
    model.rotation.y = north ? 0 : Math.PI;
    models.add(model);
    placeholder.removeFromParent();
  }

  return {
    dogs,
    group,
    carModels,
    boxes,
    colliders,
    looseProps,
    spawnPoints: SPAWN_POINTS,
    lights,
    probes,
    setRain: (level) => {
      rain.setLevel(level);
      wet.setRain(level);
    },
    dock,
    whitlock,
    get blueHour() {
      return inRoom === null ? dawn : 0;
    },
    setAtmosphere: (fog, k) => {
      outdoorFog = fog;
      dawn = THREE.MathUtils.clamp(k, 0, 1);
      outdoorColour.copy(SKY_HORIZON).lerp(DAWN_FOG, dawn);
      hemi.color.copy(HEMI_NIGHT.sky).lerp(HEMI_DAWN.sky, dawn);
      hemi.groundColor.copy(HEMI_NIGHT.ground).lerp(HEMI_DAWN.ground, dawn);
      moonLight.color.copy(MOON_NIGHT).lerp(MOON_DAWN, dawn);
      if (inRoom === null) moonLight.intensity = moonAt(dawn);
      sky.setDawn(dawn);
      dock.setDawn(dawn);
      // Dense fog (the dock's) lies low and moves: height fog, the sky into it at the horizon, halos round the lamps.
      heavyFog = heightFogFor(fog);
      sky.setFog(heavyFog);
      halos.setFog(fog);
      dock.setFog(heavyFog);
      if (inRoom === null) FOG_UNIFORMS.fogHeight.value = heavyFog;
      if (inRoom === null) {
        const f = scene.fog as THREE.FogExp2;
        f.density = outdoorFog;
        f.color.copy(outdoorColour);
        (scene.background as THREE.Color).copy(outdoorColour);
        hemi.intensity = 1.25 - 0.15 * dawn; // the blue hour is no brighter than the night, only bluer
      }
    },
    trainCentre: () => ({ x: train.position.x + ((TRAIN.cars - 1) * (TRAIN.carLength + TRAIN.gap)) / 2, z: train.position.z }),
    fireLadder,
    backroom,
    bar,
    gunsmith,
    range,
    hotel,
    apartment,
    setRoom: (room) => {
      const on = room !== null;
      // The street's sky light, dimmer inside; the back room is darker still (its bulbs are what light it).
      hemi.intensity = !on ? 1.25 - 0.15 * dawn : room === 'backroom' ? 0.12 : room === 'office' ? 0.8 : room === 'flat' ? 0.15 : room === 'tunnel' ? 0.06 : room === 'hotel3' ? 0.1 : room === 'hotel' ? 0.14 : room === 'shaft' ? 0.3 : room === 'flat2' ? 0.15 : room === 'hall' ? 0.12 : room === 'hartsRoom' ? 0.12 : room === 'apartment' ? 0.15 : room === 'gunsmith' ? 0.14 : room === 'range' ? 0.08 : 0.35;
      moonLight.intensity = on ? 0 : moonAt(dawn);
      FOG_UNIFORMS.fogHeight.value = on ? 0 : heavyFog; // a room's own fog is plain
      rain.mesh.visible = !on;
      (scene.fog as THREE.FogExp2).density = on ? 0.03 : outdoorFog;
      (scene.fog as THREE.FogExp2).color.copy(on ? ROOM_FOG : outdoorColour);
      (scene.background as THREE.Color).copy(on ? ROOM_FOG : outdoorColour);
      sky.mesh.visible = !on;
      halos.points.visible = !on;
      streaks.mesh.visible = !on && streaks.count > 0;
      cards.mesh.visible = !on && cards.count > 0;
      office.setLit(room === 'office');
      for (const [id, r] of Object.entries(rooms)) r.setLit(id === room);
      inRoom = room;
      activeColliders = room ? (roomColliders.get(room) ?? streetColliders) : streetColliders;
      // Indoors the street's lights are off, and the moon's shadow keeps its last map (its light is at 0): no pass, and
      // no shader change (spec 0035 #3).
      pool.enabled = !on;
      // (Its map is drawn only by update, which runs outdoors.)
    },
    get activeColliders() {
      return activeColliders;
    },
    lightAt: (x, y, z) => {
      if (inRoom === null) return null;
      let sum = hemi.intensity * 0.5;
      for (const l of roomLamps.get(inRoom) ?? []) {
        if (!l.visible || l.intensity <= 0) continue;
        l.getWorldPosition(lampAt);
        const d = Math.hypot(lampAt.x - x, lampAt.y - y, lampAt.z - z);
        // three's own falloff: inverse power, cut off smoothly at its distance.
        const cut = l.distance > 0 ? Math.max(0, 1 - (d / l.distance) ** 4) ** 2 : 1;
        sum += (l.intensity * cut) / Math.max(1, d) ** l.decay;
      }
      return sum;
    },
    roomIds: ['office', ...(Object.keys(rooms) as RoomId[])],
    warmupRoots: (room) => {
      if (room === 'office') return [office.group];
      if (room) return [rooms[room].group];
      // The dock's far slabs too (the compile skips what is hidden); the next frame hides them again.
      dock.update(0, null);
      whitlock.update(0, null);
      return group.children.filter((c) => !indoorRoots.has(c) || c === hatch.group);
    },
    setQuality: (preset) => {
      moonLight.castShadow = preset.moonShadow;
      sky.setDetail(preset.skyDrift);
      rain.setDetail(preset.rainFull, preset.splashes);
      streaks.enabled = preset.groundDetail;
      whitlock.setFarCity(preset.farCityFull);
      whitlock.setLifeSize(...preset.streetLife);
      wet.setDetail(preset.groundDetail);
      setShopDetail(preset.groundDetail);
      BEAM_UNIFORMS.beamMist.value = preset.groundDetail ? 1 : 0;
      if (pool.size !== preset.lightPool) pool.resize(preset.lightPool);
      pool.enabled = inRoom === null;
    },
    update: (dt, focus, camera, frustum) => {
      if (!inRoom) {
        // The moon's shadow box, a little ahead of where he looks, in whole texels.
        moonAhead.set(0, 0, 0);
        if (camera) {
          camera.getWorldDirection(moonAhead);
          moonAhead.y = 0;
          if (moonAhead.lengthSq() > 1e-6) moonAhead.normalize().multiplyScalar(MOON.ahead);
        }
        // In 2 m steps (whole texels still), so walking doesn't move the box every frame (spec 0056 L3).
        snapToTexel(moonCentre.copy(focus).add(moonAhead).setY(0), moonStep, moonLight.target.position);
        moonLight.position.copy(moonLight.target.position).addScaledVector(MOON_DIR, MOON.distance);
        moonLight.target.updateMatrixWorld();
        const boxMoved = !moonWas.equals(moonLight.target.position);
        const running = dt > 0 && focus.distanceTo(focusWas) > MOON_EVERY_FRAME_SPEED * dt;
        moonOdd = !moonOdd;
        if (boxMoved || running || moonOdd) moonLight.shadow.needsUpdate = true;
        moonWas.copy(moonLight.target.position);
        focusWas.copy(focus);
        pool.update(dt, moonCentre.copy(focus).add(moonAhead.multiplyScalar(0.5)).setY(2), frustum ?? null);
      }
      probes.update(dt, !inRoom, camera);
      if (!inRoom) sky.update(dt);
      FOG_UNIFORMS.fogTime.value = (FOG_UNIFORMS.fogTime.value + dt) % 2000;
      BEAM_UNIFORMS.beamTime.value = (BEAM_UNIFORMS.beamTime.value + dt) % 1000; // the mist in the beams (spec 0056 A2)
      if (!inRoom) tickInteriors(dt); // the life in the street's windows
      // The river at the quay ripples only while he is near enough to see it (the east end).
      if (!inRoom && focus.x > 60 && focus.x < DOCK_X - 60) riverFlow((riverClock += dt));
      // The rain stops under what is overhead (spec 0056 P1): its roof map is drawn from the scenery here, not the sky.
      rain.update(dt, focus, { renderer, scene, root: group, skip: rainSkip });
      wet.update(dt * RAIN_CLOCK.scale, rain.roof);
      // What smoke, steam and the rain's splashes are lit by (particles.ts): the pool outdoors, the room's own lamps in it.
      lightParticles(inRoom ? (roomLamps.get(inRoom) ?? []) : pool.group.children, focus, (scene.fog as THREE.FogExp2).color);
      if (!inRoom) {
        const density = (scene.fog as THREE.FogExp2).density;
        halos.update(density);
        if (camera) streaks.update(dt, camera.position, density);
        if (camera) cards.update(camera.position, density);
      }
      // The dock's own clock (its searchlight, water and mist) runs only while he is there: it is 300 m past the fog.
      // With the camera, it hides what of it is past the fog from here.
      if (!inRoom && focus.x > DOCK_X - 60 && focus.x < DOCK_X + 400) {
        dock.update(dt, camera);
        const sl = dock.searchlight.light;
        pool.move(sl, sl.position.x, sl.position.y, sl.position.z);
      } else dock.beam.visible = false; // (it is in the soft layer, not the dock's group)
      // The Whitlock's clock (the patrol car's lamp, its windows) only while he is there.
      if (!inRoom && focus.x > WX - 120) {
        whitlock.update(dt, camera);
        // Over its roofs the street's fog thins, so the city carries to the horizon (whitlock-skyline.ts).
        if (camera) (scene.fog as THREE.FogExp2).density = outdoorFog * fogLift(camera.position.y);
      } else if (!inRoom) whitlock.group.visible = false; // (the warm-up shows it all; its far city would stand over the dock)
      office.update(dt);
      fireLadder.update(dt);
      for (const r of roomList) r.update(dt);
      subway.update(dt);
      train.position.x += TRAIN.speed * dt;
      if (train.position.x > EL_RUN.east - TRAIN.cars * (TRAIN.carLength + TRAIN.gap)) train.position.x = EL_RUN.west + TRAIN.carLength;
      flickerTimer -= dt;
      if (flickerTimer <= 0 && !lampFor.get(flicker)?.broken) {
        const off = Math.random() < 0.35;
        flicker.light.intensity = off ? flicker.baseIntensity * 0.08 : flicker.baseIntensity;
        flickerMat.emissiveIntensity = off ? 0.2 : 2.6;
        flickerTimer = off ? 0.05 + Math.random() * 0.12 : 0.2 + Math.random() * 2.5;
      }
    },
    dispose: () => {
      disposed = true;
      parked.traverse((o) => farModels.remove(o));
      scene.remove(group);
      rain.dispose();
      wet.dispose();
      halos.dispose();
      streaks.dispose();
      cards.dispose();
      pool.dispose();
      probes.dispose();
      bag.dispose();
    },
  };
}
