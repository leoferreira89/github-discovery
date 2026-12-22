import * as THREE from 'three';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { smaa } from 'three/examples/jsm/tsl/display/SMAANode.js';
import {
  clamp,
  dot,
  exp,
  Fn,
  float,
  floor,
  fract,
  length,
  lessThanEqual,
  mat3,
  mix,
  output,
  pass,
  positionLocal,
  pow,
  sin,
  smoothstep,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { options, run } from './harness.js';
import { materialsOf } from './scene.js';

/** The trial on WebGPURenderer, on WebGPU or (?v=fallback) on its WebGL2 backend: the node post stack, the grade in TSL. */
const hash = Fn(([p]) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453)));
const aces = Fn(([linear]) => {
  const I = mat3(
    vec3(0.59719, 0.076, 0.0284),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777),
  );
  const O = mat3(
    vec3(1.60475, -0.10208, -0.00327),
    vec3(-0.53108, 1.10813, -0.07276),
    vec3(-0.07367, -0.00605, 1.07602),
  );
  const a = I.mul(linear.mul(1.3 / 0.6)).toVar();
  const b = a
    .mul(a.add(0.0245786))
    .sub(0.000090537)
    .div(a.mul(a.mul(0.983729).add(0.432951)).add(0.238081));
  const c = clamp(O.mul(b), 0, 1).toVar();
  return mix(
    pow(c, vec3(0.41666)).mul(1.055).sub(0.055),
    c.mul(12.92),
    vec3(lessThanEqual(c, vec3(0.0031308))),
  );
});
const grade = (scene, glow) =>
  Fn(() => {
    const at = uv();
    const c = at.sub(0.5);
    const shift = c.mul(dot(c, c)).mul(0.004);
    const b = glow ? glow.rgb : vec3(0);
    const col = vec3(
      aces(scene.sample(at.add(shift)).rgb.add(b)).r,
      aces(scene.sample(at).rgb.add(b)).g,
      aces(scene.sample(at.sub(shift)).rgb.add(b)).b,
    ).toVar();
    col.assign(
      float(1)
        .sub(exp(col.mul(-1.6)))
        .div(1 - Math.exp(-1.6)),
    );
    const luma = dot(col, vec3(0.299, 0.587, 0.114)).toVar();
    col.assign(mix(vec3(luma), col, 0.6));
    col.mulAssign(mix(vec3(0.93, 0.97, 1.04), vec3(1.05, 1.0, 0.91), smoothstep(0.15, 0.75, luma)));
    col.assign(clamp(col.sub(0.5).mul(1.05).add(0.5), 0, 1));
    col.assign(
      col
        .mul(col)
        .mul(float(3).sub(col.mul(2)))
        .mul(0.2)
        .add(col.mul(0.8)),
    );
    col.assign(col.mul(0.96).add(vec3(0.035, 0.038, 0.048)));
    col.mulAssign(mix(0.84, 1, float(1).sub(smoothstep(0.25, 0.95, length(c.mul(vec2(1, 0.85)))))));
    col.addAssign(
      hash(floor(at.mul(vec2(options.w, options.h)).div(1.5)))
        .sub(0.5)
        .mul(mix(0.03, 0.015, luma)),
    );
    return vec4(col.add(options.nonce), 1);
  })();

await run({
  async renderer(canvas) {
    const r = new THREE.WebGPURenderer({
      canvas,
      antialias: false,
      powerPreference: options.power,
      trackTimestamp: true,
      forceWebGL: options.v === 'fallback',
    });
    r.setPixelRatio(1);
    r.setSize(options.w, options.h, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    await r.init();
    // Frames are stepped by hand here: its own requestAnimationFrame clock would count them wrong.
    r._animation.stop();
    if (options.v === 'webgpu' && !r.backend.isWebGPUBackend)
      throw new Error('fell back to WebGL2');
    return r;
  },
  async side(renderer, world) {
    const { scene, camera } = world;
    if (options.nonce) {
      for (const m of materialsOf(scene)) {
        m.positionNode = positionLocal.add(vec3(options.nonce, 0, 0));
        m.outputNode = output.add(vec4(options.nonce, 0, 0, 0));
      }
    }
    if (options.bundle) {
      // The opaque still scenery that is shown, recorded once (the camera stands still, so its culling never changes).
      const { dock } = world;
      const keep = new Set(dock.keep.filter((o) => !/^dock-slab/.test(o.name)));
      const still = [];
      const walk = (o) => {
        if (!o.visible || keep.has(o)) return;
        if (o.isMesh && !o.material.transparent) still.push(o);
        else o.children.forEach(walk);
      };
      walk(dock.group);
      const group = new THREE.BundleGroup();
      scene.add(group);
      still.forEach((o) => group.attach(o));
      console.info('bundled', still.length);
    }
    const pipeline = new THREE.RenderPipeline(renderer);
    pipeline.outputColorTransform = false; // the grade ends in sRGB
    const scenePass = pass(scene, camera);
    const colour = scenePass.getTextureNode();
    const graded = grade(colour, options.post >= 1 ? bloom(colour, 0.3, 0.4, 0.85) : null);
    pipeline.outputNode = options.post >= 2 ? smaa(graded) : graded;
    const { backend } = renderer;
    const timed = backend.trackTimestamp;
    const gl = backend.isWebGPUBackend ? null : backend.gl;
    const px = new Uint8Array(4);
    let calls = {};
    const frame = () => {
      // What its animation loop does before each frame: without it the per-frame nodes (the scene pass) run only once.
      renderer._nodes.nodeFrame.update();
      renderer.info.frame = renderer._nodes.nodeFrame.frameId;
      renderer.info.reset();
      pipeline.render();
      calls = { ...renderer.info.render };
    };
    // Queries only while a frame's GPU time is asked for: they cost, and WebGLRenderer isn't paying for any.
    backend.trackTimestamp = false;
    const sync = async () => {
      if (gl) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        backend.state.currentBoundFramebuffers = {};
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      } else await backend.device.queue.onSubmittedWorkDone();
    };
    const ad = backend.device?.adapterInfo;
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      frame,
      sync,
      async gpuTime() {
        backend.trackTimestamp = timed;
        frame();
        const t = await renderer.resolveTimestampsAsync('render');
        backend.trackTimestamp = false;
        return t > 0 ? t : null;
      },
      async compile() {
        await scenePass.compileAsync(renderer);
      },
      info: () => ({
        gpu: gl
          ? gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
          : [ad?.vendor, ad?.architecture, ad?.device, ad?.description].join(' | '),
        backend: backend.constructor.name + (backend.isWebGPUBackend ? ' webgpu' : ' webgl2'),
        compat: backend.compatibilityMode,
        timestamps: timed,
        calls: calls.drawCalls,
        passes: calls.frameCalls,
        triangles: calls.triangles,
        memory: { ...renderer.info.memory },
        bc: renderer.hasFeature('texture-compression-bc'),
        isolated: crossOriginIsolated,
      }),
      renderer,
    };
  },
});
