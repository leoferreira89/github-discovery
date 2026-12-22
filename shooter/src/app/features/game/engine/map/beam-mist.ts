/**
 * Light shafts that land and carry mist (spec 0056 A2), shared by the dock's searchlight and the guards' torches:
 * slow drifting 3D noise through the beam (dust and mist rolling through it), and a soft fade where the beam meets
 * the ground it falls on, so it lands instead of cutting into it.
 *
 * Not done with the scene's depth (A1): the beams are drawn in the main pass, whose depth is the buffer being drawn
 * into, and WebGL won't sample that (a feedback loop: INVALID_OPERATION, measured). They land on the ground plane
 * under them instead, which is where the searchlight and a torch tilted down meet anything. Low: no mist (`beamMist`).
 */
export const BEAM_UNIFORMS = {
  beamTime: { value: 0 },
  /** 1: the mist moves through the beams (High); 0: plain (Low). */
  beamMist: { value: 1 },
};

export const BEAM_GLSL = /* glsl */ `
uniform float beamTime;
uniform float beamMist;
float beamHash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float beamNoise( vec3 x ) {
	vec3 i = floor( x );
	vec3 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( beamHash( i ), beamHash( i + vec3( 1, 0, 0 ) ), f.x ),
	                 mix( beamHash( i + vec3( 0, 1, 0 ) ), beamHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
	            mix( mix( beamHash( i + vec3( 0, 0, 1 ) ), beamHash( i + vec3( 1, 0, 1 ) ), f.x ),
	                 mix( beamHash( i + vec3( 0, 1, 1 ) ), beamHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// How much of the beam shows at a world point: mist banks drifting through it (two octaves, slow), 1 on Low.
float beamMistAt( vec3 p ) {
	if ( beamMist < 0.5 ) return 1.0;
	vec3 q = p * vec3( 0.42, 0.6, 0.42 ) + vec3( beamTime * 0.11, beamTime * 0.035, beamTime * 0.07 );
	float n = beamNoise( q ) * 0.65 + beamNoise( q * 2.7 + 3.1 ) * 0.35;
	return 0.45 + 1.1 * n;
}
// Fades the beam out over the last metres above the ground it lands on.
float beamLand( float y, float floorY, float soft ) {
	return smoothstep( floorY, floorY + soft, y );
}
`;
