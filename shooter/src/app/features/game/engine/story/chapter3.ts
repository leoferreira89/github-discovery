import * as THREE from 'three';
import type { Trace } from '../detective';
import { type Conversation, Talk, type TalkLine } from '../dialogue';
import { Enemy, hasLineOfSight } from '../enemy';
import type { MotionState } from '../humanoid';
import type { CaseNote, ClueView } from '../game-events';
import type { Highlightable } from '../interact-highlight';
import { lootView, rollLoot } from '../loot';
import {
  HER_FLOOR,
  LANDINGS,
  restricted,
  ROOF,
  ROOF2,
  ROOF3,
  WHITLOCK_LAMPS,
  WHITLOCK_ROCKS,
  WHITLOCK_SHOT,
  WHITLOCK_SPOTS,
  WHITLOCK_ZONES,
  WX,
  wx,
  YAW, WHITLOCK_DROPS, WHITLOCK_FLOORS,
} from '../map/whitlock/whitlock-layout';
import { XP } from '../progression';
import { ROCK } from '../rock-throw';
import { pick, SFX } from '../sfx';
import { voiceSlug } from '../sound-bank';
import type { Chapter, DockSaved, DockStart } from './chapter';
import type { StoryHost } from './chapter1';
import { Guard, GuardHost, GuardSpec, GuardSystem, yawTo } from './guards';
import { Nav } from './nav';
import { choreographClear, TAKEDOWNS } from './takedowns';
import type { Diner } from '../map/whitlock/whitlock-diner';
import { mergeStatic } from '../map/static-batch';
import { DINER_CLUES, LindenDiner } from './linden-diner';
import { THOMAS, THOMAS_READS } from './thomas-lines';

type ThomasLine = keyof typeof THOMAS;
const THOMAS_VO = (key: string) => `audio/vo/thomas/${key}.ogg`;
const VO = 'audio/vo/';
const POLICE_VO = (text: string) => `${VO}police/${voiceSlug(text)}.ogg`;

/**
 * Chapter 3, "The Whitlock" (spec 0055): night two. Linden Avenue, a police car outside the house where
 * Dr. Eleanor Graves died, and her rooms on the top floor. Small, vertical and unarmed in spirit:
 *
 * 0. Linden Avenue: the front is taped and watched. Round by the alley's mouth, unseen by the officer at the tape.
 * 1. The alley: a second policeman walks it with his flashlight. The fire escape's ladder is up; the broom in the bins
 *    hooks it down, with a clatter he hears.
 * 2. The fire escape: three landings past other people's windows. Lit ones: keep low and slow, or a neighbour sees.
 * 3. Her rooms: the required read (drag marks at the rug's edge: the quiet way to the loose board; without it he has to
 *    turn the room over, loudly). Under the board, her notebook. Then a key in the door: two of the Eye's men, and he
 *    must be in the wardrobe before they come through. He listens.
 * 4. The roofs: out of the window and up; the crew's men on the roofs, his gun back in his hand. Over to the far
 *    stairhead, and the choice: her notebook whole, or the pages with his name torn out.
 *
 * The police are not enemies (the user's default, 2026-12-20): seen where he should not be, he is walked back to where
 * the zone began. His gun stays holstered until the roofs. Linear, as every map after Delancey.
 */

/** Night two: a light rain, the street's fog. */
const FOG = 0.017;
const RAIN = 0.35;
/** Seconds from the key in the door to the crew on the landing: quiet, or after he has turned the room over. */
const HIDE_SECONDS = 9;
const HIDE_SECONDS_LOUD = 5;
/** How far the ladder's clatter, the room being turned over, are heard. */
const LADDER_HEARD = 16;
const TOSS_HEARD = 30;
/** A neighbour at a lit window: seconds of him in its light (upright; crouched counts a third) before she sees him. */
const NEIGHBOUR_SEES = 1.6;
/** After the crew go: seconds before one comes up the fire escape behind him on the roofs. */
const CHASER_AFTER = 18;
const GUARD_VOICE = 1.2;
const GUARD_VOICE_RANGE = 30;
const TAKEDOWN_LANDS = 1.2;
const TAKEDOWN_CLEAR = 0.3;
const clearFrom = new THREE.Vector3();
const clearTo = new THREE.Vector3();
const viewProj = new THREE.Matrix4();
const view = new THREE.Frustum();
const eyeAt = new THREE.Vector3();
const seenAt = new THREE.Vector3();
const seenSize = new THREE.Vector3();
const seenTop = new THREE.Vector3();
const seenBall = new THREE.Sphere();
const seenBox = new THREE.Box3();

/** The zones (WHITLOCK_ZONES' order). */
const Z = { avenue: 0, alley: 1, escape: 2, rooms: 3, roofs: 4 } as const;

/** The lit windows on the fire escape: the landing (feet height) and the stretch of it in their light (local x). */
const LIT_WINDOWS: readonly { y: number; x0: number; x1: number }[] = [
  { y: LANDINGS[0], x0: 36.4, x1: 37.8 },
  { y: LANDINGS[1], x0: 36.4, x1: 37.8 },
];

/**
 * Her things, which the arena builds (map/whitlock/whitlock.ts): the drop ladder, the rug, the loose board and what is
 * under it, the window, the broom in the bins.
 */
export interface WhitlockProps {
  setLadder(down: number): void;
  setRug(moved: boolean): void;
  setBoard(up: boolean): void;
  setWindow(open: boolean): void;
  /** The patrol car there, or gone (off the roofs). */
  setPolice(on: boolean): void;
  /** What makes up the patrol car. */
  readonly policeCar?: readonly THREE.Object3D[];
  notebook: THREE.Object3D;
  broom: THREE.Object3D;
  /** The Linden Diner's room and door (whitlock-diner.ts). */
  diner?: Diner;
}

export const WHITLOCK_CLUES: Record<string, ClueView> = {
  whitNotebook: {
    title: 'HER NOTEBOOK',
    picture: 'clues/whitlock_notebook.webp',
    text:
      'Black oilcloth, the size of a hand. Dates, initials, ward numbers. "0417: moved again. St. Lucan, ward C, nights only." "The Odeon, Thursdays, back row. T." In the margins, over and over, until the pen went through the paper: THOMAS.',
    isClue: true,
  },
  whitFolders: {
    title: 'THE PATIENT FOLDERS',
    picture: 'clues/whitlock_folders.webp',
    text:
      'A dozen manila folders, every one empty. A number on each tab in her small, careful hand. The last, 0417, has been opened and closed so often the crease has gone soft.',
    isClue: true,
  },
  whitDiploma: {
    title: 'THE DIPLOMA',
    picture: 'clues/whitlock_diploma.webp',
    text: 'VESPER MEDICAL COLLEGE. Eleanor M. Graves, Doctor of Medicine. The glass has been wiped. Everything in these rooms has been wiped.',
    isClue: true,
  },
  whitFrame: {
    title: 'THE BRASS FRAME',
    picture: 'clues/whitlock_frame.webp',
    text:
      'A twin brass frame, laid face down on the dresser. One side: a woman in a white coat, laughing at whoever held the camera. The other side is empty. The photograph was cut out, neatly, with a razor.',
    isClue: true,
  },
  whitRadio: {
    title: 'CAR NINE',
    picture: 'clues/whitlock_radio.webp',
    text:
      'The patrol car\'s radio, low: "...Car Nine, the Whitlock, Linden at Ash. Coroner\'s been. The captain says nobody goes up until the day crew has been through. Repeat, nobody."',
    isClue: true,
  },
  whitTransfer: {
    title: 'THE BUS STOP',
    picture: 'clues/whitlock_transfer.webp',
    text:
      'ROUTE 9, LINDEN AV. The timetable frame is empty: somebody took the card. Wedged in the bench slats, a transfer punched for LINDEN AV, the twin of the one in your coat.',
    isClue: true,
  },
  whitCellar: {
    title: 'THE CELLAR DOOR',
    picture: 'clues/whitlock_cellar.webp',
    text:
      'An old door with a new chain and a new padlock, oiled. Fresh scratches round the hasp. In the mud by the step, rubber soles, two men, in and out.',
    isClue: true,
  },
  // The Linden Diner's (linden-diner.ts, 2026-12-21): optional, what Gus says and the booth.
  ...DINER_CLUES,
};

const OBJECTIVES = {
  avenue: 'The front is taped and watched. Find another way in.',
  alley: 'Get onto the fire escape.',
  broom: "The ladder's pulled up. Find something to hook it down with.",
  climb: 'Climb to her window, on the top floor.',
  rooms: "Search Eleanor Graves's rooms.",
  board: 'The board is loose. Find something thin to lift it.',
  lift: 'Lift the loose board with the knife.',
  notebook: 'Take what is under the board.',
  hide: 'Someone is at the door. Hide.',
  listen: 'Stay hidden. Listen.',
  out: 'Out of the window and up onto the roof.',
  roofs: 'Cross the roofs to the far stairs.',
  decide: 'Her notebook. Decide.',
} as const;

/** What a policeman says, in place of the Eye's men's barks (anything not here, he keeps to himself). */
const POLICE_SAYS: Record<string, string> = {
  'What was that?': "Who's there?",
  'There he is!': 'Hey! You! Stop right there!',
  'Get him!': 'Hey! You! Stop right there!',
};
/** The officer who walks him back. */
const WALKED_BACK = {
  text: "All right, mister, that's far enough. This is a crime scene. Back to the corner, and stay there.",
  card: 'THE OFFICER WALKS YOU BACK',
} as const;
const CREW_SAW = 'THEY SAW YOU';
const NEIGHBOUR = { text: 'A face at the glass. She screams for the police.', card: 'A NEIGHBOUR SAW YOU' } as const;

