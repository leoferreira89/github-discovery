import * as THREE from 'three';
import { mulberry32 } from './layout';

/**
 * Detail normals (spec 0056 M3): one tiling 256² grit normal map (pores, grit, pitting) laid over the big surfaces' own
 * normal close up, in world space (the ground from above, walls from the side, so no UVs are needed and merged
 * batches keep it), faded out by 12 m: near, the road and the walls stop being smooth; far, nothing changes.
 * Part of the surface patch (wetness.ts): a material marked with `detail` gets it. Low: off (a uniform).
 */
export const DETAIL_UNIFORMS = {
  detailMap: { value: null as THREE.Texture | null },
  /** 1 on High, 0 on Low. */
  detailOn: { value: 1 },
};

const SIZE = 256;

/** The grit: tileable value noise in three octaves, with stone chips and pits; a tangent-space normal map. */
export function detailData(size = SIZE, seed = 97): Uint8Array {
  const rnd = mulberry32(seed);
  const h = new Float32Array(size * size);
  let amp = 1;
  for (const c of [16, 32, 64, 128]) {
    const g = Array.from({ length: c * c }, () => rnd());
    const at = (x: number, y: number): number => g[((y + c) % c) * c + ((x + c) % c)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * c;
        const v = (y / size) * c;
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);
        let fx = u - x0;
        let fy = v - y0;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
        h[y * size + x] += (a + (b - a) * fy) * amp;
      }
    }
    amp *= 0.62;
  }
  // Chips stand proud, pits go in.
  for (let i = 0; i < size * 6; i++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const r = 1 + rnd() * 2.5;
    const k = rnd() < 0.5 ? 0.9 : -1.1;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1) continue;
        h[((y + size) % size) * size + ((x + size) % size)] += k * (1 - d * d);
      }
    }
  }
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.4;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.4;
      const len = Math.hypot(dx, dy, 1);
      out.set([Math.round((-dx / len) * 127.5 + 127.5), Math.round((-dy / len) * 127.5 + 127.5), Math.round((1 / len) * 127.5 + 127.5), 255], (y * size + x) * 4);
    }
  }
  return out;
}

/** The shared grit texture (made once). */
export function detailTexture(): THREE.Texture {
  if (DETAIL_UNIFORMS.detailMap.value) return DETAIL_UNIFORMS.detailMap.value;
  const t = new THREE.DataTexture(detailData(), SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  DETAIL_UNIFORMS.detailMap.value = t;
  return t;
}

export const DETAIL_PARS = /* glsl */ `
#ifdef SURF_DETAIL
	uniform sampler2D detailMap;
	uniform float detailOn;
	uniform float detailTile;
	uniform float detailStrength;
#endif
`;

// After the material's own normal map: projected from the face's main axis, faded by 12 m.
export const DETAIL_FRAGMENT = /* glsl */ `
#ifdef SURF_DETAIL
	if ( detailOn > 0.5 ) {
		vec3 dN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		vec3 dA = abs( dN );
		vec2 dUv = dA.y > max( dA.x, dA.z ) ? vWetWorld.xz : dA.x > dA.z ? vWetWorld.zy : vWetWorld.xy;
		vec3 dT = dA.y > max( dA.x, dA.z ) ? vec3( 1.0, 0.0, 0.0 ) : dA.x > dA.z ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
		vec3 dB = dA.y > max( dA.x, dA.z ) ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 );
		vec2 dS = texture2D( detailMap, dUv * detailTile ).xy * 2.0 - 1.0;
		float dFade = 1.0 - smoothstep( 6.0, 12.0, distance( vWetWorld, cameraPosition ) );
		dS *= detailStrength * dFade;
		normal = normalize( ( viewMatrix * vec4( normalize( dN + dT * dS.x + dB * dS.y ), 0.0 ) ).xyz );
	}
#endif
`;
