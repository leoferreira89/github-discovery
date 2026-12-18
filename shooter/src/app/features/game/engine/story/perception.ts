import * as THREE from 'three';
import type { Aabb } from '../collision';
import { hasLineOfSight } from '../enemy';

/**
 * What a guard can perceive (spec 0011, stealth): pure rules, no state, so they can be tested on their own.
 * A guard notices only what he sees (inside his view cone, in range, with a clear line) or hears (inside a sound's
 * radius). Nothing reaches him through the map by itself: a kill he did not see, a body he has not found and a shot
 * too far away leave him on his beat.
 */

/** Half the view cone, either side of where he faces. */
export const VIEW_HALF_ANGLE = THREE.MathUtils.degToRad(62);
export const VIEW_COS = Math.cos(VIEW_HALF_ANGLE);
/** Eye height above his feet. */
export const EYE_HEIGHT = 1.6;

/** How far he sees a man drop: in the light, in the dark. */
export const KILL_SIGHT = { lit: 18, dark: 10 } as const;
/** How far he spots a body on the ground: in the light, in the dark. */
export const BODY_SIGHT = { lit: 16, dark: 7 } as const;
/** Height of the point looked at on a body lying in the street. */
export const BODY_HEIGHT = 0.35;
/** Seconds between a guard's looks around for bodies (line-of-sight checks are not free). */
export const BODY_SCAN_INTERVAL = 0.25;

/**
 * In the dark (2026-12-18) a guard sees Thomas only this close, unless his flashlight is on him: then `full` m down
 * the middle of the beam (`core`, half-angle), less toward its edge (`edge`, at `side` m), nothing outside it.
 */
export const DARK_SIGHT = 0.5;
export const TORCH_SIGHT = { full: 6, side: 2.5, core: THREE.MathUtils.degToRad(16), edge: THREE.MathUtils.degToRad(38) } as const;

/** How far a man with his torch on sees in the dark toward (dx, dz) (m), facing `facing`; 0 outside the beam. */
export function torchReach(facing: number, dx: number, dz: number): number {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return TORCH_SIGHT.full;
  const f = forwardOf(facing);
  const angle = Math.acos(THREE.MathUtils.clamp((f.x * dx + f.z * dz) / len, -1, 1));
  if (angle <= TORCH_SIGHT.core) return TORCH_SIGHT.full;
  if (angle >= TORCH_SIGHT.edge) return 0;
  const t = (angle - TORCH_SIGHT.core) / (TORCH_SIGHT.edge - TORCH_SIGHT.core);
  return THREE.MathUtils.lerp(TORCH_SIGHT.full, TORCH_SIGHT.side, t);
}

/** How far Thomas's shots carry: an open gun brings the block to look, the silenced .32 only a man right there. */
export const SHOT_HEARD = { loud: 45, silenced: 5 } as const;
/** An alerted guard's shout: men he can see this far, and anyone this close even through a wall. */
export const SHOUT_SIGHT = 18;
export const SHOUT_NEAR = 7;

