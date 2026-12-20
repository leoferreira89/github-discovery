import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * The nostalgic noir look (spec 0011): an old print of a night film.
 * - Colour drained to a cool silver-grey, except reds (the Eye, neon, blood) and warm lamp light, which keep some of theirs.
 * - A hard contrast curve, blacks lifted a touch toward blue, highlights warmed toward sepia.
 * - Soft halation (bloom) round lamps and neon, computed at half resolution.
 * - Film grain, a vignette, a faint exposure flicker, and now and then a dust speck or a scratch.
 */
const NoirShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    flicker: { value: 0 },
    strength: { value: 1 },
    /** Slow motion (spec 0013): VESPER's cold, dark-edged look, 0..1. */
    slowmo: { value: 0 },
    /** Detective mode (spec 0052), 0..1: the print goes to ink and paper, and only strong colour (the marks) stays. */
    detective: { value: 0 },
    /** Dark adaptation (2026-12-18), 0..1: his eyes get used to the dark, the shadows open up (no green, no glow). */
    adapt: { value: 0 },
    /** The blue hour (the dock's dawn), 0..1: blue keeps its colour, as red does. */
    blueHour: { value: 0 },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float flicker;
    uniform float strength;
    uniform float slowmo;
    uniform float detective;
    uniform float adapt;
    uniform float blueHour;
    uniform vec2 resolution;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    vec3 rgb2hsv(vec3 c) {
      vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
      vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
      vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
      float d = q.x - min(q.w, q.y);
      return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
    }

    void main() {
      // A whisper of lens fringing toward the corners.
      vec2 c = vUv - 0.5;
      float edge = dot(c, c);
      vec2 shift = c * edge * 0.004;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + shift).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - shift).b;
      vec3 src = col;
      // A touch more exposure: the curve below eats the shadows.
      // Used to the dark, the exposure climbs (the bright stays put: the curve saturates), and it goes a shade colder.
      float k = 1.6 + adapt * 4.0;
      col = 1.0 - exp(-col * k);
      col /= 1.0 - exp(-k);
      col = mix(col, col * vec3(0.92, 0.97, 1.06), adapt * 0.6);

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 hsv = rgb2hsv(col);
      // Reds keep their colour, warm light keeps half (down into the shadows, so a sodium glint stays yellow: spec 0034);
      // everything else goes silver.
      float red = smoothstep(0.08, 0.0, min(hsv.x, 1.0 - hsv.x)) * smoothstep(0.25, 0.55, hsv.y);
      float warm = smoothstep(0.03, 0.12, hsv.x) * smoothstep(0.17, 0.1, hsv.x) * smoothstep(0.25, 0.85, luma);
      // Toned down (the user, 2026-12-20: "a bit too strong"): half the colour stays everywhere, not a fifth.
      // The blue hour: the sky's blue keeps nearly all of its colour (hue about 0.55 .. 0.7), so the sodium lamps
      // stand orange against cobalt instead of silver.
      float blue = smoothstep(0.5, 0.58, hsv.x) * smoothstep(0.74, 0.66, hsv.x) * smoothstep(0.1, 0.3, hsv.y);
      float keep = clamp(0.5 + red * 0.5 + warm * 0.35 + blue * blueHour * 0.45, 0.0, 1.0);
      // Looking (detective mode): everything drains but what is strongly coloured, which is the marks.
      keep = mix(keep, smoothstep(0.5, 0.75, hsv.y) * smoothstep(0.25, 0.5, hsv.z), detective);
      col = mix(vec3(luma), col, keep);

      // Split tone: cool shadows, sepia highlights.
      vec3 shadowTint = vec3(0.93, 0.97, 1.04);
      vec3 highTint = vec3(1.05, 1.0, 0.91);
      col *= mix(shadowTint, highTint, smoothstep(0.15, 0.75, luma));
      // No sepia in the blue hour's highlights: the light is the sky's.
      col *= mix(vec3(1.0), vec3(0.97, 1.0, 1.08), blueHour * smoothstep(0.15, 0.75, luma));

      // Contrast curve around mid grey, with blacks lifted slightly (old print stock).
      col = clamp((col - 0.5) * 1.05 + 0.5, 0.0, 1.0);
      col = col * col * (3.0 - 2.0 * col) * 0.2 + col * 0.8;
      col = col * 0.96 + vec3(0.035, 0.038, 0.048);

      // Exposure flicker of an old projector.
      col *= 1.0 + flicker;

      // Vignette.
      float vig = smoothstep(0.95, 0.25, length(c * vec2(1.0, 0.85)));
      col *= mix(0.84, 1.0, vig);

      // Slow motion: colder, and the edges sink further (VESPER's slow_motion.gd shader).
      float gs = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(col, vec3(gs * 0.85, gs * 0.95, gs * 1.15), 0.8 * slowmo);
      col *= 1.0 - (1.0 - vig) * 0.6 * slowmo;
      // Detective mode: the shadows open a little so the room can be read, and the edges close in.
      col = mix(col, pow(col, vec3(0.82)) * 1.05, detective);
      col *= 1.0 - (1.0 - vig) * 0.45 * detective;

      // Grain: finer and stronger in the shadows.
      vec2 px = floor(vUv * resolution / 1.5);
      float g = hash(px + fract(time * 13.7) * 97.0) - 0.5;
      col += g * mix(0.03, 0.015, luma);

      // Dust specks and the odd vertical scratch.
      float frame = floor(time * 24.0);
      float speck = step(0.9996, hash(px * 0.37 + frame));
      col = mix(col, vec3(0.92), speck * 0.6);
      float scratchOn = step(0.975, hash(vec2(frame, 3.1)));
      float sx = hash(vec2(frame, 7.7));
      float scratch = scratchOn * smoothstep(0.0015, 0.0, abs(vUv.x - sx)) * (0.5 + 0.5 * hash(vec2(floor(vUv.y * 40.0), frame)));
      col = mix(col, vec3(0.85, 0.82, 0.74), scratch * 0.3);

      gl_FragColor = vec4(mix(src, col, strength), 1.0);
    }
  `,
};

export class NoirPost {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private time = 0;
  private flicker = 0;
  /** Eased toward 1 while slow motion is on. */
  slowmo = 0;
  /** Eased by the engine while he looks (detective mode). */
  detective = 0;
  /** Dark adaptation, 0..1: set by the engine, eased like an eye. */
  adapt = 0;
  /** The blue hour outside, 0..1: set by the engine from the arena. */
  blueHour = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    // Halation: half resolution, only the brightest things (lamps, neon, muzzle flashes).
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 0.85); // toned down (the user, 2026-12-20)
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(NoirShader);
    this.composer.addPass(this.grade);
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.max(1, Math.round((w * pixelRatio) / 2)), Math.max(1, Math.round((h * pixelRatio) / 2)));
    (this.grade.uniforms['resolution'].value as THREE.Vector2).set(w * pixelRatio, h * pixelRatio);
  }

  render(dt: number): void {
    // One NaN step (a frame stepped with no time) would poison the grain hash for good, and the whole grade goes black.
    // Wrapped, too, so the hash keeps its precision on a long night.
    if (Number.isFinite(dt)) this.time = (this.time + dt) % 3600;
    // A slow random walk, pulled back to zero: the light breathes a little, like a projector lamp.
    this.flicker = THREE.MathUtils.clamp(this.flicker * 0.9 + (Math.random() - 0.5) * 0.006, -0.015, 0.015);
    this.grade.uniforms['time'].value = this.time;
    this.grade.uniforms['flicker'].value = this.flicker;
    this.grade.uniforms['slowmo'].value = this.slowmo;
    this.grade.uniforms['detective'].value = this.detective;
    this.grade.uniforms['adapt'].value = this.adapt;
    this.grade.uniforms['blueHour'].value = this.blueHour;
    this.composer.render(dt);
  }

  dispose(): void {
    this.bloom.dispose();
    this.grade.dispose();
    this.composer.dispose();
  }
}
