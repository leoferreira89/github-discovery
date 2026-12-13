import * as THREE from 'three';

interface Transient {
  object: THREE.Object3D;
  material: THREE.Material & { opacity: number };
  life: number;
  maxLife: number;
  grow: number;
}

/** A drop of blood in flight (spec 0014). */
interface Drop {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

/** A splat left on the street or a wall; `grow` > 0 spreads it (a pool under a body). */
interface Decal {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  size: number;
  grow: number;
  age: number;
}

const BLOOD = 0x5c0808;
const MAX_DECALS = 90;
const MAX_DROPS = 160;
const UP = new THREE.Vector3(0, 1, 0);
const tmpN = new THREE.Vector3();

/** Short-lived visual effects: tracers, impact sparks, muzzle flash; blood (spec 0014). */
export class Effects {
  private readonly items: Transient[] = [];
  private readonly drops: Drop[] = [];
  private readonly decals: Decal[] = [];
  private readonly dropGeo = new THREE.SphereGeometry(0.025, 5, 3);
  private readonly dropMat = new THREE.MeshBasicMaterial({ color: 0x6e0b0b });
  private readonly mistGeo = new THREE.SphereGeometry(0.12, 8, 6);
  private readonly decalGeo = new THREE.PlaneGeometry(1, 1);
  private readonly splatTextures = [0, 1, 2, 3].map((i) => makeSplat(i));
  private readonly sparkGeo = new THREE.SphereGeometry(0.08, 6, 4);
  private readonly flashLight = new THREE.PointLight(0xffc46b, 0, 8, 2);
  private readonly flashMesh: THREE.Mesh;
  private readonly flashMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9 });
  private readonly flashGeo = new THREE.OctahedronGeometry(0.14, 0);
  private flashTimer = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.flashMesh = new THREE.Mesh(this.flashGeo, this.flashMat);
    this.flashMesh.visible = false;
    scene.add(this.flashLight, this.flashMesh);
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
   * A bullet through a man (spec 0014): a red mist at the wound, drops sprayed out along the shot (and a few back),
   * which leave spots where they land, and, when `wall` is close behind him, a splatter on it.
   * `amount` 0..1: a shotgun pellet sprays less than a pistol round.
   */
  blood(at: THREE.Vector3, dir: THREE.Vector3, wall: { point: THREE.Vector3; normal: THREE.Vector3 } | null, amount = 1): void {
    const mat = new THREE.MeshBasicMaterial({ color: 0x7a0d0d, transparent: true, opacity: 0.85, depthWrite: false });
    const mist = new THREE.Mesh(this.mistGeo, mat);
    mist.position.copy(at);
    this.add(mist, mat, 0.22, 9);

    const n = Math.round(6 + 12 * amount);
    for (let i = 0; i < n && this.drops.length < MAX_DROPS; i++) {
      const out = i < n * 0.8; // most go out the back, along the bullet
      const speed = (out ? 3 : 1.5) + Math.random() * 3;
      const vel = new THREE.Vector3()
        .copy(dir)
        .multiplyScalar(out ? 1 : -0.6)
        .add(tmpN.set(Math.random() - 0.5, Math.random() * 0.9 - 0.2, Math.random() - 0.5).multiplyScalar(0.9))
        .normalize()
        .multiplyScalar(speed);
      const mesh = new THREE.Mesh(this.dropGeo, this.dropMat);
      mesh.position.copy(at);
      mesh.scale.setScalar(0.6 + Math.random() * 1.2);
      this.scene.add(mesh);
      this.drops.push({ mesh, vel, life: 1.5 });
    }
    if (wall && Math.random() < 0.35 + 0.5 * amount) {
      this.decal(wall.point, wall.normal, 0.45 + Math.random() * 0.5 * (0.5 + amount), 0);
    }
  }

  /** Blood spreading on the street under a man who went down. */
  bloodPool(at: THREE.Vector3): void {
    this.decal(tmpN.set(at.x + (Math.random() - 0.5) * 0.3, 0, at.z + (Math.random() - 0.5) * 0.3), UP, 0.35, 0.5);
  }

  private decal(at: THREE.Vector3, normal: THREE.Vector3, size: number, grow: number): void {
    const material = new THREE.MeshBasicMaterial({
      color: BLOOD,
      map: this.splatTextures[Math.floor(Math.random() * this.splatTextures.length)],
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2 - this.decals.length * 0.01, // later splats over earlier ones
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(this.decalGeo, material);
    mesh.position.copy(at).addScaledVector(normal, 0.012);
    mesh.lookAt(tmpN.copy(mesh.position).add(normal));
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(size);
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    this.decals.push({ mesh, material, size, grow, age: 0 });
    while (this.decals.length > MAX_DECALS) {
      const old = this.decals.shift() as Decal;
      this.scene.remove(old.mesh);
      old.material.dispose();
    }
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
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      d.vel.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      const landed = d.mesh.position.y <= 0.01;
      if (landed || d.life <= 0) {
        // A spot where it lands (not every drop: the street would be painted).
        if (landed && Math.random() < 0.3) this.decal(tmpN.set(d.mesh.position.x, 0, d.mesh.position.z), UP, 0.06 + Math.random() * 0.12, 0);
        this.scene.remove(d.mesh);
        this.drops.splice(i, 1);
      }
    }
    for (const dc of this.decals) {
      if (!dc.grow) continue;
      dc.age += dt;
      // A pool spreads fast at first, then slows, to about three times its first size.
      const s = dc.size * (1 + 2.2 * (1 - Math.exp(-dc.age * dc.grow)));
      dc.mesh.scale.setScalar(s);
      if (dc.age > 12) dc.grow = 0;
    }
  }

  clear(): void {
    for (let i = this.items.length - 1; i >= 0; i--) this.removeAt(i);
    for (const d of this.drops) this.scene.remove(d.mesh);
    this.drops.length = 0;
    for (const dc of this.decals) {
      this.scene.remove(dc.mesh);
      dc.material.dispose();
    }
    this.decals.length = 0;
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.flashLight, this.flashMesh);
    this.sparkGeo.dispose();
    this.flashGeo.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.mistGeo.dispose();
    this.decalGeo.dispose();
    this.splatTextures.forEach((t) => t.dispose());
    this.flashMat.dispose();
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
 * A blood splat drawn once on a canvas: a ragged blob, a few drops around it, and streaks thrown out one way.
 * White on transparent; the material tints it. `seed` gives each of the four its own shape.
 */
function makeSplat(seed: number): THREE.Texture {
  let s = seed * 9301 + 49297;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const size = 128;
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (!canvas) return new THREE.Texture();
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return new THREE.Texture();
  g.fillStyle = '#fff';
  const c = size / 2;
  // The blob: a wobbly circle.
  g.beginPath();
  const r0 = size * (0.16 + rand() * 0.06);
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = r0 * (0.75 + rand() * 0.5);
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  // Streaks thrown out mostly one way, each ending in a drop.
  const main = rand() * Math.PI * 2;
  for (let i = 0; i < 7; i++) {
    const a = main + (rand() - 0.5) * 1.6;
    const len = r0 + rand() * size * 0.3;
    const w = 1.5 + rand() * 4;
    g.lineWidth = w;
    g.strokeStyle = '#fff';
    g.beginPath();
    g.moveTo(c, c);
    g.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
    g.stroke();
    g.beginPath();
    g.arc(c + Math.cos(a) * len, c + Math.sin(a) * len, w * (0.8 + rand()), 0, Math.PI * 2);
    g.fill();
  }
  // Loose drops all round.
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2;
    const d = r0 * 1.2 + rand() * size * 0.3;
    g.beginPath();
    g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 0.8 + rand() * 2.6, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
