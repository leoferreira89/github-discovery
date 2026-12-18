import * as THREE from 'three';
import type { Aabb } from './collision';

/**
 * Thomas throws a rock (2026-12-18, in place of the whistle): hold G and the arc it will fly is drawn, with a ring
 * where it lands; let go and it goes. Where it lands it clatters, and the Eye's men near it go to look.
 */
export const ROCK = {
  /** Rocks he can carry. */
  max: 5,
  /** Throw speed (m/s) and gravity (m/s²). */
  speed: 12,
  gravity: 9.8,
  /** Lifted this much (rad) above where the camera looks: aimed at the crosshair, it drops onto about there. */
  lift: 0.22,
  /** Elevation limits (rad). */
  minPitch: -0.35,
  maxPitch: 1.05,
  /** How far its landing is heard (m), outdoors; indoors a man needs a line to it past SHOUT_NEAR (spec 0041 E3). */
  heard: 14,
  /** Simulation step (s) and the most points on the arc (~3 s of flight). */
  step: 1 / 30,
  points: 90,
} as const;

/** Where the arc ends: the point, whether it struck a wall rather than the floor, and the flight time (s). */
export interface Landing {
  x: number;
  y: number;
  z: number;
  wall: boolean;
  time: number;
}

/**
 * The arc from (ox, oy, oz), thrown at elevation `pitch` toward yaw `yaw` (forward is (-sin, -cos)): the points into
 * `out` (x, y, z each), until it meets a box or the floor. Returns the landing and the number of points written.
 */
export function rockArc(
  ox: number,
  oy: number,
  oz: number,
  yaw: number,
  pitch: number,
  boxes: readonly Aabb[],
  floorY: (x: number, z: number) => number,
  out: Float32Array,
): { landing: Landing; count: number } {
  const p = Math.max(ROCK.minPitch, Math.min(ROCK.maxPitch, pitch));
  const h = Math.cos(p) * ROCK.speed;
  const vx = -Math.sin(yaw) * h;
  let vy = Math.sin(p) * ROCK.speed;
  const vz = -Math.cos(yaw) * h;
  let x = ox;
  let y = oy;
  let z = oz;
  const max = Math.min(ROCK.points, Math.floor(out.length / 3));
  out[0] = x;
  out[1] = y;
  out[2] = z;
  let count = 1;
  const dt = ROCK.step;
  for (let i = 1; i < max; i++) {
    const nx = x + vx * dt;
    const ny = y + vy * dt - 0.5 * ROCK.gravity * dt * dt;
    const nz = z + vz * dt;
    vy -= ROCK.gravity * dt;
    // The first box this step's segment enters (slabs: a thin wall can't be stepped over), and the floor.
    let hit = 1;
    let wall = false;
    for (const b of boxes) {
      const t = segmentEnters(x, y, z, nx, ny, nz, b);
      if (t < hit) {
        hit = t;
        wall = true;
      }
    }
    if (ny <= floorY(nx, nz) || wall) {
      // Below the floor first? Halve back to where it met it.
      let a = 0;
      let b = hit;
      if (ny + (y - ny) * (1 - hit) <= floorY(x + (nx - x) * hit, z + (nz - z) * hit) || !wall) {
        for (let k = 0; k < 8; k++) {
          const m = (a + b) / 2;
          if (y + (ny - y) * m <= floorY(x + (nx - x) * m, z + (nz - z) * m)) b = m;
          else a = m;
        }
        if (b < hit || !wall) wall = false;
      }
      const u = wall ? Math.max(0, hit - 0.02) : a;
      x += (nx - x) * u;
      y += (ny - y) * u;
      z += (nz - z) * u;
      const fy = floorY(x, z);
      out[count * 3] = x;
      out[count * 3 + 1] = wall ? y : fy;
      out[count * 3 + 2] = z;
      count++;
      // Off a wall it drops at its foot.
      return { landing: { x, y: fy, z, wall, time: (i - 1 + u) * dt }, count };
    }
    x = nx;
    y = ny;
    z = nz;
    out[count * 3] = x;
    out[count * 3 + 1] = y;
    out[count * 3 + 2] = z;
    count++;
  }
  return { landing: { x, y: floorY(x, z), z, wall: false, time: (max - 1) * dt }, count };
}

