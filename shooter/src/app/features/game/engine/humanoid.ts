import * as THREE from 'three';
import type { FloorProbe } from './foot-ik';
import type { Grip } from './weapon';

/** What the body is doing, for skeletal animation (see thomas-model.ts, thug-model.ts). */
export type MotionState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch'
  | 'crouch_walk'
  /** Sidesteps (spec 0030): walking to his left or right without turning. */
  | 'strafe_l'
  | 'strafe_r'
  /** Stepping backwards without turning (the thugs, 2026-12-19). */
  | 'walk_back'
  /** Crouched sidesteps (spec 0031). */
  | 'crouch_strafe_l'
  | 'crouch_strafe_r'
  | 'jump'
  | 'dive'
  /** Shootdodges backwards and sideways (spec 0031): he keeps facing where he aims. */
  | 'dive_back'
  | 'dive_left'
  | 'dive_right'
  /** Getting up after each of those (2026-12-19). */
  | 'getup'
  | 'getup_back'
  | 'getup_left'
  | 'getup_right'
  /** On a ladder (the fire escape's): the clip plays at his climbing speed, backwards going down. */
  | 'climb'
  /** Getting up off the edge of the bed (spec 0037): played once, the opening. */
  | 'stand_up'
  /** The takedowns (spec 0040): played once, each with its own fall on the thug (story/takedowns.ts). */
  | 'takedown_1'
  | 'takedown_2'
  | 'takedown_3'
  | 'takedown_4'
  | 'death';

export interface Motion {
  state: MotionState;
  /** Ground speed in m/s; negative when moving backwards (plays the gait in reverse). */
  speed: number;
  /**
   * His velocity against where his body faces (m/s): with it a thug's gaits are blended by direction (a diagonal is part
   * walk, part sidestep) instead of switched between (thug-model.ts).
   */
  move?: { ahead: number; right: number };
  /** Seconds to blend into this state's clip, when not the usual (the dive's quick crouch). */
  fade?: number;
  /** Where in the clip he is (s), when the game says so itself instead of letting it play (the dive, 2026-12-19). */
  clipTime?: number;
  /** Where he aims (a unit vector, world): in a dive his chest, arms and gun turn to it whatever his body is doing. */
  aim?: THREE.Vector3;
  /** Aiming or shooting: a gun he carries low on the move comes up to his shoulder. */
  gunUp?: boolean;
  /** Playback rate of a clip played once (a quicker takedown); 1 if unset. */
  rate?: number;
  /** Radians he looks round from the hips up (positive: to his left), his feet staying put (look-twist.ts). */
  twist?: number;
  /** A body he drags by the collar (2026-12-20): where the collar is (world). He bends to it, both hands on it. */
  drag?: THREE.Vector3;
  /** Standing, stepping his feet round on the spot: 1 to his left, -1 to his right (only his legs do it). */
  turn?: number;
}

export interface Humanoid {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  /** Optional part (e.g. a coat skirt) that sways with the stride. */
  sway?: THREE.Object3D;
  /** Muzzle (only when built with a gun); the equipped gun's once one hangs on gunMount. */
  muzzle?: THREE.Object3D;
  /** Where a gun model's grip goes, in the right hand (rigged Thomas; spec 0008). */
  gunMount?: THREE.Object3D;
  /** Where a pistol goes, when the hand holds it differently from a long gun (else gunMount). */
  pistolMount?: THREE.Object3D;
  /** Switches the arms between the long-gun hold and the two-handed pistol hold. */
  setGrip?: (grip: Grip) => void;
  /** The grip last set with setGrip. */
  grip?: Grip;
  /** Whether he wears the trench coat (rigged Thomas: the coat body, or the shirt-sleeves one). Default true. */
  coat?: boolean;
  /** Puts the coat on or takes it off (rigged Thomas only; before the model loads it is remembered in coat). */
  setCoat?: (on: boolean) => void;
  materials: THREE.MeshStandardMaterial[];
  /** Meshes to raycast against for hits. */
  hitMeshes: THREE.Mesh[];
  /** Skeletal animation driver (see thomas-model.ts); when set it replaces animateLegs. */
  animate?: (dt: number, motion: Motion) => void;
  /** The clip the skeletal animation is playing (for debugging and tests). */
  clipName?: () => string;
  /** How long a clip is (s), if the model has it. */
  clipSeconds?: (clip: string) => number | undefined;
  /**
   * Where a clip has carried him `t` seconds in, over the ground: metres to his right (x) and ahead (y) of where he
   * started it. The clip itself stays over the root; whoever plays it moves him. False if the clip has none.
   */
  rootMotion?: (clip: string, t: number, out: THREE.Vector2) => boolean;
  /** Plays the firing recoil on top of whatever the body is doing; `weapon` (its id) picks the gun's own, if any. */
  recoil?: (weapon?: string) => void;
  /** Plays the attack (a punch, or the weapon's recoil) on top of whatever the body is doing (thugs). */
  attack?: () => void;
  /** Plays a flinch from being hit on top of whatever the body is doing (thugs). */
  flinch?: () => void;
  /** Hit at `point` by something going `dir` (world): that part of him is thrown by it and springs back (hit-react.ts). */
  struck?: (point: THREE.Vector3, dir: THREE.Vector3, force: number) => void;
  /** The floor under a foot, when the game can tell (physics): the thugs' feet follow it (foot-ik.ts). */
  floorAt?: FloorProbe;
  /** The skinned figure itself (thugs), and letting go of it: no clip plays on it again (a ragdoll has it, ragdoll.ts). */
  figure?: THREE.Object3D;
  goLimp?: () => void;
  /** Dead to a takedown (thugs, spec 0040): his death is this clip instead, after `wait` seconds standing. */
  fall?: (clip: string, wait: number, rate?: number) => void;
  /** A gunman's gun out (in his hands) or put away, arms hanging (spec 0024). */
  setArmed?: (armed: boolean) => void;
  /** The gun in his hand, if the model has one to show (thugs): what a disarm shot aims at, and takes. */
  gun?: THREE.Object3D;
  /** His gun is gone for good (shot out of his hand): never shown again. */
  dropGun?: () => void;
  /** He has it back in his hand (picked up off the ground). */
  takeGun?: () => void;
  /** A gunman with his gun up on his man (2026-12-19): his arms hold the aim while his legs walk, sidestep or back off. */
  setAiming?: (aiming: boolean) => void;
  dispose(): void;
}

