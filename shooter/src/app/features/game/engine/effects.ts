import * as THREE from 'three';

interface Transient {
  object: THREE.Object3D;
  material: THREE.Material & { opacity: number };
  life: number;
  maxLife: number;
  grow: number;
}

/** Short-lived visual effects: tracers, impact sparks, muzzle flash. */
export class Effects {
  private readonly items: Transient[] = [];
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

  muzzleFlash(at: THREE.Vector3): void {
    this.flashTimer = 0.05;
    this.flashLight.position.copy(at);
    this.flashLight.intensity = 6;
    this.flashMesh.position.copy(at);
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

  clear(): void {
    for (let i = this.items.length - 1; i >= 0; i--) this.removeAt(i);
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.flashLight, this.flashMesh);
    this.sparkGeo.dispose();
    this.flashGeo.dispose();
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
