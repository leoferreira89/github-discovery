import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { BloomChain } from './bloom-chain';
import { CameraBlur } from './camera-blur';
import { softLayer, SoftPass } from './soft-layer';

/**
 * The nostalgic noir look (spec 0011): an old print of a night film.
 * - Colour drained to a cool silver-grey, except reds (the Eye, neon, blood) and warm lamp light, which keep some of theirs.
 * - A hard contrast curve, blacks lifted a touch toward blue, highlights warmed toward sepia.
 * - Soft halation (bloom) round lamps and neon, computed at half resolution.
 * - Film grain, a vignette, a faint exposure flicker, and now and then a dust speck or a scratch.
 *
 * Three passes (spec 0056): the scene, the bloom (a small downsample chain, X6), and the grade, which adds the bloom,
 * tone-maps (three's ACES) and goes to sRGB (X1: no OutputPass, one full-screen pass fewer); then, on its output, the
 * edge smoothing the Graphics setting asks for (X2: SMAA on High, FXAA on Low). The grade's colour, everything that depends on a pixel's colour
 * alone but for the exposure curve, is baked into a lookup table (X3), drawn on the GPU by the same code whenever its
 * knobs move (detective mode, the blue hour); the grade then reads it once a pixel, and keeps the grain, dust,
 * scratches, vignette, flicker and slow motion as they were. The scene's depth is kept in a texture (A1) for what
 * comes later (soft particles, beams that land). Between the scene and the bloom, in talks and action beats only, the
 * camera's blurs (X4, X5: camera-blur.ts).
 */

/**
 * The colour part of the grade, exactly the old shader's steps in its order: the exposure curve (dark adaptation moves
 * it, so it stays in the shader: a steep curve is what a table interpolates worst), then from that to the graded
 * colour, with its luma in alpha (the table holds this part).
 */
const COLOUR_GLSL = /* glsl */ `
  uniform float adapt;
  uniform float detective;
  uniform float blueHour;

  vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
  }

  vec3 noirExposure(vec3 col) {
    // A touch more exposure: the curve below eats the shadows.
    // Used to the dark, the exposure climbs (the bright stays put: the curve saturates), and it goes a shade colder.
    float k = 1.6 + adapt * 4.0;
    col = 1.0 - exp(-col * k);
    col /= 1.0 - exp(-k);
    return mix(col, col * vec3(0.92, 0.97, 1.06), adapt * 0.6);
  }

  vec4 noirColour(vec3 col) {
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
    return vec4(col, luma);
  }
`;

/** The table's size a side: 32 steps of each channel, laid out as 32 slices of 32×32 side by side (1024×32). */
const LUT = 32;

/** Draws the table: each texel is one input colour, run through noirColour. */
const LutBakeShader = {
  uniforms: {
    adapt: { value: 0 },
    detective: { value: 0 },
    blueHour: { value: 0 },
  },
  vertexShader: /* glsl */ `
    void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    ${COLOUR_GLSL}
    void main() {
      vec2 p = floor(gl_FragCoord.xy);
      float b = floor(p.x / ${LUT.toFixed(1)});
      vec3 src = vec3(p.x - b * ${LUT.toFixed(1)}, p.y, b) / ${(LUT - 1).toFixed(1)};
      gl_FragColor = noirColour(src);
    }
  `,
};

