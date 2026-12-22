import * as THREE from 'three';
import type { Aabb } from './collision';
import { followPerson, forgetPerson, NO_LIGHT, type PersonLight } from './map/probes';

/**
 * How the people are shaded (spec 0056 C1–C4), on their own MeshStandardMaterials: a patch to the shader, no new
 * material kind, no new program (every character's material takes the same patch and shares one program). Nothing
 * here touches a rig, a bone, a mesh or a clip.
 *
 * - Skin (C1): where the albedo is skin (a colour mask: warm, mid-saturated and bright; the Hunyuan paint has no vertex
 *   groups), the lamps wrap round the face with a warm terminator (a stand-in for light under the skin), the skin is a
 *   touch less matt, and close up it carries fine pores (a bump from noise, faded out before it can shimmer).
 * - Cloth (C2): everything else that isn't metal gets a cheap sheen at the rim, lit by the same lights (no Physical
 *   material: that would be a program of its own and a compile at warm-up).
 * - Wet (C3): while it rains and he is out in it, coats and hat brims go darker and glossier (the tops most), slowly,
 *   and dry slowly once he's under a roof. The faces only gloss a little.
 * - Eyes (C4): a small feature inside the skin (the eyes, the lips) is glossy, so a lamp leaves a glint in it.
 *
 * - Where he stands (L5): the lamps the pool isn't showing, and what the ground gives back, as nine numbers a person
 *   (map/probes.ts); and a little less of the sky's light between walls and under roofs.
 *
 * Low: no pores and no glints (the wrap, sheen and wet stay: they're a few multiplies).
 */

/** A character's wetness, 0..1: shared by its materials (a uniform). */
export interface Wetness {
  value: number;
  /** What falls on him where he stands (L5), for whoever has a place of his own. */
  light?: PersonLight;
}

/** Seconds to soak through in a downpour; to dry out under a roof. */
const SOAK_S = 25;
const DRY_S = 90;

/** The pores and the eye glints (High). */
let detail = true;
/** The whole look (off only to compare, from the console). */
let enabled = true;
/** Every dressed material, to recompile when the detail changes. */
const dressed = new Set<THREE.MeshStandardMaterial>();
/** Characters with a place of their own (Thomas, the Eye's men): each is wet as where he stands. */
const placed: { at: THREE.Object3D; wet: Wetness; exposed: boolean }[] = [];
/** The street's people, the rooms' and the story's figures share their materials, so they share this. */
const street: Wetness = { value: 0 };
/** People who never go out in it (the diner's). */
const dry: Wetness = { value: 0 };
/** How wet the night is out of doors (the street's people take it while the view is outside). */
let outside = 0;
let turn = 0;
const at = new THREE.Vector3();

const PARS = /* glsl */ `
uniform float charWet;
uniform vec3 charSh[ 9 ];
uniform float charSky;
float charSkinG;
float charClothG;
vec3 charSheenG;

float charHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float charNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( charHash( i ), charHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( charHash( i + vec2( 0.0, 1.0 ) ), charHash( i + 1.0 ), f.x ), f.y );
}
// Skin, from the albedo (linear in, judged as it looks on screen).
float charSkinOf( vec3 lin ) {
  vec3 c = pow( max( lin, vec3( 0.0 ) ), vec3( 0.4545 ) );
  float mx = max( c.r, max( c.g, c.b ) );
  float d = mx - min( c.r, min( c.g, c.b ) ) + 1e-5;
  float hue = ( c.g - c.b ) / d * 60.0;
  float sat = d / ( mx + 1e-5 );
  return smoothstep( -0.02, 0.02, c.r - c.g ) * smoothstep( -0.02, 0.02, c.r - c.b )
    * smoothstep( 2.0, 10.0, hue ) * ( 1.0 - smoothstep( 28.0, 36.0, hue ) )
    * smoothstep( 0.15, 0.25, sat ) * ( 1.0 - smoothstep( 0.6, 0.75, sat ) )
    * smoothstep( 0.42, 0.55, mx );
}
// three's perturbNormalArb (bumpmap_pars_fragment), under our own name: it only exists there with a bump map.
vec3 charBump( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir ) {
  vec3 vSigmaX = normalize( dFdx( surf_pos ) );
  vec3 vSigmaY = normalize( dFdy( surf_pos ) );
  vec3 R1 = cross( vSigmaY, surf_norm );
  vec3 R2 = cross( surf_norm, vSigmaX );
  float fDet = dot( vSigmaX, R1 ) * faceDir;
  vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
  return normalize( abs( fDet ) * surf_norm - vGrad );
}
`;

