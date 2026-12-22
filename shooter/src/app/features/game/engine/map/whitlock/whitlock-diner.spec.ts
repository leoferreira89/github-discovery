import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { buildWhitlock, type Whitlock } from './whitlock';
import { DINER, DINER_SPOTS, dinerBoxes, inDiner, modelTris } from './whitlock-diner';
import { ZONE_IDS } from './whitlock-kit';
import { whitlockBoxes, wx, YAW } from './whitlock-layout';

/** The diner's people (ped GLBs, 2026-12-21): Gus and two customers, cut down for here (tools/blender/diner_props.sh). */
const PEOPLE_TRIS = 3 * 10_000;

function build(kit: false | 'boxes' = false): Whitlock {
  return buildWhitlock(new ResourceBag(), { envMap: null, chainLink: new THREE.Texture(), wetMat: new THREE.MeshStandardMaterial(), shadowMinRadius: 1.5, kit });
}

/** A camera at a point (local x), looking along yaw, `pitch` up. */
function camAt(x: number, y: number, z: number, yaw: number, pitch = 0): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  cam.position.set(wx(x), y, z);
  cam.rotation.set(pitch, yaw, 0, 'YXZ');
  cam.updateMatrixWorld();
  return cam;
}

const shown = (o: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

/** Draws and triangles in view (as whitlock.spec.ts counts them), the kit's triangles of every shown zone added. */
function drawn(map: Whitlock, cam: THREE.PerspectiveCamera, kit = true): { calls: number; tris: number } {
  map.group.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const sphere = new THREE.Sphere();
  let calls = 0;
  let tris = 0;
  map.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m.isMesh || (o as THREE.Points).isPoints) || !shown(o)) return;
    const bm = m as unknown as THREE.BatchedMesh;
    if (bm.isBatchedMesh) {
      calls++;
      const mtx = new THREE.Matrix4();
      for (let i = 0; i < bm.instanceCount; i++) {
        if (!bm.getVisibleAt(i)) continue;
        const gi = bm.getGeometryIdAt(i);
        bm.getBoundingSphereAt(gi, sphere);
        if (!frustum.intersectsSphere(sphere.applyMatrix4(bm.getMatrixAt(i, mtx)).applyMatrix4(o.matrixWorld))) continue;
        tris += bm.getGeometryRangeAt(gi).count / 3;
      }
      return;
    }
    const g = m.geometry;
    const im = m as unknown as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      if (!im.boundingSphere) im.computeBoundingSphere();
      sphere.copy(im.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    } else {
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    }
    if (o.frustumCulled && !frustum.intersectsSphere(sphere)) return;
    calls++;
    const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    tris += im.isInstancedMesh ? n * im.count : n;
  });
  if (kit) for (const id of ZONE_IDS) if ((map.group.getObjectByName(`whitlock-${id}`) as THREE.Object3D).visible) tris += map.kitTris(id);
  return { calls, tris };
}

/** Inside, from his eye, round the room; from the pavement into it; from the road; the bakery's window. */
const VIEWS: { name: string; at: [number, number, number]; yaw: number; pitch?: number; models: number }[] = [
  { name: 'in the door, down the counter', at: [57.0, 1.7, 8.0], yaw: -Math.PI / 2 - 0.5, models: 1 },
  { name: 'at the counter, to Gus', at: [57.2, 1.7, 9.6], yaw: Math.PI, models: 1 },
  { name: 'in the aisle, west', at: [64.5, 1.7, 8.8], yaw: Math.PI / 2, models: 1 },
  { name: 'in the aisle, out of the window', at: [61.0, 1.7, 9.4], yaw: 0, pitch: -0.05, models: 1 },
  { name: 'in the aisle, to the back bar', at: [61.0, 1.7, 8.2], yaw: Math.PI, models: 1 },
  { name: 'over his shoulder in the aisle, east', at: [57.6, 2.3, 8.6], yaw: -Math.PI / 2, pitch: -0.25, models: 1 },
  { name: 'pavement, into the window', at: [61.0, 1.7, 3.5], yaw: Math.PI, models: 1 },
  { name: 'road, at the diner', at: [60.0, 2.2, -1.0], yaw: Math.PI + 0.3, models: 1 },
  { name: 'pavement, the bakery window', at: [5.0, 1.7, 3.5], yaw: Math.PI, models: 0 },
];

/**
 * The triangles a view of the diner may cost (the map's 160k, whitlock.spec.ts, raised for these views only, consciously
 * and flagged: 2026-12-21). The street is ~115-130k from here before the diner (its kit counted whole, as its zones are
 * drawn whole); the room is ~18k, its models ~34k (cut down from 120k). With the shopfront out of view, nothing outside
 * is drawn (dinerSight): at the counter, to Gus, the views are ~50k.
 */
const LIMIT = 185_000;

