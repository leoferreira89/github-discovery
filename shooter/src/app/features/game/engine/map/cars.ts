import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadLods } from '../index-lod';
import { ResourceBag } from './kit';

/** Past this (m, to its near side) a car is drawn with about a sixth of its triangles (spec 0056 E2: index-lod.ts). */
export const CAR_FAR = 30;
/** Built by tools/blender/cars.py (pnpm model cars). */
export const CARS_MODEL_URL = 'models/cars.glb';
/**
 * Cars made from ChatGPT three-view sheets: Hunyuan3D shape + paint, then tools/blender/car_painted.py. The ones
 * ending in 40 are the late-1940s fleet (2026-12-21, tools/blender/cars40.sh): a black sedan, a green coupe, a yellow
 * cab, the bakery's panel van, a stake-bed truck, a prowl car.
 */
const HY_CARS = [
  'car_sedan',
  'car_coupe',
  'car_wagon',
  'car_taxi',
  'car_pickup',
  'car_hatch',
  'car_sedan40',
  'car_coupe40',
  'car_taxi40',
  'car_van40',
  'car_truck40',
  'car_police40',
] as const;
const hyCarUrl = (name: string): string => `models/hy/${name}.glb`;

const CARS_90S = ['car_sedan', 'car_coupe', 'car_wagon', 'car_taxi', 'car_pickup'] as const;
const CARS_40S = ['car_sedan40', 'car_coupe40', 'car_taxi40', 'car_van40', 'car_truck40'] as const;
/**
 * Cars that drive: the traffic fleet (the prowl car does not: it would want a siren and a purpose). The two eras
 * alternate, because traffic puts its first free car on the road and seldom has more than five out.
 */
export const CAR_MODELS = CARS_90S.flatMap((c, i) => [c, CARS_40S[i]]);
/**
 * Parked car prop variant → model (spec 0010); 5 has had its wheels stolen. The 1940s fleet comes after it, so the
 * variants the maps already use (0..5) stay the cars they were.
 */
export const PARKED_CAR_MODELS = [...CARS_90S, 'car_hatch', ...CARS_40S, 'car_police40'] as const;
/** Variant of the stripped hatchback, up on blocks. */
export const WRECK_VARIANT = PARKED_CAR_MODELS.indexOf('car_hatch');
/** The scripted sedan from cars.glb, kept for the story's black car (its paint, lights and plates are separate). */
export const SCRIPTED_SEDAN = 'car_sedan_scripted';

/**
 * Two stacks of cinder blocks under the corners the thieves took (the hatchback's shape came out with its
 * front-left and rear-right wheels missing). Front is −z.
 */
function cinderBlocks(bag: ResourceBag): THREE.Group {
  const g = new THREE.Group();
  const geo = bag.track(new THREE.BoxGeometry(0.39, 0.19, 0.19));
  const mat = bag.track(new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.95 }));
  for (const [x, z] of [[-0.6, -1.22], [0.6, 1.25]] as const) {
    for (let i = 0; i < 2; i++) {
      const b = new THREE.Mesh(geo, mat);
      b.position.set(x, 0.095 + i * 0.19, z);
      b.rotation.y = (i ? Math.PI / 2 : 0) + (x > 0 ? 0.12 : -0.08);
      b.castShadow = b.receiveShadow = true;
      g.add(b);
    }
  }
  return g;
}

/** Blurred rounded rectangle (white = shadow), for the plane under each car. */
function contactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 128, 256);
  ctx.filter = 'blur(10px)';
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(24, 28, 80, 200, 22);
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

/**
 * Swaps each procedural placeholder car for its 90s model once cars.glb loads (keeps the placeholders if it fails).
 * Model and placeholder share an origin (centre of the car on the ground) and a facing (front at −z).
 * Car paint, glass and chrome get the wet-street environment map, so they reflect the city.
 * Resolves to the loaded scene (every model by name), or null.
 */
export function loadCarModels(
  cars: { root: THREE.Group; variant: number }[],
  envMap: THREE.Texture,
  bag: ResourceBag,
  isDisposed: () => boolean,
): Promise<THREE.Object3D | null> {
  const draco = new DRACOLoader().setDecoderPath('draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  // Each painted car replaces its scripted one; a missing file keeps the scripted car (or none, for the new types).
  const painted = Promise.all(HY_CARS.map((name) => loader.loadAsync(hyCarUrl(name)).then((gltf) => loadLods(gltf.scene, name).then(() => gltf)).catch(() => null)));
  return Promise.all([loader.loadAsync(CARS_MODEL_URL), painted])
    .then(([gltf, hy]) => {
      if (isDisposed()) return null;
      const sedan = gltf.scene.getObjectByName('car_sedan');
      if (sedan) sedan.name = SCRIPTED_SEDAN;
      HY_CARS.forEach((name, i) => {
        const car = hy[i]?.scene.getObjectByName(name);
        if (!car) {
          if (name === 'car_sedan' && sedan) gltf.scene.add(Object.assign(sedan.clone(), { name }));
          return;
        }
        gltf.scene.getObjectByName(name)?.removeFromParent();
        gltf.scene.add(car);
      });
      const models = PARKED_CAR_MODELS.map((name) => gltf.scene.getObjectByName(name));
      gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.receiveShadow = true;
        bag.track(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMap = envMap;
            m.envMapIntensity = 1;
          }
          bag.track(m);
        }
      });
      // Soft contact shadow: street lamps cast none, and without it the cars seem to float.
      const shadowGeo = bag.track(new THREE.PlaneGeometry(2.3, 5.4).rotateX(-Math.PI / 2));
      const shadowMat = bag.track(
        new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: bag.track(contactShadowTexture()), transparent: true, opacity: 0.85, depthWrite: false }),
      );
      for (const { root, variant } of cars) {
        const model = models[variant % models.length];
        if (!model) continue;
        root.clear();
        const car = model.clone();
        car.position.set(0, 0, 0);
        car.quaternion.identity();
        const shadow = new THREE.Mesh(shadowGeo, shadowMat);
        shadow.position.y = 0.012;
        shadow.renderOrder = 1;
        root.add(car, shadow);
        if (variant % models.length === WRECK_VARIANT) root.add(cinderBlocks(bag));
      }
      return gltf.scene;
    })
    .catch((err: unknown) => {
      console.warn('Car models failed to load; keeping the placeholders.', err);
      return null;
    })
    .finally(() => draco.dispose());
}
