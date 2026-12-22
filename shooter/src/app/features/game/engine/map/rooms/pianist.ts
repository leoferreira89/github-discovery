import * as THREE from 'three';
import { turn } from '../../foot-ik';
import { LEFT_HAND, PIECE_SECONDS, RIGHT_HAND } from './pianist-notes';

/**
 * The pianist in the Riverside's lobby (2026-12-22; the user: "a man playing the piano very softly on the entrance"). A
 * street figure sitting (its own `sit_chair` clip); on top of it his arms reach for the keys (a two-bone solve, as for
 * the body Thomas drags), each hand going where its next note is and coming down on it as it is heard: the notes were read
 * off the recording (tools/audio/piano_notes.py). His back and head move a little with the music.
 */

/** The keyboard, from the piano's own middle (tools/blender/lobby_piano.py), front to +z: its top, and where fingertips land. */
export const KEYBOARD = { half: 0.612, y: 0.735, z: 0.69 } as const;
/** The bench's middle, and where he sits on it (forward, as a pianist does: his arms are short). */
export const BENCH = { z: 1.22, sit: 1.14 } as const;
/** His wrist against his fingertips on the keys: behind them, and above. */
const WRIST = { back: 0.1, up: 0.062 } as const;
/** How far a hand comes off the keys between notes (m), and the seconds a stroke takes to fall. */
const LIFT = 0.035;
const FALL = 0.09;
/** The hands never closer than this (m). */
const APART = 0.2;

type Notes = readonly (readonly [number, number])[];

/** Where a key is along the keyboard, metres from its middle (bass −, treble +). */
export function keyX(midi: number): number {
  return THREE.MathUtils.clamp(((midi - 21) / 87) * 2 - 1, -1, 1) * KEYBOARD.half;
}

/** A hand at `t` seconds into the piece: along the keyboard, how far off the keys (0..1), and how fresh its last stroke is (1..0). */
export function handAt(notes: Notes, t: number, out: { x: number; lift: number; press: number }): void {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid][0] <= t) lo = mid + 1;
    else hi = mid;
  }
  const last = notes[Math.max(0, lo - 1)];
  const next = notes[Math.min(notes.length - 1, lo)];
  const gap = Math.max(0.01, next[0] - last[0]);
  const since = Math.max(0, t - last[0]);
  const to = next[0] - t;
  // It stays on the note a moment, then goes over to the next and is there just before it.
  const k = THREE.MathUtils.smoothstep(since / gap, 0.25, 0.85);
  out.x = THREE.MathUtils.lerp(keyX(last[1]), keyX(next[1]), k);
  const up = THREE.MathUtils.smoothstep(since, 0.12, 0.35);
  const down = to > 0 ? THREE.MathUtils.smoothstep(to, 0, FALL) : 1;
  out.lift = Math.min(up, down) * Math.min(1, gap / 0.5);
  out.press = Math.exp(-since * 5);
}

interface Arm {
  side: -1 | 1;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  index: THREE.Object3D[];
  thumb: THREE.Object3D;
  notes: Notes;
  /** Where his hand really is, easing after where it should be. */
  x: number;
}

/**
 * Poses `root` (a Mixamo figure on the bench, its clip already applied this frame) at the piano whose middle is `piano`
 * (world; its keyboard to +z). `heard`: seconds into the piece as it sounds, or null while nothing does (he plays on by
 * his own clock). Null if the figure lacks the bones.
 */
