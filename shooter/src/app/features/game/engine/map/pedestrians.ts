import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BODY_FAR } from '../character-lod';
import { dressCharacter, ownLight } from '../character-look';
import { farModels, loadLods, lodName } from '../index-lod';
import { Aabb, Vec2 } from '../collision';
import { voiceSlug } from '../sound-bank';
import { collisionBoxes, CURB, FRONT, SIDE_STREET, SUBWAY, SUBWAY_BOX, streetFloorY } from './layout';

/**
 * Vesper wakes at 23:47 (spec 0020): the night is the city's working day, so Delancey has people on it. Walkers under
 * umbrellas go the length of the street (and round the corner into the side street); smokers stand by the bar and the
 * jazz club; a man sits in the diner's doorway. Gunfire scatters them, and they come back when it's been quiet a while.
 *
 * Models: tools/blender/pedestrian_rigged.py (`pnpm model:pedestrians`). Until they load, nobody is out.
 */
export type PedRole = 'walker' | 'umbrella' | 'smoker' | 'sitter' | 'staff' | 'bar';

export interface PedSpec {
  name: string;
  role: PedRole;
  url: string;
  /** Only ever inside (the Riverside's people, spec 0026): never sent out walking the street. */
  indoor?: boolean;
}

export const PEDESTRIANS: readonly PedSpec[] = [
  { name: 'commuter', role: 'umbrella', url: 'models/ped_commuter_umbrella.glb' },
  { name: 'commuter', role: 'walker', url: 'models/ped_commuter_walker.glb' },
  { name: 'secretary', role: 'umbrella', url: 'models/ped_secretary_umbrella.glb' },
  { name: 'gent', role: 'umbrella', url: 'models/ped_gent_umbrella.glb' },
  { name: 'gent', role: 'walker', url: 'models/ped_gent_walker.glb' },
  { name: 'cabbie', role: 'smoker', url: 'models/ped_cabbie_smoker.glb' },
  { name: 'singer', role: 'smoker', url: 'models/ped_singer_smoker.glb' },
  { name: 'vagrant', role: 'sitter', url: 'models/ped_vagrant_sitter.glb' },
  // More of Delancey's people, so the walkers repeat less (spec 0039).
  { name: 'newsboy', role: 'walker', url: 'models/ped_newsboy_walker.glb' },
  { name: 'nurse', role: 'umbrella', url: 'models/ped_nurse_umbrella.glb' },
  { name: 'sailor', role: 'walker', url: 'models/ped_sailor_walker.glb' },
  { name: 'matron', role: 'umbrella', url: 'models/ped_matron_umbrella.glb' },
  { name: 'welder', role: 'walker', url: 'models/ped_welder_walker.glb' },
  { name: 'courier', role: 'walker', url: 'models/ped_courier_walker.glb' },
  { name: 'waitress', role: 'umbrella', url: 'models/ped_waitress_umbrella.glb' },
  { name: 'pensioner', role: 'umbrella', url: 'models/ped_pensioner_umbrella.glb' },
  { name: 'dandy', role: 'smoker', url: 'models/ped_dandy_smoker.glb' },
  { name: 'cook', role: 'smoker', url: 'models/ped_cook_smoker.glb' },
  // The Riverside Hotel's night (spec 0026).
  { name: 'clerk', role: 'staff', url: 'models/ped_clerk_staff.glb', indoor: true },
  { name: 'bellhop', role: 'staff', url: 'models/ped_bellhop_staff.glb', indoor: true },
  { name: 'operator', role: 'staff', url: 'models/ped_operator_staff.glb', indoor: true },
  { name: 'lady', role: 'smoker', url: 'models/ped_lady_smoker.glb', indoor: true },
  { name: 'maid', role: 'walker', url: 'models/ped_maid_walker.glb', indoor: true },
  // The Last Call's regulars (2026-12-16): drinking, talking, the drunk at the dartboard.
  { name: 'commuter', role: 'bar', url: 'models/ped_commuter_bar.glb', indoor: true },
  { name: 'gent', role: 'bar', url: 'models/ped_gent_bar.glb', indoor: true },
  { name: 'cabbie', role: 'bar', url: 'models/ped_cabbie_bar.glb', indoor: true },
  { name: 'singer', role: 'bar', url: 'models/ped_singer_bar.glb', indoor: true },
  { name: 'vagrant', role: 'bar', url: 'models/ped_vagrant_bar.glb', indoor: true },
];

/** Where someone stands or sits, and who (yaw as three.js: forward = (-sin, -cos); 0 faces north, π south). */
export interface PedSpot {
  x: number;
  z: number;
  yaw: number;
  name: string;
  role: PedRole;
}

/** The south row's fronts are at z = FRONT, the north row's at -FRONT. Clear of the doors' prompts and the lookouts. */
export const PED_SPOTS: readonly PedSpot[] = [
  { x: 9.2, z: FRONT - 0.55, yaw: 0.35, name: 'cabbie', role: 'smoker' }, // by the Last Call
  { x: -9.5, z: FRONT - 0.5, yaw: -0.3, name: 'singer', role: 'smoker' }, // the jazz club's side door
  { x: -30.5, z: FRONT - 0.42, yaw: 0, name: 'vagrant', role: 'sitter' }, // the diner's doorway
  { x: -24, z: FRONT - 0.5, yaw: -0.25, name: 'cook', role: 'smoker' }, // the diner's kitchen end, on his break
  { x: -4.5, z: FRONT - 0.55, yaw: 0.2, name: 'dandy', role: 'smoker' }, // the jazz club's front
];

