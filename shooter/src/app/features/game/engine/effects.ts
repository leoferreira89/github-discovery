import * as THREE from 'three';
import { makeMistTexture, makePoolTexture, makeSpatterTexture, makeSpeckTexture } from './blood-textures';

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

/** A splat or a speck on the street or a wall, or a pool under a body (`grow` > 0). Meshes are made once and recycled. */
interface Decal {
  mesh: THREE.Mesh;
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
  private readonly decalGeo = new THREE.PlaneGeometry(1, 1);
  private readonly poolTextures = [0, 1, 2].map((i) => makePoolTexture(i));
  private readonly wallTextures = [0, 1, 2].map((i) => makeSpatterTexture(i, true));
  private readonly groundTextures = [3, 4].map((i) => makeSpatterTexture(i, false));
  private readonly speckTextures = [0, 1].map((i) => makeSpeckTexture(i));
  private readonly mistTexture = makeMistTexture();
  // Wet and glossy, so a pool catches the street lamps; splats on walls a little drier.
  private readonly poolMats = this.poolTextures.map((t) => decalMaterial(t, POOL_COLOUR, 0.16, -4));
  private readonly wallMats = this.wallTextures.map((t) => decalMaterial(t, SPLAT_COLOUR, 0.42, -6));
  private readonly groundMats = this.groundTextures.map((t) => decalMaterial(t, SPLAT_COLOUR, 0.3, -6));
  private readonly speckMats = this.speckTextures.map((t) => decalMaterial(t, SPLAT_COLOUR, 0.3, -6));
  private readonly drops: Drop[] = [];
  private readonly mists: Mist[] = [];
  private readonly splats: Decal[] = [];
  private readonly pools: Decal[] = [];
  private nextDrop = 0;
  private nextMist = 0;
  private nextSplat = 0;
  private nextPool = 0;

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
    const decal = (renderOrder: number, mat: THREE.Material): Decal => {
      const mesh = new THREE.Mesh(this.decalGeo, mat);
      mesh.raycast = noRaycast;
      mesh.renderOrder = renderOrder;
      return { mesh, sx: 1, sy: 1, start: 1, end: 1, age: 0, growing: false };
    };
    for (let i = 0; i < MAX_POOLS; i++) this.pools.push(decal(1, this.poolMats[0]));
    for (let i = 0; i < MAX_SPLATS; i++) this.splats.push(decal(2, this.wallMats[0]));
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
      const mats = ground ? this.groundMats : this.wallMats;
      this.splat(wall.point, wall.normal, dir, size, mats[Math.floor(Math.random() * mats.length)], !ground);
    }
  }

  /** Blood spreading slowly on the street under a man who went down. */
  bloodPool(at: THREE.Vector3): void {
    const p = this.pools[this.nextPool];
    this.nextPool = (this.nextPool + 1) % MAX_POOLS;
    const mesh = p.mesh;
    mesh.material = this.poolMats[Math.floor(Math.random() * this.poolMats.length)];
    mesh.position.set(at.x + (Math.random() - 0.5) * 0.3, 0.004, at.z + (Math.random() - 0.5) * 0.3);
    mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    const stretch = 0.85 + Math.random() * 0.3;
    p.sx = stretch;
    p.sy = 1 / stretch;
    p.start = 0.25;
    p.end = 1.0 + Math.random() * 0.45;
    p.age = 0;
    p.growing = true;
    mesh.scale.set(p.sx * p.start, p.sy * p.start, 1);
    if (!mesh.parent) this.scene.add(mesh);
  }

  /**
   * A spatter on a wall or the street. On a wall the texture's down is the world's down (so the runs drip) and it is
   * mirrored to fan out the way the shot went; on the street it is turned along the shot.
   */
  private splat(at: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3, size: number, mat: THREE.Material, wall: boolean): void {
    const s = this.splats[this.nextSplat];
    this.nextSplat = (this.nextSplat + 1) % MAX_SPLATS;
    const mesh = s.mesh;
    mesh.material = mat;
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
    mesh.quaternion.setFromRotationMatrix(tmpM);
    mesh.rotateZ((Math.random() - 0.5) * 0.25);
    // The texture's impact sits left of centre: put that on the hit point.
    mesh.position.copy(at).addScaledVector(tmpN, 0.006);
    mesh.position.addScaledVector(tmpP.set(1, 0, 0).applyQuaternion(mesh.quaternion), flip * size * 0.15);
    mesh.scale.set(size * flip, size, 1);
    s.growing = false;
    if (!mesh.parent) this.scene.add(mesh);
  }

  /** A speck where a drop hit the street. */
  private speck(x: number, z: number): void {
    const s = this.splats[this.nextSplat];
    this.nextSplat = (this.nextSplat + 1) % MAX_SPLATS;
    const mesh = s.mesh;
    mesh.material = this.speckMats[Math.floor(Math.random() * this.speckMats.length)];
    mesh.position.set(x, 0.004, z);
    mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    mesh.scale.setScalar(0.05 + Math.random() * 0.07);
    s.growing = false;
    if (!mesh.parent) this.scene.add(mesh);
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
      p.mesh.scale.set(p.sx * s, p.sy * s, 1);
      if (p.age > POOL_SETTLED) p.growing = false;
    }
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
    for (const dc of this.splats) this.scene.remove(dc.mesh);
    for (const dc of this.pools) {
      dc.growing = false;
      this.scene.remove(dc.mesh);
    }
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.flashLight, this.flashMesh);
    this.sparkGeo.dispose();
    this.flashGeo.dispose();
    this.flashMat.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.decalGeo.dispose();
    for (const m of this.mists) m.material.dispose();
    [...this.poolMats, ...this.wallMats, ...this.groundMats, ...this.speckMats].forEach((m) => m.dispose());
    [...this.poolTextures, ...this.wallTextures, ...this.groundTextures, ...this.speckTextures, this.mistTexture].forEach((t) => t.dispose());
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
 * A lit, wet-looking decal material, shared by every splat drawn with that texture. Lit (not basic) so blood in a
 * dark alley is dark, and a pool under a lamp shows a highlight. No shadows; depth-tested but not written.
 */
function decalMaterial(map: THREE.Texture, colour: number, roughness: number, offsetUnits: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colour,
    map,
    roughness,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: offsetUnits,
  });
}