/** After the albedo: the masks. */
const MASKS = /* glsl */ `
#include <map_fragment>
charSkinG = charSkinOf( diffuseColor.rgb );
charClothG = ( 1.0 - charSkinG ) * ( 1.0 - metalness );
// Wool takes its sheen in its own colour, lifted toward white.
charSheenG = mix( vec3( 0.5 ), diffuseColor.rgb * 2.0, 0.5 ) * 0.22 * charClothG;
`;

/** After the normal: pores, glints, rain. Here, not earlier, because the rain wants the normal (tops get wettest). */
const SURFACE = /* glsl */ `
#include <normal_fragment_maps>
{
  #if defined( USE_MAP ) && defined( CHAR_DETAIL )
    // Pores: noise at about a millimetre and a half, its slope as a bump; gone where a cell is under two pixels.
    vec2 pUv = vMapUv * 700.0;
    float ph = charNoise( pUv ) + 0.5 * charNoise( pUv * 2.3 );
    float pFade = charSkinG * ( 1.0 - smoothstep( 0.25, 0.5, max( fwidth( pUv ).x, fwidth( pUv ).y ) ) );
    normal = charBump( - vViewPosition, normal, vec2( dFdx( ph ), dFdy( ph ) ) * 0.35 * pFade, faceDirection );
    // Glints: a small feature (darker or lighter) with skin all round it is an eye or the lips: glossy.
    if ( charSkinG < 0.5 && length( vViewPosition ) < 8.0 ) {
      float s = 0.0;
      s += charSkinOf( textureLod( map, vMapUv + vec2( 0.004, 0.0 ), 0.0 ).rgb );
      s += charSkinOf( textureLod( map, vMapUv - vec2( 0.004, 0.0 ), 0.0 ).rgb );
      s += charSkinOf( textureLod( map, vMapUv + vec2( 0.0, 0.004 ), 0.0 ).rgb );
      s += charSkinOf( textureLod( map, vMapUv - vec2( 0.0, 0.004 ), 0.0 ).rgb );
      float eye = smoothstep( 2.5, 3.5, s );
      roughnessFactor = mix( roughnessFactor, 0.12, eye );
      charClothG *= 1.0 - eye;
      charSheenG *= 1.0 - eye;
    }
  #endif
  // Skin a touch less matt than the paint says.
  roughnessFactor = mix( roughnessFactor, 0.55, charSkinG * 0.5 );
  // Rain: on the tops most (hat crown and brim, shoulders), cloth darkens as it soaks, everything glosses.
  float up = saturate( dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) );
  float wet = charWet * ( 0.55 + 0.45 * up );
  diffuseColor.rgb *= 1.0 - 0.45 * wet * charClothG;
  roughnessFactor = mix( roughnessFactor, mix( 0.32, 0.42, charSkinG ), wet * ( 0.75 - 0.4 * charSkinG ) );
  charSheenG *= 1.0 - 0.7 * wet;
}
`;

/** In each direct light: the skin's wrap (red reaches furthest round), the cloth's sheen at the rim. */
const DIRECT_FROM = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const DIRECT_TO = /* glsl */ `
  float charNL = dot( geometryNormal, directLight.direction );
  vec3 charW = charSkinG * vec3( 0.18, 0.11, 0.08 );
  vec3 charIrr = saturate( ( vec3( charNL ) + charW ) / ( 1.0 + charW ) ) * directLight.color;
  reflectedLight.directDiffuse += charIrr * diffuseBRDF * ( 1.0 - F );
  float charNV = saturate( dot( geometryNormal, geometryViewDir ) );
  float charRim = 1.0 - charNV;
  reflectedLight.directSpecular += charSheenG * directLight.color * saturate( ( charNL + 0.4 ) / 1.4 ) * charRim * charRim * charRim;
`;

/** With the sky's light: his own from the probes (L5). */
const AMBIENT = /* glsl */ `
#include <lights_fragment_begin>
irradiance = irradiance * charSky + max( shGetIrradianceAt( transformNormalByInverseViewMatrix( geometryNormal, viewMatrix ), charSh ), vec3( 0.0 ) );
`;

function patch(m: THREE.MeshStandardMaterial, wet: Wetness): void {
  const light = wet.light ?? NO_LIGHT;
  m.onBeforeCompile = (shader) => {
    if (!enabled) return;
    shader.uniforms['charWet'] = wet;
    shader.uniforms['charSh'] = light.sh;
    shader.uniforms['charSky'] = light.sky;
    if (detail) shader.defines = { ...shader.defines, CHAR_DETAIL: '' };
    const pars = THREE.ShaderChunk.lights_physical_pars_fragment;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', MASKS)
      .replace('#include <normal_fragment_maps>', SURFACE)
      .replace('#include <lights_fragment_begin>', AMBIENT)
      .replace('#include <lights_physical_pars_fragment>', pars.replace(DIRECT_FROM, DIRECT_TO));
  };
  m.customProgramCacheKey = () => (!enabled ? 'char-look-off' : detail ? 'char-look-1' : 'char-look-0');
  m.needsUpdate = true;
  dressed.add(m);
  m.addEventListener('dispose', () => dressed.delete(m));
}

