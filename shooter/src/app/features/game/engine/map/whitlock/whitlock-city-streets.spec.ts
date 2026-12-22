import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { groundAt, O, OWN_GROUND, R, streetPieces, X } from './whitlock-city-plan';
import { buildCityStreets } from './whitlock-city-streets';
import { ROOF, ROOF3, wx, YAW } from './whitlock-layout';

const build = (): ReturnType<typeof buildCityStreets> => buildCityStreets(new ResourceBag(), { value: 0 }, { models: false });

function cameraAt(x: number, y: number, z: number, yaw: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  cam.position.set(x, y + 2.4, z);
  cam.lookAt(x - Math.sin(yaw) * 10, y + 1.2, z - Math.cos(yaw) * 10);
  cam.updateMatrixWorld();
  return cam;
}

/** Where (local x, z) each instance of these geometries stands (not the parked cars, if `moving`). */
function where(s: ReturnType<typeof buildCityStreets>, geos: readonly number[], moving = false): [number, number][] {
  const out: [number, number][] = [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < s.mesh.instanceCount; i++) {
    if (!geos.includes(s.mesh.getGeometryIdAt(i))) continue;
    if (moving && s.parked.includes(i)) continue;
    p.setFromMatrixPosition(s.mesh.getMatrixAt(i, m));
    out.push([p.x - X(0), p.z]);
  }
  return out;
}

const inRect = (x: number, z: number, [x0, x1, z0, z1]: readonly number[], pad = 0): boolean => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;

/**
 * On a road (between the kerbs of one of the city's streets, or of the map's own cross streets; `ends`: or where the
 * map's pavement runs across the ends of the streets that meet them, which the cars cross).
 */
function onRoad(x: number, z: number, ends = false): boolean {
  if (Math.abs(z) < 46 && ((x > -12 && x < -3) || (x > 91 && x < 100))) return true;
  if (ends && Math.abs(z) < 46 && ((x > -14 && x < -1) || (x > 89 && x < 102))) return true;
  for (const p of streetPieces()) {
    if (!inRect(x, z, p.rect, 0.05)) continue;
    const ta = p.a.along === 'x' ? z - p.a.c : x - p.a.c;
    const roadA = Math.abs(ta) < p.a.road;
    if (!p.b) {
      if (roadA) return true;
      continue;
    }
    // A crossing: either road, but not past a dead end's kerb.
    const tb = z - p.b.c;
    const pastB = Math.abs(tb) > p.b.road && (p.ends & (tb < 0 ? 1 : 2)) !== 0;
    const pastA = Math.abs(ta) > p.a.road && (p.ends & (ta < 0 ? 4 : 8)) !== 0;
    if ((roadA && !pastB) || (Math.abs(tb) < p.b.road && !pastA)) return true;
  }
  return false;
}

