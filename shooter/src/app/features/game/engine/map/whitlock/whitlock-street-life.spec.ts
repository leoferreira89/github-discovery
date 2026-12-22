import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { buildCityStreets, TRAFFIC_MODELS, type CityStreets, type Mover } from './whitlock-city-streets';
import { WX } from './whitlock-layout';
import { behindRow, buildStreetLife, umbrellaGeometry, type StreetLife } from './whitlock-street-life';

/** A figure as pedestrians.ts loads them: one skinned mesh on a bone, a walk that turns it. */
function figure(): { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; stride: { walk: number } } {
  const scene = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'hips';
  const geo = new THREE.BoxGeometry(0.5, 1.7, 0.3);
  const n = geo.getAttribute('position').count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  scene.add(bone, mesh);
  mesh.bind(new THREE.Skeleton([bone]));
  const walk = new THREE.AnimationClip('walk', 1.2, [new THREE.NumberKeyframeTrack('hips.position[y]', [0, 1.2], [0, 1.2])]);
  return { scene, clips: new Map([['walk', walk]]), stride: { walk: 1.2 } };
}

function build(): { streets: CityStreets; life: StreetLife; step: (cam: THREE.Camera, t: number, on?: boolean) => void } {
  const bag = new ResourceBag();
  const time = { value: 0 };
  const streets = buildCityStreets(bag, time, { models: false });
  const life = buildStreetLife(bag, streets);
  const cars = new THREE.Group();
  for (const k of TRAFFIC_MODELS) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.7, 5), new THREE.MeshStandardMaterial());
    m.name = `car_${k}`;
    cars.add(m);
  }
  life.use({ figure, cars: Promise.resolve(cars) });
  return {
    streets,
    life,
    step: (cam, t, on = true) => {
      streets.update(t, cam.getWorldPosition(new THREE.Vector3()));
      life.update(0.2, t, cam, on);
    },
  };
}

function eye(lx: number, z: number, yaw: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  cam.position.set(WX + lx, 2.2, z);
  cam.rotation.y = yaw;
  cam.updateMatrixWorld();
  return cam;
}

describe("The avenue's ends up close (whitlock-street-life.ts)", () => {
  it('gives the nearest people and cars the real models, each once, in the place of their low ones', async () => {
    const { streets, life, step } = build();
    await Promise.resolve();
    const cam = eye(0.4, 0, Math.PI / 2);
    for (let t = 0; t < 60; t += 0.2) {
      step(cam, t);
      const taken = [...life.taken];
      expect(new Set(taken).size).toBe(taken.length);
      expect(taken.filter((m) => !m.car).length).toBeLessThanOrEqual(10);
      expect(taken.filter((m) => m.car).length).toBeLessThanOrEqual(7);
      for (const m of streets.movers) {
        expect(m.taken).toBe(taken.includes(m));
        if (m.taken) expect(streets.mesh.getVisibleAt(m.id)).toBe(false);
      }
      const drawn = life.group.children.filter((o) => o.visible && !(o as THREE.InstancedMesh).isInstancedMesh);
      expect(drawn.length).toBeLessThanOrEqual(taken.length);
      for (const o of drawn) expect(taken.some((m) => Math.hypot(m.x - o.position.x, m.z - o.position.z) < 1e-6)).toBe(true);
    }
    expect(life.taken.length).toBeGreaterThan(3);
  });

  it('is nothing at all from anywhere else, and gives everyone back', async () => {
    const { streets, life, step } = build();
    await Promise.resolve();
    const cam = eye(87.6, 0, -Math.PI / 2);
    step(cam, 10);
    expect(life.taken.length).toBeGreaterThan(0);
    step(cam, 10.1, false);
    expect(life.group.visible).toBe(false);
    expect(life.taken.length).toBe(0);
    expect(streets.movers.some((m: Mover) => m.taken)).toBe(false);
  });

  it('knows what the rows hide', () => {
    expect(behindRow(40, 0, -8, 30)).toBe(true); // down the west cross street, from the middle of the avenue
    expect(behindRow(0.4, 2.5, -8, 30)).toBe(false); // the same, from its end
    expect(behindRow(10, 0, -8, 1)).toBe(false);
  });

  it('opens an umbrella of the size it is told', () => {
    const g = umbrellaGeometry(0.64, 1.8, 2.16, 1.08, 0x24432c);
    g.computeBoundingBox();
    const b = g.boundingBox as THREE.Box3;
    expect(b.max.x).toBeGreaterThan(0.58);
    expect(b.max.x).toBeLessThan(0.68);
    expect(b.max.y).toBeLessThan(2.25);
    expect((g.index as THREE.BufferAttribute).count / 3).toBeLessThan(1600);
  });
});
