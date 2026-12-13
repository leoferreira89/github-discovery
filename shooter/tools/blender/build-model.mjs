// Builds a game-ready building model: Blender bake (lossless) -> KTX2 textures -> Draco geometry.
//
//   node tools/blender/build-model.mjs gunsmith [hotel ...]     (pnpm model <name> / pnpm models for all)
//
// Needs Blender 5.x and KTX-Software (toktx) installed. KTX2 textures stay compressed on the GPU (4-8x less video
// memory than PNG/WebP, which the GPU unpacks to full RGBA) — what lets a whole street of these buildings fit.
// Normal maps use UASTC (high quality); everything else ETC1S (smallest).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const names = process.argv.slice(2);
if (!names.length) throw new Error('usage: node tools/blender/build-model.mjs <model name, e.g. gunsmith> [...]');

const root = resolve(import.meta.dirname, '..', '..');
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const ktxBin = 'C:/Program Files/KTX-Software/bin';
const env = { ...process.env, PATH: `${process.env.PATH};${ktxBin}` };
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', env, cwd: root, shell: cmd === 'npx' });

for (const name of names) {
  const tmp = mkdtempSync(join(tmpdir(), `model-${name}-`));
  const step = (i) => join(tmp, `${i}.glb`);
  try {
    if (!existsSync(blender)) throw new Error(`Blender not found at ${blender} (set BLENDER)`);
    // A building without its own script is one of the closed stores in stores.py.
    const own = existsSync(join(root, 'tools', 'blender', `${name}.py`));
    const script = own ? `tools/blender/${name}.py` : 'tools/blender/stores.py';
    run(blender, ['-b', '--factory-startup', '-P', script, '--', step(0), '--raw', ...(own ? [] : [`--store=${name}`])]);
    run('npx', ['gltf-transform', 'resize', step(0), step(1), '--pattern', 'brick_normal', '--width', '512', '--height', '512']);
    run('npx', ['gltf-transform', 'uastc', step(1), step(2), '--slots', 'normalTexture', '--level', '2', '--rdo', '--rdo-lambda', '2', '--zstd', '18']);
    run('npx', ['gltf-transform', 'etc1s', step(2), step(3), '--quality', '200']);
    run('npx', ['gltf-transform', 'draco', step(3), join(root, 'public', 'models', `${name}.glb`)]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