describe("The city's streets (whitlock-city-streets.ts)", () => {
  it('is one draw and one for the cars lamps: no lights, nothing casting', () => {
    const s = build();
    for (const o of [s.mesh, s.lights]) {
      expect(o.castShadow, o.name).toBe(false);
      expect(o.receiveShadow, o.name).toBe(false);
      expect(o.userData['noBatch'], o.name).toBe(true);
      expect((o as unknown as THREE.Light).isLight).toBeFalsy();
    }
  });

  it('paves every street of the plan: the ray down from over it meets the ground at its height', () => {
    const s = build();
    s.mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const hits: THREE.Intersection[] = [];
    let n = 0;
    for (const p of streetPieces()) {
      const [x0, x1, z0, z1] = p.rect;
      for (const [fx, fz] of [
        [0.5, 0.5],
        [0.1, 0.1],
        [0.9, 0.9],
        [0.1, 0.9],
        [0.9, 0.1],
      ]) {
        const x = x0 + (x1 - x0) * fx;
        const z = z0 + (z1 - z0) * fz;
        ray.set(new THREE.Vector3(X(x), 300, z), new THREE.Vector3(0, -1, 0));
        hits.length = 0;
        s.mesh.raycast(ray, hits);
        const ground = hits.filter((h) => h.batchId === 0).sort((a, b) => b.point.y - a.point.y);
        expect(ground.length, `${x.toFixed(1)} ${z.toFixed(1)}`).toBeGreaterThan(0);
        // On the slope its strips are 3 m: the hill under them is within a few centimetres.
        expect(Math.abs(ground[0].point.y - groundAt(x, z)), `${x.toFixed(1)} ${z.toFixed(1)}`).toBeLessThan(0.6);
        n++;
      }
    }
    expect(n).toBeGreaterThan(400);
  });

  it('leaves the map its own ground', () => {
    const s = build();
    s.mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const hits: THREE.Intersection[] = [];
    for (const r of OWN_GROUND) {
      ray.set(new THREE.Vector3(X((r[0] + r[1]) / 2), 300, (r[2] + r[3]) / 2), new THREE.Vector3(0, -1, 0));
      hits.length = 0;
      s.mesh.raycast(ray, hits);
      // Nothing of ours there but what passes over it (a car, a walker on the map's own cross streets).
      expect(hits.filter((h) => h.batchId === 0 && h.point.y < 1.5 && h.point.y > -0.6).length, r.join(' ')).toBe(0);
    }
  });

  it('keeps the cars on the roads and the walkers off them, all night', () => {
    const s = build();
    for (const t of [0, 7, 31, 95, 240, 611]) {
      s.update(t, null);
      for (const [x, z] of where(s, s.geos.cars)) expect(onRoad(x, z, true), `car at ${x.toFixed(1)} ${z.toFixed(1)}, t ${t}`).toBe(true);
      for (const [x, z] of where(s, s.geos.walkers)) expect(onRoad(x, z), `walker at ${x.toFixed(1)} ${z.toFixed(1)}, t ${t}`).toBe(false);
    }
    expect(where(s, s.geos.cars).length).toBeGreaterThan(40);
    expect(where(s, s.geos.walkers).length).toBeGreaterThan(80);
  });

  // 2026-12-21, the user from the avenue: the cross streets were "lifeless". Cars parked down them, traffic both ways on
  // past the map's ends, passing the parked ones clear.
  it('parks cars down the cross streets, and drives them on out past the map, clear of the parked ones', () => {
    const s = build();
    let beyond = 0;
    for (const t of [0, 13, 47, 120, 333]) {
      s.update(t, null);
      const parked = where(s, s.geos.cars).filter(([x, z]) => where(s, s.geos.cars, true).every(([mx, mz]) => mx !== x || mz !== z));
      expect(parked.length).toBe(s.parked.length);
      for (const [x, z] of parked) expect(onRoad(x, z), `parked at ${x} ${z}`).toBe(true);
      for (const [x, z] of where(s, s.geos.cars, true)) {
        if (((x > -12 && x < -3) || (x > 91 && x < 100)) && Math.abs(z) > 50) beyond++;
        for (const [px, pz] of parked) expect(Math.abs(x - px) < 1.9 && Math.abs(z - pz) < 4.9, `car at ${x.toFixed(1)} ${z.toFixed(1)} into one parked at ${px} ${pz}`).toBe(false);
      }
    }
    expect(beyond).toBeGreaterThan(3);
  });

  it('moves them as the clock goes, and the near ones become the near models', () => {
    const s = build();
    s.update(10, null);
    const a = where(s, s.geos.cars, true);
    s.update(11, null);
    const b = where(s, s.geos.cars, true);
    const moved = a.filter(([x, z], i) => Math.hypot(x - b[i][0], z - b[i][1]) > 5).length;
    expect(moved).toBeGreaterThan(a.length * 0.9);
    // Stand by a walker: he is the near model (the walkers' first two geometries), and the far ones are not.
    const [wxl, wz] = where(s, s.geos.walkers)[0];
    s.update(11, new THREE.Vector3(X(wxl) + 3, groundAt(wxl, wz) + 1.6, wz));
    let near = 0;
    for (let i = 0; i < s.mesh.instanceCount; i++) {
      const g = s.mesh.getGeometryIdAt(i);
      if (g === s.geos.walkers[0] || g === s.geos.walkers[1]) near++;
    }
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(10);
  });

  it('turns its street level off for the landings (the El stays), and on again', () => {
    const s = build();
    s.setStreetLevel(false);
    let shown = 0;
    for (let i = 0; i < s.mesh.instanceCount; i++) if (s.mesh.getVisibleAt(i)) shown++;
    expect(shown).toBe(8);
    expect(s.lights.visible).toBe(false);
    expect(s.setStreetLevel(true)).toBe(true);
    s.update(0, null);
    shown = 0;
    for (let i = 0; i < s.mesh.instanceCount; i++) if (s.mesh.getVisibleAt(i)) shown++;
    expect(shown).toBe(s.mesh.instanceCount);
  });

  // As built: 6-9k triangles of it from the roofs (the ground and furniture 3.6k; the cars 3k; the walkers 0.6k).
  it('holds every roof view to 11k triangles of it', () => {
    const s = build();
    for (const [x, y, z] of [
      [wx(40), ROOF, -12],
      [wx(57), 12.3, -13],
      [wx(72), ROOF3, -13],
    ] as const) {
      for (const yaw of [YAW.north, YAW.east, YAW.south, YAW.west, YAW.south + Math.PI / 4]) {
        const cam = cameraAt(x, y, z, yaw);
        s.update(100, cam.position);
        const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        expect(s.trisIn(frustum), `${x} ${yaw}`).toBeLessThan(11_000);
      }
    }
  });

  it('reaches the city out to the ring', () => {
    let far = 0;
    for (const p of streetPieces()) far = Math.max(far, Math.hypot((p.rect[0] + p.rect[1]) / 2 - O.x, (p.rect[2] + p.rect[3]) / 2 - O.z));
    expect(far).toBeGreaterThan(R - 20);
  });
});
