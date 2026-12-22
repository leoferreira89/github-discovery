import * as THREE from 'three';
import { MOON_CASTERS } from '../moon-shadow';
import { HER_WINDOWS } from './whitlock-kit';
import { HER_CEILING, HER_FLOOR, wx } from './whitlock-layout';

/**
 * What can be seen from inside her flat (spec 0056 E4). whitlock.ts shows whole zones by where the camera is; in the
 * flat that leaves the avenue, the alley and the city drawn behind papered walls. From in there the outside is only ever
 * seen through a window, so: with no front window in the camera's view the avenue goes, with no back window the alley.
 * Conservative: the inner walls and the drapes are not counted, and each opening is taken a little over size.
 *
 * What goes from view keeps its shadow (`castersOnly`): the back wall is the alley's, and it is what keeps the moon off
 * her floors.
 */

/** Round each opening (m): its frame, architrave and reveal are the outside zones' too. */
const OVER = 0.35;
/** How far inside the walls the eye must be for the rule to hold (the camera swung into a wall sees either side). */
const IN = 0.35;

const box = (x: number, y: number, w: number, h: number, z: number): THREE.Box3 =>
  new THREE.Box3(new THREE.Vector3(wx(x) - w / 2 - OVER, y - OVER, z - OVER), new THREE.Vector3(wx(x) + w / 2 + OVER, y + h + OVER, z + OVER));

const f = HER_WINDOWS.front;
export const FRONT_OPENINGS: readonly THREE.Box3[] = f.bays.map((x) => box(x, f.y, f.w, f.h, -6.15));
export const BACK_OPENINGS: readonly THREE.Box3[] = HER_WINDOWS.back.map((b) => box(b.x, b.y, b.w, b.h, -19.85));

export interface FlatSight {
  /** The eye is well inside the flat: the two below mean something. */
  inside: boolean;
  /** A front window (the avenue, the city) or a back one (the alley, the fire escape) may be in view. */
  front: boolean;
  back: boolean;
}

/** Well inside the four walls, the floor and the ceiling of her flat (world). */
export function insideFlat(p: THREE.Vector3): boolean {
  return p.x > wx(30 + IN) && p.x < wx(50 - IN) && p.z > -20 + IN && p.z < -6 - IN && p.y > HER_FLOOR && p.y < HER_CEILING;
}

const frustum = new THREE.Frustum();
const m = new THREE.Matrix4();
const sight: FlatSight = { inside: false, front: true, back: true };
const inView = (b: THREE.Box3): boolean => frustum.intersectsBox(b);

/** (The one answer, written over each call: it runs every frame.) */
export function flatSight(camera: THREE.Camera, eye: THREE.Vector3): FlatSight {
  sight.inside = insideFlat(eye);
  sight.front = sight.back = true;
  if (!sight.inside) return sight;
  frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  sight.front = FRONT_OPENINGS.some(inView);
  sight.back = BACK_OPENINGS.some(inView);
  return sight;
}

/**
 * Whether an eye out on the fire escape can see the avenue: only in by a back window and out by a front one, so along
 * the alley it can't (the inner walls are not counted, nor the heights). World; true too when it is in the wall itself.
 */
export function throughFlat(eye: THREE.Vector3): boolean {
  if (eye.z > -20.1) return true;
  const k = (-6 - eye.z) / (-20 - eye.z);
  return BACK_OPENINGS.some((b) => {
    const x0 = eye.x + (b.min.x - eye.x) * k;
    const x1 = eye.x + (b.max.x - eye.x) * k;
    return FRONT_OPENINGS.some((o) => x1 > o.min.x && x0 < o.max.x);
  });
}

/**
 * Takes a group out of the view but not out of the moon's (its shadow camera sees MOON_CASTERS too): what casts is left
 * on that layer, the rest on none. `skip`: what the camera's and the shots' rays look for (a ray only meets layer 0).
 */
export function castersOnly(group: THREE.Object3D, on: boolean, skip: ReadonlySet<THREE.Object3D>): void {
  if (!!group.userData['castersOnly'] === on) return;
  group.userData['castersOnly'] = on;
  group.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh || skip.has(o)) return;
    if (on) o.layers.disable(0);
    else o.layers.enable(0);
    if (!o.castShadow) return;
    if (on) o.layers.enable(MOON_CASTERS);
    else o.layers.disable(MOON_CASTERS);
  });
}
