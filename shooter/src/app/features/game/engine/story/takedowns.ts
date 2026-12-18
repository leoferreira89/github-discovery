/**
 * Paired takedowns (spec 0040): Thomas's takedown N always plays with the thug's takedown N clip (for takedowns 2 and
 * 3, one of the two Knocked Out falls, at random). The numbers were measured on the built clips (Mixamo, with their
 * travel kept): where Thomas's blow lands, when, and where each of them ends up.
 *
 * Offsets are in a man's own frame: `fwd` along his facing, `right` to his right. Facing is a yaw: forward is
 * (-sin f, -cos f) on the ground (x, z), right is (cos f, -sin f).
 */

export type ThugFall = 'td_unconscious' | 'knocked_back' | 'knocked_stomach' | 'dl_victim_ground';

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
  // His head snaps at 2.2 s; he takes it 0.3 s before the kick's farthest reach (the owner's call, 2026-12-18).
  td_unconscious: { clip: 'td_unconscious', facesThomas: false, impact: 2.5, lies: { fwd: 3.9, right: -0.15 } },
  // The Knocked Out falls stand a moment first: the head snaps at 0.95 s and 1.12 s (measured on the built clips).
  knocked_back: { clip: 'knocked_back', facesThomas: true, impact: 0.95, lies: { fwd: -1.05, right: 0.9 } },
  knocked_stomach: { clip: 'knocked_stomach', facesThomas: false, impact: 1.12, lies: { fwd: 0.86, right: 0.97 } },
  // Mixamo's pair: the tackle lands about 1 s in on both clips (his hips go at 1.0 s).
  dl_victim_ground: { clip: 'dl_victim_ground', facesThomas: true, impact: 1.0, lies: { fwd: -1.33, right: -0.25 } },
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
  /** He's not turned to take it: he keeps the way he faced (the zombie punch: no snapping round, 2026-12-18). */
  readonly keepsFacing?: boolean;
  /** Both clips played this many times as fast (the ground and pound: 1.3, the owner's call, 2026-12-18). */
  readonly rate?: number;
}

export const TAKEDOWNS: readonly Takedown[] = [
  // Drop kick: both feet into his chest (in close: both land on him, 2026-12-18).
  { n: 1, seconds: 2.9, hit: 1.38, thug: { fwd: 1.45, right: -0.39 }, ends: { fwd: 0, right: -0.92 }, falls: ['td_unconscious'] },
  // Martelo: a spinning kick to the head, travelling ahead and to the right.
  { n: 2, seconds: 1.97, hit: 0.96, thug: { fwd: 2.1, right: 1.0 }, ends: { fwd: 0.95, right: 1.17 }, falls: ['knocked_back', 'knocked_stomach'], keepsFacing: true },
  // Zombie punching (mirrored): the right hand.
  { n: 3, seconds: 3.83, hit: 1.29, thug: { fwd: 1.0, right: 0.16 }, ends: { fwd: 0, right: 0 }, falls: ['knocked_back', 'knocked_stomach'], keepsFacing: true },
  // Double leg takedown, Mixamo's pair (ground and pound): authored together, so started together.
  { n: 4, seconds: 7.23, hit: 1.0, thug: { fwd: 1.5, right: 0 }, ends: { fwd: 3.3, right: 0.45 }, falls: ['dl_victim_ground'], rate: 1.3 },
];

export interface Choreography {
  readonly takedown: Takedown;
  readonly fall: ThugFall;
  /** How fast both clips play, and Thomas's clip's length at that pace. */
  readonly rate: number;
  readonly seconds: number;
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

/** The takedown that ends where it starts, the body close by (≤ 1.05 m): the one that fits anywhere (spec 0041 E2). */
export const FITS_ANYWHERE = 3;

/**
 * The first of the takedowns in `order` that stays clear of the walls (spec 0041 E2; `choreograph` doesn't look):
 * `clear(ax, az, bx, bz)` must pass from the thug to Thomas's start, from that start to Thomas's end, and from the
 * thug to where the body lies. If none does, FITS_ANYWHERE. `pick` chooses each one's fall.
 */
export function choreographClear(
  order: readonly number[],
  px: number,
  pz: number,
  gx: number,
  gz: number,
  gFacing: number,
  clear: (ax: number, az: number, bx: number, bz: number) => boolean,
  pick: () => number = Math.random,
): Choreography {
  for (const n of order) {
    const c = choreograph(n, px, pz, gx, gz, pick(), gFacing);
    if (clear(gx, gz, c.x, c.z) && clear(c.x, c.z, c.thomasEnd.x, c.thomasEnd.z) && clear(gx, gz, c.body.x, c.body.z)) return c;
  }
  return choreograph(FITS_ANYWHERE, px, pz, gx, gz, pick(), gFacing);
}

/**
 * Lines up takedown `n` on a thug standing at (gx, gz), with Thomas at (px, pz): Thomas is turned so his blow's line
 * runs at the thug, and slid to where it lands from; the thug stays put. `pick` (0..1) chooses his fall; `gFacing` is
 * the way he faces now (kept by a takedown that doesn't turn him).
 */
export function choreograph(n: number, px: number, pz: number, gx: number, gz: number, pick: number, gFacing?: number): Choreography {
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
  const rate = takedown.rate ?? 1;
  const lead = (fall.impact - takedown.hit) / rate;
  const thugFacing = takedown.keepsFacing && gFacing !== undefined ? gFacing : fall.facesThomas ? toward + Math.PI : toward;
  return {
    takedown,
    fall: fallName,
    rate,
    seconds: takedown.seconds / rate,
    x,
    z,
    facing,
    thomasWait: Math.max(0, lead),
    thugWait: Math.max(0, -lead),
    thugFacing,
    impactAt: Math.max(fall.impact, takedown.hit) / rate,
    thomasEnd: offsetFrom(x, z, facing, takedown.ends),
    body: offsetFrom(gx, gz, thugFacing, fall.lies),
  };
}
