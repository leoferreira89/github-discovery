import * as THREE from 'three';

/** The floor's height under a point (x, y, z), looking a little above and below it; null when there is none there. */
export type FloorProbe = (x: number, y: number, z: number) => number | null;

interface Leg {
  thigh: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
  /** How far the floor under this foot is above (+) or below (-) the floor he stands on, smoothed (m). */
  offset: number;
}

/** A foot follows the floor up or down by no more than this (m): a kerb, a step, the lip of a ramp. */
const REACH = 0.3;
/** Under this (m) the floor is flat: nothing to do. */
const FLAT = 0.012;

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const t = new THREE.Vector3();
const ab = new THREE.Vector3();
const cb = new THREE.Vector3();
const axis = new THREE.Vector3();
const q = new THREE.Quaternion();
const pq = new THREE.Quaternion();
const v = new THREE.Vector3();

/** Turns `bone` by the world rotation `r`, about its own joint. */
export function turn(bone: THREE.Object3D, r: THREE.Quaternion): void {
  const parent = bone.parent;
  if (!parent) return;
  parent.getWorldQuaternion(pq);
  // local' = P^-1 · R · P · local
  bone.quaternion.premultiply(pq).premultiply(r).premultiply(pq.invert());
  bone.updateWorldMatrix(false, true);
}

/**
 * Feet on the floor they are over (2026-12-19): after the clip has posed him, each foot is moved up or down to the floor
 * under it (the kerb, a step), his hips sink to the lower one, and thigh and shin are turned to reach (a two-bone
 * solve). On flat ground it does nothing at all. Null if the figure hasn't a Mixamo pair of legs.
 */
export function footIk(model: THREE.Object3D): ((dt: number, baseY: number, floor: FloorProbe) => void) | null {
  const bone = (n: string) => model.getObjectByName(`mixamorig${n}`);
  const hips = bone('Hips');
  const make = (side: string): Leg | null => {
    const thigh = bone(`${side}UpLeg`);
    const shin = bone(`${side}Leg`);
    const foot = bone(`${side}Foot`);
    return thigh && shin && foot ? { thigh, shin, foot, offset: 0 } : null;
  };
  const left = make('Left');
  const right = make('Right');
  if (!hips || !left || !right) return null;
  const legs = [left, right];

  const reach = (leg: Leg, lift: number): void => {
    a.setFromMatrixPosition(leg.thigh.matrixWorld);
    b.setFromMatrixPosition(leg.shin.matrixWorld);
    c.setFromMatrixPosition(leg.foot.matrixWorld);
    t.copy(c);
    t.y += lift;
    const la = a.distanceTo(b);
    const lb = b.distanceTo(c);
    const d = THREE.MathUtils.clamp(a.distanceTo(t), Math.abs(la - lb) + 0.01, la + lb - 0.005);
    // The knee: open or close it until hip-to-ankle is as long as hip-to-target.
    ab.subVectors(a, b).normalize();
    cb.subVectors(c, b).normalize();
    const now = Math.acos(THREE.MathUtils.clamp(ab.dot(cb), -1, 1));
    const want = Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1));
    axis.crossVectors(cb, ab);
    if (axis.lengthSq() > 1e-8) {
      turn(leg.shin, q.setFromAxisAngle(axis.normalize(), now - want));
      c.setFromMatrixPosition(leg.foot.matrixWorld);
    }
    // The thigh: swing the ankle onto the target.
    v.subVectors(c, a).normalize();
    t.sub(a).normalize();
    turn(leg.thigh, q.setFromUnitVectors(v, t));
  };

  return (dt, baseY, floor) => {
    const k = 1 - Math.exp(-14 * dt);
    let any = false;
    for (const leg of legs) {
      c.setFromMatrixPosition(leg.foot.matrixWorld);
      const y = floor(c.x, baseY, c.z);
      const want = y === null ? 0 : THREE.MathUtils.clamp(y - baseY, -REACH, REACH);
      leg.offset += (want - leg.offset) * k;
      if (Math.abs(leg.offset) > FLAT) any = true;
    }
    if (!any) return;
    model.updateMatrixWorld(true); // the clip's pose, before it is bent
    // His hips come down to the lower foot (never up: the higher foot bends its knee instead).
    const sink = Math.min(left.offset, right.offset, 0);
    if (sink < 0 && hips.parent) {
      hips.getWorldPosition(v);
      v.y += sink;
      hips.position.copy(hips.parent.worldToLocal(v));
      hips.updateWorldMatrix(false, true);
    }
    for (const leg of legs) {
      const lift = leg.offset - sink;
      if (Math.abs(lift) > FLAT) reach(leg, lift);
    }
  };
}