export interface HumanoidOptions {
  color: number;
  height: number;
  visorColor?: number;
  withGun?: boolean;
}

/**
 * Primitive-built character facing -Z. Feet at y = 0.
 * Proportions scale with `height`.
 */
export function buildHumanoid({ color, height, visorColor = 0x222831, withGun = false }: HumanoidOptions): Humanoid {
  const s = height / 1.8;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.7, transparent: true });
  const visorMat = new THREE.MeshStandardMaterial({ color: visorColor, roughness: 0.2, metalness: 0.3, emissive: visorColor, emissiveIntensity: 0.6, transparent: true });
  const materials = [bodyMat, darkMat, visorMat];
  const geos: THREE.BufferGeometry[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, hit = true): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (hit) hitMeshes.push(m);
    return m;
  };

  const torso = mesh(new THREE.CapsuleGeometry(0.3 * s, 0.5 * s, 4, 10), bodyMat);
  torso.position.y = 1.15 * s;
  const head = mesh(new THREE.SphereGeometry(0.22 * s, 14, 10), bodyMat);
  head.position.y = 1.62 * s;
  head.userData['head'] = true; // a bullet here is a headshot
  const visor = mesh(new THREE.BoxGeometry(0.3 * s, 0.09 * s, 0.1 * s), visorMat, false);
  visor.position.set(0, 1.64 * s, -0.19 * s);
  body.add(torso, head, visor);

  const makeLeg = (x: number): THREE.Object3D => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.78 * s, 0);
    const leg = mesh(new THREE.CapsuleGeometry(0.11 * s, 0.5 * s, 4, 8), darkMat);
    leg.position.y = -0.38 * s;
    hip.add(leg);
    root.add(hip);
    return hip;
  };
  const leftLeg = makeLeg(-0.15 * s);
  const rightLeg = makeLeg(0.15 * s);

  let muzzle: THREE.Object3D | undefined;
  if (withGun) {
    const gun = new THREE.Group();
    gun.position.set(0.32 * s, 1.2 * s, -0.25 * s);
    const barrel = mesh(new THREE.BoxGeometry(0.1, 0.14, 0.8), darkMat, false);
    barrel.position.z = -0.25;
    const mag = mesh(new THREE.BoxGeometry(0.07, 0.2, 0.1), darkMat, false);
    mag.position.set(0, -0.14, -0.2);
    gun.add(barrel, mag);
    muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.68);
    gun.add(muzzle);
    body.add(gun);
  } else {
    const armGeo = new THREE.CapsuleGeometry(0.09 * s, 0.45 * s, 4, 8);
    for (const x of [-0.4, 0.4]) {
      const arm = mesh(armGeo.clone(), bodyMat);
      arm.position.set(x * s, 1.2 * s, -0.15 * s);
      arm.rotation.x = Math.PI / 2.4;
      body.add(arm);
    }
    armGeo.dispose();
  }

  return {
    root,
    body,
    leftLeg,
    rightLeg,
    muzzle,
    materials,
    hitMeshes,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/** Swings legs based on a phase that advances with distance travelled. */
export function animateLegs(h: Humanoid, phase: number, amount: number): void {
  const swing = Math.sin(phase) * 0.7 * amount;
  h.leftLeg.rotation.x = swing;
  h.rightLeg.rotation.x = -swing;
  if (h.sway) {
    h.sway.rotation.x = Math.abs(Math.sin(phase)) * 0.08 * amount;
    h.sway.rotation.z = Math.sin(phase) * 0.03 * amount;
  }
}
