import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ResourceBag } from './kit';

/**
 * Fake interiors for building windows — spec 0004 D-9.
 *
 * Blender exports each window as a flat quad on any wall (UV 0..1, u left→right seen from outside) whose glTF extras say
 * `interior: 1`, plus `brightness`, `depth` (metres), `w`/`h` (metres), `rect` ([u0, v0, u1, v1]: the part of the room
 * image to show, e.g. one panel of a 3-room sheet) and optionally `curtain` ([r, g, b]: closed curtains lit from
 * behind), `silhouette` (0..1 across the window, -1 = nobody) or `blinds` (venetian blinds over the room: 1 half open,
 * 2 shut).
 * Its base-colour map is a photo of a room. Sash bars are real geometry in front of the quad.
 *
 * The photo is treated as a flat plane a short way behind the glass: the view ray is intersected with it per pixel, so
 * the room slides gently behind the window frame as you walk past, without warping the picture.
 *
 * All windows sharing an image are merged into one mesh (one draw call); each window's settings travel as vertex
 * attributes instead of uniforms.
 */

/** How much larger than the window the photo plane is, so parallax never reveals its edge. */
const OVERSCAN = 1.3;
/** Distance (m) of the photo plane behind the glass. Small = subtle parallax. */
const PHOTO_DEPTH = 0.35;

const VERTEX_DECL = /* glsl */ `
attribute vec2 aSize;
attribute vec4 aWin;     // brightness, depth (m), unused, silhouette
attribute vec4 aCurtain; // rgb, mode (0 none, 1 curtains, 2 blinds, 3 blinds shut)
attribute vec4 aRect;    // part of the room image: u0, v0, u1, v1
varying vec3 vRoomRay;
varying vec2 vSize;
varying vec4 vWin;
varying vec4 vCurtain;
varying vec4 vRect;
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
// View ray in the window's own frame (x right, y up, z out of the wall), so windows can sit on any wall.
vec3 winN = normalize(normal);
vec3 winUp = vec3(0.0, 1.0, 0.0);
vec3 winT = normalize(cross(winUp, winN));
vec3 toWin = transformed - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vRoomRay = vec3(dot(toWin, winT), dot(toWin, winUp), dot(toWin, winN));
vRect = aRect;
vSize = aSize;
vWin = aWin;
vCurtain = aCurtain;
`;

const FRAGMENT_DECL = /* glsl */ `
varying vec3 vRoomRay;
varying vec2 vSize;
varying vec4 vWin;
varying vec4 vCurtain;
varying vec4 vRect;

/** Venetian blinds, slats tilted half open: thin bright slats with the room glimpsed between them. */
vec3 blinds(vec2 uv, vec3 room, float bright) {
  float s = fract(uv.y * vSize.y / 0.065);
  float slat = smoothstep(0.25, 0.32, s) * (1.0 - smoothstep(0.92, 0.99, s));
  vec3 slatCol = vec3(0.85, 0.72, 0.5) * bright * (0.35 + 0.45 * s);
  return mix(room * 0.9, slatCol, slat * 0.8);
}

/** Venetian blinds shut: lamp-lit slats edge to edge, a hairline of light between them, no room to see. */
vec3 closedBlinds(vec2 uv, float bright) {
  vec2 m = uv * vSize;
  float s = fract(m.y / 0.055);
  float slat = 0.7 + 0.3 * smoothstep(0.0, 0.85, s);       // each slat lit from above, curving down
  float gap = 1.0 - smoothstep(0.0, 0.08, min(s, 1.0 - s)); // the thin bright line where two slats meet
  float glow = exp(-(pow(uv.x - 0.5, 2.0) * 3.0 + pow(uv.y - 0.45, 2.0) * 2.5));
  vec3 col = vec3(0.8, 0.66, 0.44) * bright * (0.03 + 0.2 * glow) * slat;
  col += vec3(1.0, 0.82, 0.55) * gap * bright * (0.04 + 0.2 * glow);
  // The cords and the bottom rail.
  float cord = 1.0 - smoothstep(0.004, 0.01, min(abs(m.x - vSize.x * 0.25), abs(m.x - vSize.x * 0.75)));
  col *= 1.0 - 0.35 * cord;
  col *= 1.0 - 0.5 * smoothstep(vSize.y - 0.06, vSize.y - 0.04, m.y);
  return col;
}

/** Closed curtains lit from behind: soft folds, a glowing lamp spot, light leaking where the two drapes meet. */
vec3 curtains(vec2 uv, float bright) {
  // uv.y runs top-down (glTF); work in metres from the window's top-left corner.
  vec2 m = uv * vSize;
  float folds = 0.72 + 0.28 * sin(m.x * 42.0 + sin(m.y * 3.0) * 0.6);
  float glow = exp(-(pow(uv.x - 0.5, 2.0) * 5.0 + pow(uv.y - 0.6, 2.0) * 3.5));
  vec3 col = vCurtain.rgb * folds * bright * (0.12 + 0.6 * glow);
  if (vWin.w >= 0.0) {
    vec2 c = vec2(vWin.w * vSize.x, 0.0);
    float head = length(m - (c + vec2(0.0, 0.62))) - 0.11;
    vec2 s = (m - (c + vec2(0.0, 1.05))) / vec2(0.27, 0.3);
    float body = (length(s) - 1.0) * 0.27;
    float shadow = 1.0 - smoothstep(-0.07, 0.07, min(head, body));
    col *= 1.0 - 0.6 * shadow;
  }
  float seam = 1.0 - smoothstep(0.003, 0.012, abs(m.x - vSize.x * 0.5));
  return col + vec3(1.0, 0.7, 0.4) * seam * bright * 0.35;
}
`;

