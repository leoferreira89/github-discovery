import type { IntroShot } from '../../intro-camera';
import { LADDER_CLIMB } from '../fire-ladder';
import { OFFICE_SPOTS } from '../office';
import { STORY_SPOTS } from '../story-dressing';
import { BACKROOM_SPOTS } from './backroom';
import { BAR_SPOTS } from './bar';
import { FLAT_SPOTS } from './flat';
import { APARTMENT_SPOTS } from './apartment';
import { FLAT2_SPOTS } from './flat2';
import { GUNSMITH_SPOTS } from './gunsmith';
import { RANGE_SPOTS } from './range';
import { HALL_SPOTS } from './hall';
import { HARTS_ROOM_SPOTS } from './harts-room';
import { SHAFT_SPOTS } from './shaft';
import { FRONT } from '../layout';
import { HOTEL_SPOTS } from './hotel';
import { HOTEL_FLOOR_SPOTS } from './hotel-floor';
import { TUNNEL_SPOTS, YARD_HATCH } from './tunnel';

/** The rooms off Delancey Street Thomas can go into (spec 0015, spec 0025), and his own apartment (spec 0037). */
export type RoomId = 'office' | 'bar' | 'backroom' | 'flat' | 'tunnel' | 'hotel' | 'hotel3' | 'shaft' | 'flat2' | 'hall' | 'hartsRoom' | 'apartment' | 'gunsmith' | 'range';

/**
 * The Riverside's own fire escape, where 305's window comes down to the street (spec 0026): on the hotel's front, now
 * across from the agency (spec 0032), 5 m west of its door. He lands facing Pierce & Hart.
 */
export const HOTEL_FIRE_ESCAPE = { x: -54.35, z: 9.6 } as const;

/** At the foot of the drop ladder down from the Tenement's east fire escape (map/fire-ladder.ts). */
export const FIRE_ESCAPE = { x: LADDER_CLIMB.x, z: LADDER_CLIMB.z } as const;

/** The Tenement's street door, at the top of its stoop: in, and up the stairs to the second-floor hall. */
export const TENEMENT_DOOR = { x: -21, z: -FRONT + 2.0 } as const;
/** Out of the street door and down the stoop, looking at the street. */
const TENEMENT_OUT: Spot = { x: TENEMENT_DOOR.x, z: TENEMENT_DOOR.z + 0.5, yaw: Math.PI };

/**
 * Where he comes out onto Delancey from Garnet Street (spec 0037): the west end, on the north sidewalk at the avenue
 * corner, looking east down the street towards the agency. 4 m in from the invisible wall at the avenue (x -88.6), so
 * the camera, 4.2 m behind him, isn't pulled in against it.
 */
export const DELANCEY_WEST: Spot = { x: -84, z: -9, yaw: -Math.PI / 2 };

/**
 * Coming onto Delancey (spec 0037), under the CHAPTER ONE card: from high over the avenue, in front of Delancey's mouth,
 * down into the street to over his shoulder, looking east down it. The path stays in the open, between the two corner
 * blocks (|z| < 11 past x -96): from over the avenue's far corner it cut through the north one.
 */
export const DELANCEY_SHOT: IntroShot = {
  duration: 6,
  path: [
    [-118, 16, 1],
    [-105, 7.5, -3],
    [-95, 3.2, -6.5],
  ],
  look: [
    [-86, 2, -8],
    [-78, 2, -8],
    [-66, 1.7, -8],
  ],
  title: 'CHAPTER ONE',
  subtitle: 'RAIN ON DELANCEY STREET',
};

export interface Spot {
  x: number;
  z: number;
  /** Feet height, where it is not the street's (a fire escape, a top floor: spec 0055). */
  y?: number;
  /** Camera yaw: which way he looks. */
  yaw: number;
}

/** Out of Morelli & Sons onto Delancey: a step south of its door, looking at the street (the north row, like the agency). */
const GUNSMITH_OUT: Spot = { x: STORY_SPOTS.gunsmithDoor.x, z: STORY_SPOTS.gunsmithDoor.z + 1.3, yaw: Math.PI };

