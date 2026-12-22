import * as THREE from 'three';
import { lin } from './whitlock-city-plan';

/**
 * Geometry for the city streets' one shader (whitlock-city-streets.ts), and the colours its shapes share.
 */

export const Z4: readonly number[] = [0, 0, 0, 0];
/** Shading kinds (aKind): the ground's, then the solids'. */
export const K = { stretch: 0, crossing: 1, yard: 2, water: 3, solid: 10, glow: 11, paint: 12, glass: 13, model: 15 } as const;

export const IRON = lin(0x141618);
export const LANTERN = [1.0, 0.72, 0.42].map((v) => v * 2.4);
export const GLASS = lin(0x0c1014);
export const CHROME = lin(0x8a8c90);
export const TYRE = lin(0x080808);
export const HEAD = [1.0, 0.9, 0.7].map((v) => v * 3.0);
export const TAIL = [1.0, 0.08, 0.04].map((v) => v * 2.2);

/** Geometry in the street shader's layout: position, normal, colour, kind, two vec4s (the street; a limb's swing). */
export class Geo {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly kind: number[] = [];
  readonly a: number[] = [];
  readonly b: number[] = [];
  readonly idx: number[] = [];
  /** The transform for what is added next (null: as given). */
  m: THREE.Matrix4 | null = null;
  private readonly nm = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();

  private vert(p: readonly number[], n: readonly number[], c: readonly number[], kind: number, A: readonly number[], B: readonly number[]): number {
    this.v.set(p[0], p[1], p[2]);
    if (this.m) this.v.applyMatrix4(this.m);
    this.pos.push(this.v.x, this.v.y, this.v.z);
    this.v.set(n[0], n[1], n[2]);
    if (this.m) this.v.applyMatrix3(this.nm.getNormalMatrix(this.m));
    this.v.normalize();
    this.nrm.push(this.v.x, this.v.y, this.v.z);
    this.col.push(c[0], c[1], c[2]);
    this.kind.push(kind);
    this.a.push(A[0], A[1], A[2], A[3]);
    this.b.push(B[0], B[1], B[2], B[3]);
    return this.pos.length / 3 - 1;
  }

  /** A quad a-b-c-d (wound to face n, whichever way it was given). */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], n: readonly number[], col: readonly number[], kind: number, A = Z4, B = Z4): void {
    this.e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const flip = this.e1.cross(this.e2).dot(this.v.set(n[0], n[1], n[2])) < 0;
    const i = [a, b, c, d].map((p) => this.vert(p, n, col, kind, A, B));
    if (flip) this.idx.push(i[0], i[2], i[1], i[0], i[3], i[2]);
    else this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** A triangle a-b-c (wound to face n). */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], n: readonly number[], col: readonly number[], kind: number, A = Z4): void {
    this.e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const flip = this.e1.cross(this.e2).dot(this.v.set(n[0], n[1], n[2])) < 0;
    const i = [a, b, c].map((p) => this.vert(p, n, col, kind, A, Z4));
    if (flip) this.idx.push(i[0], i[2], i[1]);
    else this.idx.push(i[0], i[1], i[2]);
  }

  /** A box round (cx, cy, cz), size sx × sy × sz; no bottom unless asked. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: readonly number[], kind: number, A = Z4, bottom = false): void {
    const [x0, x1, y0, y1, z0, z1] = [cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, kind, A);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], col, kind, A);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], col, kind, A);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, kind, A);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], col, kind, A);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, kind, A);
  }

  /** An upright prism round (cx, cz), `sides` faces, radius r0 at y0 to r1 at y1 (z squashed by sz); a lid if asked. */
  prism(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, col: readonly number[], kind: number, lid = false, A = Z4, sz = 1): void {
    const at = (k: number, r: number, y: number): number[] => {
      const a = (k / sides) * Math.PI * 2 + Math.PI / sides;
      return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r * sz];
    };
    for (let k = 0; k < sides; k++) {
      const am = ((k + 0.5) / sides) * Math.PI * 2 + Math.PI / sides;
      const n = [Math.cos(am), (r0 - r1) / Math.max(0.01, y1 - y0), Math.sin(am) / sz];
      this.quad(at(k, r0, y0), at(k + 1, r0, y0), at(k + 1, r1, y1), at(k, r1, y1), n, col, kind, A);
      if (lid) this.tri(at(k, r1, y1), at(k + 1, r1, y1), [cx, y1, cz], [0, 1, 0], col, kind, A);
    }
  }

  /** A cone (a canopy, a cap): rim radius r at y0, its point at y1; `under` its underside too. */
  cone(cx: number, cz: number, y0: number, y1: number, r: number, sides: number, col: readonly number[], kind: number, under = false, underCol = col): void {
    const at = (k: number): number[] => {
      const a = (k / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r];
    };
    const top = [cx, y1, cz];
    for (let k = 0; k < sides; k++) {
      const am = ((k + 0.5) / sides) * Math.PI * 2;
      this.tri(at(k), at(k + 1), top, [Math.cos(am) * (y1 - y0), r, Math.sin(am) * (y1 - y0)], col, kind);
      if (under) this.tri(at(k), at(k + 1), [cx, y0 + (y1 - y0) * 0.6, cz], [0, -1, 0], underCol, kind);
    }
  }

  /** Another geometry's triangles (its own normals; its colours if `col` is 'vertex'). */
  mesh(g: THREE.BufferGeometry, col: readonly number[] | 'vertex', kind: number): void {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = col === 'vertex' ? g.getAttribute('color') : null;
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const cc = col === 'vertex' ? (c ? [c.getX(i), c.getY(i), c.getZ(i)] : [0.1, 0.1, 0.1]) : col;
      this.vert([p.getX(i), p.getY(i), p.getZ(i)], n ? [n.getX(i), n.getY(i), n.getZ(i)] : [0, 1, 0], cc, kind, Z4, Z4);
    }
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) this.idx.push(base + idx.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(this.a, 4));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Runs `f` with g's transform set to a turn (about y) and a place. */
export function placed(g: Geo, x: number, y: number, z: number, ry: number, f: () => void): void {
  const prev = g.m;
  g.m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  f();
  g.m = prev;
}
