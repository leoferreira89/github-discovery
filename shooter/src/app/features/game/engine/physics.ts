import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Aabb } from './collision';
import { CONFIG } from './config';
import { PropKind, SIDEWALK_SLABS } from './map/layout';
import { edgeWalls, SKY } from './map/map-bounds';
import { Blow, CHARACTER_GROUPS, Ragdoll } from './ragdoll';

/** Collision shape and mass of each loose prop (origin at its base). */
export const PROP_BODIES: Partial<Record<PropKind, { shape: 'cyl'; r: number; h: number; mass: number } | { shape: 'box'; hx: number; hy: number; hz: number; mass: number }>> = {
  trashCan: { shape: 'cyl', r: 0.32, h: 0.95, mass: 6 },
  drum: { shape: 'cyl', r: 0.31, h: 0.92, mass: 20 },
  crate: { shape: 'box', hx: 0.4, hy: 0.4, hz: 0.4, mass: 10 },
};

/**
 * No static box longer than this (m) on the ground plane: Rapier's character controller loses a very long one under a
 * capsule (the ground was one 3 km slab, and a walking man sank 5 to 9 cm into it every other frame and was put back:
 * the thugs "shaking when walking", 2026-12-20). Longer boxes are cut into pieces of at most this.
 */
const TILE = 50;
/** Where the ground is (world x/z): Delancey with its rooms off the street, Dock Seven, the Whitlock's block. */
const GROUND: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[] = [
  { minX: -250, maxX: 450, minZ: -1000, maxZ: 100 },
  { minX: 550, maxX: 850, minZ: -50, maxZ: 50 },
  { minX: 1150, maxX: 1350, minZ: -100, maxZ: 100 },
];

/** `b` cut into pieces no longer than TILE along x and z (itself when it is short enough). */
function tiles(b: Aabb): Aabb[] {
  const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / TILE - 1e-6));
  const nz = Math.max(1, Math.ceil((b.maxZ - b.minZ) / TILE - 1e-6));
  if (nx === 1 && nz === 1) return [b];
  const out: Aabb[] = [];
  const sx = (b.maxX - b.minX) / nx;
  const sz = (b.maxZ - b.minZ) / nz;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      out.push({ ...b, minX: b.minX + i * sx, maxX: b.minX + (i + 1) * sx, minZ: b.minZ + j * sz, maxZ: b.minZ + (j + 1) * sz });
    }
  }
  return out;
}

