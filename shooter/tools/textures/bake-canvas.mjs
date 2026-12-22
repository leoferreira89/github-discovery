// Spec 0056 M1: bakes the game's big canvas textures to KTX2 (public/textures/baked + manifest.json), so they load
// compressed and nothing is painted at start. The canvases stay the source: map/baked-textures.ts falls back to them.
//
// The painting is the game's own (there is no canvas in node), so the capture runs in the dev browser:
//   1. node tools/textures/bake-canvas.mjs            (from shooter; listens on http://localhost:4299)
//   2. open http://localhost:4200/?canvas             (?canvas: every painter paints, and records what it painted)
//   3. wait for the title screen, then paste tools/textures/capture-snippet.js into the console
//      (it posts each painted canvas over 256², with its sampler, to this server)
//   4. the server encodes each with toktx as it comes in, writes the manifest when the snippet says done, and exits.
// ETC1S for colour and data (~1 byte a pixel on the GPU as BC7, a quarter of the canvas), UASTC for normal maps and
// lettering. The canvas's flipY is baked into the rows (a compressed texture can't be flipped on upload).
// Needs KTX-Software (toktx) at its default place.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = join(root, 'public/textures/baked');
const tmp = join(root, 'tools/textures/.bake-tmp');
const toktx = 'C:/Program Files/KTX-Software/bin/toktx.exe';
/** Keys with lettering: UASTC, so the letters stay sharp. */
const LETTERING = new Set(['dock:171', 'wl:371', 'wl:431']);

mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });
const manifestPath = join(out, 'manifest.json');
let manifest = {};
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch {
  manifest = {};
}

const fileOf = (key) => key.replace(/[^a-z0-9]+/gi, '_') + '.ktx2';

function encode(key, meta, png) {
  const file = fileOf(key);
  const src = join(tmp, file.replace('.ktx2', '.png'));
  writeFileSync(src, png);
  const uastc = meta.normal || LETTERING.has(key);
  // (toktx 4.4.2 rejects its own --wmode, so the mips are filtered clamped: a repeat's seam shows, faintly, far off only.)
  const args = ['--t2', '--genmipmap'];
  args.push('--assign_oetf', meta.srgb ? 'srgb' : 'linear');
  if (!meta.srgb) args.push('--assign_primaries', 'none');
  if (uastc) args.push('--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', '1.0', '--zcmp', '18');
  else args.push('--encode', 'etc1s', '--clevel', '2', '--qlevel', '200');
  if (meta.flipY) args.push('--lower_left_maps_to_s0t0');
  args.push(join(out, file), src);
  execFileSync(toktx, args, { stdio: 'inherit' });
  rmSync(src);
  manifest[key] = { file, srgb: meta.srgb, wrapS: meta.wrapS, wrapT: meta.wrapT, anisotropy: meta.anisotropy, mips: meta.mips };
  const kb = (statSync(join(out, file)).size / 1024).toFixed(0);
  console.log(`${uastc ? 'uastc' : 'etc1s'} ${key} ${meta.w}x${meta.h} -> ${file} ${kb} KB`);
}

// --serve: only serve public/textures/baked (CORS) on :4298, to try the files before the dev server picks the folder
// up: open http://localhost:4200/?baked=http://localhost:4298/
if (process.argv.includes('--serve')) {
  createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      res.end(readFileSync(join(out, new URL(req.url, 'http://localhost').pathname.replace(/^\/+/, '').replace(/\.\./g, ''))));
    } catch {
      res.statusCode = 404;
      res.end();
    }
  }).listen(4298, () => console.log('serving public/textures/baked on http://localhost:4298/'));
} else startBake();

function startBake() {
const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.end();
  const url = new URL(req.url, 'http://localhost');
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    try {
      if (url.pathname === '/tex') {
        const meta = JSON.parse(url.searchParams.get('meta'));
        encode(url.searchParams.get('key'), meta, Buffer.concat(chunks));
        res.end('ok');
      } else if (url.pathname === '/done') {
        writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
        rmSync(tmp, { recursive: true, force: true });
        console.log(`manifest: ${Object.keys(manifest).length} textures`);
        res.end('ok');
        server.close();
      } else res.end('?');
    } catch (err) {
      console.error(err);
      res.statusCode = 500;
      res.end(String(err));
    }
  });
});
server.listen(4299, () => console.log('bake-canvas: listening on http://localhost:4299; open the game with ?canvas'));
}