/** What the two men say in her rooms while he is in the wardrobe (seconds after they come in; A or B). */
const CREW_TALK: readonly { at: number; who: 0 | 1; text: string }[] = [
  { at: 1.2, who: 0, text: "Doc's place. Again." },
  { at: 5, who: 1, text: "What're we looking for this time?" },
  { at: 8.5, who: 0, text: 'A notebook. Black, about so big. He says she wrote everything down.' },
  { at: 14, who: 1, text: 'We turned this place over Tuesday.' },
  { at: 17.5, who: 0, text: 'Then we turn it over again. Check the wardrobe.' },
  { at: 23, who: 1, text: 'Mothballs and fur coats. I did it Tuesday.' },
  { at: 27, who: 1, text: 'And the other one? Four one seven?' },
  { at: 31, who: 0, text: "Saint Lucan's problem now, not ours. Come on. The day crew does the rest." },
];
/** When they walk where, and when they are gone. */
const CREW_MOVES: readonly { at: number; who: 0 | 1; to: keyof typeof WHITLOCK_SPOTS }[] = [
  { at: 0.4, who: 0, to: 'crewDoor' },
  { at: 1.6, who: 1, to: 'crewDoor' },
  { at: 3.5, who: 0, to: 'crewTalk' },
  // B goes round by the doorways (the men walk straight lines).
  { at: 4.5, who: 1, to: 'crewHall' },
  { at: 7, who: 1, to: 'crewBedDoor' },
  { at: 9, who: 1, to: 'crewSearch' },
  { at: 18.5, who: 1, to: 'crewWardrobe' },
  { at: 24, who: 1, to: 'crewSearch' },
  { at: 27, who: 1, to: 'crewBedDoor' },
  { at: 29.5, who: 1, to: 'crewHall' },
  { at: 32, who: 1, to: 'crewDoor' },
  { at: 33, who: 0, to: 'crewDoor' },
  { at: 34.5, who: 1, to: 'crewIn' },
  { at: 35.5, who: 0, to: 'crewIn' },
];
const CREW_GONE = 40;

const man = (id: string, x: number, z: number, y: number, facing: number, rest: Partial<GuardSpec> = {}): GuardSpec => ({
  id,
  role: 'room',
  x: wx(x),
  z,
  y,
  facing,
  kind: 'gunner',
  voice: 1,
  gun: 'pistol',
  ...rest,
});
const beat = (...pts: [number, number][]): { x: number; z: number }[] => pts.map(([x, z]) => ({ x: wx(x), z }));

/** The police's caps (one set for every policeman): navy crown, black peak, a tin badge. Never disposed: three meshes. */
let CAP: { crown: THREE.CylinderGeometry; peak: THREE.CylinderGeometry; badge: THREE.BoxGeometry; cloth: THREE.Material; leather: THREE.Material; tin: THREE.Material } | null = null;

/**
 * A peaked cap on a policeman's head bone, so it moves with his head and nothing of his rig or clips changes. The bone
 * is in the rig's centimetres (world scale 0.01): the cap is scaled back to metres and sat on the crown of the skull.
 */
function policeCap(e: Enemy): void {
  // The patrolman's model has his own cap: this one went through his face.
  if (e.model.root.getObjectByName('Patrolman')) return;
  const head = e.model.root.getObjectByName('mixamorigHead');
  if (!head) return;
  CAP ??= {
    crown: new THREE.CylinderGeometry(0.128, 0.108, 0.075, 14),
    peak: new THREE.CylinderGeometry(0.12, 0.12, 0.012, 14, 1, false, -Math.PI / 2, Math.PI),
    badge: new THREE.BoxGeometry(0.04, 0.045, 0.008),
    cloth: new THREE.MeshStandardMaterial({ color: 0x1a2236, roughness: 0.85 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.35 }),
    tin: new THREE.MeshStandardMaterial({ color: 0xb8b0a0, roughness: 0.35, metalness: 0.8 }),
  };
  head.updateWorldMatrix(true, false);
  const s = new THREE.Vector3();
  head.getWorldScale(s);
  const cap = new THREE.Group();
  cap.name = 'policeCap';
  cap.scale.setScalar(1 / (s.x || 1));
  cap.position.set(0, CAP_AT.up / (s.x || 1), CAP_AT.fwd / (s.x || 1));
  const crown = new THREE.Mesh(CAP.crown, CAP.cloth);
  crown.position.y = 0.0375;
  const band = new THREE.Mesh(CAP.crown, CAP.leather);
  band.scale.set(0.99, 0.32, 0.99);
  band.position.y = 0.012;
  const peak = new THREE.Mesh(CAP.peak, CAP.leather);
  peak.position.set(0, 0.002, 0.04);
  peak.rotation.x = 0.22;
  const badge = new THREE.Mesh(CAP.badge, CAP.tin);
  badge.position.set(0, 0.045, 0.118);
  cap.add(crown, band, peak, badge);
  for (const m of [crown, band, peak, badge]) m.castShadow = false;
  head.add(cap);
}
/** Where the cap sits from the head bone (m): up the skull, and a little forward. */
const CAP_AT = { up: 0.165, fwd: 0.01 } as const;

/** The police's model (thug-model.ts POLICE): a 1946 patrolman, cap, overcoat and holstered gun all in the mesh. */
const PATROLMAN = 'patrolman';

/**
 * A policeman: no gun out, and only the places he should not be count. In the
 * patrolman's model (the primitive cap only on an older build without it).
 */
const police = (id: string, x: number, z: number, facing: number, rest: Partial<GuardSpec> = {}): GuardSpec =>
  man(id, x, z, 0, facing, { kind: 'grunt', gun: undefined, noAlert: true, voice: 2, model: PATROLMAN, ...rest });

/**
 * The officer at the tape (the user, 2026-12-20: "I don't want him to be able to be alarmed in any way for now. Just
 * talk with Pierce."). Not one of the guards: nothing he sees or hears is weighed, no "?" or "!" over him. He stands
 * looking at the street, now and then up the pavement to the west; turns to face Pierce when he comes up; talks. Only
 * if Pierce steps over the tape right under his nose does he walk him back to the corner (no alarm: a word, a fade).
 */
export const OFFICER = {
  at: { x: 40, z: -4.7, y: 0.12 },
  facing: YAW.south,
  glance: { facing: YAW.west + 0.35, every: 9, hold: 3.5 },
  /** He turns to Pierce inside this (m), on the pavement. */
  turnTo: 6.5,
  /** Over the tape and this near him: walked back. */
  stops: 9,
} as const;

/** The men, by zone. Police in the alley; the Eye's men on the roofs (the crew in her rooms are scripted). */
export const WHITLOCK_MEN: readonly GuardSpec[][] = [
  // Linden Avenue: only the officer at the tape (OFFICER), who is not a guard.
  [],
  // The alley: Mulligan with his flashlight, end to end.
  [police('copAlley', 58, -22.6, YAW.west, { voice: 3, torch: true, patrol: beat([58, -22.6], [22.5, -22.6]) })],
  // The fire escape: nobody (the neighbours are the danger).
  [],
  // Her rooms: nobody until the crew.
  [],
  // The roofs: one walking the Linden Arms, one by the Mercantile's tank, looking back over the way he will come.
  [
    man('roofA', 62, -15.5, ROOF2, YAW.west, { voice: 4, patrol: beat([62, -15.5], [52.6, -15.5]) }),
    man('roofB', 70.5, -14.4, ROOF3, YAW.west, { voice: 5, gun: 'tommy', glance: { facing: YAW.south, every: 8, hold: 3.5 } }),
    man('roofC', 77.5, -11, ROOF3, YAW.north, { kind: 'grunt', gun: undefined, voice: 1, glance: { facing: YAW.west, every: 10, hold: 4 } }),
  ],
];

const TRACES: readonly Trace[] = [
  { id: 'wlLeaves', kind: 'footprints', label: 'Linden leaves, crushed on the steps: someone went up after the rain', x: wx(36.5), z: -5.4, to: { x: wx(40), z: -6.2 } },
  { id: 'wlCellar', kind: 'footprints', label: "Rubber soles, two men, from the cellar door and back: the day crew's way in", x: wx(46), z: -21.8, to: WHITLOCK_SPOTS.cellar },
  {
    id: 'wlRugDrag',
    kind: 'drag',
    label: 'Drag marks at the rug: it was pulled back, and laid square again',
    x: WHITLOCK_SPOTS.rug.x,
    z: WHITLOCK_SPOTS.rug.z,
    y: HER_FLOOR,
    to: { x: WHITLOCK_SPOTS.rug.x + 1.2, z: WHITLOCK_SPOTS.rug.z - 0.4 },
    required: true,
  },
  { id: 'wlWindow', kind: 'door', label: 'Her window: unlatched, and the sill wiped clean', x: WHITLOCK_SPOTS.windowOut.x, z: WHITLOCK_SPOTS.windowOut.z, y: HER_FLOOR },
];