const FRAGMENT_MAP = /* glsl */ `
#ifdef USE_MAP
  vec3 d = normalize(vRoomRay);
  float bright = vWin.x;
  // The photo hangs as a flat plane behind the glass, slightly oversized so its edges never show.
  // glTF UVs run top-down (v is flipped), while the ray is in object space (y up): flip y to match.
  float depth = min(vWin.y, ${PHOTO_DEPTH.toFixed(2)});
  vec2 pos = (vMapUv - 0.5) * vSize;
  vec2 hitPos = pos + vec2(d.x, -d.y) * (depth / max(-d.z, 0.25));
  vec2 photo = clamp(hitPos / (vSize * ${OVERSCAN.toFixed(2)}) + 0.5, 0.002, 0.998);
  photo = vRect.xy + photo * (vRect.zw - vRect.xy);
  vec3 room = texture2D(map, photo).rgb * bright;
  if (vCurtain.a > 2.5) room = closedBlinds(vMapUv, bright);
  else if (vCurtain.a > 1.5) room = blinds(vMapUv, room, bright);
  else if (vCurtain.a > 0.5) room = curtains(vMapUv, bright);

  // Glass: darker and more reflective at grazing angles, faint sky reflection towards the top.
  float fresnel = pow(1.0 - clamp(abs(d.z), 0.0, 1.0), 3.0);
  vec3 col = mix(room, vec3(0.045, 0.055, 0.08), 0.15 + 0.55 * fresnel);
  col += vec3(0.02, 0.025, 0.035) * (1.0 - vMapUv.y);

  diffuseColor.rgb = col;
#endif
`;

/** Bakes one window's settings into per-vertex attributes on a copy of its quad, in `root`'s space. */
function windowGeometry(mesh: THREE.Mesh, toRoot: THREE.Matrix4): THREE.BufferGeometry {
  const g = mesh.geometry.clone();
  g.applyMatrix4(toRoot);
  const u = mesh.userData;
  const rect = (u['rect'] as number[] | undefined) ?? [0, 0, 1, 1];
  const curtain = u['curtain'] as number[] | undefined;
  const curtainColor = curtain ? new THREE.Color(curtain[0], curtain[1], curtain[2]).convertSRGBToLinear() : null;
  const n = g.attributes['position'].count;
  const fill = (values: number[]) =>
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => values).flat(), values.length);
  g.setAttribute('aSize', fill([Math.max(Number(u['w'] ?? 1), 0.01), Math.max(Number(u['h'] ?? 1), 0.01)]));
  g.setAttribute('aRect', fill(rect.slice(0, 4)));
  g.setAttribute(
    'aWin',
    fill([Number(u['brightness'] ?? 1), Number(u['depth'] ?? 1.5), 0, Number(u['silhouette'] ?? -1)]),
  );
  const mode = curtainColor ? 1 : Number(u['blinds']) === 2 ? 3 : u['blinds'] ? 2 : 0;
  g.setAttribute('aCurtain', fill(curtainColor ? [curtainColor.r, curtainColor.g, curtainColor.b, mode] : [0, 0, 0, mode]));
  return g;
}

/** Replaces every exported window quad under `root` with fake-interior meshes, one per room image. */
export function applyInteriors(root: THREE.Object3D, bag: ResourceBag): void {
  root.updateMatrixWorld(true);
  const groups = new Map<THREE.Texture, THREE.Mesh[]>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData['interior']) return;
    const map = (o.material as THREE.MeshStandardMaterial).map;
    if (!map) return;
    groups.set(map, [...(groups.get(map) ?? []), o]);
  });

  const rootInverse = root.matrixWorld.clone().invert();
  for (const [map, meshes] of groups) {
    const parts = meshes.map((m) => windowGeometry(m, rootInverse.clone().multiply(m.matrixWorld)));
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    if (!merged) continue;

    const mat = bag.track(new THREE.MeshBasicMaterial({ map }));
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY);
      shader.fragmentShader = FRAGMENT_DECL + shader.fragmentShader.replace('#include <map_fragment>', FRAGMENT_MAP);
    };
    mat.customProgramCacheKey = () => 'fake-interior';
    const windows = new THREE.Mesh(bag.track(merged), mat);
    windows.name = 'interiors';
    root.add(windows);
    meshes.forEach((m) => m.removeFromParent());
  }
}