/** How far a walker may stray either side of its route (m), per stretch. */
const DELANCEY_WALK = 9.2;
const WEST_WALK_X = -98;
const SIDE_WEST_X = SIDE_STREET.x - SIDE_STREET.half - SIDE_STREET.walk / 2;
const SIDE_EAST_X = SIDE_STREET.x + SIDE_STREET.half + SIDE_STREET.walk / 2;

/**
 * The walkers' routes: each sidewalk from the avenue corner to the side street, which they go down into the fog. The
 * north one crosses Delancey at the side street's mouth (the cars stop for them).
 */
export const PED_ROUTES: readonly (readonly Vec2[])[] = [
  [
    { x: WEST_WALK_X, z: -28 },
    { x: WEST_WALK_X, z: -DELANCEY_WALK },
    { x: SIDE_EAST_X, z: -DELANCEY_WALK },
    { x: SIDE_EAST_X, z: 70 },
  ],
  [
    { x: WEST_WALK_X, z: 30 },
    { x: WEST_WALK_X, z: DELANCEY_WALK },
    { x: SIDE_WEST_X, z: DELANCEY_WALK },
    { x: SIDE_WEST_X, z: 70 },
  ],
];

/** Out of the subway's passage (spec 0021), up the stairs and onto the north walk, one way or the other. */
const SUBWAY_MID_Z = (SUBWAY.z0 + SUBWAY.z1) / 2 + 0.25;
const SUBWAY_EXIT: readonly Vec2[] = [
  { x: SUBWAY.passageX + 1.3, z: SUBWAY_MID_Z },
  { x: SUBWAY.x1 + 0.3, z: SUBWAY_MID_Z },
  { x: SUBWAY.x1 + 1.3, z: -DELANCEY_WALK },
];
export const SUBWAY_ROUTES: readonly (readonly Vec2[])[] = [
  [...SUBWAY_EXIT, { x: SIDE_EAST_X, z: -DELANCEY_WALK }, { x: SIDE_EAST_X, z: 70 }],
  [...SUBWAY_EXIT, { x: WEST_WALK_X, z: -DELANCEY_WALK }, { x: WEST_WALK_X, z: -28 }],
];
/** How far along a subway route the stairs end (to the top landing and a step beyond). */
const SUBWAY_STAIRS = SUBWAY.x1 + 0.3 - (SUBWAY.passageX + 1.3);

/** A polyline walked by distance: point, direction, and how wide the walk is there. */
export class Route {
  readonly length: number;
  private readonly cum: number[] = [0];

  constructor(
    readonly points: readonly Vec2[],
    /** Subway routes: how far from the start the stairs go (the stairwell's railings don't stop them there). */
    readonly stairs = 0,
  ) {
    for (let i = 1; i < points.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  /** Point and unit direction at distance s (clamped to the ends). */
  at(s: number, out: { x: number; z: number; dx: number; dz: number }): void {
    const d = Math.min(Math.max(s, 0), this.length);
    let i = 1;
    while (i < this.points.length - 1 && this.cum[i] < d) i++;
    const a = this.points[i - 1];
    const b = this.points[i];
    const seg = this.cum[i] - this.cum[i - 1] || 1;
    const t = (d - this.cum[i - 1]) / seg;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.dx = (b.x - a.x) / seg;
    out.dz = (b.z - a.z) / seg;
  }

  /** Distance along the route of the nearest point to (x, z). */
  project(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const len2 = vx * vx + vz * vz || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * vx + (z - a.z) * vz) / len2));
      const px = a.x + vx * t - x;
      const pz = a.z + vz * t - z;
      const d = px * px + pz * pz;
      if (d < bestD) {
        bestD = d;
        best = this.cum[i - 1] + t * Math.sqrt(len2);
      }
    }
    return best;
  }
}

/** Half the width a walker may use at a point: the sidewalks, the side street's narrow ones, the road crossing. */
export function walkHalfWidth(x: number, z: number): number {
  if (x < SUBWAY.x1 + 0.4 && x > SUBWAY.passageX && z > SUBWAY.z0 && z < SUBWAY.z1) return 0.3; // down the stairs
  if (Math.abs(x - WEST_WALK_X) < 2.5 && Math.abs(z) > CURB) return 1.3;
  if (Math.abs(z) > FRONT) return 0.45; // the side street's sidewalks
  if (Math.abs(z) < CURB) return 1; // crossing the road
  return 1.05;
}

/** Walk speeds (m/s). */
export const PED_WALK = { min: 1.15, max: 1.55, run: 4.4 };
/** Quiet this long after the last shot (s) before people come back out. */
export const PED_CALM_AFTER = 35;
const MAX_WALKERS = 7;
/** How close someone must be to remark on Thomas's gun, and to cry out at what they see (m). */
export const PED_REMARK_RANGE = 5.5;
export const PED_WITNESS_RANGE = 28;
/** How close Thomas must be to say a word to someone in the street (m). */
export const PED_TALK_RANGE = 1.9;

/**
 * What the street says back (spec 0022): Thomas speaks to someone, they answer with a line and go on with their night.
 * No conversation. They also speak up when he walks the street with a gun out, and cry out at what they see him do
 * (spec 0023).
 */
export interface PedLines {
  who: string;
  /** Answers when Thomas speaks to them (none: the man in the doorway has a conversation of his own). */
  lines: readonly string[];
  /** Thomas walks by with a gun out, or points it at them. */
  gun: readonly string[];
  /** A shot, a man killed, or a punch, in front of them. */
  witness: readonly string[];
}