/** The officer on Linden Avenue, if he talks to him from the pavement. */
const OFFICER_LINES = {
  what: "A lady on the top floor. Fell asleep with the gas on, they're saying.",
  wait: 'The day crew. Nobody goes up until they have been. Captain\'s orders.',
  knew: 'Then do yourself a favour, mister, and remember her some other way. And the alley\'s no better: Mulligan walks it.',
} as const;

interface Interactable extends Highlightable {
  y?: number;
  use(): void;
}

export class Chapter3 implements Chapter {
  readonly guards: GuardSystem;
  readonly interactables: Interactable[] = [];
  readonly traces = TRACES;
  private readonly found = new Set<string>();
  private readonly seen = new Set<string>();
  private notes: CaseNote[] = [];
  private objective = '';
  private time = 0;
  private kills = 0;
  private takedowns = 0;
  private spotted = 0;
  private sinceSpotted = 99;
  private shots = 0;
  /** Times the police or a neighbour sent him back. */
  private walkedBack = 0;
  private zone = 0;
  private readonly spawned = new Set<number>();
  private readonly police = new Set<Guard>();
  /** A walk-back (or the crew's discovery) under way: nothing else counts until it is done. */
  private caughtBusy = false;
  /** A policeman has him and is saying so (the walk-back follows). */
  private copSaw = false;
  /** Seconds he has been in a lit window's light. */
  private neighbour = 0;
  /** The crew's visit: when it began (chapter time), its two men, how far through it is. */
  private crewAt = -1;
  private crew: Guard[] = [];
  private crewStep = 0;
  private readonly crewLegs = [0, 0];
  private hideBy = -1;
  private chaserAt = -1;
  /** On the roofs, the police still to go once he can't see them (policeLeave). */
  private policeLeaving = false;
  private carHere = true;
  private talk: Talk | null = null;
  private readonly asked = new Set<string>();
  private cues: { at: number; run: () => void }[] = [];
  private afterClue: (() => void) | null = null;
  private afterComic: (() => void) | null = null;
  private open: ClueView | null = null;
  private searching: Guard | null = null;
  private ended = false;
  private disposed = false;
  private readonly rockMeshes: THREE.Object3D[] = [];
  /** The officer at the tape (OFFICER): a figure the chapter keeps, not a guard. Seconds into his glance cycle. */
  private officerMan: Enemy | null = null;
  private officerClock = 0;
  /** The Linden Diner across the avenue: Gus, his bread, his gossip (linden-diner.ts). */
  private diner: LindenDiner | null = null;

  constructor(
    private readonly host: StoryHost,
    private readonly start: DockStart,
  ) {
    const guardHost: GuardHost = {
      scene: host.scene,
      player: host.player,
      boxes: host.boxes,
      thugs: host.thugs,
      physics: () => host.physics(),
      say: (g, text) => this.guardSays(g, text, true),
      bark: (g, text) => this.guardSays(g, text, false),
      shoot: (g, from, to, hit) => this.guardShoots(g, from, to, hit),
      // A policeman's hands only ever walk him back (and the walk-back is already on its way).
      damagePlayer: (n) => this.zone === Z.roofs && host.damagePlayer(n),
      subduePlayer: (n) => this.zone === Z.roofs && host.damagePlayer(n),
      addEnemy: (e) => host.addEnemy(e),
      removeEnemy: (e) => host.removeEnemy(e),
      spotted: (g) => this.onSpotted(g),
      peaceBroken: () => undefined,
      litAt: (x, z, y) => this.litAt(x, z, y),
      indoors: (at) => this.inHerRooms(at),
      ignores: (g) => this.police.has(g) && !this.offLimits(),
    };
    this.guards = new GuardSystem(guardHost);
    this.guards.nav = new Nav(() => host.boxes, WHITLOCK_FLOORS, WHITLOCK_DROPS);
    host.setRain(RAIN);
    host.setAtmosphere(FOG, 0);
    host.player.setCoat(true);

    this.zone = Math.min(start.zone, WHITLOCK_ZONES.length - 1);
    const saved = start.restart ? start.saved : undefined;
    if (saved) {
      this.time = saved.time;
      this.kills = saved.kills;
      this.takedowns = saved.takedowns;
      this.spotted = saved.spotted;
      this.shots = saved.shots;
      this.notes = [...saved.notes];
      for (const id of saved.found) this.found.add(id);
      for (const id of saved.seen) this.seen.add(id);
    }
    const w = host.whitlock;
    w?.setLadder(this.seen.has('ladder') ? 1 : 0);
    w?.setRug(this.seen.has('rug'));
    w?.setBoard(this.seen.has('board'));
    w?.setWindow(this.seen.has('window'));
    if (w) {
      w.notebook.visible = this.seen.has('board') && !this.found.has('whitNotebook');
      w.broom.visible = !this.seen.has('broom');
    }
    this.spawnZone(this.zone);
    if (this.zone < Z.roofs) {
      this.spawnOfficer();
      host.whitlock?.setPolice(true); // the map outlives a chapter: back from a later checkpoint, they're there again
    } else this.policeGone();
    this.buildInteractables();
    this.openDiner();
    this.rockPiles();
    host.sounds.preload([...SFX.gunshot, ...SFX.tommy, ...SFX.punch.slice(0, 2), ...SFX.thud.slice(0, 2), SFX.door[0], ...SFX.hitMetal.slice(0, 2)]);
    host.emit({ type: 'case-notes', notes: [...this.notes] });
    host.tally(null);
    // His gun stays holstered until the roofs: there is no one here he would draw on.
    host.disarm(this.zone < Z.roofs);

    const zone = WHITLOCK_ZONES[this.zone];
    if (start.restart) {
      host.placeAt(zone.start);
      this.setObjective(this.objectiveFor(this.zone));
      // Back in her rooms with the notebook and the crew still to come: they come.
      if (this.zone === Z.rooms && this.found.has('whitNotebook') && !this.seen.has('crewDone')) this.later(3, () => this.keyInTheDoor());
    } else {
      host.arriveOnStreet(zone.start, WHITLOCK_SHOT, WHITLOCK_SHOT.title, WHITLOCK_SHOT.subtitle);
      this.setObjective(OBJECTIVES.avenue);
      this.later(WHITLOCK_SHOT.duration + 0.8, () => this.thought('wlArrive'));
    }
  }

  get prompt(): string | null {
    if (this.ended || this.caughtBusy || !this.host.player.alive || this.host.player.rising || this.talk) return null;
    if (this.zone === Z.roofs && this.guards.canTakedown()) return '[F] TAKE HIM DOWN';
    const p = this.nearest()?.prompt();
    return p ? `[E] ${p}` : null;
  }

  // ---------------------------------------------------------------- engine → chapter

  update(dt: number): void {
    if (this.ended) return;
    this.time += dt;
    this.sinceSpotted += dt;
    this.guards.update(dt);
    this.updateOfficer(dt);
    if (this.policeLeaving) this.policeLeave();
    this.diner?.update(dt);
    if (this.cues.length) {
      const due = this.cues.filter((c) => c.at <= this.time);
      if (due.length) {
        this.cues = this.cues.filter((c) => c.at > this.time);
        for (const c of due) c.run();
      }
    }
    const p = this.host.player.position;
    const lx = p.x - WX;
    if (this.zone === Z.avenue && !this.caughtBusy && (p.z < -19.6 || (lx > 26 && lx < 30 && p.z < -12)) && p.y < 1.5) this.enterZone(Z.alley);
    if (this.zone === Z.avenue && !this.seen.has('wlCordon') && lx > 22) {
      this.seen.add('wlCordon');
      this.thought('wlCordon');
    }
    if (this.zone === Z.alley && !this.seen.has('wlAlley') && p.z < -19.8) {
      this.seen.add('wlAlley');
      this.later(0.6, () => this.thought('wlAlley'));
    }
    if (this.zone === Z.escape) this.updateNeighbours(dt, lx, p.y, p.z);
    // A policeman after him (a noise brought him) who has him in sight where he should not be: that is being seen too.
    if (!this.caughtBusy && this.offLimits()) {
      for (const g of this.police) if (g.alive && g.state === 'alert' && g.unseen < 0.3 && Math.hypot(g.enemy.position.x - p.x, g.enemy.position.z - p.z) < 14) this.onSpotted(g);
    }
    if (this.crewAt >= 0) this.updateCrew();
    if (this.hideBy >= 0 && this.time >= this.hideBy) this.crewComesIn();
    if (this.chaserAt >= 0 && this.time >= this.chaserAt) this.chaserComes();
    if (this.zone === Z.roofs && !this.seen.has('wlView') && lx > 52 && p.y > ROOF2 - 0.5) {
      this.seen.add('wlView');
      this.later(1, () => this.guards.awareness() !== 'combat' && this.thought('wlView'));
    }
    // Fallen off the escape or a roof (he can't be killed by it here): back where the zone began.
    if (p.y < -2) this.host.placeAt(WHITLOCK_ZONES[this.zone].start);
  }

  // ---------------------------------------------------------------- the officer at the tape

  /**
   * Up on the roofs the police have gone (the user, 2026-12-21: "after climbing the rooftop, make the policeman disappear
   * and the police car also"): the officer at the tape, Mulligan and anyone of theirs, and the patrol car.
   */
  private policeGone(): void {
    this.dropOfficer();
    for (const g of [...this.police]) this.guards.remove(g);
    this.police.clear();
    this.host.whitlock?.setPolice(false);
    this.carHere = false;
    this.policeLeaving = false;
  }

