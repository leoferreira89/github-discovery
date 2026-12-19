import * as THREE from 'three';
import { turn } from './foot-ik';

/**
 * The skirt of Thomas's coat (2026-12-19). The model has chains of bones round it (coat_<i>_a at the waist, _b at mid
 * thigh, _c a leaf at the hem: thomas_rigged.py) that no clip moves. Each chain is two points on strings here: they
 * hang, trail a little behind his movement, are pulled back toward the coat's own shape, and are pushed out of his
 * thighs and shins (so a knee coming up lifts the coat instead of going through it) and off the floor.
 * A handful of points: nothing a frame would notice.
 */
const SIM = {
  /** How much of his own movement the coat goes along with at once (the rest it catches up on: the trail). */
  follow: 0.82,
  /** Speed kept per second (air drag), pull back to the coat's shape per second, gravity (m/s^2). */
  keep: 0.02,
  shape: 9,
  gravity: 7,
  /** His legs, as capsules (m): thigh and shin, with the cloth's own thickness on top. */
  thigh: 0.125,
  shin: 0.1,
  floor: 0.03,
  /** A longer frame than this is simulated as this (s); a jump further than `teleport` m puts the coat back at rest. */
  maxDt: 1 / 20,
  teleport: 1.5,
};

interface Chain {
  a: THREE.Object3D;
  b: THREE.Object3D;
  c: THREE.Object3D;
  restA: THREE.Quaternion;
  restB: THREE.Quaternion;
  mid: THREE.Vector3;
  tip: THREE.Vector3;
  midWas: THREE.Vector3;
  tipWas: THREE.Vector3;
}

export interface CoatSim {
  /** After the clip (and anything else) has posed him. `floorY`: the ground under him. */
  update(dt: number, floorY: number): void;
}

const A = new THREE.Vector3();
const restMid = new THREE.Vector3();
const restTip = new THREE.Vector3();
const from = new THREE.Vector3();
const to = new THREE.Vector3();
const moved = new THREE.Vector3();
const q = new THREE.Quaternion();
const p0 = new THREE.Vector3();
const p1 = new THREE.Vector3();
const near = new THREE.Vector3();

/** Null if the model has no coat bones. */
export function coatSim(model: THREE.Object3D): CoatSim | null {
  const chains: Chain[] = [];
  for (let i = 0; ; i++) {
    const a = model.getObjectByName(`coat_${i}_a`);
    const b = model.getObjectByName(`coat_${i}_b`);
    const c = model.getObjectByName(`coat_${i}_c`);
    if (!a || !b || !c) break;
    chains.push({
      a,
      b,
      c,
      restA: a.quaternion.clone(),
      restB: b.quaternion.clone(),
      mid: new THREE.Vector3(),
      tip: new THREE.Vector3(),
      midWas: new THREE.Vector3(),
      tipWas: new THREE.Vector3(),
    });
  }
  if (!chains.length) return null;
  const bone = (n: string) => model.getObjectByName(`mixamorig${n}`);
  const legs = (['Left', 'Right'] as const)
    .flatMap((s) => [
      { from: bone(`${s}UpLeg`), to: bone(`${s}Leg`), r: SIM.thigh },
      { from: bone(`${s}Leg`), to: bone(`${s}Foot`), r: SIM.shin },
    ])
    .filter((l): l is { from: THREE.Object3D; to: THREE.Object3D; r: number } => !!l.from && !!l.to);
  const rootWas = new THREE.Vector3();
  let started = false;

  /** Pushes `p` out of his legs and up off the floor. */
  const collide = (p: THREE.Vector3, floorY: number): void => {
    for (const l of legs) {
      l.from.getWorldPosition(p0);
      l.to.getWorldPosition(p1);
      p1.sub(p0);
      const t = THREE.MathUtils.clamp(near.subVectors(p, p0).dot(p1) / p1.lengthSq(), 0, 1);
      near.copy(p0).addScaledVector(p1, t);
      const d = p.distanceTo(near);
      if (d < l.r && d > 1e-5) p.sub(near).multiplyScalar(l.r / d).add(near);
    }
    if (p.y < floorY + SIM.floor) p.y = floorY + SIM.floor;
  };
  /** Keeps `p` at `length` from `anchor`. */
  const tether = (p: THREE.Vector3, anchor: THREE.Vector3, length: number): void => {
    from.subVectors(p, anchor);
    const d = from.length();
    if (d > 1e-5) p.copy(anchor).addScaledVector(from, length / d);
  };

  return {
    update(dt, floorY) {
      for (const k of chains) {
        k.a.quaternion.copy(k.restA);
        k.b.quaternion.copy(k.restB);
      }
      model.updateWorldMatrix(true, true);
      model.getWorldPosition(A);
      const jumped = !started || A.distanceTo(rootWas) > SIM.teleport;
      moved.subVectors(A, rootWas).multiplyScalar(SIM.follow);
      rootWas.copy(A);
      started = true;
      const step = Math.min(dt, SIM.maxDt);
      const keep = Math.pow(SIM.keep, step);
      const pull = 1 - Math.exp(-SIM.shape * step);
      for (const k of chains) {
        k.a.getWorldPosition(A);
        k.b.getWorldPosition(restMid);
        k.c.getWorldPosition(restTip);
        const upper = A.distanceTo(restMid);
        const lower = restMid.distanceTo(restTip);
        if (jumped || step <= 0) {
          k.mid.copy(restMid);
          k.tip.copy(restTip);
          k.midWas.copy(restMid);
          k.tipWas.copy(restTip);
        } else {
          for (const [p, was, rest] of [
            [k.mid, k.midWas, restMid],
            [k.tip, k.tipWas, restTip],
          ] as const) {
            from.subVectors(p, was).multiplyScalar(keep); // its own speed
            was.copy(p).add(moved);
            p.add(moved).add(from);
            p.y -= SIM.gravity * step * step;
            p.lerp(rest, pull);
          }
          for (let i = 0; i < 2; i++) {
            tether(k.mid, A, upper);
            collide(k.mid, floorY);
            tether(k.tip, k.mid, lower);
            collide(k.tip, floorY);
          }
          tether(k.mid, A, upper);
          tether(k.tip, k.mid, lower);
        }
        // The bones, pointed along the strings.
        from.subVectors(restMid, A).normalize();
        to.subVectors(k.mid, A).normalize();
        turn(k.a, q.setFromUnitVectors(from, to));
        k.b.getWorldPosition(p0);
        k.c.getWorldPosition(from).sub(p0).normalize();
        to.subVectors(k.tip, p0).normalize();
        turn(k.b, q.setFromUnitVectors(from, to));
      }
    },
  };
}