export const PED_LINES: Readonly<Record<string, PedLines>> = {
  commuter: {
    who: 'THE MAN IN THE TRENCH COAT',
    lines: [
      "Can't stop, pal. Shift starts at midnight.",
      'Lousy rain. Every night, the same lousy rain.',
      "You look like a cop. I didn't see nothing.",
      "Trains are on time tonight. That's something.",
    ],
    gun: ['Easy with that thing, Pierce.', 'Pierce has gone crazy, walking around with that.'],
    witness: ['He shot him! Pierce shot him!', 'Somebody call the cops!'],
  },
  secretary: {
    who: 'THE WOMAN IN GREEN',
    lines: [
      "I'm late, mister. They dock us by the minute.",
      "Don't walk me home. I know the way.",
      'Those men on the corner give me the shivers.',
      'The typing pool runs till dawn. Then I sleep like the dead.',
    ],
    gun: ["Mister Pierce, put that away. You're scaring me.", 'Is that a gun? Out here?'],
    witness: ['Oh my God! He killed him!', 'Help! Somebody help!'],
  },
  gent: {
    who: 'THE OLD GENTLEMAN',
    lines: [
      "Young man. One doesn't accost people in the street.",
      'Delancey was a decent street once. Before them.',
      "The detective? Haven't seen him in days. Sorry, son.",
      'At my age, every night feels like the first one.',
    ],
    gun: ["Put that away, young man. This isn't the war.", 'Pierce has gone crazy. Mark my words.'],
    witness: ["Good Lord. He's dead.", 'Murder! In the street!'],
  },
  cabbie: {
    who: 'THE CABBIE',
    lines: [
      'Off the clock, Mac. Find another hack.',
      'A fare to the docks? Not for any money. Not anymore.',
      'Smoke? No? Suit yourself.',
      "I drive all night and I can't tell you where I've been. Funny, huh?",
    ],
    gun: ["Whoa, Pierce. What's with the iron?", 'You hunting somebody, Pierce?'],
    witness: ['Jesus! He plugged him!', "I didn't see nothing! Nothing!"],
  },
  vagrant: {
    who: 'THE MAN IN THE DOORWAY',
    lines: [],
    gun: ["Don't shoot me, mister. I got nothing."],
    witness: ['Lord have mercy.'],
  },
  singer: {
    who: 'THE SINGER',
    lines: [
      "Second set's at one, honey. Come and hear me.",
      "Hart used to sit at the bar. Rye, no ice. Haven't seen him in days.",
      "Don't look at me like that. Everybody's got a past.",
      'Buy a girl a drink some other night. Tonight I sing.',
    ],
    gun: ['Honey, put that away before somebody gets hurt.', "Pierce, you've gone crazy."],
    witness: ['He killed him! Pierce killed him!', 'Not again. Not on my street.'],
  },
};
/** Beyond this from the camera nobody is drawn or animated (the fog has them); beyond NEAR they animate at 10 fps. */
const FAR = 75;
const NEAR = 32;
const SHADOW_NEAR = 22;
/** Walkers' footsteps are heard (and sent to onStep) only this close to the camera (spec 0033). */
const STEP_HEARD = 10;
/** Whose steps are lighter (not pitched down). */
const LIGHT_STEPS = new Set(['secretary', 'singer', 'lady', 'maid']);

interface Prepared {
  gltf: GLTF;
  clips: Map<string, THREE.AnimationClip>;
  stride: { walk: number; run: number };
}

type Mode = 'walk' | 'run' | 'wait' | 'stand' | 'cower';

interface Ped {
  spec: PedSpec;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current?: THREE.AnimationAction;
  meshes: THREE.Mesh[];
  ember?: THREE.MeshStandardMaterial;
  /** Lets go of his own light (map/probes.ts). */
  unlight: () => void;
  mode: Mode;
  /** Walkers: their route, which way they go along it, how far along, and their offset across it. */
  route?: Route;
  dir: 1 | -1;
  s: number;
  lane: number;
  laneTarget: number;
  speed: number;
  waited: number;
  /** Seconds this one is still scared on their own (a gun pointed at them, a punch), whatever the street does. */
  afraid: number;
  /** Seconds before they'd remark on Thomas's gun again. */
  remarkCd: number;
  spot?: PedSpot;
  pos: THREE.Vector3;
  yaw: number;
  /** Animation time not yet applied (far people update a few times a second). */
  pending: number;
  /** Smokers: where in the smoke loop they were last frame, to breathe out once a drag. */
  smokeT: number;
  /** The end of the cigarette (a vertex of its ember), and the seconds until its next wisp. */
  tip?: { mesh: THREE.Mesh; vertex: number };
  wisp: number;
  /** Walkers: metres since the last footstep (spec 0033). */
  stepDist: number;
  head?: THREE.Object3D;
  gone: boolean;
}

/** Umbrella cloth, so they read against the night: charcoal, oxblood, navy, bottle green, tan. */
const UMBRELLAS = [0x3a3a40, 0x6e1c1c, 0x23305a, 0x24432c, 0x6a5a40];

/** The street's people now loaded (whitlock-street-life.ts takes its own copies of them at Linden Avenue's ends). */
const street: { people: Pedestrians | null } = { people: null };
/** A loaded figure with its clips and strides, or null (not in yet). */
export function streetFigure(name: string, role: PedRole): { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; stride: { walk: number; run: number } } | null {
  return street.people?.walking(name, role) ?? null;
}

const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
const tmp3 = new THREE.Vector3();
/** A lit cigarette smokes this often (s), seen from this near (m). */
const CIGARETTE = { every: 0.16, near: 13 } as const;
const sphere = new THREE.Sphere(new THREE.Vector3(), 1.4);