  /**
   * Up on the roofs, each of the police (the officer at the tape, Mulligan, the car) goes the moment he is out of
   * Pierce's sight: off the screen, or behind a building. Nobody blinks out while he is looking at them.
   */
  private policeLeave(): void {
    const unseen = (at: THREE.Vector3, r: number): boolean => this.outOfSight(at, r);
    for (const g of [...this.police]) {
      if (!unseen(seenAt.copy(g.enemy.position).setY(g.enemy.position.y + 1.2), 1)) continue;
      this.guards.remove(g);
      this.police.delete(g);
    }
    const o = this.officerMan;
    if (o && unseen(seenAt.copy(o.position).setY(o.position.y + 1.2), 1)) this.dropOfficer();
    const car = this.host.whitlock?.policeCar ?? [];
    let carGone = !this.carHere;
    if (this.carHere) {
      seenBox.makeEmpty();
      for (const c of car) seenBox.expandByObject(c);
      carGone = seenBox.isEmpty() || unseen(seenBox.getCenter(seenAt), seenBox.getSize(seenSize).length() / 2);
      if (carGone) {
        this.carHere = false;
        this.host.whitlock?.setPolice(false);
      }
    }
    if (carGone && !this.officerMan && !this.police.size) this.policeLeaving = false;
  }

  /** A ball (`at`, radius `r`) the camera can't see: off the screen, or a building between. */
  private outOfSight(at: THREE.Vector3, r: number): boolean {
    const cam = this.host.camera;
    cam.updateMatrixWorld();
    viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    view.setFromProjectionMatrix(viewProj);
    if (!view.intersectsSphere(seenBall.set(at, r))) return true;
    // Its middle and its top: a car beside a man hides his middle, not his head.
    const eye = cam.getWorldPosition(eyeAt);
    if (hasLineOfSight(eye, at, this.host.boxes)) return false;
    return !hasLineOfSight(eye, seenTop.copy(at).setY(at.y + r), this.host.boxes);
  }

  private dropOfficer(): void {
    if (!this.officerMan) return;
    this.officerMan.releaseCharacter();
    this.officerMan.dispose(this.host.scene);
    this.officerMan = null;
  }

  private spawnOfficer(): void {
    const h = this.host;
    const o = OFFICER;
    const e = new Enemy('grunt', h.scene, wx(o.at.x), o.at.z, h.thugs.named(PATROLMAN) ?? h.thugs.pick('grunt', () => 0.74));
    e.keepBody = true;
    e.position.y = o.at.y;
    e.facing = o.facing;
    e.model.setArmed?.(false);
    policeCap(e);
    // Talking to Pierce: the talk clip (keyed over his calm idle) in place of the idle while the conversation is open.
    const animate = e.model.animate;
    if (animate) e.model.animate = (dt, m) => animate(dt, this.talk && m.state === 'idle' ? { ...m, state: 'talk' as MotionState } : m);
    this.officerMan = e;
  }

  /** He stands, glances west now and then, turns to Pierce when he comes up; over the tape by him, he walks him back. */
  private updateOfficer(dt: number): void {
    const e = this.officerMan;
    if (!e) return;
    const h = this.host;
    const physics = h.physics();
    if (physics && !e.character) e.character = physics.addCharacter(e.stats.radius, e.stats.height, e.position.x, e.position.y, e.position.z);
    const p = h.player.position;
    const dx = p.x - e.position.x;
    const dz = p.z - e.position.z;
    const d = Math.hypot(dx, dz);
    const near = p.y < 1.5 && d < OFFICER.turnTo;
    this.officerClock = near ? 0 : this.officerClock + dt;
    const g = OFFICER.glance;
    const glancing = this.officerClock % g.every > g.every - g.hold;
    e.facing = near ? yawTo(dx, dz) : glancing ? g.facing : OFFICER.facing;
    e.model.setArmed?.(false);
    e.updateVisuals(dt, 0);
    if (this.zone === Z.avenue && !this.caughtBusy && !this.copSaw && d < OFFICER.stops && this.overTheTape()) {
      this.copSaw = true;
      e.facing = yawTo(dx, dz);
      this.say('THE OFFICER', WALKED_BACK.text, POLICE_VO(WALKED_BACK.text), 1, 0, undefined, e.position);
      this.later(2.2, () => {
        this.copSaw = false;
        this.caught(WALKED_BACK.card, Z.avenue);
      });
    }
  }

  /** Inside the cordon on the Whitlock's steps (the tape runs between the sawhorses, x 33.4..46.6, at z -4.5). */
  private overTheTape(): boolean {
    const p = this.host.player.position;
    const lx = p.x - WX;
    return p.y < 1.5 && lx > 33.6 && lx < 46.4 && p.z < -4.8 && p.z > -7;
  }

  /** Is he somewhere a policeman would stop him: past the tape, in the alley, off the ground? */
  private offLimits(): boolean {
    const p = this.host.player.position;
    return restricted(p.x - WX, p.y, p.z);
  }

  private inHerRooms(p: { x: number; y: number; z: number } = this.host.player.position): boolean {
    const lx = p.x - WX;
    return p.y > HER_FLOOR - 0.6 && p.y < ROOF - 0.5 && lx > 30 && lx < 50 && p.z > -20 && p.z < -6;
  }

  /** In a working lamp's light, on the floor it lights. */
  private litAt(x: number, z: number, y: number): boolean {
    if (!this.host.litAt(x, z, y)) return false;
    return WHITLOCK_LAMPS.some((l) => Math.abs(y - l.floor) < 2.6 && Math.hypot(l.x - x, l.z - z) < l.reach * 0.8);
  }

  /** On the fire escape in a lit window's light, upright or running on the iron: the neighbour sees him. */
  private updateNeighbours(dt: number, lx: number, y: number, z: number): void {
    if (this.caughtBusy) return;
    const p = this.host.player;
    const inLight = z > -21.5 && LIT_WINDOWS.some((w) => Math.abs(y - w.y) < 0.4 && lx > w.x0 && lx < w.x1);
    const onIron = y > LANDINGS[0] - 0.5 && z < -19.9;
    let rate = 0;
    if (inLight) rate += p.crouching ? 1 / 3 : 1;
    if (onIron && p.running) rate += 0.8; // the whole escape rings
    if (inLight && !this.seen.has('wlLitWindow')) {
      this.seen.add('wlLitWindow');
      this.host.emit({ type: 'note', text: 'A LIT WINDOW: KEEP LOW, KEEP SLOW' });
    }
    this.neighbour = rate > 0 ? this.neighbour + rate * dt : Math.max(0, this.neighbour - dt * 0.5);
    if (this.neighbour >= NEIGHBOUR_SEES) {
      this.neighbour = 0;
      this.host.emit({ type: 'note', text: NEIGHBOUR.text.toUpperCase() });
      this.host.sounds.play(pick(SFX.door), 0.5);
      this.caught(NEIGHBOUR.card, Z.alley);
    }
  }

  /** A policeman saw him where he should not be; the crew saw him in her rooms. Counted, and sent back. */
  private onSpotted(g: Guard): void {
    if (this.sinceSpotted > 4) this.spotted++;
    this.sinceSpotted = 0;
    if (this.caughtBusy) return;
    if (this.police.has(g)) {
      if (this.copSaw) return;
      this.copSaw = true;
      this.say('THE OFFICER', WALKED_BACK.text, POLICE_VO(WALKED_BACK.text), 1, 0, undefined, g.enemy.position);
      this.later(2.2, () => {
        this.copSaw = false;
        this.caught(WALKED_BACK.card, this.zone);
      });
    } else if (this.crew.includes(g)) {
      this.caught(CREW_SAW, Z.rooms);
    }
  }

  /** Black, the card; then back where zone `k` began, its men as they were. */
  private caught(card: string, k: number): void {
    if (this.caughtBusy) return;
    this.caughtBusy = true;
    this.walkedBack++;
    const h = this.host;
    if (h.player.hidden) h.player.setHidden(false);
    h.fade(card, 2.6, () => {
      this.caughtBusy = false;
      this.neighbour = 0;
      // The crew's visit starts over (the notebook stays found: he goes back to the moment after).
      this.endCrew();
      for (const g of [...this.guards.guards]) this.guards.remove(g);
      this.police.clear();
      this.spawned.clear();
      if (k < this.zone) this.zone = k;
      this.spawnZone(this.zone);
      h.placeAt(WHITLOCK_ZONES[this.zone].start);
      this.setObjective(this.objectiveFor(this.zone));
      if (this.zone === Z.rooms && this.found.has('whitNotebook') && !this.seen.has('crewDone')) this.later(3, () => this.keyInTheDoor());
    });
  }

  private enterZone(k: number): void {
    if (k <= this.zone) return;
    this.zone = k;
    for (const g of [...this.guards.guards]) {
      // The police stay on their beat below him until he is up on the roofs (the user, 2026-12-21: Mulligan vanished
      // as he climbed the alley ladder); then they go as soon as he can't see them go (policeLeave).
      if (g.alive && this.police.has(g)) continue;
      if (g.state !== 'alert' || !g.alive) {
        this.police.delete(g);
        this.guards.remove(g);
      }
    }
    this.spawnZone(k);
    this.setObjective(this.objectiveFor(k));
    this.host.checkpoint(k, this.saved());
    if (k === Z.escape) this.later(1.2, () => this.thought('wlEscape'));
    if (k === Z.rooms) this.later(1.0, () => this.thought('wlRooms'));
    if (k === Z.roofs) {
      this.policeLeaving = true;
      this.host.disarm(false); // his gun back in his hand: these men will use theirs
      this.later(1.0, () => this.thought('wlRoof'));
      this.chaserAt = this.time + CHASER_AFTER;
    }
  }

