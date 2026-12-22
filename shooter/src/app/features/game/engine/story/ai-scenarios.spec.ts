import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Aabb } from '../collision';
import { dockBoxes, dx } from '../map/dock/dock-layout';
import { LANDINGS, ROOF2, ROOF3, WHITLOCK_DROPS, WHITLOCK_FLOORS, whitlockBoxes, wx } from '../map/whitlock/whitlock-layout';
import { segmentBlocked } from '../enemy';
import type { Player } from '../player';
import type { ThugLibrary } from '../thug-model';
import { Guard, GuardHost, GuardSpec, GuardSystem } from './guards';
import { Nav } from './nav';
import { noticeTime } from './perception';

// What the enemies should and shouldn't notice, on the maps' own boxes (spec 0057, 3.4): the user's reports as tests.

/** The dock's boxes with its gate road at x -100: without Rapier a man is kept inside Delancey's bounds (guards.ts move). */
const at = (x: number): number => x - 100;
const dock = (): Aabb[] => dockBoxes().map((b) => ({ ...b, minX: b.minX - dx(100), maxX: b.maxX - dx(100) }));

interface Thomas {
  x: number;
  y?: number;
  z: number;
  crouching?: boolean;
  moving?: boolean;
  running?: boolean;
}

function stage(boxes: Aabb[], t: Thomas, lit: boolean) {
  const position = new THREE.Vector3(t.x, t.y ?? 0, t.z);
  const up = (h: number, low: number) => (v: THREE.Vector3) => v.set(position.x, position.y + (player.crouching ? low : h), position.z);
  const player = {
    position,
    alive: true,
    hidden: false,
    crouching: t.crouching ?? false,
    moving: t.moving ?? t.running ?? false,
    running: t.running ?? false,
    diving: null,
    head: up(1.65, 1.1),
    chest: up(1.2, 0.85),
    hips: up(0.55, 0.4),
  };
  const host = {
    scene: new THREE.Scene(),
    player: player as unknown as Player,
    boxes,
    thugs: { pick: () => undefined } as unknown as ThugLibrary,
    physics: () => null,
    say: vi.fn(),
    bark: vi.fn(),
    shoot: vi.fn(),
    damagePlayer: vi.fn(),
    subduePlayer: vi.fn(),
    addEnemy: vi.fn(),
    removeEnemy: vi.fn(),
    spotted: vi.fn(),
    peaceBroken: vi.fn(),
    litAt: (): boolean => lit,
  } satisfies GuardHost;
  const sys = new GuardSystem(host);
  const man = (x: number, z: number, facing: number, extra: Partial<GuardSpec> = {}): Guard =>
    sys.spawn({ id: 'man', role: 'room', x, z, facing, kind: 'gunner', voice: 1, gun: 'pistol', ...extra });
  /** Seconds until `when`, up to `most`. */
  const until = (most: number, when: () => boolean): number => {
    for (let s = 0; s < most; s += 0.05) {
      if (when()) return s;
      sys.update(0.05);
    }
    return when() ? most : Infinity;
  };
  return { host, sys, man, until, player };
}

const NORTH = 0;
const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;
const door: Aabb = { minX: at(150) - 0.3, maxX: at(150) + 0.3, minY: 0, maxY: 8, minZ: -1.7, maxZ: 1.7, moves: true, sound: 0.5 };

beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => vi.restoreAllMocks());

