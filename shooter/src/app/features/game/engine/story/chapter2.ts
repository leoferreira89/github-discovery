import * as THREE from 'three';
import type { Aabb } from '../collision';
import { type Enemy, hasLineOfSight } from '../enemy';
import type { CaseNote, ClueView } from '../game-events';
import type { Highlightable } from '../interact-highlight';
import { lootView, rollLoot } from '../loot';
import { SCRIPTED_SEDAN } from '../map/cars';
import { DOCK_GATES, DOCK_ROCKS, DOCK_SHOT, DOCK_SPOTS, DOCK_ZONES, dx, SEARCHLIGHT, YAW, DOCK_FLOOR, inWarehouse } from '../map/dock/dock-layout';
import { mergeStatic } from '../map/static-batch';
import { XP } from '../progression';
import { ROCK } from '../rock-throw';
import { pick, SFX, STREET } from '../sfx';
import { voiceSlug } from '../sound-bank';
import type { Chapter, DockSaved, DockStart } from './chapter';
import type { StoryHost } from './chapter1';
import { Guard, GuardHost, GuardSpec, GuardSystem } from './guards';
import { Nav } from './nav';
import { choreographClear, TAKEDOWNS } from './takedowns';
import { THOMAS, THOMAS_READS } from './thomas-lines';

type ThomasLine = keyof typeof THOMAS;
const THOMAS_VO = (key: string) => `audio/vo/thomas/${key}.ogg`;
const VO = 'audio/vo/';

/**
 * Chapter 2, "Dock Seven" (spec 0043): the harbour an hour before dawn. One way on, six zones, each shut behind him:
 * the gate road and its watchman, the car park and the black car, the container lanes, the crane apron under its
 * searchlight, Warehouse Seven and the crate that isn't with the others, and the pier, where the Marigold has steam
 * up. He hears Hart through her side, and loses him: the dawn tone sounds, every man walks home, the boat goes, and
 * the Enforcer lets him go (or, if Thomas put the dock's men down, calls to him from her rail as she leaves).
 *
 * Stealth first (the user's plan, 2026-12-19): the Eye's men here see him and draw, with no warning, so the dark, the
 * rocks and their backs are the way through. Each time he is seen one more crate goes aboard; so does one every
 * CRATE_EVERY seconds. It is a count and an award, never a failure.
 *
 * More to it (2026-12-19, the user: a speed run took under a minute). Three gates stay shut until he has what opens
 * them (DockGate.lock): the yard key on a lorry in the car park, the warehouse door's winch out on the quay under the
 * searchlight, and the key wired to the frost crate's lid (so the thirteenth crate is no longer optional). While any
 * of the Eye's men is after him the gate ahead shuts too, and if it goes on REINFORCE_AFTER seconds two more come
 * through it. Two men watch the lanes from their niches, and the hatch is at the pier's far end.
 */

/** The harbour's fog: dense (the user, 2026-12-20: "a bit dense"); the street's is 0.016. */
const FOG = 0.04; // with the height fog (height-fog.ts) it is thicker than this at the ground, thinner up high
/** Crates aboard when he arrives, and how often another is carried up the gangway. */
const CRATES_START = 4;
const CRATES_ALL = 12;
const CRATE_EVERY = 80;
/** Seconds in the searchlight before its man sees him, and before it can catch him again. */
const BEAM_GRACE = 0.55;
const BEAM_AGAIN = 8;
/** How far the men hear the searchlight's whistle. */
const BEAM_HEARD = 45;
/** How far the frost crate's lid is heard when he forces it. */
const LID_HEARD = 34;
/** A restart stands him this far in from his zone's gate, so the camera is on his side of its mesh. */
export const RESTART_IN = 3;
/** Seconds a gate's leaf takes to slide shut. */
const GATE_SECONDS = 1.3;
/** Seconds of a man after him before two more come through the gate ahead (once a zone). */
const REINFORCE_AFTER = 20;
/** How far the winch's ratchet is heard. */
const WINCH_HEARD = 18;
/** What a locked gate says when he tries it. */
const LOCKED = {
  key: { prompt: 'TRY THE GATE', note: 'CHAINED AND PADLOCKED. SOMEBODY IN THE YARD HAS THE KEY' },
  winch: { prompt: 'TRY THE DOOR', note: 'WOUND SHUT. NO HANDLE THIS SIDE: IT WINDS FROM THE QUAY' },
  crate: { prompt: 'TRY THE DOOR', note: 'LOCKED. NO KEY THIS SIDE: FORCE THE CRATE THAT IS NOT WITH THE TWELVE' },
} as const;
const GUARD_VOICE = 1.2;
const GUARD_VOICE_RANGE = 30;
const TAKEDOWN_LANDS = 1.2;
const TAKEDOWN_CLEAR = 0.3;
const clearFrom = new THREE.Vector3();
const clearTo = new THREE.Vector3();
const beamFrom = new THREE.Vector3();
const beamTo = new THREE.Vector3();
/** Where a door's box is while the door is open: nowhere (no width, far off), so nothing meets it. */
const AWAY: Aabb = { minX: -1e5, maxX: -1e5, minY: -1e5, maxY: -1e5, minZ: -1e5, maxZ: -1e5 };

/** Hart, through the Marigold's side (tools/audio/gen_hart.py). */
const HART = {
  hatch1: { text: 'Tom? ...Tom, is that you?', vo: 'audio/vo/hart/dock_is_that_you.ogg' },
  hatch2: { text: "That's what the other one said.", vo: 'audio/vo/hart/dock_the_other_one.ogg' },
} as const;
/**
 * The Enforcer's one line (STORYLINE: he talks, he doesn't fight yet): on the pier when the dock let Thomas through,
 * or from the Marigold's rail as she goes when Thomas has put the dock's men down (the user, 2026-12-20: "after
 * killing all the crew this thug just tells me to go home"). Then nobody walks out: he is aboard, and leaving.
 */
const ENFORCER = { text: "Go home, Pierce. It's late.", vo: 'audio/vo/enforcer/go_home_pierce.ogg' } as const;
const ENFORCER_RAIL = { text: 'You cost me a crew tonight, Pierce. Go home, while you still have one.', vo: 'audio/vo/enforcer/cost_me_a_crew.ogg' } as const;
/** At least this share of the men who came out down (dead or taken down), and the ending is the bloody one. */
const CREW_DOWN = 0.5;
/** How near the locked pier door he must come for Thomas to say what it wants. */
const DOOR_NOTICE = 2.4;

const CLUES: Record<string, ClueView> = {
  dockLog: {
    title: "THE WATCHMAN'S LOG",
    picture: 'clues/dock_log.webp',
    text:
      'DOCK SEVEN · GATE LOG. "S.S. MARIGOLD. Twelve crates, machine parts. To be aboard before the tone. No customs, by order." Under it, in another hand, pressed hard: "+1. Ask nobody."',
    isClue: true,
  },
  dockChalkboard: {
    title: "THE FOREMAN'S TALLY",
    picture: 'clues/dock_tally.webp',
    text:
      "Chalk strokes in fives: twelve, and a thirteenth added after. BOUND FOR: rubbed out with a sleeve. CONSIGNEE: no name, only an eye, drawn in red.",
    isClue: true,
  },
  dockFrostCrate: {
    title: 'THE THIRTEENTH CRATE',
    picture: 'clues/dock_frost_crate.webp',
    text:
      'Frost on the inside of the boards. Rubber tubing, coiled, with a glass drip. A cradle the length of a man. A hospital wristband, cut: No. 0417. No body.',
    isClue: true,
  },
};

