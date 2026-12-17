/** Tunable gameplay constants. Values map to requirements in docs/specs/0001. */
export const CONFIG = {
  /** Outer safety clamp; the street itself is closed by buildings, fences and end walls (spec 0004). */
  arenaHalfSize: 95,
  gravity: 24,
  maxFrameDelta: 0.05,
  /** Rapier physics (spec 0006). */
  physics: {
    /** Kerbs and other ledges up to this height are stepped over. */
    stepHeight: 0.35,
    snapToGround: 0.3,
    /** Mass (kg) a character pushes loose props with. */
    characterMass: 80,
    /** Impulse (N·s) one bullet gives a loose prop: about 3 m/s to an empty trash can, enough to knock it over. */
    bulletImpulse: 18,
  },
  player: {
    radius: 0.45,
    /** His body against furniture and walls (the capsule): his shoulders, not the 0.45 hit circle, so he can step up to a table. */
    bodyRadius: 0.28,
    height: 1.8,
    walkSpeed: 3,
    /** Walking with a long gun is slower: the rifle walk clip's own pace is 1.3 m/s. */
    longGunWalkSpeed: 2,
    sprintMultiplier: 1.6,
    jumpSpeed: 8.5,
    /** Double jump (spec 0013): VESPER's air jump against his jump, 200 / 270. */
    airJumpRatio: 0.74,
    /** Moving while aiming (right mouse) is a walk. */
    aimWalkSpeed: 2.2,
    /** Walking straight to his left or right is a sidestep (spec 0030), slower than a walk. */
    strafeSpeed: 2.25,
    /** Bare-handed sidestep: Mixamo's Strafe Walking at its own pace (2.08 m in 31 frames at 30 fps, on Thomas's rig). */
    freeStrafeSpeed: 2.01,
    crouchSpeed: 1.6,
    /** Up and down a ladder, m/s (the climb clip covers 0.58 m a cycle at about this pace). */
    climbSpeed: 0.9,
    /** Q: forward shootdodge in the direction of travel. Length matches the dive clip (launch, fly, land, get up). */
    dive: { speed: 4.8, jumpSpeed: 3.9, gravityScale: 0.45, duration: 2.0, slideDamp: 5 },
    maxHealth: 100,
    regenDelay: 4,
    regenPerSecond: 5,
  },
  camera: {
    /** Height of the middle of Thomas's head. */
    headHeight: 1.72,
    /**
     * Where his head sits on screen: this fraction of the view's height below the crosshair and as far to its left
     * (just off it), at any zoom.
     */
    headOffset: 0.025,
    hip: { distance: 4.2, fov: 70 },
    aim: { distance: 2.7, fov: 48 },
    /** A tight over-the-shoulder for a small room (spec 0037: his apartment, 9 × 7 m under a 2.9 m ceiling). */
    tight: { distance: 2.0, aimDistance: 1.45 },
    sensitivity: 0.0022,
    maxPitch: 1.2,
    collisionPadding: 0.25,
    recoilKick: 0.012,
    recoilRecovery: 10,
  },
  enemies: {
    /** Dev toggle: when false, enemies still chase you but never melee or shoot. */
    attacksEnabled: false,
    /** Dev toggle: when false, enemies stand where they spawn (they still turn to face you). */
    movementEnabled: false,
    grunt: { health: 50, speed: 4.2, radius: 0.5, height: 1.7, meleeDamage: 8, meleeRange: 1.3, meleeCooldown: 1.1, score: 100, color: 0xd9433b },
    gunner: { health: 75, speed: 3, radius: 0.55, height: 1.9, preferredRange: 12, fireCooldown: 1.6, score: 150, color: 0x8e4fd6 },
    projectile: { speed: 14, damage: 8, radius: 0.18, lifetime: 4 },
    separation: 1.3,
  },
  waves: { baseCount: 3, perWave: 2, gunnerFromWave: 2, gunnerRatio: 0.3, interWaveDelay: 3, minSpawnDistance: 18 },
} as const;
