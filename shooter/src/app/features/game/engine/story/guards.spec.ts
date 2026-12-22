import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Aabb } from '../collision';
import type { Player } from '../player';
import type { ThugLibrary } from '../thug-model';
import { Guard, GuardHost, GuardSpec, GuardSystem } from './guards';
import { AMBUSH } from './perception';

/** A stand-in Thomas: where he is and how he stands, no model. */
function fakePlayer(x: number, z: number) {
  const position = new THREE.Vector3(x, 0, z);
  return {
    position,
    alive: true,
    crouching: false,
    moving: false,
    running: false,
    hidden: false,
    diving: null,
    chest: (v: THREE.Vector3) => v.set(position.x, 1.3, position.z),
    head: (v: THREE.Vector3) => v.set(position.x, 1.65, position.z),
    hips: (v: THREE.Vector3) => v.set(position.x, 0.55, position.z),
  };
}

function setup(boxes: Aabb[] = [], player = fakePlayer(-300, 0)) {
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
    litAt: (): boolean => true,
  } satisfies GuardHost;
  const sys = new GuardSystem(host);
  let n = 0;
  const spawn = (x: number, z: number, facing: number, extra: Partial<GuardSpec> = {}): Guard =>
    sys.spawn({ id: `g${n++}`, role: 'room', x, z, facing, kind: 'gunner', voice: 1, gun: 'pistol', ...extra });
  return { host, sys, spawn, player };
}

const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, minY: 0, maxY: 4 });
/** Yaw 0 looks down −z; π looks down +z. */
const NORTH = 0;
const SOUTH = Math.PI;

function kill(sys: GuardSystem, g: Guard): void {
  g.enemy.hit(g.enemy.health + 1);
  sys.onGuardHit(g.enemy, true);
}

function run(sys: GuardSystem, seconds: number, until?: () => boolean): void {
  for (let t = 0; t < seconds; t += 0.05) {
    sys.update(0.05);
    if (until?.()) return;
  }
}

afterEach(() => vi.restoreAllMocks());

describe('GuardSystem: a kill alerts only those who see it', () => {
  it('a guard looking the other way keeps his post', () => {
    const { sys, spawn } = setup();
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -10, NORTH); // looks away from the victim behind him
    kill(sys, victim);
    expect(other.state).toBe('post');
  });

  it('a guard facing the victim, with a clear line, sees him drop', () => {
    const { sys, spawn, host } = setup();
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -10, SOUTH);
    kill(sys, victim);
    expect(other.state).toBe('alert');
    expect(host.bark).toHaveBeenCalledWith(other, 'Man down!');
  });

  it('a wall between them hides the kill', () => {
    const { sys, spawn } = setup([wall(-3, 3, -5.5, -4.5)]);
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -10, SOUTH);
    kill(sys, victim);
    expect(other.state).toBe('post');
  });

  it('too far away to see it, he keeps his post', () => {
    const { sys, spawn } = setup();
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -40, SOUTH);
    kill(sys, victim);
    expect(other.state).toBe('post');
  });
});

describe('GuardSystem: finding a body', () => {
  it('a guard who turns and sees a body goes to it, then raises the alarm', () => {
    const { sys, spawn, host } = setup();
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -8, NORTH);
    kill(sys, victim);
    expect(other.state).toBe('post');
    other.enemy.facing = SOUTH;
    other.post.facing = SOUTH;
    sys.update(0.3);
    expect(other.state).toBe('search');
    expect(other.investigating).toBe(victim);
    expect(host.bark).toHaveBeenCalledWith(other, 'Huh?');
    run(sys, 10, () => other.state === 'alert');
    expect(other.state).toBe('alert');
    expect(host.bark).toHaveBeenCalledWith(other, 'Man down!');
    // He found a body, he didn't see Thomas: not a "spotted".
    expect(host.spotted).not.toHaveBeenCalled();
  });

  it('a body behind a wall is not found', () => {
    const { sys, spawn } = setup([wall(-3, 3, -4.5, -3.5)]);
    const victim = spawn(0, 0, NORTH);
    const other = spawn(0, -8, SOUTH);
    kill(sys, victim);
    run(sys, 2);
    expect(other.state).toBe('post');
  });
});

