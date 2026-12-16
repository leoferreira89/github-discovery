import * as THREE from 'three';
import { clamp, damp } from './collision';
import { CONFIG } from './config';

const C = CONFIG.camera;

/** Over-the-shoulder orbit camera with aim zoom and obstacle collision. */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = -0.15;
  /** 0 = hip, 1 = fully aimed. */
  aimBlend = 0;
  /** Temporary upward kick from firing; recovers toward 0. */
  recoil = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pivot = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly toCam = new THREE.Vector3();
  private currentDistance: number = C.hip.distance;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  rotate(dx: number, dy: number): void {
    const sens = C.sensitivity * (1 - this.aimBlend * 0.45);
    this.yaw -= dx * sens;
    this.pitch = clamp(this.pitch - dy * sens, -C.maxPitch, C.maxPitch);
  }

  /** `amount` × the base kick (per gun; spec 0008). */
  kick(amount = 1): void {
    this.recoil = Math.min(this.recoil + C.recoilKick * amount, 0.08);
  }

  reset(): void {
    this.recoil = 0;
    this.yaw = 0;
    this.pitch = -0.15;
    this.aimBlend = 0;
    this.currentDistance = C.hip.distance;
  }

  update(dt: number, target: THREE.Vector3, aiming: boolean, colliders: readonly THREE.Object3D[]): void {
    this.aimBlend = damp(this.aimBlend, aiming ? 1 : 0, 12, dt);
    const a = this.aimBlend;
    const distance = THREE.MathUtils.lerp(C.hip.distance, C.aim.distance, a);
    const fov = THREE.MathUtils.lerp(C.hip.fov, C.aim.fov, a);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.recoil = damp(this.recoil, 0, C.recoilRecovery, dt);
    const pitch = clamp(this.pitch + this.recoil, -C.maxPitch, C.maxPitch);
    const cp = Math.cos(pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(pitch), -Math.cos(this.yaw) * cp);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    // The crosshair is the pivot (the camera looks through it): put it up and right of his head by headOffset of the
    // view's height at his distance.
    const off = C.headOffset * 2 * this.currentDistance * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    this.pivot.set(target.x, target.y + C.headHeight + off, target.z).addScaledVector(this.right, off);
    this.toCam.copy(this.forward).negate();

    // Collision: pull camera in when something is between pivot and the desired spot.
    this.raycaster.set(this.pivot, this.toCam);
    this.raycaster.far = distance + C.collisionPadding;
    const hit = this.raycaster.intersectObjects(colliders as THREE.Object3D[], false)[0];
    const allowed = hit ? Math.max(0.3, hit.distance - C.collisionPadding) : distance;
    // Snap in instantly, ease back out.
    this.currentDistance = allowed < this.currentDistance ? allowed : damp(this.currentDistance, allowed, 6, dt);

    this.desired.copy(this.pivot).addScaledVector(this.toCam, this.currentDistance);
    this.desired.y = Math.max(this.desired.y, 0.3);
    this.camera.position.copy(this.desired);
    this.camera.rotation.set(pitch, this.yaw, 0, 'YXZ');
  }

  /** Normalized view direction (screen centre). */
  getForward(target = new THREE.Vector3()): THREE.Vector3 {
    return target.copy(this.forward);
  }
}
