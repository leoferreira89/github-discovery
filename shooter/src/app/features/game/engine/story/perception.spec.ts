import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Aabb } from '../collision';
import { SightGrid } from './sight-grid';
import {
  torchReach,
  TORCH_SIGHT,
  AMBUSH,
  ambushIntent,
  canSee,
  hears,
  inViewCone,
  shotHeardRadius,
  shoutReaches,
  soundReach,
  SHOUT_NEAR,
  SHOUT_SIGHT,
  subdueOutcome,
  VIEW_HALF_ANGLE,
  Viewer,
} from './perception';

const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, minY: 0, maxY: 4 });
/** Standing at the origin, looking down −z (yaw 0). */
const me: Viewer = { x: 0, y: 0, z: 0, facing: 0 };
const world = (...boxes: Aabb[]): SightGrid => new SightGrid(() => boxes);
const at = (x: number, z: number, y = 1) => new THREE.Vector3(x, y, z);

describe('perception: view cone', () => {
  it('sees straight ahead, not to the side or behind', () => {
    expect(inViewCone(0, 0, -5)).toBe(true);
    expect(inViewCone(0, 5, 0)).toBe(false);
    expect(inViewCone(0, 0, 5)).toBe(false);
  });

  it('ends at the half angle either side', () => {
    const inside = VIEW_HALF_ANGLE - 0.05;
    const outside = VIEW_HALF_ANGLE + 0.05;
    expect(inViewCone(0, Math.sin(inside) * 10, -Math.cos(inside) * 10)).toBe(true);
    expect(inViewCone(0, -Math.sin(inside) * 10, -Math.cos(inside) * 10)).toBe(true);
    expect(inViewCone(0, Math.sin(outside) * 10, -Math.cos(outside) * 10)).toBe(false);
  });

  it('turns with his facing', () => {
    expect(inViewCone(Math.PI, 0, 5)).toBe(true);
    expect(inViewCone(Math.PI, 0, -5)).toBe(false);
  });
});

describe('perception: sight', () => {
  it('needs range, the cone and a clear line', () => {
    expect(canSee(me, at(0, -10), 16, world())).toBe(true);
    expect(canSee(me, at(0, -20), 16, world())).toBe(false);
    expect(canSee(me, at(0, 10), 16, world())).toBe(false);
    expect(canSee(me, at(0, -10), 16, world(wall(-2, 2, -6, -5)))).toBe(false);
  });

  it('sees a body on the ground past a crate only if the line clears it', () => {
    const crate = { minX: -1, maxX: 1, minZ: -6, maxZ: -5, minY: 0, maxY: 1.2 };
    expect(canSee(me, at(0, -10, 0.35), 16, world(crate))).toBe(false);
    expect(canSee(me, at(0, -10, 0.35), 16, world({ ...crate, maxY: 0.5 }))).toBe(true);
  });
});

describe('perception: hearing', () => {
  it('a silenced shot carries a few metres, an open one down the block', () => {
    expect(shotHeardRadius(true)).toBeLessThan(10);
    expect(shotHeardRadius(false)).toBeGreaterThan(30);
    expect(hears(0, 0, 20, 0, shotHeardRadius(false))).toBe(true);
    expect(hears(0, 0, 20, 0, shotHeardRadius(true))).toBe(false);
    expect(hears(0, 0, 3, 0, shotHeardRadius(true))).toBe(true);
  });

  it('a shout reaches men he can see, or right beside him through a wall', () => {
    const other = (x: number, z: number): Viewer => ({ x, y: 0, z, facing: 0 });
    const between = world(wall(-1, 1, -3.5, -3));
    expect(shoutReaches(me, other(0, -(SHOUT_NEAR - 1)), between)).toBe(true);
    expect(shoutReaches(me, other(0, -(SHOUT_SIGHT - 2)), between)).toBe(false);
    expect(shoutReaches(me, other(0, -(SHOUT_SIGHT - 2)), world())).toBe(true);
    expect(shoutReaches(me, other(0, -(SHOUT_SIGHT + 5)), world())).toBe(false);
  });
});

describe('perception: a sound through a wall (spec 0057 P11)', () => {
  const from = (z: number, y: number, r: number, ...b: Aabb[]): number => soundReach(me, 0, y, z, r, world(...b));
  it('loses most of its reach through a wall, half through a thin one or a shut door', () => {
    expect(from(-6, 0, 14)).toBe(14);
    expect(from(-6, 0, 14, wall(-5, 5, -3, -2))).toBeCloseTo(4.9);
    expect(from(-6, 0, 14, wall(-5, 5, -2.2, -2))).toBeCloseTo(7);
    expect(from(-6, 0, 14, { ...wall(-1, 1, -3, -2), sound: 0.5 })).toBeCloseTo(7);
    // Behind him counts too: he hears it, he doesn't have to be looking.
    expect(from(6, 0, 14)).toBe(14);
  });

  it('goes round a crate, a car and through wire; another floor takes half', () => {
    expect(from(-6, 0, 14, { ...wall(-5, 5, -3, -2), maxY: 1.4 })).toBe(14);
    expect(from(-6, 0, 14, { ...wall(-5, 5, -3, -2), body: true })).toBe(14);
    expect(from(-6, 0, 14, { ...wall(-5, 5, -3, -2.8), sight: 'see' })).toBe(14);
    expect(from(-6, 3.5, 14)).toBe(7);
  });

  it('a gunshot finds its way round better', () => {
    expect(from(-20, 0, 45, wall(-5, 5, -3, -2))).toBeGreaterThan(25);
  });
});

describe('perception: the black car wants him alive', () => {
  it('subdues by default, kills only after a long fight or when near death and still shot at', () => {
    expect(ambushIntent(0, 1, 99)).toBe('subdue');
    expect(ambushIntent(AMBUSH.lethalAfter, 1, 99)).toBe('kill');
    expect(ambushIntent(5, 0.2, 0.5)).toBe('kill');
    expect(ambushIntent(5, 0.2, 10)).toBe('subdue');
    expect(ambushIntent(5, 0.8, 0.5)).toBe('subdue');
  });

  it('hits low, and the blow that would finish him downs him instead', () => {
    expect(AMBUSH.sap.damage).toBeLessThan(10);
    expect(AMBUSH.legShot.damage).toBeLessThan(AMBUSH.sap.damage);
    expect(subdueOutcome(50, AMBUSH.sap.damage)).toBe('hurt');
    expect(subdueOutcome(5, AMBUSH.sap.damage)).toBe('downed');
  });
});

describe('torchReach (2026-12-18)', () => {
  // Facing 0 looks down -z.
  it('sees the full distance down the beam, less at its edge, nothing beside it', () => {
    expect(torchReach(0, 0, -5)).toBe(TORCH_SIGHT.full);
    const edge = torchReach(0, Math.sin(0.5), -Math.cos(0.5));
    expect(edge).toBeGreaterThan(TORCH_SIGHT.side);
    expect(edge).toBeLessThan(TORCH_SIGHT.full);
    expect(torchReach(0, 1, 0)).toBe(0);
    expect(torchReach(0, 0, 5)).toBe(0);
  });
});
