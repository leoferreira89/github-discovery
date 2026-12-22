import * as THREE from 'three';
import { farModels } from './index-lod';

/**
 * Skinned characters (spec 0035 #4): culled by the frustum on a sphere that holds every pose, and animated less often
 * the less they're seen. The engine moves `characterView` to the camera once a frame; a character asks it whether its
 * mixer runs this frame, and saves the skipped time for the next run (so it never falls out of step).
 * Past BODY_FAR he is drawn with three tenths of his triangles, over his own vertices (spec 0056 C7: index-lod.ts).
 */

/** Closer than this, in view: every frame. */
export const ANIM_NEAR = 30;
/** Beyond this the animation freezes out of view, and runs at a few frames a second in view (the fog has them). */
export const ANIM_FAR = 60;
/** Beyond this he is drawn with his far mesh (near again a little closer in: index-lod.ts). */
export const BODY_FAR = 25;

/**
 * Every how many frames a character's animation runs; 0: frozen (it keeps its pose and saves the time).
 * - in view: every frame up to 30 m, every 2nd to 60 m, every 8th beyond;
 * - out of view: every 4th up to 60 m (its shadow may be on screen), frozen beyond.
 */
export function animInterval(distance: number, inView: boolean): number {
  if (inView) return distance <= ANIM_NEAR ? 1 : distance <= ANIM_FAR ? 2 : 8;
  return distance <= ANIM_FAR ? 4 : 0;
}

/** Does a character with this interval and `id` animate on frame `frame`? (Staggered, so they don't all run at once.) */
export function animatesOn(interval: number, frame: number, id: number): boolean {
  return interval > 0 && (frame + id) % interval === 0;
}

export class CharacterView {
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly pos = new THREE.Vector3();
  private readonly cam = new THREE.Vector3();
  private frame = 0;
  /** False until the engine has set it: everyone animates every frame (tests, the title screen). */
  private live = false;

  update(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    camera.getWorldPosition(this.cam);
    this.frame++;
    this.live = true;
    farModels.update(camera);
  }

  /** Whether `root` (a character, `radius` round its middle) animates this frame. */
  animates(root: THREE.Object3D, id: number, radius = 1.5): boolean {
    if (!this.live) return true;
    root.getWorldPosition(this.pos);
    this.pos.y += 0.9;
    this.sphere.set(this.pos, radius);
    const interval = animInterval(this.pos.distanceTo(this.cam), this.frustum.intersectsSphere(this.sphere));
    return animatesOn(interval, this.frame, id);
  }

  /** The camera frustum this frame (for the light pool). */
  get viewFrustum(): THREE.Frustum | null {
    return this.live ? this.frustum : null;
  }
}

/** The one view the characters ask (the engine's camera). */
export const characterView = new CharacterView();

/** How far past its bind-pose sphere a character may reach in any clip (a dive, an arm out, lying dead), in metres. */
const POSE_MARGIN = 1.2;
const boundsCache = new WeakMap<THREE.BufferGeometry, THREE.Sphere>();

/**
 * The sphere a skinned mesh is culled by: its skinned bind pose, grown by `POSE_MARGIN` (in world metres) and a
 * third, so no clip takes a limb outside it. Returns null (and leaves the mesh unculled) if the pose can't be measured.
 * The model's world matrices (bones too) must be up to date.
 */
export function skinnedBounds(mesh: THREE.SkinnedMesh): THREE.Sphere | null {
  let base = boundsCache.get(mesh.geometry);
  if (!base) {
    mesh.skeleton.update();
    mesh.computeBoundingSphere();
    const s = mesh.boundingSphere;
    if (!s || !Number.isFinite(s.radius) || s.radius <= 0 || !Number.isFinite(s.center.x)) return null;
    base = s.clone();
    boundsCache.set(mesh.geometry, base);
  }
  const scale = mesh.matrixWorld.getMaxScaleOnAxis() || 1;
  return new THREE.Sphere(base.center.clone(), base.radius * 1.35 + POSE_MARGIN / scale);
}

/**
 * Lets the frustum cull a character's skinned meshes (they were never culled): each gets a sphere that holds every pose.
 * A mesh whose pose can't be measured stays unculled. Call it once the model is on its root.
 */
export function cullSkinned(root: THREE.Object3D): void {
  root.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true); // through SkinnedMesh's own, which keeps its bind inverse
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const s = skinnedBounds(m);
    if (!s || s.radius * (m.matrixWorld.getMaxScaleOnAxis() || 1) < 0.3) {
      m.frustumCulled = false;
      return;
    }
    m.boundingSphere = s;
    m.frustumCulled = true;
  });
}
