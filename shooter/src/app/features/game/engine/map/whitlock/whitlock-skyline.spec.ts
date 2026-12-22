import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { ROOF, ROOF2, ROOF3, wx, YAW } from './whitlock-layout';
import { buildSkyline, fogLift, groundAt, type Skyline } from './whitlock-skyline';

/** The game's camera from a roof, looking along `yaw` (forward is (-sin yaw, -cos yaw)). */
function cameraAt(x: number, y: number, z: number, yaw: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  cam.position.set(x, y + 2.4, z);
  cam.lookAt(x - Math.sin(yaw) * 10, y + 2.2, z - Math.cos(yaw) * 10);
  cam.updateMatrixWorld();
  return cam;
}

/** What of the city the frustum lets through: draws and triangles (the streets' batch per instance in view). */
function drawn(sky: Skyline, cam: THREE.PerspectiveCamera): { calls: number; tris: number } {
  const group = sky.group;
  group.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  let calls = 0;
  let tris = 0;
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Points).isPoints) return;
    if (!o.visible) return;
    if ((o as THREE.BatchedMesh).isBatchedMesh) {
      calls++;
      tris += sky.streets.trisIn(frustum);
      return;
    }
    const g = m.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (o.frustumCulled && !frustum.intersectsSphere(new THREE.Sphere().copy(g.boundingSphere as THREE.Sphere).applyMatrix4(o.matrixWorld))) return;
    calls++;
    const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    tris += (o as THREE.InstancedMesh).isInstancedMesh ? n * (o as THREE.InstancedMesh).count : n;
  });
  return { calls, tris };
}

describe('The city round the Whitlock (whitlock-skyline.ts)', () => {
  it('is a few draws, no lights, nothing casting, nothing for the static pass', () => {
    const sky = buildSkyline(new ResourceBag());
    let meshes = 0;
    sky.group.traverse((o) => {
      expect((o as THREE.Light).isLight, o.name).toBeFalsy();
      if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) {
        meshes++;
        expect(o.castShadow, o.name).toBe(false);
        expect(o.userData['noBatch'], o.name).toBe(true);
      }
    });
    // The four quarters, the ring, the cards (with every glow and the beams), the streets' batch and the cars' lamps.
    expect(meshes).toBeLessThanOrEqual(8);
  });

  // As built: 6-8 draws and 5-9k triangles from any roof, any way he looks; with the streets and their life
  // (2026-12-21: the user, "streets ... without any roads or sidewalks or cars, people") 8 draws and 15-21k: the budget
  // goes from 12k to 24k for them, the draws from 10 to 9 (the points, the beams, the river and the trains are gone
  // into the others).
  it('holds every roof view to 9 draws and 24k triangles', () => {
    const sky = buildSkyline(new ResourceBag());
    for (const [x, y, z] of [
      [wx(40), ROOF, -12],
      [wx(57), ROOF2, -13],
      [wx(72), ROOF3, -13],
    ] as const) {
      for (const yaw of [YAW.north, YAW.east, YAW.south, YAW.west, YAW.north + Math.PI / 4, YAW.south + Math.PI / 4]) {
        const cam = cameraAt(x, y, z, yaw);
        sky.update(0, cam);
        const d = drawn(sky, cam);
        expect(d.calls, `${x} ${yaw}`).toBeLessThanOrEqual(9);
        expect(d.tris, `${x} ${yaw}`).toBeLessThan(24_000);
      }
    }
  });

  it('leaves no gap in the horizon: the ring and the blocks all the way round', () => {
    const sky = buildSkyline(new ResourceBag());
    sky.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const from = new THREE.Vector3(wx(57), ROOF2 + 2.4, -13);
    const ring = sky.group.getObjectByName('whitlock-city-ring') as THREE.Mesh;
    (ring.material as THREE.Material).side = THREE.DoubleSide;
    for (let a = 0; a < 360; a += 5) {
      const d = new THREE.Vector3(Math.cos((a * Math.PI) / 180), -0.02, Math.sin((a * Math.PI) / 180));
      ray.set(from, d);
      expect(ray.intersectObjects(sky.group.children, false).length, `bearing ${a}`).toBeGreaterThan(0);
    }
  });

  it('thins the fog over the roofs only, and drops the ground to the river in the west', () => {
    expect(fogLift(1.7)).toBe(1);
    expect(fogLift(ROOF + 2.4)).toBeLessThan(0.5);
    expect(groundAt(40, -10)).toBeCloseTo(0);
    expect(groundAt(-90, 0)).toBeLessThan(-20);
  });

  it('allocates nothing per frame', () => {
    const sky = buildSkyline(new ResourceBag());
    const before = sky.group.children.length;
    const cam = cameraAt(wx(40), ROOF, -12, YAW.south);
    const n = sky.streets.mesh.instanceCount;
    for (let i = 0; i < 60; i++) sky.update(1 / 60, cam);
    expect(sky.group.children.length).toBe(before);
    expect(sky.streets.mesh.instanceCount).toBe(n);
  });
});
