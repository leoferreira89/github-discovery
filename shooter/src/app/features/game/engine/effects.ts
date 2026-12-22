import * as THREE from 'three';
import { makeMistTexture, makePoolTexture, makeSpatterTexture, makeSpeckTexture } from './blood-textures';
import type { Surface } from './collision';
import { FOG_UNIFORMS } from './height-fog';
import { casingGeometry, chipGeometry, Debris, Quads, SmokeSources, type PuffName, type SmokeSource } from './particles';

/** A drop of blood in flight (spec 0014). Made once and reused. */
interface Drop {
  pos: THREE.Vector3;
  size: number;
  vel: THREE.Vector3;
  life: number;
  alive: boolean;
}

/** The mist puff at a wound. Made once and reused; each has its own material for its fade. */
interface Mist {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  life: number;
  size: number;
}

/** A pool spreading under a body: its slot in the pools' set, where it lies, and how far it has spread. */
interface Pool {
  slot: number;
  at: THREE.Vector3;
  turn: number;
  sx: number;
  sy: number;
  start: number;
  end: number;
  age: number;
  growing: boolean;
}

// Dark, desaturated arterial red to near-black maroon; it reads as blood under sodium lamps, not paint.
const POOL_COLOUR = 0x640909; // dark, but still red under the night grade (0x3a0405 read as a shadow)
const SPLAT_COLOUR = 0x6e0b0b;
const DROP_COLOUR = 0x520707;
const MIST_COLOUR = 0x5a0909;
const MAX_SPLATS = 24;
const MAX_POOLS = 12;
/** Bullet holes that stay (spec 0056 M6), on what is drawn where the bullet struck. */
const MAX_HOLES = 40;
const MAX_DROPS = 48;
const MAX_MISTS = 6;
/** Real gravity for the drops (the game's own is stronger), so their arcs look right. */
const DROP_GRAVITY = 9.8;
const MIST_LIFE = 0.3;
/** A pool's spread: ease-out with this time constant (s); it stops being updated after POOL_SETTLED. */
const POOL_TAU = 2.6;
const POOL_SETTLED = 14;
/** A flash lasts this long (s); a tracer this. */
const FLASH_LIFE = 0.05;
const TRACER_LIFE = 0.07;
/** After the last shot, what is left in the barrel curls out of it for this long (s), a wisp this often. */
const WISP = { from: 0.12, until: 1.15, every: 0.16 } as const;
/** How many casings and chips lie about at once, and for how long (s). */
const MAX_CASINGS = 48;
const MAX_CHIPS = 56;
const CASING_LIFE = 9;
const CHIP_LIFE = 3.5;

/**
 * What a bullet knocks off each kind of thing: sparks, chips and puffs of dust (each a chance past the whole number),
 * the chips' colours and shape (m), the dust's tint.
 */
interface Hit {
  sparks: number;
  chips: number;
  dust: number;
  colours: readonly number[];
  shape: readonly [number, number, number];
  tint: number;
}
const HITS: Readonly<Record<Surface, Hit>> = {
  brick: { sparks: 1.5, chips: 4, dust: 2, colours: [0x6b3a2a, 0x59301f, 0x7a6a5c], shape: [0.02, 0.016, 0.018], tint: 0xa08070 },
  stone: { sparks: 3, chips: 3, dust: 1.4, colours: [0x55565a, 0x6d6c69, 0x3c3d40], shape: [0.017, 0.013, 0.016], tint: 0x9a9a9c },
  plaster: { sparks: 0, chips: 3, dust: 2.2, colours: [0xb9b2a2, 0x9d968a], shape: [0.018, 0.008, 0.016], tint: 0xc2bcae },
  wood: { sparks: 0, chips: 5, dust: 0.8, colours: [0x8a6a44, 0x6e5232, 0xa3845a], shape: [0.007, 0.007, 0.055], tint: 0x9c8a70 },
  metal: { sparks: 8, chips: 0, dust: 0.3, colours: [0x55585c], shape: [0.01, 0.006, 0.01], tint: 0x8c9096 },
  glass: { sparks: 0, chips: 8, dust: 0, colours: [0xc4d6da, 0xe2ecee, 0x9fb4ba], shape: [0.024, 0.003, 0.018], tint: 0xffffff },
  soft: { sparks: 0, chips: 0, dust: 0.8, colours: [0x202020], shape: [0.01, 0.01, 0.01], tint: 0x707070 },
};
const BRASS = 0xc99a45;
const SHELL = 0x7c2b1e;

