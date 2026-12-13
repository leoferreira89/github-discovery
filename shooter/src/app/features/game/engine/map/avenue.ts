import * as THREE from 'three';
import { AVENUE, AVENUE_FENCES, CURB, FENCE_HEIGHT, FRONT, SIDE_STREET } from './layout';
import { place, ResourceBag } from './kit';

/** Plane lying on the ground whose UVs repeat every `tile` metres. */
function groundPlane(w: number, d: number, tile: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
  g.rotateX(-Math.PI / 2);
  return g;
}

/**
 * The avenue across Delancey's west end (spec 0018): its road with a broken centre line, curbs and sidewalks, the
 * ground south of the street, the bridge over the river with its parapets and lamps, and the fences at the bank.
 */
export function buildAvenue(
  group: THREE.Group,
  bag: ResourceBag,
  m: { asphalt: THREE.Material; walk: THREE.Material; chainLink: THREE.Texture; sidewalkY: number },
): void {
  const A = AVENUE;
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const curbMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x5d5a55, roughness: 0.8 }));
  const paint = bag.track(new THREE.MeshStandardMaterial({ color: 0xbdb8a6, roughness: 0.7 }));
  const metal = bag.track(new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.55, metalness: 0.7 }));
  const stone = bag.track(new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.95 }));

  // Ground south of the street, under the avenue and its blocks (the street's own ground stops at z 40).
  const southLen = A.southZ - 38;
  place(group, bag.track(groundPlane(70, southLen, 8)), m.asphalt, A.x + 5, 0, 38 + southLen / 2, { shadow: false });

  // The road, from the bank to the far south; Delancey's own road meets it at x = A.x + A.half.
  const roadLen = A.southZ - A.bankZ;
  place(group, bag.track(groundPlane(A.half * 2, roadLen, 8)), m.asphalt, A.x, 0.004, A.bankZ + roadLen / 2, { shadow: false });

  // Broken centre line, 3 m dashes every 6 m (not across the junction).
  const dashes: number[] = [];
  for (let z = A.northZ + 2; z < A.southZ; z += 6) if (Math.abs(z) > CURB + 2) dashes.push(z);
  const dashMesh = new THREE.InstancedMesh(unit, paint, dashes.length);
  const mx = new THREE.Matrix4();
  dashes.forEach((z, i) => dashMesh.setMatrixAt(i, mx.compose(new THREE.Vector3(A.x, 0.012, z), new THREE.Quaternion(), new THREE.Vector3(0.14, 0.01, 3))));
  dashMesh.receiveShadow = true;
  group.add(dashMesh);

  // Curbs and sidewalks either side; the near (east) side breaks for Delancey.
  const walkY = m.sidewalkY;
  const strip = (side: -1 | 1, z0: number, z1: number) => {
    const len = z1 - z0;
    const cz = (z0 + z1) / 2;
    place(group, unit, curbMat, A.x + side * (A.half + 0.15), walkY / 2, cz, { sx: 0.3, sy: walkY + 0.02, sz: len, shadow: false });
    place(group, bag.track(groundPlane(A.walk - 0.3, len, 3)), m.walk, A.x + side * (A.half + 0.3 + (A.walk - 0.3) / 2), walkY, cz, { shadow: false });
  };
  strip(-1, A.bankZ, A.southZ);
  strip(1, A.bankZ, -CURB);
  strip(1, CURB, A.southZ);
  // Delancey's sidewalks reach the corner.
  for (const s of [-1, 1]) {
    place(group, bag.track(groundPlane(A.walk - 0.3, FRONT - CURB, 3)), m.walk, A.x + A.half + 0.3 + (A.walk - 0.3) / 2, walkY, s * (CURB + (FRONT - CURB) / 2), { shadow: false });
  }

  // The bridge: a stone deck over the river, its road level with the street, parapets and lamp posts.
  const bridgeLen = A.bankZ - A.northZ;
  const bz = (A.bankZ + A.northZ) / 2;
  const deckW = (A.half + 2) * 2;
  place(group, unit, stone, A.x, -0.7, bz, { sx: deckW, sy: 1.4, sz: bridgeLen, shadow: false });
  place(group, bag.track(groundPlane(A.half * 2, bridgeLen, 8)), m.asphalt, A.x, 0.004, bz, { shadow: false });
  const lampHead = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc27a, emissiveIntensity: 2.4 }));
  for (const s of [-1, 1]) {
    const px = A.x + s * (deckW / 2 - 0.3);
    place(group, unit, stone, px, 0.5, bz, { sx: 0.6, sy: 1, sz: bridgeLen });
    for (let z = A.bankZ - 8; z > A.northZ; z -= 18) {
      place(group, unit, metal, px, 2.3, z, { sx: 0.12, sy: 3.6, sz: 0.12 });
      place(group, unit, lampHead, px - s * 0.25, 4.05, z, { sx: 0.35, sy: 0.25, sz: 0.35, shadow: false });
    }
  }

  // Chain-link fences from the bank to the first building on each side.
  for (const f of AVENUE_FENCES) {
    const len = f.z1 - f.z0;
    const map = bag.track(m.chainLink.clone());
    map.repeat.set(len / 0.5, FENCE_HEIGHT / 0.5);
    map.needsUpdate = true;
    const mat = bag.track(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }));
    const cz = (f.z0 + f.z1) / 2;
    place(group, bag.track(new THREE.PlaneGeometry(len, FENCE_HEIGHT)), mat, f.x, FENCE_HEIGHT / 2, cz, { ry: Math.PI / 2, receive: false });
    place(group, unit, metal, f.x, FENCE_HEIGHT, cz, { sx: 0.06, sy: 0.06, sz: len });
    const posts = Math.max(2, Math.round(len / 1.5) + 1);
    for (let i = 0; i < posts; i++) place(group, unit, metal, f.x, FENCE_HEIGHT / 2, f.z0 + (len * i) / (posts - 1), { sx: 0.09, sy: FENCE_HEIGHT, sz: 0.09 });
  }
}

