import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * What is drawn after the scene, knowing its depth (spec 0056 A2, P3): smoke, sparks, flashes and the light beams, which
 * fade where they meet a wall instead of being cut by it.
 *
 * The scene's depth is the buffer the main pass draws into, and WebGL won't let a shader read what it is drawing to.
 * No copy of it is made: once the scene is drawn, this pass binds the same colour texture to a framebuffer of its own
 * that has no depth, so the depth is free to be read. The things in it test themselves against it (`softFade`). With
 * nothing shown in the layer the pass does nothing at all.
 *
 * One layer for the page, as the shared uniforms are: whoever puts a mesh in takes it out again.
 */
export const softLayer = new THREE.Scene();
softLayer.name = 'soft';

export const SOFT_UNIFORMS = {
  softDepth: { value: null as THREE.Texture | null },
  /** The camera's near and far, and one over the target's width and height. */
  softView: { value: new THREE.Vector4(0.1, 1000, 1, 1) },
};

/** `softFade(viewZ, range)`: 0 behind what the scene has there, rising to 1 at `range` metres in front of it. */
export const SOFT_GLSL = /* glsl */ `
uniform highp sampler2D softDepth;
uniform vec4 softView;
float softFade( float viewZ, float range ) {
	float d = texture2D( softDepth, gl_FragCoord.xy * softView.zw ).r;
	float z = softView.x * softView.y / ( softView.y - d * ( softView.y - softView.x ) );
	return clamp( ( z - viewZ ) / range, 0.0, 1.0 );
}
`;

/** The composer's colour texture as a target with no depth bound to it, so its depth can be read while it is drawn on. */
export class ColourOnly {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
  private framebuffer: WebGLFramebuffer | null = null;
  private bound: unknown = null;
  private gl: WebGL2RenderingContext | null = null;

  /** Null before the scene has been drawn. Its framebuffer is made again when the texture is (a resize, dynamic resolution). */
  of(renderer: THREE.WebGLRenderer, read: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget | null {
    const texture = (renderer.properties.get(read.texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!texture) return null;
    if (this.bound !== texture) {
      const gl = (this.gl = renderer.getContext() as WebGL2RenderingContext);
      this.framebuffer ??= gl.createFramebuffer();
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      // (three has it, for headsets; its types don't.)
      (renderer as unknown as { setRenderTargetFramebuffer(t: THREE.WebGLRenderTarget, f: WebGLFramebuffer): void }).setRenderTargetFramebuffer(this.target, this.framebuffer);
      this.bound = texture;
    }
    // (Not setSize: that would dispose the target, and the framebuffer with it.)
    this.target.width = read.width;
    this.target.height = read.height;
    this.target.viewport.set(0, 0, read.width, read.height);
    this.target.scissor.set(0, 0, read.width, read.height);
    return this.target;
  }

  dispose(): void {
    if (this.framebuffer) this.gl?.deleteFramebuffer(this.framebuffer);
    this.framebuffer = null;
    this.target.dispose();
  }
}

export class SoftPass extends Pass {
  private readonly colour = new ColourOnly();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    super();
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    if (!read.depthTexture || !softLayer.children.some((c) => c.visible)) return;
    const target = this.colour.of(renderer, read);
    if (!target) return;
    const cam = this.camera as THREE.PerspectiveCamera;
    SOFT_UNIFORMS.softDepth.value = read.depthTexture;
    SOFT_UNIFORMS.softView.value.set(cam.near, cam.far, 1 / read.width, 1 / read.height);
    softLayer.fog = this.scene.fog;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(softLayer, this.camera);
    renderer.autoClear = autoClear;
    SOFT_UNIFORMS.softDepth.value = null;
  }

  override dispose(): void {
    this.colour.dispose();
  }
}