export class Pedestrians {
  private readonly ready = new Map<string, Prepared>();
  private readonly routes = PED_ROUTES.map((r) => new Route(r));
  private readonly subwayRoutes = SUBWAY_ROUTES.map((r) => new Route(r, SUBWAY_STAIRS));
  private readonly peds: Ped[] = [];
  private readonly obstacles: (Aabb & { subway: boolean })[];
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private calm = Infinity;
  private spawnTimer = 0;
  private populated = false;
  private frameNo = 0;
  private readonly lastLines = new Map<string, string>();
  private remarkTimer = 0;
  private witnessTimer = 0;
  /** Thomas has a gun out (not bare hands): people notice. */
  armed = false;
  /** Someone in the street says something: the engine plays it from where they are (and subtitles it). */
  onSay?: (said: { speaker: string; text: string; voice: string; x: number; z: number; at: { readonly x: number; readonly z: number } }, subtitle: boolean) => void;
  /** A walker's footstep within STEP_HEARD of the camera (spec 0033); `heavy`: a man's. */
  onStep?: (x: number, z: number, heavy: boolean) => void;
  /** The camera, as of this frame's update (for the footsteps). */
  private readonly camAt = new THREE.Vector3();
  /** A smoker's smoke (particles.ts draws it): a breath from the mouth, pushed (vx, vz), or off the end of the cigarette. */
  onSmoke?: (kind: 'breath' | 'cigarette', x: number, y: number, z: number, vx: number, vz: number) => void;
  enabled = false;

  constructor(private readonly scene: THREE.Scene) {
    street.people = this;
    // Only what stands on the walks (props, lamps), inflated by a walker's radius.
    this.obstacles = collisionBoxes()
      .filter((b) => b.maxX - b.minX < 8 && b.maxZ - b.minZ < 8)
      .map((b) => ({ ...b, minX: b.minX - 0.35, maxX: b.maxX + 0.35, minZ: b.minZ - 0.35, maxZ: b.maxZ + 0.35, subway: b === SUBWAY_BOX }));
  }

  load(renderer: THREE.WebGLRenderer, specs: readonly PedSpec[] = PEDESTRIANS): Promise<void> {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
    const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
    return Promise.all(
      specs.map((s) =>
        loader
          .loadAsync(s.url)
          .then((gltf) => {
            this.add(s, gltf);
            if (!s.indoor) return loadLods(gltf.scene, lodName(s.url));
            return 0;
          })
          .catch(() => console.warn(`Pedestrian ${s.name} (${s.role}) failed to load; they stay home tonight.`)),
      ),
    ).then(() => {
      draco.dispose();
      ktx2.dispose();
    });
  }