/** Going in: where he stands inside. Coming out: where he stands on the street, looking at it. */
export const ROOM_DOORS: Record<RoomId, { arrive: Spot; out: Spot }> = {
  office: { arrive: OFFICE_SPOTS.arrive, out: { x: STORY_SPOTS.agencyDoor.x, z: STORY_SPOTS.agencyDoor.z + 1.3, yaw: Math.PI } },
  bar: { arrive: BAR_SPOTS.arrive, out: { x: STORY_SPOTS.lastCallDoor.x, z: STORY_SPOTS.lastCallDoor.z - 1.3, yaw: 0 } },
  backroom: { arrive: BACKROOM_SPOTS.arrive, out: { x: STORY_SPOTS.alleyDoor.x, z: STORY_SPOTS.alleyDoor.z - 1.4, yaw: 0 } },
  flat: { arrive: FLAT_SPOTS.arrive, out: { x: FIRE_ESCAPE.x, z: FIRE_ESCAPE.z + 1.4, yaw: Math.PI } },
  // Down from the back room's trapdoor; out (up the far ladder) through the hatch in the Eye's yard by the river gate.
  tunnel: { arrive: TUNNEL_SPOTS.west, out: { x: YARD_HATCH.x - 1.1, z: YARD_HATCH.z - 0.4, yaw: Math.PI / 2 } },
  // The Riverside (spec 0026): in by its doors; the third floor is reached from the lobby, and left by 305's window.
  // The hotel is on the south row now (spec 0032): out, a step north, looking at the street (as the bar does).
  hotel: { arrive: HOTEL_SPOTS.arrive, out: { x: STORY_SPOTS.hotelDoor.x, z: STORY_SPOTS.hotelDoor.z - 1.3, yaw: 0 } },
  hotel3: { arrive: HOTEL_FLOOR_SPOTS.fromElevator, out: { ...HOTEL_FIRE_ESCAPE, yaw: 0 } },
  // The way through the Tenement: 2A's shaft window, the plank, 2B, the hall, down the stairs and out of the street door.
  shaft: { arrive: SHAFT_SPOTS.west, out: TENEMENT_OUT },
  flat2: { arrive: FLAT2_SPOTS.fromShaft, out: TENEMENT_OUT },
  hall: { arrive: HALL_SPOTS.fromStairs, out: TENEMENT_OUT },
  // Through the office's inner door (the chapter takes him back into the office from it).
  hartsRoom: { arrive: HARTS_ROOM_SPOTS.arrive, out: { x: STORY_SPOTS.agencyDoor.x, z: STORY_SPOTS.agencyDoor.z + 1.3, yaw: Math.PI } },
  // His apartment on Garnet Street (spec 0037), off the map: the game opens in it, and its front door fades out to
  // Delancey's west end (out). Coming home again would use APARTMENT_SPOTS.fromDoor.
  apartment: { arrive: APARTMENT_SPOTS.arrive, out: DELANCEY_WEST },
  // Morelli & Sons (2026-12-19), on the north row like the agency: out, a step south, looking at the street.
  gunsmith: { arrive: GUNSMITH_SPOTS.arrive, out: GUNSMITH_OUT },
  // Morelli's range, down the back of the shop: the chapter takes him back up into the shop; `out` is a fallback.
  range: { arrive: RANGE_SPOTS.arrive, out: GUNSMITH_OUT },
};

/** How each room sounds from inside: the rain, the city, the bar's music and talk (the sound beds' levels). */
export const ROOM_SOUND: Record<RoomId, { rain: number; city: number; bar: number }> = {
  office: { rain: 0.12, city: 0.05, bar: 0 },
  bar: { rain: 0.06, city: 0.03, bar: 0.4 }, // the room tone (bar_murmur.ogg, -24 LUFS) at about -32, under a shot
  backroom: { rain: 0.07, city: 0.02, bar: 0 },
  flat: { rain: 0.16, city: 0.06, bar: 0 },
  tunnel: { rain: 0.03, city: 0, bar: 0 },
  hotel: { rain: 0.07, city: 0.04, bar: 0 },
  hotel3: { rain: 0.12, city: 0.03, bar: 0 },
  shaft: { rain: 0.55, city: 0.12, bar: 0 },
  flat2: { rain: 0.14, city: 0.05, bar: 0 },
  hall: { rain: 0.05, city: 0.03, bar: 0 },
  hartsRoom: { rain: 0.06, city: 0.02, bar: 0 },
  apartment: { rain: 0.16, city: 0.05, bar: 0 },
  gunsmith: { rain: 0.08, city: 0.03, bar: 0 },
  range: { rain: 0.03, city: 0, bar: 0 },
};