const NoirShader = {
  name: 'NoirGrade',
  defines: { NOIR_LUT: 1 },
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tLut: { value: null as THREE.Texture | null },
    /** The bloom chain's result (half resolution), added to the scene before the tone curve. */
    tBloom: { value: null as THREE.Texture | null },
    bloomStrength: { value: 0 },
    /** The renderer's exposure, for the ACES curve (it was OutputPass's). */
    exposure: { value: 1 },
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
    uniform sampler2D tLut;
    uniform sampler2D tBloom;
    uniform float bloomStrength;
    uniform float exposure;
    uniform float time;
    uniform float flicker;
    uniform float strength;
    uniform float slowmo;
    uniform vec2 resolution;
    varying vec2 vUv;
    ${COLOUR_GLSL}

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    // three's ACES filmic (tonemapping_pars_fragment), as OutputPass ran it, then its sRGB curve.
    vec3 noirAces(vec3 color) {
      const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= exposure / 0.6;
      color = ACESInputMat * color;
      vec3 a = color * (color + 0.0245786) - 0.000090537;
      vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
      color = ACESOutputMat * (a / b);
      color = clamp(color, 0.0, 1.0);
      return mix(pow(color, vec3(0.41666)) * 1.055 - vec3(0.055), color * 12.92, vec3(lessThanEqual(color, vec3(0.0031308))));
    }

    vec4 lutColour(vec3 c) {
      vec3 s = clamp(c, 0.0, 1.0) * ${(LUT - 1).toFixed(1)};
      float b0 = floor(s.b);
      float f = s.b - b0;
      float b1 = min(b0 + 1.0, ${(LUT - 1).toFixed(1)});
      vec2 uv = vec2((s.r + 0.5) / ${(LUT * LUT).toFixed(1)}, (s.g + 0.5) / ${LUT.toFixed(1)});
      vec4 lo = texture2D(tLut, uv + vec2(b0 / ${LUT.toFixed(1)}, 0.0));
      vec4 hi = texture2D(tLut, uv + vec2(b1 / ${LUT.toFixed(1)}, 0.0));
      return mix(lo, hi, f);
    }

    void main() {
      // A whisper of lens fringing toward the corners (each sample tone-mapped as OutputPass did before it was read).
      vec2 c = vUv - 0.5;
      float edge = dot(c, c);
      vec2 shift = c * edge * 0.004;
      // The halation, added where UnrealBloom used to add it: to the scene, before anything else.
      vec3 bloom = texture2D(tBloom, vUv).rgb * bloomStrength;
      vec3 col;
      col.r = noirAces(texture2D(tDiffuse, vUv + shift).rgb + bloom).r;
      col.g = noirAces(texture2D(tDiffuse, vUv).rgb + bloom).g;
      col.b = noirAces(texture2D(tDiffuse, vUv - shift).rgb + bloom).b;
      vec3 src = col;
      col = noirExposure(col);
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      #if NOIR_LUT
        col = lutColour(col).rgb;
      #else
        col = noirColour(col).rgb;
      #endif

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

/** How far a knob moves before the table is drawn again (a 1/400 step is under one 8-bit level of the output). */
const LUT_STEP = 0.0025;

/**
 * The last pass: the grade, straight to the screen; or, with edge smoothing on (X2), into an 8-bit target (its output
 * is already sRGB, so 8 bits hold it, at half a HalfFloat's bandwidth) and from there through SMAA or FXAA to the
 * screen. It never swaps, so the scene and its depth stay in the same buffer every frame, as before.
 */
class FinishPass extends Pass {
  readonly material = new THREE.ShaderMaterial({ ...NoirShader, uniforms: THREE.UniformsUtils.clone(NoirShader.uniforms), defines: { ...NoirShader.defines } });
  readonly uniforms = this.material.uniforms;
  antialias: 'smaa' | 'fxaa' | 'none' = 'smaa';
  private readonly quad = new FullScreenQuad(this.material);
  private readonly ldr = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private readonly smaa = new SMAAPass();
  private readonly fxaa = new THREE.ShaderMaterial({ ...FXAAShader, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false });
  private readonly fxaaQuad = new FullScreenQuad(this.fxaa);

  constructor() {
    super();
    this.needsSwap = false;
    // It goes to the screen and does its own tone mapping and sRGB: three must add neither.
    this.material.toneMapped = false;
    this.material.depthTest = false;
    this.material.depthWrite = false;
    this.smaa.renderToScreen = true;
    // SMAA's edges and weights fit in 8 bits (they are 0..1 masks): half the bandwidth of its HalfFloat default.
    for (const rt of [(this.smaa as unknown as Record<string, THREE.WebGLRenderTarget>)['_edgesRT'], (this.smaa as unknown as Record<string, THREE.WebGLRenderTarget>)['_weightsRT']]) {
      if (rt) rt.texture.type = THREE.UnsignedByteType;
    }
  }

  override setSize(width: number, height: number): void {
    this.ldr.setSize(width, height);
    this.smaa.setSize(width, height);
    (this.fxaa.uniforms['resolution'].value as THREE.Vector2).set(1 / width, 1 / height);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.uniforms['tDiffuse'].value = read.texture;
    if (this.antialias === 'none') {
      renderer.setRenderTarget(null);
      this.quad.render(renderer);
      return;
    }
    renderer.setRenderTarget(this.ldr);
    this.quad.render(renderer);
    if (this.antialias === 'smaa') {
      this.smaa.render(renderer, this.ldr, this.ldr, 0, false);
      return;
    }
    this.fxaa.uniforms['tDiffuse'].value = this.ldr.texture;
    renderer.setRenderTarget(null);
    this.fxaaQuad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
    this.ldr.dispose();
    this.smaa.dispose();
    this.fxaa.dispose();
    this.fxaaQuad.dispose();
  }
}

export class NoirPost {
  private readonly composer: EffectComposer;
  private readonly bloom: BloomChain;
  private readonly grade: FinishPass;
  private readonly soft: SoftPass;
  /** Motion blur and depth of field (X4, X5): the engine sets how much; at 0 it draws nothing. */
  readonly blur: CameraBlur;
  private readonly lutTarget = new THREE.WebGLRenderTarget(LUT * LUT, LUT, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });
  private readonly lutQuad = new FullScreenQuad(new THREE.ShaderMaterial(LutBakeShader));
  /** The knobs the table was last drawn with (NaN: never drawn). */
  private readonly lutAt = { detective: NaN, blueHour: NaN };
  private time = 0;
  private flicker = 0;
  private size = { w: 1, h: 1, ratio: 1 };
  /** Of the pixel ratio the engine gives (dynamic resolution, spec 0056 E1): 1 is the setting's own. */
  private scale = 1;
  /** Eased toward 1 while slow motion is on. */
  slowmo = 0;
  /** Eased by the engine while he looks (detective mode). */
  detective = 0;
  /** Dark adaptation, 0..1: set by the engine, eased like an eye. */
  adapt = 0;
  /** The blue hour outside, 0..1: set by the engine from the arena. */
  blueHour = 0;
  /** Edge smoothing after the grade (spec 0056 X2), from the Graphics setting. */
  antialias: 'smaa' | 'fxaa' | 'none' = 'smaa';

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(renderer);
    // The scene's depth, kept to be read (A1). Both buffers get one: the scene is drawn into the second, but the
    // composer's swaps decide that, not us.
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
    this.composer.addPass(new RenderPass(scene, camera));
    // Smoke, sparks and light beams, over the scene and by its depth (P3, A2). Nothing shown in it: nothing done.
    this.soft = new SoftPass(scene, camera);
    this.composer.addPass(this.soft);
    this.blur = new CameraBlur(camera);
    this.composer.addPass(this.blur);
    // Halation: half resolution, only the brightest things (lamps, neon, muzzle flashes).
    // Toned down (the user, 2026-12-20), and a touch more now the lamps have fog halos (spec 0056 A3).
    // X6: UnrealBloom's look (0.3, radius 0.4, threshold 0.85) on a cheaper, tighter chain.
    this.bloom = new BloomChain(0.5, 0.85);
    this.composer.addPass(this.bloom);
    this.grade = new FinishPass();
    this.grade.uniforms['tLut'].value = this.lutTarget.texture;
    this.grade.uniforms['tBloom'].value = this.bloom.texture;
    this.composer.addPass(this.grade);
  }

  /** The scene's depth after the main pass (A1): for soft particles and the like. */
  get depthTexture(): THREE.DepthTexture | null {
    return this.composer.readBuffer.depthTexture;
  }

  /**
   * Runs `compile` as if drawing into the scene's own target. three builds a material's program for where it is drawn
   * (tone-mapped sRGB on the screen, plain linear in a target): compiled with no target set, they were all of the wrong
   * kind, and built again at first sight.
   */
  forScene<T>(compile: () => T): T {
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.readBuffer);
    try {
      return compile();
    } finally {
      this.renderer.setRenderTarget(prev);
    }
  }

  /**
   * Builds the shaders of `root`, a part of the scene. three counts the lights of the scene and then of the part again,
   * which makes shaders for lights that aren't there: so it is handed the part with its own lights out of sight.
   */
  warm(root: THREE.Object3D): Promise<unknown> {
    const part = Object.create(root, { traverseVisible: { value: () => undefined } }) as THREE.Object3D;
    return this.forScene(() => this.renderer.compileAsync(part, this.camera, this.scene));
  }

  /** The soft layer's shaders, ahead (the first shot shouldn't hitch). */
  warmSoft(): Promise<unknown> {
    softLayer.fog = this.scene.fog;
    return this.forScene(() => this.renderer.compileAsync(softLayer, this.camera, softLayer));
  }

  /** The blurs' shaders and buffers, ahead (the first dive or talk shouldn't hitch). */
  async warmBlur(): Promise<void> {
    const parts = this.blur.warmups();
    await this.forScene(() => this.renderer.compileAsync(parts, this.camera, new THREE.Scene())); // (no fog in it, as when they run)
    this.blur.prime(this.renderer, this.composer.readBuffer);
  }

  /** The grade's colour from the table (true), or worked out per pixel (false: to compare the two). */
  set useLut(on: boolean) {
    const want = on ? 1 : 0;
    if (this.grade.material.defines['NOIR_LUT'] === want) return;
    this.grade.material.defines['NOIR_LUT'] = want;
    this.grade.material.needsUpdate = true;
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.size = { w, h, ratio: pixelRatio };
    this.applySize();
  }

  /**
   * Dynamic resolution (E1): the scene, bloom and grade drawn at `scale` of the pixel ratio, stretched to the canvas
   * by the grade. Returns whether it changed.
   */
  setScale(scale: number): boolean {
    const s = THREE.MathUtils.clamp(scale, 0.5, 1);
    if (Math.abs(s - this.scale) < 1e-3) return false;
    this.scale = s;
    this.applySize();
    return true;
  }

  get renderScale(): number {
    return this.scale;
  }

  render(dt: number): void {
    // One NaN step (a frame stepped with no time) would poison the grain hash for good, and the whole grade goes black.
    // Wrapped, too, so the hash keeps its precision on a long night.
    if (Number.isFinite(dt)) this.time = (this.time + dt) % 3600;
    // A slow random walk, pulled back to zero: the light breathes a little, like a projector lamp.
    this.flicker = THREE.MathUtils.clamp(this.flicker * 0.9 + (Math.random() - 0.5) * 0.006, -0.015, 0.015);
    const u = this.grade.uniforms;
    u['time'].value = this.time;
    u['flicker'].value = this.flicker;
    u['slowmo'].value = this.slowmo;
    u['detective'].value = this.detective;
    u['adapt'].value = this.adapt;
    u['blueHour'].value = this.blueHour;
    u['exposure'].value = this.renderer.toneMappingExposure;
    u['bloomStrength'].value = this.bloom.enabled ? this.bloom.strength : 0;
    this.grade.antialias = this.antialias;
    this.bakeLut();
    this.composer.render(dt);
  }

  dispose(): void {
    this.bloom.dispose();
    this.soft.dispose();
    this.blur.dispose();
    this.grade.dispose();
    this.lutQuad.material.dispose();
    this.lutQuad.dispose();
    this.lutTarget.dispose();
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) rt.depthTexture?.dispose();
    this.composer.dispose();
  }

  private applySize(): void {
    const { w, h } = this.size;
    const ratio = this.size.ratio * this.scale;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    (this.grade.uniforms['resolution'].value as THREE.Vector2).set(w * ratio, h * ratio);
  }

  /** Draws the table again if a knob it holds has moved (detective mode, the blue hour: a few times as they ease). */
  private bakeLut(): void {
    const a = this.lutAt;
    if (Math.abs(a.detective - this.detective) < LUT_STEP && Math.abs(a.blueHour - this.blueHour) < LUT_STEP) return;
    a.detective = this.detective;
    a.blueHour = this.blueHour;
    const m = this.lutQuad.material as THREE.ShaderMaterial;
    m.uniforms['detective'].value = this.detective;
    m.uniforms['blueHour'].value = this.blueHour;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.lutTarget);
    this.lutQuad.render(this.renderer);
    this.renderer.setRenderTarget(prev);
  }
}