describe('what they notice (spec 0057)', () => {
  it('1: through the shut warehouse door nobody sees him or shoots', () => {
    const s = stage([...dock(), door], { x: at(156), z: 0, moving: true }, true);
    const g = s.man(at(145), 0, EAST);
    expect(s.until(5, () => g.notice > 0)).toBe(Infinity);
    s.sys.alert(g, false);
    s.until(5, () => false);
    expect(s.host.shoot).not.toHaveBeenCalled();
    // The same with the door open: he is seen.
    const open = stage(dock(), { x: at(156), z: 0, moving: true }, true);
    const o = open.man(at(145), 0, EAST);
    expect(open.until(5, () => o.state === 'alert')).toBeLessThan(5);
  });

  it('2: standing in the light past the wire fence he is seen, but not shot through it', () => {
    const s = stage(dock(), { x: at(109.2), z: 10, moving: true }, true);
    const g = s.man(at(119), 7, WEST + 0.3);
    expect(s.until(6, () => g.state === 'alert')).toBeLessThan(6);
    expect(g.view.chest).toBeCloseTo(0.85);
    s.until(1.2, () => false);
    expect(g.view.clear).toBe(false);
    expect(s.host.shoot).not.toHaveBeenCalled();
  });

  /** The dock's ways, moved west with its boxes. */
  const dockNav = (boxes: Aabb[]): Nav => new Nav(() => boxes, [{ minX: at(-0.8), maxX: at(205), minZ: -11, maxZ: 11, y: 0 }]);

  it('3: a rock in the first lane: the man in the second walks round to it, never stuck', () => {
    const boxes = dock();
    const s = stage(boxes, { x: at(40), z: 0 }, false);
    s.sys.nav = dockNav(boxes);
    const g = s.man(at(96), -8, WEST);
    // Far down the first lane, two blocks between: he doesn't hear it.
    expect(s.sys.hearNoise(at(68), 8, 14, 'rock')).not.toContain(g);
    // By the crossing he does, and gets there.
    expect(s.sys.hearNoise(at(87), 1, 16, 'rock')).toContain(g);
    let stuck = 0;
    expect(s.until(14, () => ((stuck = Math.max(stuck, g.stuck)), Math.hypot(g.enemy.position.x - at(87), g.enemy.position.z - 1) < 0.8))).toBeLessThan(14);
    expect(stuck).toBeLessThan(1);
  });

  it('a man walks his beat end to end, again and again', () => {
    vi.restoreAllMocks();
    const s = stage([], { x: 0, z: 40 }, false);
    s.sys.nav = new Nav(() => [], [{ minX: -20, maxX: 20, minZ: -10, maxZ: 10, y: 0 }]);
    const g = s.man(-5, 0, EAST, { patrol: [{ x: -5, z: 0 }, { x: 5, z: 0 }] });
    for (const side of [1, -1, 1, -1]) expect(s.until(16, () => g.enemy.position.x * side > 4)).toBeLessThan(16);
  });

  it('two men meeting in a lane get by each other', () => {
    const walls: Aabb[] = [-1.3, 1.3].map((z) => ({ minX: -20, maxX: 20, minY: 0, maxY: 3, minZ: z - 0.2, maxZ: z + 0.2 }));
    const s = stage(walls, { x: 0, z: 40 }, false);
    s.sys.nav = new Nav(() => walls, [{ minX: -20, maxX: 20, minZ: -10, maxZ: 10, y: 0 }]);
    const a = s.man(-6, 0, EAST, { id: 'a' });
    const b = s.man(6, 0, WEST, { id: 'b' });
    s.sys.sendTo(a, 6, 0, 'room');
    s.sys.sendTo(b, -6, 0, 'room');
    let nearest = Infinity;
    const t = s.until(20, () => {
      nearest = Math.min(nearest, a.enemy.position.distanceTo(b.enemy.position));
      return a.enemy.position.x > 4.5 && b.enemy.position.x < -4.5;
    });
    expect(t).toBeLessThan(20);
    expect(nearest).toBeGreaterThan(0.4);
  });

  it('9: a man on a roof goes for him by the roof, and stops at its edge', () => {
    const boxes = whitlockBoxes();
    const nav = new Nav(() => boxes, WHITLOCK_FLOORS, WHITLOCK_DROPS);
    const way = nav.route({ x: wx(77), y: ROOF3, z: -11 }, { x: wx(56), y: ROOF2, z: -13 });
    for (const q of way) expect(q.x > wx(64) && q.x < wx(80) && q.z > -20 && q.z < -6).toBe(true);
  });

  it('a man takes a moment to turn and draw before he fires (P12)', () => {
    vi.restoreAllMocks();
    for (const z of [-3, -12]) {
      const s = stage([], { x: 0, z, moving: true }, true);
      const g = s.man(0, 0, NORTH);
      s.until(8, () => g.state === 'alert');
      expect(s.until(6, () => s.host.shoot.mock.calls.length > 0)).toBeGreaterThanOrEqual(0.5);
      expect(s.host.shoot).toHaveBeenCalled();
    }
  });

  it('4: a second rock moves a searching man', () => {
    const s = stage([], { x: -200, z: 0 }, true);
    const g = s.man(0, 0, NORTH);
    s.sys.hearNoise(10, 0, 14, 'rock');
    s.until(1, () => false);
    expect(s.sys.hearNoise(0, 9, 14, 'rock')).toContain(g);
    s.until(3, () => false);
    expect(g.lastSeen.z).toBe(9);
    expect(g.enemy.position.z).toBeGreaterThan(4);
  });

  it('5: low in the dark behind crates he has time; on his feet in the light he has not', () => {
    const crates: Aabb = { minX: 0.6, maxX: 1.8, minZ: -1, maxZ: 1, minY: 0, maxY: 1.2 };
    const low = stage([crates], { x: 0, z: 0, crouching: true }, false);
    const a = low.man(8, 0, WEST);
    expect(low.until(5, () => a.notice >= 0.3)).toBe(Infinity);
    const up = stage([crates], { x: 0, z: 0, moving: true }, true);
    const b = up.man(8, 0, WEST);
    expect(up.until(5, () => b.state === 'alert')).toBeLessThanOrEqual(2);
  });

  it('6: out of the corner of his eye he misses a man creeping in the dark, not one running in the light', () => {
    const a = THREE.MathUtils.degToRad(50);
    const still = stage([], { x: Math.sin(a) * 15, z: -Math.cos(a) * 15, crouching: true }, false);
    const g = still.man(0, 0, NORTH);
    expect(still.until(3, () => g.notice > 0)).toBe(Infinity);
    const runs = stage([], { x: Math.sin(a) * 15, z: -Math.cos(a) * 15, running: true }, true);
    const h = runs.man(0, 0, NORTH);
    expect(runs.until(3, () => h.state === 'watch')).toBeLessThan(3);
  });

  it('7: a man in the alley looking along it does not see him on the second landing', () => {
    const s = stage(whitlockBoxes(), { x: wx(38), y: LANDINGS[1], z: -20.7, moving: true }, true);
    const g = s.man(wx(45), -22.6, WEST);
    expect(s.until(2, () => g.notice >= 0.3)).toBe(Infinity);
  });

  it('8: in a fight he has no eyes in the back of his head', () => {
    const s = stage([], { x: 0, z: 6 }, true);
    const g = s.man(0, 0, NORTH);
    s.sys.alert(g, false, new THREE.Vector3(0, 0, -12));
    g.unseen = 1;
    s.until(1, () => false);
    expect(g.view.seen).toBe(false);
    expect(g.lastSeen.z).toBe(-12);
    expect(s.host.shoot).not.toHaveBeenCalled();
  });

  it('walking up behind him he turns; creeping up he does not', () => {
    const walks = stage([], { x: 0, z: 1.3, moving: true }, true);
    const a = walks.man(0, 0, NORTH);
    expect(walks.until(3, () => a.state === 'alert')).toBeGreaterThan(0.4); // time enough for the takedown
    expect(a.state).toBe('alert');
    const creeps = stage([], { x: 0, z: 1.3, moving: true, crouching: true }, true);
    const b = creeps.man(0, 0, NORTH);
    creeps.until(3, () => false);
    expect(b.state).toBe('post');
  });

  it('takes him this long to be sure of a man walking in the light', () => {
    for (const [d, most] of [[2, 0.6], [10, 2.6], [20, 3.7]]) {
      const s = stage([], { x: 0, z: -d, moving: true }, true);
      const g = s.man(0, 0, NORTH, { noAlert: true }); // (stays where he is)
      const t = s.until(8, () => s.host.spotted.mock.calls.length > 0);
      expect(t).toBeLessThanOrEqual(most);
      expect(t).toBeGreaterThanOrEqual(noticeTime(d) - 0.1);
      expect(g.state).not.toBe('alert');
    }
  });

  it('the grid finds every box in the way, wherever they stand', () => {
    vi.restoreAllMocks();
    const s = stage(dock(), { x: 0, z: 0 }, true);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < 3000; i++) {
      a.set(at(Math.random() * 200), 1.6, Math.random() * 20 - 10);
      b.set(a.x + Math.random() * 60 - 30, Math.random() * 2, Math.random() * 20 - 10);
      // The grid must find just what a look at every box finds.
      const every = s.host.boxes.filter((box) => segmentBlocked(a, b, [box])).length;
      expect(s.sys.world.crossed(a, b).length).toBe(every);
    }
  });
});