const OBJECTIVES = {
  road: 'Get past the watchman at the gate.',
  trunk: 'They took your gun. Find it.',
  park: 'Find the black car.',
  key: 'The lanes gate is chained. One of them carries the key.',
  unlock: 'Unlock the lanes gate.',
  winch: 'Wind the warehouse door open. The winch is on the quay.',
  lanes: 'Go through the container lanes.',
  apron: 'Cross the apron. Stay out of the light.',
  warehouse: 'Find the twelve crates, and the one that is not with them.',
  boat: 'Get to the boat.',
  hatch: 'Reach the Marigold.',
  home: 'Go home.',
} as const;

const man = (id: string, x: number, z: number, facing: number, rest: Partial<GuardSpec> = {}): GuardSpec => ({
  id,
  role: 'room',
  x: dx(x),
  z,
  facing,
  kind: 'gunner',
  voice: 1,
  gun: 'pistol',
  ...rest,
});
const beat = (...pts: [number, number][]): { x: number; z: number }[] => pts.map(([x, z]) => ({ x: dx(x), z }));

/** The Eye's men, by zone. They see him, they draw (role 'room': no warning). Sixteen in all. */
export const DOCK_MEN: readonly GuardSpec[][] = [
  // The gate road: the old watchman under his lamp, a billy club and no gun. He looks back at his hut's stove.
  [man('watch', 28.6, -3.2, YAW.west, { kind: 'grunt', gun: undefined, voice: 1, glance: { facing: 0.5, every: 9, hold: 4 } })],
  // The car park: one smoking at the water, one walking the middle between the lorries.
  [
    man('smoker', 53, 6.6, YAW.south, { voice: 2, glance: { facing: YAW.west, every: 12, hold: 3 } }),
    man('walker', 33.5, 1.6, YAW.east, { voice: 3, patrol: beat([33.5, 1.6], [61, 1.6]) }),
  ],
  // The lanes: one in each, in opposite phase, and one at the crossing between them who looks away east.
  [
    man('laneS', 70, 8, YAW.east, { kind: 'grunt', gun: undefined, voice: 2, patrol: beat([70, 8], [82.5, 8]) }),
    man('cross', 87, -9.6, YAW.south, { voice: 4, glance: { facing: YAW.east, every: 10, hold: 4.5 } }),
    man('laneN', 107, -8, YAW.west, { voice: 5, gun: 'tommy', patrol: beat([107, -8], [92, -8]) }),
    // In the niches.
    man('nicheA', 74.5, 3.7, YAW.south, { voice: 3, glance: { facing: -0.75 * Math.PI, every: 9, hold: 3.5 } }),
    man('nicheB', 99.5, -3.7, YAW.north, { voice: 1, glance: { facing: -0.25 * Math.PI, every: 10, hold: 3.5 } }),
  ],
  // The apron: two walking its length, one each side; one at the warehouse's door.
  [
    man('apronA', 114, 6.8, YAW.east, { voice: 1, patrol: beat([114, 6.8], [147, 6.8]) }),
    man('apronB', 147, -6.8, YAW.west, { kind: 'grunt', gun: undefined, voice: 3, patrol: beat([147, -6.8], [113, -6.8]) }),
    man('door', 148, 2.6, YAW.west, { voice: 2, gun: 'tommy', glance: { facing: YAW.north, every: 11, hold: 4 } }),
  ],
  // The warehouse: one walking the middle aisle, two on the east door.
  [
    man('aisle', 155, -0.5, YAW.east, { kind: 'grunt', gun: undefined, voice: 4, patrol: beat([155, -0.5], [166.5, -0.5]) }),
    man('eastDoor', 178.4, 4.5, YAW.west, { voice: 5 }),
    man('eastDoor2', 177.4, 8, 0.9, { voice: 1, glance: { facing: YAW.south, every: 9, hold: 3 } }),
  ],
  // The pier: one walking it, one at its end by the gangway.
  [
    man('pier', 187, -0.4, YAW.east, { voice: 2, patrol: beat([187, -0.4], [201, -0.4]) }),
    man('gangway', 203.6, 3.2, YAW.west, { kind: 'grunt', gun: undefined, voice: 3, glance: { facing: YAW.south, every: 8, hold: 4 } }),
  ],
];

interface Interactable extends Highlightable {
  use(): void;
}
/** One that moves (the yard key goes where the smoker goes). */
type Moving = Interactable & { x: number; z: number };

