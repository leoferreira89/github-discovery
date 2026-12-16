import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { propPlacer } from '../office';
import { plasterTexture, planksTexture } from '../office-textures';
import { Room, RoomKit } from './room-kit';
import { tagInteractable } from '../../interact-highlight';

/**
 * Hart's room (2026-12-15), behind the door marked M. HART, PRIVATE in the office: unlocked with the spare key the
 * barman at the Last Call kept under his till. Small, shut up, no window: where Hart has been sleeping on the case.
 * His own case board on the north wall (the clue: what Hart was chasing, and the photograph that makes no sense),
 * the cot he slept on, his desk with the drawer, the ashtray full of cigars.
 *
 *             north: the case board
 *   ┌──────────────────────────────┐
 *   │        ░░░ case board ░░░    │
 *   ▒ door (to the office)   desk  │
 *   │                        chair │
 *   │ ══ cot ══          coat hook │
 *   └──────────────────────────────┘
 */

export const HARTS_ROOM_ORIGIN = { x: -49, z: -260 } as const;
const W = 4.2;
const D = 3.6;
const H = 3.4;
const N = -D / 2;
const S = D / 2;
const Wst = -W / 2;
const E = W / 2;
const DOOR_Z = 0.2;

const at = (x: number, z: number) => ({ x: HARTS_ROOM_ORIGIN.x + x, z: HARTS_ROOM_ORIGIN.z + z });

export const HARTS_ROOM_SPOTS = {
  /** In from the office, looking at the board. */
  arrive: { ...at(Wst + 0.75, DOOR_Z), yaw: -0.75 },
  door: at(Wst + 0.4, DOOR_Z),
  board: at(-0.2, N + 0.75),
  drawer: at(E - 0.75, -0.35),
  cot: at(-0.9, S - 0.85),
} as const;

/** Hart's case board, painted (the clue's picture too). */
export const HARTS_BOARD_PICTURE = 'clues/hart_board.webp';

