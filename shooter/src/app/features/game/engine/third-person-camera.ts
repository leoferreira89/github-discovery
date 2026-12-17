import * as THREE from 'three';
import { clamp, damp } from './collision';
import { CONFIG } from './config';

const C = CONFIG.camera;
/** The collision rays' sideways offsets (m): the middle, and the near plane's half-width either side. */
const SIDE_RAYS = [0, -0.18, 0.18] as const;
/** Seconds a pulled-in camera waits, clear, before it eases back out. */
const HOLD_IN = 0.3;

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
  /** How far back it sits, at the hip and aimed: CONFIG's, or a room's own (setFraming). */
  private hipDistance: number = C.hip.distance;
  private aimDistance: number = C.aim.distance;
  /**
   * Seconds left before a pulled-in camera may ease back out. Without it a ray grazing a door frame or a chair back
   * hits one frame and misses the next: the camera snaps in, eases out, snaps in again (the indoor shake).
   */
  private holdIn = 0;
  private readonly side = new THREE.Vector3();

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

  /** A closer camera for a small room (spec 0037), or null for the usual one. */
  setFraming(f: { distance: number; aimDistance: number } | null): void {
    this.hipDistance = f?.distance ?? C.hip.distance;
    this.aimDistance = f?.aimDistance ?? C.aim.distance;
    this.currentDistance = this.hipDistance; // the next update pulls it in if a wall is in the way
    this.holdIn = 0;
  }

  reset(): void {
    this.recoil = 0;
    this.yaw = 0;
    this.pitch = -0.15;
    this.aimBlend = 0;
    this.hipDistance = C.hip.distance;
    this.aimDistance = C.aim.distance;
    this.currentDistance = C.hip.distance;
    this.holdIn = 0;
  }

  update(dt: number, target: THREE.Vector3, aiming: boolean, colliders: readonly THREE.Object3D[]): void {
    this.aimBlend = damp(this.aimBlend, aiming ? 1 : 0, 12, dt);
    const a = this.aimBlend;
    const distance = THREE.MathUtils.lerp(this.hipDistance, this.aimDistance, a);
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
    // view's height at his distance. The distance it wants, not the one a wall has pulled it in to: from that the pivot
    // moved as the camera did, so the ray swung off the wall's edge, the camera eased out, the ray swung back onto the
    // edge, and it snapped in again, a few times a second (the shake walking by the apartment's partition, spec 0037).
    const off = C.headOffset * 2 * distance * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    this.pivot.set(target.x, target.y + C.headHeight + off, target.z).addScaledVector(this.right, off);
    this.toCam.copy(this.forward).negate();

    // Collision: pull camera in when something is between pivot and the desired spot. Three rays, the middle one and
    // one either side of it as wide as the lens, so an edge passing behind him doesn't flick it in and out.
    let allowed = distance;
    for (const s of SIDE_RAYS) {
      this.side.copy(this.pivot).addScaledVector(this.right, s);
      this.raycaster.set(this.side, this.toCam);
      this.raycaster.far = distance + C.collisionPadding;
      const hit = this.raycaster.intersectObjects(colliders as THREE.Object3D[], false)[0];
      if (hit) allowed = Math.min(allowed, Math.max(0.3, hit.distance - C.collisionPadding));
    }
    // Snap in instantly; ease back out only once it has been clear for a moment.
    this.holdIn = Math.max(0, this.holdIn - dt);
    if (allowed < this.currentDistance - 0.01) {
      this.currentDistance = allowed;
      this.holdIn = HOLD_IN;
    } else if (this.holdIn <= 0) this.currentDistance = damp(this.currentDistance, allowed, 4, dt);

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