/**
 * Dresses a character's skinned meshes (the body; not the gun, the pint or the umbrella in his hand). `wet` is whose
 * wetness they take: give `placed` (from `wetAt`) for a man with a place of his own; by default the street's.
 */
export function dressCharacter(root: THREE.Object3D, wet: Wetness = street): void {
  root.traverse((o) => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
    const mesh = o as THREE.SkinnedMesh;
    for (const m of [mesh.material].flat()) {
      if (m instanceof THREE.MeshStandardMaterial && !(m instanceof THREE.MeshPhysicalMaterial) && !dressed.has(m)) patch(m, wet);
    }
  });
}

/** A wetness of his own for a man who goes in and out (Thomas, a guard): wet as where `at` stands. */
export function wetAt(at: THREE.Object3D): Wetness {
  const wet: Wetness = { value: 0, light: followPerson(at) };
  placed.push({ at, wet, exposed: true });
  return wet;
}

/** Stop following a man (he's gone). */
export function forgetWet(wet: Wetness): void {
  const i = placed.findIndex((p) => p.wet === wet);
  if (i >= 0) placed.splice(i, 1);
  if (wet.light) forgetPerson(wet.light);
}

/**
 * A light of his own (L5) for one of the street's people, whose clones share their materials: `root` gets copies of
 * them (the same textures and the same program), as wet as the street. Returns what lets go of them.
 */
export function ownLight(root: THREE.Object3D): () => void {
  const wet: Wetness = {
    get value() {
      return street.value;
    },
    light: followPerson(root),
  };
  const own = new Map<THREE.Material, THREE.Material>();
  const copy = (m: THREE.Material): THREE.Material => {
    if (!(m instanceof THREE.MeshStandardMaterial) || !dressed.has(m)) return m;
    let c = own.get(m);
    if (!c) {
      const mine = m.clone();
      patch(mine, wet);
      own.set(m, (c = mine));
    }
    return c;
  };
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
  });
  return () => {
    if (wet.light) forgetPerson(wet.light);
    for (const c of own.values()) c.dispose();
  };
}

/** The diner's people: they don't go out. */
export const DRY: Wetness = dry;

/** Dev only, to compare before and after: the whole look off (false) or on. */
export function setCharacterLook(on: boolean): void {
  if (on === enabled) return;
  enabled = on;
  for (const m of dressed) m.needsUpdate = true;
}

/** The pores and glints on (High) or off (Low): every dressed material compiles again. */
export function setCharacterDetail(on: boolean): void {
  if (on === detail) return;
  detail = on;
  for (const m of dressed) m.needsUpdate = true;
}

/** Is there a roof over (x, y, z): a box above his head that covers him? */
export function roofOver(boxes: readonly Aabb[], x: number, y: number, z: number): boolean {
  for (const b of boxes) {
    if (b.unseen || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    if (b.minY > y + 1.2 && b.minY < y + 40) return true;
  }
  return false;
}

/**
 * Once a frame: everyone soaks or dries toward the rain where they stand. `rain` is how hard it rains (0..1);
 * `indoors`, whether the view is in a room (nobody's out in it there); `sheltered(x, y, z)`, a roof over a spot. One
 * placed man asks a frame (the boxes are a long list); the street's people are as wet as the night is, at once.
 */
export function updateWetness(dt: number, rain: number, indoors: boolean, sheltered: (x: number, y: number, z: number) => boolean): void {
  outside = toward(outside, rain, dt);
  // The rooms' people were never out in it.
  street.value = indoors ? 0 : outside;
  if (!placed.length) return;
  turn = (turn + 1) % placed.length;
  const asked = placed[turn];
  asked.at.getWorldPosition(at);
  asked.exposed = !indoors && !sheltered(at.x, at.y, at.z);
  for (const p of placed) p.wet.value = toward(p.wet.value, p.exposed ? rain : 0, dt);
}

/** Wetness moved toward `target`: soaking fast, drying slowly. */
function toward(v: number, target: number, dt: number): number {
  return v < target ? Math.min(target, v + dt / SOAK_S) : Math.max(target, v - dt / DRY_S);
}