/**
 * The side street off Delancey's south side, before the yard fence (spec 0019): its road from Delancey's curb out to
 * the fog, a broken centre line, curbs and sidewalks, and the ground under its blocks.
 */
export function buildSideStreet(group: THREE.Group, bag: ResourceBag, m: { asphalt: THREE.Material; walk: THREE.Material; sidewalkY: number }): void {
  const S = SIDE_STREET;
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const curbMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x5d5a55, roughness: 0.8 }));
  const paint = bag.track(new THREE.MeshStandardMaterial({ color: 0xbdb8a6, roughness: 0.7 }));
  // Ground south of the street (the street's own ground stops at z 40).
  const groundLen = S.southZ - 38;
  place(group, bag.track(groundPlane(70, groundLen, 8)), m.asphalt, S.x, 0, 38 + groundLen / 2, { shadow: false });
  const len = S.southZ - CURB;
  const cz = CURB + len / 2;
  place(group, bag.track(groundPlane(S.half * 2, len, 8)), m.asphalt, S.x, 0.004, cz, { shadow: false });
  const dashes: number[] = [];
  for (let z = FRONT + 3; z < S.southZ; z += 6) dashes.push(z);
  const dashMesh = new THREE.InstancedMesh(unit, paint, dashes.length);
  const mx = new THREE.Matrix4();
  dashes.forEach((z, i) => dashMesh.setMatrixAt(i, mx.compose(new THREE.Vector3(S.x, 0.012, z), new THREE.Quaternion(), new THREE.Vector3(0.14, 0.01, 3))));
  dashMesh.receiveShadow = true;
  group.add(dashMesh);
  for (const side of [-1, 1]) {
    place(group, unit, curbMat, S.x + side * (S.half + 0.15), m.sidewalkY / 2, cz, { sx: 0.3, sy: m.sidewalkY + 0.02, sz: len, shadow: false });
    place(group, bag.track(groundPlane(S.walk - 0.3, len, 3)), m.walk, S.x + side * (S.half + 0.3 + (S.walk - 0.3) / 2), m.sidewalkY, cz, { shadow: false });
  }
}
