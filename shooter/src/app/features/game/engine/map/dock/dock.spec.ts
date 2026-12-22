import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { mergeStatic } from '../static-batch';
import { buildDock, SL_CASTERS, type Dock } from './dock';
import { HIDE_DEPTH, SHOW_DEPTH } from './dock-cull';
import { DOCK_GATES, DOCK_LAMPS, DOCK_ZONES, dx } from './dock-layout';

/** Builds the dock's scene graph (no renderer: the canvases come back empty here) and runs it a little. */
function build() {
  const bag = new ResourceBag();
  const dock = buildDock(bag, { envMap: null, chainLink: new THREE.Texture(), wetMat: new THREE.MeshStandardMaterial(), shadowMinRadius: 1.5 });
  return { bag, dock };
}

/** The game's camera (hip fov, 16:9, 250 m), over his shoulder at a zone's start, looking along `yaw`. */
function cameraAt(zone: (typeof DOCK_ZONES)[number], yaw: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  cam.position.set(zone.start.x - fx * 4, 2.4, zone.start.z - fz * 4);
  cam.lookAt(zone.start.x + fx * 10, 1.6, zone.start.z + fz * 10);
  cam.updateMatrixWorld();
  return cam;
}

const isDraw = (o: THREE.Object3D): boolean => (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite;

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** What the camera's frustum lets through of what is shown: draw calls and triangles (the main pass, no shadows). */
function drawn(dock: Dock, cam: THREE.PerspectiveCamera): { calls: number; tris: number } {
  dock.group.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const sphere = new THREE.Sphere();
  let calls = 0;
  let tris = 0;
  dock.group.traverse((o) => {
    // As the renderer: what is on no layer of the eye's is not drawn (the searchlight's shadow stand-ins).
    if (!isDraw(o) || !shown(o) || !o.layers.test(cam.layers)) return;
    const g = (o as THREE.Mesh).geometry;
    if ((o as THREE.Sprite).isSprite) sphere.set(o.getWorldPosition(new THREE.Vector3()), o.scale.x);
    else {
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    }
    if (o.frustumCulled && !frustum.intersectsSphere(sphere)) return;
    calls++;
    if ((o as THREE.Sprite).isSprite) tris += 2;
    else if (!(o as THREE.Points).isPoints) tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return { calls, tris };
}

describe('Dock Seven scenery (spec 0043)', () => {
  it("builds one lamp per layout lamp: point lights with no shadow, and the searchlight's one shadowed spot", () => {
    const { dock } = build();
    expect(dock.lamps.length).toBe(DOCK_LAMPS.length);
    const lights: THREE.Light[] = [];
    dock.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights.push(o as THREE.Light);
    });
    const points = lights.filter((l) => l instanceof THREE.PointLight);
    expect(points.every((l) => !l.castShadow)).toBe(true);
    expect(points.length).toBe(DOCK_LAMPS.length + 1);
    const spots = lights.filter((l) => l instanceof THREE.SpotLight);
    expect(spots).toEqual([dock.searchlight.spot]);
    expect(dock.searchlight.spot.castShadow).toBe(true);
    expect(dock.searchlight.spot.shadow.mapSize.x).toBeLessThanOrEqual(1024);
    expect(lights.length).toBe(points.length + 1);
    dock.lamps.forEach((l, i) => {
      expect(l.light.intensity).toBe(l.base);
      expect(l.hitCentre.x).toBeCloseTo(DOCK_LAMPS[i].x);
    });
  });

  it('keeps its materials few, and batches what is static', () => {
    const { dock } = build();
    const materials = new Set<THREE.Material>();
    let meshes = 0;
    dock.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.Points).isPoints && !(o as THREE.Sprite).isSprite) return;
      meshes++;
      const mat = (m as THREE.Mesh).material;
      for (const x of Array.isArray(mat) ? mat : [mat]) materials.add(x);
    });
    expect(materials.size).toBeLessThan(40);
    // Batched as built, slab by slab: the street's pass (as arena.ts runs it) finds nothing more to merge.
    expect(meshes).toBeLessThan(200);
    const stats = mergeStatic(dock.group, { keep: new Set(dock.keep), cell: 60, shadowMinRadius: 1.5 });
    expect(stats.merged).toBe(0);
  });

  // Draw calls (main pass) looking east from each zone's start as he walks the dock, before this culling (the street's
  // 60 m cells over the whole dock, all of it drawn) and after: road 214 → 108, park 195 → 95, lanes 166 → 107,
  // apron 144 → 107, warehouse 112 → 82, pier 74 → 52. Triangles 88k → 57k from the road, 73k → 64k in the lanes.
  // Coming back on a slab from nearer (all shown, then culled: the hysteresis keeps what is just past the fog line) it is
  // at most 128, in the lanes.
  // 2026-12-20: the lorries are models now, each its own draw or two (here, with no models to load, the old procedural
  // ones, batched one per lorry instead of into the car park's slab): the lanes' budget 112 → 114, coming back 130 → 132.
  it('draws no more than about 110 calls from any zone as he walks east', () => {
    const { dock } = build();
    const budget: Record<string, number> = { road: 112, park: 100, lanes: 114, apron: 112, warehouse: 88, pier: 56 };
    for (const zone of DOCK_ZONES) {
      const cam = cameraAt(zone, -Math.PI / 2);
      dock.update(0, cam);
      const culled = drawn(dock, cam);
      expect(culled.calls, zone.id).toBeLessThanOrEqual(budget[zone.id]);
      expect(culled.tris, zone.id).toBeLessThan(70_000);
    }
    for (const zone of DOCK_ZONES) {
      const cam = cameraAt(zone, -Math.PI / 2);
      dock.update(0, null);
      const all = drawn(dock, cam);
      dock.update(0, cam);
      const culled = drawn(dock, cam);
      expect(culled.calls, zone.id).toBeLessThanOrEqual(132); // 130 before the lorries were models (2026-12-20)
      if (zone.id === 'road') expect(culled.calls).toBeLessThan(all.calls * 0.7);
    }
  });

  it('hides only what is past the fog, looking either way', () => {
    const { dock } = build();
    const depth = (o: THREE.Object3D, cam: THREE.Camera): number => {
      const box = new THREE.Box3().setFromObject(o);
      const d = cam.getWorldDirection(new THREE.Vector3());
      const p = cam.getWorldPosition(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3()).sub(p);
      const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      return c.dot(d) - (h.x * Math.abs(d.x) + h.y * Math.abs(d.y) + h.z * Math.abs(d.z));
    };
    const draws: THREE.Object3D[] = [];
    dock.group.updateMatrixWorld(true);
    dock.group.traverse((o) => {
      if (isDraw(o) && shown(o)) draws.push(o);
    });
    for (const zone of DOCK_ZONES) {
      for (const yaw of [-Math.PI / 2, Math.PI / 2, 0, Math.PI, -Math.PI / 4]) {
        const cam = cameraAt(zone, yaw);
        dock.update(0, cam);
        dock.group.updateMatrixWorld(true);
        let hidden = 0;
        for (const o of draws) {
          if (shown(o)) continue;
          hidden++;
          // Nothing of it nearer in the view than the fog's full depth.
          expect(depth(o, cam), `${zone.id} ${yaw}`).toBeGreaterThan(SHOW_DEPTH - 1);
        }
        if (zone.id === 'road' && yaw === -Math.PI / 2) expect(hidden).toBeGreaterThan(0);
        dock.update(0, null);
      }
    }
    // The skyline and the far shore, out of the fog's reach, are never hidden.
    dock.update(0, cameraAt(DOCK_ZONES[0], -Math.PI / 2));
    dock.group.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (isDraw(o) && mat && (mat as { fog?: boolean }).fog === false) expect(shown(o)).toBe(true);
    });
  });

  it('shows a slab again only well inside the fog, so it does not flicker at the edge', () => {
    const { dock } = build();
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
    // Looking east down the strip from far enough west that the pier's slab is just past HIDE_DEPTH.
    const slab = dock.group.children.find((c) => c.name === `dock-slab ${DOCK_ZONES.length - 1}`) as THREE.Object3D;
    expect(slab).toBeDefined();
    const near = new THREE.Box3().setFromObject(slab).min.x - 1;
    const look = (x: number): void => {
      cam.position.set(x, 2, 0);
      cam.lookAt(x + 10, 2, 0);
      cam.updateMatrixWorld();
      dock.update(0, cam);
    };
    look(near - HIDE_DEPTH - 2);
    expect(slab.visible).toBe(false);
    look(near - (HIDE_DEPTH + SHOW_DEPTH) / 2);
    expect(slab.visible).toBe(false);
    look(near - SHOW_DEPTH + 2);
    expect(slab.visible).toBe(true);
    look(near - (HIDE_DEPTH + SHOW_DEPTH) / 2);
    expect(slab.visible).toBe(true);
    dock.update(0, null);
    expect(slab.visible).toBe(true);
  });

  // The searchlight's shadow (2026-12-20): a pass of its own, drawn only near it. Its frustum is just round the pool,
  // so it draws what stands in the light (a slab's batches, the lone container, the mast): at most 24 calls.
  it("draws the searchlight's shadow only near it, and few calls when it does", () => {
    const { dock } = build();
    const spot = dock.searchlight.spot;
    // The props' batches cast none: its shadow camera alone sees their stand-ins, on a layer no eye or other light has.
    const casters = dock.group.getObjectByName('dock-searchlight-casters');
    expect(casters?.castShadow).toBe(true);
    expect(casters?.layers.mask).toBe(1 << SL_CASTERS);
    expect(spot.shadow.camera.layers.isEnabled(SL_CASTERS)).toBe(true);
    const far = cameraAt(DOCK_ZONES[1], -Math.PI / 2);
    spot.shadow.needsUpdate = false;
    dock.update(1 / 60, far);
    expect(spot.shadow.needsUpdate).toBe(false);
    for (let t = 0; t < 36; t += 3) {
      const cam = cameraAt(DOCK_ZONES[3], -Math.PI / 2);
      cam.position.set(dock.searchlight.x - 8, 2.4, dock.searchlight.z);
      cam.updateMatrixWorld();
      spot.shadow.needsUpdate = false;
      dock.update(3, cam);
      expect(spot.shadow.needsUpdate).toBe(true);
      dock.group.updateMatrixWorld(true);
      spot.shadow.updateMatrices(spot);
      const frustum = spot.shadow.camera as THREE.PerspectiveCamera;
      let calls = 0;
      const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(frustum.projectionMatrix, frustum.matrixWorldInverse));
      const sphere = new THREE.Sphere();
      dock.group.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.castShadow || !shown(o) || !o.layers.test(spot.shadow.camera.layers)) return;
        const g = (o as THREE.Mesh).geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        sphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(o.matrixWorld);
        if (f.intersectsSphere(sphere)) calls++;
      });
      expect(calls, `at ${t} s`).toBeLessThanOrEqual(24);
    }
    // Off, it lights nothing.
    dock.searchlight.on = false;
    dock.update(1 / 60, null);
    expect(spot.intensity).toBe(0);
  });

  it('moves the gates, the boat and the searchlight', () => {
    const { dock } = build();
    dock.setGate(0, 1);
    dock.setBoat(12);
    dock.setDawn(0.5);
    const before = { x: dock.searchlight.x, z: dock.searchlight.z };
    for (let i = 0; i < 60; i++) dock.update(1 / 30);
    expect(Math.hypot(dock.searchlight.x - before.x, dock.searchlight.z - before.z)).toBeGreaterThan(0.1);
    expect(dock.searchlight.light.position.x).toBeCloseTo(dock.searchlight.x);
    expect(dock.searchlight.x).toBeGreaterThan(dx(110));
    expect(DOCK_GATES.length).toBeGreaterThan(0);
  });
});
