import * as THREE from 'three';
import { Humanoid } from './humanoid';

/**
 * Thomas — the player character (see docs/specs/0002-player-character-thomas.md).
 * A slim noir detective in a rust-brown leather trench coat, built from primitives.
 * Feet at y = 0, faces −Z, ~1.85 m tall.
 */

const PALETTE = {
  coat: 0x7a3d22,
  coatDark: 0x5c2b16,
  belt: 0x5a2a14,
  buckle: 0xb08a4a,
  shirt: 0xe9e4da,
  tie: 0x2a1a1c,
  trousers: 0x3e2a30,
  shoes: 0x4a2414,
  skin: 0xd6a17f,
  hair: 0x2b1a12,
  eyes: 0x1a1410,
  gunMetal: 0x23262b,
  gunWood: 0x6e4223,
} as const;

/** Lathe profile helper: points are [radius, y]. */
function lathe(points: readonly (readonly [number, number])[], segments = 24, phiStart = 0, phiLength = Math.PI * 2): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
    phiStart,
    phiLength,
  );
}

export function buildThomas(): Humanoid {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const geos: THREE.BufferGeometry[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const std = (color: number, roughness: number, metalness = 0, side: THREE.Side = THREE.FrontSide) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, side });

  const mat = {
    coat: std(PALETTE.coat, 0.42, 0.08, THREE.DoubleSide),
    coatDark: std(PALETTE.coatDark, 0.5, 0.05, THREE.DoubleSide),
    belt: std(PALETTE.belt, 0.5),
    buckle: std(PALETTE.buckle, 0.3, 0.8),
    shirt: std(PALETTE.shirt, 0.8, 0, THREE.DoubleSide),
    tie: std(PALETTE.tie, 0.7, 0, THREE.DoubleSide),
    trousers: std(PALETTE.trousers, 0.85),
    shoes: std(PALETTE.shoes, 0.3, 0.1),
    skin: std(PALETTE.skin, 0.75),
    hair: std(PALETTE.hair, 0.65),
    eyes: std(PALETTE.eyes, 0.4),
    gunMetal: std(PALETTE.gunMetal, 0.4, 0.7),
    gunWood: std(PALETTE.gunWood, 0.6),
  };
  const materials = Object.values(mat);

  const add = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    opts: { rot?: [number, number, number]; scale?: [number, number, number]; hit?: boolean; shadow?: boolean } = {},
  ): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, material);
    m.position.set(...pos);
    if (opts.rot) m.rotation.set(...opts.rot);
    if (opts.scale) m.scale.set(...opts.scale);
    m.castShadow = opts.shadow ?? true;
    if (opts.hit ?? true) hitMeshes.push(m);
    parent.add(m);
    return m;
  };

  /** Cylinder spanning two points (used for limbs). */
  const segment = (parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, material: THREE.Material): THREE.Mesh => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const m = add(parent, new THREE.CapsuleGeometry(r, len, 4, 10), material, [0, 0, 0]);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  };

  // ---------------------------------------------------------------- legs (hip pivots)
  const makeLeg = (x: number): THREE.Object3D => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.92, 0);
    add(hip, new THREE.CylinderGeometry(0.068, 0.078, 0.8, 12), mat.trousers, [0, -0.42, 0]);
    add(hip, new THREE.CylinderGeometry(0.082, 0.082, 0.06, 12), mat.trousers, [0, -0.8, 0]); // turn-up cuff
    // Shoe: rounded toe + heel block.
    add(hip, new THREE.BoxGeometry(0.1, 0.08, 0.2), mat.shoes, [0, -0.88, -0.04]);
    add(hip, new THREE.SphereGeometry(0.055, 12, 8), mat.shoes, [0, -0.885, -0.14], { scale: [1, 0.7, 1.3] });
    root.add(hip);
    return hip;
  };
  const leftLeg = makeLeg(-0.1);
  const rightLeg = makeLeg(0.1);

  // ---------------------------------------------------------------- coat
  const COAT_Z = 0.78; // flatten front-to-back
  // Torso: waist → chest → shoulders → neck.
  add(body, lathe([[0.15, 0.97], [0.17, 1.1], [0.2, 1.3], [0.22, 1.42], [0.17, 1.5], [0.08, 1.54], [0.0, 1.545]]), mat.coat, [0, 0, 0], {
    scale: [1, 1, COAT_Z],
  });

  // Skirt: flares from waist to just below the knee, open at the front (−Z, phi = π).
  const skirt = new THREE.Group();
  skirt.position.y = 0.98;
  const gap = 0.32;
  add(
    skirt,
    lathe([[0.16, 0], [0.19, -0.15], [0.24, -0.35], [0.29, -0.55], [0.31, -0.6]], 26, Math.PI + gap, Math.PI * 2 - gap * 2),
    mat.coat,
    [0, 0, 0],
    { scale: [1, 1, COAT_Z + 0.06] },
  );
  // Hem overlap flaps on the front edges.
  for (const side of [-1, 1]) {
    add(skirt, new THREE.BoxGeometry(0.03, 0.6, 0.01), mat.coatDark, [side * 0.075, -0.3, -0.175], { rot: [0.12, 0, side * -0.12] });
  }
  // Back vent seam + belt strap hanging at the right hip.
  add(skirt, new THREE.BoxGeometry(0.012, 0.42, 0.01), mat.coatDark, [0, -0.38, 0.215], { rot: [-0.08, 0, 0], hit: false });
  add(skirt, new THREE.BoxGeometry(0.04, 0.34, 0.012), mat.belt, [0.2, -0.17, 0.02], { rot: [0, 0, 0.12] });
  body.add(skirt);

  // Belt with buckle.
  add(body, new THREE.TorusGeometry(0.162, 0.02, 6, 28), mat.belt, [0, 0.98, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, COAT_Z + 0.02, 1] });
  add(body, new THREE.BoxGeometry(0.06, 0.05, 0.015), mat.buckle, [0, 0.98, -0.133], { hit: false });

  // Shirt V, tie, lapels and raised collar on the front of the chest (front surface ≈ z −0.16).
  const shirtShape = new THREE.Shape();
  shirtShape.moveTo(-0.09, 0);
  shirtShape.lineTo(0.09, 0);
  shirtShape.lineTo(0, -0.24);
  shirtShape.closePath();
  add(body, new THREE.ShapeGeometry(shirtShape), mat.shirt, [0, 1.52, -0.158], { rot: [-0.12, 0, 0], hit: false, shadow: false });
  add(body, new THREE.BoxGeometry(0.032, 0.2, 0.012), mat.tie, [0, 1.41, -0.166], { rot: [-0.1, 0, 0], hit: false });
  for (const side of [-1, 1]) {
    add(body, new THREE.BoxGeometry(0.06, 0.2, 0.018), mat.coatDark, [side * 0.085, 1.43, -0.168], {
      rot: [-0.12, 0, side * 0.42],
      hit: false,
    });
  }
  add(body, new THREE.CylinderGeometry(0.085, 0.12, 0.1, 18, 1, true, Math.PI * 0.25, Math.PI * 1.5), mat.coat, [0, 1.56, 0.005], {
    rot: [0, Math.PI, 0],
    scale: [1, 1, 0.95],
  });

  // ---------------------------------------------------------------- head
  const head = new THREE.Group();
  head.position.set(0, 1.62, -0.01);
  body.add(head);
  add(head, new THREE.CylinderGeometry(0.048, 0.055, 0.1, 12), mat.skin, [0, -0.02, 0]); // neck
  add(head, new THREE.SphereGeometry(0.105, 20, 16), mat.skin, [0, 0.11, 0], { scale: [0.9, 1.15, 1] }); // skull
  add(head, new THREE.SphereGeometry(0.06, 14, 10), mat.skin, [0, 0.035, -0.035], { scale: [1.15, 0.9, 1.1] }); // strong jaw
  add(head, new THREE.BoxGeometry(0.022, 0.045, 0.03), mat.skin, [0, 0.1, -0.105], { rot: [0.25, 0, 0], hit: false }); // nose
  for (const side of [-1, 1]) {
    add(head, new THREE.SphereGeometry(0.022, 8, 6), mat.skin, [side * 0.094, 0.1, 0.005], { scale: [0.5, 1, 0.8], hit: false }); // ears
    add(head, new THREE.SphereGeometry(0.011, 8, 6), mat.eyes, [side * 0.036, 0.128, -0.099], { hit: false }); // eyes
    add(head, new THREE.BoxGeometry(0.035, 0.008, 0.012), mat.hair, [side * 0.037, 0.15, -0.1], {
      rot: [0, 0, side * -0.18],
      hit: false,
    }); // brows
  }
  add(head, new THREE.BoxGeometry(0.06, 0.012, 0.016), mat.hair, [0, 0.067, -0.1], { hit: false }); // moustache
  add(head, new THREE.BoxGeometry(0.024, 0.028, 0.014), mat.hair, [0, 0.022, -0.088], { hit: false }); // goatee

  // Hair: cap tilted back so it covers the crown and nape, swept volume on top, a loose forelock.
  add(head, new THREE.SphereGeometry(0.112, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.hair, [0, 0.135, 0.012], {
    rot: [0.8, 0, 0],
    scale: [0.95, 1.12, 1.06],
  });
  add(head, new THREE.SphereGeometry(0.08, 14, 10), mat.hair, [0, 0.2, 0.01], { scale: [1.05, 0.55, 1.35] }); // swept-back volume
  add(head, new THREE.SphereGeometry(0.06, 12, 8), mat.hair, [0, 0.13, 0.075], { scale: [1.45, 1.1, 0.8] }); // back of the head
  add(head, new THREE.SphereGeometry(0.05, 12, 8), mat.hair, [0.015, 0.205, -0.055], { rot: [0.35, 0, -0.25], scale: [1.4, 0.5, 0.9], hit: false }); // swept front wave
  add(head, new THREE.SphereGeometry(0.022, 8, 6), mat.hair, [0.045, 0.172, -0.092], { rot: [0.2, 0, -0.6], scale: [0.5, 1.3, 0.5], hit: false }); // loose forelock

  // ---------------------------------------------------------------- gun (compact SMG, period look)
  const gun = new THREE.Group();
  gun.position.set(0.1, 1.24, -0.22);
  body.add(gun);
  add(gun, new THREE.BoxGeometry(0.06, 0.08, 0.3), mat.gunMetal, [0, 0, -0.05], { hit: false }); // receiver
  add(gun, new THREE.CylinderGeometry(0.016, 0.016, 0.3, 10), mat.gunMetal, [0, 0.01, -0.33], { rot: [Math.PI / 2, 0, 0], hit: false }); // barrel
  add(gun, new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12), mat.gunMetal, [0, 0.01, -0.27], { rot: [Math.PI / 2, 0, 0], hit: false }); // finned shroud
  add(gun, new THREE.BoxGeometry(0.045, 0.09, 0.24), mat.gunWood, [0, -0.025, 0.2], { rot: [0.12, 0, 0], hit: false }); // stock
  add(gun, new THREE.BoxGeometry(0.038, 0.1, 0.045), mat.gunWood, [0, -0.085, 0.06], { rot: [-0.3, 0, 0], hit: false }); // pistol grip
  add(gun, new THREE.BoxGeometry(0.036, 0.085, 0.04), mat.gunWood, [0, -0.07, -0.2], { rot: [0.15, 0, 0], hit: false }); // fore grip
  add(gun, new THREE.BoxGeometry(0.035, 0.14, 0.05), mat.gunMetal, [0, -0.1, -0.08], { hit: false }); // magazine
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.01, -0.5);
  gun.add(muzzle);

  // ---------------------------------------------------------------- arms (posed on the gun)
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const arm = (shoulder: THREE.Vector3, elbow: THREE.Vector3, hand: THREE.Vector3): void => {
    add(body, new THREE.SphereGeometry(0.07, 12, 10), mat.coat, shoulder.toArray() as [number, number, number]); // shoulder cap
    segment(body, shoulder, elbow, 0.058, mat.coat);
    segment(body, elbow, hand, 0.05, mat.coat);
    const cuffPos = hand.clone().lerp(elbow, 0.12);
    add(body, new THREE.SphereGeometry(0.035, 8, 6), mat.shirt, cuffPos.toArray() as [number, number, number], { hit: false });
    add(body, new THREE.SphereGeometry(0.04, 10, 8), mat.skin, hand.toArray() as [number, number, number], { scale: [0.8, 1, 1.1] });
  };
  arm(v(0.2, 1.42, 0), v(0.27, 1.17, 0.02), v(0.1, 1.16, -0.17)); // right hand on the grip
  arm(v(-0.2, 1.42, 0), v(-0.19, 1.16, -0.2), v(0.08, 1.17, -0.42)); // left hand on the fore grip

  return {
    root,
    body,
    leftLeg,
    rightLeg,
    muzzle,
    sway: skirt,
    materials,
    hitMeshes,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
