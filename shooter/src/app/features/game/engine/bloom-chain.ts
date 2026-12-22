import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * The halation round lamps and neon (spec 0056 X6), in place of three's UnrealBloomPass: a 13-tap downsample chain
 * (Jimenez, "Next generation post processing in Call of Duty", 2014) over four mips from half resolution, then a
 * 9-tap tent back up, each level added on the way. Seven small passes, no separable blurs, and no full-resolution
 * composite: the grade reads the result and adds it itself.
 *
 * The look is UnrealBloom's as the user had it (strength 0.3, radius 0.4, threshold 0.85): the same bright-pass, and
 * its first four levels' weights; the fifth, the widest haze, is gone, so the glow sits tighter round the light. The
 * levels here are narrower than UnrealBloom's blurs, so the same glow on the lamp glass takes a strength of 0.5: by the
 * ring round a lamp (measured, 1280×720) it is at or under the old glow everywhere, and well under it past 20 px.
 */

/** Mip count, from half resolution down to a sixteenth. */
const MIPS = 4;
/** UnrealBloomPass's level weights at radius 0.4 (mix(f, 1.2 - f, radius) of 1, 0.8, 0.6, 0.4): its first four. */
const WEIGHTS = [0.68, 0.64, 0.6, 0.56];

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** 13 taps: a 4×4 box at the centre, four 2×2 boxes round it (no shimmer as the camera moves). */
const DOWN = /* glsl */ `
  uniform sampler2D tSource;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  vec3 at(vec2 o) { return texture2D(tSource, vUv + texel * o).rgb; }
  // UnrealBloom's luminosity high-pass, on one bilinear tap (2×2 texels, as it sampled).
  vec3 bright(vec2 o) {
    vec3 c = at(o);
    return c * smoothstep(threshold, threshold + 0.01, dot(c, vec3(0.299, 0.587, 0.114)));
  }
  void main() {
    vec3 c;
    if (threshold > 0.0) {
      // The first level, off the full-resolution scene: four bilinear taps (a 4×4 box) are enough there, and the
      // bandwidth is all in this pass. Each keeps only what is brighter than the threshold before they're averaged,
      // so a lamp's few bright pixels aren't diluted below it by the dark round them.
      c = (bright(vec2(-1.0, 1.0)) + bright(vec2(1.0, 1.0)) + bright(vec2(-1.0, -1.0)) + bright(vec2(1.0, -1.0))) * 0.25;
    } else {
      c = at(vec2(0.0)) * 0.125;
      c += (at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0)) + at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0))) * 0.125;
      c += (at(vec2(0.0, 2.0)) + at(vec2(-2.0, 0.0)) + at(vec2(2.0, 0.0)) + at(vec2(0.0, -2.0))) * 0.0625;
      c += (at(vec2(-2.0, 2.0)) + at(vec2(2.0, 2.0)) + at(vec2(-2.0, -2.0)) + at(vec2(2.0, -2.0))) * 0.03125;
    }
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** This level, weighted, plus the level under it through a 3×3 tent. */
const UP = /* glsl */ `
  uniform sampler2D tSource;
  uniform sampler2D tLow;
  uniform vec2 texel;
  uniform float weight;
  uniform float lowWeight;
  varying vec2 vUv;
  vec3 at(vec2 o) { return texture2D(tLow, vUv + texel * o).rgb; }
  void main() {
    vec3 t = at(vec2(0.0)) * 4.0;
    t += (at(vec2(-1.0, 0.0)) + at(vec2(1.0, 0.0)) + at(vec2(0.0, -1.0)) + at(vec2(0.0, 1.0))) * 2.0;
    t += at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0));
    gl_FragColor = vec4(texture2D(tSource, vUv).rgb * weight + t * (lowWeight / 16.0), 1.0);
  }
`;

const target = () =>
  new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });

export class BloomChain extends Pass {
  /** The bloom, at half resolution, for the grade to add (times `strength`). */
  get texture(): THREE.Texture {
    return this.up[0].texture;
  }

  strength: number;
  threshold: number;
  /** The tent's reach on the way up, in texels of the level below (1.5: a touch softer than the 3×3 alone). */
  spread = 1.5;
  private readonly down = Array.from({ length: MIPS }, target);
  /** up[i]: level i and everything under it. The lowest level has none (it is read straight from down). */
  private readonly up = Array.from({ length: MIPS - 1 }, target);
  private readonly downMat = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: DOWN,
    depthTest: false,
    depthWrite: false,
  });
  private readonly upMat = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null }, tLow: { value: null }, texel: { value: new THREE.Vector2() }, weight: { value: 1 }, lowWeight: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: UP,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new FullScreenQuad();
  private readonly sizes: THREE.Vector2[] = Array.from({ length: MIPS }, () => new THREE.Vector2(1, 1));

  constructor(strength: number, threshold: number) {
    super();
    this.strength = strength;
    this.threshold = threshold;
    // It reads the scene and writes only its own targets.
    this.needsSwap = false;
  }

  /** The full size the composer draws at; the chain starts at half of it. */
  override setSize(width: number, height: number): void {
    let w = width;
    let h = height;
    for (let i = 0; i < MIPS; i++) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      this.sizes[i].set(w, h);
      this.down[i].setSize(w, h);
      if (i < MIPS - 1) this.up[i].setSize(w, h);
    }
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const d = this.downMat.uniforms;
    const u = this.upMat.uniforms;
    this.quad.material = this.downMat;
    let src: THREE.Texture = read.texture;
    let srcW = read.width;
    let srcH = read.height;
    for (let i = 0; i < MIPS; i++) {
      d['tSource'].value = src;
      (d['texel'].value as THREE.Vector2).set(1 / srcW, 1 / srcH);
      d['threshold'].value = i === 0 ? this.threshold : 0;
      renderer.setRenderTarget(this.down[i]);
      this.quad.render(renderer);
      src = this.down[i].texture;
      srcW = this.sizes[i].x;
      srcH = this.sizes[i].y;
    }
    this.quad.material = this.upMat;
    for (let i = MIPS - 2; i >= 0; i--) {
      const lowest = i === MIPS - 2;
      u['tSource'].value = this.down[i].texture;
      u['tLow'].value = lowest ? this.down[i + 1].texture : this.up[i + 1].texture;
      (u['texel'].value as THREE.Vector2).set(this.spread / this.sizes[i + 1].x, this.spread / this.sizes[i + 1].y);
      u['weight'].value = WEIGHTS[i];
      u['lowWeight'].value = lowest ? WEIGHTS[i + 1] : 1;
      renderer.setRenderTarget(this.up[i]);
      this.quad.render(renderer);
    }
  }

  override dispose(): void {
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.quad.dispose();
  }
}