export function pianist(root: THREE.Object3D, piano: { x: number; z: number }): ((dt: number, heard: number | null) => void) | null {
  const bone = (n: string): THREE.Object3D | undefined => root.getObjectByName(`mixamorig${n}`) ?? root.getObjectByName(`mixamorig:${n}`);
  const arms: Arm[] = [];
  for (const [name, side, notes] of [
    ['Left', -1, LEFT_HAND],
    ['Right', 1, RIGHT_HAND],
  ] as const) {
    const upper = bone(`${name}Arm`);
    const lower = bone(`${name}ForeArm`);
    const hand = bone(`${name}Hand`);
    const thumb = bone(`${name}HandThumb1`);
    const index = [1, 2, 3].map((i) => bone(`${name}HandIndex${i}`)).filter((b): b is THREE.Object3D => !!b);
    if (!upper || !lower || !hand || !thumb || !index.length) return null;
    arms.push({ side, upper, lower, hand, thumb, index, notes, x: side * 0.25 });
  }
  const spine = ['Spine', 'Spine1', 'Spine2'].map(bone).filter((b): b is THREE.Object3D => !!b);
  const head = bone('Head');
  const posed = [...spine, ...(head ? [head] : []), ...arms.flatMap((a) => [a.upper, a.lower, a.hand, ...a.index])].map((b) => ({
    bone: b,
    clean: b.quaternion.clone(),
    wrote: b.quaternion.clone(),
  }));

  const q = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const [vA, vB, vC, vT, vPole, vElbow, vDir, vF, vS, vN] = Array.from({ length: 10 }, () => new THREE.Vector3());
  const have = new THREE.Matrix4();
  const want = new THREE.Matrix4();
  const at = { x: 0, lift: 0, press: 0 };
  let clock = 0;
  let lean = 0;

  /** Turns `b` so that `from` (a point it carries) swings to where `to` is. */
  const aim = (b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void => {
    b.getWorldPosition(vB);
    vC.subVectors(from, vB).normalize();
    vDir.subVectors(to, vB).normalize();
    turn(b, q.setFromUnitVectors(vC, vDir));
  };
  /** The frame of a flat hand into `m`: along the fingers, across to the thumb, and the third. */
  const frame = (m: THREE.Matrix4, fingers: THREE.Vector3, thumb: THREE.Vector3): THREE.Matrix4 => {
    fingers.normalize();
    thumb.addScaledVector(fingers, -thumb.dot(fingers)).normalize();
    vN.crossVectors(fingers, thumb);
    return m.makeBasis(fingers, thumb, vN);
  };
  const qHave = new THREE.Quaternion();

  return (dt, heard) => {
    clock = heard ?? (clock + dt) % PIECE_SECONDS;
    // (The mixer writes a bone only when its clip's value changes: back to the clip's own first, as thomas-model.ts.)
    for (const k of posed) {
      if (k.bone.quaternion.equals(k.wrote)) k.bone.quaternion.copy(k.clean);
      else k.clean.copy(k.bone.quaternion);
    }
    root.updateWorldMatrix(true, true);
    // His back: bent to the keys, over toward where his hands are, swaying with the phrases.
    const mid = (arms[0].x + arms[1].x) / 2;
    lean += (mid * 0.35 - lean) * Math.min(1, dt * 1.2);
    for (const b of spine) {
      turn(b, q.setFromAxisAngle(X, -(-0.045 + 0.016 * Math.sin(clock * 0.9))));
      turn(b, q.setFromAxisAngle(Z, -(lean * 0.3 + 0.012 * Math.sin(clock * 0.55 + 1))));
    }
    if (head) turn(head, q.setFromAxisAngle(X, -(0.02 + 0.05 * Math.sin(clock * 0.9 + 0.6) + 0.03 * Math.sin(clock * 0.31))));

    for (const a of arms) {
      handAt(a.notes, clock, at);
      a.x += (at.x - a.x) * Math.min(1, dt * 9);
    }
    // Two hands in the same octave stand off each other.
    const over = APART - (arms[1].x - arms[0].x);
    const off = over > 0 ? over / 2 : 0;
    for (const a of arms) {
      handAt(a.notes, clock, at);
      const lift = at.lift * LIFT;
      vT.set(piano.x + a.x + a.side * off, KEYBOARD.y + WRIST.up + lift, piano.z + KEYBOARD.z + WRIST.back);
      // Shoulder to wrist: the elbow out a little, and down.
      a.upper.getWorldPosition(vA);
      const l1 = vA.distanceTo(a.lower.getWorldPosition(vB));
      const l2 = vB.distanceTo(a.hand.getWorldPosition(vC));
      vDir.subVectors(vT, vA);
      const d = THREE.MathUtils.clamp(vDir.length(), 0.05, (l1 + l2) * 0.999);
      vDir.normalize();
      vPole.set(a.side * 0.45, -1, 0.35);
      vPole.addScaledVector(vDir, -vPole.dot(vDir)).normalize();
      const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      vElbow.copy(vA).addScaledVector(vDir, l1 * cos).addScaledVector(vPole, l1 * Math.sqrt(1 - cos * cos));
      aim(a.upper, a.lower.getWorldPosition(vF), vElbow);
      aim(a.lower, a.hand.getWorldPosition(vF), vT);
      // The hand flat over the keys: fingers to the piano, the thumb in, the palm down.
      a.hand.getWorldPosition(vA);
      vF.subVectors(a.index[a.index.length - 1].getWorldPosition(vF), vA);
      vS.subVectors(a.thumb.getWorldPosition(vS), vA);
      qHave.setFromRotationMatrix(frame(have, vF, vS)).invert();
      vF.set(a.side * -0.08, -0.4 + lift * 5, -1);
      vS.set(-a.side, -0.1, 0);
      turn(a.hand, q.setFromRotationMatrix(frame(want, vF, vS)).multiply(qHave));
      // Fingers curved onto the keys, more as they strike.
      const curl = 0.05 + 0.08 * at.press;
      for (const b of a.index) turn(b, q.setFromAxisAngle(X, -curl));
    }
    for (const k of posed) k.wrote.copy(k.bone.quaternion);
  };
}
