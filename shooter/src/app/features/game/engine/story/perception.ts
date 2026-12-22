import * as THREE from 'three';
import type { SightGrid } from './sight-grid';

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
export function lineOfSight(viewer: Viewer, target: THREE.Vector3, world: SightGrid): boolean {
  return world.sight(eyeTmp.set(viewer.x, viewer.y + EYE_HEIGHT, viewer.z), target) > 0;
}

/** He sees `target`: in range, inside his view cone and with a clear line. */
export function canSee(viewer: Viewer, target: THREE.Vector3, range: number, world: SightGrid, cosHalf: number = VIEW_COS): boolean {
  const dx = target.x - viewer.x;
  const dz = target.z - viewer.z;
  if (Math.hypot(dx, dz) > range) return false;
  if (!inViewCone(viewer.facing, dx, dz, cosHalf)) return false;
  return lineOfSight(viewer, target, world);
}

/** How far a shot from Thomas's gun is heard. */
export function shotHeardRadius(silenced: boolean): number {
  return silenced ? SHOT_HEARD.silenced : SHOT_HEARD.loud;
}

/** A listener at (lx, lz) hears a sound made at (sx, sz) that carries `radius` metres. */
export function hears(lx: number, lz: number, sx: number, sz: number, radius: number): boolean {
  return Math.hypot(lx - sx, lz - sz) <= radius;
}

const heardFrom = new THREE.Vector3();
/** Heard from another floor (this far up or down, m), a sound carries this much of its radius. */
const OTHER_FLOOR = { apart: 2.2, share: 0.5 } as const;
/** A sound that carries this far (m) finds its way round walls better: a gunshot, the searchlight's whistle. */
const LOUD = 30;

/**
 * How far off a sound made at (sx, sy, sz) that carries `radius` metres in the open reaches this man (spec 0057 P11):
 * less through a wall, a shut door or a floor.
 */
export function soundReach(listener: Viewer, sx: number, sy: number, sz: number, radius: number, world: SightGrid): number {
  let share = world.sound(heardFrom.set(sx, sy + 0.3, sz), eyeTmp.set(listener.x, listener.y + EYE_HEIGHT, listener.z));
  if (Math.abs(sy - listener.y) > OTHER_FLOOR.apart) share *= OTHER_FLOOR.share;
  return radius * (radius >= LOUD ? Math.sqrt(share) : share);
}

// ---------------------------------------------------------------- how fast he makes Thomas out (spec 0057 P5, P6)

const deg = THREE.MathUtils.degToRad;

/** One meter for every man, 0..1. What fills it is `points x cone x light x stance x motion`, over noticeTime. */
export const AWARE = {
  /** What each part of him in clear view is worth; `enough` of them and he is plainly seen. */
  points: { head: 0.25, chest: 0.45, hips: 0.3, enough: 0.7 },
  /** Either side of where he faces: looking straight at him, and out of the corner of his eye. */
  calm: { focus: deg(25), edge: VIEW_HALF_ANGLE },
  /** In a fight (or warning him off) he looks wider, but never behind him. */
  fight: { focus: deg(40), edge: deg(75) },
  side: 0.35,
  /** Men don't look up, nor straight down. */
  pitch: { up: deg(25), down: deg(-40), share: 0.3 },
  dark: 0.45,
  /** In the dark with something lit behind him. */
  silhouette: 0.4,
  crouched: 0.55,
  prone: 0.4,
  still: 0.6,
  running: 1.4,
  /** Seconds to be sure of him at 2 m, more per metre past that, never over `far`. */
  near: 0.5,
  perMetre: 0.24,
  far: 3.5,
  /** Times as fast: looking into something, or sent to find him. */
  searching: 2,
  hunting: 3,
  /** Right in front of him this close (m): sure at once. */
  touch: 1.2,
  /** Behind him, on his feet and moving, this close (m): he feels it and turns. */
  felt: 1.5,
  /** The "?" and a look; over to see; and back down, per second (slower once he has been that sure). */
  look: 0.3,
  go: 0.6,
  fade: 0.25,
  fadeSlow: 0.1,
} as const;

/** Seconds a man needs to be sure of someone in plain view, on his feet, walking, in the light, at `dist` metres. */
export function noticeTime(dist: number): number {
  return THREE.MathUtils.clamp(AWARE.near + (dist - 2) * AWARE.perMetre, AWARE.near, AWARE.far);
}

/** How well he sees that way: 1 looking at it, less out of the corner of his eye, 0 past it. */
export function coneShare(facing: number, dx: number, dz: number, cone: { focus: number; edge: number }): number {
  if (inViewCone(facing, dx, dz, Math.cos(cone.focus))) return 1;
  return inViewCone(facing, dx, dz, Math.cos(cone.edge)) ? AWARE.side : 0;
}

/** Less far above or below him (`dy`: from his eyes). */
export function pitchShare(dy: number, dist: number): number {
  const a = Math.atan2(dy, dist);
  return a > AWARE.pitch.up || a < AWARE.pitch.down ? AWARE.pitch.share : 1;
}

/** Does a shouting guard reach another: one he can see (no cone: a shout turns heads), or one close enough to hear through a wall. */
export function shoutReaches(from: Viewer, to: Viewer, world: SightGrid): boolean {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  if (d <= SHOUT_NEAR) return true;
  if (d > SHOUT_SIGHT) return false;
  return lineOfSight(from, eyeTmpTarget.set(to.x, to.y + EYE_HEIGHT, to.z), world);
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
