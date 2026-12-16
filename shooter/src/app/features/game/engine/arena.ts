import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { Aabb, Vec2 } from './collision';
import { createBuildings } from './map/buildings';
import { loadCarModels } from './map/cars';
import { applyInteriors } from './map/interiors';
import { resignModel } from './map/resign';
import { buildAvenue, buildSideStreet } from './map/avenue';
import { holedPlane, place, ResourceBag } from './map/kit';
import {
  BuildingDef,
  collisionBoxes,
  CURB,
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
import { buildFlat } from './map/rooms/flat';
import { buildFlat2 } from './map/rooms/flat2';
import { buildHall } from './map/rooms/hall';
import { buildHartsRoom } from './map/rooms/harts-room';
import { buildShaft } from './map/rooms/shaft';
import { buildHotel, Hotel } from './map/rooms/hotel';
import { buildHotelFloor } from './map/rooms/hotel-floor';
import { buildTunnel, buildYardHatch } from './map/rooms/tunnel';
import type { RoomId } from './map/rooms';
import type { Room } from './map/rooms/room-kit';
import { Lamp, PropFactory } from './map/props';
import { Rain } from './map/rain';
import { createRoad } from './map/road';
import { addStoryDressing } from './map/story-dressing';
import { addStreetDogs, type StreetDogs } from './map/street-dogs';
import { FireLadder } from './map/fire-ladder';
import { asphaltTexture, chainLinkTexture, sidewalkTexture } from './map/textures';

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
  hotel: Hotel;
  /** Lamps a bullet can put out (spec 0025), the street's and the rooms'; and whether a spot is in their light. */
  lights: LightSet;
  /** The two dogs by the diner's doorway: the engine moves them, with everyone on foot to keep clear of. */
  dogs: StreetDogs;
  /** Per-frame ambience: rain follows `focus`, a lamp flickers, the train runs. */
  update(dt: number, focus: THREE.Vector3): void;
  dispose(): void;
}

const STREET_LEN = HALF_LEN * 2 + 20;
const TRAIN = { cars: 4, carLength: 13, gap: 0.8, speed: 16, span: 170 };

