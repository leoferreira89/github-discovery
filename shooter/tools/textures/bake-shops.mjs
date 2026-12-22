// Spec 0056, shop interiors: takes the pictures of the rooms seen through Delancey's shop windows again
// (map/shop-interiors.ts, map/shop-capture.ts). Run it after changing Morelli's, the agency's office, the Riverside's
// lobby or the Last Call, or who is in them. The dev server must be up (localhost:4200). From shooter:
//   1. node tools/textures/bake-shops.mjs        (listens on http://localhost:4297)
//   2. open http://localhost:4200/?shopbake      (it starts the game, visits the rooms, posts the atlas: about 40 s)
// The tool writes public/textures/baked/shop_interiors.ktx2 and its line in manifest.json, then ends. Reload the game.
// `--keep-png` leaves the atlas's PNG in tools/textures/.bake-tmp to look at.
// Needs KTX-Software (toktx) at its default place.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '../..');
const out = join(root, 'public/textures/baked');
const tmp = join(root, 'tools/textures/.bake-tmp');
const toktx = 'C:/Program Files/KTX-Software/bin/toktx.exe';

/** RGBA as it is (a canvas would multiply the colour by the alpha, which is depth here). */
function png(w, h, rgba) {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(rows, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (type, body) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(b) >>> 0);
    return Buffer.concat([len, b, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function write(key, w, h, rgba) {
  if (rgba.length !== w * h * 4) throw new Error(`${rgba.length} bytes for ${w}x${h}`);
  mkdirSync(tmp, { recursive: true });
  const src = join(tmp, `${key}.png`);
  const file = `${key}.ktx2`;
  writeFileSync(src, png(w, h, rgba));
  // Encoded beside the atlas and copied in whole: the dev server watches public/, and falls over a file held open.
  // (The first row is v 0 already: no flip.)
  const made = join(tmp, file);
  execFileSync(toktx, ['--t2', '--genmipmap', '--assign_oetf', 'srgb', '--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', '2.0', '--zcmp', '19', made, src], { stdio: 'inherit' });
  copyFileSync(made, join(out, file));
  rmSync(made);
  if (!process.argv.includes('--keep-png')) rmSync(src);
  const manifestPath = join(out, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest[key] = { file, srgb: true, wrapS: 1001, wrapT: 1001, anisotropy: 1, mips: true };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  return `${file} ${w}x${h}, ${(statSync(join(out, file)).size / 1024).toFixed(0)} KB`;
}

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method !== 'POST') return res.end();
  const q = new URL(req.url, 'http://localhost').searchParams;
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    try {
      const said = write(q.get('key').replace(/[^a-z0-9_]/gi, ''), Number(q.get('w')), Number(q.get('h')), Buffer.concat(chunks));
      console.log(said);
      res.end(said, () => process.exit(0));
    } catch (err) {
      console.error(err);
      res.statusCode = 500;
      res.end(String(err));
    }
  });
});
server.listen(4297, () => console.log('bake-shops: open http://localhost:4200/?shopbake'));
