/**
 * The WebGPU trial's own little server (spec 0056 §4): builds the trial's two bundles in memory with the esbuild that is
 * already in node_modules and serves them with the game's `public/` files, read-only. Nothing here goes into the game's
 * build, and nothing is written but the shots the page posts to /shot (to docs/specs/0056-shots, p3g-*.png only).
 *
 *   node tools/webgpu-trial/server.mjs [port]     then http://localhost:4310/?v=webgl | webgpu | fallback
 *
 * GET /rebuild builds again. Cross-origin isolated, so performance.now() steps in 5 µs, not 100.
 */
import { createReadStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const pub = join(root, 'public');
const shots = join(root, 'docs', 'specs', '0056-shots');
const port = Number(process.argv[2] ?? 4310);
// pnpm hoists it here (it comes with Vite; the project doesn't list it).
const { build } = createRequire(join(root, 'node_modules', '.pnpm', 'node_modules', 'x.js'))(
  'esbuild',
);

/**
 * In the WebGPU bundle a bare `three` is `three/webgpu`, as three's own examples map it: one copy of the core. That
 * build has no ShaderChunk, UniformsLib or UniformsUtils, which engine modules read as they load: empty stand-ins, so
 * the dock's scenery can be built (nothing that uses them is drawn).
 */
const threeIsWebGPU = {
  name: 'three-is-webgpu',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'shim' }));
    b.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({
      resolveDir: here,
      contents: `export * from 'three/webgpu';
        export const ShaderChunk = {}, UniformsLib = { fog: {} };
        export const UniformsUtils = { merge: (all) => Object.assign({}, ...all), clone: (u) => ({ ...u }) };`,
    }));
  },
};

/** The height fog rewrites three's shader chunks as it loads: left out on both sides, so both draw three's plain fog. */
const plainFog = {
  name: 'plain-fog',
  setup(b) {
    b.onLoad({ filter: /engine[\\/]height-fog\.ts$/ }, () => ({
      contents: `export const FOG_UNIFORMS = { fogHeight: { value: 0 }, fogBase: { value: 0 }, fogFalloff: { value: 0.2 }, fogTime: { value: 0 } };
        export const heightFogFor = () => 0;`,
    }));
  },
};

const bundles = new Map();
const inputs = {};
async function rebuild() {
  const sizes = {};
  for (const [name, plugins] of [
    ['webgl', [plainFog]],
    ['webgpu', [plainFog, threeIsWebGPU]],
  ]) {
    const r = await build({
      entryPoints: [join(here, `${name}.js`)],
      bundle: true,
      format: 'esm',
      target: 'es2022',
      minify: true,
      keepNames: false,
      write: false,
      metafile: true,
      plugins,
      logLevel: 'warning',
      tsconfigRaw: '{}',
    });
    bundles.set(`/${name}.js`, Buffer.from(r.outputFiles[0].contents));
    sizes[name] = r.outputFiles[0].contents.length;
    inputs[name] = Object.keys(r.metafile.inputs);
  }
  return sizes;
}

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
};
const HEAD = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cache-Control': 'no-store',
};

async function serve(req, res) {
  const url = new URL(req.url, `http://localhost:${port}`);
  const path = decodeURIComponent(url.pathname);
  const text = (code, body, type = 'text/plain') =>
    res.writeHead(code, { ...HEAD, 'Content-Type': type }).end(body);
  if (path === '/rebuild') return text(200, JSON.stringify(await rebuild()), 'application/json');
  if (path === '/inputs') return text(200, JSON.stringify(inputs, null, 1), 'application/json');
  if (path === '/shot' && req.method === 'POST') {
    const name = url.searchParams.get('name') ?? '';
    if (!/^p3g-[a-z0-9-]+$/.test(name) || req.headers.origin !== `http://localhost:${port}`)
      return text(400, 'no');
    const parts = [];
    for await (const c of req) parts.push(c);
    await writeFile(join(shots, `${name}.jpg`), Buffer.concat(parts));
    return text(200, 'ok');
  }
  if (bundles.has(path)) return text(200, bundles.get(path), 'text/javascript');
  const file = path === '/' ? join(here, 'index.html') : normalize(join(pub, path));
  if (path !== '/' && !file.startsWith(pub + sep)) return text(404, 'no');
  const s = await stat(file).catch(() => null);
  if (!s?.isFile()) return text(404, 'no');
  // The models may be cached: load times are then the decoders', not the disk's.
  res.writeHead(200, {
    ...HEAD,
    'Cache-Control': path === '/' ? 'no-store' : 'max-age=3600',
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': s.size,
  });
  createReadStream(file).pipe(res);
}

console.log('built', await rebuild());
createServer((req, res) => {
  serve(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e));
  });
}).listen(port, '127.0.0.1', () => console.log(`WebGPU trial on http://localhost:${port}`));
