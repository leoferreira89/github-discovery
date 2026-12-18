// Builds the street's pedestrians (spec 0020): Hunyuan3D shape + Hunyuan3D-2.1 paint -> images/hunyuan/<name>_baked.glb
// (thug_painted.py) -> rig, prop and clips for each role (pedestrian_rigged.py) -> KTX2 textures -> Draco geometry
// -> public/models/ped_<name>_<role>.glb.
//
//   node tools/blender/build-pedestrians.mjs [commuter ...] [--rebake]          (pnpm model:pedestrians)
//
// Each needs images/hunyuan/<name>_painted/mesh.obj (../hunyuan3d21/paint_thugs.py on <name>_shape.glb, from
// ../hunyuan3d/gen_thugs.py on the views crop_sheet.py cuts from images/pedestrians/<name>_sheet.png).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** height in metres; roles: one model each; coat: long coat or skirt skinning (not for sitting). */
export const PEDESTRIANS = [
  { name: 'commuter', height: 1.8, roles: ['umbrella', 'walker'], coat: true },
  { name: 'secretary', height: 1.68, roles: ['umbrella'], coat: true },
  { name: 'gent', height: 1.76, roles: ['umbrella', 'walker'], coat: true },
  { name: 'cabbie', height: 1.8, roles: ['smoker'] },
  { name: 'singer', height: 1.72, roles: ['smoker'], coat: true },
  { name: 'vagrant', height: 1.76, roles: ['sitter'] },
  // The Riverside Hotel (spec 0026).
  { name: 'clerk', height: 1.74, roles: ['staff'] },
  { name: 'bellhop', height: 1.8, roles: ['staff'] },
  { name: 'operator', height: 1.66, roles: ['staff'] },
  { name: 'lady', height: 1.68, roles: ['smoker'], coat: true },
  { name: 'maid', height: 1.62, roles: ['walker'], coat: true },
  // More of Delancey's people, so the walkers repeat less (spec 0039).
  { name: 'newsboy', height: 1.55, roles: ['walker'] },
  { name: 'nurse', height: 1.66, roles: ['umbrella'], coat: true },
  { name: 'sailor', height: 1.78, roles: ['walker'] },
  { name: 'matron', height: 1.6, roles: ['umbrella'], coat: true },
  { name: 'welder', height: 1.7, roles: ['walker'] },
  { name: 'courier', height: 1.74, roles: ['walker'], coat: true },
  { name: 'waitress', height: 1.64, roles: ['umbrella'], coat: true },
  { name: 'dandy', height: 1.86, roles: ['smoker'], coat: true },
  { name: 'pensioner', height: 1.65, roles: ['umbrella'], coat: true },
  { name: 'cook', height: 1.78, roles: ['smoker'] },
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

for (const p of PEDESTRIANS.filter((p) => !only.length || only.includes(p.name))) {
  const baked = join(hy, `${p.name}_baked.glb`);
  if (rebake || !existsSync(baked)) {
    if (!existsSync(join(hy, `${p.name}_painted`, 'mesh.obj'))) {
      console.warn(`skipping ${p.name}: no images/hunyuan/${p.name}_painted/mesh.obj yet`);
      continue;
    }
    run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/thug_painted.py', '--', p.name, String(p.height), baked]);
  }
  for (const role of p.roles) {
    const tmp = mkdtempSync(join(tmpdir(), `ped-${p.name}-`));
    const step = (i) => join(tmp, `${i}.glb`);
    try {
      const coat = p.coat && role !== 'sitter' ? ['--coat'] : [];
      run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/pedestrian_rigged.py', '--', p.name, role, step(0), ...coat]);
      run('npx', ['gltf-transform', 'resize', step(0), step(1), '--width', '1024', '--height', '1024']);
      run('npx', ['gltf-transform', 'etc1s', step(1), step(2), '--quality', '200']);
      run('npx', ['gltf-transform', 'draco', step(2), join(root, 'public', 'models', `ped_${p.name}_${role}.glb`)]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}
