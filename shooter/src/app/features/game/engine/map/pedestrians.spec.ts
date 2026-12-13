import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BUILDINGS, buildingBox, collisionBoxes, SUBWAY_BOX, subwayFloorY } from './layout';
import { PED_CALM_AFTER, PED_LINES, PED_ROUTES, SUBWAY_ROUTES, PED_SPOTS, PEDESTRIANS, Pedestrians, Route, turnToward, walkHalfWidth } from './pedestrians';

/** A stand-in model: one bone, a mesh, and the clips a role uses. */
function fakeGltf(clips: string[]): GLTF {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.3), new THREE.MeshStandardMaterial()));
  const animations = clips.map((n) => new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [0, 0])]));
  return { scene, animations } as unknown as GLTF;
}

function street(): Pedestrians {
  const peds = new Pedestrians(new THREE.Scene());
  for (const s of PEDESTRIANS) peds.add(s, fakeGltf(s.role === 'sitter' ? ['sit', 'cower'] : s.role === 'smoker' ? ['smoke', 'walk', 'run'] : ['idle', 'walk', 'run']));
  peds.enabled = true;
  return peds;
}

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  cam.position.set(0, 2, 0);
  cam.updateMatrixWorld();
  return cam;
}

describe('pedestrians (spec 0020)', () => {
  it('walks a route by distance and finds the nearest point on it', () => {
    const r = new Route([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 5 }]);
    expect(r.length).toBeCloseTo(15);
    const o = { x: 0, z: 0, dx: 0, dz: 0 };
    r.at(12, o);
    expect(o.x).toBeCloseTo(10);
    expect(o.z).toBeCloseTo(2);
    expect(o.dz).toBeCloseTo(1);
    expect(r.project(4, 3)).toBeCloseTo(4);
  });

  it('keeps every route clear of the buildings, at both edges of the walk', () => {
    const boxes = BUILDINGS.map(buildingBox);
    const o = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const pts of [...PED_ROUTES, ...SUBWAY_ROUTES]) {
      const r = new Route(pts);
      for (let s = 0; s <= r.length; s += 0.5) {
        r.at(s, o);
        const half = walkHalfWidth(o.x, o.z);
        for (const side of [-1, 1]) {
          const x = o.x - o.dz * side * half;
          const z = o.z + o.dx * side * half;
          expect(boxes.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)).toBe(false);
        }
      }
    }
  });

  it('brings the subway riders up from the passage, and keeps them down the middle of the stairs', () => {
    const o = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const pts of SUBWAY_ROUTES) {
      const r = new Route(pts);
      r.at(0, o);
      expect(subwayFloorY(o.x, o.z)).toBeLessThan(-3);
      r.at(r.length, o);
      expect(subwayFloorY(o.x, o.z)).toBe(0);
      for (let s = 0; s < 7; s += 0.25) {
        r.at(s, o);
        if (o.x > SUBWAY_BOX.maxX) break;
        const half = walkHalfWidth(o.x, o.z);
        expect(o.z - half).toBeGreaterThan(SUBWAY_BOX.minZ + 0.12);
        expect(o.z + half).toBeLessThan(SUBWAY_BOX.maxZ - 0.12);
      }
    }
  });

  it('stands the smokers and the man in the doorway on the sidewalk, clear of everything', () => {
    for (const s of PED_SPOTS) {
      expect(Math.abs(s.z)).toBeGreaterThan(7.5);
      expect(Math.abs(s.z)).toBeLessThan(11);
      expect(collisionBoxes().some((b) => s.x > b.minX - 0.3 && s.x < b.maxX + 0.3 && s.z > b.minZ - 0.3 && s.z < b.maxZ + 0.3)).toBe(false);
    }
  });

  it('fills the street when it starts, but nobody right next to Thomas', () => {
    const peds = street();
    peds.update(0.016, { x: 0, z: 0 }, camera(), []);
    expect(peds.count).toBeGreaterThanOrEqual(PED_SPOTS.length + 2);
    const out: { x: number; z: number }[] = [];
    peds.positions(out); // only those in the road
    for (const p of out) expect(Math.abs(p.z)).toBeLessThan(7.6);
  });

  it('answers Thomas with a line, never the same twice running; not the man in the doorway, not when out of reach', () => {
    const peds = street();
    peds.update(0.016, { x: 0, z: 0 }, camera(), []);
    const cabbie = PED_SPOTS.find((s) => s.name === 'cabbie')!;
    const at = { x: cabbie.x - 0.4, y: 0, z: cabbie.z - 0.3 };
    expect(peds.talkPrompt(at)).toBe('[E] TALK TO THE CABBIE');
    const a = peds.talk(at)!;
    const b = peds.talk(at)!;
    expect(a.speaker).toBe('CABBIE');
    expect(PED_LINES['cabbie'].lines).toContain(a.text);
    expect(b.text).not.toBe(a.text);
    expect(PED_LINES['vagrant'].lines.length).toBe(0); // he has a conversation of his own
    expect(peds.talk({ x: cabbie.x + 4, y: 0, z: cabbie.z - 3 })).toBeNull();
  });

  it('scatters at gunfire and comes back once it has been quiet a while', () => {
    const peds = street();
    const cam = camera();
    const thomas = { x: -33.5, z: 4 };
    peds.update(0.016, thomas, cam, []);
    const before = peds.count;
    peds.panic();
    for (let t = 0; t < 25; t += 0.1) peds.update(0.1, thomas, cam, []);
    // The smokers ran off down the walks and out of the street; the man in the doorway stayed, covering his head.
    expect(peds.count).toBeLessThan(before);
    expect(peds.count).toBeGreaterThanOrEqual(1);
    for (let t = 0; t < PED_CALM_AFTER + 30; t += 0.1) peds.update(0.1, thomas, cam, []);
    expect(peds.count).toBeGreaterThan(1);
  });

  it('waits rather than walk through Thomas', () => {
    const peds = street();
    const cam = camera();
    peds.update(0.016, { x: 500, z: 500 }, cam, []);
    peds.clear();
    // Put Thomas right in a walker's way and see nobody ever passes within half a metre of him.
    const thomas = { x: -60, z: -9.2 };
    let closest = Infinity;
    for (let t = 0; t < 120; t += 0.05) {
      peds.update(0.05, thomas, cam, []);
      const out: { x: number; z: number }[] = [];
      (peds as unknown as { peds: { pos: THREE.Vector3; route?: unknown }[] }).peds.forEach((p) => p.route && out.push(p.pos));
      for (const p of out) closest = Math.min(closest, Math.hypot(p.x - thomas.x, p.z - thomas.z));
    }
    expect(closest).toBeGreaterThan(0.5);
  });

  it('turns the short way round', () => {
    expect(turnToward(3, -3, 10)).toBeCloseTo(-3 + Math.PI * 2, 5); // the same heading, reached across ±π
    expect(turnToward(3, -3, 0.1)).toBeCloseTo(3.1, 5);
  });
});
