import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { breathe } from './breathe.js';
import { options, run } from './harness.js';
import { materialsOf } from './scene.js';

/** The trial on WebGLRenderer: three's own bloom and SMAA, and the grade below (webgpu.js has its twin in TSL). */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, exposure: { value: 1.3 }, nonce: { value: 0 } },
  vertexShader:
    'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float exposure;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 aces(vec3 c) {
      const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = I * (c * exposure / 0.6);
      c = O * ((c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081));
      c = clamp(c, 0.0, 1.0);
      return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 shift = c * dot(c, c) * 0.004;
      vec3 col = vec3(aces(texture2D(tDiffuse, vUv + shift).rgb).r, aces(texture2D(tDiffuse, vUv).rgb).g, aces(texture2D(tDiffuse, vUv - shift).rgb).b);
      col = (1.0 - exp(-col * 1.6)) / (1.0 - exp(-1.6));
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, 0.6);
      col *= mix(vec3(0.93, 0.97, 1.04), vec3(1.05, 1.0, 0.91), smoothstep(0.15, 0.75, luma));
      col = clamp((col - 0.5) * 1.05 + 0.5, 0.0, 1.0);
      col = col * col * (3.0 - 2.0 * col) * 0.2 + col * 0.8;
      col = col * 0.96 + vec3(0.035, 0.038, 0.048);
      col *= mix(0.84, 1.0, 1.0 - smoothstep(0.25, 0.95, length(c * vec2(1.0, 0.85))));
      col += (hash(floor(vUv * vec2(${options.w}.0, ${options.h}.0) / 1.5)) - 0.5) * mix(0.03, 0.015, luma);
      gl_FragColor = vec4(col + vec3(${options.nonce.toExponential(9)}), 1.0);
    }`,
};

function salt(m) {
  const n = options.nonce.toExponential(9);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\ntransformed.x += ${n};`,
    );
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>\ngl_FragColor.r += ${n};`,
    );
  };
  m.customProgramCacheKey = () => 'salt';
}

await run({
  async renderer(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: options.power });
    r.setPixelRatio(1);
    r.setSize(options.w, options.h, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    return r;
  },
  async side(renderer, { scene, camera }) {
    if (options.nonce) materialsOf(scene).forEach(salt);
    const gl = renderer.getContext();
    const target = new THREE.WebGLRenderTarget(options.w, options.h, { type: THREE.HalfFloatType });
    const composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(1);
    composer.setSize(options.w, options.h);
    composer.addPass(new RenderPass(scene, camera));
    if (options.post >= 1)
      composer.addPass(
        new UnrealBloomPass(new THREE.Vector2(options.w / 2, options.h / 2), 0.3, 0.4, 0.85),
      );
    const grade = new ShaderPass(new THREE.ShaderMaterial({ ...GRADE, toneMapped: false }));
    composer.addPass(grade);
    if (options.post >= 2) composer.addPass(new SMAAPass());
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const px = new Uint8Array(4);
    let calls = {};
    const frame = () => {
      renderer.info.reset();
      composer.render(1 / 60);
      calls = { ...renderer.info.render };
    };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      frame,
      // readPixels waits for the GPU (gl.finish doesn't, in Chrome).
      sync: async () => {
        renderer.setRenderTarget(null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      },
      async gpuTime() {
        if (!ext) return null;
        const query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        frame();
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        gl.flush();
        const t = performance.now();
        while (
          performance.now() - t < 500 &&
          !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)
        )
          await breathe();
        const bad =
          gl.getParameter(ext.GPU_DISJOINT_EXT) ||
          !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE);
        const ns = bad ? null : gl.getQueryParameter(query, gl.QUERY_RESULT);
        gl.deleteQuery(query);
        return ns === null ? null : ns / 1e6;
      },
      async compile() {
        // For the target it is drawn into: a program's key holds the output's colour space.
        renderer.setRenderTarget(composer.readBuffer);
        await renderer.compileAsync(scene, camera);
        renderer.setRenderTarget(null);
      },
      info: () => ({
        gpu: gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        calls: calls.calls,
        triangles: calls.triangles,
        programs: renderer.info.programs.length,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        compressed: [
          'EXT_texture_compression_bptc',
          'WEBGL_compressed_texture_astc',
          'WEBGL_compressed_texture_etc',
        ].filter((e) => renderer.extensions.has(e)),
        isolated: crossOriginIsolated,
      }),
      renderer,
    };
  },
});