/** Forward unit vector of a model facing `yaw` (front at −z, see `yawTo`). */
export function forwardOf(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Is the offset (dx, dz) from him inside his view cone? Right on top of him counts as seen. */
export function inViewCone(facing: number, dx: number, dz: number, cosHalf: number = VIEW_COS): boolean {
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  const f = forwardOf(facing);
  return (f.x * dx + f.z * dz) / d >= cosHalf;
}

export interface Viewer {
  x: number;
  /** Height of his feet. */
  y: number;
  z: number;
  facing: number;
}

const eyeTmp = new THREE.Vector3();
const eyeTmpTarget = new THREE.Vector3();

/** Clear straight line from his eyes to `target`. */
export function lineOfSight(viewer: Viewer, target: THREE.Vector3, boxes: readonly Aabb[]): boolean {
  return hasLineOfSight(eyeTmp.set(viewer.x, viewer.y + EYE_HEIGHT, viewer.z), target, boxes);
}

/** He sees `target`: in range, inside his view cone and with a clear line. */
export function canSee(viewer: Viewer, target: THREE.Vector3, range: number, boxes: readonly Aabb[], cosHalf: number = VIEW_COS): boolean {
  const dx = target.x - viewer.x;
  const dz = target.z - viewer.z;
  if (Math.hypot(dx, dz) > range) return false;
  if (!inViewCone(viewer.facing, dx, dz, cosHalf)) return false;
  return lineOfSight(viewer, target, boxes);
}

/** How far a shot from Thomas's gun is heard. */
export function shotHeardRadius(silenced: boolean): number {
  return silenced ? SHOT_HEARD.silenced : SHOT_HEARD.loud;
}

/** A listener at (lx, lz) hears a sound made at (sx, sz) that carries `radius` metres. */
export function hears(lx: number, lz: number, sx: number, sz: number, radius: number): boolean {
  return Math.hypot(lx - sx, lz - sz) <= radius;
}

const heardTmp = new THREE.Vector3();

/**
 * Indoors (spec 0041 E3) a sound in another room carries only through the wall close by: a man hears it within
 * SHOUT_NEAR, or with a clear line from his eyes to where it was made (`sy` high). There is no pathfinding, so a man
 * who heard it through a wall from further off would walk straight at it and slide along the partition.
 */
export function heardIndoors(listener: Viewer, sx: number, sy: number, sz: number, boxes: readonly Aabb[]): boolean {
  if (Math.hypot(listener.x - sx, listener.z - sz) <= SHOUT_NEAR) return true;
  return lineOfSight(listener, heardTmp.set(sx, sy, sz), boxes);
}

/** Does a shouting guard reach another: one he can see (no cone: a shout turns heads), or one close enough to hear through a wall. */
export function shoutReaches(from: Viewer, to: Viewer, boxes: readonly Aabb[]): boolean {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  if (d <= SHOUT_NEAR) return true;
  if (d > SHOUT_SIGHT) return false;
  return lineOfSight(from, eyeTmpTarget.set(to.x, to.y + EYE_HEIGHT, to.z), boxes);
}

// ---------------------------------------------------------------- the black car's men (spec 0031 #11: "Take him alive!")

/**
 * They were sent to collect him breathing: they close in with saps and fists, and the gunmen aim low. They shoot to
 * kill only once a long fight has gone on, or a man of theirs near death is still being shot at.
 */
export const AMBUSH = {
  /** Seconds of fighting after which they stop being careful. */
  lethalAfter: 30,
  /** A man this hurt (fraction of his health) who is still being shot at fires back for real. */
  nearDeath: 0.35,
  /** "Still being shot at": Thomas fired within this many seconds. */
  shotWithin: 2,
  /** Sap / fist: reach (m), damage, seconds between swings. */
  sap: { reach: 1.7, damage: 7, cooldown: 1.25 },
  /** A round at the legs: damage, and seconds between shots. */
  legShot: { damage: 3, cooldown: 2.2 },
  /** Gunmen fire at his legs only from further than this; closer, they go for the sap. */
  legShotMin: 4,
  /** How fast they close in (m/s). */
  closeSpeed: 4.2,
} as const;

export type AmbushIntent = 'subdue' | 'kill';

/** Whether one of the car's men still tries to take Thomas alive. */
export function ambushIntent(engaged: number, healthFrac: number, sinceThomasShot: number): AmbushIntent {
  if (engaged >= AMBUSH.lethalAfter) return 'kill';
  if (healthFrac <= AMBUSH.nearDeath && sinceThomasShot <= AMBUSH.shotWithin) return 'kill';
  return 'subdue';
}

/** A subduing blow or leg shot that would finish him leaves him downed (taken), not dead. */
export function subdueOutcome(health: number, damage: number): 'hurt' | 'downed' {
  return health - damage <= 0 ? 'downed' : 'hurt';
}
