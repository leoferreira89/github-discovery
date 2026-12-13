// Builds the enemy thugs: Hunyuan3D shape -> texture -> cached as
// images/hunyuan/<name>_baked.glb -> rig + clips (thug_rigged.py) -> KTX2 textures -> Draco geometry
// -> public/models/thug_<name>.glb.
//
//   node tools/blender/build-thugs.mjs [bruiser ...] [--rebake]          (pnpm model:thugs)
//
// Each thug needs images/hunyuan/<name>_shape.glb: Hunyuan3D-2mv from <name>_front/left/back.png, which
// crop_sheet.py cuts from the ChatGPT turnaround sheet in images/thugs/<name>_sheet.png.
// Texture: Hunyuan3D-2.1 PBR paint when images/hunyuan/<name>_painted/mesh.obj exists (../hunyuan3d21/paint_thugs.py,
// thug_painted.py), else the three-view projection bake (thug_hy.py).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** height in metres; weapon: fists (melee grunt) | smg | pistol (gunner); coat: long coat skinning. */
export const THUGS = [
  { name: 'bruiser', height: 1.9, weapon: 'fists' },
  { name: 'dockrat', height: 1.78, weapon: 'fists' },
  { name: 'torpedo', height: 1.82, weapon: 'smg' },
  { name: 'undertaker', height: 1.92, weapon: 'pistol', coat: true },
];

const args = process.argv.slice(2);
const rebake = args.includes('--rebake');
const only = args.filter((a) => !a.startsWith('--'));
const root = resolve(import.meta.dirname, '..', '..');
const hy = join(root, 'tools', 'blender', 'images', 'hunyuan');
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const ktxBin = 'C:/Program Files/KTX-Software/bin';
const env = { ...process.env, PATH: `${process.env.PATH};${ktxBin}` };
const run = (cmd, a) => execFileSync(cmd, a, { stdio: 'inherit', env, cwd: root, shell: cmd === 'npx' });

for (const t of THUGS.filter((t) => !only.length || only.includes(t.name))) {
  const baked = join(hy, `${t.name}_baked.glb`);
  const painted = join(hy, `${t.name}_painted`, 'mesh.obj');
  if (existsSync(painted) && (rebake || !existsSync(baked))) {
    run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/thug_painted.py', '--', t.name, String(t.height), baked]);
  } else if (rebake || !existsSync(baked)) {
    if (!existsSync(join(hy, `${t.name}_shape.glb`))) {
      console.warn(`skipping ${t.name}: no images/hunyuan/${t.name}_shape.glb yet`);
      continue;
    }
    run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/thug_hy.py', '--', t.name, String(t.height), baked]);
  }
  const tmp = mkdtempSync(join(tmpdir(), `thug-${t.name}-`));
  const step = (i) => join(tmp, `${i}.glb`);
  try {
    run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/thug_rigged.py', '--', t.name, t.weapon, step(0), ...(t.coat ? ['--coat'] : [])]);
    run('npx', ['gltf-transform', 'resize', step(0), step(1), '--width', '1024', '--height', '1024']);
    run('npx', ['gltf-transform', 'etc1s', step(1), step(2), '--quality', '200']);
    run('npx', ['gltf-transform', 'draco', step(2), join(root, 'public', 'models', `thug_${t.name}.glb`)]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
