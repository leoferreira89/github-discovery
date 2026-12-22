import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { createArena, Arena } from './arena';
import { Aabb, resolveAgainstWorld, type Surface } from './collision';
import { CONFIG } from './config';
import { BulletShapes, marksAsMoving } from './bullet-shapes';
import { Effects, wallToBleedOn } from './effects';
import type { AiDebug } from './story/ai-debug';
import { Enemy, hasLineOfSight, segmentBlocked } from './enemy';
import { ChapterResults, ClueView, GameMode, GameSink, GameStart, GameStatus, Pockets, RoomView } from './game-events';
import { LoadTracker, settle } from './loading';
import { NoirPost } from './noir-post';
import { ContactShadows } from './map/contact-shadows';
import { DynamicResolution, GpuTimer } from './dynamic-res';
import { InteractHighlight } from './interact-highlight';
import { characterView } from './character-lod';
import { graphicsPreset, motionBlur, onGraphicsChange, pixelRatio, setGpuName } from './graphics';
import { DRY, dressCharacter, roofOver, setCharacterDetail, setCharacterLook, updateWetness } from './character-look';
import { BAR_SFX, BAR_SFX_LEVEL, BEDS, EFFORT_LEVEL, pick, SFX, DOG_BARK, DOG_BARK_LEVEL, STREET, STREET_LEVEL } from './sfx';
import { SoundBank } from './sound-bank';
import { DELANCEY_WEST, RoomId, ROOM_DOORS, ROOM_SOUND, Spot } from './map/rooms';
import { LADDER_CLIMB } from './map/fire-ladder';
import { BAR_PEOPLE, BAR_SPOTS, RoomPerson } from './map/rooms/bar';
import { GUNSMITH_PEOPLE } from './map/rooms/gunsmith';
import { HOTEL_PEOPLE, HOTEL_PIANO, HOTEL_ORIGIN } from './map/rooms/hotel';
import { HOTEL_FLOOR_PEOPLE } from './map/rooms/hotel-floor';
import { RoomPeople } from './map/rooms/room-people';
import type { ShootableLight } from './map/lights';
import { STORY_SPOTS } from './map/story-dressing';
import { smokeSources } from './map/smoke-sources';
import { RAIN_CLOCK } from './map/rain';
import { AVENUE, BOUNDARY_WALLS, streetFloorY, SUBWAY_BOX, YARD_X } from './map/layout';
import { DOCK_GATES } from './map/dock/dock-layout';

/** What Thomas says at the edge of where he can go (spec 0019). */
const BOUNDARY_LINES = [
  "I can't go that way now.",
  'I should be doing something else.',
  "Not tonight. Hart's trail runs down Delancey.",
  "Whatever's out there can wait. Hart can't.",
  'The answers are on this street. Not out there.',
];
const MORELLI_VO = (line: string) => streetVoice('morelli', line);
/** Bare hands (spec 0023): reach (m), damage, seconds between punches and until one lands, how far it's heard. */
/** `toDown`: plain punches it takes to put any man down (each takes that share of his full health). */
const PUNCH = { reach: 1.7, toDown: 6, cooldown: 0.6, lands: 0.17, heard: 8 };
/**
 * Dark adaptation (2026-12-18): a room lit `dark` or less at his chest gets the full lift, `bright` or more none; out of
 * the street's lamps, `street`. `adapt` and `recover`: how fast his eyes get used to it and come back (damp rates).
 */
/** Indoors, light at a man's chest (arena.lightAt) from which guards see by it, without a torch (2026-12-18). */
const ROOM_LIT = 0.8;
const DARK_EYES = { dark: 0.35, bright: 1.6, street: 0.35, adapt: 0.9, recover: 4, fill: 0.45 } as const;
/** How far a shot-out lamp's pop carries (m). */
const LAMP_HEARD = 12;
/** Spec 0044: what a bullet in the head is worth (a single round, one pellet of a load). */
/** What throws a man the shot kills (N·s, on a 75 kg body): a bullet folds him, buckshot carries him off his feet. */
/** How hard a hit that does not kill throws the part of him it lands on (hit-react.ts; 1: a pistol round). */
/** What the detective view is given while it only fades out. */
const EMPTY_LOOK = {
  head: new THREE.Vector3(),
  camera: new THREE.PerspectiveCamera(),
  enemies: [],
  boxes: [],
  uses: [],
  clues: [],
  traces: [],
  level: 0,
  rich: () => false,
};
const HIT_FORCE = { bullet: 1, shotgun: 1.6, punch: 1.1, disarm: 1.5 };
/** A gun shot out of a hand lies there this long (s). */
const DROPPED_GUN_SECONDS = 40;
/**
 * What the killing blow gives his body (N·s; ragdoll.ts). Less than half of what it was (110, 90, 330, 150): a round
 * doesn't throw a man, it drops him, and the old shove had him down in half a second (the user, 2026-12-20).
 */
const KILL_IMPULSE = { bullet: 45, head: 40, shotgun: 140, punch: 70 };
/** Dragging a body (2026-12-20): reach to take it (m, to his hips), where the hand is (behind him, up), when it slips. */
const DRAG = { reach: 1.5, behind: 0.55, height: 0.7, snap: 2.6 } as const;
const HEADSHOT = { bullet: 2.5, pellet: 1.4 } as const;
/** How long a man reels from a hit he lives through, and how fast it shoves him back (m/s, dying away). */
const REEL = { bullet: { seconds: 0.38, speed: 2 }, head: { seconds: 0.6, speed: 2.2 }, shotgun: { seconds: 0.7, speed: 4 }, disarm: { seconds: 0.8, speed: 1.2 } } as const;
/** A guard's miss flies this far looking for something to hit; within WHIZZ_WITHIN metres of his ear it is heard. */
const MISS_RANGE = 60;
const WHIZZ_WITHIN = 2.6;
/** How far a guard hears Thomas run (m). */
const STEPS_HEARD = 4.5;
/** Landing (spec 0057): off a jump, off a double jump; and how much further anything carries on bare iron. */
const LANDING_HEARD = { soft: 5, hard: 7 } as const;
const IRON_RINGS = 1.6;
const GRAVEL_CRUNCHES = 1.3;
const RAIN_HIDES = 0.3;
/** Above this (m) there are only roofs (her rooms are at 10.5). */
const ROOFS_FROM = 12;
/** At the top of the subway stairs (spec 0021). */
const SUBWAY_LINES = [
  'Delancey Street station. Hart took the train when his knee was bad.',
  "Trains running at this hour. Where's everybody going?",
  'Warm air coming up. Something big moving down there.',
  "Not now. Whatever runs under this street, Hart's trail is up here.",
];
import { Pedestrians, streetVoice } from './map/pedestrians';
import { canBuy, KNUCKLES_MULT, MORELLI, SHOP_ITEMS, shopView, START_MONEY } from './shop';
import { Traffic } from './map/traffic';
import { StreetSoundscape } from './street-sound';
import type { PropKind } from './map/layout';
import { Chapter1, type StoryHost } from './story/chapter1';
import { Chapter2 } from './story/chapter2';
import { Chapter3 } from './story/chapter3';
import type { Carry, Chapter, DockStart } from './story/chapter';
import { THOMAS, thomasSays } from './story/thomas-lines';
import { depthOf, easeBlur, faceInView, focusWanted, motionWanted } from './camera-blur';
import { DetectiveView, detectiveLevel, type Trace } from './detective';
import { InputController } from './input';
import { IntroCamera, type IntroShot } from './intro-camera';
import { INTRO_SHOT } from './map/layout';
import type { Physics } from './physics';
import { Player } from './player';
import { Attribute, SLOW_MOTION, SlowMotion, Skill, XP } from './progression';
import { loadThomasModel } from './thomas-model';
import { POLICE, ThugLibrary } from './thug-model';
import { ThirdPersonCamera } from './third-person-camera';
import { composeWave, EnemyKind, pickSpawnPoint } from './waves';
import { GunAudio } from './gun-audio';
import { GunModels } from './gun-models';
import { Arsenal, WEAPON_ORDER, WEAPONS, WeaponId, WeaponSpec } from './weapon';
import { ROCK, RockThrow } from './rock-throw';
import { bindings, codeLabel } from './bindings';
import { HealKind, HEALS, healWith, Inventory, lootIcon, LootItem, lootLabel, LootTable, LootView, START_RESERVE, STORY_GUNS, STORY_RESERVE } from './loot';
import type { TalkView } from './dialogue';

interface Projectile {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpHole = new THREE.Vector3();
const tmpFace = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
/** Played when switching guns. */
const DRAW_SOUND = ['dry.ogg'];
/** The HUD's gun list while his guns are taken (spec 0043). */
const NO_GUNS: WeaponId[] = [];
/** The loading screen gives up waiting after this (ms) and starts with whatever is in: better than hanging. */
const LOAD_TIMEOUT = 25_000;
/** At least this long on screen (ms), so a fast load reads as a beat rather than a flicker. */
const LOAD_MIN = 900;
/** The room cover's own limit (ms): it hides pop-in, it must not hold the player up. */
const COVER_TIMEOUT = 6_000;

/**
 * Owns the three.js renderer, scene and the game simulation.
 * Has no Angular dependency: communicates outward only through `GameSink`.
 */
export class GameEngine {
  /** First, so it hears every loader the scene below starts. */
  private readonly loads = new LoadTracker();
  /** The start the loading screen holds until its click (the arena, a dev map). */
  private pendingStart: GameStart | null = null;
  /** Bumped to drop a room cover still waiting (a new cover, a reset). */
  private coverId = 0;
  private covered = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CONFIG.camera.hip.fov, 1, 0.05, 250);
  private readonly tps = new ThirdPersonCamera(this.camera);
  private readonly arena: Arena;
  private readonly player: Player;
  /** Thomas's four guns (spec 0008). */
  private readonly arsenal = new Arsenal(START_RESERVE);
  /** Cash and medkits, from the dead (spec 0016). */
  private readonly inventory = new Inventory();
  private readonly gunModels = new GunModels();
  private readonly gunAudio = new GunAudio([
    ...Object.values(WEAPONS).flatMap((w) => [...w.sounds, w.reloadSound]),
    ...DRAW_SOUND,
  ]);
  private wasReloading = false;
  private readonly thugs = new ThugLibrary();
  private readonly effects: Effects;
  private readonly input: InputController;
  /** What a shot meets: the shapes drawn in the boxes, not the boxes. */
  private shots!: BulletShapes;
  /** The cars' bodies read so far, for a physics world that comes later. */
  private readonly carBodies = new Map<Aabb, readonly Float32Array[]>();
  private readonly resizeObserver: ResizeObserver;
  private readonly projectileGeo = new THREE.SphereGeometry(CONFIG.enemies.projectile.radius, 10, 8);
  private readonly projectileMat = new THREE.MeshBasicMaterial({ color: 0xff5cf2 });

