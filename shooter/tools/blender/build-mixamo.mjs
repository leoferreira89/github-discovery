// Builds the thugs and pedestrians from their Mixamo rigs and clips (tools/mocap/mixamo/final/<name>/, the "Final
// animations"): mixamo_rigged.py -> KTX2 textures -> Draco geometry -> public/models/thug_<name>.glb and
// ped_<name>_<role>.glb (the same files the older hand-rigged builds, build-thugs.mjs / build-pedestrians.mjs, made).
//
//   node tools/blender/build-mixamo.mjs [torpedo commuter ...]          (pnpm model:mixamo)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The takedowns a thug suffers (spec 0040), the same five for every man. */
const TAKEN = 'td_unconscious,knocked_back,knocked_stomach,dl_victim_ground,dl_victim_standing';
// The sidesteps and the back step (2026-12-19) are Thomas's clips, on their rigs: a man in a gunfight moves like one.
const MOVES = 'strafe_l,strafe_r,walk_back,';
const GUNMAN = 'idle,walk,run,death,hit,shoot,idle_relaxed,walk_relaxed,' + MOVES + TAKEN;
// The relaxed pair (the undertaker's, retargeted): a calm brawler isn't squared up for a fight (2026-12-18).
const BRAWLER = 'idle,walk,run,death,hit,punch,idle_relaxed,walk_relaxed,' + MOVES + TAKEN;

/** out: the model file; height in metres; prop on the right hand; clips: the files to use from final/<name>/;
 * keyed: name:base:kind clips keyed over them (mixamo_keyed.py). */
