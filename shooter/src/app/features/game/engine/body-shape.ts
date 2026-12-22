import * as THREE from 'three';
import type { Triangles } from './bullet-shapes';
import type { Aabb } from './collision';

/**
 * What Thomas stands on when he jumps on a car (2026-12-22; the user: "I jumped on to a car, and the character is
 * floating in the car hitbox"). A car's box is as tall as its roof from end to end, so over the bonnet he stood in the
 * air. Its top is felt from above instead, on a grid, and made solid in convex slices from the ground up: bonnet,
 * windscreen, roof and boot each at their own height, the sides where the body is.
 */

/** A slice about this long (m); and how many heights are felt across it. */
const SLICE = 0.32;
const ACROSS = 7;
/** Feeling for the sides, in steps of this (m). */
const EDGE = 0.04;
/** A dip across a slice deeper than this (m) is kept (a lorry's bed between its boards): it is cut lengthways too. */
const DIP = 0.08;
const DOWN = new THREE.Vector3(0, -1, 0);

/** The slices, each the corners of a convex solid (x, y, z in turn). Empty if there's no body to feel. It may stop on the way. */
export function* loft(shape: Triangles, b: Aabb): Generator<void, Float32Array[]> {
  const alongX = b.maxX - b.minX >= b.maxZ - b.minZ;
  const [a0, a1, c0, c1] = alongX ? [b.minX, b.maxX, b.minZ, b.maxZ] : [b.minZ, b.maxZ, b.minX, b.maxX];
  const o = new THREE.Vector3();
  const top = b.maxY + 0.3;
  /** The body's top at `a` along it and `c` across, or null where there is none. */
  const feel = (a: number, c: number): number | null => {
    o.set(alongX ? a : c, top, alongX ? c : a);
    return shape.cast(o, DOWN, 0, top - b.minY) ? top - shape.met : null;
  };

  const n = Math.max(2, Math.round((a1 - a0) / SLICE));
  const at = Array.from({ length: n + 1 }, (_, i) => a0 + 0.03 + (i / n) * (a1 - a0 - 0.06));
  const sides: ([number, number] | null)[] = [];
  for (const a of at) {
    let lo = c0;
    let hi = c1;
    while (lo < hi && feel(a, lo) === null) lo += EDGE;
    while (hi > lo && feel(a, hi) === null) hi -= EDGE;
    sides.push(hi - lo > 0.3 ? [lo, hi] : null);
    yield;
  }
  // A door mirror sticks out at one place: there the sides are its neighbours'.
  const mid = (i: number, k: 0 | 1): number => {
    const near = [i - 1, i, i + 1].map((j) => sides[j]?.[k]).filter((v): v is number => v !== undefined).sort((x, y) => x - y);
    return near.length === 3 ? near[1] : (sides[i]?.[k] ?? 0);
  };

  interface Row {
    a: number;
    c: number[];
    h: number[];
  }
  const rows: (Row | null)[] = [];
  for (let i = 0; i <= n; i++) {
    if (!sides[i]) {
      rows.push(null);
      continue;
    }
    const [lo, hi] = [mid(i, 0), mid(i, 1)];
    const c = Array.from({ length: ACROSS }, (_, j) => lo + ((j + 0.02 * (j === 0 ? 1 : j === ACROSS - 1 ? -1 : 0)) / (ACROSS - 1)) * (hi - lo));
    const felt = c.map((v) => feel(at[i], v));
    // (A gap in the model takes the height beside it.)
    const h = felt.map((v, j) => v ?? felt[j - 1] ?? felt[j + 1] ?? felt.find((x) => x !== null) ?? b.minY + 0.1);
    rows.push({ a: at[i], c, h });
    yield;
  }

  const out: Float32Array[] = [];
  const solid = (p: Row, q: Row, from: number, to: number): void => {
    const pts: number[] = [];
    for (const r of [p, q]) {
      for (let j = from; j <= to; j++) for (const y of [b.minY, Math.max(b.minY + 0.05, r.h[j])]) pts.push(alongX ? r.a : r.c[j], y, alongX ? r.c[j] : r.a);
    }
    out.push(Float32Array.from(pts));
  };
  for (let i = 0; i < n; i++) {
    const [p, q] = [rows[i], rows[i + 1]];
    if (!p || !q) continue;
    if (dip(p.h) < DIP && dip(q.h) < DIP) solid(p, q, 0, ACROSS - 1);
    else for (let j = 0; j < ACROSS - 1; j++) solid(p, q, j, j + 1);
  }
  return out;
}

/** How far a row of heights sinks below a line drawn between any two of them. */
function dip(h: readonly number[]): number {
  let most = 0;
  for (let i = 0; i < h.length; i++) {
    for (let j = i + 2; j < h.length; j++) for (let k = i + 1; k < j; k++) most = Math.max(most, h[i] + ((h[j] - h[i]) * (k - i)) / (j - i) - h[k]);
  }
  return most;
}