export function buildHartsRoom(bag: ResourceBag): Room {
  const k = new RoomKit(bag, HARTS_ROOM_ORIGIN, W, D, H);
  const g = k.group;
  const darkWood = k.std(0x2a1a10, 0.55);

  // ------------------------------------------------------------ the shell: the office's boards and plaster, dingier
  const planks = bag.track(planksTexture());
  planks.wrapS = planks.wrapT = THREE.RepeatWrapping;
  planks.repeat.set(W / 2.4, D / 2.4);
  k.floor(k.std(0xcfc2b0, 0.55, 0, { map: planks }));
  k.ceiling(k.std(0xc8bea8, 0.9));
  k.lid();
  const plasterTex = bag.track(plasterTexture());
  plasterTex.wrapS = plasterTex.wrapT = THREE.RepeatWrapping;
  const plaster = k.std(0xd8ccb2, 0.92, 0, { map: plasterTex });
  const wains = { mat: k.std(0x3a2416, 0.55), trim: darkWood, height: 1.0 };
  for (const side of ['n', 's', 'e', 'w'] as const) k.wall(side, plaster, [], wains);
  k.door('w', DOOR_Z, k.std(0x4a2e1a, 0.6), darkWood);

  // ------------------------------------------------------------ the case board
  const board = k.onWall('n', -0.2);
  k.block(board, darkWood, 2.5, 1.45, 0.05, 0, 1.025, 0.025);
  const boardTex = new THREE.TextureLoader().load(HARTS_BOARD_PICTURE, (t) => (t.colorSpace = THREE.SRGBColorSpace));
  bag.track(boardTex);
  k.plane(board, k.std(0xffffff, 0.85, 0, { map: boardTex }), 2.4, 1.35, 0, 1.75, 0.055);
  // A lamp clamped over it, the way Hart worked at night.
  k.block(board, k.std(0x2a3a2a, 0.4, 0.5), 0.3, 0.14, 0.18, 0.9, 2.55, 0.18);
  const spot = new THREE.SpotLight(0xffe0b0, 9, 4, 0.9, 0.6, 1.3);
  k.addLight(spot, -0.2 + 0.9, 2.5, N + 0.3);
  spot.target.position.set(-0.2, 1.6, N);
  g.add(spot.target);

  // ------------------------------------------------------------ the desk, the chair, the lamp: the office's props
  const { prop, load } = propPlacer(k, bag);
  prop('desk', E - 0.48, -0.35, -Math.PI / 2);
  // The drawer's brass pull on the desk's front, toward the chair (spec 0034 §4): light on the dark wood.
  {
    const front = k.piece(E - 0.48, -0.35, -Math.PI / 2);
    const pull = k.block(front, k.std(0xa8844a, 0.35, 0.8), 0.14, 0.025, 0.02, 0, 0.62, 0.46);
    pull.castShadow = false;
    tagInteractable('hartsDrawer', pull);
  }
  prop('chair', E - 1.35, -0.35, Math.PI / 2);
  prop('lamp', E - 0.3, -0.85, -Math.PI / 2, 0.78, false);
  prop('cabinet', Wst + 0.37, N + 0.5, Math.PI / 2);
  load();
  // The ashtray, full: cigar ends, three nights of them.
  k.rod(g, k.std(0x9aa4a8, 0.15, 0.3, { transparent: true, opacity: 0.7 }), 0.09, 0.03, E - 0.5, 0.78, 0.2);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = k.rod(g, k.std(0x4a3020, 0.9), 0.012, 0.07, E - 0.5 + Math.cos(a) * 0.04, 0.8, 0.2 + Math.sin(a) * 0.04);
    c.rotation.z = Math.PI / 2;
    c.rotation.y = a;
  }
  // Papers squared away, a pen across them: Hart is neat even here.
  k.block(g, k.std(0xe8e0cc, 0.95), 0.3, 0.02, 0.4, E - 0.45, 0.78, -0.25);
  k.rod(g, k.std(0x111111, 0.3, 0.4), 0.006, 0.14, E - 0.45, 0.8, -0.25).rotation.x = Math.PI / 2;

  // ------------------------------------------------------------ the cot, the coat hook
  const cot = k.piece(-0.9, S - 0.45);
  const iron = k.std(0x2a2a2a, 0.4, 0.6);
  k.block(cot, iron, 1.9, 0.04, 0.75, 0, 0.38, 0);
  for (const [x, z] of [[-0.9, -0.33], [0.9, -0.33], [-0.9, 0.33], [0.9, 0.33]]) k.block(cot, iron, 0.04, 0.38, 0.04, x, 0, z);
  k.block(cot, k.std(0x5a5446, 0.95), 1.86, 0.1, 0.72, 0, 0.42, 0);
  const blanket = k.block(cot, k.std(0x3a4a3a, 0.95), 1.2, 0.05, 0.8, 0.25, 0.52, 0.02);
  blanket.rotation.y = 0.06; // thrown back
  k.block(cot, k.std(0xe8e2d4, 0.95), 0.5, 0.1, 0.36, -0.65, 0.52, 0);
  k.solid(-1.9, 0.1, S - 0.85, S, 0, 0.6);
  // The hook: his hat's gone with him, the coat too. Only the hanger.
  const hook = k.onWall('e', 1.2);
  k.block(hook, darkWood, 0.3, 0.06, 0.04, 0, 1.75, 0.02);
  k.block(hook, k.std(0xb08a4a, 0.35, 0.8), 0.02, 0.08, 0.08, 0, 1.68, 0.06);

  // ------------------------------------------------------------ light: the bulb, low
  k.bulb(0, 0, 0.75, 0xffd9a0, 5, 4.5);
  k.addLight(new THREE.PointLight(0xffe8c8, 2, 6, 1.2), -1.2, 2.4, 0.8);

  return k.finish();
}
