import * as THREE from 'three';

/** A map's opening shot (spec 0007): where the camera flies from, what it looks at on the way, and the caption. */
export interface IntroShot {
  /** Seconds from the first frame to the player's view. */
  duration: number;
  /** Camera positions, first to last; the player's over-the-shoulder view is appended as the final point. */
  path: readonly [number, number, number][];
  /** Points the camera looks at along the way (as many as `path`); the end view's own aim is appended. */
  look: readonly [number, number, number][];
  title: string;
  subtitle: string;
}

/** Ease in and out (cubic). */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

const BLEND_FROM = 0.72;

/**
 * Flies the camera along a smooth curve from an establishing shot down to the player's view, then hands over to the
 * third-person camera on exactly its pose, so there is no cut. Over the last part of the flight the camera turns
 * from "looking at the path's targets" to the gameplay camera's own rotation.
 */
export class IntroCamera {
  private elapsed = 0;
  private duration = 1;
  private path: THREE.CatmullRomCurve3 | null = null;
  private look: THREE.CatmullRomCurve3 | null = null;
  private readonly endPos = new THREE.Vector3();
  private readonly endQuat = new THREE.Quaternion();
  private readonly lookAt = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  get active(): boolean {
    return this.path !== null;
  }

  /** 0 → 1 over the flight. */
  get progress(): number {
    return this.path ? Math.min(1, this.elapsed / this.duration) : 1;
  }

  /** Starts the flight; `endCamera` holds the gameplay camera's pose the flight must land on. */
  start(shot: IntroShot, endCamera: THREE.Camera): void {
    this.elapsed = 0;
    this.duration = shot.duration;
    this.endPos.copy(endCamera.position);
    this.endQuat.copy(endCamera.quaternion);
    const endAim = new THREE.Vector3(0, 0, -12).applyQuaternion(this.endQuat).add(this.endPos);
    const v = (p: readonly [number, number, number]) => new THREE.Vector3(p[0], p[1], p[2]);
    this.path = new THREE.CatmullRomCurve3([...shot.path.map(v), this.endPos.clone()], false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3([...shot.look.map(v), endAim], false, 'centripetal');
  }

  /** Moves the camera; returns true on the frame the flight ends (the camera then sits on the end pose). */
  update(dt: number, camera: THREE.Camera): boolean {
    if (!this.path || !this.look) return false;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const u = easeInOut(t);
    this.path.getPoint(u, camera.position);
    this.look.getPoint(u, this.lookAt);
    camera.lookAt(this.lookAt);
    if (u > BLEND_FROM) {
      const k = (u - BLEND_FROM) / (1 - BLEND_FROM);
      this.tmpQuat.copy(camera.quaternion).slerp(this.endQuat, k * k * (3 - 2 * k));
      camera.quaternion.copy(this.tmpQuat);
    }
    if (t >= 1) {
      this.finish(camera);
      return true;
    }
    return false;
  }

  /** Jumps to the end pose (skip). */
  finish(camera: THREE.Camera): void {
    if (!this.path) return;
    camera.position.copy(this.endPos);
    camera.quaternion.copy(this.endQuat);
    this.path = null;
    this.look = null;
  }
}