/** Where a spent case leaves the gun in his hand (world), and which way: false if there is none to leave. */
export type EjectPort = (at: THREE.Vector3, along: THREE.Vector3, right: THREE.Vector3) => boolean;

const UP = new THREE.Vector3(0, 1, 0);
const tmpN = new THREE.Vector3();
const tmpX = new THREE.Vector3();
const tmpY = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const UNIT = new THREE.Vector3(1, 1, 1);
const noRaycast = (): void => undefined;

/**
 * Short-lived visual effects: tracers, muzzle flashes, what a bullet knocks off a wall, shell casings, smoke (particles.ts,
 * spec 0056 P3 to P5); blood (spec 0014). All pooled: a shot makes no geometry and no material. To be seen only.
 */
export class Effects {
  private readonly flashLight = new THREE.PointLight(0xffc46b, 0, 8, 2);
  /** Smoke, flashes, sparks and tracers: one draw, after the scene. */
  readonly quads = new Quads();
  private readonly bitMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.35 });
  private readonly casings = new Debris(casingGeometry(), this.bitMat, MAX_CASINGS, true);
  private readonly chips = new Debris(chipGeometry(), this.bitMat, MAX_CHIPS, false);
  private sources: SmokeSources | null = null;
  private flashFull = true;
  private debris = 1;
  /** The floor under a point (the engine's: physics where there is one). */
  floorAt: (x: number, y: number, z: number) => number = () => 0;
  /** Where the gun in his hand throws its cases (gun-models.ts). */
  ejectPort: EjectPort | null = null;
  /** A shell to come out when he works the pump (s), or -1. */
  private pump = -1;
  /** The barrel that was last fired by him, and how long ago: it smokes a little. */
  private barrel: THREE.Object3D | null = null;
  private sinceShot = Infinity;
  private wispIn = 0;
  private flashTimer = 0;

  // Blood: every texture, material and mesh is made here, once, and recycled.
  private readonly dropGeo = new THREE.SphereGeometry(0.012, 4, 3);
  private readonly dropMat = new THREE.MeshBasicMaterial({ color: DROP_COLOUR });
  // Every decal's picture in one atlas (spec 0056 M6), and two instanced sets: the pools under the bodies, and the
  // marks over them (splats, specks, bullet holes). Two draws for all of it, where there was one a decal.
  private readonly atlas = decalAtlas();
  private readonly mistTexture = makeMistTexture();
  private readonly poolSet = new DecalSet(this.atlas, MAX_POOLS, -4, 1);
  private readonly marks = new DecalSet(this.atlas, MAX_SPLATS + MAX_HOLES, -6, 2);
  private readonly dropMesh = new THREE.InstancedMesh(this.dropGeo, this.dropMat, MAX_DROPS);
  private readonly drops: Drop[] = [];
  private readonly mists: Mist[] = [];
  private readonly pools: Pool[] = [];
  private nextDrop = 0;
  private nextMist = 0;
  private nextSplat = 0;
  private nextPool = 0;
  private nextHole = 0;

  constructor(private readonly scene: THREE.Scene) {
    scene.add(this.flashLight, this.casings.mesh, this.chips.mesh);
    for (let i = 0; i < MAX_DROPS; i++) {
      this.drops.push({ pos: new THREE.Vector3(), size: 1, vel: new THREE.Vector3(), life: 0, alive: false });
    }
    this.dropMesh.raycast = noRaycast;
    this.dropMesh.frustumCulled = false;
    this.dropMesh.visible = false;
    for (let i = 0; i < MAX_MISTS; i++) {
      const material = new THREE.SpriteMaterial({ map: this.mistTexture, color: MIST_COLOUR, transparent: true, opacity: 0, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.raycast = noRaycast;
      this.mists.push({ sprite, material, vel: new THREE.Vector3(), life: 0, size: 0 });
    }
    for (let i = 0; i < MAX_POOLS; i++) this.pools.push({ slot: i, at: new THREE.Vector3(), turn: 0, sx: 1, sy: 1, start: 1, end: 1, age: 0, growing: false });
    scene.add(this.poolSet.mesh, this.marks.mesh, this.dropMesh);
  }

  /** The Graphics setting (spec 0056 P3 to P5). */
  setDetail(d: { smokePuffs: number; smokeScale: number; flashFull: boolean; debris: number }): void {
    this.quads.puffs.limit = d.smokePuffs;
    this.quads.puffScale = d.smokeScale;
    this.flashFull = d.flashFull;
    this.debris = d.debris;
  }

  /** What smokes by itself on the maps. */
  setSources(sources: readonly SmokeSource[]): void {
    this.sources = new SmokeSources(this.quads, sources);
  }

  /** Called when a spent case first hits the floor. */
  set onCasing(fn: (x: number, y: number, z: number, speed: number) => void) {
    this.casings.onLand = fn;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xfff3b0): void {
    this.quads.line(from, to, TRACER_LIFE, color, 0.55);
  }

  /** A few sparks thrown every way (a gun shot out of a hand, a lamp). */
  spark(at: THREE.Vector3, color = 0xffd27a): void {
    this.sparks(at, tmpN.set(0, 0.6, 0), 5 * this.debris, color, this.floorAt(at.x, at.y, at.z));
  }

  /**
   * A bullet into something: what that throws back (spec 0056 P5). `normal`: the way its face looks. `amount`: 1 a
   * bullet, less a pellet.
   */
  impact(at: THREE.Vector3, normal: THREE.Vector3, surface: Surface, amount = 1): void {
    const h = HITS[surface];
    const n = tmpN.copy(normal).normalize();
    const k = amount * this.debris;
    const floor = this.floorAt(at.x + n.x * 0.12, at.y + n.y * 0.12 + 0.02, at.z + n.z * 0.12);
    this.sparks(at, n, h.sparks * k, 0xffd9a0, floor);
    for (let i = whole(h.chips * k); i > 0; i--) {
      const out = 0.7 + Math.random() * 1.9;
      const b = this.chips.throw(
        at.x + n.x * 0.02, at.y + n.y * 0.02, at.z + n.z * 0.02,
        n.x * out + (Math.random() - 0.5) * 1.7, n.y * out + Math.random() * 1.9 - 0.2, n.z * out + (Math.random() - 0.5) * 1.7,
        floor, CHIP_LIFE * (0.6 + Math.random() * 0.6), h.colours[Math.floor(Math.random() * h.colours.length)],
      );
      const s = 0.6 + Math.random() * 0.9;
      b.scale.set(h.shape[0] * s, h.shape[1] * s, h.shape[2] * s);
    }
    for (let i = whole(h.dust * amount); i > 0; i--) {
      const out = 0.9 + Math.random() * 1.6;
      this.quads.puff('dust', at.x + n.x * 0.03, at.y + n.y * 0.03, at.z + n.z * 0.03, n.x * out + (Math.random() - 0.5) * 0.7, n.y * out + (Math.random() - 0.5) * 0.7, n.z * out + (Math.random() - 0.5) * 0.7, h.tint);
    }
  }

  private sparks(at: THREE.Vector3, n: THREE.Vector3, count: number, color: number, floor: number): void {
    for (let i = whole(count); i > 0; i--) {
      const out = 1.5 + Math.random() * 4;
      this.quads.spark(
        at.x + n.x * 0.01, at.y + n.y * 0.01, at.z + n.z * 0.01,
        n.x * out + (Math.random() - 0.5) * 4.4, n.y * out + (Math.random() - 0.35) * 4.2, n.z * out + (Math.random() - 0.5) * 4.4,
        0.16 + Math.random() * 0.34, floor + 0.01, color, 0.9 + Math.random() * 0.9,
      );
    }
  }

  /** Smoke that isn't a shot's: a smoker's (map/pedestrians.ts). */
  smoke(kind: PuffName, x: number, y: number, z: number, vx: number, vz: number): void {
    this.quads.puff(kind, x, y, z, vx, 0, vz, undefined, 1, true);
  }

  /** The gun in his hand throws its spent case; a shotgun's comes out on the pump. */
  eject(shell: boolean): void {
    if (shell) this.pump = 0.36;
    else this.throwCase(false);
  }

  private throwCase(shell: boolean): void {
    if (!this.ejectPort?.(tmpA, tmpB, tmpX)) return;
    const out = 1.4 + Math.random() * 0.9;
    const up = 1.5 + Math.random() * 0.9;
    const back = 0.1 + Math.random() * 0.6;
    const floor = this.floorAt(tmpA.x + tmpX.x * 0.5, tmpA.y, tmpA.z + tmpX.z * 0.5);
    const b = this.casings.throw(tmpA.x, tmpA.y, tmpA.z, tmpX.x * out - tmpB.x * back, up, tmpX.z * out - tmpB.z * back, floor, CASING_LIFE, shell ? SHELL : BRASS, true);
    if (shell) b.scale.set(1.5, 1.9, 1.5);
  }

  /**
   * A bullet through a man (spec 0014): a brief dark mist at the wound, a few small fast drops thrown out along the
   * shot (and one or two back) that leave specks where they land, and, when `wall` is close behind him, a spatter
   * on it with runs going down. `amount` 0..1: a shotgun pellet sprays less than a pistol round.
   */
  blood(at: THREE.Vector3, dir: THREE.Vector3, wall: { point: THREE.Vector3; normal: THREE.Vector3 } | null, amount = 1): void {
    const m = this.mists[this.nextMist];
    this.nextMist = (this.nextMist + 1) % MAX_MISTS;
    m.sprite.position.copy(at).addScaledVector(dir, 0.06);
    m.vel.copy(dir).multiplyScalar(1.2);
    m.life = MIST_LIFE;
    m.size = 0.22 + 0.35 * amount;
    m.material.rotation = Math.random() * Math.PI * 2;
    m.sprite.scale.setScalar(0.08);
    if (!m.sprite.parent) this.scene.add(m.sprite);

    const n = Math.round(3 + 7 * amount);
    for (let i = 0; i < n; i++) {
      const d = this.drops[this.nextDrop];
      this.nextDrop = (this.nextDrop + 1) % MAX_DROPS;
      const out = i < n * 0.8; // most go out the back, along the bullet
      const speed = out ? 2.5 + Math.random() * 3.5 : 1 + Math.random() * 1.5;
      d.vel
        .copy(dir)
        .multiplyScalar(out ? 1 : -0.6)
        .add(tmpN.set(Math.random() - 0.5, Math.random() * 0.7 - 0.15, Math.random() - 0.5).multiplyScalar(0.7))
        .normalize()
        .multiplyScalar(speed);
      d.pos.copy(at);
      d.size = 0.6 + Math.random() * 0.9;
      d.life = 1.4;
      d.alive = true;
      this.dropMesh.visible = true;
    }
    if (wall && Math.random() < 0.35 + 0.5 * amount) {
      const size = (0.22 + 0.34 * amount) * (0.8 + Math.random() * 0.4);
      const ground = Math.abs(wall.normal.y) > 0.7;
      const tiles = ground ? TILES.ground : TILES.wall;
      this.splat(wall.point, wall.normal, dir, size, tiles[Math.floor(Math.random() * tiles.length)], !ground);
    }
  }

  /** Blood spreading slowly on the street under a man who went down. */
  bloodPool(at: THREE.Vector3): void {
    const p = this.pools[this.nextPool];
    this.nextPool = (this.nextPool + 1) % MAX_POOLS;
    p.at.set(at.x + (Math.random() - 0.5) * 0.3, 0.004, at.z + (Math.random() - 0.5) * 0.3);
    p.turn = Math.random() * Math.PI * 2;
    const stretch = 0.85 + Math.random() * 0.3;
    p.sx = stretch;
    p.sy = 1 / stretch;
    p.start = 0.25;
    p.end = 1.0 + Math.random() * 0.45;
    p.age = 0;
    p.growing = true;
    this.poolSet.tile(p.slot, TILES.pool[Math.floor(Math.random() * TILES.pool.length)], false, POOL_COLOUR, 0.16);
    this.placePool(p, p.start);
  }

  /**
   * A bullet hole that stays (spec 0056 M6), where a shot struck something drawn (the street, a floor, a room's wall):
   * the caller makes sure it is a surface that is there to see, not a hit box round one.
   */
  bulletHole(at: THREE.Vector3, normal: THREE.Vector3): void {
    const slot = MAX_SPLATS + this.nextHole;
    this.nextHole = (this.nextHole + 1) % MAX_HOLES;
    tmpN.copy(normal).normalize();
    tmpX.set(1, 0, 0);
    if (Math.abs(tmpN.x) > 0.9) tmpX.set(0, 0, 1);
    tmpX.addScaledVector(tmpN, -tmpN.dot(tmpX)).normalize();
    tmpY.crossVectors(tmpN, tmpX);
    tmpM.makeBasis(tmpX, tmpY, tmpN);
    tmpQ.setFromRotationMatrix(tmpM).multiply(tmpQ2.setFromAxisAngle(tmpP.set(0, 0, 1), Math.random() * Math.PI * 2));
    const size = 0.07 + Math.random() * 0.04;
    tmpP.copy(at).addScaledVector(tmpN, 0.005);
    this.marks.place(slot, tmpP, tmpQ, size, size);
    this.marks.tile(slot, TILES.hole[Math.floor(Math.random() * TILES.hole.length)], false, 0xffffff, 0.85);
  }

  private placePool(p: Pool, s: number): void {
    tmpQ.setFromEuler(tmpE.set(-Math.PI / 2, 0, p.turn));
    this.poolSet.place(p.slot, p.at, tmpQ, p.sx * s, p.sy * s);
  }

  /**
   * A spatter on a wall or the street. On a wall the texture's down is the world's down (so the runs drip) and it is
   * mirrored to fan out the way the shot went; on the street it is turned along the shot.
   */
  private splat(at: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3, size: number, tile: number, wall: boolean): void {
    const slot = this.nextSplat;
    this.nextSplat = (this.nextSplat + 1) % MAX_SPLATS;
    tmpN.copy(normal).normalize();
    let flip = 1;
    if (wall) {
      tmpY.copy(UP).addScaledVector(tmpN, -tmpN.dot(UP)).normalize();
      tmpX.crossVectors(tmpY, tmpN);
      if (tmpX.dot(dir) < 0) flip = -1;
    } else {
      tmpX.copy(dir).addScaledVector(tmpN, -tmpN.dot(dir));
      if (tmpX.lengthSq() < 1e-4) tmpX.set(1, 0, 0).addScaledVector(tmpN, -tmpN.x);
      tmpX.normalize();
      tmpY.crossVectors(tmpN, tmpX);
    }
    tmpM.makeBasis(tmpX, tmpY, tmpN);
    tmpQ.setFromRotationMatrix(tmpM).multiply(tmpQ2.setFromAxisAngle(tmpP.set(0, 0, 1), (Math.random() - 0.5) * 0.25));
    // The texture's impact sits left of centre: put that on the hit point.
    tmpV.copy(at).addScaledVector(tmpN, 0.006);
    tmpV.addScaledVector(tmpP.set(1, 0, 0).applyQuaternion(tmpQ), flip * size * 0.15);
    // Mirrored (flip) in the atlas, not by a negative scale: an instance can't turn its faces.
    this.marks.place(slot, tmpV, tmpQ, size, size);
    this.marks.tile(slot, tile, flip < 0, SPLAT_COLOUR, wall ? 0.42 : 0.3);
  }

  /** A speck where a drop hit the street. */
  private speck(x: number, z: number): void {
    const slot = this.nextSplat;
    this.nextSplat = (this.nextSplat + 1) % MAX_SPLATS;
    tmpQ.setFromEuler(tmpE.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2));
    const size = 0.05 + Math.random() * 0.07;
    this.marks.place(slot, tmpV.set(x, 0.004, z), tmpQ, size, size);
    this.marks.tile(slot, TILES.speck[Math.floor(Math.random() * TILES.speck.length)], false, SPLAT_COLOUR, 0.3);
  }

  /**
   * `size` scales the flash and its light (a silencer: small; a shotgun: big). With `dir` (the shot's) a tongue of flame
   * goes out ahead of it; `ports`: the Thompson's compensator throws two more up out of its slots. `barrel`: his own
   * gun's muzzle, which smokes a little after the last shot.
   */
  muzzleFlash(at: THREE.Vector3, size = 1, dir?: THREE.Vector3, ports = false, barrel?: THREE.Object3D): void {
    this.flashTimer = FLASH_LIFE;
    this.flashLight.position.copy(at);
    this.flashLight.intensity = 6 * size;
    const q = this.quads;
    const s = Math.sqrt(size); // the picture less than the light: a silencer's is still there to see
    q.star(at.x, at.y, at.z, 0.26 * s, FLASH_LIFE, 1.25);
    if (dir) {
      const long = 0.24 * s * (0.7 + Math.random() * 0.6);
      if (size > 0.5) q.tongue(at.x, at.y, at.z, dir.x * long, dir.y * long, dir.z * long, 0.11 * s, FLASH_LIFE, 1.5);
      if (this.flashFull && size > 1.5) q.star(at.x + dir.x * 0.12, at.y + dir.y * 0.12, at.z + dir.z * 0.12, 0.26 * s, FLASH_LIFE, 1);
      if (ports && this.flashFull) {
        tmpX.crossVectors(dir, UP).normalize();
        tmpY.crossVectors(tmpX, dir);
        for (const side of [-1, 1]) {
          const l = 0.15 * (0.6 + Math.random() * 0.7);
          q.tongue(
            at.x - dir.x * 0.05, at.y - dir.y * 0.05, at.z - dir.z * 0.05,
            (tmpY.x + tmpX.x * side * 0.7 + dir.x * 0.3) * l, (tmpY.y + tmpX.y * side * 0.7 + dir.y * 0.3) * l, (tmpY.z + tmpX.z * side * 0.7 + dir.z * 0.3) * l,
            0.06, FLASH_LIFE, 1.2,
          );
        }
      }
      // The gas: thrown ahead, and stopped by the air at once.
      const out = 1.6 + Math.random();
      if (size > 1.5 || Math.random() < 0.5) q.puff('shot', at.x + dir.x * 0.06, at.y + dir.y * 0.06, at.z + dir.z * 0.06, dir.x * out, dir.y * out, dir.z * out, undefined, 0.6 + 0.4 * size);
    }
    if (barrel) {
      this.barrel = barrel;
      this.sinceShot = 0;
      this.wispIn = 0;
    }
  }

  /** `dt`: the world's (slower in slow motion, 0 while it is paused). `eye`: for what smokes near it. */
  update(dt: number, eye?: THREE.Vector3): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashLight.intensity = 0;
    }
    if (dt > 0) {
      if (eye) this.sources?.update(dt, eye);
      if (this.pump >= 0 && (this.pump -= dt) < 0) this.throwCase(true);
      this.smokeBarrel(dt);
    }
    this.quads.update(dt);
    this.casings.update(dt);
    this.chips.update(dt);
    this.updateBlood(dt);
  }

  private smokeBarrel(dt: number): void {
    const b = this.barrel;
    if (!b) return;
    this.sinceShot += dt;
    if (this.sinceShot > WISP.until) {
      this.barrel = null;
      return;
    }
    this.wispIn -= dt;
    if (this.sinceShot < WISP.from || this.wispIn > 0) return;
    this.wispIn = WISP.every;
    // Put away since (its gun is out of the scene): nothing.
    let top: THREE.Object3D = b;
    while (top.parent) top = top.parent;
    if (top !== this.scene) return;
    b.getWorldPosition(tmpA);
    this.quads.puff('wisp', tmpA.x, tmpA.y, tmpA.z, 0, 0.05, 0, undefined, 1.1 - this.sinceShot / WISP.until);
  }

  private updateBlood(dt: number): void {
    for (const m of this.mists) {
      if (m.life <= 0) continue;
      m.life -= dt;
      if (m.life <= 0) {
        this.scene.remove(m.sprite);
        continue;
      }
      const t = 1 - m.life / MIST_LIFE; // 0 → 1
      m.sprite.position.addScaledVector(m.vel, dt);
      m.vel.multiplyScalar(Math.max(0, 1 - 6 * dt)); // air stops it quickly
      m.sprite.scale.setScalar(0.08 + m.size * (1 - (1 - t) * (1 - t)));
      m.material.opacity = 0.55 * (1 - t) * (1 - t);
    }
    let flying = false;
    for (let i = 0; i < MAX_DROPS && this.dropMesh.visible; i++) {
      const d = this.drops[i];
      if (!d.alive) {
        this.dropMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
        continue;
      }
      d.life -= dt;
      d.vel.y -= DROP_GRAVITY * dt;
      d.pos.addScaledVector(d.vel, dt);
      const landed = d.pos.y <= 0.01;
      if (landed || d.life <= 0) {
        // A speck where it lands (not every drop: the street would be painted).
        if (landed && Math.random() < 0.45) this.speck(d.pos.x, d.pos.z);
        d.alive = false;
      } else flying = true;
      this.dropMesh.setMatrixAt(i, tmpM.compose(d.pos, tmpQ.identity(), tmpS.copy(UNIT).multiplyScalar(d.alive ? d.size : 0)));
    }
    if (this.dropMesh.visible) this.dropMesh.instanceMatrix.needsUpdate = true;
    this.dropMesh.visible = flying;
    for (const p of this.pools) {
      if (!p.growing) continue;
      p.age += dt;
      // Spreads quickly at first, then slows as it soaks out (ease-out).
      const s = p.start + (p.end - p.start) * (1 - Math.exp(-p.age / POOL_TAU));
      this.placePool(p, s);
      if (p.age > POOL_SETTLED) p.growing = false;
    }
    this.poolSet.flush();
    this.marks.flush();
  }

  clear(): void {
    this.quads.clear();
    this.casings.clear();
    this.chips.clear();
    this.sources?.clear();
    this.pump = -1;
    this.barrel = null;
    this.flashTimer = 0;
    this.flashLight.intensity = 0;
    for (const d of this.drops) d.alive = false;
    this.dropMesh.visible = false;
    for (const m of this.mists) {
      m.life = 0;
      this.scene.remove(m.sprite);
    }
    for (const p of this.pools) p.growing = false;
    this.poolSet.clear();
    this.marks.clear();
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.flashLight, this.casings.mesh, this.chips.mesh, this.dropMesh);
    this.quads.dispose();
    this.casings.dispose();
    this.chips.dispose();
    this.bitMat.dispose();
    this.dropMesh.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    for (const m of this.mists) m.material.dispose();
    this.scene.remove(this.poolSet.mesh, this.marks.mesh);
    this.poolSet.dispose();
    this.marks.dispose();
    this.atlas.dispose();
    this.mistTexture.dispose();
  }
}

