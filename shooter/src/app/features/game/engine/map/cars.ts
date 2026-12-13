import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ResourceBag } from './kit';

/** Built by tools/blender/cars.py (pnpm model cars). */
export const CARS_MODEL_URL = 'models/cars.glb';

/** Car prop variant → model (spec 0010). */
export const CAR_MODELS = ['car_sedan', 'car_hatch', 'car_wagon', 'car_taxi'] as const;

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
  return new GLTFLoader()
    .setDRACOLoader(draco)
    .loadAsync(CARS_MODEL_URL)
    .then((gltf) => {
      if (isDisposed()) return null;
      const models = CAR_MODELS.map((name) => gltf.scene.getObjectByName(name));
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
      }
      return gltf.scene;
    })
    .catch((err: unknown) => {
      console.warn('Car models failed to load; keeping the placeholders.', err);
      return null;
    })
    .finally(() => draco.dispose());
}