/** Where along (x0..x1) the segment first enters box `b` (0..1), or Infinity if it doesn't. */
function segmentEnters(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b: Aabb): number {
  let t0 = 0;
  let t1 = 1;
  const axes: [number, number, number, number][] = [
    [x0, x1 - x0, b.minX, b.maxX],
    [y0, y1 - y0, b.minY, b.maxY],
    [z0, z1 - z0, b.minZ, b.maxZ],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o <= lo || o >= hi) return Infinity;
      continue;
    }
    let a = (lo - o) / d;
    let c = (hi - o) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** The drawn arc (dots) and ring while G is held, and the rock in the air once it's let go: three meshes in all. */
export class RockThrow {
  private readonly pts = new Float32Array(ROCK.points * 3);
  private readonly geo = new THREE.BufferGeometry();
  private readonly line: THREE.Points;
  private readonly ring: THREE.Mesh;
  private readonly rock: THREE.Mesh;
  /** The flight being shown: its points, how many, how long, and how far through. */
  private flight: { pts: Float32Array; count: number; time: number; t: number; landing: Landing } | null = null;
  private landing: Landing | null = null;
  private count = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pts, 3).setUsage(THREE.DynamicDrawUsage));
    // Dots, not a line: a 1-pixel line is lost in the rain; these keep their size (7 cm) in the world.
    this.line = new THREE.Points(
      this.geo,
      new THREE.PointsMaterial({ color: 0xfff1cf, size: 0.07, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false }),
    );
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.renderOrder = 5;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.28, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
    );
    this.ring.visible = false;
    this.ring.renderOrder = 5;
    this.rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06), new THREE.MeshStandardMaterial({ color: 0x5c5850, roughness: 0.95 }));
    this.rock.visible = false;
    scene.add(this.line, this.ring, this.rock);
  }

  /** In the air now? */
  get flying(): boolean {
    return !!this.flight;
  }

  /** G held: the arc from his hand, as it would fly now. */
  aim(ox: number, oy: number, oz: number, yaw: number, pitch: number, boxes: readonly Aabb[], floorY: (x: number, z: number) => number): void {
    const { landing, count } = rockArc(ox, oy, oz, yaw, pitch, boxes, floorY, this.pts);
    this.landing = landing;
    this.count = count;
    this.geo.setDrawRange(0, count);
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.geo.computeBoundingSphere();
    this.line.visible = true;
    this.ring.position.set(landing.x, landing.y + 0.03, landing.z);
    this.ring.visible = true;
  }

  /** G let go (or aiming stopped): the arc goes; with `release`, the rock flies it. Returns its landing if thrown. */
  stopAim(release: boolean): Landing | null {
    this.line.visible = false;
    this.ring.visible = false;
    const landing = this.landing;
    this.landing = null;
    if (!release || !landing || this.flight) return null;
    this.flight = { pts: this.pts.slice(0, this.count * 3), count: this.count, time: Math.max(landing.time, ROCK.step), t: 0, landing };
    this.rock.visible = true;
    this.rock.position.set(this.pts[0], this.pts[1], this.pts[2]);
    return landing;
  }

  /** Moves the rock along; returns its landing on the frame it lands. */
  update(dt: number): Landing | null {
    const f = this.flight;
    if (!f) return null;
    f.t += dt;
    const u = Math.min(1, f.t / f.time) * (f.count - 1);
    const i = Math.min(f.count - 2, Math.floor(u));
    const a = u - i;
    const p = f.pts;
    if (f.count > 1) {
      this.rock.position.set(
        p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * a,
        p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * a,
        p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * a,
      );
    }
    this.rock.rotation.x += dt * 9;
    this.rock.rotation.z += dt * 6;
    if (f.t < f.time) return null;
    this.flight = null;
    this.rock.visible = false;
    return f.landing;
  }

  /** Back to nothing drawn and nothing in the air (a reload, a room change). */
  reset(): void {
    this.flight = null;
    this.landing = null;
    this.line.visible = false;
    this.ring.visible = false;
    this.rock.visible = false;
  }

  dispose(): void {
    this.scene.remove(this.line, this.ring, this.rock);
    this.geo.dispose();
    (this.line.material as THREE.Material).dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
    this.rock.geometry.dispose();
    (this.rock.material as THREE.Material).dispose();
  }
}
