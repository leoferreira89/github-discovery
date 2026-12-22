/*
 * Index-only LODs (spec 0056 C7, E2): for each model, a second list of triangles over the SAME vertices, about a third as
 * many. Nothing else is written: the far model draws the original's own vertex buffers, so its skin weights, bind
 * matrices, UVs and normals are the original's by construction, and the original GLB is not touched.
 *
 * Out: public/models/lod/<name>.lod, read by src/.../engine/index-lod.ts. Little-endian:
 *   u32 'LOD1', u32 primitives, then for each: u32 vertices, u32 indices, u32 bytes, f32[9] three of its vertices (first,
 *   middle, last: the reader checks that its decoder gave the same order), the bytes (meshopt's index codec), padded to 4.
 *
 * Run from shooter/: NODE_PATH=node_modules/.pnpm/node_modules node tools/index_lods.cjs [name ...]
 */
const fs = require('fs');
const path = require('path');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { MeshoptSimplifier, MeshoptEncoder } = require('meshoptimizer');
const draco3d = require('draco3dgltf');

const DIR = 'public/models';
const OUT = 'public/models/lod';
/** The share of the triangles kept; the most the shape may move (of the model's size); the smallest worth doing. */
const PEOPLE = { ratio: 0.3, error: 0.01, min: 3000 };
const CARS = { ratio: 0.15, error: 0.01, min: 3000 };

function models() {
  // Those seen out of doors (the rooms' people are never 25 m off).
  const people = fs.readdirSync(DIR).filter((f) => /^(thug|ped|police)_.*\.glb$/.test(f) && !/_(bar|diner|staff)\.|_lady_|_maid_/.test(f)).map((f) => [f, PEOPLE]);
  const cars = fs.readdirSync(path.join(DIR, 'hy')).filter((f) => /^car_.*\.glb$/.test(f)).map((f) => [`hy/${f}`, CARS]);
  return [...people, ...cars];
}

async function main() {
  await MeshoptSimplifier.ready;
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
  const only = process.argv.slice(2);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [file, k] of models()) {
    const name = path.basename(file, '.glb');
    if (only.length && !only.includes(name)) continue;
    const doc = await io.read(path.join(DIR, file));
    const chunks = [];
    const said = [];
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const p of mesh.listPrimitives()) {
        const pos = p.getAttribute('POSITION');
        const nor = p.getAttribute('NORMAL');
        const uv = p.getAttribute('TEXCOORD_0');
        if (!p.getIndices() || p.getIndices().getCount() / 3 < k.min) continue;
        const n = pos.getCount();
        const xyz = new Float32Array(n * 3);
        const extra = new Float32Array(n * 5);
        const el = [];
        for (let i = 0; i < n; i++) {
          pos.getElement(i, el);
          xyz.set(el.slice(0, 3), i * 3);
          if (nor) extra.set(nor.getElement(i, []).slice(0, 3), i * 5);
          if (uv) extra.set(uv.getElement(i, []).slice(0, 2), i * 5 + 3);
        }
        const index = Uint32Array.from(p.getIndices().getArray());
        const target = Math.floor((index.length * k.ratio) / 3) * 3;
        const [low, error] = MeshoptSimplifier.simplifyWithAttributes(index, xyz, 3, extra, 5, [0.3, 0.3, 0.3, 0.6, 0.6], null, target, k.error, []);
        if (low.length > index.length * 0.7) {
          said.push(`${mesh.getName()}: only ${low.length / 3} of ${index.length / 3}, left out`);
          continue;
        }
        const ordered = low;
        if (ordered.some((v) => v >= n)) throw new Error(`${name}: a triangle names a vertex it has not got`);
        const bytes = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ordered.buffer, ordered.byteOffset, ordered.byteLength), ordered.length, 4);
        const head = Buffer.alloc(12 + 36);
        head.writeUInt32LE(n, 0);
        head.writeUInt32LE(ordered.length, 4);
        head.writeUInt32LE(bytes.byteLength, 8);
        [0, n >> 1, n - 1].forEach((v, i) => [0, 1, 2].forEach((c) => head.writeFloatLE(xyz[v * 3 + c], 12 + (i * 3 + c) * 4)));
        chunks.push(Buffer.concat([head, Buffer.from(bytes), Buffer.alloc((4 - (bytes.byteLength % 4)) % 4)]));
        const used = new Set(ordered).size;
        said.push(`${index.length / 3} -> ${ordered.length / 3} tris, ${n} -> ${used} verts, error ${error.toFixed(4)}`);
      }
    }
    if (chunks.length) {
      const top = Buffer.alloc(8);
      top.write('LOD1', 0, 'ascii');
      top.writeUInt32LE(chunks.length, 4);
      fs.writeFileSync(path.join(OUT, `${name}.lod`), Buffer.concat([top, ...chunks]));
    }
    console.log(`${name}: ${said.join('; ') || 'nothing big enough'}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
