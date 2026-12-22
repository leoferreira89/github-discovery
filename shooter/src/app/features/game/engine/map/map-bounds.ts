import type { Aabb } from '../collision';
import { DOCK_HALF, DOCK_LEN, dx } from './dock/dock-layout';
import { wx } from './whitlock/whitlock-layout';

/**
 * The edge of each map Thomas can't get past at any height (2026-12-20, the user: "with the double jump I'm able to keep
 * on jumping on props until I jump above the invisible wall"). Boxes marked `sky` go this high for the capsules.
 */
export const SKY = 60;

/** The outermost line of each map after Delancey (world x/z): Dock Seven's strip with its pier, the Whitlock's block. */
export const MAP_EDGES: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[] = [
  { minX: dx(-8), maxX: dx(DOCK_LEN + 0.6), minZ: -DOCK_HALF - 1, maxZ: DOCK_HALF + 0.6 },
  // From the far row's backs to the alley's back row, avenue end to avenue end: even off the roofs he stays in it.
  { minX: wx(-2), maxX: wx(90), minZ: -38, maxZ: 18 },
];

/** Four walls a metre thick just outside each edge, from the ground to SKY: for Rapier only (nothing drawn, nothing shot). */
export function edgeWalls(): Aabb[] {
  return MAP_EDGES.flatMap((e) => {
    const w = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, minY: -2, maxY: SKY, unseen: true, sky: true });
    return [
      w(e.minX - 1, e.minX, e.minZ - 1, e.maxZ + 1),
      w(e.maxX, e.maxX + 1, e.minZ - 1, e.maxZ + 1),
      w(e.minX, e.maxX, e.minZ - 1, e.minZ),
      w(e.minX, e.maxX, e.maxZ, e.maxZ + 1),
    ];
  });
}