  /** Registers a loaded model (also used by tests). */
  add(spec: PedSpec, gltf: GLTF): void {
    const clips = new Map(gltf.animations.map((c) => [c.name, c]));
    let stride = { walk: 1.1, run: 3.0 };
    gltf.scene.traverse((o) => {
      const d = o.userData as Record<string, unknown>;
      if (typeof d['stride_walk'] === 'number' && typeof d['stride_run'] === 'number') stride = { walk: d['stride_walk'], run: d['stride_run'] };
      if (o instanceof THREE.SkinnedMesh) {
        // Skinned bounds don't follow the bones: one generous sphere round the figure (standing or sitting) instead.
        o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5);
      }
    });
    // Skin, cloth, rain, eyes (spec 0056 C1–C4): every clone shares these, and so the street's wetness.
    dressCharacter(gltf.scene);
    this.ready.set(key(spec), { gltf, clips, stride });
  }

  /** A loaded figure and its clips, for the people inside the rooms (spec 0025), or null if it never loaded. */
  figure(name: string, role: string): { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip> } | null {
    const prep = this.ready.get(key({ name, role } as PedSpec));
    return prep ? { scene: prep.gltf.scene, clips: prep.clips } : null;
  }

  /** The same with his strides (metres a cycle), for whoever walks him somewhere else. */
  walking(name: string, role: PedRole): { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; stride: { walk: number; run: number } } | null {
    const prep = this.ready.get(key({ name, role } as PedSpec));
    return prep ? { scene: prep.gltf.scene, clips: prep.clips, stride: prep.stride } : null;
  }

  get count(): number {
    return this.peds.filter((p) => !p.gone).length;
  }

  /** Everyone out on the street (for the dogs to keep clear of). */
  everyone(out: { x: number; z: number }[]): void {
    for (const p of this.peds) if (!p.gone) out.push(p.pos);
  }

  /** The umbrellas out walking, into `out` (its objects reused, grown as needed); returns how many (spec 0033). */
  umbrellas(out: { x: number; z: number }[]): number {
    let n = 0;
    for (const p of this.peds) {
      if (p.gone || !p.route || p.spec.role !== 'umbrella') continue;
      const u = out[n] ?? (out[n] = { x: 0, z: 0 });
      u.x = p.pos.x;
      u.z = p.pos.z;
      n++;
    }
    return n;
  }

  /** People in the road, for the cars to stop for. */
  positions(out: { x: number; z: number }[]): void {
    for (const p of this.peds) if (!p.gone && Math.abs(p.pos.z) < CURB + 0.5) out.push(p.pos);
  }

  /** Gunfire, or a fight on the street: everyone runs, the man in the doorway covers his head. */
  panic(): void {
    this.calm = 0;
  }

  /** `from`: Thomas. `camera`: for what's in view. */
  update(dt: number, from: Vec2, camera: THREE.Camera, people: readonly Vec2[]): void {
    if (!this.enabled || !this.ready.size) return;
    this.calm += dt;
    this.witnessTimer -= dt;
    const scared = this.calm < PED_CALM_AFTER;
    this.frameNo++;
    if (!this.populated) this.populate(from);
    this.spawnTimer -= dt;
    if (!scared && this.spawnTimer <= 0) {
      this.spawnTimer = 3 + Math.random() * 5;
      this.spawnWalker(from, false);
      this.returnToSpots(from);
    }
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const cam = camera.position;
    this.camAt.copy(cam);
    for (const p of this.peds) {
      if (p.gone) continue;
      p.afraid = Math.max(0, p.afraid - dt);
      p.remarkCd -= dt;
      const fear = scared || p.afraid > 0;
      if (p.route) this.walk(p, dt, from, people, fear);
      else this.stand(p, from, fear);
      p.root.position.copy(p.pos);
      p.root.rotation.y = p.yaw;
      this.draw(p, dt, cam);
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      if (this.peds[i].gone) this.remove(i);
    }
    this.remarkOnGun(dt, from, scared);
  }

  // ---------------------------------------------------------------- reactions to Thomas (spec 0023)

  /** Says one of `kind`'s lines for this person (not the same one twice running), through onSay. */
  private say(p: Ped, kind: 'gun' | 'witness', subtitle: boolean): void {
    const set = PED_LINES[p.spec.name];
    const pool0 = set?.[kind] ?? [];
    if (!pool0.length || !this.onSay) return;
    const k = `${p.spec.name}/${kind}`;
    const pool = pool0.length > 1 ? pool0.filter((l) => l !== this.lastLines.get(k)) : pool0;
    const text = pool[Math.floor(Math.random() * pool.length)];
    this.lastLines.set(k, text);
    this.onSay({ speaker: set.who.replace(/^THE /, ''), text, voice: streetVoice(p.spec.name, text), x: p.pos.x, z: p.pos.z, at: p.pos }, subtitle);
  }

  /** Thomas walks by with a gun out: whoever's close and sees him says something (now and then, not everyone). */
  private remarkOnGun(dt: number, from: Vec2, scared: boolean): void {
    this.remarkTimer -= dt;
    if (!this.armed || scared || this.remarkTimer > 0) return;
    for (const p of this.peds) {
      if (p.gone || p.remarkCd > 0 || p.mode === 'run' || p.mode === 'cower' || p.pos.y < -0.8) continue;
      const dx = from.x - p.pos.x;
      const dz = from.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > PED_REMARK_RANGE || d < 0.01) continue;
      // Only if he's where they'd see him (ahead of them or beside).
      if ((-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d < -0.2) continue;
      this.say(p, 'gun', true);
      p.remarkCd = 30;
      this.remarkTimer = 5;
      return;
    }
  }

  /**
   * Something violent at `at` (a loud shot, a man killed, a punch): the nearest one or two who saw it cry out, and the
   * street runs.
   */
  witness(at: Vec2): void {
    if (!this.enabled) return;
    this.panic();
    if (this.witnessTimer > 0) return;
    const near = this.peds
      .filter((p) => !p.gone && p.pos.y > -0.8 && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < PED_WITNESS_RANGE)
      .sort((a, b) => Math.hypot(a.pos.x - at.x, a.pos.z - at.z) - Math.hypot(b.pos.x - at.x, b.pos.z - at.z))
      .slice(0, 2);
    near.forEach((p, i) => this.say(p, 'witness', i === 0));
    if (near.length) this.witnessTimer = 6;
  }

  /** Thomas aims down the line from `origin` along `dir`: whoever's in his sights is frightened and runs. */
  aimedAt(origin: THREE.Vector3, dir: THREE.Vector3): void {
    for (const p of this.peds) {
      if (p.gone || p.afraid > 0 || p.mode === 'run') continue;
      const vx = p.pos.x - origin.x;
      const vy = p.pos.y + 1.2 - origin.y;
      const vz = p.pos.z - origin.z;
      const t = vx * dir.x + vy * dir.y + vz * dir.z;
      if (t < 0 || t > 25) continue;
      const off = Math.hypot(vx - dir.x * t, vy - dir.y * t, vz - dir.z * t);
      if (off > 0.7) continue;
      p.afraid = 15;
      if (p.remarkCd <= 0) {
        this.say(p, 'gun', true);
        p.remarkCd = 30;
      }
    }
  }

  /** A punch thrown from `from` along (fx, fz): whoever stands there takes it (and is frightened). True if someone did. */
  punch(from: Vec2, fx: number, fz: number): boolean {
    for (const p of this.peds) {
      if (p.gone || p.pos.y < -0.8) continue;
      const dx = p.pos.x - from.x;
      const dz = p.pos.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.5 || (dx * fx + dz * fz) / (d || 1) < 0.5) continue;
      p.afraid = 20;
      return true;
    }
    return false;
  }

  /** Who Thomas would speak to: the nearest at ease within reach, on his level (not down the subway stairs). */
  private listener(from: { x: number; y: number; z: number }): Ped | null {
    if (!this.enabled) return null;
    let best: Ped | null = null;
    let bestD = PED_TALK_RANGE;
    for (const p of this.peds) {
      if (p.gone || p.mode === 'run' || p.mode === 'cower' || !PED_LINES[p.spec.name]?.lines.length) continue;
      if (Math.abs(p.pos.y - from.y) > 0.8) continue;
      const d = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }

  /** The [E] prompt for the nearest person Thomas could speak to, if any. */
  talkPrompt(from: { x: number; y: number; z: number }): string | null {
    const p = this.listener(from);
    if (!p) return null;
    const name = p.spec.name;
    let prompt = talkPrompts.get(name);
    if (!prompt) talkPrompts.set(name, (prompt = `[E] TALK TO ${PED_LINES[name].who}`));
    return prompt;
  }

  /** Thomas speaks to them: a line back (never the same twice running), and they carry on. */
  talk(from: { x: number; y: number; z: number }): { speaker: string; text: string; voice: string; x: number; z: number; at: { readonly x: number; readonly z: number } } | null {
    const p = this.listener(from);
    if (!p) return null;
    const { who, lines } = PED_LINES[p.spec.name];
    const last = this.lastLines.get(p.spec.name);
    const pool = lines.filter((l) => l !== last);
    const text = pool[Math.floor(Math.random() * pool.length)];
    this.lastLines.set(p.spec.name, text);
    return { speaker: who.replace(/^THE /, ''), text, voice: streetVoice(p.spec.name, text), x: p.pos.x, z: p.pos.z, at: p.pos };
  }

  /** Someone at their spot, at ease (not run off, not hiding his head). */
  present(name: string): boolean {
    return this.peds.some((p) => !p.gone && p.spot?.name === name && p.mode === 'stand');
  }

  /** Indoors: nobody on the street is drawn. */
  hide(): void {
    for (const p of this.peds) p.root.visible = false;
  }

  clear(): void {
    for (let i = this.peds.length - 1; i >= 0; i--) this.remove(i);
    this.populated = false;
    this.calm = Infinity;
  }

  dispose(): void {
    if (street.people === this) street.people = null;
    this.clear();
    for (const { gltf } of this.ready.values()) {
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
            for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
            mat.dispose();
          }
        }
      });
    }
    this.ready.clear();
  }

  // ---------------------------------------------------------------- people coming and going

  private populate(from: Vec2): void {
    this.populated = true;
    for (let i = 0; i < MAX_WALKERS - 2; i++) this.spawnWalker(from, true);
    for (const spot of PED_SPOTS) this.spawnAtSpot(spot);
  }

  private walkerSpecs(): PedSpec[] {
    return PEDESTRIANS.filter((s) => (s.role === 'walker' || s.role === 'umbrella') && !s.indoor && this.ready.has(key(s)));
  }

  /** A walker at a route's end (out of sight), or anywhere along it when the street first fills. */
  private spawnWalker(from: Vec2, anywhere: boolean): void {
    if (this.peds.filter((p) => p.route && !p.gone).length >= MAX_WALKERS) return;
    const specs = this.walkerSpecs();
    if (!specs.length) return;
    // It's raining: most carry an umbrella.
    const umbrellas = specs.filter((s) => s.role === 'umbrella');
    const pool = umbrellas.length && Math.random() < 0.75 ? umbrellas : specs;
    const spec = pool[Math.floor(Math.random() * pool.length)];
    // One in three comes up out of the subway, or is headed down into it.
    const subway = Math.random() < 0.33;
    const routes = subway ? this.subwayRoutes : this.routes;
    const route = routes[Math.floor(Math.random() * routes.length)];
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    let s = dir > 0 ? 0 : route.length;
    // When the street first fills, along Delancey itself (its stretch of each route starts ~19 m in), not round the corners.
    if (anywhere) s = subway ? route.stairs + 2 + Math.random() * 40 : 22 + Math.random() * 125;
    route.at(s, tmp);
    // Out of sight: far off, or down in the subway's passage (unless Thomas is right at the stairs).
    const below = subway && s === 0;
    if (Math.hypot(tmp.x - from.x, tmp.z - from.z) < (anywhere ? 10 : below ? 6 : 25)) return;
    const p = this.make(spec);
    if (!p) return;
    p.route = route;
    p.dir = dir;
    p.s = s;
    p.lane = p.laneTarget = (Math.random() - 0.5) * 0.9;
    p.speed = PED_WALK.min + Math.random() * (PED_WALK.max - PED_WALK.min);
    p.mode = 'walk';
    route.at(s, tmp);
    p.pos.set(tmp.x, streetFloorY(tmp.x, tmp.z), tmp.z);
    p.yaw = Math.atan2(-tmp.dx * dir, -tmp.dz * dir);
    this.play(p, 'walk');
  }

  private spawnAtSpot(spot: PedSpot): void {
    const spec = PEDESTRIANS.find((s) => s.name === spot.name && s.role === spot.role);
    if (!spec || this.peds.some((p) => p.spot === spot && !p.gone)) return;
    const p = this.make(spec);
    if (!p) return;
    p.spot = spot;
    p.mode = 'stand';
    p.pos.set(spot.x, streetFloorY(spot.x, spot.z), spot.z);
    p.yaw = spot.yaw;
    this.play(p, spot.role === 'sitter' ? 'sit' : 'smoke');
    // Not all in step.
    if (p.current) p.current.time = Math.random() * p.current.getClip().duration;
  }

  /** The smokers who ran come back once it's quiet, if Thomas isn't looking on from close by. */
  private returnToSpots(from: Vec2): void {
    for (const spot of PED_SPOTS) {
      if (Math.hypot(spot.x - from.x, spot.z - from.z) > 25) this.spawnAtSpot(spot);
    }
  }

  private make(spec: PedSpec): Ped | null {
    const prep = this.ready.get(key(spec));
    if (!prep) return null;
    const root = cloneSkinned(prep.gltf.scene);
    const meshes: THREE.Mesh[] = [];
    let ember: THREE.MeshStandardMaterial | undefined;
    let tip: Ped['tip'];
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes.push(o);
      o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const own = (i: number): THREE.MeshStandardMaterial => {
        const m = (mats[i] as THREE.MeshStandardMaterial).clone();
        if (Array.isArray(o.material)) o.material[i] = m;
        else o.material = m;
        return m;
      };
      const e = mats.findIndex((m) => m.name === 'Ember');
      if (e >= 0) {
        ember = own(e); // each cigarette glows on its own drag
        const start = Array.isArray(o.material) ? ((o.geometry as THREE.BufferGeometry).groups.find((g) => g.materialIndex === e)?.start ?? 0) : 0;
        tip = { mesh: o, vertex: o.geometry.index ? o.geometry.index.getX(start) : start };
      }
      const c = mats.findIndex((m) => m.name === 'UmbrellaCloth');
      if (c >= 0) own(c).color.setHex(UMBRELLAS[Math.floor(Math.random() * UMBRELLAS.length)]);
    });
    // His own light from where he is (spec 0056 L5); after his cigarette and umbrella have their own copies.
    const unlight = ownLight(root);
    this.scene.add(root);
    farModels.add(root, BODY_FAR);
    const p: Ped = {
      spec,
      root,
      mixer: new THREE.AnimationMixer(root),
      actions: new Map(),
      meshes,
      ember,
      unlight,
      mode: 'stand',
      dir: 1,
      s: 0,
      lane: 0,
      laneTarget: 0,
      speed: 0,
      waited: 0,
      afraid: 0,
      remarkCd: 0,
      pos: new THREE.Vector3(),
      yaw: 0,
      pending: 0,
      smokeT: 0,
      tip,
      wisp: 0,
      stepDist: 0,
      head: root.getObjectByName('head') ?? root.getObjectByName('mixamorigHead'),
      gone: false,
    };
    this.peds.push(p);
    return p;
  }

  private remove(i: number): void {
    const p = this.peds[i];
    p.mixer.stopAllAction();
    p.mixer.uncacheRoot(p.root);
    this.scene.remove(p.root);
    farModels.remove(p.root);
    p.ember?.dispose();
    p.unlight();
    this.peds.splice(i, 1);
  }

  // ---------------------------------------------------------------- behaviour

  private walk(p: Ped, dt: number, from: Vec2, people: readonly Vec2[], scared: boolean): void {
    const route = p.route as Route;
    if (scared && p.mode !== 'run') {
      // Away from Thomas (the danger is where he is, or near him): turn round if he's ahead.
      route.at(p.s, tmp);
      const ahead = (from.x - tmp.x) * tmp.dx * p.dir + (from.z - tmp.z) * tmp.dz * p.dir;
      if (ahead > 0 && Math.hypot(from.x - tmp.x, from.z - tmp.z) < 30) p.dir = p.dir > 0 ? -1 : 1;
      p.mode = 'run';
      this.play(p, 'run');
    }
    const speed = p.mode === 'run' ? PED_WALK.run : p.speed;
    // Look ahead along the walk: a prop, Thomas, a guard or another walker there, and they step round it or wait.
    route.at(p.s + p.dir * 1.3, tmp);
    const nx = -tmp.dz * p.dir;
    const nz = tmp.dx * p.dir;
    const half = walkHalfWidth(tmp.x, tmp.z);
    const blocked = (lane: number) => this.blocked(tmp.x + nx * lane, tmp.z + nz * lane, p, from, people);
    if (blocked(p.laneTarget)) {
      let best: number | null = null;
      for (const l of [-1, -0.6, -0.3, 0, 0.3, 0.6, 1].map((f) => f * half)) {
        if (!blocked(l) && (best === null || Math.abs(l - p.lane) < Math.abs(best - p.lane))) best = l;
      }
      if (best !== null) p.laneTarget = best;
    }
    p.laneTarget = Math.max(-half, Math.min(half, p.laneTarget));
    const stuck = blocked(p.laneTarget);
    if (stuck) {
      // Wait a moment for the way to clear; still blocked, turn back (no one walks through anybody).
      p.waited += dt;
      if (p.waited > 3 || p.mode === 'run') {
        p.dir = p.dir > 0 ? -1 : 1;
        p.waited = 0;
      }
      if (p.mode === 'walk') {
        p.mode = 'wait';
        this.play(p, 'idle');
      }
      return;
    }
    if (p.mode === 'wait') {
      p.mode = 'walk';
      this.play(p, 'walk');
    }
    p.waited = 0;
    p.lane += (p.laneTarget - p.lane) * Math.min(1, dt * 2.5);
    // Between the stairwell's walls, nobody drifts into the tiles (coming down off the wide walk, say).
    if (p.s < route.stairs) p.lane = Math.max(-0.3, Math.min(0.3, p.lane));
    p.s += p.dir * speed * dt;
    if (p.s < 0 || p.s > route.length) {
      p.gone = true;
      return;
    }
    route.at(p.s, tmp);
    const tx = tmp.x - tmp.dz * p.dir * p.lane;
    const tz = tmp.z + tmp.dx * p.dir * p.lane;
    // The lane eases over, so the step itself could still brush Thomas: then hold back this frame.
    if (Math.hypot(tx - from.x, tz - from.z) < 0.65) {
      p.s -= p.dir * speed * dt;
      return;
    }
    const mx = tx - p.pos.x;
    const mz = tz - p.pos.z;
    p.pos.x = tx;
    p.pos.z = tz;
    p.pos.y = streetFloorY(tx, tz);
    if (mx * mx + mz * mz > 1e-8) p.yaw = turnToward(p.yaw, Math.atan2(-mx, -mz), dt * 8);
    if (this.onStep) this.step(p, Math.hypot(mx, mz));
  }

  /** A footstep every half stride (the clip's stride is a left and a right), told only when it's close enough to hear. */
  private step(p: Ped, moved: number): void {
    const stride = this.ready.get(key(p.spec))?.stride;
    if (!stride || moved > 1) return;
    p.stepDist += moved;
    const half = (p.mode === 'run' ? stride.run : stride.walk) / 2;
    if (p.stepDist < half) return;
    p.stepDist -= half;
    const dx = p.pos.x - this.camAt.x;
    const dz = p.pos.z - this.camAt.z;
    if (dx * dx + dz * dz < STEP_HEARD * STEP_HEARD) this.onStep?.(p.pos.x, p.pos.z, !LIGHT_STEPS.has(p.spec.name));
  }

  private blocked(x: number, z: number, self: Ped, from: Vec2, people: readonly Vec2[]): boolean {
    if (Math.hypot(x - from.x, z - from.z) < 0.85) return true;
    for (const q of people) if (Math.hypot(x - q.x, z - q.z) < 0.8) return true;
    for (const q of this.peds) if (q !== self && !q.gone && Math.hypot(x - q.pos.x, z - q.pos.z) < 0.7) return true;
    const stairs = self.route && self.s < self.route.stairs + 1.5;
    for (const b of this.obstacles) {
      if (stairs && b.subway) continue;
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
    }
    return false;
  }

  /** Smokers and the man in the doorway. */
  private stand(p: Ped, from: Vec2, scared: boolean): void {
    if (!scared) {
      if (p.mode === 'cower') {
        p.mode = 'stand';
        this.play(p, 'sit');
      }
      return;
    }
    if (p.spec.role === 'sitter') {
      if (p.mode !== 'cower') {
        p.mode = 'cower';
        this.play(p, 'cower');
      }
      return;
    }
    // A smoker throws the cigarette away and runs down the nearest walk, away from Thomas.
    const route = this.routes[p.pos.z < 0 ? 0 : 1];
    p.route = route;
    p.s = route.project(p.pos.x, p.pos.z);
    route.at(p.s, tmp);
    p.lane = p.laneTarget = 0;
    p.dir = (from.x - p.pos.x) * tmp.dx > 0 ? -1 : 1;
    p.speed = PED_WALK.max;
    p.spot = undefined;
    p.mode = 'run';
    this.play(p, 'run');
  }

  private play(p: Ped, name: string): void {
    const prep = this.ready.get(key(p.spec));
    const clip = prep?.clips.get(name) ?? prep?.clips.get('idle') ?? prep?.clips.get('smoke');
    if (!clip) return;
    let a = p.actions.get(clip.name);
    if (!a) {
      a = p.mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity);
      p.actions.set(clip.name, a);
    }
    if (a === p.current) return;
    a.reset().fadeIn(0.25).play();
    p.current?.fadeOut(0.25);
    p.current = a;
  }

  /** A breath of smoke from the mouth, drifting up and out in the rain. */
  private puff(p: Ped): void {
    const head = (p.head as THREE.Object3D).getWorldPosition(tmp3);
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    for (let i = 0; i < 3; i++) {
      const push = 0.75 - i * 0.18;
      this.onSmoke?.('breath', head.x + fx * (0.13 + i * 0.05), head.y - 0.05, head.z + fz * (0.13 + i * 0.05), fx * push + (Math.random() - 0.5) * 0.12, fz * push + (Math.random() - 0.5) * 0.12);
    }
  }

  /** Drawn and animated only in view and inside the fog; far ones a few times a second; shadows only close by. */
  private draw(p: Ped, dt: number, cam: THREE.Vector3): void {
    const d = p.pos.distanceTo(cam);
    sphere.center.set(p.pos.x, 0.9, p.pos.z);
    const visible = d < FAR && this.frustum.intersectsSphere(sphere);
    p.root.visible = visible;
    p.pending += dt;
    if (!visible) return;
    if (d > NEAR && (this.frameNo + p.root.id) % 6 !== 0) return;
    const prep = this.ready.get(key(p.spec));
    if (p.current && prep) {
      const clip = p.current.getClip().name;
      if (clip === 'walk' || clip === 'run') {
        const speed = p.mode === 'run' ? PED_WALK.run : p.speed;
        p.current.timeScale = speed / (prep.stride[clip] / p.current.getClip().duration);
      } else p.current.timeScale = 1;
      if (p.ember) {
        const t = clip === 'smoke' ? p.current.time / p.current.getClip().duration : 0;
        const drag = smoothstep(0.22, 0.3, t) * (1 - smoothstep(0.4, 0.5, t));
        p.ember.emissiveIntensity = 1.2 + 5 * drag;
        // Breathing out, once the hand is down.
        if (clip === 'smoke' && p.smokeT < 0.58 && t >= 0.58 && p.head && d < NEAR) this.puff(p);
        p.smokeT = t;
        p.wisp -= p.pending;
        if (clip === 'smoke' && p.tip && p.wisp <= 0 && d < CIGARETTE.near) {
          p.wisp = CIGARETTE.every;
          const at = p.tip.mesh.getVertexPosition(p.tip.vertex, tmp3).applyMatrix4(p.tip.mesh.matrixWorld);
          this.onSmoke?.('cigarette', at.x, at.y, at.z, 0, 0);
        }
      }
    }
    p.mixer.update(p.pending);
    p.pending = 0;
    const shadow = d < SHADOW_NEAR;
    for (const m of p.meshes) m.castShadow = shadow;
  }
}

/** A passer-by's recorded line (tools/audio/gen_street.py, Chatterbox). */
export function streetVoice(name: string, text: string): string {
  return `audio/vo/street/${name}_${voiceSlug(text)}.ogg`;
}

/** Each passer-by's prompt, made once (it is asked for every frame). */
const talkPrompts = new Map<string, string>();

function key(s: PedSpec): string {
  return `${s.name}:${s.role}`;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Turns an angle toward another by at most `step`, the short way round. */
export function turnToward(from: number, to: number, step: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + Math.max(-step, Math.min(step, d));
}
