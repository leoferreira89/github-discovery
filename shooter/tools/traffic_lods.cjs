/*
 * The Whitlock's traffic (map 3, whitlock-city-streets.ts): far-LODs of the painted cars (public/models/hy/car_*.glb,
 * 12-24k triangles each; the 1940s fleet since 2026-12-22) for the streets round the map, seen from the roofs 15..60 m off. Each is welded, simplified to
 * about TARGET triangles, its paint texture sampled into vertex colours (the city's shader has no textures), the UVs and
 * the texture dropped, Draco'd. Out: public/models/hy/whitlock/traffic_<name>.glb.
 *
 * Run from shooter/: NODE_PATH=node_modules/.pnpm/node_modules node tools/traffic_lods.cjs
 */
const path = require('path');
const { NodeIO } = require('@gltf-transform/core');
const { KHRDracoMeshCompression, ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { weld, simplify, dedup, prune } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const draco3d = require('draco3dgltf');
const sharp = require('sharp');

const CARS = ['car_sedan40', 'car_coupe40', 'car_taxi40', 'car_van40', 'car_truck40'];
const TARGET = 1100;
const SRC = 'public/models/hy';
const OUT = 'public/models/hy/whitlock';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

async function main() {
  await MeshoptSimplifier.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule() });
  for (const name of CARS) {
    const doc = await io.read(path.join(SRC, `${name}.glb`));
    const root = doc.getRoot();
    // The texture, decoded once (RGBA), before the UVs go.
    const prim0 = root.listMeshes()[0].listPrimitives()[0];
    const tex = prim0.getMaterial()?.getBaseColorTexture();
    let img = null;
    if (tex) {
      const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      img = { data, w: info.width, h: info.height };
    }
    let before = 0;
    for (const m of root.listMeshes()) for (const p of m.listPrimitives()) before += p.getIndices().getCount() / 3;
    // Each source vertex's colour (a 5×5 texel patch round its UV), kept with its position for the lookup after.
    const src = [];
    for (const m of root.listMeshes()) {
      for (const p of m.listPrimitives()) {
        const uv = p.getAttribute('TEXCOORD_0');
        const pos = p.getAttribute('POSITION');
        const a = [0, 0, 0];
        const t = [0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, a);
          let r = 0.3, g = 0.3, b = 0.3;
          if (img && uv) {
            uv.getElement(i, t);
            const cx = Math.floor((((t[0] % 1) + 1) % 1) * img.w);
            const cy = Math.floor((((t[1] % 1) + 1) % 1) * img.h);
            r = g = b = 0;
            let k = 0;
            for (let dy = -2; dy <= 2; dy += 2) {
              for (let dx = -2; dx <= 2; dx += 2) {
                const x = Math.min(img.w - 1, Math.max(0, cx + dx));
                const y = Math.min(img.h - 1, Math.max(0, cy + dy));
                const o = (y * img.w + x) * 4;
                r += img.data[o] / 255;
                g += img.data[o + 1] / 255;
                b += img.data[o + 2] / 255;
                k++;
              }
            }
            r /= k;
            g /= k;
            b /= k;
          }
          src.push([a[0], a[1], a[2], toLinear(r), toLinear(g), toLinear(b)]);
        }
        // Only the shape goes on: no seams in the way of the simplifier.
        for (const s of p.listSemantics()) if (s !== 'POSITION') p.setAttribute(s, null);
      }
    }
    // A grid over the source vertices, for the nearest one to each new vertex.
    const CELL = 0.08;
    const grid = new Map();
    const key = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
    for (const v of src) {
      const k = key(v[0], v[1], v[2]);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(v);
    }
    const nearest = (x, y, z) => {
      let best = null;
      let bd = Infinity;
      for (let r = 1; r <= 4 && !best; r++) {
        const ix = Math.floor(x / CELL), iy = Math.floor(y / CELL), iz = Math.floor(z / CELL);
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
          for (const v of grid.get(`${ix + a},${iy + b},${iz + c}`) ?? []) {
            const d = (v[0] - x) ** 2 + (v[1] - y) ** 2 + (v[2] - z) ** 2;
            if (d < bd) {
              bd = d;
              best = v;
            }
          }
        }
      }
      return best ?? [0, 0, 0, 0.1, 0.1, 0.1];
    };
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: TARGET / before, error: 0.05, lockBorder: false }));
    let after = 0;
    for (const m of root.listMeshes()) {
      for (const p of m.listPrimitives()) {
        after += p.getIndices().getCount() / 3;
        const pos = p.getAttribute('POSITION');
        const n = pos.getCount();
        const col = new Float32Array(n * 3);
        const a = [0, 0, 0];
        for (let i = 0; i < n; i++) {
          pos.getElement(i, a);
          const v = nearest(a[0], a[1], a[2]);
          col[i * 3] = v[3];
          col[i * 3 + 1] = v[4];
          col[i * 3 + 2] = v[5];
        }
        p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(col).setBuffer(root.listBuffers()[0]));
        const mat = p.getMaterial();
        if (mat) mat.setBaseColorTexture(null);
      }
    }
    for (const t of root.listTextures()) t.dispose();
    await doc.transform(prune(), dedup());
    doc.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER });
    const out = path.join(OUT, `traffic_${name.replace('car_', '')}.glb`);
    await io.write(out, doc);
    console.log(`${name}: ${before} -> ${after} triangles -> ${out}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