  private enemies: Enemy[] = [];
  /** The dead man he is dragging by the collar, if any. */
  private dragged: Enemy | null = null;
  /** He had a gun in his hand when he took the collar: it comes back when he lets go. */
  private drewAfterDrag = false;
  /** Cars on the avenue (spec 0018). */
  private readonly traffic: Traffic;
  private readonly street: StreetSoundscape;
  private readonly trafficPeople: { x: number; z: number }[] = [];
  /** The street's people (spec 0020), story mode only. */
  readonly pedestrians: Pedestrians;
  /** The Last Call's regulars (spec 0025), once the street's figures have loaded. */
  /** The people who stay in the rooms (spec 0025, spec 0026), by room. */
  private readonly roomPeople = new Map<RoomId, RoomPeople>();
  private readonly pedObstacles: { x: number; z: number }[] = [];
  /** Everyone on foot, for the street dogs to keep clear of. */
  private readonly dogPeople: { x: number; z: number }[] = [];
  private boundaryCooldown = 0;
  private lastBoundaryLine = '';
  private projectiles: Projectile[] = [];
  private readonly tmpPrev = new THREE.Vector3();
  private spawnQueue: EnemyKind[] = [];
  private spawnTimer = 0;
  private waveTimer = 1;
  private wave = 0;
  private score = 0;
  private currentStatus: GameStatus = 'menu';
  private lastTime = 0;
  private disposed = false;
  private readonly intro = new IntroCamera();
  /** The next lock starts the opening shot (a run started from the main menu). */
  private introPending = false;
  /** A fade to black under way (spec 0037): seconds left, and what comes after it. */
  private fadeLeft = 0;
  private fadeDone: (() => void) | null = null;
  /** Rapier world (spec 0006). Loaded lazily; until it is ready the box collision is used. */
  private physics: Physics | null = null;
  /** Meshes of the loose props, so bullets can hit them. */
  private readonly looseMeshes: THREE.Object3D[] = [];
  /** The nostalgic noir film look (spec 0011). */
  private readonly post: NoirPost;
  /** Soft shadows under people and solids (spec 0056 L1). */
  private readonly contact = new ContactShadows();
  /** Dynamic resolution (spec 0056 E1): the scale it holds, and the GPU's time it goes by where the browser gives it. */
  readonly dynamicRes = new DynamicResolution();
  private gpuTimer: GpuTimer | null = null;
  private readonly feet: { x: number; y: number; z: number }[] = [];
  /** What can be used reads at a glance: a sodium rim, a glint and a little fill (spec 0034). */
  private readonly highlight: InteractHighlight;
  /** Detective mode (spec 0052): the marks; is he looking; and was he knocked out of it with the key still down. */
  private readonly detective: DetectiveView;
  private looking = false;
  private lookBroken = false;
  /** Rock piles and lamps, found when he first looks in a place (and again when the place changes). */
  private lookUses: { x: number; y: number; z: number; light?: ShootableLight }[] | null = null;
  private readonly offGraphics: () => void;
  /** The HUD's list of guns, the same array while it doesn't change (no change detection for it, spec 0035 #7). */
  private ownedIds: WeaponId[] = [];
  private readonly sounds = new SoundBank();
  /** 'story': Chapter 1 (spec 0011); 'arena': the waves. */
  private mode: GameMode = 'story';
  private story: Chapter | null = null;
  /** Which chapter is on (spec 0043): 1 Delancey Street, 2 Dock Seven, 3 the Whitlock (spec 0055). */
  private chapter: 1 | 2 | 3 = 1;
  /** Dock Seven: how it starts, and the checkpoint he goes back to if he dies. */
  private dockStart: DockStart = { from: 'road', zone: 0, restart: false };
  /** What he had on him at the chapter's start, or at its last checkpoint. */
  private carry: Carry | null = null;
  /** His guns were taken off him (Dock Seven, out of the car's boot): bare hands until he finds them. */
  private disarmed = false;
  /** How Delancey ended ('THE TRUNK' or 'THE RIVER ROAD'), for the results' CONTINUE. */
  private lastExit = '';
  /** Past Delancey (Dock Seven, the Whitlock): none of Delancey's street life (its traffic, its people, its edges) is run. */
  private get atDock(): boolean {
    return this.mode === 'story' && this.chapter !== 1;
  }
  /** A clue or room was closed: the next lock goes back to the street, not to the pause menu. */
  private resuming = false;
  private pauseOnClose = false;
  // Foley and ambience (spec 0012).
  private stepDistance = 0;
  private wasOnGround = true;
  private airTime = 0;
  private wasDiving = false;
  private painCooldown = 0;
  private thunderTimer = 30 + Math.random() * 40;
  private trainHeard = false;
  /** 1 all night; the chapter's last minute lets it stop (spec 0042). */
  private rainLevel = 1;
  private lastTrainX = -Infinity;
  private readonly stepFrom = new THREE.Vector2();
  private readonly propKinds = new Map<THREE.Object3D, PropKind>();
  // Attributes and skills (spec 0013).
  private readonly slowMo = new SlowMotion();
  /** In one of the rooms off the street (the office, spec 0015; the bar, the back room, the flat, spec 0025), or null. */
  private room: RoomId | null = null;
  private get indoors(): boolean {
    return this.room !== null;
  }
  /** Bare hands (slot 5, spec 0023): the gun's put away and the trigger throws a punch. On the street he starts so. */
  private unarmed = false;
  private punchCooldown = 0;
  private punchQueued = false;
  /** Guns shot out of men's hands (spec 0051), in the air or lying where they fell. */
  private readonly dropped: {
    object: THREE.Object3D;
    /** Shared with the man it was shot from (Enemy.droppedGun): he may come back for it. */
    lying: { object: THREE.Object3D; resting: boolean; taken: boolean };
    velocity: THREE.Vector3;
    spin: THREE.Vector3;
    floor: number;
    life: number;
  }[] = [];
  /** Seconds until a thrown punch lands (-1: none on the way). */
  private punchLands = -1;
  private fistHeld = false;
  /** The rock's arc and flight (hold G, let go), and whether G was held last frame. */
  private rockThrow!: RockThrow;
  private rockAiming = false;
  /** A song on the Last Call's jukebox. */
  private songOn = false;
  /** The jukebox's song while it plays (the jazz club plays another). */
  private songUrl: string | null = null;
  /** Seconds since Thomas last fired: the street stays down for a while after (spec 0033). */
  private sinceShot = 99;
  /** The syringe or medkit he is using, and the seconds left (spec 0046). */
  private tending: { kind: HealKind; left: number } | null = null;
  /** Where the last shot at him was fired from, and how long ago (for the HUD's hit direction). */
  private readonly threat = new THREE.Vector3();
  private threatAge = 99;
  /** Seconds before he'd say again that he won't draw in the bar. */
  private peaceSaid = 0;
  /** A pull while his hands were on the floor (getting up from a dive): it goes off when they are back on the gun. */
  private shotWaiting = false;
  private stepNoise = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sink: GameSink,
  ) {
    // No MSAA: the scene is drawn into the composer's own target, so the canvas's would only smooth the last quad.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pixelRatio(window.devicePixelRatio, graphicsPreset()));
    setGpuName(gpuOf(this.renderer));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // (what three makes of PCFSoft at the first frame: asked for late, every warmed shader is built twice)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3; // spec 0034

    this.arena = createArena(this.scene, this.renderer);
    this.arena.dogs.onBark = (dog, x, z) => {
      if (!this.indoors) this.sounds.playAt(pick(DOG_BARK[dog] ?? []), x, z, DOG_BARK_LEVEL[dog] ?? 0.6, 40, 0.08);
    };
    this.traffic = new Traffic(this.scene, this.arena.carModels);
    this.shots = new BulletShapes(
      this.scene,
      () => (this.indoors ? [] : this.traffic.bodies),
      (box, solids) => {
        this.carBodies.set(box, solids);
        this.physics?.setBody(box, solids);
      },
    );
    this.pedestrians = new Pedestrians(this.scene);
    // The street's sound (spec 0033): the cars' horns and brakes, the walkers' steps.
    this.street = new StreetSoundscape(this.sounds, {
      moving: (out) => this.traffic.moving(out),
      umbrellas: (out) => this.pedestrians.umbrellas(out),
    });
    this.traffic.onEvent = (kind, x, z) => this.street.carEvent(kind, x, z);
    this.pedestrians.onStep = (x, z, heavy) => this.street.step(x, z, heavy);
    // What the street says out loud (spec 0023): from where they stand, subtitled when it's the one that matters.
    this.pedestrians.onSay = (said, subtitle) => {
      if (subtitle) {
        const seconds = Math.max(2.2, said.text.split(/\s+/).length * 0.36 + 0.9);
        this.sink.event({ type: 'say', speaker: said.speaker, text: said.text, seconds });
      }
      // Close by, on the voice bus: the street ducks under it (spec 0033).
      const near = Math.hypot(said.x - this.camera.position.x, said.z - this.camera.position.z) < 8;
      this.sounds.playAt(said.voice, said.x, said.z, 1, 32, 0, near ? 'voice' : 'sfx', 1, said.at);
    };
    this.post = new NoirPost(this.renderer, this.scene, this.camera);
    this.gpuTimer = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext);
    this.scene.add(this.contact.group);
    this.highlight = new InteractHighlight(this.scene);
    this.detective = new DetectiveView(this.scene);
    this.player = new Player(this.scene);
    const loads = this.loads;
    loads.track(loadThomasModel(this.player.model, this.renderer));
    loads.track(this.thugs.load(this.renderer));
    loads.track(this.thugs.load(this.renderer, POLICE)); // the Whitlock's patrolmen (thugs.named('patrolman'))
    loads.track(this.arena.carModels);
    loads.track(this.gunAudio.ready);
    // Up to the rooms' people, who are made from the street's figures once they are in.
    const crowds = this.pedestrians.load(this.renderer).then(() => {
      if (this.disposed) return;
      const casts: [RoomId, readonly RoomPerson[]][] = [
        ['bar', BAR_PEOPLE],
        ['gunsmith', GUNSMITH_PEOPLE],
        ['hotel', HOTEL_PEOPLE],
        ['hotel3', HOTEL_FLOOR_PEOPLE],
      ];
      for (const [id, cast] of casts) {
        const people = new RoomPeople(this.scene, this.pedestrians, cast, (cue, x, z) => {
          if (this.room === id) this.sounds.playAt(pick(BAR_SFX[cue]), x, z, BAR_SFX_LEVEL[cue], 14, 0.06);
        });
        if (id === 'hotel') people.heard = () => this.sounds.bedAt(BEDS.piano);
        people.show(this.room === id);
        this.roomPeople.set(id, people);
      }
    });
    loads.track(crowds);
    loads.track(this.gunModels.load());
    for (const { root } of this.arena.looseProps) {
      marksAsMoving(root);
      root.traverse((o) => o instanceof THREE.Mesh && this.looseMeshes.push(o));
    }
    for (const { kind, root } of this.arena.looseProps) this.propKinds.set(root, kind);
    loads.track(this.loadPhysics());
    this.effects = new Effects(this.scene);
    this.effects.setDetail(graphicsPreset());
    this.effects.setSources(smokeSources(this.arena.dock.funnel));
    this.effects.floorAt = (x, y, z) => this.physics?.floorBelow(x, y, z, 30) ?? (this.indoors ? this.player.position.y : streetFloorY(x, z));
    this.effects.ejectPort = (at, along, right) => this.gunModels.ejectPort(at, along, right);
    // The spent case rings on the pavement where it comes down (nobody but Thomas hears it).
    this.effects.onCasing = (x, _y, z) => this.sounds.playAt(pick(SFX.casing), x, z, 0.2, 14, 0.1);
    this.pedestrians.onSmoke = (kind, x, y, z, vx, vz) => this.effects.smoke(kind, x, y, z, vx, vz);
    this.rockThrow = new RockThrow(this.scene);
    this.scene.add(this.camera, this.darkFill);
    this.input = new InputController(canvas, (locked) => this.onLockChange(locked));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();

    this.reset();
    this.sink.status('menu');
    this.lastTime = performance.now();
    this.arena.setQuality(graphicsPreset());
    this.contact.setDetail(graphicsPreset().groundDetail);
    setCharacterDetail(graphicsPreset().characterDetail);
    this.post.antialias = graphicsPreset().antialias;
    this.offGraphics = onGraphicsChange(() => this.applyGraphics());
    this.renderer.setAnimationLoop((t: number) => this.frame(t));
    this.warmUp();
  }

  /** The Graphics setting changed (spec 0035 #6): resolution, the moon's shadow, the light pool; then the shaders again. */
  private applyGraphics(): void {
    const preset = graphicsPreset();
    this.renderer.setPixelRatio(pixelRatio(window.devicePixelRatio, preset));
    this.dynamicRes.reset();
    this.post.setScale(1);
    this.resize();
    this.arena.setQuality(preset);
    this.contact.setDetail(preset.groundDetail);
    setCharacterDetail(preset.characterDetail);
    this.post.antialias = preset.antialias;
    this.effects.setDetail(preset);
    this.warmUp();
  }

  /**
   * Compiles the shaders for the street and every room ahead (spec 0035 #7): each has its own lights, and three.js
   * builds a program per light setup, so the first door used to hitch. Each setup is put up in turn and what is drawn
   * there handed to the driver (compileAsync issues the work at once and only waits for it), then the real one is put
   * back, all in this one call: no frame ever sees the wrong room. Resolves when the driver has them all; `done` hears
   * each one finish (the loading screen's last stretch).
   */
  private warmUp(done?: (finished: number, total: number) => void): Promise<void> {
    const others = this.scene.children.filter((c) => c !== this.arena.group);
    const jobs: Promise<unknown>[] = [];
    let finished = 0;
    try {
      for (const room of [null, ...this.arena.roomIds]) {
        this.arena.setRoom(room);
        for (const root of [...this.arena.warmupRoots(room), ...others]) {
          const job = this.post.warm(root).catch(() => undefined);
          jobs.push(job.then(() => done?.(++finished, jobs.length)));
        }
      }
    } finally {
      this.arena.setRoom(this.room);
    }
    jobs.push(this.post.warmSoft().catch(() => undefined).then(() => done?.(++finished, jobs.length)));
    if (graphicsPreset().cameraBlur) jobs.push(this.post.warmBlur().catch(() => undefined).then(() => done?.(++finished, jobs.length)));
    return Promise.all(jobs).then(() => undefined);
  }

  /** Loads Rapier (its own chunk, WASM inlined), then hands it the scenery, the loose props and the characters. */
  private async loadPhysics(): Promise<void> {
    try {
      const { Physics } = await import('./physics');
      const physics = await Physics.create(this.arena.boxes);
      if (this.disposed) {
        physics.dispose();
        return;
      }
      for (const { kind, root } of this.arena.looseProps) physics.addLoose(kind, root);
      const P = CONFIG.player;
      const pp = this.player.position;
      this.player.setCharacter(physics.addCharacter(P.bodyRadius, P.height, pp.x, Math.max(pp.y, streetFloorY(pp.x, pp.z)), pp.z));
      for (const e of this.enemies) if (e.alive) e.character = physics.addCharacter(e.stats.radius, e.stats.height, e.position.x, streetFloorY(e.position.x, e.position.z), e.position.z);
      this.physics = physics;
      for (const [box, solids] of this.carBodies) physics.setBody(box, solids);
      this.contact.buildSolids(this.arena.boxes, (x, y, z, reach) => physics.floorBelow(x, y, z, reach));
    } catch (err) {
      console.warn('Physics failed to load; using simple box collision.', err);
    }
  }

  /**
   * Starts a new run (from the menu, the prologue or game over) or resumes (from pause). From the menu, `mode` picks
   * the arena or the story; the story comes here after its prologue ('cutscene').
   */
  play(mode?: GameMode): void {
    const fresh = this.currentStatus === 'menu' || this.currentStatus === 'loading';
    if (fresh || this.currentStatus === 'cutscene') {
      if (mode) this.mode = mode;
      if (fresh) this.player.progress.reset(); // a new game; after the prologue it is the same one
      this.chapter = 1;
      this.carry = null;
      this.reset();
      this.introPending = true;
    } else if (this.currentStatus === 'gameover') {
      // Dock Seven (spec 0043): back at the zone he had reached, with what he had there.
      if (this.atDock) this.dockStart = { ...this.dockStart, restart: true };
      this.reset();
    }
    this.sounds.resume();
    this.input.requestLock();
  }

  /** Dev, from the console: the people's shading (spec 0056 C1–C4) off or on, to compare. */
  devCharacterLook(on: boolean): void {
    setCharacterLook(on);
  }

  private aiView: AiDebug | null = null;
  /** For us, from the console (spec 0057 P13): what the enemies see and hear, drawn over the game (story/ai-debug.ts). */
  readonly ai = {
    overlay: async (on: boolean): Promise<void> => {
      this.aiView?.dispose();
      this.aiView = null;
      if (!on) return;
      const { AiDebug } = await import('./story/ai-debug');
      this.aiView = new AiDebug(this.scene);
    },
    explain: (id: string): string => this.aiView?.explain(id) ?? 'overlay(true) first',
  };

  /**
   * Dev map select (title screen): a new story game with no prologue, straight into `map` ('street' = Delancey's west
   * end, 'apartment' = the usual opening). Past the apartment he has its things: washed, coat on, the .38.
   */
  devStart(map: RoomId | 'street' | 'dock' | 'whitlock'): void {
    this.play('story');
    if (map === 'dock') return this.startDock('road', true);
    if (map === 'whitlock') return this.startWhitlock(true);
    if (map === 'apartment' || !(this.story instanceof Chapter1)) return;
    this.story.devSkipHome();
    if (map === 'street') this.setRoom(null, DELANCEY_WEST);
    else this.setRoom(map);
  }

  /**
   * On to Dock Seven (spec 0043), with what he has on him: by the river road (he followed the car) or in the car's boot
   * (its men took him). `dev`: straight from the title screen, with what he would have by then.
   */
  private startDock(from: 'road' | 'trunk', dev = false): void {
    if (dev) {
      this.arsenal.reset(['pistol', 'silenced'], STORY_RESERVE);
      this.inventory.rocks = ROCK.max;
      this.inventory.syringes = 2;
      this.inventory.medkits = 1;
      this.unarmed = false;
    }
    this.carry = this.snapshotCarry();
    this.chapter = 2;
    this.dockStart = { from, zone: 0, restart: false };
    this.introPending = false; // the chapter brings its own opening
    this.setStatus('playing');
    this.reset();
  }

  /**
   * Night two (spec 0055): Linden Avenue and the Whitlock, with what he has on him. `dev`: straight from the title
   * screen, with what he would have by then.
   */
  private startWhitlock(dev = false): void {
    if (dev) {
      this.arsenal.reset(['pistol', 'silenced'], STORY_RESERVE);
      this.inventory.rocks = ROCK.max;
      this.inventory.syringes = 2;
      this.inventory.medkits = 1;
      this.unarmed = false;
    }
    this.carry = this.snapshotCarry();
    this.chapter = 3;
    this.dockStart = { from: 'night', zone: 0, restart: false };
    this.introPending = false; // the chapter brings its own opening
    this.setStatus('playing');
    this.reset();
  }

  /** The results' CONTINUE (spec 0043): from Delancey on to Dock Seven, by the way the night went; then the Whitlock. */
  nextChapter(): void {
    if (this.currentStatus !== 'chapter-end' || this.chapter === 3 || this.mode !== 'story') return;
    this.sounds.stop('thomas'); // the outro, if it is still being read
    if (this.chapter === 2) this.startWhitlock();
    else this.startDock(this.lastExit === 'THE TRUNK' ? 'trunk' : 'road');
    this.sounds.resume();
    this.input.requestLock();
  }

  /** What he carries now: his guns and their rounds, and his pockets. */
  private snapshotCarry(): Carry {
    return {
      guns: this.arsenal.ownedIds().map((id) => ({ id, ammo: this.arsenal.get(id).ammo, reserve: this.arsenal.get(id).reserve })),
      current: this.arsenal.current.spec.id,
      unarmed: this.unarmed,
      money: this.inventory.money,
      medkits: this.inventory.medkits,
      syringes: this.inventory.syringes,
      rocks: this.inventory.rocks,
      knuckles: this.inventory.knuckles,
    };
  }

  private restoreCarry(c: Carry): void {
    const ids = c.guns.map((g) => g.id as WeaponId);
    this.arsenal.reset(ids, STORY_RESERVE);
    for (const g of c.guns) {
      const gun = this.arsenal.get(g.id as WeaponId);
      gun.ammo = g.ammo;
      gun.reserve = g.reserve;
    }
    if (ids.includes(c.current as WeaponId)) this.arsenal.select(c.current as WeaponId);
    this.unarmed = c.unarmed || !ids.length;
    this.inventory.money = c.money;
    this.inventory.medkits = c.medkits;
    this.inventory.syringes = c.syringes ?? 0;
    this.inventory.rocks = c.rocks;
    this.inventory.knuckles = c.knuckles;
  }

  /** The story's prologue: painted panels and narration, shown by the UI before the street (spec 0011). */
  startStory(): void {
    this.mode = 'story';
    this.chapter = 1;
    this.carry = null;
    this.player.progress.reset();
    this.reset();
    this.setStatus('cutscene');
  }

  /**
   * From the title screen: the loading screen stays up until every model, texture and sound the start needs is in and
   * its shaders are compiled (or LOAD_TIMEOUT runs out), so nothing pops in once the game is on. The story then goes
   * on to its prologue, whose last click locks the pointer; the arena and the dev maps wait on the loading screen's
   * own click to begin (begin()), since the pointer lock needs a click of its own.
   */
  async load(start: GameStart): Promise<void> {
    if (this.currentStatus !== 'menu') return;
    this.setStatus('loading');
    const shown = performance.now();
    let bar = 0;
    // Monotonic: the total grows as models ask for their textures, which would make the bar slip back.
    const report = (fraction: number, ready = false) => {
      bar = Math.max(bar, fraction);
      this.sink.event({ type: 'loading', progress: bar, ready });
    };
    report(0);
    this.sounds.preload(Object.values(BEDS)); // the rain and the city under everything, from the first second
    const counts = () => {
      const files = this.loads.counts();
      const sounds = this.sounds.loadCounts();
      return { done: files.done + sounds.done, total: files.total + sounds.total };
    };
    // Files are the first nine tenths of the bar, the shaders the last.
    await settle(counts, (f) => report(f * 0.9), LOAD_TIMEOUT);
    const left = Math.max(2_000, LOAD_TIMEOUT - (performance.now() - shown));
    await Promise.race([
      this.warmUp((n, total) => report(0.9 + (0.1 * n) / total)),
      new Promise((resolve) => setTimeout(resolve, left)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, LOAD_MIN - (performance.now() - shown))));
    // Back at the menu meanwhile (or gone): the start is off. (The cast: TS keeps the narrowing across the awaits.)
    if (this.disposed || (this.currentStatus as GameStatus) !== 'loading') return;
    if (start.mode === 'story' && !start.map) return this.startStory();
    this.pendingStart = start;
    report(1, true);
  }

  /** The loading screen's click to begin: inside it, so the pointer may lock. */
  begin(): void {
    const start = this.pendingStart;
    if (!start || this.currentStatus !== 'loading') return;
    this.pendingStart = null;
    if (start.map) this.devStart(start.map);
    else this.play(start.mode);
  }

  // ---------------------------------------------------------------- the open clue or room (spec 0011)

  useHotspot(id: string): void {
    this.story?.useHotspot(id);
  }

  /** `pause`: closed with Esc, which cannot lock the pointer, so the street comes back paused. */
  closeClue(pause = false): void {
    this.pauseOnClose = pause;
    this.story?.closeClue();
  }

  leaveRoom(pause = false): void {
    this.pauseOnClose = pause;
    this.story?.leaveRoom();
  }

  // ---------------------------------------------------------------- conversations (spec 0017)

  chooseTalk(i: number): void {
    this.story?.chooseTalk(i);
  }

  talkNext(): void {
    this.story?.talkNext();
  }

  /** Esc: walks off; `pause` as for closeClue. */
  closeTalk(pause = false): void {
    this.pauseOnClose = pause;
    this.story?.closeTalk();
  }

  /** Chapter → engine: a comic-book cutscene over the paused street. */
  private showComic(id: string): void {
    this.sink.event({ type: 'comic', comic: id });
    if (this.currentStatus !== 'reading') {
      this.setStatus('reading');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  /** The comic is over; `pause` as for closeClue. */
  comicDone(pause = false): void {
    this.pauseOnClose = pause;
    this.sink.event({ type: 'comic', comic: null });
    this.story?.comicDone();
  }

  /** Chapter → engine: the talk over the paused street, or over (the chapter then goes back to the street). */
  private showTalk(view: TalkView | null): void {
    this.sink.event({ type: 'talk', talk: view });
    if (!view) this.talkFace = null;
    else if (this.currentStatus !== 'reading') this.talkFace = faceInView(this.scene, this.camera, this.player.model.root, this.player.position);
    if (view && this.currentStatus !== 'reading') {
      this.setStatus('reading');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  // ---------------------------------------------------------------- Morelli & Sons (spec 0023)

  private shopOpen = false;
  private shopOpenedAt = 0;
  /** On Morelli's range: each gun's rounds as he came down, to give back as he leaves. */
  private rangeKit: { id: WeaponId; ammo: number; reserve: number | null }[] | null = null;

  /** Across Morelli's counter, over the paused street. */
  private openShop(): void {
    this.shopOpen = true;
    this.shopOpenedAt = performance.now();
    // The story's first visit (spec 0031): Hart's order, paid for, waiting for Thomas.
    if (this.mode === 'story' && !this.arsenal.owns('silenced')) {
      this.pocket({ kind: 'gun', amount: 1, weapon: 'silenced' });
      this.arena.gunsmith.setParcel(false);
      this.morelliSays(MORELLI.hartsOrder);
    } else {
      this.morelliSays(MORELLI.hello);
    }
    if (this.currentStatus !== 'reading') {
      this.setStatus('reading');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  /** Buys item `i`, if he has the money. */
  buy(i: number): void {
    // The key that asked Morelli for the list (1) is not an order for the first thing on it.
    if (!this.shopOpen || performance.now() - this.shopOpenedAt < 400) return;
    if (!canBuy(i, this.inventory.money, this.inventory.knuckles)) {
      this.morelliSays(MORELLI.short);
      return;
    }
    const it = SHOP_ITEMS[i];
    this.inventory.money -= it.price;
    const g = it.goods;
    if (g.kind === 'ammo') this.arsenal.addRounds(g.weapon, g.amount);
    else if (g.kind === 'medkit') this.inventory.medkits++;
    else if (g.kind === 'syringe') this.inventory.syringes++;
    else this.inventory.knuckles = true;
    this.sounds.play(pick(SFX.coins), 0.5);
    this.sink.event({ type: 'gain', text: it.label.toUpperCase(), icon: lootIcon(g.kind === 'knuckles' ? { kind: 'ammo', amount: 1 } : { kind: g.kind, amount: 1 }) });
    this.morelliSays(MORELLI.bought);
    this.pushSnapshot();
  }

  /** LEAVE; `pause` as for closeClue. */
  closeShop(pause = false): void {
    if (!this.shopOpen) return;
    this.shopOpen = false;
    this.sink.event({ type: 'shop', shop: null });
    this.sounds.play(MORELLI_VO(MORELLI.bye), 1, 0, 0, 'morelli');
    this.sink.event({ type: 'say', speaker: 'MORELLI', text: MORELLI.bye, seconds: 3.5 });
    this.pauseOnClose = pause;
    this.showModal(null, null);
  }

  private morelliSays(line: string): void {
    this.sink.event({ type: 'shop', shop: shopView(this.inventory.money, this.inventory.knuckles, line) });
    this.sounds.play(MORELLI_VO(line), 1, 0, 0, 'morelli');
  }

  // ---------------------------------------------------------------- a body's pockets (spec 0016)

  takeLoot(i: number): void {
    this.story?.takeLoot(i);
  }

  takeAllLoot(): void {
    this.story?.takeAllLoot();
  }

  /** LEAVE; `pause` as for closeClue. */
  closeLoot(pause = false): void {
    this.pauseOnClose = pause;
    this.story?.closeLoot();
  }

  /** Chapter → engine: the pockets open over the paused street, or put away (the chapter then shows what's next). */
  private showLoot(view: LootView | null): void {
    this.sink.event({ type: 'loot', loot: view });
    if (view && this.currentStatus !== 'reading') {
      this.setStatus('reading');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  /** Tommy man, knife man or pistol man: the same split as killXp. */
  private lootTable(enemy: Enemy): LootTable {
    const gun = this.story?.guards.find(enemy)?.spec.gun;
    return gun === 'tommy' ? 'tommy' : enemy.kind === 'grunt' && !gun ? 'knife' : 'pistol';
  }

  private pocket(it: LootItem): void {
    this.gained(it);
    if (it.kind === 'money') this.inventory.money += it.amount;
    else if (it.kind === 'medkit') this.inventory.medkits += it.amount;
    else if (it.kind === 'syringe') this.inventory.syringes += it.amount;
    else if (it.kind === 'bread') this.inventory.bread += it.amount;
    else if (it.kind === 'rock') {
      const had = this.inventory.rocks;
      this.inventory.rocks = Math.min(ROCK.max, had + it.amount);
      this.sink.event({ type: 'note', text: this.inventory.rocks > had ? `ROCKS ${this.inventory.rocks} · HOLD ${codeLabel(bindings().throw)} TO AIM` : 'HANDS FULL' });
      if (this.inventory.rocks > had) this.sounds.play(pick(SFX.pickup), 0.4);
    } else if (it.kind === 'ammo' && it.weapon) this.arsenal.addRounds(it.weapon, it.amount);
    else if (it.kind === 'gun' && it.weapon && this.arsenal.grant(it.weapon)) {
      // A gun of his own now (spec 0031): its key on the HUD lights up.
      this.sink.event({ type: 'note', text: `${WEAPONS[it.weapon].name.toUpperCase()} · KEY ${WEAPON_ORDER.indexOf(it.weapon) + 1}` });
    }
    this.pushSnapshot();
  }

  /** The slip on the HUD and the sound for something pocketed (not a clue: that has its own card). */
  private gained(it: LootItem): void {
    if (it.kind === 'clue' || (it.kind === 'rock' && this.inventory.rocks >= ROCK.max)) return;
    const text = it.kind === 'gun' && it.weapon ? WEAPONS[it.weapon].name.toUpperCase() : it.kind === 'money' ? `$${it.amount}` : lootLabel(it);
    this.sink.event({ type: 'gain', text, icon: lootIcon(it) });
    if (it.kind !== 'rock') this.sounds.play(pick(it.kind === 'money' ? SFX.coins : SFX.pickup), 0.55);
  }

  /**
   * H: a syringe or a medkit (healWith); from the case file's pockets, whichever he picks, bread too (spec 0046). It takes time (HEALS), with his hands full: no shooting, running or diving
   * until it's done, and the health comes at the end. Being hit doesn't stop him; dying does.
   */
  startHeal(kind: HealKind): void {
    if (this.tending || !this.player.alive || this.player.climbing || this.player.rising) return;
    const h = HEALS[kind];
    if (!this.inventory.take(kind, this.player.health, this.player.maxHealth)) {
      this.sink.event({ type: 'note', text: this.inventory.count(kind) ? 'NOT HURT' : kind === 'bread' ? 'NOTHING TO EAT' : `NO ${h.name}S` });
      return;
    }
    this.tending = { kind, left: h.seconds };
    this.player.tending = true;
    this.sounds.play(pick(kind === 'medkit' ? SFX.paper : SFX.pickup), 0.6);
    this.pushSnapshot();
  }

  private updateHeal(dt: number): void {
    const t = this.tending;
    if (!t) return;
    t.left -= dt;
    if (this.player.alive && t.left > 0) return;
    this.tending = null;
    this.player.tending = false;
    if (!this.player.alive) return;
    const before = this.player.health;
    this.player.heal(Math.round(this.player.maxHealth * HEALS[t.kind].share));
    this.sounds.play(pick(SFX.pickup), 0.6);
    this.sink.event({ type: 'note', text: `+${Math.round(this.player.health - before)} HEALTH` });
    this.pushSnapshot();
  }

  /** What he has on him, for the case file's POCKETS page. */
  private pockets(): Pockets {
    const inHand = this.unarmed ? null : this.arsenal.current.spec.id;
    const inv = this.inventory;
    return {
      guns: (this.disarmed ? [] : this.arsenal.ownedIds()).map((id) => {
        const g = this.arsenal.get(id);
        return { name: WEAPONS[id].name, loaded: g.ammo, spare: g.reserve, inHand: id === inHand };
      }),
      money: inv.money,
      syringes: inv.syringes,
      medkits: inv.medkits,
      bread: inv.bread,
      rocks: inv.rocks,
      knuckles: inv.knuckles,
    };
  }

  // ---------------------------------------------------------------- attributes and skills (spec 0013)

  /** A stat point from the case file. */
  spendAttribute(a: Attribute): void {
    const p = this.player.progress;
    if (!p.spendPoint(a)) return;
    if (a === 'vitality') this.player.heal(15);
    this.sounds.play(pick(SFX.paper), 0.5, 0, 0.1);
    this.pushProgress();
  }

  /** A skill point from the case file: unlock a skill, or raise its rank. */
  spendSkill(s: Skill): void {
    if (!this.player.progress.spendSkillPoint(s)) return;
    this.sounds.play(pick(SFX.paper), 0.5, 0, 0.1);
    this.pushProgress();
  }

  private addXp(amount: number): void {
    const levels = this.player.progress.addXp(amount);
    if (levels) this.player.heal(this.player.maxHealth); // VESPER: a new level fills his health
    this.sink.event({ type: 'xp', amount, levels });
    this.pushProgress();
  }

  private pushProgress(): void {
    this.sink.event({ type: 'progress', progress: this.player.progress.view() });
    this.pushSnapshot();
  }

  /**
   * Through a door (spec 0015, spec 0025): Thomas is moved into a room, or (null) back out onto the street in front of
   * the door he went in by, facing the street; the sky light, rain and street sounds go down inside. In the Last Call
   * the gun goes away (a peaceful place: he can't draw it there).
   */
  private setRoom(room: RoomId | null, at?: Spot): void {
    const was = this.room;
    this.room = room;
    this.arena.setRoom(room);
    for (const [id, people] of this.roomPeople) people.show(room === id);
    const spot = at ?? (room ? ROOM_DOORS[room].arrive : was ? ROOM_DOORS[was].out : ROOM_DOORS.office.out);
    if ((room === 'bar' || room === 'hotel' || room === 'apartment' || room === 'gunsmith') && !this.unarmed) this.holster();
    // Hart's order waits on Morelli's counter until it's handed over (spec 0047).
    if (room === 'gunsmith') this.arena.gunsmith.setParcel(this.mode === 'story' && !this.arsenal.owns('silenced'));
    // Morelli's range (2026-12-19): the rounds are on the house. What he came down with, he goes back up with.
    if (room === 'range' && !this.rangeKit) {
      this.arena.range.reset();
      this.rangeKit = this.arsenal.ownedIds().map((id) => {
        const g = this.arsenal.get(id);
        const kept = { id, ammo: g.ammo, reserve: g.reserve };
        g.reserve = null;
        return kept;
      });
      this.sink.event({ type: 'note', text: 'THE RANGE · ROUNDS ON THE HOUSE' });
    } else if (room !== 'range' && this.rangeKit) {
      for (const k of this.rangeKit) {
        const g = this.arsenal.get(k.id);
        g.ammo = k.ammo;
        g.reserve = k.reserve;
      }
      this.rangeKit = null;
    }
    this.player.teleport(spot.x, spot.z, spot.y);
    this.tps.yaw = spot.yaw;
    if (was === 'flat' && room === null && !at) {
      // Out of the flat's window: onto the fire escape ladder at the landing, to climb down (or back up and in).
      const C = LADDER_CLIMB;
      this.player.startClimb(C.x, C.z, C.facing, C.top, () => this.setRoom('flat'), C.top - 0.05);
      this.tps.yaw = C.view;
    }
    this.tps.pitch = -0.12;
    // His apartment is small (spec 0037): a tight over-the-shoulder there, the usual camera everywhere else.
    this.tps.setFraming(room === 'apartment' ? CONFIG.camera.tight : null);
    this.stepFrom.set(spot.x, spot.z); // not a footstep's worth of walking
    this.input.consumeInteract();
    if (this.loads.pending) void this.coverRoom();
  }

  /**
   * Through a door while models are still on their way (only when the loading screen gave up on them): a short cover
   * and the street held still until they are in and compiled, so the room doesn't fill in around him. Sounds don't
   * count here: a room's own sounds start loading at its door and would cover every first visit.
   */
  private async coverRoom(): Promise<void> {
    const id = ++this.coverId;
    this.covered = true;
    this.sink.event({ type: 'loading-cover', on: true });
    const shown = performance.now();
    await settle(() => this.loads.counts(), () => undefined, COVER_TIMEOUT);
    const left = Math.max(1_000, COVER_TIMEOUT - (performance.now() - shown));
    await Promise.race([this.warmUp(), new Promise((resolve) => setTimeout(resolve, left))]);
    if (id !== this.coverId || this.disposed) return;
    this.uncover();
  }

  private uncover(): void {
    this.coverId++;
    if (!this.covered) return;
    this.covered = false;
    this.sink.event({ type: 'loading-cover', on: false });
  }

  /**
   * Where Thomas can't go now (spec 0019): walking into the invisible wall at the avenue or the side street, he says
   * so (not every time).
   */
  private updateBoundary(dt: number): void {
    this.boundaryCooldown = Math.max(0, this.boundaryCooldown - dt);
    if (this.boundaryCooldown > 0 || !this.story || this.atDock) return;
    const p = this.player.position;
    const r = 0.5;
    const near = (b: Aabb) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
    // At the subway, only at its open end, where he'd go down.
    const subway = near(SUBWAY_BOX) && p.x > SUBWAY_BOX.maxX - 0.2;
    if (!subway && !BOUNDARY_WALLS.some(near)) return;
    this.boundaryCooldown = 9;
    const lines = (subway ? SUBWAY_LINES : BOUNDARY_LINES).filter((l) => l !== this.lastBoundaryLine);
    const text = lines[Math.floor(Math.random() * lines.length)];
    this.lastBoundaryLine = text;
    this.sink.event({ type: 'say', speaker: 'THOMAS', text, seconds: 3.2 });
    this.sounds.play(thomasSays(text), 1, 0, 0, 'thomas');
  }

  /** Thomas speaks to someone in the street: they say a line as they go (no conversation). */
  private talkToPassersby(): void {
    if (this.indoors || this.atDock) return;
    const said = this.pedestrians.talk(this.player.position);
    if (!said) return;
    const seconds = Math.max(2.4, said.text.split(/\s+/).length * 0.38 + 1);
    this.sink.event({ type: 'say', speaker: said.speaker, text: said.text, seconds });
    // In their own voice, from where they stand.
    this.sounds.playAt(said.voice, said.x, said.z, 1, 30, 0, 'sfx', 1, said.at);
  }

  /** The street's people (spec 0020): a fight sends them running; indoors, nobody's drawn. */
  private updatePedestrians(dt: number): void {
    if (this.story?.guards.awareness() === 'combat') this.pedestrians.panic();
    this.pedObstacles.length = 0;
    for (const e of this.enemies) if (e.alive) this.pedObstacles.push(e.position);
    // The dogs keep clear of everyone on foot, and people stop for the dogs.
    this.dogPeople.length = 0;
    this.dogPeople.push(this.player.position, ...this.pedObstacles);
    if (!this.indoors) this.pedestrians.everyone(this.dogPeople);
    this.arena.dogs.update(dt, this.dogPeople);
    this.arena.dogs.positions(this.pedObstacles);
    for (const people of this.roomPeople.values()) people.update(dt);
    if (this.indoors || this.atDock) return this.pedestrians.hide();
    this.pedestrians.armed = !this.unarmed;
    this.pedestrians.update(dt, this.player.position, this.camera, this.pedObstacles);
    // A gun pointed at someone frightens them (spec 0023).
    if (!this.unarmed && this.input.aiming) this.pedestrians.aimedAt(this.camera.position, this.tps.getForward(tmpD));
  }

  /** The avenue's cars (spec 0018): they brake for anyone in the road, and shove Thomas aside if he walks into one. */
  private updateTraffic(dt: number): void {
    if (this.atDock) return; // the avenue is across the river
    const p = this.player.position;
    this.trafficPeople.length = 0;
    this.trafficPeople.push(p);
    for (const e of this.enemies) if (e.alive) this.trafficPeople.push(e.position);
    this.pedestrians.positions(this.trafficPeople);
    // The dogs too: a car stops (and honks) for a dog in the road as for a man (spec 0033).
    if (!this.indoors) this.arena.dogs.positions(this.trafficPeople);
    const hit = this.traffic.update(dt, p, this.trafficPeople);
    if (hit) this.player.shove(hit.push.x, hit.push.z);
  }

  /** Blood where a bullet goes into a man: the spray, and a splatter on a wall just behind him (spec 0014). */
  private bleed(at: THREE.Vector3, dir: THREE.Vector3, amount: number): void {
    const first = this.shots.cast(at, dir, 0, 2.6, this.arena.activeColliders);
    // Only on something there to see (2026-12-20, "blood stains are sticking to invisible walls"): not a map's
    // invisible wall, nor the box round a lamp's glass. Then the drops alone fall to the floor.
    const hit = first && wallToBleedOn(first.object) ? first : undefined;
    const normal = hit?.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
    this.effects.blood(at, dir, hit && normal ? { point: hit.point, normal } : null, amount);
  }

  /** XP for a man down (VESPER's xp_reward), with the takedown's bonus. */
  private killXp(enemy: Enemy, takedown: boolean): number {
    const gun = this.story?.guards.find(enemy)?.spec.gun;
    // A knife man (the grunts), a tommy gun, or a pistol (every other gunman).
    const base = gun === 'tommy' ? XP.tommyMan : enemy.kind === 'grunt' && !gun ? XP.knifeMan : XP.pistolMan;
    return base + (takedown ? XP.takedownBonus : 0);
  }

  /** L: slow motion on or off; the meter drains in real time (VESPER's slow_motion.gd). */
  private updateSlowMotion(real: number): void {
    const p = this.player.progress;
    const s = this.slowMo;
    if (this.input.consumeSlowMotion() && p.has('slow_motion')) {
      if (s.toggle()) this.sounds.play(pick(SFX.whoosh), s.active ? 0.5 : 0.3, 0, 0, undefined);
      else this.sounds.play(SFX.empty[0], 0.4);
    }
    if (!p.has('slow_motion') || !this.player.alive) s.active = false;
    if (s.update(real, p.slowMotionMult)) this.sounds.play(pick(SFX.whoosh), 0.3);
    const rate = s.active ? SLOW_MOTION.audioRate : 1;
    this.sounds.rate = rate;
    this.gunAudio.rate = rate;
  }

  /** Chapter → engine: show a clue / room (pausing the street), or with both null go back to it. */
  private showModal(clue: ClueView | null, room: RoomView | null): void {
    this.sink.event({ type: 'modal', clue, room });
    if (clue || room) {
      if (this.currentStatus !== 'reading') {
        this.setStatus('reading');
        if (document.pointerLockElement === this.canvas) document.exitPointerLock();
      }
      return;
    }
    if (this.pauseOnClose) {
      this.pauseOnClose = false;
      this.setStatus('paused');
      return;
    }
    this.input.consumeInteract(); // the E that closed it is not a new interaction
    if (this.input.locked) {
      // Free-cursor fallback (no pointer lock here): nothing to take back.
      this.setStatus('playing');
      return;
    }
    // Closed by a click or a key: that gesture may lock the pointer again.
    this.resuming = true;
    this.input.requestLock();
  }

  private finishChapter(results: ChapterResults): void {
    this.lastExit = results.exit;
    this.sink.event({ type: 'chapter-end', results });
    this.setStatus('chapter-end');
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private newStory(): Chapter {
    const host: StoryHost = {
      scene: this.scene,
      camera: this.camera,
      player: this.player,
      boxes: this.arena.boxes,
      thugs: this.thugs,
      effects: this.effects,
      sounds: this.sounds,
      carModels: this.arena.carModels,
      setRain: (level) => {
        this.rainLevel = level;
        this.arena.setRain(level);
      },
      loadModel: (url) => this.loadModel(url),
      fireLadder: this.arena.fireLadder,
      physics: () => this.physics,
      emit: (e) => {
        if (e.type === 'say') this.sounds.duck(e.seconds); // the street ducks under a line (spec 0033)
        this.sink.event(e);
      },
      show: (clue, room) => this.showModal(clue, room),
      damagePlayer: (n) => this.damagePlayer(n),
      incoming: (from, to, hit) => this.incoming(from, to, hit),
      heal: (n) => this.player.heal(n),
      addEnemy: (e) => this.enemies.push(e),
      addXp: (n) => this.addXp(n),
      killXp: (e, takedown) => this.killXp(e, takedown),
      charisma: () => this.player.progress.charisma,
      removeEnemy: (e) => {
        if (e === this.dragged) this.letGoOfBody();
        this.enemies = this.enemies.filter((o) => o !== e);
        e.releaseCharacter();
        e.dispose(this.scene);
      },
      finish: (r) => this.finishChapter(r),
      showLoot: (v) => this.showLoot(v),
      showTalk: (v) => this.showTalk(v),
      showComic: (id) => this.showComic(id),
      lootTable: (e) => this.lootTable(e),
      luck: () => this.player.progress.attributes.luck,
      pocket: (it) => this.pocket(it),
      owns: (weapon) => this.arsenal.owns(weapon),
      personHere: (name) => this.pedestrians.present(name),
      cash: () => this.inventory.money,
      spend: (dollars) => {
        this.inventory.money = Math.max(0, this.inventory.money - dollars);
        this.pushSnapshot();
      },
      openShop: () => this.openShop(),
      // A lamp's reach, or (indoors) enough of the room's own light there: the dark is where guards are near-blind.
      litAt: (x, z, y = this.player.position.y) => this.arena.lights.litAt(x, z, y) || (this.arena.lightAt(x, 1.2, z) ?? 0) >= ROOM_LIT,
      enterRoom: (room, at) => this.setRoom(room, at),
      indoors: () => this.indoors,
      apartment: this.arena.apartment,
      fade: (card, seconds, then) => this.fade(card, seconds, then),
      arriveOnStreet: (at, shot, title, subtitle) => this.arriveOnStreet(at, shot, title, subtitle),
      setElevator: (floor) => this.arena.hotel.setElevatorFloor(floor),
      leaveRoom: () => this.setRoom(null),
      takeBackroomCash: () => (this.arena.backroom.cashPile.visible = false),
      backroomPower: (on) => {
        for (const s of this.arena.backroom.shootable) this.arena.lights.power(s.light, on);
      },
      backroomProp: (which, shown) => (this.arena.backroom[which].visible = shown),
      playSong: (song) => this.playSong(song),
      dock: this.arena.dock,
      whitlock: this.arena.whitlock,
      setAtmosphere: (fog, dawn) => this.arena.setAtmosphere(fog, dawn),
      disarm: (on) => {
        this.disarmed = on;
        if (on && !this.unarmed) this.holster();
        else if (!on && this.unarmed && this.arsenal.ownedIds().length) {
          // His gun back in his hand (spec 0043: the bench by the wall).
          this.unarmed = false;
          this.arsenal.current.draw(false);
          this.gunAudio.play(DRAW_SOUND, 0.45, 0.1);
        }
        this.pushSnapshot();
      },
      tally: (text) => this.sink.event({ type: 'tally', text }),
      checkpoint: (zone, saved) => {
        this.dockStart = { ...this.dockStart, zone, saved };
        this.carry = this.snapshotCarry();
      },
      placeAt: (at) => this.setRoom(null, at),
    };
    if (this.chapter === 3) return new Chapter3(host, this.dockStart);
    return this.chapter === 2 ? new Chapter2(host, this.dockStart) : new Chapter1(host);
  }

  /** Back to the title screen: the run is dropped and the pointer released. */
  toMenu(): void {
    this.intro.finish(this.camera);
    this.introPending = false;
    this.chapter = 1;
    this.carry = null;
    this.reset();
    this.setStatus('menu');
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  dispose(): void {
    for (const people of this.roomPeople.values()) people.dispose();
    this.disposed = true;
    this.loads.dispose();
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.traffic.dispose();
    this.input.dispose();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.clearEntities();
    this.effects.dispose();
    this.rockThrow.dispose();
    this.player.dispose(this.scene);
    this.thugs.dispose();
    this.pedestrians.dispose();
    this.gunModels.dispose();
    this.gunAudio.dispose();
    this.story?.dispose();
    this.story = null;
    this.sounds.dispose();
    this.post.dispose();
    this.contact.dispose();
    this.gpuTimer?.dispose();
    this.highlight.dispose();
    this.player.setCharacter(null);
    this.physics?.dispose();
    this.physics = null;
    this.arena.dispose();
    this.projectileGeo.dispose();
    this.projectileMat.dispose();
    this.offGraphics();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- lifecycle

  private setStatus(status: GameStatus): void {
    this.currentStatus = status;
    // The case file can be opened from the pause screen: his pockets as they are now (spec 0046).
    if (status === 'paused') this.sink.event({ type: 'pockets', pockets: this.pockets() });
    this.sink.status(status);
  }

  private onLockChange(locked: boolean): void {
    if (locked) {
      this.gunAudio.resume(); // the click that locked the pointer lets audio start
      this.sounds.resume();
    }
    if (this.currentStatus === 'reading') {
      // Reading lets the pointer go; locking again after it closes goes back to the street.
      if (locked && this.resuming) {
        this.resuming = false;
        this.setStatus('playing');
      }
      return;
    }
    if (this.currentStatus === 'chapter-end' || (this.currentStatus === 'cutscene' && !this.introPending)) return;
    if (locked && this.introPending) {
      this.startIntro();
    } else if (locked && this.currentStatus !== 'playing' && this.currentStatus !== 'intro') {
      this.setStatus(this.fadeLeft > 0 ? 'intro' : 'playing'); // paused in a fade (spec 0037): back into it
    } else if (!locked && this.currentStatus === 'intro') {
      this.intro.finish(this.camera); // Esc during the flight: skip it and pause
      this.setStatus('paused');
    } else if (!locked && this.currentStatus === 'playing') {
      this.setStatus('paused');
    }
  }

  /** Opening shot: the camera flies in and lands on the gameplay camera's first pose. */
  private startIntro(): void {
    this.introPending = false;
    // The story opens in his apartment (spec 0037): straight in after the prologue, no flight and no title; the chapter
    // card waits for Delancey (arriveOnStreet).
    if (this.mode === 'story') return this.setStatus('playing');
    this.tps.update(0, this.player.position, false, this.arena.activeColliders); // where the flight must end
    this.intro.start(INTRO_SHOT, this.camera);
    this.sink.event({ type: 'intro', title: INTRO_SHOT.title, subtitle: INTRO_SHOT.subtitle });
    this.setStatus('intro');
  }

  private reset(): void {
    this.uncover();
    this.pendingStart = null;
    this.clearEntities();
    this.arena.lights.reset();
    this.arena.backroom.cashPile.visible = true;
    this.arena.backroom.spareKey.visible = true;
    this.arena.backroom.padlock.visible = true;
    for (const s of this.arena.backroom.shootable) this.arena.lights.power(s.light, true);
    this.arena.apartment.reset(); // the drawer shut, the keys on the table (spec 0037)
    this.fadeLeft = 0;
    this.fadeDone = null;
    this.sink.event({ type: 'fade', text: null });
    // Dock Seven as it stands before anyone comes (spec 0043): the street's own air, the gates open, the boat moored.
    this.sink.event({ type: 'tally', text: null });
    this.disarmed = false;
    this.arena.setAtmosphere(0.016, 0);
    this.arena.dock.setBoat(0);
    DOCK_GATES.forEach((_, i) => this.arena.dock.setGate(i, 0));
    const trenchGun = this.scene.getObjectByName('trenchGunProp'); // back on the rack (spec 0031)
    if (trenchGun) trenchGun.visible = true;
    if (this.songOn) this.endSong();
    this.story?.dispose();
    this.story = null;
    this.resuming = false;
    if (this.room) {
      this.room = null;
      this.arena.setRoom(null);
    }
    this.player.reset();
    this.slowMo.reset();
    this.detective.reset();
    this.looking = false;
    this.lookUses = null;
    if (this.mode === 'story') this.arsenal.reset(STORY_GUNS, STORY_RESERVE);
    else this.arsenal.reset();
    this.unarmed = this.mode === 'story';
    this.shopOpen = false;
    this.rangeKit = null;
    this.punchCooldown = 0;
    this.punchLands = -1;
    this.punchQueued = false;
    for (const d of this.dropped) this.scene.remove(d.object);
    this.dropped.length = 0;
    this.inventory.reset();
    this.tending = null;
    this.player.tending = false;
    this.rockThrow?.reset();
    this.rockAiming = false;
    if (this.mode === 'story') this.inventory.money = START_MONEY;
    if (this.atDock && this.carry) this.restoreCarry(this.carry);
    this.wasReloading = false;
    this.tps.reset();
    this.wave = 0;
    this.score = 0;
    this.waveTimer = 1;
    this.spawnQueue = [];
    this.pedestrians.clear();
    this.pedestrians.enabled = this.mode === 'story' && this.chapter === 1;
    if (this.mode === 'story') this.story = this.newStory();
    this.pushProgress();
  }

  private clearEntities(): void {
    this.enemies.forEach((e) => e.dispose(this.scene));
    this.letGoOfBody();
    this.enemies = [];
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.effects.clear();
  }

  private resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- main loop

  private frame(time: number): void {
    const dt = THREE.MathUtils.clamp((time - this.lastTime) / 1000, 0, CONFIG.maxFrameDelta);
    this.lastTime = time;

    // The title and loading screens, the prologue and the results cover the view: skip the render.
    const s = this.currentStatus;
    if (s === 'menu' || s === 'loading' || s === 'cutscene' || s === 'chapter-end') return;
    if (s === 'playing' && !this.covered) { // under a room's loading cover the street holds still
      // Slow motion runs the whole street (Thomas too) at a fifth; the meter is measured in real time.
      this.updateSlowMotion(dt);
      this.simulate(dt * this.slowMo.timeScale);
    } else if (this.currentStatus === 'intro') this.updateIntro(dt);
    else this.tps.update(dt, this.player.position, false, this.arena.activeColliders);

    this.gunModels.equip(this.player.model, this.unarmed ? null : this.arsenal.current.spec.id);
    characterView.update(this.camera);
    // How fast the world goes: slower in slow motion, still behind a pause, a page or a cover (the rain and every particle).
    const world = s === 'playing' ? (this.covered ? 0 : this.slowMo.timeScale) : s === 'paused' || s === 'reading' ? 0 : 1;
    RAIN_CLOCK.scale = world;
    this.arena.update(dt, this.player.position, this.camera, characterView.viewFrustum);
    this.effects.update(dt * world, this.camera.position);
    this.shots.update(this.player.position, this.arena.activeColliders);
    this.updateAmbience(dt);
    this.updateDetective(dt);
    const slowLook = this.slowMo.active && this.currentStatus === 'playing' ? 1 : 0;
    this.post.slowmo = THREE.MathUtils.damp(this.post.slowmo, slowLook, 8, dt);
    this.updateDarkEyes(dt);
    this.updateContactShadows();
    this.updateBlur(dt);
    // Wet coats out in the rain, dry under a roof (spec 0056 C3).
    updateWetness(dt, this.rainLevel, this.indoors, (x, y, z) => roofOver(this.arena.boxes, x, y, z));
    this.gpuTimer?.begin();
    this.post.render(dt);
    this.gpuTimer?.end();
    // Dynamic resolution (spec 0056 E1): only while he plays, by the real time between frames (and the GPU's own).
    if (s === 'playing' && !this.covered && this.post.setScale(this.dynamicRes.sample(dt * 1000, this.gpuTimer?.last ?? null) ?? this.post.renderScale)) {
      this.dynamicRes.scale = this.post.renderScale;
    }
  }

  /** Who he is talking to (the head in focus), and real seconds since slow motion came on. */
  private talkFace: THREE.Object3D | null = null;
  private sinceSlow = Infinity;

  /**
   * The camera's blurs (spec 0056 X4, X5): depth of field in a talk and on the opening flights, motion blur in a dive, a
   * takedown, as slow motion comes on and (barely) in a run. Off, they cost nothing.
   */
  private updateBlur(dt: number): void {
    const blur = this.post.blur;
    const on = graphicsPreset().cameraBlur;
    const status = this.currentStatus;
    const p = this.player;
    // A flight that has him behind it still, or right under it, has nothing to be in focus.
    const ahead = status === 'intro' && this.intro.active ? depthOf(p.model.root, this.camera) : 0;
    const flight = ahead > 2 ? this.intro.progress : null;
    if (status !== 'reading') this.talkFace = null;
    const deep = focusWanted({ on, talking: this.talkFace !== null, flight });
    // Back in control it goes quickly, and at once if he aims or fires.
    blur.focus = status === 'playing' && (this.input.aiming || this.input.firing) ? 0 : easeBlur(blur.focus, deep, dt);
    if (this.talkFace) blur.focusAt = depthOf(this.talkFace, this.camera);
    else if (flight !== null) blur.focusAt = ahead;

    this.sinceSlow = this.slowMo.active ? (this.sinceSlow === Infinity ? 0 : this.sinceSlow + dt) : Infinity;
    const want = motionWanted({
      playing: status === 'playing' && !this.covered,
      on: on && motionBlur(),
      diving: p.diving !== null && (p.divePhase === 'air' || p.divePhase === 'wind'),
      takedown: p.takingDown,
      sinceSlow: this.sinceSlow,
      sprinting: p.running,
      aim: this.tps.aimBlend,
    });
    blur.motion = easeBlur(blur.motion, want.amount, dt, 10, 8);
    blur.push = easeBlur(blur.push, want.push, dt, 10, 8);
    if (!blur.motion && !blur.push) return;
    // From his head, down through his hips, to his heels: whichever way up he is.
    p.head(blur.bodyA);
    blur.bodyB.copy(p.position).setY(p.position.y + 0.1);
    if (p.diving !== null) blur.bodyB.sub(blur.bodyA).multiplyScalar(1.7).add(blur.bodyA);
  }

  /** Under everyone on their feet near the view: Thomas, the living, the street's walkers (spec 0056 L1). */
  private updateContactShadows(): void {
    const feet = this.feet;
    feet.length = 0;
    if (this.currentStatus !== 'playing' && this.currentStatus !== 'intro') {
      this.contact.update(feet, this.camera.position, null);
      return;
    }
    feet.push(this.player.position);
    for (const e of this.enemies) if (e.alive) feet.push(e.position);
    // The walkers' feet: their list is the street's own (map/pedestrians.ts), read, not changed.
    const peds = (this.pedestrians as unknown as { peds?: readonly { pos: THREE.Vector3; root: THREE.Object3D; gone?: boolean }[] }).peds;
    if (!this.indoors && this.pedestrians.enabled && peds) for (const p of peds) if (!p.gone && p.root.visible && p.root.parent) feet.push(p.pos);
    const physics = this.physics;
    this.contact.update(feet, this.camera.position, physics ? (x, y, z, reach) => physics.floorBelow(x, y, z, reach) : null);
  }

  /**
   * The street's sound (spec 0012): rain, the city and traffic under everything; the bar's murmur by the Last Call;
   * the warehouse hum in the yard and the harbour past it; the el train going over; thunder now and then.
   */
  private updateAmbience(dt: number): void {
    const s = this.sounds;
    const cam = this.camera.position;
    const right = tmpRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    s.setListener({ x: cam.x, z: cam.z, rightX: right.x, rightZ: right.z });
    const status = this.currentStatus;
    const on = status === 'playing' || status === 'intro' ? 1 : status === 'paused' || status === 'reading' || status === 'gameover' ? 0.35 : 0;
    const p = this.player.position;
    const ramp = (v: number, a: number, b: number) => THREE.MathUtils.clamp((v - a) / (b - a), 0, 1);
    // Inside the office the street is muffled: rain on the window, the city far off (spec 0015).
    const out = this.indoors ? 0 : 1;
    const inside = this.room ? ROOM_SOUND[this.room] : null;
    // Outdoors (spec 0033): close rain on the pavement over the old rain, a far hum under the city. Until the new
    // files are there (or if they never come), the old two play at their old levels.
    const L = STREET_LEVEL;
    const layered = !inside && s.available(BEDS.streetRain) === true;
    const hum = !inside && s.available(BEDS.cityHum) === true;
    s.bed(BEDS.rain, (inside ? inside.rain : layered ? L.rain : 0.3) * on * this.rainLevel);
    s.bed(BEDS.streetRain, layered ? L.streetRain * on * this.rainLevel : 0, 1.03);
    s.bed(BEDS.city, (inside ? inside.city : hum ? L.city : 0.2) * on);
    s.bed(BEDS.cityHum, hum ? L.cityHum * on : 0);
    // The mix (spec 0033 §3): through the walls indoors; down in a fight, or for a while after a shot.
    this.sinceShot += dt;
    this.threatAge += dt;
    const combat = this.story?.guards.awareness() === 'combat' || this.sinceShot < 6;
    s.setIndoor(this.indoors);
    s.setCombat(combat);
    s.setSlow(this.slowMo.active);
    s.setHush(this.looking && status === 'playing');
    this.street.update(dt, { listener: cam, thomas: this.player.position, indoors: this.indoors, combat, on, barSong: this.songUrl });
    // Louder towards the avenue, where the cars are (spec 0018).
    const avenue = 1 + 2.2 * (1 - ramp(p.x, AVENUE.x + 6, AVENUE.x + 45));
    s.bed(BEDS.traffic, 0.09 * on * out * avenue * (1 - ramp(p.x, YARD_X - 4, YARD_X + 10) * 0.7));
    const bar = STORY_SPOTS.lastCallDoor;
    // While the jukebox plays, the room talks under it.
    const murmur = this.songOn ? 0.6 : 1;
    // In the bar, its bed; out on the street the same talk is the street's emitter at the door (street-sound.ts).
    s.bed(BEDS.bar, (inside ? inside.bar : 0) * on * murmur, 1, 'sfx'); // not through amb's walls: it's the room itself
    // The conversation nearest Thomas, close enough to hear voices, not words.
    const near = (this.roomPeople.get('bar')?.speakers() ?? []).reduce((d, t) => Math.min(d, Math.hypot(t.x - p.x, t.z - p.z)), Infinity);
    s.bed(BEDS.barTalk, this.room === 'bar' ? 0.35 * (1 - ramp(near, 1, 7)) * on * murmur : 0, 1, 'sfx');
    // The Riverside's pianist: soft all over the lobby, softer still from its far end.
    const piano = this.room === 'hotel' ? Math.hypot(p.x - HOTEL_ORIGIN.x - HOTEL_PIANO.x, p.z - HOTEL_ORIGIN.z - HOTEL_PIANO.z) : Infinity;
    s.bed(BEDS.piano, this.room === 'hotel' ? (0.42 - 0.24 * ramp(piano, 2, 13)) * on : 0, 1, 'music');
    if (this.songOn) {
      // In the bar: full, louder by the machine. On the street by the door: through the wall, low and muffled.
      if (this.room === 'bar') {
        const jb = BAR_SPOTS.jukebox;
        s.songLevel((0.75 - 0.35 * ramp(Math.hypot(p.x - jb.x, p.z - jb.z), 1.5, 10)) * on);
      } else if (!this.room) s.songLevel(0.32 * on * (1 - ramp(Math.hypot(p.x - bar.x, p.z - bar.z), 1.5, 14)), 650);
      else s.songLevel(0);
    }
    s.bed(BEDS.yard, 0.22 * on * out * ramp(p.x, YARD_X - 4, YARD_X + 6));
    s.bed(BEDS.harbor, (this.chapter === 3 && this.mode === 'story' ? 0 : this.atDock ? 0.5 : 0.3) * on * out * ramp(p.x, 74, 92));
    if (!on) return;
    // The el: one pass, one rumble, heard as it comes near.
    const t = this.arena.trainCentre();
    if (t.x < this.lastTrainX) this.trainHeard = false; // it went round again
    this.lastTrainX = t.x;
    if (!this.trainHeard && !this.indoors && Math.abs(t.x - cam.x) < 75) {
      this.trainHeard = true;
      s.playAt(pick(SFX.train), t.x, t.z, 0.55 * on, 140, 0.02, 'amb');
    }
    this.thunderTimer -= dt;
    if (this.thunderTimer <= 0 && this.rainLevel < 0.3) this.thunderTimer = 20; // no thunder out of a dry sky
    if (this.thunderTimer <= 0) {
      this.thunderTimer = 45 + Math.random() * 60;
      s.play(SFX.thunder[0], 0.3 * on, Math.random() - 0.5, 0.1, undefined, undefined, 'amb');
    }
  }

  /** Outdoors, with the wet steps loaded (spec 0033); else his old dry ones. */
  private wetFeet(): boolean {
    return !this.indoors && this.sounds.available(STREET.wetStep[0]) === true;
  }

  /** Footsteps, the jump and the landing, the dive (spec 0012; the efforts and the dive's whoosh remade 2026-12-17). */
  private updateFoley(dt: number): void {
    const pl = this.player;
    const p = pl.position;
    const ground = pl.onGround;
    const moved = Math.hypot(p.x - this.stepFrom.x, p.z - this.stepFrom.y);
    this.stepFrom.set(p.x, p.z);
    const speed = dt > 0 ? moved / dt : 0;
    if (ground && pl.diving === null && speed > 0.6 && moved < 2) {
      this.stepDistance += moved;
      const stride = pl.crouching ? 0.6 : speed > 5 ? 1.05 : 0.8;
      if (this.stepDistance >= stride) {
        this.stepDistance = 0;
        const running = !pl.crouching && speed > 5;
        if (this.wetFeet()) {
          // Out in the rain (spec 0033): wet steps, ±15 % level, and now and then a puddle when he runs.
          const W = STREET_LEVEL.wetStep;
          const vol = (pl.crouching ? W.crouch : running ? W.run : W.walk) * (0.85 + Math.random() * 0.3);
          this.sounds.play(pick(STREET.wetStep), vol, 0, 0.08, undefined, undefined, 'foley');
          if (running && Math.random() < 1 / 6) this.sounds.play(pick(STREET.splash), STREET_LEVEL.splash, 0, 0.08, undefined, undefined, 'foley');
        } else {
          const vol = pl.crouching ? 0.08 : running ? 0.3 : 0.2;
          this.sounds.play(pick(SFX.step), vol, 0, 0.08, undefined, undefined, 'foley');
        }
      }
    }
    if (!ground) this.airTime += dt;
    if (this.wasOnGround && !ground && pl.diving === null) {
      this.sounds.play(pick(SFX.jump), 0.3, 0, 0.06, undefined, undefined, 'foley');
      // Now and then a breath as he pushes off, under the guns (EFFORT_LEVEL).
      if (Math.random() < 0.35) this.sounds.play(pick(SFX.thomasEffort), EFFORT_LEVEL.jump, 0, 0.04, 'thomas-body', undefined, 'sfx');
    }
    if (!this.wasOnGround && ground) {
      if (this.airTime > 0.25) {
        this.sounds.play(pick(SFX.land), Math.min(0.5, 0.2 + this.airTime * 0.3), 0, 0.06, undefined, undefined, 'foley');
        if (this.wetFeet()) this.sounds.play(pick(STREET.splash), STREET_LEVEL.splash, 0, 0.08, undefined, undefined, 'foley'); // into a puddle
      }
      this.airTime = 0;
    }
    const diving = pl.diving !== null;
    if (diving && !this.wasDiving) {
      this.sounds.play(pick(SFX.diveWhoosh), EFFORT_LEVEL.diveWhoosh, 0, 0.08, undefined, undefined, 'foley');
      if (Math.random() < 0.7) this.sounds.play(pick(SFX.thomasEffort), EFFORT_LEVEL.dive, 0, 0.04, 'thomas-body', undefined, 'sfx');
    }
    if (!diving && this.wasDiving) this.sounds.play(pick(SFX.bodyFall), 0.3, 0, 0.08, undefined, undefined, 'foley');
    this.wasDiving = diving;
    this.wasOnGround = ground;
    this.painCooldown -= dt;
  }

  private updateIntro(dt: number): void {
    this.input.consumeMouse(); // looking around waits for the player's view
    this.player.model.animate?.(dt, { state: 'idle', speed: 0 });
    if (this.fadeLeft > 0) return this.updateFade(dt);
    // Space, Enter or a click skips it
    const skip = this.input.consumeJump() || this.input.consumeSkip() || this.input.firing;
    if (skip) this.intro.finish(this.camera);
    if (skip || this.intro.update(dt, this.camera)) {
      this.setStatus('playing');
    }
  }

  /**
   * A fade to black (spec 0037), its card over it: nothing to skip, the street waits behind it. When it runs out the
   * chapter says what's next: another fade, the street (arriveOnStreet), or back to play.
   */
  private updateFade(dt: number): void {
    this.input.consumeJump();
    this.input.consumeSkip();
    this.input.consumeInteract();
    this.fadeLeft -= dt;
    if (this.fadeLeft > 0) return;
    this.fadeLeft = 0;
    const next = this.fadeDone;
    this.fadeDone = null;
    next?.();
    if (this.fadeLeft > 0) return;
    this.sink.event({ type: 'fade', text: null });
    if (!this.intro.active && this.currentStatus === 'intro') this.setStatus('playing'); // not over a chapter's end (spec 0042)
  }

  /** Black, with `card` over it, for `seconds`; then `then` (spec 0037). */
  private fade(card: string, seconds: number, then: () => void): void {
    this.fadeLeft = seconds;
    this.fadeDone = then;
    this.sink.event({ type: 'fade', text: card });
    if (this.currentStatus === 'playing') this.setStatus('intro');
  }

  /**
   * Out onto the street from a fade (spec 0037: from Garnet Street to Delancey's west end): the camera flies `shot` down
   * to him, under the chapter's card.
   */
  private arriveOnStreet(at: Spot, shot: IntroShot, title: string, subtitle: string): void {
    this.setRoom(null, at);
    this.tps.update(0, this.player.position, false, this.arena.activeColliders); // where the flight must end
    this.intro.start(shot, this.camera);
    this.sink.event({ type: 'intro', title, subtitle });
    this.setStatus('intro');
  }

  private simulate(dt: number): void {
    const { dx, dy } = this.input.consumeMouse();
    this.tps.rotate(dx, dy);
    // Bare-handed, he doesn't aim (spec 0023).
    const aiming = this.input.aiming && !this.unarmed && !this.player.climbing && !this.player.rising;

    this.updateLooking();
    this.tps.yaw = this.player.clampAim(this.tps.yaw);
    this.player.armed = !this.unarmed;
    this.tps.getForward(this.player.aimDir);
    this.player.update(dt, this.input, this.tps.yaw, aiming || this.input.firing, this.arena.boxes, aiming);
    // A fall from higher than his own jumps hurts (the user, 2026-12-21).
    const fell = this.player.consumeFall();
    if (fell > 0) this.damagePlayer(Math.max(1, Math.round(fell * CONFIG.player.fall.perMetre)));
    this.tps.update(dt, this.player.position, aiming, this.arena.activeColliders);
    this.updateTraffic(dt);
    this.updatePedestrians(dt);
    this.updateBoundary(dt);
    this.updateFoley(dt);

    this.updateGun(dt);
    this.updateNoise(dt);

    const interact = this.input.consumeInteract();
    const takedown = this.input.consumeTakedown();
    if (this.input.consumeHeal()) {
      const kind = healWith(this.inventory, this.player.health, this.player.maxHealth);
      if (kind) this.startHeal(kind);
      else this.sink.event({ type: 'note', text: 'NOTHING TO HEAL WITH' });
    }
    this.updateHeal(dt);
    if (this.input.consumeCaseFile()) {
      // Tab: the case file, over the paused street.
      this.pushSnapshot();
      this.sink.event({ type: 'pockets', pockets: this.pockets() });
      this.sink.event({ type: 'case-file' });
      this.setStatus('paused');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
      return;
    }
    if (this.story) {
      // F: a takedown when one is on; else a body by the collar, or let go of the one he has (body drag, 2026-12-20).
      const canTakedown = !this.dragged && !!this.story.prompt?.startsWith('[F] TAKE');
      if (takedown && !this.tending) {
        if (this.dragged) this.letGoOfBody();
        else if (canTakedown) this.story.takedown();
        else this.grabBody();
      }
      this.updateDrag();
      this.story.update(dt);
      this.aiView?.update(dt, this.story.guards, this.player, this.arena.boxes);
      this.highlight.update(dt, this.story.interactables, this.player.position);
      this.separateEnemies();
      if (interact) {
        // The story's things first; else whoever's passing in the street answers with a line (spec 0022).
        if (this.story.prompt) this.story.interact();
        else this.talkToPassersby();
      }
    } else {
      this.highlight.update(dt, [], this.player.position);
      this.updateWaves(dt);
      this.updateEnemies(dt);
    }
    this.updateProjectiles(dt);
    this.physics?.step(dt);
    if (this.room === 'range') this.arena.range.update(dt);
    this.updateDropped(dt);
    this.pushSnapshot();

    if (!this.player.alive) {
      this.setStatus('gameover');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  /** The body within reach to take by the collar: a dead man who lies still or falls, kept on the ground. */
  private bodyInReach(): Enemy | null {
    if (this.dragged || !this.physics || this.player.climbing || this.player.hidden || this.player.rising || this.player.diving !== null) return null;
    const p = this.player.position;
    let best: Enemy | null = null;
    let bestD: number = DRAG.reach;
    for (const e of this.enemies) {
      if (e.alive || !e.keepBody || !e.model.goLimp) continue;
      if (Math.abs(e.position.y - p.y) > 1) continue;
      const d = Math.hypot(e.position.x - p.x, e.position.z - p.z);
      if (d < bestD) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  private dragPrompt(): string | null {
    if (this.dragged) return '[F] LET GO OF HIM';
    const story = this.story?.prompt ?? null;
    if (story?.startsWith('[F]')) return null;
    if (!this.bodyInReach()) return null;
    return story ? `${story}  ·  [F] DRAG HIM` : '[F] DRAG THE BODY';
  }

  private grabBody(): void {
    const e = this.bodyInReach();
    if (!e || !e.limpAgain(this.physics) || !e.ragdoll?.grab()) return;
    this.dragged = e;
    this.player.dragging = true;
    this.player.crouching = false;
    e.ragdoll.collar(this.player.dragAt);
    // Both hands on his collar: the gun goes away, and comes back when he lets go.
    this.drewAfterDrag = !this.unarmed;
    if (!this.unarmed) this.holster();
    this.sounds.play(pick(SFX.bodyFall), 0.25, 0, 0.1, undefined, undefined, 'foley');
  }

  private letGoOfBody(): void {
    const e = this.dragged;
    this.dragged = null;
    this.player.dragging = false;
    if (!e) return;
    e.ragdoll?.letGo();
    this.sounds.play(pick(SFX.bodyFall), 0.35, 0, 0.1, undefined, undefined, 'foley');
    if (this.drewAfterDrag && this.unarmed && !this.disarmed && this.player.alive) {
      this.unarmed = false;
      this.arsenal.current.draw(false);
      this.gunAudio.play(DRAW_SOUND, 0.4, 0.1);
    }
    this.drewAfterDrag = false;
  }

  /** The collar in his hand, a step behind him at the height of his hip: the body comes after him, feet trailing. */
  private updateDrag(): void {
    const e = this.dragged;
    if (!e) return;
    const p = this.player.position;
    // Let go if he must (a ladder, a fall, a hiding place, a fade), or if the body is caught on something and left.
    const far = Math.hypot(e.position.x - p.x, e.position.z - p.z) > DRAG.snap;
    if (!e.ragdoll?.held || this.player.climbing || this.player.hidden || !this.player.alive || far || this.currentStatus !== 'playing') {
      this.letGoOfBody();
      return;
    }
    // The hand stays a step from him on the body's side, so the body trails whichever way he walks (as on a rope).
    let bx = e.position.x - p.x;
    let bz = e.position.z - p.z;
    const d = Math.hypot(bx, bz);
    if (d < 0.05) {
      bx = Math.sin(this.tps.yaw);
      bz = Math.cos(this.tps.yaw);
    } else {
      bx /= d;
      bz /= d;
    }
    e.ragdoll.hold(p.x + bx * DRAG.behind, p.y + DRAG.height, p.z + bz * DRAG.behind);
    e.ragdoll.collar(this.player.dragAt); // his hands go there, and he faces it (player.ts, thomas-model.ts)
  }

  private currentSpread(): number {
    const s = this.arsenal.current.spec.spread;
    const base = THREE.MathUtils.lerp(s.hip, s.aim, this.tps.aimBlend);
    return base + (this.player.moving ? s.movingBonus : 0);
  }

  /** The guns he has, as the same array until that changes. */
  private owned(): WeaponId[] {
    const ids = this.arsenal.ownedIds();
    if (ids.length !== this.ownedIds.length || ids.some((id, i) => id !== this.ownedIds[i])) this.ownedIds = ids;
    return this.ownedIds;
  }

  private pushSnapshot(): void {
    const remaining = this.enemies.filter((e) => e.alive).length + this.spawnQueue.length;
    this.sink.snapshot({
      health: Math.ceil(this.player.health),
      weapon: this.unarmed ? 'fists' : this.arsenal.current.spec.id,
      owned: this.disarmed ? NO_GUNS : this.owned(),
      magazineSize: this.arsenal.current.spec.magazineSize,
      ammo: this.arsenal.current.ammo,
      reloading: this.arsenal.current.reloading,
      reloadSeconds: this.arsenal.current.reloadSeconds,
      score: this.score,
      wave: this.wave,
      enemiesRemaining: remaining,
      spread: Math.round(this.currentSpread() * 1000) / 1000,
      aiming: this.input.aiming,
      mode: this.mode,
      prompt: this.story ? (this.dragPrompt() ?? this.story.prompt ?? (this.indoors || this.atDock ? null : this.pedestrians.talkPrompt(this.player.position))) : null,
      awareness: this.story?.guards.awareness() ?? 'hidden',
      shadow: !!this.story && !this.indoors && !this.story.guards.lit(), // (what the men go by)
      maxHealth: this.player.maxHealth,
      reserve: this.arsenal.current.reserve,
      money: this.inventory.money,
      medkits: this.inventory.medkits,
      syringes: this.inventory.syringes,
      bread: this.inventory.bread,
      tending: this.tending ? { name: HEALS[this.tending.kind].name, seconds: HEALS[this.tending.kind].seconds } : null,
      rocks: this.inventory.rocks,
      slowMotion: {
        available: this.player.progress.has('slow_motion'),
        active: this.slowMo.active,
        energy: Math.round(this.slowMo.energy * 100) / 100,
      },
    });
  }

  // ---------------------------------------------------------------- shooting

  /** Switching (1–4 guns, 5 bare hands, wheel), reloading and the trigger, for the gun in hand (spec 0008). */
  private updateGun(dt: number): void {
    this.peaceSaid = Math.max(0, this.peaceSaid - dt);
    if (this.player.climbing || this.player.rising || this.player.hidden) return; // both hands on the ladder, in a takedown, or shut in a locker
    if (this.tending || this.dragged) {
      // A needle or a dressing in his hands (spec 0046), or a dead man's collar: the gun waits.
      this.input.consumeWeaponSelect();
      this.input.consumeWeaponCycle();
      this.input.consumeReload();
      this.fistHeld = this.input.firing;
      return;
    }
    const firing = this.input.firing;
    const slot = this.input.consumeWeaponSelect();
    const cycle = this.input.consumeWeaponCycle();
    // The slots in wheel order: the four guns, then bare hands. A gun he doesn't have yet (spec 0031) is skipped.
    const has = (i: number) => i === WEAPON_ORDER.length || (!this.disarmed && this.arsenal.owns(WEAPON_ORDER[i]));
    let want: number | null = slot !== null && has(slot) ? slot : null;
    if (want === null && cycle !== 0) {
      const n = WEAPON_ORDER.length + 1;
      let at = this.unarmed ? WEAPON_ORDER.length : WEAPON_ORDER.indexOf(this.arsenal.current.spec.id);
      do at = (((at + Math.sign(cycle)) % n) + n) % n;
      while (!has(at));
      want = at;
    }
    // The Last Call is a peaceful place (spec 0025): no gun, no fists. So is the Riverside's lobby (spec 0026), and his
    // own apartment (spec 0037: nothing to fight there, and its two lamps stay lit), where he says nothing about it.
    if (this.room === 'bar' || this.room === 'hotel' || this.room === 'apartment' || this.room === 'gunsmith') {
      const tried = (want !== null && want !== WEAPON_ORDER.length) || (firing && !this.fistHeld);
      if (tried && this.room !== 'apartment') this.keepThePeace();
      this.fistHeld = firing;
      return;
    }
    if (want === WEAPON_ORDER.length) {
      if (!this.unarmed) this.holster();
    } else if (want !== null) {
      const changed = this.arsenal.select(WEAPON_ORDER[want], firing);
      const drawn = this.unarmed;
      if (drawn) {
        this.unarmed = false;
        if (!changed) this.arsenal.current.draw(firing);
      }
      if (changed || drawn) this.gunAudio.play(DRAW_SOUND, 0.45, 0.1);
    }
    if (this.unarmed) return this.updateFists(dt, firing);
    const gun = this.arsenal.current;
    gun.reloadScale = this.player.progress.reloadMult;
    this.arsenal.update(dt);
    if (this.input.consumeReload()) gun.reload();
    // Getting up off the floor his hands are on it: a pull then goes off the moment they are back on the gun.
    if (!this.player.handsOnGun) {
      if (firing) this.shotWaiting = true;
    } else {
      const pull = firing || this.shotWaiting;
      this.shotWaiting = false;
      if (gun.trigger(pull)) this.fire(gun.spec);
      else if (gun.dry && this.input.consumeDryPull(firing)) this.sounds.play(SFX.empty[0], 0.5); // out of rounds: a click
    }
    if (gun.reloading && !this.wasReloading) this.gunAudio.play([gun.spec.reloadSound], 0.5, 0.02);
    this.wasReloading = gun.reloading;
  }

  /** The Last Call's jukebox plays a song (spec 0025): the machine lights up until it has played through. */
  private playSong(song: string): void {
    this.songOn = true;
    this.songUrl = `audio/music/juke_${song}.ogg`;
    this.arena.bar.setJukebox(true);
    this.sounds.song(this.songUrl, () => this.endSong());
  }

  private endSong(): void {
    this.songOn = false;
    this.songUrl = null;
    this.arena.bar.setJukebox(false);
    this.sounds.stopSong();
  }

  /** Puts the gun away: bare hands. */
  private holster(): void {
    this.unarmed = true;
    this.arsenal.current.holster();
    this.gunAudio.play(DRAW_SOUND, 0.35, 0.1);
  }

  /**
   * Detective mode (spec 0052): held, he looks. Not in a fight, not in the air, not with his hands full; and running,
   * shooting, diving or being shot at puts him out of it until he lets the key go and holds it again.
   */
  private updateLooking(): void {
    const held = this.input.has('detective');
    if (!held) this.lookBroken = false;
    const p = this.player;
    const can = p.alive && p.diving === null && !p.climbing && !p.rising && !this.tending && this.threatAge > 1.5 && this.sinceShot > 1.2
      && this.story?.guards.awareness() !== 'combat';
    if (held && (this.input.firing || this.input.has('sprint') || this.input.has('dive') || this.input.has('jump') || !can)) this.lookBroken = true;
    const on = held && !this.lookBroken;
    if (on && !this.looking) {
      this.lookUses = null; // look again: a pile may be new, a lamp may be out
      this.sounds.play(pick(SFX.whoosh), 0.12);
    }
    this.looking = on;
    p.looking = on;
  }

  /** The marks, the grade and what he has just read. Nothing is looked for while the mode is off and faded out. */
  private updateDetective(dt: number): void {
    const on = this.looking && this.currentStatus === 'playing';
    if (!on && this.detective.strength < 0.02) {
      this.detective.update(dt, false, EMPTY_LOOK);
      this.post.detective = 0;
      return;
    }
    const prog = this.player.progress;
    const uses = (this.lookUses ??= this.findUses()).filter((u) => !u.light?.broken);
    const things = this.story?.interactables ?? [];
    const read = this.detective.update(dt, on, {
      head: this.player.head(tmpB),
      camera: this.camera,
      enemies: this.enemies,
      boxes: this.arena.boxes,
      uses,
      // What he can examine, but not the rock piles (they are marked as things to use).
      clues: things.filter((t) => !uses.some((u) => Math.hypot(u.x - t.x, u.z - t.z) < 0.4)),
      traces: this.story?.traces ?? [],
      level: detectiveLevel(prog.has('read_room'), prog.rank('read_room')),
      rich: (e) => this.lootTable(e) === 'tommy',
    });
    this.post.detective = this.detective.strength;
    for (const t of read) this.traceRead(t);
  }

  private traceRead(t: Trace): void {
    this.sink.event({ type: 'note', text: t.label.toUpperCase() });
    this.addXp(XP.trace);
    this.story?.onTraceRead?.(t);
  }

  /** What he could use from here: the rock piles standing in the scene, and the lamps a bullet can put out. */
  private findUses(): { x: number; y: number; z: number; light?: ShootableLight }[] {
    const out: { x: number; y: number; z: number; light?: ShootableLight }[] = [];
    const at = new THREE.Vector3();
    this.scene.traverseVisible((o) => {
      if (!/rockpile/i.test(o.name)) return;
      o.getWorldPosition(at);
      out.push({ x: at.x, y: at.y, z: at.z });
    });
    for (const l of this.arena.lights.list) {
      if (l.broken) continue;
      l.light.getWorldPosition(at);
      out.push({ x: at.x, y: at.y, z: at.z, light: l });
    }
    return out;
  }

  /** The gun goes spinning out of his hand; he reels, his arm thrown back, and has nothing left to fight with. */
  private disarm(enemy: Enemy, gun: THREE.Object3D, at: THREE.Vector3, dir: THREE.Vector3): void {
    const flying = gun.clone();
    gun.updateWorldMatrix(true, false);
    gun.matrixWorld.decompose(flying.position, flying.quaternion, flying.scale);
    flying.visible = true;
    this.scene.add(flying);
    const side = (Math.random() - 0.5) * 2.4;
    const lying = { object: flying as THREE.Object3D, resting: false, taken: false };
    this.dropped.push({
      object: flying,
      lying,
      velocity: new THREE.Vector3(dir.x * 2.6 - dir.z * side, 3.4, dir.z * 2.6 + dir.x * side),
      spin: new THREE.Vector3(9 + Math.random() * 6, 5 * (Math.random() - 0.5), 7 * (Math.random() - 0.5)),
      floor: enemy.position.y + 0.04,
      life: DROPPED_GUN_SECONDS,
    });
    enemy.disarm();
    enemy.droppedGun = lying;
    this.story?.guards.onDisarmed(enemy);
    enemy.model.flinch?.();
    enemy.model.struck?.(at, dir, HIT_FORCE.disarm);
    enemy.reel(REEL.disarm.seconds, dir.x, dir.z, REEL.disarm.speed);
    this.effects.spark(at);
    this.sounds.playAt(pick(SFX.hitMetal), at.x, at.z, 0.7, 40);
    this.sink.event({ type: 'note', text: 'DISARMED' });
    this.addXp(XP.disarm);
  }

  /** Guns shot out of hands: they fall, bounce once or twice, lie there a while. */
  private updateDropped(dt: number): void {
    for (let i = this.dropped.length - 1; i >= 0; i--) {
      const d = this.dropped[i];
      d.life -= dt;
      if (d.life <= 0 || d.lying.taken) {
        d.lying.taken = true; // gone, for whoever was coming back for it
        this.scene.remove(d.object);
        this.dropped.splice(i, 1);
        continue;
      }
      if (d.velocity.lengthSq() === 0) continue;
      d.velocity.y -= CONFIG.gravity * dt;
      d.object.position.addScaledVector(d.velocity, dt);
      d.object.rotation.x += d.spin.x * dt;
      d.object.rotation.y += d.spin.y * dt;
      d.object.rotation.z += d.spin.z * dt;
      if (d.object.position.y <= d.floor && d.velocity.y < 0) {
        d.object.position.y = d.floor;
        if (d.velocity.y > -1.6) {
          d.velocity.set(0, 0, 0); // at rest, flat on its side
          d.lying.resting = true;
          d.object.rotation.set(0, d.object.rotation.y, Math.PI / 2);
        } else {
          d.velocity.set(d.velocity.x * 0.45, -d.velocity.y * 0.32, d.velocity.z * 0.45);
          d.spin.multiplyScalar(0.5);
          this.sounds.playAt(pick(SFX.hitMetal), d.object.position.x, d.object.position.z, 0.25, 25);
        }
      }
    }
  }

  /** In the Last Call he won't draw or swing (spec 0025); he says so, now and then. */
  private keepThePeace(): void {
    if (this.peaceSaid > 0) return;
    this.peaceSaid = 8;
    const line = this.room === 'hotel' ? 'lobbyNoGun' : this.room === 'gunsmith' ? 'shopNoGun' : 'barNoGun';
    this.sink.event({ type: 'say', speaker: 'THOMAS', text: THOMAS[line], seconds: 3 });
    this.sounds.play(`audio/vo/thomas/${line}.ogg`, 1, 0, 0, 'thomas');
  }

  /** Bare hands (spec 0023): a pull of the trigger throws a right cross; it lands a moment later, on whoever's there. */
  private updateFists(dt: number, firing: boolean): void {
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    // No swinging in a dive or off the floor: a click then is thrown as soon as he is on his feet.
    if (this.player.diving !== null) {
      if (firing && !this.fistHeld) this.punchQueued = true;
      this.fistHeld = firing;
      return;
    }
    if (((firing && !this.fistHeld) || this.punchQueued) && this.punchCooldown <= 0) {
      this.punchQueued = false;
      this.punchCooldown = PUNCH.cooldown;
      this.punchLands = PUNCH.lands;
      this.player.model.attack?.();
      this.sounds.play(pick(SFX.whoosh), 0.25, 0, 0.12);
    }
    this.fistHeld = firing;
    if (this.punchLands >= 0) {
      this.punchLands -= dt;
      if (this.punchLands < 0) this.landPunch();
    }
  }

  private landPunch(): void {
    const p = this.player.position;
    const yaw = this.tps.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let target: Enemy | null = null;
    let best = PUNCH.reach;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.position.x - p.x;
      const dz = e.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < best && (dx * fx + dz * fz) / (d || 1) > 0.5) {
        target = e;
        best = d;
      }
    }
    if (!target) {
      // A passer-by in the way takes it, and the street sees.
      if (this.story && this.pedestrians.punch(p, fx, fz)) {
        this.sounds.playAt(pick(SFX.punch), p.x + fx, p.z + fz, 0.8, 30);
        this.pedestrians.witness(p);
        this.story.guards.hearNoise(p.x, p.z, PUNCH.heard, 'punch', p.y);
      }
      return;
    }
    // Harder on a man who didn't see it coming.
    const unaware = this.story?.guards.find(target)?.unaware ?? false;
    // A hair over a sixth, so six do it exactly (not five and a rounding error).
    const dmg = ((target.stats.health / PUNCH.toDown) * 1.001) * this.player.progress.damageMult * (unaware ? 2 : 1) * (this.inventory.knuckles ? KNUCKLES_MULT : 1);
    const at = target.position;
    this.sounds.playAt(pick(SFX.punch), at.x, at.z, 0.9, 30);
    target.model.flinch?.();
    // Knocked back a step.
    at.x += fx * 0.35;
    at.z += fz * 0.35;
    // A right cross to the jaw: his head goes with it.
    const killed = target.hit(dmg, { point: new THREE.Vector3(at.x - fx * 0.2, target.position.y + 1.6, at.z - fz * 0.2), dir: new THREE.Vector3(fx, 0, fz), force: HIT_FORCE.punch });
    if (killed) {
      target.drop(this.physics, { point: new THREE.Vector3(at.x, 1.5, at.z), dir: new THREE.Vector3(fx, 0, fz), impulse: KILL_IMPULSE.punch });
      this.score += target.stats.score;
      this.addXp(this.killXp(target, false));
    }
    if (this.story) {
      this.story.onEnemyHit(target, killed);
      this.story.guards.hearNoise(at.x, at.z, PUNCH.heard, 'punch', at.y);
      this.pedestrians.witness(at);
    } else if (killed) {
      setTimeout(() => this.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.7), 600);
    }
    this.sink.event({ type: 'hit', kill: killed, crit: false });
  }

  /**
   * His eyes get used to the dark (2026-12-18): in a dark room or out of every lamp's light the shadows open up, slowly
   * (a couple of seconds), and close again fast in the light. Only the picture: the guards see what they saw before.
   */
  private updateDarkEyes(dt: number): void {
    this.darkCheck -= dt;
    if (this.darkCheck <= 0) {
      this.darkCheck = 0.2;
      const p = this.player.position;
      const lux = this.arena.lightAt(p.x, p.y + 1.2, p.z);
      this.darkTarget =
        lux === null ? (this.mode === 'story' && !this.arena.lights.litAt(p.x, p.z, p.y) ? DARK_EYES.street : 0) : THREE.MathUtils.smoothstep(DARK_EYES.bright - lux, 0, DARK_EYES.bright - DARK_EYES.dark);
    }
    const rate = this.darkTarget > this.post.adapt ? DARK_EYES.adapt : DARK_EYES.recover;
    this.post.adapt = THREE.MathUtils.damp(this.post.adapt, this.darkTarget, rate, dt);
    this.post.blueHour = this.arena.blueHour;
    // The exposure alone can't lift a black that is really black: a faint cold fill comes up with it.
    this.darkFill.intensity = this.post.adapt * DARK_EYES.fill;
  }

  /** The low light his eyes find in the dark (made with the scene and never hidden: a change in lights recompiles). */
  private readonly darkFill = new THREE.HemisphereLight(0x9aa6c0, 0x5a6070, 0);

  private darkCheck = 0;
  private darkTarget = 0;

  /** Thomas throws rocks (hold G to aim, let go), and runs (heard close by): the Eye's men come to look (spec 0023). */
  private updateNoise(dt: number): void {
    const p = this.player.position;
    this.updateRock(dt);
    this.stepNoise -= dt;
    if (this.story && this.player.running && !this.player.crouching && this.stepNoise <= 0) {
      this.stepNoise = 0.6;
      this.story.guards.hearNoise(p.x, p.z, STEPS_HEARD * this.carries(p), 'steps', p.y);
    }
    const landed = this.player.consumeLanding();
    if (landed && this.story) this.story.guards.hearNoise(p.x, p.z, LANDING_HEARD[landed] * this.carries(p), 'steps', p.y);
  }

  /**
   * G held, with a rock in his pocket: the arc it would fly from his hand to where the camera looks, and a ring where
   * it lands. G let go: it flies that arc, and where it lands it clatters and the men near it go to look.
   */
  private updateRock(dt: number): void {
    const landed = this.rockThrow.update(dt);
    if (landed) this.rockLands(landed.x, landed.y, landed.z, landed.wall);
    const can = !!this.story && !this.tending && !this.dragged && this.inventory.rocks > 0 && !this.player.rising && !this.player.climbing && this.player.health > 0 && !this.rockThrow.flying;
    const held = can && this.input.has('throw');
    if (held) {
      const p = this.player.position;
      const dir = this.camera.getWorldDirection(this.rockDir);
      const yaw = Math.atan2(-dir.x, -dir.z);
      const pitch = Math.asin(Math.max(-1, Math.min(1, dir.y))) + ROCK.lift;
      // From his right hand, a little above the shoulder.
      const rx = Math.cos(yaw) * 0.25;
      const rz = -Math.sin(yaw) * 0.25;
      const floor = this.indoors ? () => p.y : (x: number, z: number) => streetFloorY(x, z);
      this.rockThrow.aim(p.x + rx, p.y + 1.6, p.z + rz, yaw, pitch, this.arena.boxes, floor);
      this.player.face(yaw);
    } else if (this.rockAiming) {
      // Let go (or he can't any more: then it's put away, not thrown).
      const thrown = this.rockThrow.stopAim(can);
      if (thrown) {
        this.inventory.rocks--;
        this.player.model.attack?.();
        this.sounds.play(pick(SFX.whoosh), 0.18, 0, 0.1, undefined, undefined, 'foley');
        this.pushSnapshot();
      }
    }
    this.rockAiming = held;
  }

  /** How far his feet are heard: further on iron (a fire escape, a car's roof) and on a roof's gravel, less in the rain. */
  private carries(p: THREE.Vector3): number {
    return this.underfoot(p) * (this.indoors ? 1 : 1 - RAIN_HIDES * this.rainLevel);
  }

  private underfoot(p: THREE.Vector3): number {
    if (p.y < 0.3) return 1;
    for (const b of this.arena.boxes) {
      if (b.surface === 'metal' && Math.abs(b.maxY - p.y) < 0.2 && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ) return IRON_RINGS;
    }
    return p.y > ROOFS_FROM ? GRAVEL_CRUNCHES : 1;
  }

  private readonly rockDir = new THREE.Vector3();

  /** The rock hits the ground or a wall: a clatter, and the Eye's men within earshot come to see what it was. */
  private rockLands(x: number, y: number, z: number, wall: boolean): void {
    this.sounds.playAt(pick(SFX.rock), x, z, wall ? 0.9 : 0.75, 30, 0.08);
    this.story?.guards.hearNoise(x, z, ROCK.heard, 'rock', y);
  }

  /** One shot: a bullet, or the shotgun's pellets, each spread inside the current cone. */
  /**
   * A bullet in a lamp (spec 0025): the glass bursts, the light dies, and the dark is his. The pop is heard close by
   * (a guard comes to look), like a punch.
   */
  private shootLight(l: ShootableLight, at: THREE.Vector3): void {
    this.effects.spark(at, 0xfff0c0);
    if (!this.arena.lights.shoot(l)) return;
    this.effects.impact(at, tmpHole.set(0, -0.4, 0), 'glass', 1.5);
    this.sounds.playAt(pick(SFX.glass), at.x, at.z, 0.7, 40);
    // Indoors, only a man close by or with a line to the glass hears it (spec 0041 E3); on the street, all within reach.
    this.story?.guards.hearNoise(at.x, at.z, LAMP_HEARD, 'punch', at.y);
    this.story?.onLightOut();
  }

  private fire(spec: WeaponSpec): void {
    this.sinceShot = 0;
    const spread = this.currentSpread();
    const forward = this.tps.getForward(tmpD);
    tmpRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    tmpUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);

    const solid = this.arena.activeColliders;
    const targets: THREE.Object3D[] = [...this.looseMeshes];
    for (const e of this.enemies) if (e.alive) targets.push(...e.model.hitMeshes);
    const muzzle = this.player.muzzle.getWorldPosition(tmpB);
    const camPos = this.camera.position;
    const prog = this.player.progress;
    let crits = 0;
    const damage = new Map<Enemy, number>();
    /** Who took one in the head, and the way the shot was going when it hit each man. */
    const heads = new Set<Enemy>();
    const shoved = new Map<Enemy, { x: number; z: number; dir: THREE.Vector3; point: THREE.Vector3 }>();
    const silenced = spec.id === 'silenced';
    this.story?.onShot(silenced);
    if (!silenced) this.pedestrians.witness(this.player.position);
    this.arena.dogs.hear(this.player.position.x, this.player.position.z, silenced);
    const impulse = CONFIG.physics.bulletImpulse / Math.sqrt(spec.pellets);

    for (let i = 0; i < spec.pellets; i++) {
      // Even spread over a disc of radius `spread` (radians) around the crosshair.
      const r = spread * Math.sqrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      const dir = tmpA
        .copy(forward)
        .addScaledVector(tmpRight, Math.cos(a) * r)
        .addScaledVector(tmpUp, Math.sin(a) * r)
        .normalize();

      // 1) Screen-centre ray → aim point. Ignore anything between camera and the player.
      const aimHit = this.shots.cast(camPos, dir, camPos.distanceTo(this.player.position) * 0.9, spec.range, solid, targets);
      const aimPoint = aimHit ? aimHit.point.clone() : camPos.clone().addScaledVector(dir, spec.range);

      // 2) Muzzle → aim point; first thing on that path takes the hit.
      const shotDir = tmpC.subVectors(aimPoint, muzzle);
      const shotLen = shotDir.length();
      shotDir.normalize();
      const hit = this.shots.cast(muzzle, shotDir, 0, shotLen + 0.05, solid, targets);
      const end = hit ? hit.point : aimPoint;
      this.effects.tracer(muzzle, end);

      const enemy = hit?.object.userData['enemy'] as Enemy | undefined;
      if (enemy) {
        // Marksmanship adds damage; Luck the odds of a critical (x1.5, as VESPER's).
        const crit = Math.random() < prog.critChance;
        // In the head: the shot that ends it (a pellet counts for less: nine of them would be absurd).
        const head = hit?.object.userData['head'] === true;
        if (head) heads.add(enemy);
        if (crit || head) crits++;
        const headMult = head ? (spec.pellets > 1 ? HEADSHOT.pellet : HEADSHOT.bullet) : 1;
        const dmg = spec.damage * prog.damageMult * (crit ? 1.5 : 1) * headMult * (this.story?.damageScale(enemy, silenced) ?? 1);
        damage.set(enemy, (damage.get(enemy) ?? 0) + dmg);
        shoved.set(enemy, { x: shotDir.x, z: shotDir.z, dir: shotDir.clone(), point: end.clone() });
        this.bleed(end, shotDir, head ? 1.25 : spec.pellets > 1 ? 0.35 : crit ? 1 : 0.75);
        if (i === 0) this.sounds.playAt(pick(SFX.flesh), end.x, end.z, 0.55, 40);
      } else if (hit?.object.userData['light']) {
        this.shootLight(hit.object.userData['light'] as ShootableLight, end);
      } else if (hit?.object.userData['rangeTarget']) {
        const scored = this.arena.range.mark(hit.object, end);
        if (scored && i === 0) {
          this.sounds.playAt(pick(scored.kind === 'paper' ? SFX.hitWood : SFX.hitMetal), end.x, end.z, 0.5, 40);
          const what = scored.kind === 'paper' ? (scored.ring ? `RING ${scored.ring}` : 'ON THE PAPER') : scored.kind === 'can' ? 'CAN DOWN' : 'THE GONG';
          this.sink.event({ type: 'note', text: `${what} · ${Math.round(scored.metres)} M` });
        }
      } else if (hit) {
        const prop = hit.object.userData['prop'] as THREE.Object3D | undefined;
        if (prop) this.physics?.shove(prop, end, shotDir, impulse);
        // An invisible wall (a map's edge) gives nothing away: no spark, no ricochet.
        const seen = wallToBleedOn(hit.object);
        const surface = this.surfaceOf(hit, prop);
        if (seen) this.effects.impact(end, faceOf(hit, shotDir), surface, spec.pellets > 1 ? 0.4 : 1);
        // A hole that stays, only in what is drawn there (the street, a floor, a parked car): not in a hit box round a
        // wall, where it could hang in the air (spec 0056 M6), nor in what may drive off.
        if (seen && !prop && hit.face && (hit.exact || (hit.object.visible && !hit.object.userData['surface']))) this.effects.bulletHole(end, tmpHole.copy(hit.face.normal).transformDirection(hit.object.matrixWorld));
        // What the bullet hit: wood, metal, or brick and asphalt. One sound per shot, not per pellet.
        if (i === 0 && seen) {
          const set = surface === 'wood' ? SFX.hitWood : surface === 'metal' ? SFX.hitMetal : SFX.impact;
          this.sounds.playAt(pick(set), end.x, end.z, 0.4, 40);
        }
      }
    }

    this.effects.muzzleFlash(muzzle, spec.flash, forward, spec.id === 'thompson', this.player.muzzle);
    this.tps.kick(spec.kick);
    this.player.model.recoil?.(spec.id);
    this.gunAudio.play(spec.sounds, spec.volume);
    this.effects.eject(spec.id === 'shotgun');

    // Pellets add up: one hit marker per shot.
    let kill = false;
    for (const [enemy, dmg] of damage) {
      const struck = shoved.get(enemy);
      const force = spec.pellets > 1 ? HIT_FORCE.shotgun : HIT_FORCE.bullet;
      const killed = enemy.hit(dmg, struck && { point: struck.point, dir: struck.dir, force });
      if (!killed) {
        // He's knocked off his aim and gives ground: longer for a load of buckshot or one in the head.
        const way = shoved.get(enemy);
        const r = spec.pellets > 1 ? REEL.shotgun : heads.has(enemy) ? REEL.head : REEL.bullet;
        if (way) enemy.reel(r.seconds, way.x, way.z, r.speed);
        // The disarm shot (spec 0051; the user, 2026-12-19): a hit that leaves him standing may take his gun too.
        const gun = enemy.model.gun;
        if (way && gun?.visible && !enemy.disarmed && enemy.kind === 'gunner' && prog.has('disarm') && Math.random() < prog.disarmChance) {
          this.disarm(enemy, gun, gun.getWorldPosition(new THREE.Vector3()), way.dir);
        }
      }
      if (killed) {
        kill = true;
        const by = shoved.get(enemy);
        enemy.drop(this.physics, by && { point: by.point, dir: by.dir, impulse: spec.pellets > 1 ? KILL_IMPULSE.shotgun : heads.has(enemy) ? KILL_IMPULSE.head : KILL_IMPULSE.bullet });
        this.score += enemy.stats.score;
        this.addXp(this.killXp(enemy, false));
        const at = enemy.position.clone();
        setTimeout(() => this.effects.bloodPool(enemy.ragdoll ? enemy.position.clone() : at), enemy.ragdoll ? 1500 : 700); // he's on the street by then
        if (this.story) this.pedestrians.witness(at); // a man shot dead, in front of people
      }
      if (this.story) {
        this.story.onEnemyHit(enemy, killed);
      } else {
        // The arena's thugs: VESPER's shared pain and death takes.
        const at = enemy.position;
        this.sounds.playAt(pick(killed ? SFX.death : SFX.pain), at.x, at.z, 0.85, 45);
        if (killed) setTimeout(() => this.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.7), 600);
      }
    }
    if (damage.size) this.sink.event({ type: 'hit', kill, crit: crits > 0 });
  }

  // ---------------------------------------------------------------- waves & AI

  private updateWaves(dt: number): void {
    if (this.spawnQueue.length) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const kind = this.spawnQueue.shift() as EnemyKind;
        const p = pickSpawnPoint(this.player.position, this.arena.spawnPoints);
        const enemy = new Enemy(kind, this.scene, p.x, p.z, this.thugs.pick(kind));
        enemy.character = this.physics?.addCharacter(enemy.stats.radius, enemy.stats.height, p.x, 0, p.z) ?? null;
        this.enemies.push(enemy);
        this.spawnTimer = 0.45;
      }
      return;
    }
    if (this.enemies.some((e) => e.alive)) return;
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.wave++;
      this.spawnQueue = composeWave(this.wave);
      this.spawnTimer = 0;
      this.waveTimer = CONFIG.waves.interWaveDelay;
      this.sink.event({ type: 'wave-start', wave: this.wave });
    }
  }

  private updateEnemies(dt: number): void {
    const player = this.player;
    const pr = CONFIG.player.radius;
    const chest = player.chest(new THREE.Vector3());

    for (const e of this.enemies) {
      if (!e.alive) {
        e.updateVisuals(dt, 0);
        continue;
      }
      const toX = player.position.x - e.position.x;
      const toZ = player.position.z - e.position.z;
      const dist = Math.hypot(toX, toZ) || 0.0001;
      const nx = toX / dist;
      const nz = toZ / dist;

      let mx = nx;
      let mz = nz;
      if (e.kind === 'gunner' && !e.disarmed) {
        const pref = CONFIG.enemies.gunner.preferredRange;
        e.strafeTimer -= dt;
        if (e.strafeTimer <= 0) {
          e.strafeSign = Math.random() < 0.5 ? 1 : -1;
          e.strafeTimer = 1.5 + Math.random() * 1.5;
        }
        if (dist < pref - 3) {
          mx = -nx;
          mz = -nz;
        } else if (dist < pref + 2) {
          mx = -nz * e.strafeSign;
          mz = nx * e.strafeSign;
        }
      }
      if (e.detourTimer > 0) {
        e.detourTimer -= dt;
        // Blend forward with a perpendicular to slide around cover.
        const px = -mz * e.detourSign;
        const pz = mx * e.detourSign;
        mx = mx * 0.3 + px;
        mz = mz * 0.3 + pz;
        const l = Math.hypot(mx, mz);
        mx /= l;
        mz /= l;
      }

      const reach = e.kind === 'grunt' || e.disarmed ? CONFIG.enemies.grunt.meleeRange + pr - 0.2 : 0;
      const wantsMove = CONFIG.enemies.movementEnabled && dist > reach;
      // Reeling from a bullet (Enemy.reel): he goes where it shoved him instead.
      const shove = e.stagger > 0 ? Math.hypot(e.push.x, e.push.z) : 0;
      if (e.stagger > 0) {
        mx = shove > 0.05 ? e.push.x / shove : 0;
        mz = shove > 0.05 ? e.push.z / shove : 0;
      }
      const step = e.stagger > 0 ? shove * dt : wantsMove ? e.stats.speed * dt : 0;
      const before = { x: e.position.x, z: e.position.z };
      const pos = { x: e.position.x + mx * step, z: e.position.z + mz * step };
      if (e.character) {
        // Rapier: slide along cover, step kerbs, push loose props; a small downward move keeps feet on the ground.
        const res = e.character.move({ x: mx * step, y: -0.05, z: mz * step });
        pos.x = res.x;
        pos.z = res.z;
        e.position.y = res.y;
      } else {
        resolveAgainstWorld(pos, e.stats.radius, this.arena.boxes, CONFIG.arenaHalfSize);
      }
      e.position.x = pos.x;
      e.position.z = pos.z;

      const moved = Math.hypot(pos.x - before.x, pos.z - before.z);
      if (step > 0 && moved < step * 0.35) {
        e.stuckTime += dt;
        if (e.stuckTime > 0.3) {
          e.detourTimer = 1.2;
          e.stuckTime = 0;
          if (Math.random() < 0.3) e.detourSign = e.detourSign === 1 ? -1 : 1;
        }
      } else {
        e.stuckTime = 0;
      }
      e.stride += moved * 1.8;
      e.facing = Math.atan2(-nx, -nz);
      e.model.setAiming?.(e.kind === 'gunner' && !e.disarmed);

      e.attackCooldown -= dt;
      const canAttack = CONFIG.enemies.attacksEnabled;
      if (canAttack && (e.kind === 'grunt' || e.disarmed)) {
        const g = CONFIG.enemies.grunt;
        if (dist < g.meleeRange + pr && Math.abs(player.position.y - e.position.y) < 1.5 && e.attackCooldown <= 0) {
          e.attackCooldown = g.meleeCooldown;
          e.attack();
          this.damagePlayer(g.meleeDamage);
        }
      } else if (canAttack && e.kind === 'gunner' && e.attackCooldown <= 0 && dist < 40) {
        const eye = tmpA.set(e.position.x, e.position.y + 1.45, e.position.z);
        if (hasLineOfSight(eye, chest, this.arena.boxes)) {
          e.attackCooldown = CONFIG.enemies.gunner.fireCooldown;
          e.attack();
          // From the gun's muzzle when the model has one (and it is clear of cover), else from the eyes.
          const from = e.model.muzzle ? e.model.muzzle.getWorldPosition(tmpB) : eye;
          this.arena.dogs.hear(e.position.x, e.position.z, false);
          this.spawnProjectile(from === eye || hasLineOfSight(from, chest, this.arena.boxes) ? from : eye, chest);
        } else {
          e.attackCooldown = 0.3;
        }
      }
      e.updateVisuals(dt, dt > 0 ? moved / dt : 0);
    }

    this.separateEnemies();
    this.enemies = this.enemies.filter((e) => {
      if (!e.finished) return true;
      e.dispose(this.scene);
      return false;
    });
  }

  /** Box-collision fallback only: with physics the capsules already keep characters apart. */
  private separateEnemies(): void {
    if (this.physics) {
      for (const e of this.enemies) if (e.alive) e.model.root.position.copy(e.position);
      return;
    }
    const alive = this.enemies.filter((e) => e.alive);
    const minD = CONFIG.enemies.separation;
    const pr = CONFIG.player.radius;
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.0001 && d < minD) {
          const push = (minD - d) / 2;
          a.position.x -= (dx / d) * push;
          a.position.z -= (dz / d) * push;
          b.position.x += (dx / d) * push;
          b.position.z += (dz / d) * push;
        }
      }
      // Don't overlap the player either.
      const dx = a.position.x - this.player.position.x;
      const dz = a.position.z - this.player.position.z;
      const d = Math.hypot(dx, dz);
      const min = a.stats.radius + pr;
      if (d > 0.0001 && d < min && this.player.position.y < 1) {
        a.position.x += (dx / d) * (min - d);
        a.position.z += (dz / d) * (min - d);
      }
    }
    // Separation may push enemies into cover: resolve again and sync visuals.
    for (const e of alive) {
      const pos = { x: e.position.x, z: e.position.z };
      resolveAgainstWorld(pos, e.stats.radius, this.arena.boxes, CONFIG.arenaHalfSize);
      e.position.x = pos.x;
      e.position.z = pos.z;
      e.model.root.position.copy(e.position);
    }
  }

  private spawnProjectile(from: THREE.Vector3, to: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.projectileGeo, this.projectileMat);
    mesh.position.copy(from);
    const velocity = new THREE.Vector3().subVectors(to, from).normalize().multiplyScalar(CONFIG.enemies.projectile.speed);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, velocity, life: CONFIG.enemies.projectile.lifetime });
  }

  private updateProjectiles(dt: number): void {
    const P = CONFIG.enemies.projectile;
    const pp = this.player.position;
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= dt;
      this.tmpPrev.copy(p.mesh.position);
      p.mesh.position.addScaledVector(p.velocity, dt);
      const pos = p.mesh.position;

      // Hit test against the player's vertical capsule.
      const cy = THREE.MathUtils.clamp(pos.y, pp.y + 0.3, pp.y + 1.5);
      const hitPlayer = Math.hypot(pos.x - pp.x, pos.y - cy, pos.z - pp.z) < P.radius + CONFIG.player.radius;
      const hitWorld =
        pos.y <= 0 ||
        this.arena.boxes.some((b) => pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ && pos.y < b.maxY) ||
        segmentBlocked(this.tmpPrev, pos, this.arena.boxes); // a thin wall it would have passed over in one frame

      if (hitPlayer) this.damagePlayer(P.damage);
      if (hitPlayer || hitWorld || p.life <= 0) {
        if (hitWorld) this.effects.spark(pos, 0xff5cf2);
        this.scene.remove(p.mesh);
        return false;
      }
      return true;
    });
  }

  private async loadModel(url: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null> {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(this.renderer);
    try {
      const gltf = await new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).loadAsync(url);
      // The story's figures (Hart, the diner's people) shaded as everyone is (spec 0056 C1–C4); the diner's stay dry.
      dressCharacter(gltf.scene, /_diner\.glb$/.test(url) ? DRY : undefined);
      return { scene: gltf.scene, animations: gltf.animations };
    } catch {
      return null;
    } finally {
      draco.dispose();
      ktx2.dispose();
    }
  }

  /**
   * Where a guard's shot went (spec 0044): into Thomas, or past him into the first thing behind. The street answers a
   * miss (a spark, the bullet's sound on what it hit), and one that passes close by his head is heard going by.
   */
  private incoming(from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void {
    this.threat.copy(from);
    this.threatAge = 0;
    if (hit) {
      this.effects.tracer(from, to, 0xffe2a0);
      return;
    }
    const dir = tmpC.subVectors(to, from).normalize();
    const wall = this.shots.cast(from, dir, 0, MISS_RANGE, this.arena.activeColliders);
    const end = wall ? wall.point : tmpA.copy(from).addScaledVector(dir, MISS_RANGE);
    this.effects.tracer(from, end, 0xffe2a0);
    if (wall && wallToBleedOn(wall.object)) {
      this.effects.impact(end, faceOf(wall, dir), this.surfaceOf(wall));
      this.sounds.playAt(pick(Math.random() < 0.3 ? SFX.hitMetal : SFX.impact), end.x, end.z, 0.35, 30);
    }
    // How close it came to his ear (the camera's, near enough), if it got that far.
    const cam = this.camera.position;
    const along = tmpD.subVectors(cam, from).dot(dir);
    if (along < 0 || along > from.distanceTo(end)) return;
    const off = tmpD.copy(from).addScaledVector(dir, along).sub(cam);
    const near = off.length();
    if (near > WHIZZ_WITHIN) return;
    tmpRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.sounds.whizz(THREE.MathUtils.clamp(off.dot(tmpRight) / WHIZZ_WITHIN, -1, 1), 0.5 * (1 - near / (WHIZZ_WITHIN * 1.6)));
  }

  /** What a bullet struck, for what flies off it and how it sounds: only that. */
  private surfaceOf(hit: THREE.Intersection, prop?: THREE.Object3D): Surface {
    if (prop) return this.propKinds.get(prop) === 'crate' ? 'wood' : 'metal';
    const made = hit.object.userData['surface'] as Surface | undefined;
    const flat = Math.abs(faceOf(hit, tmpD).y) > 0.6;
    if (made && !(made === 'brick' && flat)) return made;
    if (this.indoors) return flat ? 'wood' : 'plaster';
    return flat ? 'stone' : 'brick';
  }

  /**
   * Which way the hurt came from, for the HUD: radians clockwise from straight ahead of the camera. The last shot fired
   * at him if that was a moment ago, else the nearest man standing (a knife, a sap).
   */
  private threatBearing(): number | undefined {
    let src: THREE.Vector3 | null = this.threatAge < 0.25 ? this.threat : null;
    if (!src) {
      let best = 36;
      for (const e of this.enemies) {
        const d = e.alive ? e.position.distanceToSquared(this.player.position) : best;
        if (d < best) {
          best = d;
          src = e.position;
        }
      }
    }
    if (!src) return undefined;
    const f = this.tps.getForward(tmpD);
    const dx = src.x - this.player.position.x;
    const dz = src.z - this.player.position.z;
    // The camera's right on the ground is (-f.z, f.x).
    return Math.atan2(dx * -f.z + dz * f.x, dx * f.x + dz * f.z);
  }

  private damagePlayer(amount: number): void {
    if (!this.player.alive) return;
    this.player.damage(amount);
    this.tps.kick(0.6); // the hit jolts his aim
    this.sink.event({ type: 'damaged', amount, bearing: this.threatBearing() });
    // Thomas's own voice: a grunt when hit (not on every pellet), and his last breath.
    if (!this.player.alive) {
      this.sounds.play(SFX.thomasDeath[0], EFFORT_LEVEL.death, 0, 0, 'thomas-body', undefined, 'sfx');
    } else if (this.painCooldown <= 0) {
      this.painCooldown = 0.7;
      this.sounds.play(pick(SFX.thomasPain), EFFORT_LEVEL.pain, 0, 0.04, 'thomas-body', undefined, 'sfx');
    }
  }
}

/** The way the struck face looks (world), or back along the shot where there is none. A shared vector: use it at once. */
function faceOf(hit: THREE.Intersection, shot: THREE.Vector3): THREE.Vector3 {
  return hit.face ? tmpFace.copy(hit.face.normal).transformDirection(hit.object.matrixWorld) : tmpFace.copy(shot).negate();
}

/** What the renderer runs on (WEBGL_debug_renderer_info), or null if the browser won't say. */
function gpuOf(renderer: THREE.WebGLRenderer): string | null {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof name === 'string' && name ? name : null;
  } catch {
    return null;
  }
}