/** `n` as a whole number, the rest of it a chance of one more. */
function whole(n: number): number {
  return Math.floor(n + Math.random());
}

/**
 * Whether a splat may go on what a ray hit (2026-12-20): not an invisible wall (a map's edge, the water's), nor the box a
 * bullet finds round a lamp's glass, nor anything hidden. The scenery's own hit boxes are invisible too, but stand where
 * a wall is drawn: those take blood.
 */
export function wallToBleedOn(o: THREE.Object3D): boolean {
  const d = o.userData;
  if (d['unseen'] || d['light']) return false;
  for (let p = o.parent; p; p = p.parent) if (!p.visible) return false; // in a room that isn't shown
  return true;
}

/** The atlas: 4 × 4 cells of 256², each picture drawn a little inside its cell so the mip levels don't bleed. */
const CELLS = 4;
const CELL_PX = 256;
const CELL_PAD = 6;
/** Which cells hold what. */
const TILES = { pool: [0, 1, 2], wall: [3, 4, 5], ground: [6, 7], speck: [8, 9], hole: [10, 11] } as const;

/** The blood's pictures (blood-textures.ts) and the bullet holes', drawn into one canvas. */
function decalAtlas(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELLS * CELL_PX;
  const g = canvas.getContext('2d');
  if (!g) return new THREE.Texture();
  const pictures: THREE.Texture[] = [
    ...[0, 1, 2].map((i) => makePoolTexture(i)),
    ...[0, 1, 2].map((i) => makeSpatterTexture(i, true)),
    ...[3, 4].map((i) => makeSpatterTexture(i, false)),
    ...[0, 1].map((i) => makeSpeckTexture(i)),
  ];
  const inner = CELL_PX - CELL_PAD * 2;
  pictures.forEach((t, i) => {
    const img = t.image as CanvasImageSource | undefined;
    if (img) g.drawImage(img, (i % CELLS) * CELL_PX + CELL_PAD, Math.floor(i / CELLS) * CELL_PX + CELL_PAD, inner, inner);
    t.dispose();
  });
  for (const [n, seed] of TILES.hole.map((cell, k) => [cell, k] as const)) drawHole(g, (n % CELLS) * CELL_PX + CELL_PAD, Math.floor(n / CELLS) * CELL_PX + CELL_PAD, inner, seed);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

/** A bullet's hole: a black core, a ring of crushed grey, a few short cracks and chips, soft at the rim. */
function drawHole(g: CanvasRenderingContext2D, x0: number, y0: number, size: number, seed: number): void {
  const c = size / 2;
  let s = 977 + seed * 131;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.save();
  g.translate(x0 + c, y0 + c);
  const halo = g.createRadialGradient(0, 0, size * 0.04, 0, 0, size * 0.48);
  halo.addColorStop(0, 'rgba(40,38,36,0.9)');
  halo.addColorStop(0.35, 'rgba(70,66,60,0.55)');
  halo.addColorStop(1, 'rgba(70,66,60,0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(0, 0, size * 0.48, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(30,28,26,0.75)';
  g.lineWidth = size * 0.012;
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = size * 0.1;
    const r1 = size * (0.2 + rnd() * 0.22);
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a + (rnd() - 0.5) * 0.3) * r1, Math.sin(a + (rnd() - 0.5) * 0.3) * r1);
    g.stroke();
  }
  g.fillStyle = 'rgba(8,7,7,1)';
  g.beginPath();
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = size * (0.07 + rnd() * 0.025);
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.fill();
  g.restore();
}

