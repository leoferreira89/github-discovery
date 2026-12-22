import * as THREE from 'three';
import { makeMistTexture, makePoolTexture, makeSpatterTexture, makeSpeckTexture } from './blood-textures';
import { FOG_UNIFORMS } from './height-fog';

interface Transient {
  object: THREE.Object3D;
  material: THREE.Material & { opacity: number };
  life: number;
  maxLife: number;
  grow: number;
}

/** A drop of blood in flight (spec 0014). Made once and reused. */
interface Drop {
  mesh: THREE.Mesh;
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
const noRaycast = (): void => undefined;

/** Short-lived visual effects: tracers, impact sparks, muzzle flash; blood (spec 0014). */
export class Effects {
  private readonly items: Transient[] = [];
  private readonly sparkGeo = new THREE.SphereGeometry(0.08, 6, 4);
  private readonly flashLight = new THREE.PointLight(0xffc46b, 0, 8, 2);
  private readonly flashMesh: THREE.Mesh;
  private readonly flashMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9 });
  private readonly flashGeo = new THREE.OctahedronGeometry(0.14, 0);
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
  private readonly drops: Drop[] = [];
  private readonly mists: Mist[] = [];
  private readonly pools: Pool[] = [];
  private nextDrop = 0;
  private nextMist = 0;
  private nextSplat = 0;
  private nextPool = 0;
  private nextHole = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.flashMesh = new THREE.Mesh(this.flashGeo, this.flashMat);
    this.flashMesh.visible = false;
    scene.add(this.flashLight, this.flashMesh);
    for (let i = 0; i < MAX_DROPS; i++) {
      const mesh = new THREE.Mesh(this.dropGeo, this.dropMat);
      mesh.raycast = noRaycast;
      this.drops.push({ mesh, vel: new THREE.Vector3(), life: 0, alive: false });
    }
    for (let i = 0; i < MAX_MISTS; i++) {
      const material = new THREE.SpriteMaterial({ map: this.mistTexture, color: MIST_COLOUR, transparent: true, opacity: 0, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.raycast = noRaycast;
      this.mists.push({ sprite, material, vel: new THREE.Vector3(), life: 0, size: 0 });
    }
    for (let i = 0; i < MAX_POOLS; i++) this.pools.push({ slot: i, at: new THREE.Vector3(), turn: 0, sx: 1, sy: 1, start: 1, end: 1, age: 0, growing: false });
    scene.add(this.poolSet.mesh, this.marks.mesh);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xfff3b0): void {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.add(line, mat, 0.07, 0);
  }

  spark(at: THREE.Vector3, color = 0xffd27a): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(this.sparkGeo, mat);
    mesh.position.copy(at);
    this.add(mesh, mat, 0.15, 10);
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
      d.mesh.position.copy(at);
      d.mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      d.life = 1.4;
      d.alive = true;
      if (!d.mesh.parent) this.scene.add(d.mesh);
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

  /** `size` scales the flash and its light (a silencer: small; a shotgun: big). */
  muzzleFlash(at: THREE.Vector3, size = 1): void {
    this.flashTimer = 0.05;
    this.flashLight.position.copy(at);
    this.flashLight.intensity = 6 * size;
    this.flashMesh.position.copy(at);
    this.flashMesh.scale.setScalar(size);
    this.flashMesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    this.flashMesh.visible = true;
  }

  update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashLight.intensity = 0;
        this.flashMesh.visible = false;
      }
    }
    this.updateBlood(dt);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.removeAt(i);
        continue;
      }
      const t = it.life / it.maxLife;
      it.material.opacity = t;
      if (it.grow) it.object.scale.setScalar(1 + (1 - t) * it.grow * it.maxLife);
    }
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
    for (const d of this.drops) {
      if (!d.alive) continue;
      d.life -= dt;
      d.vel.y -= DROP_GRAVITY * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      const landed = d.mesh.position.y <= 0.01;
      if (landed || d.life <= 0) {
        // A speck where it lands (not every drop: the street would be painted).
        if (landed && Math.random() < 0.45) this.speck(d.mesh.position.x, d.mesh.position.z);
        d.alive = false;
        this.scene.remove(d.mesh);
      }
    }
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
    for (let i = this.items.length - 1; i >= 0; i--) this.removeAt(i);
    for (const d of this.drops) {
      d.alive = false;
      this.scene.remove(d.mesh);
    }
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
    this.scene.remove(this.flashLight, this.flashMesh);
    this.sparkGeo.dispose();
    this.flashGeo.dispose();
    this.flashMat.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    for (const m of this.mists) m.material.dispose();
    this.scene.remove(this.poolSet.mesh, this.marks.mesh);
    this.poolSet.dispose();
    this.marks.dispose();
    this.atlas.dispose();
    this.mistTexture.dispose();
  }

  private add(object: THREE.Object3D, material: Transient['material'], life: number, grow: number): void {
    this.scene.add(object);
    this.items.push({ object, material, life, maxLife: life, grow });
  }

  private removeAt(i: number): void {
    const it = this.items[i];
    this.scene.remove(it.object);
    it.material.dispose();
    if (it.object instanceof THREE.Line) it.object.geometry.dispose();
    this.items.splice(i, 1);
  }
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