export class Chapter2 implements Chapter {
  readonly guards: GuardSystem;
  readonly interactables: Interactable[] = [];
  private readonly found = new Set<string>();
  private readonly seen = new Set<string>();
  private notes: CaseNote[] = [];
  private objective = '';
  private time = 0;
  private kills = 0;
  /** The Eye's men who have come out (the Enforcer aside): what the ending weighs the kills against. */
  private met = 0;
  private takedowns = 0;
  private spotted = 0;
  private sinceSpotted = 99;
  private shots = 0;
  /** The zone he is in (index into DOCK_ZONES), which zones' men are out, and which zone each man is of. */
  private zone = 0;
  private readonly spawned = new Set<number>();
  private readonly zoneOf = new Map<Guard, number>();
  /** The yard key: on the smoker (followed each frame), or on the ground where he dropped it. */
  private keyIt: Moving | null = null;
  private keyMesh: THREE.Object3D | null = null;
  private keyDropped = false;
  private readonly barriers: { set(on: boolean): void }[] = [];
  private readonly barrierOn: boolean[] = [];
  /** Each door gate's box in the world's (sight, hearing, the men's shots), while it is shut. */
  private readonly doorBoxes: (Aabb | undefined)[] = [];
  /** The ring of keys hanging at his right hip (a child of his hips bone: it sways with him, his rig untouched). */
  private keyOnBelt: THREE.Object3D | null = null;
  /** Each gate: how far shut it is (0..1). */
  private readonly gate = DOCK_GATES.map(() => ({ shut: 0 }));
  /** Seconds the Eye's men have been after him; whether they were last frame; the zones that had help come. */
  private alarmTime = 0;
  private wasAlarm = false;
  private readonly reinforced = new Set<number>();
  private readonly pickups: THREE.Object3D[] = [];
  /** He has his gun (always, by the road; out of the boot, once he finds it). */
  private armed = true;
  /** Seconds he has stood in the searchlight, and until it can catch him again. */
  private beamTime = 0;
  private beamWait = 0;
  private crates = -1;
  private dawn = 0.08;
  /** The ending: he is at the hatch (nothing more to do but listen); the tone has gone; the rain and the boat. */
  private finale = false;
  private toned = false;
  private rain = 0;
  private raining = false;
  private sailing = false;
  private boatSpeed = 0;
  private sailed = 0;
  private hatchWait = 0;
  private cues: { at: number; run: () => void }[] = [];
  private afterClue: (() => void) | null = null;
  private afterComic: (() => void) | null = null;
  private open: ClueView | null = null;
  private searching: Guard | null = null;
  private ended = false;
  private disposed = false;
  private car: THREE.Object3D | null = null;
  private readonly carMats: THREE.Material[] = [];
  private readonly rockMeshes: THREE.Object3D[] = [];
  private readonly tmp = new THREE.Vector3();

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
      damagePlayer: (n) => host.damagePlayer(n),
      subduePlayer: (n) => host.damagePlayer(n),
      addEnemy: (e) => host.addEnemy(e),
      removeEnemy: (e) => host.removeEnemy(e),
      spotted: () => {
        if (this.sinceSpotted > 4) this.spotted++;
        this.sinceSpotted = 0;
      },
      peaceBroken: () => undefined,
      // A working lamp, or the searchlight's pool.
      litAt: (x, z, y) => host.litAt(x, z, y) || this.inBeam(x, z),
      indoors: (at) => inWarehouse(at.x),
    };
    this.guards = new GuardSystem(guardHost);
    this.guards.nav = new Nav(() => host.boxes, DOCK_FLOOR);
    host.setRain(0); // it stopped at the quay (spec 0042); it comes back with the tone
    host.setAtmosphere(FOG, this.dawn);
    host.player.setCoat(true);

    const from = start.from;
    this.zone = Math.max(start.zone, from === 'trunk' ? 1 : 0);
    const saved = start.restart ? start.saved : undefined;
    if (saved) {
      this.time = saved.time;
      this.kills = saved.kills;
      this.takedowns = saved.takedowns;
      this.spotted = saved.spotted;
      this.shots = saved.shots;
      this.armed = saved.armed;
      this.notes = [...saved.notes];
      for (const id of saved.found) this.found.add(id);
      for (const id of saved.seen) this.seen.add(id);
      // The men of the zones behind him all came out before (the ending weighs his kills against them).
      this.met = DOCK_MEN.slice(0, Math.max(start.zone, 0)).reduce((n, men) => n + men.length, 0);
    } else if (from === 'trunk') {
      this.armed = false;
    }
    DOCK_GATES.forEach((_, i) => {
      this.gate[i].shut = i < this.zone || this.locked(i) ? 1 : 0;
      host.dock.setGate(i, this.gate[i].shut);
    });
    // Out of the boot, the car park's men come on only once he can see (they would find him in the dark of the fade).
    if (from !== 'trunk' || start.restart) this.spawnZone(this.zone);
    this.buildInteractables();
    this.rockPiles();
    void host.carModels.then((scene) => this.parkCar(scene));
    host.sounds.preload([...SFX.gunshot, ...SFX.tommy, ...SFX.punch.slice(0, 2), ...SFX.thud.slice(0, 2), SFX.door[0], ...STREET.foghorn, HART.hatch1.vo, HART.hatch2.vo, ENFORCER.vo, ENFORCER_RAIL.vo]);
    host.emit({ type: 'case-notes', notes: [...this.notes] });
    this.updateCrates();
    if (!this.armed) host.disarm(true);

    const zone = DOCK_ZONES[this.zone];
    if (start.restart) {
      // Back at the gate he last came through, as he was then.
      host.placeAt(this.zone > 0 ? { ...zone.start, x: zone.start.x + RESTART_IN } : zone.start);
      this.setObjective(this.objectiveFor(this.zone));
    } else if (from === 'trunk') {
      this.openInTheBoot();
    } else {
      host.arriveOnStreet(zone.start, DOCK_SHOT, DOCK_SHOT.title, DOCK_SHOT.subtitle);
      this.setObjective(OBJECTIVES.road);
      this.later(DOCK_SHOT.duration + 0.8, () => this.thought('dockArrive'));
    }
  }

  /**
   * The other way in (spec 0042's trunk ending): in the dark of the black car's boot, the car stopping, its men walking
   * off; then out of it in the car park, with nothing in his hands.
   */
  private openInTheBoot(): void {
    const h = this.host;
    h.placeAt(DOCK_SPOTS.trunk);
    this.setObjective(OBJECTIVES.trunk);
    h.fade('', 2.5, () => {
      this.thought('dockTrunk');
      h.fade('', 6.5, () => {
        h.sounds.play(SFX.door[0], 0.8);
        h.fade('CHAPTER TWO  ·  DOCK SEVEN', 3, () => {
          this.spawnZone(1);
          this.later(1.6, () => this.thought('dockTrunkOut'));
        });
      });
    });
  }

  get prompt(): string | null {
    if (this.ended || this.finale || !this.host.player.alive || this.host.player.rising) return null;
    const near = this.nearest();
    if (this.guards.canTakedown()) return near?.id === 'dockKey' ? `[F] TAKE HIM DOWN  ·  [E] ${near.prompt()}` : '[F] TAKE HIM DOWN';
    const p = near?.prompt();
    return p ? `[E] ${p}` : null;
  }

  // ---------------------------------------------------------------- engine → chapter

  update(dt: number): void {
    if (this.ended) return;
    this.time += dt;
    this.sinceSpotted += dt;
    this.hatchWait -= dt;
    this.guards.update(dt);
    if (this.cues.length) {
      const due = this.cues.filter((c) => c.at <= this.time);
      if (due.length) {
        this.cues = this.cues.filter((c) => c.at > this.time);
        for (const c of due) c.run();
      }
    }
    const p = this.host.player.position;
    this.updateZones(dt, p.x);
    this.updateBeam(dt, p.x, p.z);
    this.updateCrates();
    this.updateKey();
    this.updateSky(dt);
    if (!this.seen.has('gate') && this.zone === 0 && p.x > dx(9)) {
      this.seen.add('gate');
      this.thought('dockGate');
    }
    // At the pier door before the thirteenth crate: he says what it wants (it said nothing before, 2026-12-20).
    const pierDoor = DOCK_GATES[4];
    if (this.zone === 4 && this.locked(4) && !this.seen.has('dockDoorLocked') && Math.hypot(p.x - pierDoor.x, p.z - (pierDoor.z0 + pierDoor.z1) / 2) < DOOR_NOTICE && this.guards.awareness() !== 'combat') {
      this.doorLocked();
    }
  }

  /** The pier door, locked: the note, and once his thought about where its key went. */
  private doorLocked(): void {
    this.host.emit({ type: 'note', text: LOCKED.crate.note });
    if (this.seen.has('dockDoorLocked')) return;
    this.seen.add('dockDoorLocked');
    this.thought('dockDoorLocked');
  }

  /** Is gate `i` still locked (he hasn't what opens it)? */
  private locked(i: number): boolean {
    const lock = DOCK_GATES[i]?.lock;
    if (lock === 'key') return !this.seen.has('unlocked'); // he unlocks it himself, key in hand (the user, 2026-12-20)
    if (lock === 'winch') return !this.seen.has('winch');
    if (lock === 'crate') return !this.found.has('dockFrostCrate');
    return false;
  }

  /**
   * The gates: past one, it slides shut behind him and the next zone is his; the men of the zone after come out. The
   * gate ahead stays shut while it is locked, or while the Eye's men are after him (unless he is already in it); if
   * they are after him long enough, two more come through it.
   */
  private updateZones(dt: number, x: number): void {
    DOCK_GATES.forEach((g, i) => {
      if (i + 1 > this.zone && x > g.past) this.enterZone(i + 1);
    });
    const next = DOCK_GATES[this.zone];
    const alarm = !this.finale && this.guards.guards.some((g) => g.alive && g.state === 'alert');
    this.alarmTime = alarm ? this.alarmTime + dt : 0;
    const inDoor = !!next && x > next.x - 1.2;
    const lockdown = alarm && !inDoor;
    if (next && lockdown && !this.wasAlarm && !this.locked(this.zone)) {
      this.host.sounds.playAt(pick(SFX.door), next.x, (next.z0 + next.z1) / 2, 0.8, 40);
      this.host.emit({ type: 'note', text: 'THEY HAVE SHUT THE GATE AHEAD' });
    }
    this.wasAlarm = lockdown;
    DOCK_GATES.forEach((_, i) => {
      const s = this.gate[i];
      const want = i < this.zone || this.locked(i) || (i === this.zone && lockdown) ? 1 : 0;
      if (s.shut === want) return;
      s.shut = want > s.shut ? Math.min(1, s.shut + dt / GATE_SECONDS) : Math.max(0, s.shut - dt / GATE_SECONDS);
      this.host.dock.setGate(i, s.shut * s.shut * (3 - 2 * s.shut)); // eases off and to a stop
    });
    this.updateBarriers();
    if (this.zone > 0) this.host.player.holdEast(DOCK_GATES[this.zone - 1].x + 0.7);
    if (next && (this.locked(this.zone) || lockdown)) this.host.player.holdWest(next.x - 0.6);
    if (next && this.alarmTime > REINFORCE_AFTER && !this.reinforced.has(this.zone)) this.reinforce(this.zone);
    // The next zone's men are out by the time he is half way through this one.
    const z = DOCK_ZONES[this.zone];
    if (this.zone + 1 < DOCK_ZONES.length && !this.spawned.has(this.zone + 1) && x > (z.x0 + z.x1) / 2) this.spawnZone(this.zone + 1);
  }

  /**
   * A gate more than half shut is a wall for every capsule (the Eye's men walked through the leaves before). A shut
   * door (the warehouse's two, steel) is also a wall for eyes, ears and guns (the user, 2026-12-20: the pier's men shot
   * him through it): a box of the world's while it is shut, out of the way while it is open. A shut wire
   * gate has one too, that eyes see past and guns don't (spec 0057). The bullets' own wall is
   * the dock's (dock.ts slides one with the leaf).
   */
  private updateBarriers(): void {
    DOCK_GATES.forEach((g, i) => {
      const on = this.gate[i].shut > 0.5;
      if (!this.doorBoxes[i]) {
        this.doorBoxes[i] = { ...AWAY, moves: true, ...(g.kind === 'door' ? { sound: 0.5 } : { sight: 'see', surface: 'metal' }) }; // a shut door lets half a sound through; wire hides nothing, but stops a bullet
        (this.host.boxes as Aabb[]).push(this.doorBoxes[i]);
      }
      const box = this.doorBoxes[i];
      if (box && (box.maxY > 0) !== on) Object.assign(box, on ? { minX: g.x - 0.3, maxX: g.x + 0.3, minY: 0, maxY: g.kind === 'door' ? 8 : g.height, minZ: g.z0 - 0.1, maxZ: g.z1 + 0.1 } : AWAY);
    });
    const physics = this.host.physics();
    if (!physics) return;
    DOCK_GATES.forEach((g, i) => {
      this.barriers[i] ??= physics.addBarrier({ minX: g.x - 0.25, maxX: g.x + 0.25, minY: 0, maxY: g.height, minZ: g.z0, maxZ: g.z1 });
      const on = this.gate[i].shut > 0.5;
      if (this.barrierOn[i] !== on) {
        this.barrierOn[i] = on;
        this.barriers[i].set(on);
      }
    });
  }

  /** Two more of them through the gate ahead: they have heard where he is. */
  private reinforce(k: number): void {
    this.reinforced.add(k);
    const g = DOCK_GATES[k];
    const mid = (g.z0 + g.z1) / 2;
    this.host.sounds.playAt(pick(SFX.door), g.x, mid, 0.9, 50);
    this.host.emit({ type: 'note', text: 'MORE OF THEM, THROUGH THE GATE' });
    const local = g.x - dx(0);
    const half = Math.min(0.8, (g.z1 - g.z0) / 2 - 0.5);
    for (const n of [0, 1]) {
      const spec = man(`help${k}${n}`, local - 1.2 - n * 1.1, mid + (n ? half : -half), YAW.west, {
        voice: ((k + n) % 5) + 1,
        ...(n ? { kind: 'grunt' as const, gun: undefined } : { gun: k >= 3 ? ('tommy' as const) : ('pistol' as const) }),
      });
      const m = this.guards.spawn(spec);
      this.met++;
      this.zoneOf.set(m, k);
      this.guards.alert(m, false, this.host.player.position);
    }
  }

  private enterZone(k: number): void {
    this.zone = k;
    const g = DOCK_GATES[k - 1];
    this.host.sounds.playAt(pick(SFX.door), g.x, (g.z0 + g.z1) / 2, 0.8, 40);
    // The men left behind it are done with (those on his heels come through with him).
    for (const m of [...this.guards.guards]) {
      if ((this.zoneOf.get(m) ?? 99) < k && (!m.alive || m.state !== 'alert')) {
        this.zoneOf.delete(m);
        this.guards.remove(m);
      }
    }
    this.spawnZone(k);
    this.setObjective(this.objectiveFor(k));
    this.host.checkpoint(k, this.saved());
    if (!this.seen.has('shut')) {
      this.seen.add('shut');
      this.thought('dockShut');
      this.later(5.5, () => this.zoneThought(k));
    } else {
      this.later(1.4, () => this.zoneThought(k));
    }
  }

  private zoneThought(k: number): void {
    if (this.zone !== k || this.guards.awareness() === 'combat') return;
    const line: ThomasLine | null = k === 2 ? 'dockLanes' : k === 3 ? 'dockApron' : k === 4 ? 'dockWarehouse' : k === 5 ? 'dockPier' : null;
    if (line && !this.seen.has(line)) {
      this.seen.add(line);
      this.thought(line);
    }
  }

  private objectiveFor(k: number): string {
    const O = OBJECTIVES;
    if (k === 1) return !this.armed ? O.trunk : !this.seen.has('car') ? O.park : !this.seen.has('key') ? O.key : !this.seen.has('unlocked') ? O.unlock : O.lanes;
    if (k === 3) return this.seen.has('winch') ? O.apron : O.winch;
    if (k === 4) return this.found.has('dockFrostCrate') ? O.boat : O.warehouse;
    return [O.road, O.park, O.lanes, O.apron, O.warehouse, O.hatch][k];
  }

  private spawnZone(k: number): void {
    if (this.spawned.has(k) || !DOCK_MEN[k]) return;
    this.spawned.add(k);
    // At a restart (or out of the boot) the zone's men come on while he stands there: a man on a beat starts at its far end.
    const near = k !== this.zone ? null : this.start.restart ? DOCK_ZONES[k].start : this.start.from === 'trunk' ? DOCK_SPOTS.trunk : null;
    for (const spec of DOCK_MEN[k]) {
      const beat = spec.patrol;
      const far = near && beat && beat.length === 2 && Math.abs(beat[1].x - near.x) > Math.abs(beat[0].x - near.x);
      const s = far && beat ? { ...spec, x: beat[1].x, z: beat[1].z, facing: spec.facing + Math.PI, patrol: [beat[1], beat[0]] } : spec;
      this.zoneOf.set(this.guards.spawn(s), k);
      this.met++;
    }
  }

  /** Is (x, z) in the searchlight's pool, with nothing between it and the lamp (a crate's lee is dark)? */
  private inBeam(x: number, z: number): boolean {
    const sl = this.host.dock.searchlight;
    if (!sl.on || Math.hypot(x - sl.x, z - sl.z) > SEARCHLIGHT.radius) return false;
    const H = SEARCHLIGHT.head;
    return this.guards.world.sight(beamFrom.set(H.x, H.y, H.z), beamTo.set(x, 1.1, z)) > 0;
  }

  /** In the searchlight: after a breath it has him, and its whistle sends the apron's men to where he stands. */
  private updateBeam(dt: number, x: number, z: number): void {
    this.beamWait -= dt;
    if (this.finale || !this.inBeam(x, z)) {
      this.beamTime = 0;
      return;
    }
    this.beamTime += dt;
    if (this.beamTime < BEAM_GRACE || this.beamWait > 0) return;
    this.beamWait = BEAM_AGAIN;
    this.host.emit({ type: 'note', text: 'THE SEARCHLIGHT HAS YOU' });
    this.host.sounds.whistle(0.2);
    if (!this.seen.has('beam')) {
      this.seen.add('beam');
      this.thought('dockBeam');
    }
    this.guards.hearNoise(x, z, BEAM_HEARD, 'rock');
  }

  /** How many crates are aboard: the HUD's count. Each time he is seen, one more; and one more as the time goes. */
  private updateCrates(): void {
    const n = Math.min(CRATES_ALL, CRATES_START + this.spotted + Math.floor(this.time / CRATE_EVERY));
    if (n === this.crates) return;
    const first = this.crates < 0;
    this.crates = n;
    this.host.tally(`CRATES ABOARD  ${n} / ${CRATES_ALL}`);
    if (first || this.finale) return;
    if (n >= CRATES_ALL && !this.seen.has('last')) {
      this.seen.add('last');
      this.host.emit({ type: 'note', text: 'THE LAST CRATE IS ABOARD' });
      this.thought('dockLast');
    } else {
      this.host.emit({ type: 'note', text: 'ANOTHER CRATE GOES ABOARD' });
    }
  }

  /** The night goes into the blue hour as he goes east; after the tone it is at its height. The rain comes back, and the boat goes. */
  private updateSky(dt: number): void {
    // Into the blue hour as he goes east (the user, 2026-12-20): night at the gate, the sky deep blue by the boat.
    const target = this.toned ? 1 : 0.08 + this.zone * 0.11;
    if (Math.abs(target - this.dawn) > 0.001) {
      this.dawn += Math.sign(target - this.dawn) * Math.min(Math.abs(target - this.dawn), dt * (this.toned ? 0.045 : 0.01));
      this.host.setAtmosphere(FOG, this.dawn);
    }
    if (this.raining && this.rain < 0.8) {
      this.rain = Math.min(0.8, this.rain + dt * 0.09);
      this.host.setRain(this.rain);
    }
    if (this.sailing) {
      this.boatSpeed = Math.min(2.4, this.boatSpeed + dt * 0.16);
      this.sailed += this.boatSpeed * dt;
      this.host.dock.setBoat(this.sailed);
    }
  }

  /** [E] pressed. */
  interact(): void {
    if (this.ended || this.finale || this.host.player.rising) return;
    const it = this.nearest();
    if (it?.prompt()) it.use();
  }

  /** [F] pressed. */
  takedown(): void {
    if (this.host.player.rising || this.finale) return;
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
    const c = choreographClear(order, p.x, p.z, e.position.x, e.position.z, e.facing, (ax, az, bx, bz) => this.clearLine(ax, az, bx, bz));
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

  private clearLine(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const k = d > 1e-6 ? (d + TAKEDOWN_CLEAR) / d : 1;
    return hasLineOfSight(clearFrom.set(ax, 0.5, az), clearTo.set(ax + (bx - ax) * k, 0.5, az + (bz - az) * k), this.host.boxes);
  }

  onLightOut(): void {
    // Nothing to say about it here: he has done it before.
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

  // No painted rooms and no conversations at the dock.
  useHotspot(): void {
    // nothing to click
  }

  closeClue(): void {
    this.host.sounds.stop('thomas'); // he stops reading when it's put away
    const after = this.afterClue;
    this.afterClue = null;
    this.open = null;
    this.host.show(null, null);
    after?.();
  }

  leaveRoom(): void {
    if (this.open) this.closeClue();
  }

  chooseTalk(): void {
    // no conversations
  }

  talkNext(): void {
    // no conversations
  }

  closeTalk(): void {
    this.host.showTalk(null);
    this.host.show(null, null);
  }

  comicDone(): void {
    const then = this.afterComic;
    this.afterComic = null;
    this.host.show(null, null);
    then?.();
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.barriers) b.set(false);
    const boxes = this.host.boxes as Aabb[];
    for (const b of this.doorBoxes) if (b && boxes.includes(b)) boxes.splice(boxes.indexOf(b), 1);
    this.cues = [];
    this.guards.dispose();
    if (this.car) this.host.scene.remove(this.car);
    this.car = null;
    for (const m of this.carMats) m.dispose();
    for (const pile of this.rockMeshes) this.host.scene.remove(pile);
    for (const p of this.pickups) {
      this.host.scene.remove(p);
      p.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    this.pickups.length = 0;
    const first = this.rockMeshes[0]?.children[0] as THREE.Mesh | undefined;
    first?.geometry.dispose();
    (first?.material as THREE.Material | undefined)?.dispose();
    this.rockMeshes.length = 0;
  }

  // ---------------------------------------------------------------- the dock's things

  private buildInteractables(): void {
    const S = DOCK_SPOTS;
    const add = (id: string, at: { x: number; z: number }, radius: number, prompt: () => string | null, use: () => void): Interactable => {
      const it: Interactable = { id, x: at.x, z: at.z, radius, prompt, use };
      this.interactables.push(it);
      return it;
    };
    add('dockLog', S.log, 1.8, () => (this.found.has('dockLog') ? 'READ THE GATE LOG AGAIN' : 'READ THE GATE LOG'), () => this.look('dockLog'));
    add(
      'dockCar',
      S.car,
      2.1,
      () => (this.seen.has('car') ? null : 'LOOK IN THE BACK SEAT'),
      () => {
        this.seen.add('car');
        this.host.sounds.play(SFX.door[0], 0.5);
        this.thought('dockCar');
        this.host.addXp(XP.clue);
        if (this.zone === 1) this.setObjective(this.objectiveFor(1));
      },
    );
    add(
      'dockBench',
      S.bench,
      1.9,
      () => (this.armed ? null : 'TAKE YOUR GUN'),
      () => {
        this.armed = true;
        this.host.disarm(false);
        this.host.sounds.play(pick(SFX.pickup), 0.6);
        this.host.emit({ type: 'note', text: 'YOUR GUN, AND WHAT WAS IN YOUR POCKETS' });
        this.thought('dockBench');
        if (this.zone === 1) this.setObjective(this.objectiveFor(1));
      },
    );
    // The yard key is on the smoker's belt (the user, 2026-12-20: not on a lorry's grille): lifted from behind while
    // he looks at the water, taken off him once he is down, or picked up where he dropped it running.
    this.keyIt = add('dockKey', S.yardKey, 1.35, () => this.keyPrompt(), () => this.takeKey()) as Moving;
    this.keyMesh = this.pickup('key', S.yardKey.x, S.yardKey.z);
    this.keyMesh.visible = false;
    const winch = add(
      'dockWinch',
      S.winch,
      1.8,
      () => (this.seen.has('winch') ? null : 'WIND THE DOOR OPEN'),
      () => {
        this.seen.add('winch');
        // The ratchet carries: the men on the apron come to see who is at it.
        const s = this.host.sounds;
        s.playAt(pick(SFX.hitMetal), S.winch.x, S.winch.z, 0.8, 40);
        setTimeout(() => !this.disposed && s.playAt(pick(SFX.door), DOCK_GATES[3].x, 0, 0.9, 60), 700);
        this.guards.hearNoise(S.winch.x, S.winch.z, WINCH_HEARD, 'rock');
        this.host.emit({ type: 'note', text: 'THE WAREHOUSE DOOR WINDS OPEN' });
        if (this.zone === 3) this.setObjective(this.objectiveFor(3));
      },
    );
    winch.meshes = [this.pickup('winch', S.winch.x, S.winch.z)];
    // The locked gates say so when he tries them.
    DOCK_GATES.forEach((g, i) => {
      if (!g.lock) return;
      const say = LOCKED[g.lock];
      const unlockable = () => g.lock === 'key' && this.seen.has('key');
      add(`dockLock${i}`, { x: g.x - 1, z: (g.z0 + g.z1) / 2 }, 2.3, () => (this.zone === i && this.locked(i) ? (unlockable() ? 'UNLOCK THE GATE' : say.prompt) : null), () => {
        const mid = (g.z0 + g.z1) / 2;
        if (unlockable()) {
          // The padlock, the chain run out through the mesh: then the gate is his to slide (updateZones opens it).
          this.seen.add('unlocked');
          this.host.sounds.play(pick(SFX.pickup), 0.5);
          setTimeout(() => !this.disposed && this.host.sounds.playAt(pick(SFX.hitMetal), g.x, mid, 0.35, 16), 350);
          setTimeout(() => !this.disposed && this.host.sounds.playAt(pick(SFX.door), g.x, mid, 0.55, 18), 900);
          this.host.emit({ type: 'note', text: 'THE PADLOCK OPENS. THE CHAIN COMES AWAY' });
          this.setObjective(this.objectiveFor(this.zone));
          return;
        }
        this.host.sounds.playAt(pick(SFX.hitMetal), g.x, mid, 0.45, 20);
        if (g.lock === 'crate') this.doorLocked();
        else this.host.emit({ type: 'note', text: say.note });
      });
    });
    add('dockChalkboard', S.chalkboard, 1.9, () => (this.found.has('dockChalkboard') ? 'READ THE TALLY AGAIN' : 'READ THE TALLY BOARD'), () => this.look('dockChalkboard'));
    add(
      'dockFrostCrate',
      S.frostCrate,
      1.9,
      () => (this.found.has('dockFrostCrate') ? 'LOOK IN THE CRATE' : 'FORCE THE LID'),
      () => {
        if (this.found.has('dockFrostCrate')) return this.look('dockFrostCrate');
        // The lid comes up with a crack and a groan of nails: the men on the east door come to see.
        const s = this.host.sounds;
        s.playAt(pick(SFX.hitWood), S.frostCrate.x, S.frostCrate.z, 0.9, 40);
        setTimeout(() => !this.disposed && s.playAt(pick(SFX.door), S.frostCrate.x, S.frostCrate.z, 0.8, 40), 260);
        this.guards.hearNoise(S.frostCrate.x, S.frostCrate.z, LID_HEARD, 'rock');
        this.afterClue = () => {
          this.thought('dockCrateNoise');
          this.host.emit({ type: 'note', text: 'A KEY WIRED TO THE LID, TAGGED: PIER DOOR' });
          this.setObjective(OBJECTIVES.boat);
        };
        this.look('dockFrostCrate');
      },
    );
    add(
      'dockHatch',
      S.hatch,
      2,
      () => 'LISTEN AT THE HATCH',
      () => {
        const hunted = this.guards.guards.some((g) => g.alive && (g.state === 'alert' || g.state === 'search'));
        if (!hunted) return this.listenAtTheHatch();
        if (this.hatchWait > 0) return;
        this.hatchWait = 6;
        this.thought('dockHatchBusy');
      },
    );
  }

  /** The man with the yard key on his belt. */
  private keyMan(): Guard | null {
    return this.guards.guards.find((g) => g.spec.id === 'smoker') ?? null;
  }

  /** The key goes where he goes; if he runs (or is gone), it falls where he was. */
  private updateKey(): void {
    const it = this.keyIt;
    const mesh = this.keyMesh;
    if (!it || !mesh || this.seen.has('key') || this.keyDropped) return;
    const g = this.keyMan();
    if (!g) {
      // Not out yet (his zone spawns later) or removed: nothing moves.
      return;
    }
    if (!this.keyOnBelt) this.hangKey(g);
    const e = g.enemy.position;
    // A hint, once: within earshot, his keys jingle as he shifts his weight.
    const p = this.host.player.position;
    if (!this.seen.has('keyHeard') && g.enemy.alive && Math.hypot(p.x - e.x, p.z - e.z) < 9) {
      this.seen.add('keyHeard');
      this.host.sounds.playFrom(pick(SFX.pickup), { x: e.x, z: e.z }, 0.35, 12);
      this.host.emit({ type: 'note', text: 'KEYS JINGLE ON THE BELT OF THE MAN BY THE WATER' });
    }
    it.x = e.x;
    it.z = e.z;
    if (g.enemy.alive && g.fled) {
      this.unhangKey();
      this.keyDropped = true;
      mesh.position.set(e.x, 0.02, e.z);
      mesh.rotation.set(0, Math.random() * 6, 0);
      mesh.visible = true;
      this.host.emit({ type: 'note', text: 'SOMETHING FELL OFF HIS BELT AS HE RAN' });
    }
  }

  private hangKey(g: Guard): void {
    const hips = g.enemy.model.root.getObjectByName('mixamorigHips');
    if (!hips || !this.keyMesh) return;
    hips.updateWorldMatrix(true, false);
    const ws = new THREE.Vector3();
    hips.getWorldScale(ws);
    const ring = this.keyMesh.clone();
    ring.visible = true;
    ring.scale.setScalar(1.3 / (ws.x || 1));
    // His right hip, at the belt, hanging down (bone space: y up his spine, z forward, x to his left).
    ring.position.set(-0.19 / (ws.x || 1), -0.04 / (ws.x || 1), 0.02 / (ws.x || 1));
    ring.rotation.set(0, 0, Math.PI / 2);
    hips.add(ring);
    this.keyOnBelt = ring;
  }

  private unhangKey(): void {
    this.keyOnBelt?.removeFromParent();
    this.keyOnBelt = null;
  }

  private keyPrompt(): string | null {
    if (this.seen.has('key')) return null;
    if (this.keyDropped) return 'PICK UP THE YARD KEY';
    const g = this.keyMan();
    if (!g) return null;
    if (!g.enemy.alive) return 'TAKE THE KEY OFF HIM';
    if (g.state === 'alert' || g.state === 'search' || g.state === 'warn') return null;
    // Only from behind: his back to Thomas.
    const p = this.host.player.position;
    const e = g.enemy.position;
    const f = g.enemy.facing;
    const toX = p.x - e.x;
    const toZ = p.z - e.z;
    const d = Math.hypot(toX, toZ) || 1;
    const ahead = (-Math.sin(f) * toX - Math.cos(f) * toZ) / d;
    return ahead < -0.2 ? 'LIFT THE KEY FROM HIS BELT' : null;
  }

  private takeKey(): void {
    if (this.seen.has('key')) return;
    const g = this.keyMan();
    const lifted = !this.keyDropped && !!g?.enemy.alive;
    this.seen.add('key');
    this.unhangKey();
    if (this.keyMesh) this.keyMesh.visible = false;
    this.host.sounds.play(pick(SFX.pickup), lifted ? 0.3 : 0.6);
    this.host.emit({ type: 'note', text: lifted ? 'THE YARD KEY, OFF HIS BELT. HE NEVER FELT IT' : 'THE YARD KEY' });
    if (lifted) this.host.addXp(XP.clue);
    if (this.zone === 1) this.setObjective(this.objectiveFor(1));
  }

  /** The yard key (on the ground, when dropped), or the winch's box on the quay's edge. */
  private pickup(kind: 'key' | 'winch', x: number, z: number): THREE.Object3D {
    const g = new THREE.Group();
    g.name = `dock_${kind}`;
    const mat = (color: number, metal: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: metal });
    if (kind === 'key') {
      const brass = mat(0xb08a3a, 0.9);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 14), brass);
      ring.rotation.x = Math.PI / 2;
      const shank = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.016), brass);
      shank.position.x = 0.08;
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 0.035), mat(0xc9b78a, 0));
      tag.position.set(-0.06, 0, 0.03);
      g.add(ring, shank, tag);
      g.position.set(x, 0.02, z);
    } else {
      const green = mat(0x2c3a30, 0.6);
      const iron = mat(0x24221f, 0.8);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.1, 0.5), green);
      box.position.y = 0.55;
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 6, 18), iron);
      wheel.position.set(0, 0.75, -0.28);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.03), iron);
      spoke.position.copy(wheel.position);
      const spoke2 = spoke.clone();
      spoke2.rotation.z = Math.PI / 2;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6), iron);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0.24, 0.85, -0.36);
      g.add(box, wheel, spoke, spoke2, handle);
      g.position.set(x, 0, z + 0.25);
    }
    this.host.scene.add(g);
    this.pickups.push(g);
    return g;
  }

  /** Loose rocks, a pile a zone (the user's rule): [E] fills his pockets. */
  private rockPiles(): void {
    const stone = new THREE.MeshStandardMaterial({ color: 0x55524b, roughness: 0.95 });
    const geo = new THREE.DodecahedronGeometry(1);
    for (const [i, at] of DOCK_ROCKS.entries()) {
      const pile = new THREE.Group();
      pile.name = `dockRockPile${i}`;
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
      pile.position.set(at.x, 0, at.z);
      this.host.scene.add(pile);
      this.rockMeshes.push(pile);
      this.interactables.push({
        id: `dockRocks${i}`,
        x: at.x,
        z: at.z,
        radius: 1.1,
        prompt: () => 'PICK UP ROCKS',
        use: () => this.host.pocket({ kind: 'rock', amount: ROCK.max }),
        meshes: [pile],
      });
    }
  }

  /** The black car, where its men left it: lights out, the back seat empty. */
  private parkCar(models: THREE.Object3D | null): void {
    const src = models?.getObjectByName(SCRIPTED_SEDAN) ?? models?.getObjectByName('car_sedan');
    if (!src || this.disposed) return;
    const car = src.clone(true);
    const black = new THREE.MeshPhysicalMaterial({ color: 0x08090a, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 });
    this.carMats.push(black);
    car.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      if (m.name.startsWith('Paint')) {
        black.envMap = m.envMap;
        o.material = black;
      } else if (m.name.startsWith('CarPlate')) {
        o.visible = false; // no plates
      }
    });
    car.position.set(dx(44.1), 0, -6.6);
    car.rotation.set(0, -Math.PI / 2, 0); // front (−z) to the east: it drove in off the river road
    this.host.scene.add(car);
    this.car = car;
    const it = this.interactables.find((x) => x.id === 'dockCar');
    if (it) it.meshes = [car];
  }

  // ---------------------------------------------------------------- the ending

  /**
   * At the Marigold's side: he knocks, and Hart answers through the steel. Then the dawn tone: every man walks home,
   * the boat goes, the rain comes back, and the Enforcer lets him go.
   */
  private listenAtTheHatch(): void {
    this.finale = true;
    const h = this.host;
    const at = DOCK_SPOTS.hatch;
    h.disarm(true); // his hands are on the steel
    h.sounds.playAt(pick(SFX.hitMetal), at.x, at.z, 0.6, 30);
    this.thought('dockKnock');
    this.later(4.2, () => this.say('HART', HART.hatch1.text, HART.hatch1.vo, 1, 0, 'hart'));
    this.later(9.4, () => this.say('HART', HART.hatch2.text, HART.hatch2.vo, 1, 0, 'hart'));
    this.later(14, () => this.tone());
  }

  private tone(): void {
    const h = this.host;
    this.toned = true;
    h.sounds.dawnTone();
    this.setObjective(OBJECTIVES.home);
    // The ending goes by what he did (2026-12-20): with the dock's men down, nobody walks out to send him home.
    const bloody = this.kills >= Math.max(1, this.met) * CREW_DOWN;
    const p = h.player.position;
    const near = this.guards.guards.some((g) => g.alive && g.spec.role === 'room' && Math.hypot(g.enemy.position.x - p.x, g.enemy.position.z - p.z) < 40);
    // Every man left puts down what he is holding and walks home: back through the warehouse, and gone.
    this.guards.withdraw('room', dx(181.5), 4.5);
    this.later(3.5, () => this.thought(near ? 'dockTone' : 'dockToneQuiet'));
    this.later(7, () => {
      this.sailing = true;
      h.sounds.playAt(STREET.foghorn[0], DOCK_SPOTS.boat.x, DOCK_SPOTS.boat.z, 0.8, 200, 0, 'amb');
    });
    if (bloody) {
      // He is aboard her, with Jack: his voice from her rail as she pulls off, and the rain.
      this.later(11.5, () => {
        const at = { x: DOCK_SPOTS.boat.x + this.sailed, z: DOCK_SPOTS.boat.z };
        this.say('A VOICE FROM THE MARIGOLD', ENFORCER_RAIL.text, ENFORCER_RAIL.vo, 1.4, 0, 'enforcer', at, 70);
      });
      this.later(18, () => {
        this.raining = true;
        this.thought('dockRain');
      });
      this.later(25, () => {
        this.ended = true;
        h.fade('', 3.5, () => this.finish());
      });
      return;
    }
    this.later(12.5, () => {
      this.raining = true;
      this.thought('dockRain');
    });
    this.later(15, () => this.enforcerComes());
    this.later(23.5, () => this.say('THE ENFORCER', ENFORCER.text, ENFORCER.vo, 1.2, 0, 'enforcer'));
    this.later(30, () => {
      this.ended = true;
      h.fade('', 3.5, () => this.finish());
    });
  }

  /** He walks out onto the pier, stops short of Thomas, and looks at him. He doesn't draw. */
  private enforcerComes(): void {
    const g = this.guards.spawn({ id: 'enforcer', role: 'lookout', x: dx(182.4), z: 4.5, facing: YAW.east, kind: 'gunner', voice: 4, gun: 'pistol' });
    const p = this.host.player.position;
    // Up to a few steps short of where he stands, on the pier's open middle.
    const tx = THREE.MathUtils.clamp(p.x - 4.5, dx(184), dx(199));
    this.guards.sendTo(g, tx, 2.6, 'lookout');
  }

  private finish(): void {
    const bonuses: string[] = [];
    if (this.spotted === 0) bonuses.push('GHOST: NEVER SEEN');
    if (this.takedowns >= 3) bonuses.push('SILENT HANDS: THREE TAKEDOWNS');
    if (this.shots === 0) bonuses.push('DRY POWDER: NOT ONE SHOT');
    if (this.crates < CRATES_ALL) bonuses.push('AHEAD OF THE TIDE: THERE BEFORE THE LAST CRATE');
    if (this.found.size >= Object.keys(CLUES).length) bonuses.push('DETECTIVE: EVERY CLUE');
    if (bonuses.length) this.host.addXp(XP.award * bonuses.length);
    setTimeout(() => !this.disposed && this.host.sounds.play(THOMAS_VO('outroDock'), 1, 0, 0, 'thomas'), 900);
    this.host.tally(null);
    this.host.finish({
      chapter: 'CHAPTER TWO',
      title: 'DOCK SEVEN',
      outro: THOMAS.outroDock.toUpperCase(),
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      clues: this.found.size,
      cluesTotal: Object.keys(CLUES).length,
      spotted: this.spotted,
      bonuses,
      exit: 'THE PIER',
      extra: { label: 'CRATES ABOARD', value: `${this.crates} / ${CRATES_ALL}` },
      next: 'NEXT: NIGHT TWO, THE WHITLOCK',
      canContinue: true,
    });
  }

  // ---------------------------------------------------------------- shared machinery (as Chapter 1's)

  private saved(): DockSaved {
    return {
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      spotted: this.spotted,
      shots: this.shots,
      armed: this.armed,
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
    const k = this.keyIt;
    if (k && Math.hypot(k.x - p.x, k.z - p.z) < k.radius && k.prompt()) return k;
    let best: Interactable | null = null;
    let bestD = Infinity;
    // A body to search, or what is nearer (a man down by the pier door left its lock no prompt, 2026-12-20).
    for (const g of this.guards.guards) {
      if (g.enemy.alive || !g.loot?.length) continue;
      const e = g.enemy.position;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < 1.9 && d < bestD) {
        best = { id: 'body', x: e.x, z: e.z, radius: 1.9, prompt: () => 'SEARCH THE BODY', use: () => this.searchBody(g) };
        bestD = d;
      }
    }
    for (const it of this.interactables) {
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

  /** Opens a clue and puts it on the case notes; Thomas reads it to himself. */
  private look(id: string): void {
    const clue = CLUES[id];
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

  private say(speaker: string, text: string, voice: string | null, volume = 1, pan = 0, channel?: string, at?: { x: number; z: number }, range = 30): void {
    const perWord = speaker === 'THOMAS' ? 0.42 : 0.36;
    const seconds = Math.max(2.4, text.split(/\s+/).length * perWord + 1);
    this.host.emit({ type: 'say', speaker, text, seconds });
    if (!voice) return;
    if (at) this.host.sounds.playFrom(voice, at, volume, range, channel, undefined, 'sfx');
    else this.host.sounds.play(voice, volume, pan, 0, channel);
  }

  private guardSays(g: Guard, text: string, subtitle: boolean): void {
    const e = g.enemy.position;
    const cam = this.host.camera.position;
    const d = Math.hypot(e.x - cam.x, e.z - cam.z);
    const voice = `${VO}vo_guard${g.spec.voice}_${voiceSlug(text)}.ogg`;
    if (subtitle && d < GUARD_VOICE_RANGE * 0.8) this.say("THE EYE'S MAN", text, voice, GUARD_VOICE, 0, undefined, e, GUARD_VOICE_RANGE);
    else if (d < GUARD_VOICE_RANGE) this.host.sounds.playAt(voice, e.x, e.z, GUARD_VOICE, GUARD_VOICE_RANGE, 0.02, 'sfx', 1, e);
  }

  private guardShoots(g: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void {
    const fx = this.host.effects;
    this.host.incoming(from, to, hit); // the tracer, and where a miss lands (spec 0044)
    fx.muzzleFlash(from, 0.8);
    if (hit) fx.blood(to, this.tmp.subVectors(to, from).normalize(), null, 0.6);
    const d = from.distanceTo(this.host.camera.position);
    const s = this.host.sounds;
    s.playAt(pick(g.spec.gun === 'tommy' ? SFX.tommy : SFX.gunshot), from.x, from.z, Math.min(0.85, 0.5 + 12 / (d + 12)), 110, 0.06);
    if (hit) s.play(pick(SFX.flesh), 0.45, 0, 0.08);
  }
}