  private objectiveFor(k: number): string {
    const O = OBJECTIVES;
    if (k === Z.avenue) return O.avenue;
    if (k === Z.alley) return this.seen.has('ladder') ? O.climb : this.seen.has('wlLadderUp') && !this.seen.has('broom') ? O.broom : O.alley;
    if (k === Z.escape) return O.climb;
    if (k === Z.rooms) {
      if (this.seen.has('crewDone')) return O.out;
      if (this.found.has('whitNotebook')) return O.hide;
      if (this.seen.has('board')) return O.notebook;
      if (this.seen.has('rug')) return this.seen.has('knife') ? O.lift : O.board;
      return O.rooms;
    }
    return O.roofs;
  }

  private spawnZone(k: number): void {
    // Back from a checkpoint on the escape or in her rooms: Mulligan is still on his beat below.
    if (k > Z.alley && k < Z.roofs) this.spawnZone(Z.alley);
    if (this.spawned.has(k) || !WHITLOCK_MEN[k]) return;
    this.spawned.add(k);
    for (const spec of WHITLOCK_MEN[k]) {
      const g = this.guards.spawn(spec);
      if (spec.id.startsWith('cop')) {
        this.police.add(g);
        policeCap(g.enemy);
      }
    }
  }

  // ---------------------------------------------------------------- the crew

  /** The notebook is in his pocket: a key in the door. He has HIDE_SECONDS to be in the wardrobe. */
  private keyInTheDoor(): void {
    if (this.seen.has('crewDone') || this.crewAt >= 0 || this.hideBy >= 0) return;
    const s = this.host.sounds;
    const at = WHITLOCK_SPOTS.crewIn;
    s.playFrom(pick(SFX.door), { x: at.x, z: at.z }, 0.7, 25);
    this.host.emit({ type: 'note', text: 'A KEY IN THE DOOR, OUT IN THE HALL' });
    this.thought('wlKey');
    this.setObjective(OBJECTIVES.hide);
    this.hideBy = this.time + (this.seen.has('tossed') ? HIDE_SECONDS_LOUD : HIDE_SECONDS);
  }

  /** They come in off the stairs: two of the Eye's men, with a key. */
  private crewComesIn(): void {
    this.hideBy = -1;
    const S = WHITLOCK_SPOTS;
    const lx = S.crewIn.x - WX;
    this.crew = [
      this.guards.spawn(man('crewA', lx, S.crewIn.z, HER_FLOOR, YAW.north, { voice: 4 })),
      this.guards.spawn(man('crewB', lx - 0.2, S.crewIn.z - 1.1, HER_FLOOR, YAW.north, { voice: 5, kind: 'grunt', gun: undefined })),
    ];
    this.crewAt = this.time;
    this.crewStep = 0;
    this.crewLegs[0] = this.crewLegs[1] = 0;
    this.host.sounds.playFrom(pick(SFX.door), { x: S.crewIn.x, z: S.crewIn.z }, 0.8, 25);
    if (this.host.player.hidden) this.setObjective(OBJECTIVES.listen);
  }

  private updateCrew(): void {
    const t = this.time - this.crewAt;
    // Each man walks his own legs in order: the next once he is where the last one took him, and it is time.
    let walking = false;
    ([0, 1] as const).forEach((who) => {
      const g = this.crew[who];
      if (!g?.alive || g.state === 'alert' || !this.guards.guards.includes(g)) return;
      const legs = CREW_MOVES.filter((m) => m.who === who);
      const k = this.crewLegs[who];
      const last = k > 0 ? WHITLOCK_SPOTS[legs[k - 1].to] : null;
      const there = !last || Math.hypot(g.enemy.position.x - last.x, g.enemy.position.z - last.z) < 0.7 || g.state === 'post';
      const near = last && Math.hypot(g.enemy.position.x - last.x, g.enemy.position.z - last.z) < 1.3;
      if (k === legs.length && near) {
        // Out through the landing's door and down the stairs: gone.
        this.guards.remove(g);
        this.host.sounds.playFrom(pick(SFX.door), { x: WHITLOCK_SPOTS.crewIn.x, z: WHITLOCK_SPOTS.crewIn.z }, 0.5, 25);
        return;
      }
      walking = true;
      if (there && k < legs.length && legs[k].at <= t) {
        const to = WHITLOCK_SPOTS[legs[k].to];
        this.guards.sendTo(g, to.x, to.z, 'room');
        this.crewLegs[who] = k + 1;
      }
    });
    while (this.crewStep < CREW_TALK.length && CREW_TALK[this.crewStep].at <= t) {
      const line = CREW_TALK[this.crewStep++];
      const g = this.crew[line.who];
      if (g?.alive && g.state !== 'alert') this.guardSays(g, line.text, true, true);
    }
    if (t >= CREW_GONE && (!walking || t >= CREW_GONE + 12)) {
      this.endCrew();
      this.seen.add('crewDone');
      this.host.sounds.playFrom(pick(SFX.door), { x: WHITLOCK_SPOTS.crewIn.x, z: WHITLOCK_SPOTS.crewIn.z }, 0.6, 25);
      this.setObjective(OBJECTIVES.out);
      this.later(1.5, () => this.thought('wlCrewGone'));
      this.host.checkpoint(Z.rooms, this.saved());
    }
  }

  private endCrew(): void {
    for (const g of this.crew) if (this.guards.guards.includes(g)) this.guards.remove(g);
    this.crew = [];
    this.crewAt = -1;
    this.hideBy = -1;
  }

  /** One of them saw the window: he comes up the fire escape and over the parapet behind him. */
  private chaserComes(): void {
    const at = WHITLOCK_SPOTS.roofLadder;
    // First he is heard on the iron below, a few seconds before he shows.
    if (!this.seen.has('wlChaserClimbs')) {
      this.seen.add('wlChaserClimbs');
      this.host.sounds.playFrom(pick(SFX.hitMetal), { x: at.x, z: at.z }, 0.55, 40);
      this.host.emit({ type: 'note', text: 'FEET ON THE FIRE ESCAPE, COMING UP' });
      this.chaserAt = this.time + 3.5;
      return;
    }
    // He comes over the parapet only while Pierce isn't looking at the ladder's head (the user, 2026-12-21: "an enemy
    // just spawns out of nowhere"); watched, he waits on the escape below.
    if (!this.outOfSight(seenAt.set(at.x, ROOF + 1, -18.4), 1.2)) return;
    this.chaserAt = -1;
    this.host.sounds.playFrom(pick(SFX.hitMetal), { x: at.x, z: at.z }, 0.7, 40);
    this.thought('wlChase');
    const g = this.guards.spawn(man('chaser', at.x - WX, -18.4, ROOF, YAW.north, { voice: 4 }));
    this.guards.alert(g, false, this.host.player.position);
  }

  // ---------------------------------------------------------------- [E], [F]

  interact(): void {
    if (this.ended || this.caughtBusy || this.host.player.rising || this.talk) return;
    const it = this.nearest();
    if (it?.prompt()) it.use();
  }

  takedown(): void {
    if (this.zone !== Z.roofs || this.host.player.rising) return;
    const g = this.guards.tryTakedown();
    if (!g) return;
    this.takedowns++;
    this.kills++;
    this.rollLoot(g, true);
    this.host.addXp(this.host.killXp(g.enemy, true));
    const p = this.host.player.position;
    const e = g.enemy;
    const order = TAKEDOWNS.map((t) => t.n);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const y = p.y + 0.5;
    const c = choreographClear(order, p.x, p.z, e.position.x, e.position.z, e.facing, (ax, az, bx, bz) => this.clearLine(ax, az, bx, bz, y));
    this.host.player.takedown(`takedown_${c.takedown.n}`, c.x, c.z, c.facing, c.thomasWait, c.seconds, c.thomasEnd, c.rate);
    e.fallTo(c.fall, c.thugFacing, c.thugWait, c.body.x, c.body.z, c.rate);
    const hit = c.impactAt * 1000;
    const s = this.host.sounds;
    setTimeout(() => !this.disposed && s.play(pick(SFX.punch), 0.8), hit);
    setTimeout(() => !this.disposed && s.play(pick(SFX.thud), 0.7), hit + 120);
    const at = e.position;
    setTimeout(() => !this.disposed && s.playAt(pick(SFX.bodyFall), at.x, at.z, 0.8), hit + TAKEDOWN_LANDS * 1000);
    setTimeout(() => !this.disposed && this.host.effects.bloodPool(at), hit + TAKEDOWN_LANDS * 1000 + 300);
    setTimeout(() => !this.disposed && this.host.emit({ type: 'hit', kill: true }), hit);
  }

  private clearLine(ax: number, az: number, bx: number, bz: number, y: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const k = d > 1e-6 ? (d + TAKEDOWN_CLEAR) / d : 1;
    return hasLineOfSight(clearFrom.set(ax, y, az), clearTo.set(ax + (bx - ax) * k, y, az + (bz - az) * k), this.host.boxes);
  }

