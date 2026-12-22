import * as THREE from 'three';

/** The moon's shadow (spec 0035 #3): a 2048² map ±45 m round the view, following it in whole texels. */
export const MOON = { map: 2048, half: 45, distance: 156, ahead: 15 } as const;
/** The layer of what only the moon's shadow map sees: the still casters of each cell as one mesh (static-batch.ts). */
export const MOON_CASTERS = 8;
/** Where the moon is, seen from the street. */
export const MOON_DIR = new THREE.Vector3(-60, 120, -80).normalize();

/** The moon's shadow camera's basis (it looks along -MOON_DIR, up +y), for snapping its centre to whole texels. */
const moonX = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), MOON_DIR).normalize();
const moonY = new THREE.Vector3().crossVectors(MOON_DIR, moonX).normalize();

/** `centre`, moved to the nearest whole texel of a shadow map `texel` m wide in the moon's view (no shimmer). */
export function snapToTexel(centre: THREE.Vector3, texel: number, out = new THREE.Vector3()): THREE.Vector3 {
  const u = Math.round(centre.dot(moonX) / texel) * texel;
  const v = Math.round(centre.dot(moonY) / texel) * texel;
  const w = centre.dot(MOON_DIR);
  return out.set(0, 0, 0).addScaledVector(moonX, u).addScaledVector(moonY, v).addScaledVector(MOON_DIR, w);
}
