import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { mergeStatic } from '../static-batch';
import { buildWhitlock, type Whitlock } from './whitlock';
import { HER_FLOOR, LANDINGS, ROOF, ROOF2, ROOF3, WHITLOCK_LAMPS, WHITLOCK_SPOTS, WHITLOCK_ZONES, wx, YAW } from './whitlock-layout';

/** Builds the Whitlock's scene graph (no renderer: the canvases come back empty here). */
function build(): { bag: ResourceBag; map: Whitlock } {
  const bag = new ResourceBag();
  const map = buildWhitlock(bag, { envMap: null, chainLink: new THREE.Texture(), wetMat: new THREE.MeshStandardMaterial(), shadowMinRadius: 1.5 });
  return { bag, map };
}

/** The game's camera (hip fov, 16:9, 250 m), over his shoulder `back` m behind where he stands, looking along `yaw`. */
function cameraAt(p: { x: number; y: number; z: number }, yaw: number, back = 4): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  cam.position.set(p.x - fx * back, p.y + 2.4, p.z - fz * back);
  cam.lookAt(p.x + fx * 10, p.y + 1.6, p.z + fz * 10);
  cam.updateMatrixWorld();
  return cam;
}

const isDraw = (o: THREE.Object3D): boolean => (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite;

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** What the camera's frustum lets through of what is shown: draw calls and triangles (the main pass, no shadows). */
function drawn(map: Whitlock, cam: THREE.PerspectiveCamera): { calls: number; tris: number } {
  map.group.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const sphere = new THREE.Sphere();
  let calls = 0;
  let tris = 0;
  map.group.traverse((o) => {
    if (!isDraw(o) || !shown(o)) return;
    const m = o as THREE.Mesh;
    const g = m.geometry;
    if ((m as unknown as THREE.InstancedMesh).isInstancedMesh) {
      const im = m as unknown as THREE.InstancedMesh;
      if (!im.boundingSphere) im.computeBoundingSphere();
      sphere.copy(im.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    } else {
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    }
    if (o.frustumCulled && !frustum.intersectsSphere(sphere)) return;
    calls++;
    const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    tris += (m as unknown as THREE.InstancedMesh).isInstancedMesh ? n * (m as unknown as THREE.InstancedMesh).count : n;
  });
  return { calls, tris };
}

const zone = (id: string): (typeof WHITLOCK_ZONES)[number] => WHITLOCK_ZONES.find((z) => z.id === id) as (typeof WHITLOCK_ZONES)[number];

/** The views the budget is held to: where he starts each step, and along the map from its ends and its roofs. */
const VIEWS: { name: string; at: { x: number; y: number; z: number }; yaw: number; back?: number }[] = [
  { name: 'avenue start, east along the map', at: zone('avenue').start, yaw: YAW.east },
  { name: 'avenue, at the cordon, north', at: { x: wx(40), y: 0, z: 2.5 }, yaw: YAW.north },
  { name: 'avenue, east end, west along the map', at: { x: wx(84), y: 0.12, z: -5 }, yaw: YAW.west },
  { name: 'avenue, far pavement, the north row', at: { x: wx(56), y: 0.12, z: 5 }, yaw: YAW.north - 0.5 },
  { name: 'alley start (the mouth), north', at: zone('alley').start, yaw: YAW.north },
  { name: 'alley, east along it', at: { x: wx(26), y: 0, z: -22.5 }, yaw: YAW.east },
  { name: 'alley, west along it', at: { x: wx(62), y: 0, z: -22.5 }, yaw: YAW.west },
  { name: 'escape, first landing, east', at: zone('escape').start, yaw: YAW.east },
  { name: 'top landing, her window', at: WHITLOCK_SPOTS.windowOut, yaw: YAW.north, back: 1.2 },
  { name: 'top landing, along the alley', at: { x: wx(42), y: LANDINGS[2], z: -20.7 }, yaw: YAW.west, back: 2 },
  { name: 'inside her rooms (start), south', at: zone('rooms').start, yaw: YAW.south, back: 0.6 },
  { name: 'inside her bedroom, west to the wardrobe', at: { x: wx(40.5), y: HER_FLOOR, z: -16.5 }, yaw: YAW.west, back: 1.2 },
  { name: 'inside her kitchen, east', at: { x: wx(43.5), y: HER_FLOOR, z: -17 }, yaw: YAW.east, back: 1 },
  { name: 'inside her living room, west', at: { x: wx(46), y: HER_FLOOR, z: -10 }, yaw: YAW.west, back: 2 },
  { name: 'inside her living room, east', at: { x: wx(34), y: HER_FLOOR, z: -10 }, yaw: YAW.east, back: 2 },
  { name: 'Whitlock roof, east', at: zone('roofs').start, yaw: YAW.east },
  { name: 'Whitlock roof, south over the avenue', at: { x: wx(40), y: ROOF, z: -10 }, yaw: YAW.south },
  { name: 'Linden Arms roof, east', at: { x: wx(53), y: ROOF2, z: -13 }, yaw: YAW.east },
  { name: 'Mercantile roof, west along the map', at: { x: wx(76), y: ROOF3, z: -13 }, yaw: YAW.west },
  { name: 'Mercantile roof, to its stairhead', at: { x: wx(70), y: ROOF3, z: -15 }, yaw: YAW.east + 0.6 },
];

describe('The Whitlock scenery (map 3)', () => {
  it('builds one lamp per layout lamp, with no shadow-casting light and nothing but point lights', () => {
    const { map } = build();
    expect(map.lamps.length).toBe(WHITLOCK_LAMPS.length);
    const lights: THREE.Light[] = [];
    map.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights.push(o as THREE.Light);
    });
    expect(lights.every((l) => l instanceof THREE.PointLight && !l.castShadow)).toBe(true);
    expect(lights.length).toBe(WHITLOCK_LAMPS.length);
    map.lamps.forEach((l, i) => {
      expect(l.light.intensity).toBe(l.base);
      expect(l.hitCentre.x).toBeCloseTo(WHITLOCK_LAMPS[i].x);
      expect(l.hitCentre.z).toBeCloseTo(WHITLOCK_LAMPS[i].z);
      // The glass is where the layout says, give or take its mount.
      const p = l.glass.getWorldPosition(new THREE.Vector3());
      expect(p.distanceTo(l.hitCentre)).toBeLessThan(0.2);
    });
  });

  it('keeps its materials few, its meshes few, and batches what is static', () => {
    const { map } = build();
    const materials = new Set<THREE.Material>();
    let meshes = 0;
    map.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!isDraw(o)) return;
      meshes++;
      const mat = m.material;
      for (const x of Array.isArray(mat) ? mat : [mat]) materials.add(x);
    });
    expect(materials.size).toBeLessThan(40);
    expect(meshes).toBeLessThan(200);
    // The street's pass (as arena.ts runs it) finds nothing more to merge.
    const stats = mergeStatic(map.group, { keep: new Set(map.keep), cell: 60, shadowMinRadius: 1.5 });
    expect(stats.merged).toBe(0);
  });

  // As built (main pass, frustum only): the avenue 67 calls / 43k triangles looking along it; the alley 50 / 22k; the
  // first landing 57 / 37k; the top landing 73 / 63k (her rooms and the avenue through them); inside her rooms 62-86 /
  // 48-64k; the roofs 49-101 / 44-62k (the most: the Mercantile's, looking back along the whole map).
  it('holds every view to 70k triangles and about 110 draw calls', () => {
    const { map } = build();
    for (const v of VIEWS) {
      const cam = cameraAt(v.at, v.yaw, v.back);
      map.update(0, cam);
      const d = drawn(map, cam);
      expect(d.tris, v.name).toBeLessThan(70_000);
      expect(d.calls, v.name).toBeLessThanOrEqual(110);
    }
  });

  it('shows her rooms from inside and from her window, the fake windows from outside', () => {
    const { map } = build();
    const rooms = map.group.getObjectByName('whitlock-rooms') as THREE.Object3D;
    const fakes = map.group.getObjectByName('whitlock-her-windows') as THREE.Object3D;
    map.update(0, cameraAt(zone('rooms').start, YAW.south, 0.6));
    expect(rooms.visible).toBe(true);
    expect(fakes.visible).toBe(false);
    map.update(0, cameraAt(WHITLOCK_SPOTS.windowOut, YAW.north, 1.2));
    expect(rooms.visible).toBe(true);
    map.update(0, cameraAt(zone('avenue').start, YAW.east));
    expect(rooms.visible).toBe(false);
    expect(fakes.visible).toBe(true);
    expect((map.group.getObjectByName('whitlock-alleyE') as THREE.Object3D).visible).toBe(false);
    map.update(0, cameraAt(zone('roofs').start, YAW.east));
    expect((map.group.getObjectByName('whitlock-roofLow') as THREE.Object3D).visible).toBe(true);
    map.update(0, null);
    for (const id of ['shell', 'streetW', 'streetE', 'alleyW', 'alleyE', 'roofLow', 'roofHigh', 'rooms', 'beyond', 'far']) {
      expect((map.group.getObjectByName(`whitlock-${id}`) as THREE.Object3D).visible, id).toBe(true);
    }
  });

  it('works the ladder, the rug, the board, the window; the notebook and the broom', () => {
    const { map } = build();
    const ladder = map.group.getObjectByName('whitlock-drop-ladder') as THREE.Object3D;
    expect(ladder.position.y).toBeGreaterThan(2.5);
    map.setLadder(1);
    expect(ladder.position.y).toBeCloseTo(0);
    expect(ladder.position.x).toBeCloseTo(WHITLOCK_SPOTS.ladder.x);
    map.setLadder(0.5);
    expect(ladder.position.y).toBeGreaterThan(1);

    const rug = map.group.getObjectByName('whitlock-rug') as THREE.Object3D;
    const moved = map.group.getObjectByName('whitlock-rug-moved') as THREE.Object3D;
    expect(rug.visible && !moved.visible).toBe(true);
    map.setRug(true);
    expect(!rug.visible && moved.visible).toBe(true);

    expect(map.notebook.visible).toBe(false);
    map.setBoard(true);
    expect(map.notebook.visible).toBe(true);
    // Taken: the chapter hides it; down and up again, the slot is empty.
    map.notebook.visible = false;
    map.setBoard(false);
    map.setBoard(true);
    expect(map.notebook.visible).toBe(false);

    const sash = map.group.getObjectByName('whitlock-her-sash') as THREE.Object3D;
    const y0 = sash.position.y;
    map.setWindow(true);
    expect(sash.position.y).toBeGreaterThan(y0 + 0.5);
    map.setWindow(false);
    expect(sash.position.y).toBeCloseTo(y0);

    const b = map.broom.getWorldPosition(new THREE.Vector3());
    expect(Math.hypot(b.x - WHITLOCK_SPOTS.broom.x, b.z - WHITLOCK_SPOTS.broom.z)).toBeLessThan(1);
    expect(map.keep).toContain(map.broom);
    expect(map.keep).toContain(map.notebook);
  });

  it('has its ground under his feet: the avenue, the alley, her floor and the three roofs', () => {
    const { map } = build();
    map.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    for (const [x, z, y] of [
      [wx(20), 0, 0.06],
      [wx(20), -5, 0.12],
      [wx(40), -22.5, 0],
      [wx(40), -10, HER_FLOOR],
      [wx(40), -10, ROOF],
      [wx(57), -13, ROOF2],
      [wx(72), -14, ROOF3],
    ] as const) {
      ray.set(new THREE.Vector3(x, y + 1, z), down);
      const hit = ray.intersectObjects(map.ground, false)[0];
      expect(hit, `${x - wx(0)},${z}`).toBeDefined();
      expect(hit.point.y).toBeCloseTo(y, 1);
    }
  });

  it('allocates nothing per frame in update()', () => {
    const { map } = build();
    const cam = cameraAt(zone('avenue').start, YAW.east);
    map.update(1 / 60, cam);
    const before = map.group.children.length;
    for (let i = 0; i < 120; i++) map.update(1 / 60, cam);
    expect(map.group.children.length).toBe(before);
  });
});