  onLightOut(): void {
    // nothing to say
  }

  onShot(silenced: boolean): void {
    this.shots++;
    this.guards.onPlayerShot(silenced);
  }

  damageScale(enemy: Enemy, silenced: boolean): number {
    return this.guards.damageScale(enemy, silenced);
  }

  onEnemyHit(enemy: Enemy, killed: boolean): void {
    if (killed) this.kills++;
    const g = this.guards.find(enemy);
    if (g && killed) this.rollLoot(g, false);
    if (g) {
      const at = enemy.position;
      if (killed) {
        this.host.sounds.playAt(pick(SFX.death), at.x, at.z, 0.9, 45);
        setTimeout(() => !this.disposed && this.host.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.8), 600);
      } else {
        this.guardSays(g, pick(['aagh', "I'm hit!"]), false);
      }
    }
    this.guards.onGuardHit(enemy, killed);
  }

  onTraceRead(t: Trace): void {
    if (t.id === 'wlRugDrag' && this.zone === Z.rooms && !this.seen.has('rug')) {
      this.seen.add('rugRead');
      this.later(0.4, () => this.thought('wlRugRead'));
    }
  }

  useHotspot(): void {
    // no painted rooms here
  }

  closeClue(): void {
    this.host.sounds.stop('thomas');
    const after = this.afterClue;
    this.afterClue = null;
    this.open = null;
    this.host.show(null, null);
    after?.();
  }

  leaveRoom(): void {
    if (this.open) this.closeClue();
  }

  // ---------------------------------------------------------------- talk: the officer, and the decision

  chooseTalk(i: number): void {
    const t = this.talk;
    if (!t) return;
    const line = t.choose(i);
    this.showTalk(line);
  }

  talkNext(): void {
    const t = this.talk;
    if (!t) return;
    const line = t.next();
    this.showTalk(line);
  }

  closeTalk(): void {
    this.talk = null;
    this.host.sounds.stop('talk');
    this.host.showTalk(null);
    this.host.show(null, null);
  }

  private showTalk(line: TalkLine | null): void {
    const t = this.talk;
    if (!t) return;
    if (!t.open) return this.closeTalk();
    if (line?.voice) this.host.sounds.play(line.voice, 1, 0, 0, 'talk');
    this.host.showTalk(t.view());
  }

  private openTalk(conv: Conversation): void {
    this.talk = new Talk(conv, () => this.host.charisma(), this.asked);
    this.host.showTalk(this.talk.view());
  }

  private officer(): Conversation {
    const cop = (text: string): TalkLine => ({ speaker: 'THE OFFICER', text, voice: POLICE_VO(text) });
    return {
      id: 'officer',
      title: 'THE OFFICER',
      sub: 'COLLAR UP AGAINST THE RAIN, HANDS BEHIND HIS BACK. HE WATCHES THE STREET, NOT THE HOUSE.',
      choices: [
        { id: 'what', label: '"WHAT HAPPENED HERE?"', reply: [cop(OFFICER_LINES.what), { speaker: 'THOMAS', text: THOMAS.wlTheySay, voice: THOMAS_VO('wlTheySay') }] },
        {
          id: 'wait',
          label: '"WHO ARE YOU WAITING FOR?"',
          reply: [cop(OFFICER_LINES.wait)],
          then: () => this.seen.add('dayCrew'),
        },
        { id: 'knew', label: '"I KNEW HER."', charisma: 2, reply: [cop(OFFICER_LINES.knew)], ends: true },
      ],
    };
  }

  private decision(): Conversation {
    return {
      id: 'notebook',
      title: 'HER NOTEBOOK',
      sub: 'THE RAIN ON THE OILCLOTH. YOUR NAME IN THE MARGINS, OVER AND OVER.',
      choices: [
        {
          id: 'keep',
          label: 'KEEP IT WHOLE',
          reply: [{ speaker: 'THOMAS', text: THOMAS.wlKeep, voice: THOMAS_VO('wlKeep') }],
          then: () => this.decide('whole'),
          ends: true,
        },
        {
          id: 'tear',
          label: 'TEAR OUT THE PAGES WITH YOUR NAME',
          reply: [{ speaker: 'THOMAS', text: THOMAS.wlTear, voice: THOMAS_VO('wlTear') }],
          then: () => this.decide('torn'),
          ends: true,
        },
      ],
    };
  }

  /** What he did with her notebook, for the chapters after (spec 0055: a choice that is remembered). */
  private decide(choice: 'whole' | 'torn'): void {
    this.seen.add('decided');
    this.seen.add(`notebook_${choice}`);
    try {
      globalThis.localStorage?.setItem('arenaOps.notebook', choice);
    } catch {
      // private mode: the choice lives only in this run's results
    }
    if (choice === 'torn') this.host.sounds.play(pick(SFX.paper), 0.8);
    this.later(0.6, () => {
      this.ended = true;
      this.host.fade('', 3, () => this.finish(choice));
    });
  }

  comicDone(): void {
    const then = this.afterComic;
    this.afterComic = null;
    this.host.show(null, null);
    then?.();
  }

  dispose(): void {
    this.disposed = true;
    this.cues = [];
    this.guards.dispose();
    this.dropOfficer();
    this.diner?.dispose();
    this.diner = null;
    for (const pile of this.rockMeshes) this.host.scene.remove(pile);
    const first = this.rockMeshes[0]?.children[0] as THREE.Mesh | undefined;
    first?.geometry.dispose();
    (first?.material as THREE.Material | undefined)?.dispose();
    this.rockMeshes.length = 0;
    // The map's things as they were (a new run starts with them so).
    const w = this.host.whitlock;
    w?.setLadder(0);
    w?.setRug(false);
    w?.setBoard(false);
    w?.setWindow(false);
    if (w) {
      w.notebook.visible = false;
      w.broom.visible = true;
    }
  }

  // ---------------------------------------------------------------- the Whitlock's things

  private buildInteractables(): void {
    const S = WHITLOCK_SPOTS;
    const h = this.host;
    const w = h.whitlock;
    const add = (id: string, at: { x: number; y: number; z: number }, radius: number, prompt: () => string | null, use: () => void): Interactable => {
      const it: Interactable = { id, x: at.x, z: at.z, y: at.y, radius, prompt, use };
      this.interactables.push(it);
      return it;
    };
    const here = (k: number) => this.zone === k;

    // ------------------------------------------------ Linden Avenue
    add('wlOfficer', S.copDoor, 2.4, () => {
      if (!here(Z.avenue) || !this.officerMan || this.copSaw || this.overTheTape()) return null;
      return 'TALK TO THE OFFICER';
    }, () => this.openTalk(this.officer()));
    add('wlRadio', S.radio, 1.6, () => (here(Z.avenue) ? (this.found.has('whitRadio') ? 'LISTEN TO THE RADIO AGAIN' : 'LISTEN AT THE CAR WINDOW') : null), () => this.look('whitRadio'));
    add('wlBusStop', S.busStop, 1.6, () => (here(Z.avenue) ? (this.found.has('whitTransfer') ? 'LOOK AT THE BUS STOP AGAIN' : 'LOOK AT THE BUS STOP') : null), () => this.look('whitTransfer'));

    // ------------------------------------------------ the alley
    const broom = add('wlBroom', S.broom, 1.5, () => (here(Z.alley) && !this.seen.has('broom') ? 'TAKE THE BROOM' : null), () => {
      this.seen.add('broom');
      if (w) w.broom.visible = false;
      h.sounds.play(pick(SFX.pickup), 0.5);
      h.emit({ type: 'note', text: 'A BROOM, LONG ENOUGH TO HOOK THE LADDER' });
      if (this.seen.has('wlLadderUp')) this.thought('wlBroom');
      this.setObjective(this.objectiveFor(Z.alley));
    });
    if (w) broom.meshes = [w.broom];
    add('wlLadder', S.ladder, 1.5, () => {
      if (!here(Z.alley) || h.player.climbing) return null;
      if (this.seen.has('ladder')) return 'CLIMB THE FIRE ESCAPE';
      return this.seen.has('broom') ? 'HOOK THE LADDER DOWN' : 'REACH FOR THE LADDER';
    }, () => {
      if (!this.seen.has('broom') && !this.seen.has('ladder')) {
        if (!this.seen.has('wlLadderUp')) {
          this.seen.add('wlLadderUp');
          this.thought('wlLadderUp');
        }
        this.setObjective(OBJECTIVES.broom);
        return;
      }
      if (!this.seen.has('ladder')) {
        // Down it comes, iron on iron: Mulligan hears it.
        this.seen.add('ladder');
        w?.setLadder(1);
        h.sounds.playFrom(pick(SFX.hitMetal), { x: S.ladder.x, z: S.ladder.z }, 0.9, 40);
        setTimeout(() => !this.disposed && h.sounds.playFrom(pick(SFX.hitMetal), { x: S.ladder.x, z: S.ladder.z }, 0.7, 40), 380);
        this.guards.hearNoise(S.ladder.x, S.ladder.z, LADDER_HEARD, 'rock');
        this.later(0.6, () => this.thought('wlClatter'));
        this.setObjective(OBJECTIVES.climb);
        return;
      }
      h.player.startClimb(S.ladder.x, S.ladder.z, S.ladder.yaw, LANDINGS[0] - 0.05, () => {
        h.placeAt({ x: S.ladder.x, y: LANDINGS[0], z: -20.7, yaw: YAW.east });
        this.enterZone(Z.escape);
      });
    });
    add('wlCellar', S.cellar, 1.6, () => (here(Z.alley) ? (this.found.has('whitCellar') ? 'LOOK AT THE CELLAR DOOR AGAIN' : 'LOOK AT THE CELLAR DOOR') : null), () => this.look('whitCellar'));
    const hide = (id: string, at: { x: number; y: number; z: number }, label: string, zone: number) =>
      add(id, at, 1.1, () => (!here(zone) ? null : h.player.hidden ? 'STEP OUT' : this.guards.awareness() === 'combat' ? null : label), () => {
        h.sounds.play(pick(SFX.door), 0.25);
        h.player.setHidden(!h.player.hidden);
        if (h.player.hidden) {
          h.emit({ type: 'note', text: 'HIDDEN' });
          if (id === 'wlWardrobe' && this.hideBy >= 0) {
            this.thought('wlHidden');
            this.setObjective(OBJECTIVES.listen);
          }
        }
      });
    hide('wlHideA', S.hideA, 'HIDE BEHIND THE DUMPSTER', Z.alley);
    hide('wlHideB', S.hideB, 'HIDE BEHIND THE DUMPSTER', Z.alley);

    // ------------------------------------------------ the fire escape and her window
    add('wlWindowOut', S.windowOut, 1.3, () => {
      if (this.zone < Z.escape || h.player.position.y < HER_FLOOR - 0.5) return null;
      return this.seen.has('window') ? 'CLIMB IN AT THE WINDOW' : 'TRY HER WINDOW';
    }, () => {
      if (!this.seen.has('window')) {
        this.seen.add('window');
        w?.setWindow(true);
        h.sounds.play(pick(SFX.door), 0.35);
        this.thought('wlWindow');
        return;
      }
      h.fade('', 0.7, () => {
        h.placeAt({ ...S.windowIn, yaw: YAW.south });
        this.enterZone(Z.rooms);
      });
    });
    add('wlWindowIn', S.windowIn, 1.2, () => (this.inHerRooms() && this.seen.has('window') && !h.player.hidden ? 'CLIMB OUT OF THE WINDOW' : null), () => {
      h.fade('', 0.7, () => h.placeAt({ ...S.windowOut, yaw: YAW.east }));
    });
    add('wlRoofLadder', S.roofLadder, 1.3, () => {
      if (this.zone < Z.escape || h.player.climbing || Math.abs(h.player.position.y - HER_FLOOR) > 0.5) return null;
      return this.seen.has('crewDone') ? 'CLIMB TO THE ROOF' : null;
    }, () => {
      h.player.startClimb(S.roofLadder.x, S.roofLadder.z, S.roofLadder.yaw, ROOF + 0.9, () => {
        h.placeAt({ x: S.roofLadder.x, y: ROOF, z: -18.4, yaw: YAW.east });
        this.enterZone(Z.roofs);
      }, HER_FLOOR, HER_FLOOR);
    });

    // ------------------------------------------------ her rooms
    add('wlRug', S.rug, 1.6, () => {
      if (!this.inHerRooms()) return null;
      if (!this.seen.has('rug')) return this.seen.has('rugRead') ? 'PULL BACK THE RUG' : 'SEARCH THE ROOM';
      if (!this.seen.has('board')) return this.seen.has('knife') ? 'LIFT THE LOOSE BOARD' : 'LOOK AT THE BOARDS';
      return !this.found.has('whitNotebook') ? 'TAKE WHAT IS UNDER THE BOARD' : null;
    }, () => {
      if (!this.seen.has('rug')) {
        if (this.seen.has('rugRead')) {
          this.seen.add('rug');
          w?.setRug(true);
          h.sounds.play(pick(SFX.paper), 0.4);
          this.thought('wlRug');
          this.setObjective(this.objectiveFor(Z.rooms));
          return;
        }
        // The loud way round: he turns the place over to find what the drag marks would have shown him.
        this.seen.add('tossed');
        h.sounds.play(pick(SFX.hitWood), 0.8);
        setTimeout(() => !this.disposed && h.sounds.play(pick(SFX.door), 0.6), 500);
        this.guards.hearNoise(S.rug.x, S.rug.z, TOSS_HEARD, 'rock');
        h.fade('YOU TURN THE ROOM OVER', 2.2, () => {
          this.seen.add('rug');
          w?.setRug(true);
          this.thought('wlTossed');
          this.setObjective(this.objectiveFor(Z.rooms));
        });
        return;
      }
      if (!this.seen.has('board')) {
        if (!this.seen.has('knife')) {
          this.thought('wlBoardNeedKnife');
          this.setObjective(OBJECTIVES.board);
          return;
        }
        this.seen.add('board');
        w?.setBoard(true);
        if (w) w.notebook.visible = true;
        h.sounds.play(pick(SFX.hitWood), 0.4);
        this.thought('wlBoard');
        this.setObjective(OBJECTIVES.notebook);
        return;
      }
      if (w) w.notebook.visible = false;
      this.afterClue = () => this.later(1.2, () => this.keyInTheDoor());
      this.look('whitNotebook');
    });
    add('wlKnife', S.knife, 1.3, () => (this.inHerRooms() && !this.seen.has('knife') ? 'TAKE THE BUTTER KNIFE' : null), () => {
      this.seen.add('knife');
      h.sounds.play(pick(SFX.pickup), 0.4);
      this.thought('wlKnife');
      this.setObjective(this.objectiveFor(Z.rooms));
    });
    add('wlFolders', S.folders, 1.5, () => (this.inHerRooms() ? (this.found.has('whitFolders') ? 'LOOK AT THE FOLDERS AGAIN' : 'LOOK THROUGH THE FOLDERS') : null), () => this.look('whitFolders'));
    add('wlDiploma', S.diploma, 1.5, () => (this.inHerRooms() ? (this.found.has('whitDiploma') ? 'LOOK AT THE DIPLOMA AGAIN' : 'LOOK AT THE DIPLOMA') : null), () => this.look('whitDiploma'));
    add('wlFrame', S.frame, 1.3, () => (this.inHerRooms() ? (this.found.has('whitFrame') ? 'LOOK AT THE FRAME AGAIN' : 'TURN OVER THE FRAME') : null), () => this.look('whitFrame'));
    hide('wlWardrobe', S.wardrobe, 'HIDE IN THE WARDROBE', Z.rooms);

    // ------------------------------------------------ the roofs
    add('wlMercLadder', S.mercLadder, 1.4, () => (here(Z.roofs) && !h.player.climbing && Math.abs(h.player.position.y - ROOF2) < 0.5 ? 'CLIMB THE LADDER' : null), () => {
      const L = S.mercLadder;
      h.player.startClimb(L.x, L.z, L.yaw, ROOF3 + 0.9, () => h.placeAt({ x: L.x + 1.6, y: ROOF3, z: L.z, yaw: YAW.east }), ROOF2, ROOF2);
    });
    add('wlStairDoor', S.stairDoor, 1.6, () => (here(Z.roofs) && !this.ended ? 'GO DOWN THE STAIRS' : null), () => {
      const hunted = this.guards.guards.some((g) => g.alive && g.state === 'alert'); // searching for him elsewhere is fine
      if (hunted) {
        if (!this.seen.has('wlNotYet')) {
          this.seen.add('wlNotYet');
          this.later(5, () => this.seen.delete('wlNotYet'));
          this.thought('wlNotYet');
        }
        return;
      }
      this.setObjective(OBJECTIVES.decide);
      this.thought('wlDecide');
      this.later(5.5, () => this.openTalk(this.decision()));
    });
  }

  /** Loose rocks (the user's rule): [E] fills his pockets. */
  private rockPiles(): void {
    const stone = new THREE.MeshStandardMaterial({ color: 0x55524b, roughness: 0.95 });
    const geo = new THREE.DodecahedronGeometry(1);
    for (const [i, at] of WHITLOCK_ROCKS.entries()) {
      const pile = new THREE.Group();
      pile.name = `whitlockRockPile${i}`;
      for (let k = 0; k < 5; k++) {
        const m = new THREE.Mesh(geo, stone);
        const a = k * 2.4;
        const r = k === 0 ? 0 : 0.09 + (k % 2) * 0.05;
        m.position.set(Math.cos(a) * r, 0.035, Math.sin(a) * r);
        m.scale.set(0.06 + (k % 3) * 0.015, 0.04 + (k % 2) * 0.012, 0.055 + ((k + 1) % 3) * 0.015);
        m.rotation.set(a, a * 1.7, a * 0.6);
        pile.add(m);
      }
      mergeStatic(pile); // one draw, not five (spec 0056 E5)
      pile.position.set(at.x, at.y, at.z);
      this.host.scene.add(pile);
      this.rockMeshes.push(pile);
      this.interactables.push({
        id: `whitlockRocks${i}`,
        x: at.x,
        z: at.z,
        y: at.y,
        radius: 1.1,
        prompt: () => (Math.abs(this.host.player.position.y - at.y) < 1 ? 'PICK UP ROCKS' : null),
        use: () => this.host.pocket({ kind: 'rock', amount: ROCK.max }),
        meshes: [pile],
      });
    }
  }

  // ---------------------------------------------------------------- the ending

  private finish(choice: 'whole' | 'torn'): void {
    const bonuses: string[] = [];
    if (this.walkedBack === 0) bonuses.push('NO ONE SAW: NEVER WALKED BACK');
    if (this.spotted === 0) bonuses.push('GHOST: NEVER SEEN');
    if (!this.seen.has('tossed')) bonuses.push('LIGHT TOUCH: FOUND IT WITHOUT A SOUND');
    if (this.shots === 0) bonuses.push('DRY POWDER: NOT ONE SHOT');
    if (this.found.size >= Object.keys(WHITLOCK_CLUES).length) bonuses.push('DETECTIVE: EVERY CLUE');
    if (bonuses.length) this.host.addXp(XP.award * bonuses.length);
    setTimeout(() => !this.disposed && this.host.sounds.play(THOMAS_VO('outroWhitlock'), 1, 0, 0, 'thomas'), 900);
    this.host.tally(null);
    this.host.finish({
      chapter: 'CHAPTER THREE',
      title: 'THE WHITLOCK',
      outro: THOMAS.outroWhitlock.toUpperCase(),
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      clues: this.found.size,
      cluesTotal: Object.keys(WHITLOCK_CLUES).length,
      spotted: this.spotted,
      bonuses,
      exit: 'OVER THE ROOFS',
      extra: { label: 'HER NOTEBOOK', value: choice === 'whole' ? 'KEPT WHOLE' : 'PAGES TORN OUT' },
      next: 'TO BE CONTINUED: SAINT LUCAN',
    });
  }

  // ---------------------------------------------------------------- shared machinery (as Chapter 2's)

  private saved(): DockSaved {
    return {
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      spotted: this.spotted,
      shots: this.shots,
      armed: this.zone === Z.roofs,
      notes: [...this.notes],
      found: [...this.found],
      seen: [...this.seen],
    };
  }

  private later(seconds: number, run: () => void): void {
    this.cues.push({ at: this.time + seconds, run });
  }

  private nearest(): Interactable | null {
    const p = this.host.player.position;
    for (const g of this.guards.guards) {
      if (g.enemy.alive || !g.loot?.length) continue;
      const e = g.enemy.position;
      if (Math.hypot(e.x - p.x, e.z - p.z) < 1.9 && Math.abs(e.y - p.y) < 1) {
        return { id: 'body', x: e.x, z: e.z, radius: 1.9, prompt: () => 'SEARCH THE BODY', use: () => this.searchBody(g) };
      }
    }
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.interactables) {
      if (it.y !== undefined && Math.abs(it.y - p.y) > 1.6) continue; // another floor
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d < it.radius && d < bestD && it.prompt()) {
        best = it;
        bestD = d;
      }
    }
    return best;
  }

  private rollLoot(g: Guard, takedown: boolean): void {
    if (g.loot) return;
    const table = this.host.lootTable(g.enemy);
    const gun = table === 'tommy' && !this.host.owns('thompson') ? 'thompson' : undefined;
    g.loot = rollLoot(table, { luck: this.host.luck(), takedown, gun });
  }

  private searchBody(g: Guard): void {
    if (!g.loot?.length) return;
    this.searching = g;
    this.host.sounds.play(pick(SFX.pickup), 0.3);
    this.host.showLoot(lootView('SEARCHING: THE BODY', g.loot));
  }

  takeLoot(i: number): void {
    const g = this.searching;
    const it = g?.loot?.[i];
    if (!g?.loot || !it) return;
    g.loot.splice(i, 1);
    this.host.pocket(it);
    if (it.kind === 'gun') for (const o of this.guards.guards) if (o.loot) o.loot = o.loot.filter((x) => !(x.kind === 'gun' && x.weapon === it.weapon));
    this.host.sounds.play(pick(it.kind === 'money' ? SFX.coins : SFX.pickup), 0.55);
    if (g.loot.length) this.host.showLoot(lootView('SEARCHING: THE BODY', g.loot));
    else this.closeLoot();
  }

  takeAllLoot(): void {
    while (this.searching?.loot?.length) this.takeLoot(0);
  }

  closeLoot(): void {
    if (!this.searching) return;
    this.searching = null;
    this.host.showLoot(null);
    this.host.show(null, null);
  }

  /** The Linden Diner (linden-diner.ts): Gus and his customers, the door, his two things to use. */
  private openDiner(): void {
    const h = this.host;
    const diner = new LindenDiner({
      scene: h.scene,
      map: () => h.whitlock?.diner ?? null,
      loadModel: (url) => h.loadModel(url),
      cash: () => h.cash(),
      spend: (n) => h.spend(n),
      pocket: (it) => h.pocket(it),
      note: (id) => this.noteClue(id),
      look: (id) => this.look(id),
      thought: (key) => this.thought(key),
      say: (speaker, text, voice, at) => this.say(speaker, text, voice, 1, 0, 'talk', at, 16),
      emit: (text) => h.emit({ type: 'note', text }),
      playerAt: () => h.player.position,
      coins: () => h.sounds.play(pick(SFX.coins), 0.5),
      bell: () => h.sounds.playFrom(pick(SFX.door), { x: wx(56.95), z: 7.5 }, 0.35, 18),
    });
    this.diner = diner;
    diner.interactables(
      (id, at, radius, prompt, use) => void this.interactables.push({ id, x: at.x, z: at.z, y: at.y, radius, prompt: () => (this.zone === Z.avenue ? prompt() : null), use }),
      (c) => this.openTalk(c),
    );
  }

  /** A clue heard rather than seen (Gus's): onto the case notes, no card. */
  private noteClue(id: string): void {
    const clue = WHITLOCK_CLUES[id];
    if (!clue || this.found.has(id)) return;
    this.found.add(id);
    this.notes.push({ id, title: clue.title, text: clue.text, picture: clue.picture });
    this.host.emit({ type: 'case-notes', notes: [...this.notes] });
    this.host.emit({ type: 'note', text: `NEW CLUE: ${clue.title}` });
    this.host.addXp(XP.clue);
  }

  /** Opens a clue and puts it on the case notes; Thomas reads it to himself. */
  private look(id: string): void {
    const clue = WHITLOCK_CLUES[id];
    if (!clue) return;
    if (!this.found.has(id)) {
      this.found.add(id);
      this.notes.push({ id, title: clue.title, text: clue.text, picture: clue.picture });
      this.host.emit({ type: 'case-notes', notes: [...this.notes] });
      this.host.emit({ type: 'note', text: `NEW CLUE: ${clue.title}` });
      this.host.addXp(XP.clue);
    }
    this.open = clue;
    this.host.show(clue, null);
    this.host.sounds.play(pick(SFX.paper), 0.5);
    if (THOMAS_READS[id]) this.host.sounds.play(THOMAS_VO(id), 1, 0, 0, 'thomas');
  }

  private setObjective(text: string): void {
    if (this.objective === text) return;
    this.objective = text;
    this.host.emit({ type: 'objective', text });
  }

  private thought(key: ThomasLine): void {
    this.say('THOMAS', THOMAS[key], THOMAS_VO(key), 1, 0, 'thomas');
  }

  private say(speaker: string, text: string, voice: string | null, volume = 1, pan = 0, channel?: string, at?: { x: number; y?: number; z: number }, range = 30): void {
    const perWord = speaker === 'THOMAS' ? 0.42 : 0.36;
    const seconds = Math.max(2.4, text.split(/\s+/).length * perWord + 1);
    this.host.emit({ type: 'say', speaker, text, seconds });
    if (!voice) return;
    if (at) this.host.sounds.playFrom(voice, at, volume, range, channel, undefined, 'sfx');
    else this.host.sounds.play(voice, volume, pan, 0, channel);
  }

  /** A man's line: a policeman's own words (or nothing), the Eye's men's voices as at the dock. `always`: the crew's talk. */
  private guardSays(g: Guard, said: string, subtitle: boolean, always = false): void {
    const cop = this.police.has(g);
    const text = cop ? POLICE_SAYS[said] : said;
    if (!text) return;
    const e = g.enemy.position;
    const cam = this.host.camera.position;
    const d = Math.hypot(e.x - cam.x, e.y - cam.y, e.z - cam.z);
    const voice = cop ? POLICE_VO(text) : `${VO}vo_guard${g.spec.voice}_${voiceSlug(text)}.ogg`;
    const speaker = cop ? 'THE OFFICER' : "THE EYE'S MAN";
    if ((subtitle || always) && (always || d < GUARD_VOICE_RANGE * 0.8)) this.say(speaker, text, voice, GUARD_VOICE, 0, undefined, e, GUARD_VOICE_RANGE);
    else if (d < GUARD_VOICE_RANGE) this.host.sounds.playAt(voice, e.x, e.z, GUARD_VOICE, GUARD_VOICE_RANGE, 0.02, 'sfx', 1, e);
  }

  private guardShoots(g: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void {
    const fx = this.host.effects;
    this.host.incoming(from, to, hit);
    fx.muzzleFlash(from, 0.8);
    if (hit) fx.blood(to, new THREE.Vector3().subVectors(to, from).normalize(), null, 0.6);
    const d = from.distanceTo(this.host.camera.position);
    const s = this.host.sounds;
    s.playAt(pick(g.spec.gun === 'tommy' ? SFX.tommy : SFX.gunshot), from.x, from.z, Math.min(0.85, 0.5 + 12 / (d + 12)), 110, 0.06);
    if (hit) s.play(pick(SFX.flesh), 0.45, 0, 0.08);
  }
}