describe('the Linden Diner (map 3, 2026-12-21)', () => {
  it('draws its room near it, its fake room from further off', () => {
    const map = build();
    const room = map.group.getObjectByName('whitlock-diner-room') as THREE.Object3D;
    const cards = map.group.getObjectByName('whitlock-diner-cards') as THREE.Object3D;
    map.update(0, camAt(60, 1.7, 9, 0));
    expect(room.visible && !cards.visible).toBe(true);
    expect(map.diner.open).toBe(true);
    map.update(0, camAt(20, 1.7, 3, YAW.east));
    expect(!room.visible && cards.visible).toBe(true);
    map.update(0, camAt(42, 14, -18, YAW.east));
    expect(room.visible).toBe(false);
  });

  it('holds every view of it to its limit of triangles and 110 draw calls, its models in', () => {
    // Draws with the kit's pieces in (as boxes); triangles with its real ones (as whitlock.spec.ts counts them).
    const boxed = build('boxes');
    const map = build();
    const report: string[] = [];
    const over: string[] = [];
    for (const v of VIEWS) {
      const cam = camAt(...v.at, v.yaw, v.pitch ?? 0);
      map.update(0, cam);
      boxed.update(0, cam);
      // The models are one draw for each list (they load in the game only). The people (characters, as the player and
      // the officers: not the map's) are three more draws and PEOPLE_TRIS, given here only.
      const tris = drawn(map, cam).tris + (v.models ? modelTris('diner') : modelTris('bakery'));
      const calls = drawn(boxed, cam, false).calls + 1;
      report.push(`${v.name}: ${calls} / ${Math.round(tris / 1000)}k${v.models ? ` (+${PEOPLE_TRIS / 1000}k people)` : ''}`);
      if (tris >= LIMIT || calls > 110) over.push(v.name);
    }
    expect(over, report.join('; ')).toEqual([]);
  });

  it('is closed all round from inside: every look out stops at its walls, its ceiling, its floor or its glass', { timeout: 30_000 }, () => {
    const map = build('boxes');
    map.update(0, camAt(60, 1.7, 9, 0));
    map.group.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    map.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !shown(m)) return;
      const mat = m.material as THREE.Material;
      if (mat.transparent && mat.blending === THREE.AdditiveBlending) return;
      meshes.push(m);
    });
    const rc = new THREE.Raycaster();
    const holes: string[] = [];
    for (const [x, y, z] of [
      [56.6, 1.7, 9.5],
      [60.5, 1.2, 8.6],
      [64.8, 2.4, 9.2],
      [61.0, 0.6, 9.8],
      [58.4, 2.9, 8.0],
    ] as const) {
      const o = new THREE.Vector3(wx(x), y, z);
      for (let i = 0; i < 400; i++) {
        // A spiral of directions over the whole sphere.
        const k = (i + 0.5) / 400;
        const phi = Math.acos(1 - 2 * k);
        const th = Math.PI * (1 + Math.sqrt(5)) * i;
        const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
        rc.set(o, dir);
        const hit = rc.intersectObjects(meshes, false)[0];
        const p = hit?.point;
        const lx = p ? p.x - wx(0) : 0;
        if (!p || lx < 55 || lx > 66 || p.z < 6.2 || p.z > 16.5 || p.y < -0.01 || p.y > DINER.ceiling + 0.02) holes.push(`from ${x},${y},${z} dir ${dir.toArray().map((n) => n.toFixed(2))}: ${p ? `${lx.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} ${hit.object.name}` : 'nothing'}`);
      }
    }
    expect(holes.slice(0, 10), `${holes.length} rays out`).toEqual([]);
  });

  it('lets him walk in off the pavement to the counter and the booth, and keeps him out from behind the counter', () => {
    const boxes = [...dinerBoxes(), ...whitlockBoxes()];
    const blocked = (lx: number, z: number, y = DINER.floor, r = 0.3): boolean =>
      boxes.some((b) => wx(lx) + r > b.minX && wx(lx) - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && y + 1.7 > b.minY && y + 0.3 < b.maxY);
    // In through the entry and the door (the step up onto its floor is under his step).
    for (let z = 5.0; z <= 9.5; z += 0.1) expect(blocked(56.95, z), `door z ${z.toFixed(1)}`).toBe(false);
    for (let x = 56.95; x <= 64.5; x += 0.1) expect(blocked(x, 8.8), `aisle x ${x.toFixed(1)}`).toBe(false);
    expect(blocked(DINER_SPOTS.counter.x, DINER_SPOTS.counter.z)).toBe(false);
    expect(blocked(DINER_SPOTS.booth.x, DINER_SPOTS.booth.z)).toBe(false);
    // Behind the counter (it runs from the bakery case to the east wall, no gap), through the glass, the walls: no.
    for (let x = DINER.x0 + 0.05; x < DINER.x1; x += 0.05) expect(blocked(x, 10.95, DINER.floor, 0.02), `counter x ${x.toFixed(2)}`).toBe(true);
    expect(blocked(60, 6.2)).toBe(true);
    expect(blocked(55.1, 9)).toBe(true);
    // He stands on its floor.
    expect(boxes.some((b) => wx(60) > b.minX && wx(60) < b.maxX && 9 > b.minZ && 9 < b.maxZ && Math.abs(b.maxY - DINER.floor) < 0.01)).toBe(true);
    expect(inDiner(60, DINER.floor, 9)).toBe(true);
    expect(inDiner(57, DINER.floor, 6.8)).toBe(false);
  });

  it('swings its door open for him, and shut behind him', () => {
    const map = build();
    const door = map.group.getObjectByName('diner-door') as THREE.Object3D;
    const cam = camAt(57, 1.7, 4, Math.PI);
    map.diner.visitor(wx(56.95), 7.0);
    let opened = 0;
    for (let i = 0; i < 60; i++) {
      map.update(1 / 60, cam);
      if (map.diner.opened) opened++;
    }
    expect(door.rotation.y).toBeGreaterThan(1.2);
    expect(opened).toBe(1);
    map.diner.visitor(wx(56.95), 3.0);
    for (let i = 0; i < 120; i++) map.update(1 / 60, cam);
    expect(door.rotation.y).toBeCloseTo(0);
  });
});
