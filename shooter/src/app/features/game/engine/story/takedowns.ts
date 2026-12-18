/**
 * Paired takedowns (spec 0040): Thomas's takedown N always plays with the thug's takedown N clip (for takedowns 2 and
 * 3, one of the two Knocked Out falls, at random). The numbers were measured on the built clips (Mixamo, with their
 * travel kept): where Thomas's blow lands, when, and where each of them ends up.
 *
 * Offsets are in a man's own frame: `fwd` along his facing, `right` to his right. Facing is a yaw: forward is
 * (-sin f, -cos f) on the ground (x, z), right is (cos f, -sin f).
 */

export type ThugFall = 'td_unconscious' | 'knocked_back' | 'knocked_stomach' | 'dl_victim_standing';

interface Offset {
  readonly fwd: number;
  readonly right: number;
}

interface Fall {
  readonly clip: ThugFall;
  /** He takes it face to face (turned to Thomas), else with his back to him. */
  readonly facesThomas: boolean;
  /** Seconds into his clip the blow lands. */
  readonly impact: number;
  /** Where his body ends up, from where he stood. */
  readonly lies: Offset;
}

const FALLS: Record<ThugFall, Fall> = {
  // Turns round to the noise, takes it, and flies back the way he was facing (he started with his back to Thomas).
  td_unconscious: { clip: 'td_unconscious', facesThomas: false, impact: 2.2, lies: { fwd: 3.9, right: -0.15 } },
  knocked_back: { clip: 'knocked_back', facesThomas: true, impact: 0.05, lies: { fwd: -1.05, right: 0.9 } },
  knocked_stomach: { clip: 'knocked_stomach', facesThomas: false, impact: 0.05, lies: { fwd: 0.86, right: 0.97 } },
  dl_victim_standing: { clip: 'dl_victim_standing', facesThomas: true, impact: 0, lies: { fwd: -1.15, right: 0.14 } },
};

export interface Takedown {
  /** 1..4: Thomas's clip is `takedown_<n>`. */
  readonly n: 1 | 2 | 3 | 4;
  readonly seconds: number;
  /** Seconds into his clip the blow lands (for Mixamo's own pair, the clips' shared start). */
  readonly hit: number;
  /** Where the thug stands from Thomas's start, for the blow to land. */
  readonly thug: Offset;
  /** Where Thomas's root ends (the clip's travel). */
  readonly ends: Offset;
  readonly falls: readonly ThugFall[];
}

export const TAKEDOWNS: readonly Takedown[] = [
  // Drop kick: both feet into his chest.
  { n: 1, seconds: 2.9, hit: 1.38, thug: { fwd: 1.9, right: -0.39 }, ends: { fwd: 0, right: -0.92 }, falls: ['td_unconscious'] },
  // Martelo: a spinning kick to the head, travelling ahead and to the right.
  { n: 2, seconds: 1.97, hit: 0.96, thug: { fwd: 2.1, right: 1.0 }, ends: { fwd: 0.95, right: 1.17 }, falls: ['knocked_back', 'knocked_stomach'] },
  // Zombie punching (mirrored): the right hand.
  { n: 3, seconds: 3.83, hit: 1.29, thug: { fwd: 1.0, right: 0.16 }, ends: { fwd: 0, right: 0 }, falls: ['knocked_back', 'knocked_stomach'] },
  // Double leg takedown, Mixamo's pair (to standing): authored together, so started together.
  { n: 4, seconds: 3.5, hit: 0, thug: { fwd: 1.5, right: 0 }, ends: { fwd: 0.97, right: 0.2 }, falls: ['dl_victim_standing'] },
];

export interface Choreography {
  readonly takedown: Takedown;
  readonly fall: ThugFall;
  /** Thomas's start and facing (he's slid there from where he stood). */
  readonly x: number;
  readonly z: number;
  readonly facing: number;
  /** Seconds he stands before his clip starts, and the thug before his (one of them is 0): the blow lands together. */
  readonly thomasWait: number;
  readonly thugWait: number;
  readonly thugFacing: number;
  /** Seconds from the start until the blow lands. */
  readonly impactAt: number;
  /** Where Thomas stands once it's done, and where the thug's body lies. */
  readonly thomasEnd: { readonly x: number; readonly z: number };
  readonly body: { readonly x: number; readonly z: number };
}

/** Ground point `o` from (x, z) in the frame of yaw `f`. */
export function offsetFrom(x: number, z: number, f: number, o: Offset): { x: number; z: number } {
  return { x: x - Math.sin(f) * o.fwd + Math.cos(f) * o.right, z: z - Math.cos(f) * o.fwd - Math.sin(f) * o.right };
}

/**
 * Lines up takedown `n` on a thug standing at (gx, gz), with Thomas at (px, pz): Thomas is turned so his blow's line
 * runs at the thug, and slid to where it lands from; the thug stays put. `pick` (0..1) chooses his fall.
 */
export function choreograph(n: number, px: number, pz: number, gx: number, gz: number, pick: number): Choreography {
  const takedown = TAKEDOWNS.find((t) => t.n === n) ?? TAKEDOWNS[0];
  const fallName = takedown.falls[Math.min(takedown.falls.length - 1, Math.floor(pick * takedown.falls.length))];
  const fall = FALLS[fallName];
  // The yaw toward the thug, less the blow's bearing off Thomas's facing.
  const toward = Math.atan2(-(gx - px), -(gz - pz));
  const bearing = Math.atan2(takedown.thug.right, takedown.thug.fwd);
  const facing = toward + bearing;
  const reach = Math.hypot(takedown.thug.fwd, takedown.thug.right);
  // Back from the thug along the line toward Thomas, by the blow's reach.
  const x = gx + Math.sin(toward) * reach;
  const z = gz + Math.cos(toward) * reach;
  const lead = fall.impact - takedown.hit;
  const thugFacing = fall.facesThomas ? toward + Math.PI : toward;
  return {
    takedown,
    fall: fallName,
    x,
    z,
    facing,
    thomasWait: Math.max(0, lead),
    thugWait: Math.max(0, -lead),
    thugFacing,
    impactAt: Math.max(fall.impact, takedown.hit),
    thomasEnd: offsetFrom(x, z, facing, takedown.ends),
    body: offsetFrom(gx, gz, thugFacing, fall.lies),
  };
}
