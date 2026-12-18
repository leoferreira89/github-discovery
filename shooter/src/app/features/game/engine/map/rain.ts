import * as THREE from 'three';

const COUNT = 2600;
const RADIUS = 26;
const HEIGHT = 22;
const SPEED = 24;
const LENGTH = 0.55;

/** Rain streaks (line segments) recycled around a moving focus point (the player). */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private readonly positions: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.LineBasicMaterial({ color: 0x9fb2cc, transparent: true, opacity: 0.32, depthWrite: false });

  constructor() {
    this.positions = new Float32Array(COUNT * 6);
    for (let i = 0; i < COUNT; i++) this.respawn(i, 0, 0, Math.random() * HEIGHT);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  /** How hard it rains, 0..1 (spec 0042: it stops at the quay): fewer streaks, and fainter. */
  setLevel(level: number): void {
    const k = Math.min(1, Math.max(0, level));
    this.material.opacity = 0.32 * k;
    this.geometry.setDrawRange(0, Math.round(COUNT * k) * 2);
  }

  update(dt: number, focus: THREE.Vector3): void {
    if (!this.mesh.visible) return; // indoors (spec 0035 #9)
    const p = this.positions;
    const dy = SPEED * dt;
    const dx = dy * 0.08; // slight wind slant
    for (let i = 0; i < COUNT; i++) {
      const o = i * 6;
      p[o + 1] -= dy;
      p[o + 4] -= dy;
      p[o] += dx;
      p[o + 3] += dx;
      const far = Math.abs(p[o] - focus.x) > RADIUS || Math.abs(p[o + 2] - focus.z) > RADIUS;
      if (p[o + 4] < 0 || far) this.respawn(i, focus.x, focus.z, HEIGHT * (0.6 + Math.random() * 0.4));
    }
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  private respawn(i: number, cx: number, cz: number, y: number): void {
    const o = i * 6;
    const x = cx + (Math.random() * 2 - 1) * RADIUS;
    const z = cz + (Math.random() * 2 - 1) * RADIUS;
    const p = this.positions;
    p[o] = x;
    p[o + 1] = y;
    p[o + 2] = z;
    p[o + 3] = x - LENGTH * 0.08;
    p[o + 4] = y + LENGTH;
    p[o + 5] = z;
  }
}
