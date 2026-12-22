import type { SmokeSource } from '../particles';
import { dx } from './dock/dock-layout';
import { MANHOLES } from './road';
import { ROOF, ROOF2, ROOF3, wx } from './whitlock/whitlock-layout';

/**
 * What smokes by itself on the three maps (spec 0056 P3): every other manhole on Delancey, one at the dock's gate and
 * one on its apron, the Marigold's funnel (`funnel`: it moves with her), the avenue's two covers and the roofs' vents
 * over warm kitchens at the Whitlock. Called once the maps are built.
 */
export function smokeSources(funnel: { x: number; y: number; z: number }): SmokeSource[] {
  const manhole = (x: number, z: number, y = 0.02): SmokeSource => ({ kind: 'manhole', at: { x, y, z } });
  const vent = (lx: number, z: number, y: number): SmokeSource => ({ kind: 'vent', at: { x: wx(lx), y, z } });
  return [
    ...MANHOLES.filter((_, i) => i % 2 === 1).map((m) => manhole(m.x, m.z)),
    manhole(dx(26), 4.5),
    manhole(dx(119), -4.5),
    { kind: 'funnel', at: funnel },
    manhole(wx(16), 0.8, 0.06),
    manhole(wx(58), -0.6, 0.06),
    // The goosenecks and the stacks (whitlock-layout.ts's vents).
    vent(48.2, -8.1, ROOF + 1.0),
    vent(63.2, -18.5, ROOF2 + 0.85),
    vent(65.9, -8.0, ROOF3 + 0.85),
    vent(78.5, -18.6, ROOF3 + 1.0),
  ];
}