const box = (b: Aabb): RAPIER.ColliderDesc =>
  RAPIER.ColliderDesc.cuboid((b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2, (b.maxZ - b.minZ) / 2).setTranslation(
    (b.minX + b.maxX) / 2,
    (b.minY + b.maxY) / 2,
    (b.minZ + b.maxZ) / 2,
  );

/** Straight down, for floorUnder; and the groups that see only the scenery (not capsules, not the limp dead). */
let floorRay: RAPIER.Ray | null = null;
const SCENERY_ONLY = (0xffff << 16) | 0x0001;

/** Result of moving a character: its new feet position and whether it stands on something. */
export interface CharacterMove {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
}

/** The gap Rapier's character controller keeps between a capsule and what it touches (m). */
const SKIN = 0.02;

/** A capsule moved by Rapier's kinematic character controller. Positions are at the feet. */
export class Character {
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly out: CharacterMove = { x: 0, y: 0, z: 0, grounded: false };

  constructor(
    private readonly world: RAPIER.World,
    readonly body: RAPIER.RigidBody,
    readonly collider: RAPIER.Collider,
    private readonly lift: number,
  ) {
    const P = CONFIG.physics;
    this.controller = world.createCharacterController(SKIN);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableAutostep(P.stepHeight, 0.2, false);
    this.controller.enableSnapToGround(P.snapToGround);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(P.characterMass);
  }

  /** Moves by `delta` (metres), sliding along walls and pushing loose props. The body follows on the next step. */
  move(delta: { x: number; y: number; z: number }): CharacterMove {
    // Snapping to the ground can leave the capsule a centimetre or two inside the street. From there any move with a
    // downward part (gravity, every frame) is refused whole, and he stands frozen though nothing is in the way. Nothing
    // lies below the street, so a capsule under it is always sunk: lift it back out first.
    const t0 = this.collider.translation();
    if (t0.y < this.lift + SKIN * 0.5) {
      this.body.setTranslation({ x: t0.x, y: this.lift + SKIN, z: t0.z }, true);
      this.world.propagateModifiedBodyPositionsToColliders();
    }
    const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    this.controller.computeColliderMovement(this.collider, delta, flags, CHARACTER_GROUPS);
    let m = this.controller.computedMovement();
    // Still refused with nothing in the way: try once more without the downward part (snap-to-ground keeps him down).
    const want = Math.hypot(delta.x, delta.z);
    if (want > 1e-4 && delta.y < 0 && Math.hypot(m.x, m.z) < want * 0.05) {
      this.controller.computeColliderMovement(this.collider, { x: delta.x, y: 0, z: delta.z }, flags, CHARACTER_GROUPS);
      m = this.controller.computedMovement();
    }
    const t = this.collider.translation();
    const x = t.x + m.x;
    const y = t.y + m.y;
    const z = t.z + m.z;
    // The body (and its collider) reach this on the next world step, which runs once per frame after all moves.
    this.body.setNextKinematicTranslation({ x, y, z });
    this.out.x = x;
    // His feet, not the capsule's foot: it rides the skin above what it stands on, and the model would too.
    this.out.y = y - this.lift - SKIN;
    this.out.z = z;
    this.out.grounded = this.controller.computedGrounded();
    return this.out;
  }

  /** The scenery's top under (x, z), from 0.45 m above `y` to as far below (foot-ik.ts); null if there's none. */
  floorUnder(x: number, y: number, z: number): number | null {
    const ray = (floorRay ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    ray.origin = { x, y: y + 0.45, z };
    const toi = this.world.castRay(ray, 0.9, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, SCENERY_ONLY);
    return toi ? y + 0.45 - toi.timeOfImpact : null;
  }

  /** Jumps straight to a feet position (spawn, reset). */
  teleport(x: number, y: number, z: number): void {
    const p = { x, y: y + this.lift + SKIN, z };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  dispose(): void {
    this.world.removeCharacterController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}

interface Loose {
  body: RAPIER.RigidBody;
  root: THREE.Object3D;
  spec: NonNullable<(typeof PROP_BODIES)[PropKind]>;
}

/**
 * Rapier world: static boxes for the scenery, a ground plane, loose props that tumble when pushed or shot,
 * and kinematic capsules for the player and the enemies.
 */
export class Physics {
  private readonly loose: Loose[] = [];
  private readonly byRoot = new Map<THREE.Object3D, Loose>();
  private ragdolls: Ragdoll[] = [];
  /** The cars' boxes, until their bodies are known (setBody). */
  private readonly cars = new Map<Aabb, { fixed: RAPIER.RigidBody; boxes: RAPIER.Collider[] }>();

  private constructor(readonly world: RAPIER.World) {}

  /** Loads the Rapier WASM once, then builds the world. */
  static async create(boxes: readonly Aabb[]): Promise<Physics> {
    await RAPIER.init();
    const physics = new Physics(new RAPIER.World({ x: 0, y: -CONFIG.gravity, z: 0 }));
    // The sidewalks too (their top is 10 cm up): only Rapier needs them, so bullets and sight lines don't see them.
    // And each map's edge, up out of reach (map-bounds.ts).
    physics.addStatic([...boxes, ...SIDEWALK_SLABS, ...edgeWalls()]);
    // A zero-length step fills the query structures, so characters see the scenery before the first real step.
    physics.world.timestep = 0;
    physics.world.step();
    return physics;
  }

  /** The scenery's top under (x, y, z), down to `reach` below it; null if there is none (spec 0056 L1: contact shadows). */
  floorBelow(x: number, y: number, z: number, reach: number): number | null {
    const ray = (floorRay ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    ray.origin = { x, y, z };
    const toi = this.world.castRay(ray, reach, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, SCENERY_ONLY);
    return toi ? y - toi.timeOfImpact : null;
  }

  private addStatic(boxes: readonly Aabb[]): void {
    const w = this.world;
    const fixed = w.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // The ground, in tiles where the maps are (the street and its rooms, far off it down to z -860; the dock; the
    // Whitlock), and under all of it a net a metre down that nothing should ever reach.
    for (const g of GROUND) for (const t of tiles({ ...g, minY: -1, maxY: 0 })) w.createCollider(box(t).setFriction(0.9), fixed);
    w.createCollider(RAPIER.ColliderDesc.cuboid(1500, 0.5, 1500).setTranslation(0, -1.5, 0).setFriction(0.9), fixed);
    for (const b of boxes) {
      // A map's edge (sky): as tall as the sky for the capsules; bullets and sight still see it at its own height.
      const top = b.sky ? Math.max(b.maxY, SKY) : b.maxY;
      const made = tiles({ ...b, maxY: top }).map((t) => w.createCollider(box(t).setFriction(0.7), fixed));
      if (b.body) this.cars.set(b, { fixed, boxes: made });
    }
  }

  /** A car's own body, in convex solids, in place of its box (body-shape.ts). Once; without solids the box stays. */
  setBody(b: Aabb, solids: readonly Float32Array[]): void {
    const car = this.cars.get(b);
    if (!car) return;
    const hulls = solids.map((p) => RAPIER.ColliderDesc.convexHull(p)).filter((d): d is RAPIER.ColliderDesc => d !== null);
    if (!hulls.length) return;
    for (const h of hulls) this.world.createCollider(h.setFriction(0.7), car.fixed);
    for (const c of car.boxes) this.world.removeCollider(c, false);
    this.cars.delete(b);
  }

  /**
   * A wall that can come and go (a dock gate's leaf, shut or open): a fixed box, enabled only while `on`. Everyone's
   * capsule stops at it, the Eye's men too (the user, 2026-12-20: "the thugs can pass through the gates").
   */
  addBarrier(b: Aabb): { set(on: boolean): void } {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // Shut, it goes up out of reach as the map's edges do: no crate and double jump over a gate shut behind him.
    const top = Math.max(b.maxY, SKY);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid((b.maxX - b.minX) / 2, (top - b.minY) / 2, (b.maxZ - b.minZ) / 2).setTranslation(
        (b.minX + b.maxX) / 2,
        (b.minY + top) / 2,
        (b.minZ + b.maxZ) / 2,
      ),
      body,
    );
    collider.setEnabled(false);
    return { set: (on: boolean) => collider.setEnabled(on) };
  }

  /** Makes a prop's scene group a physics body. Its origin must be at its base, as `PropFactory.build` makes it. */
  addLoose(kind: PropKind, root: THREE.Object3D): boolean {
    const spec = PROP_BODIES[kind];
    if (!spec) return false;
    const q = root.quaternion;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(root.position.x, root.position.y, root.position.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.3)
        .setAngularDamping(0.6)
        .setCanSleep(true),
    );
    const desc =
      spec.shape === 'cyl'
        ? RAPIER.ColliderDesc.cylinder(spec.h / 2, spec.r).setTranslation(0, spec.h / 2, 0)
        : RAPIER.ColliderDesc.cuboid(spec.hx, spec.hy, spec.hz).setTranslation(0, spec.hy, 0);
    desc.setMass(spec.mass).setFriction(0.6).setRestitution(0.15);
    this.world.createCollider(desc, body);
    body.sleep(); // stays put until something touches it
    const entry = { body, root, spec };
    this.loose.push(entry);
    this.byRoot.set(root, entry);
    root.traverse((o) => (o.userData['prop'] = root));
    return true;
  }

  /** Where the loose props lie now, as boxes (spec 0057 P3: they hide a man from the guards). The same array each time. */
  looseBoxes(): readonly Aabb[] {
    this.loose.forEach(({ body, spec }, i) => {
      const had = this.looseAt[i];
      if (had && body.isSleeping()) return;
      const t = body.translation();
      const q = body.rotation();
      const hx = spec.shape === 'cyl' ? spec.r : spec.hx;
      const hy = spec.shape === 'cyl' ? spec.h / 2 : spec.hy;
      const hz = spec.shape === 'cyl' ? spec.r : spec.hz;
      // Its middle (the origin is at its base), and how far its turned box reaches each way.
      const up = { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
      const x = t.x + up.x * hy;
      const y = t.y + up.y * hy;
      const z = t.z + up.z * hy;
      const rx = Math.abs(1 - 2 * (q.y * q.y + q.z * q.z)) * hx + Math.abs(up.x) * hy + Math.abs(2 * (q.x * q.z + q.w * q.y)) * hz;
      const ry = Math.abs(2 * (q.x * q.y + q.w * q.z)) * hx + Math.abs(up.y) * hy + Math.abs(2 * (q.y * q.z - q.w * q.x)) * hz;
      const rz = Math.abs(2 * (q.x * q.z - q.w * q.y)) * hx + Math.abs(up.z) * hy + Math.abs(1 - 2 * (q.x * q.x + q.y * q.y)) * hz;
      this.looseAt[i] = Object.assign(had ?? ({} as Aabb), { minX: x - rx, maxX: x + rx, minY: y - ry, maxY: y + ry, minZ: z - rz, maxZ: z + rz });
    });
    return this.looseAt;
  }
  private readonly looseAt: Aabb[] = [];

  /** Kinematic capsule for a character whose feet are at (x, y, z). */
  addCharacter(radius: number, height: number, x: number, y: number, z: number): Character {
    const half = Math.max(0.05, height / 2 - radius);
    const lift = half + radius;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + lift + SKIN, z));
    const collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(half, radius).setCollisionGroups(CHARACTER_GROUPS), body);
    return new Character(this.world, body, collider, lift);
  }

  /** A dead man's skinned model goes limp where he stands (ragdoll.ts); null if its skeleton isn't a Mixamo one. */
  ragdoll(model: THREE.Object3D, velocity: { x: number; z: number }, blow?: Blow, toned = true): Ragdoll | null {
    const doll = Ragdoll.create(this.world, model, velocity, blow, toned);
    if (doll) this.ragdolls.push(doll);
    return doll;
  }

  /** Bullet hit on a loose prop: an impulse at the hit point, along the shot. */
  shove(root: THREE.Object3D, point: THREE.Vector3, dir: THREE.Vector3, impulse: number): void {
    const entry = this.byRoot.get(root);
    if (!entry) return;
    entry.body.applyImpulseAtPoint(
      { x: dir.x * impulse, y: dir.y * impulse + impulse * 0.15, z: dir.z * impulse },
      { x: point.x, y: point.y, z: point.z },
      true,
    );
  }

  /** Advances the simulation by `dt` and copies loose-prop poses to their scene groups. */
  step(dt: number): void {
    if (dt <= 0) return;
    this.world.timestep = dt;
    this.world.step();
    for (const { body, root } of this.loose) {
      if (body.isSleeping()) continue;
      const t = body.translation();
      const r = body.rotation();
      if (t.y < -20) {
        body.setTranslation({ x: t.x, y: 1, z: t.z }, false); // safety: never lose a prop under the street
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
      root.position.set(t.x, t.y, t.z);
      root.quaternion.set(r.x, r.y, r.z, r.w);
    }
    if (this.ragdolls.length) this.ragdolls = this.ragdolls.filter((d) => d.sync(dt));
  }

  dispose(): void {
    for (const { root } of this.loose) root.traverse((o) => delete o.userData['prop']);
    this.loose.length = 0;
    this.looseAt.length = 0;
    this.byRoot.clear();
    for (const d of this.ragdolls) d.dispose();
    this.ragdolls = [];
    this.world.free();
  }
}
