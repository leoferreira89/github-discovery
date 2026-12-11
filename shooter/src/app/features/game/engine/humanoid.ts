import * as THREE from 'three';

export interface Humanoid {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  /** Optional part (e.g. a coat skirt) that sways with the stride. */
  sway?: THREE.Object3D;
  /** Muzzle (only when built with a gun). */
  muzzle?: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
  /** Meshes to raycast against for hits. */
  hitMeshes: THREE.Mesh[];
  dispose(): void;
}

export interface HumanoidOptions {
  color: number;
  height: number;
  visorColor?: number;
  withGun?: boolean;
}

/**
 * Primitive-built character facing -Z. Feet at y = 0.
 * Proportions scale with `height`.
 */
export function buildHumanoid({ color, height, visorColor = 0x222831, withGun = false }: HumanoidOptions): Humanoid {
  const s = height / 1.8;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.7, transparent: true });
  const visorMat = new THREE.MeshStandardMaterial({ color: visorColor, roughness: 0.2, metalness: 0.3, emissive: visorColor, emissiveIntensity: 0.6, transparent: true });
  const materials = [bodyMat, darkMat, visorMat];
  const geos: THREE.BufferGeometry[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, hit = true): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (hit) hitMeshes.push(m);
    return m;
  };

  const torso = mesh(new THREE.CapsuleGeometry(0.3 * s, 0.5 * s, 4, 10), bodyMat);
  torso.position.y = 1.15 * s;
  const head = mesh(new THREE.SphereGeometry(0.22 * s, 14, 10), bodyMat);
  head.position.y = 1.62 * s;
  const visor = mesh(new THREE.BoxGeometry(0.3 * s, 0.09 * s, 0.1 * s), visorMat, false);
  visor.position.set(0, 1.64 * s, -0.19 * s);
  body.add(torso, head, visor);

  const makeLeg = (x: number): THREE.Object3D => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.78 * s, 0);
    const leg = mesh(new THREE.CapsuleGeometry(0.11 * s, 0.5 * s, 4, 8), darkMat);
    leg.position.y = -0.38 * s;
    hip.add(leg);
    root.add(hip);
    return hip;
  };
  const leftLeg = makeLeg(-0.15 * s);
  const rightLeg = makeLeg(0.15 * s);

  let muzzle: THREE.Object3D | undefined;
  if (withGun) {
    const gun = new THREE.Group();
    gun.position.set(0.32 * s, 1.2 * s, -0.25 * s);
    const barrel = mesh(new THREE.BoxGeometry(0.1, 0.14, 0.8), darkMat, false);
    barrel.position.z = -0.25;
    const mag = mesh(new THREE.BoxGeometry(0.07, 0.2, 0.1), darkMat, false);
    mag.position.set(0, -0.14, -0.2);
    gun.add(barrel, mag);
    muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.68);
    gun.add(muzzle);
    body.add(gun);
  } else {
    const armGeo = new THREE.CapsuleGeometry(0.09 * s, 0.45 * s, 4, 8);
    for (const x of [-0.4, 0.4]) {
      const arm = mesh(armGeo.clone(), bodyMat);
      arm.position.set(x * s, 1.2 * s, -0.15 * s);
      arm.rotation.x = Math.PI / 2.4;
      body.add(arm);
    }
    armGeo.dispose();
  }

  return {
    root,
    body,
    leftLeg,
    rightLeg,
    muzzle,
    materials,
    hitMeshes,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/** Swings legs based on a phase that advances with distance travelled. */
export function animateLegs(h: Humanoid, phase: number, amount: number): void {
  const swing = Math.sin(phase) * 0.7 * amount;
  h.leftLeg.rotation.x = swing;
  h.rightLeg.rotation.x = -swing;
  if (h.sway) {
    h.sway.rotation.x = Math.abs(Math.sin(phase)) * 0.08 * amount;
    h.sway.rotation.z = Math.sin(phase) * 0.03 * amount;
  }
}