/**
 * One instanced set of decals on the atlas (spec 0056 M6): each slot a quad with its own place, cell, mirror, colour
 * and roughness. Lit (not basic) so blood in a dark alley is dark, and a pool under a lamp shows a highlight. No
 * shadows; depth-tested but not written. An empty slot is a quad of no size.
 */
class DecalSet {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo = new THREE.PlaneGeometry(1, 1);
  private readonly material: THREE.MeshStandardMaterial;
  private readonly cells: THREE.InstancedBufferAttribute;
  private dirty = false;
  private used = 0;

  constructor(atlas: THREE.Texture, size: number, offsetUnits: number, renderOrder: number) {
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4);
    this.geo.setAttribute('decalTile', this.cells);
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: atlas,
      roughness: 0.3,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: offsetUnits,
    });
    const scale = (CELL_PX - CELL_PAD * 2) / (CELLS * CELL_PX);
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, FOG_UNIFORMS);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 decalTile;\nvarying float vDecalRough;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vMapUv = vec2(decalTile.z > 0.5 ? 1.0 - vMapUv.x : vMapUv.x, vMapUv.y) * ${scale.toFixed(6)} + decalTile.xy;
          vDecalRough = abs(decalTile.w);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDecalRough;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = vDecalRough;');
    };
    this.mesh = new THREE.InstancedMesh(this.geo, this.material, size);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3);
    this.mesh.frustumCulled = false; // spread over the map; one draw either way
    this.mesh.renderOrder = renderOrder;
    this.mesh.raycast = noRaycast;
    this.clear();
  }

  /** Slot `i` at `at`, turned by `q`, `sx` × `sy` m. */
  place(i: number, at: THREE.Vector3, q: THREE.Quaternion, sx: number, sy: number): void {
    this.mesh.setMatrixAt(i, tmpM.compose(at, q, tmpS.set(sx, sy, 1)));
    this.used = Math.max(this.used, i + 1);
    this.dirty = true;
  }

  /** Slot `i`'s picture (an atlas cell), mirrored or not, its colour and roughness. */
  tile(i: number, cell: number, mirror: boolean, colour: number, roughness: number): void {
    const inset = CELL_PAD / (CELLS * CELL_PX);
    const u = (cell % CELLS) / CELLS + inset;
    // The canvas's rows run down, the texture's v up.
    const v = 1 - (Math.floor(cell / CELLS) + 1) / CELLS + inset;
    this.cells.setXYZW(i, u, v, mirror ? 1 : 0, roughness);
    this.cells.needsUpdate = true;
    this.mesh.setColorAt(i, tmpC.set(colour));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Once a frame: the moved slots go up. */
  flush(): void {
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    tmpM.makeScale(0, 0, 0);
    for (let i = 0; i < this.mesh.instanceMatrix.count; i++) this.mesh.setMatrixAt(i, tmpM);
    this.used = 0;
    this.dirty = true;
    this.flush();
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