describe('GuardSystem: hearing shots', () => {
  it('an open shot brings men within earshot to look where it came from, not to fight', () => {
    const { sys, spawn, player } = setup([], fakePlayer(0, 0));
    const near = spawn(20, 0, Math.PI / 2); // facing where he fired
    const far = spawn(80, 0, NORTH);
    sys.onPlayerShot(false);
    expect(near.state).toBe('search');
    expect(near.lastSeen.x).toBeCloseTo(player.position.x);
    expect(far.state).toBe('post');
  });

  it('the silenced .32 is heard only right next to it', () => {
    const { sys, spawn } = setup([], fakePlayer(0, 0));
    const close = spawn(3, 0, NORTH);
    const across = spawn(20, 0, NORTH);
    sys.onPlayerShot(true);
    expect(close.state).toBe('search');
    expect(across.state).toBe('post');
  });
});

describe('GuardSystem: an alerted guard shouts to those near or in sight, not the map', () => {
  it('reaches a man behind a wall beside him and one in sight, not one far off', () => {
    const { sys, spawn } = setup([wall(4, 5, -3, 3)]);
    const caller = spawn(0, 0, NORTH);
    const besideWall = spawn(6, 0, NORTH);
    const inSight = spawn(0, -14, NORTH);
    const farOff = spawn(0, 60, NORTH);
    sys.alert(caller, true);
    expect(besideWall.state).toBe('alert');
    expect(inSight.state).toBe('alert');
    expect(farOff.state).toBe('post');
  });
});

describe('GuardSystem: the black car takes him alive', () => {
  it('the knife man closes in and saps him, low damage, never a killing blow', () => {
    const { sys, spawn, host } = setup([], fakePlayer(0, 0));
    const g = spawn(0, -3, SOUTH, { role: 'ambush', kind: 'grunt', gun: undefined });
    sys.alert(g, false);
    run(sys, 4);
    expect(host.subduePlayer).toHaveBeenCalledWith(AMBUSH.sap.damage);
    expect(host.damagePlayer).not.toHaveBeenCalled();
  });

  it('a gunman out of reach shoots at the legs, for little', () => {
    const { sys, spawn, host } = setup([], fakePlayer(0, 0));
    const g = spawn(0, -14, SOUTH, { role: 'ambush', gun: 'tommy' });
    sys.alert(g, false);
    vi.spyOn(Math, 'random').mockReturnValue(0.01); // every round lands
    run(sys, 2, () => host.shoot.mock.calls.length > 0);
    expect(host.shoot).toHaveBeenCalled();
    const to = host.shoot.mock.calls[0][2] as THREE.Vector3;
    expect(to.y).toBeLessThan(0.8);
    expect(host.subduePlayer).toHaveBeenCalledWith(AMBUSH.legShot.damage);
    expect(host.damagePlayer).not.toHaveBeenCalled();
  });

  it('after a long fight they shoot to kill', () => {
    const { sys, spawn, host } = setup([], fakePlayer(0, 0));
    const g = spawn(0, -12, SOUTH, { role: 'ambush', gun: 'pistol' });
    sys.alert(g, false);
    g.engaged = AMBUSH.lethalAfter;
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    run(sys, 3, () => host.damagePlayer.mock.calls.length > 0);
    expect(g.lethal).toBe(true);
    expect(host.damagePlayer).toHaveBeenCalled();
  });

  it('a man near death who is still being shot at fires back for real', () => {
    const { sys, spawn } = setup([], fakePlayer(0, 0));
    const g = spawn(0, -12, SOUTH, { role: 'ambush', gun: 'pistol' });
    sys.alert(g, false);
    run(sys, 0.2);
    expect(g.lethal).toBe(false);
    g.enemy.health = g.enemy.stats.health * 0.2;
    run(sys, 0.2);
    expect(g.lethal).toBe(false); // hurt, but Thomas has stopped firing
    sys.onPlayerShot(false);
    run(sys, 0.1);
    expect(g.lethal).toBe(true);
  });

  it('they come looking, not knowing where he is: seen, they go for him; a noise turns them (spec 0042)', () => {
    const { sys, spawn } = setup([], fakePlayer(0, 0));
    const blind = spawn(0, 6, SOUTH, { role: 'ambush', gun: 'pistol' }); // his back to Thomas
    run(sys, 1);
    expect(blind.state).not.toBe('alert');
    const facing = spawn(0, -6, SOUTH, { role: 'ambush', gun: 'pistol' });
    run(sys, 1, () => facing.state === 'alert');
    expect(facing.state).toBe('alert');
  });
});

