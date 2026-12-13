import { OFFICE_SPOTS } from '../office';
import { STORY_SPOTS } from '../story-dressing';
import { BACKROOM_SPOTS } from './backroom';
import { BAR_SPOTS } from './bar';
import { FLAT_SPOTS } from './flat';
import { TUNNEL_SPOTS, YARD_HATCH } from './tunnel';

/** The rooms off Delancey Street Thomas can go into (spec 0015, spec 0025). */
export type RoomId = 'office' | 'bar' | 'backroom' | 'flat' | 'tunnel';

/** Where the fire escape's ladder comes down, outside the Tenement (its east fire escape, tenement.py). */
export const FIRE_ESCAPE = { x: -15, z: -10.6 } as const;

export interface Spot {
  x: number;
  z: number;
  /** Camera yaw: which way he looks. */
  yaw: number;
}

/** Going in: where he stands inside. Coming out: where he stands on the street, looking at it. */
export const ROOM_DOORS: Record<RoomId, { arrive: Spot; out: Spot }> = {
  office: { arrive: OFFICE_SPOTS.arrive, out: { x: STORY_SPOTS.agencyDoor.x, z: STORY_SPOTS.agencyDoor.z + 1.3, yaw: Math.PI } },
  bar: { arrive: BAR_SPOTS.arrive, out: { x: STORY_SPOTS.lastCallDoor.x, z: STORY_SPOTS.lastCallDoor.z - 1.3, yaw: 0 } },
  backroom: { arrive: BACKROOM_SPOTS.arrive, out: { x: STORY_SPOTS.alleyDoor.x, z: STORY_SPOTS.alleyDoor.z - 1.4, yaw: 0 } },
  flat: { arrive: FLAT_SPOTS.arrive, out: { x: FIRE_ESCAPE.x, z: FIRE_ESCAPE.z + 1.4, yaw: Math.PI } },
  // Down from the back room's trapdoor; out (up the far ladder) through the hatch in the Eye's yard by the river gate.
  tunnel: { arrive: TUNNEL_SPOTS.west, out: { x: YARD_HATCH.x - 1.1, z: YARD_HATCH.z - 0.4, yaw: Math.PI / 2 } },
};

/** How each room sounds from inside: the rain, the city, the bar's music and talk (the sound beds' levels). */
export const ROOM_SOUND: Record<RoomId, { rain: number; city: number; bar: number }> = {
  office: { rain: 0.12, city: 0.05, bar: 0 },
  bar: { rain: 0.06, city: 0.03, bar: 0.9 },
  backroom: { rain: 0.07, city: 0.02, bar: 0 },
  flat: { rain: 0.16, city: 0.06, bar: 0 },
  tunnel: { rain: 0.03, city: 0, bar: 0 },
};
