import * as THREE from 'three';

/**
 * Height fog with drifting patches (2026-12-20, the user on Dock Seven's fog: "looks a bit fake"). three's own
 * exponential fog is as thick at a crane's top as at the ground, and the same everywhere; real harbour fog lies low
 * on the water and the stones, thins as it rises, and moves in banks.
 *
 * Done by replacing three's fog shader chunks once, at load (before anything compiles), so every material with fog
 * gets it and nothing else changes: no pass, no texture, a few instructions a pixel. The extra uniforms are shared by
 * every material (Material.prototype.onBeforeCompile wires them in); a material with its own onBeforeCompile, or with
 * `fogHeight` at 0 (everywhere but the dock), gets three's plain fog exactly.
 */
export const FOG_UNIFORMS = {
  /** 0: plain fog. 1: full height fog and patches. */
  fogHeight: { value: 0 },
  /** The height (m) the fog lies thickest at. */
  fogBase: { value: 0 },
  /** How fast it thins going up (per m). */
  fogFalloff: { value: 0.2 },
  /** Seconds, for the drift. */
  fogTime: { value: 0 },
};

const PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorld;
#endif
`;

// The world point back from the view (spec 0056 A0): the view matrix is a rotation and a move, so its inverse is the
// rotation transposed and the eye's position; no 4×4 inverse in every vertex. Works in every shader three gives fog
// (meshes, skinned, instanced, batched, points, sprites, lines), as all of them have mvPosition.
const VERTEX = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorld = transpose( mat3( viewMatrix ) ) * mvPosition.xyz + cameraPosition;
#endif
`;

const PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorld;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
	uniform float fogHeight;
	uniform float fogBase;
	uniform float fogFalloff;
	uniform float fogTime;
	float fogHash( vec3 p ) {
		p = fract( p * 0.3183099 + 0.1 );
		p *= 17.0;
		return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
	}
	float fogNoise( vec3 x ) {
		vec3 i = floor( x );
		vec3 f = fract( x );
		f = f * f * ( 3.0 - 2.0 * f );
		return mix( mix( mix( fogHash( i ), fogHash( i + vec3( 1, 0, 0 ) ), f.x ),
		                 mix( fogHash( i + vec3( 0, 1, 0 ) ), fogHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		            mix( mix( fogHash( i + vec3( 0, 0, 1 ) ), fogHash( i + vec3( 1, 0, 1 ) ), f.x ),
		                 mix( fogHash( i + vec3( 0, 1, 1 ) ), fogHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
	}
#endif
`;

const FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogD = fogDensity;
		if ( fogHeight > 0.0 ) {
			// The air between the eye and this point, by its mean height: low is thick, high is thin.
			float fogH = max( 0.0, 0.5 * ( cameraPosition.y + vFogWorld.y ) - fogBase );
			float fogThin = exp( - fogH * fogFalloff );
			// Banks drifting in off the water: big, slow, flattened along the ground.
			vec3 fogP = vFogWorld * vec3( 0.045, 0.11, 0.06 ) + vec3( fogTime * 0.035, 0.0, fogTime * 0.012 );
			float fogN = fogNoise( fogP ) * 0.65 + fogNoise( fogP * 2.3 + 7.1 ) * 0.35;
			float fogPatch = 0.55 + 0.9 * fogN;
			fogD *= mix( 1.0, ( 0.3 + 1.1 * fogThin ) * fogPatch, fogHeight );
		}
		float fogFactor = 1.0 - exp( - fogD * fogD * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;

THREE.ShaderChunk.fog_pars_vertex = PARS_VERTEX;
THREE.ShaderChunk.fog_vertex = VERTEX;
THREE.ShaderChunk.fog_pars_fragment = PARS_FRAGMENT;
THREE.ShaderChunk.fog_fragment = FRAGMENT;

// Every material's program gets the shared uniforms (one object each: setting one sets them all). A material that has
// its own onBeforeCompile replaces this, and keeps plain fog (its uniforms read 0).
THREE.Material.prototype.onBeforeCompile = function (shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, FOG_UNIFORMS);
};

/**
 * How much of it the fog density asks for: none at the street's (0.016) or the Whitlock's, all of it at the dock's
 * (dense harbour fog). One knob: the chapter's fog density.
 */
export function heightFogFor(density: number): number {
  return THREE.MathUtils.clamp((density - 0.022) / 0.01, 0, 1);
}
