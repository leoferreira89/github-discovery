import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * The loader for the Hunyuan props (spec 0056 M1): Draco geometry and KTX2 textures (ETC1S albedo), so a prop's
 * 1024² map stays compressed on the GPU (~0.7 MB, not 5.6 MB as a JPEG). One pair of decoders for every prop: each
 * runs WASM workers, and one pair a model ran the browser out of WASM memory once (arena.ts). The arena hands over the
 * renderer first thing, so the KTX2 transcoder knows what the GPU takes; a GLB without KTX2 loads as before.
 */
let renderer: THREE.WebGLRenderer | null = null;
let shared: GLTFLoader | null = null;

/** Called once by the arena, before any prop loads. */
export function setPropRenderer(r: THREE.WebGLRenderer): void {
  if (renderer === r) return;
  renderer = r;
  shared = null;
}

/** The shared GLTF loader for props. */
export function propLoader(): GLTFLoader {
  if (shared) return shared;
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('draco/'));
  if (renderer) loader.setKTX2Loader(new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer));
  shared = loader;
  return loader;
}