/** Builds Delancey Street (spec 0004). */
export function createArena(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Arena {
  const bag = new ResourceBag();
  const group = new THREE.Group();
  let disposed = false;

  // ---------------------------------------------------------------- sky, fog, light
  scene.background = new THREE.Color(0x070a12);
  scene.fog = new THREE.FogExp2(0x0a0f1a, 0.016);

  const hemi = new THREE.HemisphereLight(0x6a7ca8, 0x1e1812, 1.25);
  const moonLight = new THREE.DirectionalLight(0x9fb2ff, 1.25);
  moonLight.position.set(-60, 120, -80);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(4096, 4096);
  const sc = moonLight.shadow.camera;
  sc.left = sc.bottom = -110;
  sc.right = sc.top = 110;
  sc.near = 1;
  sc.far = 320;
  moonLight.shadow.bias = -0.0006;
  moonLight.shadow.normalBias = 0.03;
  group.add(hemi, moonLight);

  const moon = new THREE.Mesh(
    bag.track(new THREE.SphereGeometry(3.6, 24, 16)),
    bag.track(new THREE.MeshBasicMaterial({ color: 0xc9d3e8, fog: false })),
  );
  moon.position.set(-70, 85, -150);
  group.add(moon);

  // ---------------------------------------------------------------- ground, sidewalks, river
  const asphalt = bag.track(asphaltTexture());
  const groundMat = bag.track(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.38, metalness: 0.05 }));
  const groundDepth = 82;
  // The subway's stairwell goes down through the ground and the north sidewalk (spec 0021).
  const well = [{ x0: SUBWAY.x0, x1: SUBWAY.x1, z0: SUBWAY.z0, z1: SUBWAY.z1 }];
  const gx = (STREET_LEN + 60) / 2;
  const ground = place(group, bag.track(holedPlane(-gx, gx, -1 - groundDepth / 2, -1 + groundDepth / 2, 8, well)), groundMat, 0, 0, 0, { shadow: false });
  ground.name = 'ground';

  const river = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(STREET_LEN + 200, 120).rotateX(-Math.PI / 2)),
    bag.track(new THREE.MeshStandardMaterial({ color: 0x0b1624, roughness: 0.08, metalness: 0.6 })),
  );
  river.position.set(0, -0.6, -42 - 60);
  group.add(river);

  const slab = bag.track(sidewalkTexture());
  const walkMat = bag.track(new THREE.MeshStandardMaterial({ map: slab, roughness: 0.85 }));
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const SIDEWALK_Y = 0.1;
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
  const { envMap } = createRoad(group, bag, renderer, { length: STREET_LEN, sidewalkY: SIDEWALK_Y, halfLen: HALF_LEN, southGap: sideGap });
  // The avenue across the open west end, and its bridge (spec 0018).
  buildAvenue(group, bag, { asphalt: groundMat, walk: walkMat, chainLink: bag.track(chainLinkTexture()), sidewalkY: SIDEWALK_Y });
  buildSideStreet(group, bag, { asphalt: groundMat, walk: walkMat, sidewalkY: SIDEWALK_Y });
  const subway = buildSubwayEntrance(group, bag, envMap);

  // ---------------------------------------------------------------- buildings, fences, lamps, props
  const placeholders = createBuildings(group, bag);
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

  addStoryDressing(group, bag, link);
  const dogs = addStreetDogs(group, bag, SIDEWALK_Y);
  const fireLadder = new FireLadder(bag);
  group.add(fireLadder.group);

  const factory = new PropFactory(bag);
  const lamps: Lamp[] = [...LAMPS, ...AVENUE_LAMPS].map((l) => factory.lamp(group, l.x, l.z));
  // Each lamp's glass can be shot out (spec 0025): a hitbox round the lantern, over the pole's own collision box.
  const lights = new LightSet(bag.track(new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.3, metalness: 0.4 })));
  const lampFor = new Map<Lamp, ShootableLight>();
  const hitboxMat = bag.track(new THREE.MeshBasicMaterial());
  const lightHitboxes: THREE.Object3D[] = [];
  [...LAMPS, ...AVENUE_LAMPS].forEach((p, i) => {
    const lamp = lamps[i];
    const l = lights.add({ x: p.x, z: p.z, reach: 7, light: lamp.light, base: lamp.baseIntensity, glows: [lamp.lantern], pool: lamp.pool, broken: false });
    lampFor.set(lamp, l);
    lightHitboxes.push(lightHitbox(l, new THREE.Vector3(p.x, 4.55, p.z), new THREE.Vector3(0.55, 0.65, 0.55), unit, hitboxMat));
  });
  const looseProps: Arena['looseProps'] = [];
  const cars: { root: THREE.Group; variant: number }[] = [];
  for (const p of PROPS) {
    const root = factory.build(group, p);
    if (LOOSE_PROPS.has(p.kind)) looseProps.push({ kind: p.kind, root });
    if (p.kind === 'car') cars.push({ root, variant: p.variant ?? 0 });
  }
  // 90s cars (spec 0010) replace the procedural placeholders once loaded.
  const carModels = loadCarModels(cars, envMap, bag, () => disposed);

  // ---------------------------------------------------------------- elevated railway + train (spec 0004 D-5)
  const stone = bag.track(new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.95 }));
  const steel = bag.track(new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.5, metalness: 0.8 }));
  const { z: rz, deckY, width: rw } = RAILWAY;
  const railLen = STREET_LEN + 120;
  place(group, unit, stone, 0, deckY - 0.6, rz, { sx: railLen, sy: 1.2, sz: rw });
  for (const s of [-1, 1]) {
    place(group, unit, stone, 0, deckY + 0.4, rz + s * (rw / 2 - 0.2), { sx: railLen, sy: 0.8, sz: 0.4 });
    place(group, unit, steel, 0, deckY + 0.08, rz + s * 0.75, { sx: railLen, sy: 0.16, sz: 0.12 });
  }
  const deckLampMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffb347, emissiveIntensity: 2.2 }));
  for (let x = -railLen / 2 + 6; x < railLen / 2; x += 12) {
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
  train.position.set(-TRAIN.span, deckY, rz);
  group.add(train);

  // ---------------------------------------------------------------- collision + raycast proxies
  const office = buildOffice(bag);
  group.add(office.group);
  // The rooms off the street (spec 0025), each far off on its own, shown only while he's in it.
  const backroom = buildBackroom(bag);
  const bar = buildBar(bag);
  const hotel = buildHotel(bag);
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
  };
  // Where the tunnel comes up: the hatch in the Eye's yard (spec 0025).
  const hatch = buildYardHatch(bag);
  group.add(hatch.group);
  const roomList = Object.values(rooms);
  for (const r of roomList) {
    group.add(r.group);
    for (const s of r.shootable) lights.add(s.light);
  }
  const boxes = [...collisionBoxes(), ...office.boxes, ...roomList.flatMap((r) => r.boxes), ...hatch.boxes];
  const proxyMat = bag.track(new THREE.MeshBasicMaterial());
  const colliders: THREE.Object3D[] = [ground, ...office.colliders, ...lightHitboxes, ...roomList.flatMap((r) => r.colliders)];
  for (const b of collisionBoxes()) {
    const proxy = new THREE.Mesh(unit, proxyMat);
    proxy.visible = false; // raycasts still hit invisible meshes
    proxy.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
    proxy.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    proxy.updateMatrixWorld();
    group.add(proxy);
    colliders.push(proxy);
  }

  const rain = new Rain();
  group.add(rain.mesh);

  scene.add(group);

  // Flickering lamp state.
  const flicker = lamps[6];
  const flickerMat = bag.track((flicker.lantern.material as THREE.MeshStandardMaterial).clone());
  flicker.lantern.material = flickerMat; // own material so only this lantern flickers
  let flickerTimer = 0;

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
      }
    };
    for (const [def, placeholder] of list) {
      loader.load(
        `models/${def.model}.glb`,
        (gltf) => {
          settle();
          addBuildingModel(def, placeholder, gltf.scene);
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
    group.add(model);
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
    trainCentre: () => ({ x: train.position.x + ((TRAIN.cars - 1) * (TRAIN.carLength + TRAIN.gap)) / 2, z: train.position.z }),
    fireLadder,
    backroom,
    bar,
    hotel,
    setRoom: (room) => {
      const on = room !== null;
      // The street's sky light, dimmer inside; the back room is darker still (its bulbs are what light it).
      hemi.intensity = !on ? 1.25 : room === 'backroom' ? 0.12 : room === 'office' ? 0.8 : room === 'flat' ? 0.15 : room === 'tunnel' ? 0.06 : room === 'hotel3' ? 0.1 : room === 'hotel' ? 0.14 : room === 'shaft' ? 0.3 : room === 'flat2' ? 0.15 : room === 'hall' ? 0.12 : room === 'hartsRoom' ? 0.12 : 0.35;
      moonLight.intensity = on ? 0 : 1.25;
      rain.mesh.visible = !on;
      (scene.fog as THREE.FogExp2).density = on ? 0.03 : 0.016;
      office.setLit(room === 'office');
      for (const [id, r] of Object.entries(rooms)) r.setLit(id === room);
    },
    update: (dt, focus) => {
      rain.update(dt, focus);
      office.update(dt);
      fireLadder.update(dt);
      for (const r of roomList) r.update(dt);
      subway.update(dt);
      train.position.x += TRAIN.speed * dt;
      if (train.position.x > TRAIN.span) train.position.x = -TRAIN.span - TRAIN.cars * TRAIN.carLength;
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
      scene.remove(group);
      rain.dispose();
      bag.dispose();
    },
  };
}