export const MODELS = [
  { name: 'bruiser', out: 'thug_bruiser', height: 1.9, clips: BRAWLER },
  { name: 'dockrat', out: 'thug_dockrat', height: 1.78, clips: BRAWLER },
  { name: 'torpedo', out: 'thug_torpedo', height: 1.82, prop: 'thompson', clips: GUNMAN },
  { name: 'undertaker', out: 'thug_undertaker', height: 1.92, prop: 'pistol', clips: GUNMAN },
  { name: 'commuter', out: 'ped_commuter_umbrella', height: 1.8, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'commuter', out: 'ped_commuter_walker', height: 1.8, clips: 'idle,walk,run,cower,sit_chair' },
  { name: 'secretary', out: 'ped_secretary_umbrella', height: 1.68, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'gent', out: 'ped_gent_umbrella', height: 1.76, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'gent', out: 'ped_gent_walker', height: 1.76, clips: 'idle,walk,run,cower,sit_chair' },
  { name: 'cabbie', out: 'ped_cabbie_smoker', height: 1.8, prop: 'cigarette', clips: 'smoke,idle,run,cower' },
  { name: 'singer', out: 'ped_singer_smoker', height: 1.72, prop: 'cigarette', clips: 'smoke,idle,run,cower,sit_chair' },
  { name: 'vagrant', out: 'ped_vagrant_sitter', height: 1.76, prop: 'can', clips: 'sit,cower,idle,run' },
  { name: 'clerk', out: 'ped_clerk_staff', height: 1.74, clips: 'idle,desk,cower' },
  { name: 'bellhop', out: 'ped_bellhop_staff', height: 1.8, clips: 'idle,attend,run,cower' },
  { name: 'operator', out: 'ped_operator_staff', height: 1.66, clips: 'idle,attend,run,cower' },
  { name: 'lady', out: 'ped_lady_smoker', height: 1.68, prop: 'cigarette', clips: 'idle,walk,run,cower,sit_chair' },
  { name: 'maid', out: 'ped_maid_walker', height: 1.62, clips: 'idle,walk,run,cower' },
  // The Last Call's regulars (2026-12-16): Mixamo clips with keyed ones over them (mixamo_keyed.py).
  { name: 'commuter', out: 'ped_commuter_bar', height: 1.8, prop: 'pint', clips: 'idle,sit_chair', keyed: 'idle_hold:idle:hold,wipe:idle:wipe,talk:idle:talk,talk_hold:idle:talk_hold,drink:idle:drink_hold,nod_hold:idle:nod_hold,sit_talk:sit_chair:talk,sit_nod:sit_chair:nod' },
  { name: 'gent', out: 'ped_gent_bar', height: 1.76, prop: 'pint', clips: 'idle,sit_chair', keyed: 'idle_hold:idle:hold,talk_hold:idle:talk_hold,drink:idle:drink_hold,nod_hold:idle:nod_hold,sit_talk:sit_chair:talk,sit_nod:sit_chair:nod' },
  { name: 'cabbie', out: 'ped_cabbie_bar', height: 1.8, prop: 'cigarette', clips: 'smoke,idle', keyed: 'talk:idle:talk,nod:smoke:nod' },
  { name: 'singer', out: 'ped_singer_bar', height: 1.72, prop: 'cigarette', clips: 'sit_chair,idle', keyed: 'sit_look:sit_chair:look' },
  { name: 'vagrant', out: 'ped_vagrant_bar', height: 1.76, prop: 'tumbler', clips: 'idle', keyed: 'drunk_hold:idle:drunk_hold,hiccup:idle:hiccup_hold,stumble:idle:stumble_hold' },
  // More of Delancey's people (spec 0039).
  { name: 'newsboy', out: 'ped_newsboy_walker', height: 1.55, clips: 'idle,walk,run,cower' },
  { name: 'nurse', out: 'ped_nurse_umbrella', height: 1.66, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'sailor', out: 'ped_sailor_walker', height: 1.78, clips: 'idle,walk,run,cower' },
  { name: 'matron', out: 'ped_matron_umbrella', height: 1.6, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'welder', out: 'ped_welder_walker', height: 1.7, clips: 'idle,walk,run,cower' },
  { name: 'courier', out: 'ped_courier_walker', height: 1.74, clips: 'idle,walk,run,cower' },
  { name: 'waitress', out: 'ped_waitress_umbrella', height: 1.64, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'pensioner', out: 'ped_pensioner_umbrella', height: 1.65, prop: 'umbrella', clips: 'idle,walk,run,cower' },
  { name: 'dandy', out: 'ped_dandy_smoker', height: 1.86, prop: 'cigarette', clips: 'smoke,idle,run,cower' },
  { name: 'cook', out: 'ped_cook_smoker', height: 1.78, prop: 'cigarette', clips: 'smoke,idle,run,cower' },
  // The Linden Diner's owner (2026-12-21): the cook behind his counter, wiping it down and talking.
  // Gus (the Linden Diner, 2026-12-21). Cut down after it is built (the diner's copies of the bar's gent and singer too):
  //   npx gltf-transform simplify public/models/ped_cook_diner.glb public/models/ped_cook_diner.glb --ratio 0.25 --error 0.004
  { name: 'cook', out: 'ped_cook_diner', height: 1.78, clips: 'idle', keyed: 'wipe:idle:wipe,talk:idle:talk,nod:idle:nod' },
  // Jack Hart (2026-12-18): his own Mixamo rig and idle; the walk, run, cower and sit are the gent's. Not in a scene yet
  // (he is missing all through chapter 1).
  { name: 'hart', out: 'npc_hart', height: 1.9, clips: 'idle,walk,run,cower,sit_chair' },
  // The Whitlock's patrolmen (2026-12-20): no Mixamo upload (nobody signed in that night); the dockrat's rig fitted to
  // his body and skinned from the dockrat's (patrolman_rig.py writes final/patrolman/idle.fbx; the other clips are the
  // dockrat's own files). Cap, coat and holstered gun are all in his mesh. `talk` for the man at the tape.
  { name: 'patrolman', out: 'police_patrolman', height: 1.82, clips: 'idle,walk,run,death,hit,punch,idle_relaxed,walk_relaxed,' + MOVES.slice(0, -1), keyed: 'talk:idle_relaxed:talk' },
];

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const root = resolve(import.meta.dirname, '..', '..');
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const ktxBin = 'C:/Program Files/KTX-Software/bin';
const env = { ...process.env, PATH: `${process.env.PATH};${ktxBin}` };
const run = (cmd, a) => execFileSync(cmd, a, { stdio: 'inherit', env, cwd: root, shell: cmd === 'npx' });

for (const m of MODELS.filter((m) => !only.length || only.includes(m.name) || only.includes(m.out))) {
  const tmp = mkdtempSync(join(tmpdir(), `mixamo-${m.out}-`));
  const step = (i) => join(tmp, `${i}.glb`);
  try {
    const opts = [`--clips=${m.clips}`, ...(m.prop ? [`--prop=${m.prop}`] : []), ...(m.keyed ? [`--keyed=${m.keyed}`] : [])];
    run(blender, ['-b', '--factory-startup', '-P', 'tools/blender/mixamo_rigged.py', '--', m.name, String(m.height), step(0), ...opts]);
    run('npx', ['gltf-transform', 'resize', step(0), step(1), '--width', '1024', '--height', '1024']);
    run('npx', ['gltf-transform', 'etc1s', step(1), step(2), '--quality', '200']);
    run('npx', ['gltf-transform', 'draco', step(2), join(root, 'public', 'models', `${m.out}.glb`)]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