describe('GuardSystem: takedowns', () => {
  it('works from behind on a man at his post, and on one searching for a noise (the "?")', () => {
    // Thomas 1 m behind a man looking north (down -z): behind him is +z.
    const { sys, spawn } = setup([], fakePlayer(0, 1));
    const g = spawn(0, 0, NORTH);
    expect(sys.canTakedown()).toBe(true);
    g.setState('search');
    expect(sys.canTakedown()).toBe(true);
    expect(sys.tryTakedown()).toBe(g);
  });

  it('not on a man warning Thomas off or fighting, nor from in front', () => {
    const { sys, spawn } = setup([], fakePlayer(0, 1));
    const g = spawn(0, 0, NORTH);
    for (const s of ['warn', 'alert'] as const) {
      g.setState(s);
      expect(sys.canTakedown()).toBe(false);
    }
    g.setState('search');
    g.enemy.facing = SOUTH; // now he faces Thomas
    expect(sys.canTakedown()).toBe(false);
  });
});

describe('GuardSystem: sight and cover (spec 0045)', () => {
  /** A crate `top` metres high across the line between a guard at x=10 and Thomas at x=0. */
  const crate = (top: number): Aabb => ({ minX: 4, maxX: 5, minZ: -2, maxZ: 2, minY: 0, maxY: top });
  const WEST = Math.PI / 2;

  it('his head showing over a crate is seen; all of him behind it is not', () => {
    const low = setup([crate(1.5)], fakePlayer(0, 0)); // chest (1.3) hidden, head (1.65) over the top
    const a = low.spawn(10, 0, WEST);
    run(low.sys, 5, () => a.state !== 'post');
    expect(a.state).not.toBe('post'); // he has seen him
    expect(a.headOnly).toBe(true);

    const high = setup([crate(2.2)], fakePlayer(0, 0));
    const b = high.spawn(10, 0, WEST);
    run(high.sys, 5);
    expect(b.state).toBe('post');
  });

  it('one shot from behind cover turns his head and no more; he does not know the spot', () => {
    const { sys, spawn, player } = setup([crate(3)], fakePlayer(0, 0));
    const g = spawn(30, 0, NORTH);
    sys.onPlayerShot(false);
    expect(g.state).toBe('search');
    expect(g.listening).toBe(true);
    run(sys, 2);
    expect(g.enemy.position.x).toBeCloseTo(30); // he stood and looked
    expect(Math.hypot(g.lastSeen.x - player.position.x, g.lastSeen.z - player.position.z)).toBeLessThanOrEqual(10);
    run(sys, 4);
    expect(g.state).not.toBe('search'); // nothing more: back to his post
  });

  it('a second shot brings him over, to about where it came from', () => {
    const { sys, spawn } = setup([crate(3)], fakePlayer(0, 0));
    const g = spawn(30, 0, NORTH);
    sys.onPlayerShot(false);
    run(sys, 1);
    sys.onPlayerShot(false);
    expect(g.listening).toBe(false);
    run(sys, 2);
    expect(g.enemy.position.x).toBeLessThan(29);
  });

  it('shot from hiding, he hunts but has not seen who fired', () => {
    const { sys, spawn, host } = setup([crate(3)], fakePlayer(0, 0));
    const g = spawn(30, 0, NORTH);
    g.enemy.hit(1);
    sys.onGuardHit(g.enemy, false);
    expect(g.state).toBe('alert');
    expect(host.spotted).not.toHaveBeenCalled();
  });

  it('on the street in the dark they carry no flashlight and still see, only less far', () => {
    const near = setup([], fakePlayer(0, 0));
    near.host.litAt = () => false;
    const a = near.spawn(10, 0, WEST);
    run(near.sys, 5, () => a.state !== 'post');
    expect(a.torch).toBe(false);
    expect(a.state).not.toBe('post');

    const far = setup([], fakePlayer(0, 0));
    far.host.litAt = () => false;
    const b = far.spawn(20, 0, WEST); // inside 24 m, outside 24 x 0.6
    run(far.sys, 5);
    expect(b.state).toBe('post');
  });
});
