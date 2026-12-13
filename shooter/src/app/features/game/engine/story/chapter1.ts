import * as THREE from 'three';
import type { Aabb } from '../collision';
import type { Effects } from '../effects';
import type { Enemy } from '../enemy';
import type { CaseNote, ChapterResults, ClueView, GameEvent, RoomView } from '../game-events';
import { END, MACHINE_PARTS, YARD_X } from '../map/layout';
import { type Conversation, Talk, type TalkLine, type TalkView } from '../dialogue';
import { type LootItem, type LootTable, type LootView, lootView, rollLoot } from '../loot';
import { OFFICE_SPOTS } from '../map/office';
import { FIRE_ESCAPE, type RoomId, type Spot } from '../map/rooms';
import { TUNNEL_GUARDS, TUNNEL_SPOTS, YARD_HATCH } from '../map/rooms/tunnel';
import { BACKROOM_GUARDS, BACKROOM_SPOTS } from '../map/rooms/backroom';
import { BAR_SPOTS } from '../map/rooms/bar';
import { FLAT_SPOTS } from '../map/rooms/flat';
import { PED_SPOTS, streetVoice } from '../map/pedestrians';
import { STORY_SPOTS } from '../map/story-dressing';
import type { Physics } from '../physics';
import type { Player } from '../player';
import { SoundBank, voiceSlug } from '../sound-bank';
import type { ThugLibrary } from '../thug-model';
import { XP } from '../progression';
import { pick, SFX } from '../sfx';
import { Guard, GuardHost, GuardSpec, GuardSystem } from './guards';
import { spokenChoice, THOMAS, THOMAS_READS, thomasSays } from './thomas-lines';

type ThomasLine = keyof typeof THOMAS;
const THOMAS_VO = (key: string) => `audio/vo/thomas/${key}.ogg`;

/**
 * Chapter 1, "Rain on Delancey Street" (spec 0011), after VESPER's map 1 (docs/story/LEVELS.md): Hart's office and
 * his last message, the Eye's lookouts on the street, the voices behind the alley door, Delancey Freight with its one
 * warning, the matchbook "305", the manifest of twelve crates, the black car, and the river road to Dock Seven.
 * Every line and clue text is VESPER's own.
 */
export interface StoryHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly player: Player;
  readonly boxes: readonly Aabb[];
  readonly thugs: ThugLibrary;
  readonly effects: Effects;
  readonly sounds: SoundBank;
  readonly carModels: Promise<THREE.Object3D | null>;
  physics(): Physics | null;
  emit(e: GameEvent): void;
  /** Shows a clue and/or a painted room over the street (status 'reading'); both null to go back to the street. */
  show(clue: ClueView | null, room: RoomView | null): void;
  damagePlayer(amount: number): void;
  heal(amount: number): void;
  addEnemy(e: Enemy): void;
  removeEnemy(e: Enemy): void;
  /** XP for something done (spec 0013). */
  addXp(amount: number): void;
  /** What a man down is worth; a takedown adds its bonus. */
  killXp(enemy: Enemy, takedown: boolean): number;
  /** Thomas's Charisma: some talks need it. */
  charisma(): number;
  finish(results: ChapterResults): void;
  /** Through a door: into one of the rooms (spec 0015, spec 0025), or back out to the street by the way he came. */
  enterRoom(room: RoomId, at?: Spot): void;
  leaveRoom(): void;
  /** The back room's card-table cash is in his pocket: off the table. */
  takeBackroomCash(): void;
  /** A conversation (spec 0017) over the paused street (status 'reading'), or null when it is over. */
  showTalk(view: TalkView | null): void;
  /** Looting (spec 0016): a searched body's pockets over the paused street (status 'reading'), or null to put them away. */
  showLoot(view: LootView | null): void;
  /** What kind of man he was, for what he carries. */
  lootTable(enemy: Enemy): LootTable;
  /** Thomas's Luck: more cash on the dead. */
  luck(): number;
  /** Puts a taken item in Thomas's pockets (cash, rounds, a medkit). */
  pocket(item: LootItem): void;
  /** Someone of the street's people (spec 0020) at their spot, at ease: 'vagrant'. */
  personHere(name: string): boolean;
  /** Dollars in his pockets, and spending them. */
  cash(): number;
  spend(dollars: number): void;
  /** Morelli's counter (spec 0023). */
  openShop(): void;
  /** Is (x, z) in a working lamp's light (spec 0025)? */
  litAt(x: number, z: number): boolean;
}

/** The jukebox's five songs (STORYLINE's, all the city's own). */
const JUKEBOX = ['Eleven Forty-Seven', 'Delancey Street Shuffle', 'Last Train to Eastfield', 'Neon and Rain', 'One More Before the Tone'];

type AddInteractable = (id: string, at: { x: number; z: number }, radius: number, prompt: () => string | null, use: () => void) => void;
type AddSight = (id: string, spot: { x: number; z: number }, radius: number, label: string) => void;

interface Interactable {
  id: string;
  x: number;
  z: number;
  radius: number;
  /** What [E] does here now, or null when nothing. */
  prompt(): string | null;
  use(): void;
}

const VO = 'audio/vo/';
/** Where the man in the doorway sits (spec 0020): the prompt is a step out from the wall. */
const VAGRANT_SPOT = ((s) => ({ x: s.x, z: s.z - 0.9 }))(PED_SPOTS.find((s) => s.name === 'vagrant') ?? { x: -33.5, z: 10.6 });
const GUNSHOTS = SFX.gunshot;
const TOMMY = SFX.tommy;
const PUNCHES = SFX.punch;
const THUDS = SFX.thud;
const DOORS = SFX.door;

/** The clues that go on the case notes (the chapter's "clues found"). */
const CLUES: Record<string, ClueView> = {
  message: {
    title: "HART'S ANSWERING MACHINE",
    picture: 'clues/hart_message.webp',
    text: 'THE LANDLORD, ABOUT THE RENT. A CLIENT WHO BREATHES AND HANGS UP. THEN HART, THREE NIGHTS AGO, RAIN BEHIND HIM: "TOM. THE GIRL FROM THE RIVERSIDE, I THINK SHE\'S IN REAL TROUBLE. I\'M GOING TO TAKE A LOOK. DON\'T WAIT UP." END OF MESSAGES.',
    isClue: true,
  },
  map: {
    title: "HART'S CITY MAP",
    picture: 'clues/city_map.webp',
    text: "HART'S MAP OF THE CITY. HE PINS UP EVERY PLACE A CASE TAKES HIM. ONLY TWO PINS LEFT, AND BOTH ARE NEW: THE RIVERSIDE, UP THE STREET, AND THE DOCKS.",
    isClue: true,
  },
  poster: {
    title: 'WANTED POSTER',
    picture: 'clues/wanted_poster.webp',
    text: 'WANTED: "THE EYE". REWARD $500. SOMEBODY HAS PAINTED A RED EYE OVER THE FACE.',
    isClue: true,
  },
  board: {
    title: 'THE CORK BOARD',
    picture: null,
    text: 'A MAP OF THE DOCKS, PINNED UP AND DRAWN OVER. TEN PIERS. DOCK SEVEN CIRCLED IN RED, AND NEXT TO IT IN PENCIL: "MIDNIGHT".',
    isClue: true,
  },
  alley: {
    title: 'THE ALLEY DOOR',
    picture: 'clues/alley_door.webp',
    text: 'MUFFLED VOICES BEHIND THE DOOR: "...THE EYE WANTS IT MOVED BY MORNING. DOCK SEVEN." FOOTSTEPS. THEN NOTHING.',
    isClue: true,
  },
  matchbook: {
    title: 'A MATCHBOOK',
    picture: 'clues/matchbook.webp',
    text: 'A MATCHBOOK FROM THE RIVERSIDE HOTEL, FROM HIS COAT POCKET. "305" IS WRITTEN INSIDE, IN HART\'S HANDWRITING. WHAT IS IT DOING ON ONE OF THE EYE\'S MEN?',
    isClue: true,
  },
  manifest: {
    title: 'THE MANIFEST',
    picture: 'clues/manifest.webp',
    text: 'THE CRATES ARE STENCILLED "MACHINE PARTS". A TORN SHIPPING MANIFEST IS TACKED TO THE LID: TWELVE CRATES, CONSIGNED TO A RED EYE. NO NAME. NO RETURN ADDRESS.',
    isClue: true,
  },
};

/** Things looked at that are not clues. */
const SIGHTS: Record<string, ClueView> = {
  cabinet: { title: 'THE FILING CABINET', picture: null, text: 'OLD CASES. DIVORCES, INSURANCE JOBS, A STOLEN TRUMPET. NOTHING THAT GETS A MAN TAKEN.', isClue: false },
  desk: { title: "HART'S DESK", picture: null, text: "HART'S DESK. NEAT, LIKE HART. HE LEFT IN A HURRY ANYWAY.", isClue: false },
  bottle: { title: "HART'S BOTTLE", picture: 'clues/hart_bottle.webp', text: "HART'S BOTTLE, STILL HALF FULL. HART NEVER LEFT A BOTTLE HALF FULL IN HIS LIFE.", isClue: false },
  hartsDoor: {
    title: "HART'S ROOM",
    picture: 'clues/hart_keyhole.webp',
    text: "HART'S ROOM. LOCKED, AND HART HAS THE ONLY KEY. THROUGH THE KEYHOLE: DARK, AND THE SMELL OF HIS CIGARS.",
    isClue: false,
  },
  pawn: { title: 'THE PAWN SHOP', picture: 'clues/pawn_card.webp', text: 'A CARD IN THE WINDOW: "CLOSED UNTIL FURTHER NOTICE." THE LIGHTS ARE STILL ON.', isClue: false },
  // The Eye's back room (spec 0025).
  crate: {
    title: 'THE OPEN CRATE',
    picture: 'clues/eye_crate.webp',
    text: 'STENCILLED MACHINE PARTS. INSIDE, NO PARTS: A LINING OF TIN, AND FROST ON IT. THE COLD COMES OFF IT LIKE OFF AN ICEBOX. WHATEVER RIDES IN THESE HAS TO BE KEPT COLD.',
    isClue: false,
  },
  ledger: {
    title: 'THE LEDGER',
    picture: null,
    text: 'A LEDGER IN PENCIL. DATES, AND A NUMBER OF CRATES AGAINST EACH: TWELVE, TWELVE, TWELVE. NO NAMES. EVERY LINE ENDS WITH THE SAME WORD: "COLLECTED".',
    isClue: false,
  },
  trapdoor: {
    title: 'THE FLOOR PLATE',
    picture: null,
    text: 'A HOIST ON A RAIL RUNS FROM THE OPEN CRATE TO BARE FLOOR. WHY HOIST A CRATE ONTO THE FLOOR? UNDER THE RAIL, A STEEL PLATE ON HINGES, THE SAWDUST SWEPT OFF IT. COLD AIR COMES UP ROUND THE EDGES.',
    isClue: false,
  },
  // The tunnel (spec 0025).
  tunnelPhone: {
    title: 'THE TELEPHONE',
    picture: null,
    text: 'A FIELD TELEPHONE ON THE BRICK, ITS WIRE RUNNING BOTH WAYS. CHALKED NEXT TO IT: "1 · ROOM. 2 · YARD."',
    isClue: false,
  },
  trolley: {
    title: 'THE TROLLEY',
    picture: null,
    text: 'A TROLLEY ON THE TRACK, TWO CRATES ROPED ON IT: MACHINE PARTS. TIN UNDER THE LIDS, FROST ON THE TIN.',
    isClue: false,
  },
  barrels: {
    title: 'THE OLD BARRELS',
    picture: null,
    text: 'BARRELS, THEIR STAVES SPRUNG, AND "1924" PAINTED ON THE BRICK. RUM, ONCE. THE TUNNEL IS OLDER THAN THE EYE: HE ONLY FOUND IT.',
    isClue: false,
  },
  tally: {
    title: 'THE CHALK MARKS',
    picture: null,
    text: 'TALLY MARKS IN FIVES, ROW AFTER ROW, ONE FOR EVERY CRATE. UNDER THEM: "D7", AND AN ARROW POINTING TO THE RIVER.',
    isClue: false,
  },
  shutter: { title: 'THE LOADING SHUTTER', picture: null, text: 'THE SHUTTER TO THE YARD, DOWN AND CHAINED, A NEW PADLOCK ON AN OLD CHAIN.', isClue: false },
  // The flat (spec 0025).
  kettle: { title: 'THE KETTLE', picture: null, text: 'THE KETTLE ON THE STOVE. STILL WARM. SOMEBODY PUT IT ON AND NEVER CAME BACK FOR IT.', isClue: false },
  flatPaper: {
    title: 'THE HERALD',
    picture: 'clues/newspaper.webp',
    text: "TONIGHT'S PAPER, FOLDED OPEN AT PAGE SIX, THE SAME STORY CIRCLED IN PENCIL: A SECOND DOCK WORKER WHO \"MOVED AWAY\". A COFFEE CUP NEXT TO IT, GONE COLD.",
    isClue: false,
  },
  radio: {
    title: 'THE RADIO',
    picture: 'clues/radio.webp',
    text: 'THE RADIO, LOW: "...AND REMEMBER, FOLKS, THE NIGHT IS FOR LIVING. THE DAY IS FOR SLEEPING. SIX O\'CLOCK IS SIX O\'CLOCK."',
    isClue: false,
  },
  frontDoor: { title: 'THE FRONT DOOR', picture: null, text: 'THE CHAIN IS ON, FROM THE INSIDE. NOBODY LEFT BY THIS DOOR.', isClue: false },
  wardrobe: {
    title: 'THE WARDROBE',
    picture: null,
    text: 'HALF THE HANGERS BARE. ONE COAT LEFT, HIS. THE SUITCASE STILL ON TOP. A MAN WHO MOVES AWAY TAKES HIS SUITCASE.',
    isClue: false,
  },
  // The Last Call (spec 0025).
  hartsStool: { title: "HART'S STOOL", picture: null, text: "THE LAST STOOL AT THE BAR, HART'S. HIS ASHTRAY, EMPTY AND CLEAN. NOBODY SITS THERE.", isClue: false },
  phone: { title: 'THE PAY PHONE', picture: null, text: 'THE PAY PHONE. NUMBERS PENCILLED ON THE WALL AROUND IT. ONE OF THEM IS THE AGENCY\'S, IN HART\'S HAND.', isClue: false },
  cards: { title: 'THE CARD TABLE', picture: null, text: 'FIVE-CARD DRAW, A DIME A HAND. THE EMPTY CHAIR IS PUSHED OUT, A DRINK STILL IN FRONT OF IT.', isClue: false },
  paper: {
    title: 'THE HERALD',
    picture: 'clues/newspaper.webp',
    text: "TONIGHT'S EDITION. PAGE SIX: A SECOND DOCK WORKER HASN'T COME IN FOR A WEEK. HIS FOREMAN SAYS HE MOVED AWAY. HIS WIFE SAYS HE WOULD NEVER.",
    isClue: false,
  },
};

/** Pierce & Hart's office, painted by VESPER (1440 × 810); hotspots in percent of the painting. */
/** The office is a room to walk in now (spec 0015): map/office.ts; its things are interactables like the street's. */

const OBJECTIVES = {
  agency: 'Check the agency. Hart always shows up.',
  docks: 'Follow Hart to the docks: through Delancey Freight.',
  yard: 'Find what the Eye is moving through the yard.',
  ambush: 'Survive.',
  river: 'Take the river road to Dock Seven.',
} as const;


/** The Eye's two men in the back room (spec 0025): one at the card table, his back to the crates, one walking the aisle. */
const BACKROOM_MEN: GuardSpec[] = [
  { id: 'cards', role: 'room', ...BACKROOM_GUARDS.table, kind: 'grunt', voice: 2, gun: 'pistol' },
  {
    id: 'aisle',
    role: 'room',
    ...BACKROOM_GUARDS.aisle[0],
    facing: Math.PI,
    kind: 'gunner',
    voice: 4,
    gun: 'pistol',
    patrol: BACKROOM_GUARDS.aisle,
  },
];

/** The Eye's two men in the tunnel (spec 0025): one at the telephone, one walking the track. */
const TUNNEL_MEN: GuardSpec[] = [
  { id: 'phone', role: 'room', ...TUNNEL_GUARDS.phone, facing: Math.PI, kind: 'grunt', voice: 1, gun: 'pistol' },
  { id: 'track', role: 'room', ...TUNNEL_GUARDS.track[0], facing: -Math.PI / 2, kind: 'gunner', voice: 5, gun: 'tommy', patrol: TUNNEL_GUARDS.track },
];

const LOOKOUTS: GuardSpec[] = [
  {
    id: 'agency',
    role: 'lookout',
    x: -45.5,
    z: -8.8,
    facing: Math.PI,
    kind: 'gunner',
    voice: 1,
    lines: ["Hart's not in, Pierce. Hasn't been all week.", "Go home. It's late.", 'Nice night for a walk. Somewhere else.'],
    // Up and down in front of the agency and the lot (spec 0023).
    patrol: [
      { x: -48.5, z: -8.9 },
      { x: -38.5, z: -8.9 },
    ],
  },
  {
    id: 'hotel',
    role: 'lookout',
    x: 5,
    z: -8.8,
    facing: Math.PI,
    kind: 'gunner',
    voice: 2,
    lines: ['Rooms are all taken tonight, detective.', "The Riverside's no place for you, Pierce.", 'Keep walking.'],
    patrol: [
      { x: 1.5, z: -9 },
      { x: 9.5, z: -9 },
    ],
  },
  {
    id: 'alley',
    role: 'lookout',
    x: STORY_SPOTS.alleyDoor.x,
    z: 9.6,
    facing: 0,
    kind: 'gunner',
    voice: 3,
    lines: ["Bar's next door, Pierce.", "This door's taken.", 'Move along.'],
    // He keeps to his door: a few steps either way.
    patrol: [
      { x: STORY_SPOTS.alleyDoor.x - 1.4, z: 9.4 },
      { x: STORY_SPOTS.alleyDoor.x + 1.4, z: 9.4 },
    ],
  },
  {
    id: 'pawn',
    role: 'lookout',
    x: -41,
    z: 8.8,
    facing: 0,
    kind: 'gunner',
    voice: 4,
    lines: ["Pawn's closed. Everything's closed.", "You're a long way from your desk, Pierce.", 'Nothing down there but the river.'],
    patrol: [
      { x: -47, z: 8.5 },
      { x: -36.5, z: 8.5 },
    ],
  },
];

const YARD_GUARDS: GuardSpec[] = [
  {
    id: 'gate',
    role: 'yard',
    x: 54.5,
    z: -2.2,
    facing: Math.PI / 2,
    kind: 'gunner',
    voice: 5,
    gun: 'pistol',
    carries: 'matchbook',
    patrol: [
      { x: 54.5, z: -2.6 },
      { x: 54.5, z: 2.6 },
    ],
  },
  {
    id: 'knife',
    role: 'yard',
    x: 64,
    z: 7.6,
    facing: Math.PI / 2 + 0.4,
    kind: 'grunt',
    voice: 1,
    patrol: [
      { x: 64, z: 7.6 },
      { x: 71.5, z: 8.4 },
      { x: 65.5, z: 2 },
    ],
  },
  {
    id: 'patrol',
    role: 'yard',
    x: 62,
    z: -6.5,
    facing: -Math.PI / 2,
    kind: 'gunner',
    voice: 2,
    gun: 'tommy',
    patrol: [
      { x: 62, z: -6.5 },
      { x: 76, z: -7 },
    ],
  },
  { id: 'talkA', role: 'yard', x: 77.5, z: 3.2, facing: -Math.PI / 2 - 0.5, kind: 'gunner', voice: 3, gun: 'tommy' },
  { id: 'talkB', role: 'yard', x: 79.3, z: 2.2, facing: Math.PI / 2 - 0.5, kind: 'gunner', voice: 4, gun: 'pistol' },
  {
    id: 'back',
    role: 'yard',
    x: 85,
    z: 0.5,
    facing: Math.PI / 2,
    kind: 'gunner',
    voice: 5,
    gun: 'pistol',
    patrol: [
      { x: 85.5, z: 0.5 },
      { x: 85.5, z: -9 },
      { x: 79, z: -9.5 },
      { x: 85.5, z: -9 },
    ],
  },
];

/** The black car's four: two tommy guns, a knife man, a thug with a pistol. */
const AMBUSH: Omit<GuardSpec, 'x' | 'z'>[] = [
  { id: 'amb1', role: 'ambush', facing: Math.PI / 2, kind: 'gunner', voice: 1, gun: 'tommy' },
  { id: 'amb2', role: 'ambush', facing: Math.PI / 2, kind: 'grunt', voice: 2 },
  { id: 'amb3', role: 'ambush', facing: Math.PI / 2, kind: 'gunner', voice: 4, gun: 'tommy' },
  { id: 'amb4', role: 'ambush', facing: Math.PI / 2, kind: 'gunner', voice: 5, gun: 'pistol' },
];
const CAR_STOP_X = 97;
const CAR_START_X = 130;
const AMBUSH_SECONDS = 40;

export class Chapter1 {
  readonly guards: GuardSystem;
  private readonly found = new Set<string>();
  private readonly seen = new Set<string>();
  private readonly interactables: Interactable[] = [];
  private readonly notes: CaseNote[] = [];
  private objective = '';
  private time = 0;
  private kills = 0;
  private takedowns = 0;
  /** The body whose pockets are open (spec 0016), and a clue taken from them, read once they're put away. */
  private searching: Guard | null = null;
  private takenClue: string | null = null;
  private spotted = 0;
  private sinceSpotted = 99;
  private salsUsed = false;
  /** Songs played on the Last Call's jukebox. */
  private songs = 0;
  /** The open conversation (spec 0017), and what has been asked in each. */
  private talk: Talk | null = null;
  private readonly asked = new Map<string, Set<string>>();
  private yardHinted = false;
  private riverHinted = 0;
  private streetHint = 4;
  /** null → not started; 'arriving' → the car drives in; 'fight' → the four are out; 'over' → down or gone. */
  private ambush: null | 'arriving' | 'fight' | 'leaving' | 'over' = null;
  private ambushTime = 0;
  private car: THREE.Object3D | null = null;
  private carLight: THREE.SpotLight | null = null;
  private ended = false;
  private lightsOut = 0;
  private open: { clue: ClueView | null; room: RoomView | null } = { clue: null, room: null };
  /** After the clue closes, run this (the manifest starts the ambush). */
  private afterClue: (() => void) | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  constructor(private readonly host: StoryHost) {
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
      addEnemy: (e) => host.addEnemy(e),
      removeEnemy: (e) => host.removeEnemy(e),
      spotted: () => {
        if (this.sinceSpotted > 4) this.spotted++;
        this.sinceSpotted = 0;
      },
      peaceBroken: () => this.thought('peaceBroken'),
      litAt: (x, z) => host.litAt(x, z),
    };
    this.guards = new GuardSystem(guardHost);
    for (const s of [...LOOKOUTS, ...YARD_GUARDS, ...BACKROOM_MEN, ...TUNNEL_MEN]) this.guards.spawn(s);
    this.buildInteractables();
    host.sounds.preload([...GUNSHOTS, ...TOMMY, ...PUNCHES.slice(0, 2), ...THUDS.slice(0, 2), DOORS[0]]);
    this.setObjective(OBJECTIVES.agency);
    host.emit({ type: 'case-notes', notes: [] });
  }

  get prompt(): string | null {
    if (this.ended || !this.host.player.alive) return null;
    if (this.guards.canTakedown()) return '[F] TAKE HIM DOWN';
    const it = this.nearest();
    const p = it?.prompt();
    return p ? `[E] ${p}` : null;
  }

  // ---------------------------------------------------------------- engine → chapter

  update(dt: number): void {
    if (this.ended) return;
    this.time += dt;
    this.sinceSpotted += dt;
    this.guards.update(dt);
    const p = this.host.player.position;

    if (this.streetHint > 0) {
      this.streetHint -= dt;
      if (this.streetHint <= 0) this.thought('streetHint');
    }
    if (!this.yardHinted && p.x > YARD_X - 6) {
      this.yardHinted = true;
      this.thought('yardHint');
    }
    if (p.x > YARD_X + 1 && this.objective !== OBJECTIVES.yard && !this.found.has('manifest')) this.setObjective(OBJECTIVES.yard);

    // The river gate stays shut to him until the yard has given up what it hides and the car has come and gone.
    if (this.ambush !== 'over' && p.x > END + 0.8 && Math.abs(p.z) < 4) {
      this.host.player.limitX(END + 0.8);
      this.riverHinted -= dt;
      if (this.riverHinted <= 0) {
        this.riverHinted = 8;
        this.thought(this.ambush ? 'riverBusy' : 'riverNotYet');
      }
    }
    if (this.ambush === 'over' && p.x > END + 3.5) this.end();

    this.updateAmbush(dt);
  }

  /** [E] pressed. */
  interact(): void {
    if (this.ended) return;
    const it = this.nearest();
    if (it?.prompt()) it.use();
  }

  /** [F] pressed. */
  takedown(): void {
    const g = this.guards.tryTakedown();
    if (!g) return;
    this.takedowns++;
    this.kills++;
    this.rollLoot(g, true);
    this.host.addXp(this.host.killXp(g.enemy, true));
    this.host.sounds.play(pick(PUNCHES), 0.8);
    setTimeout(() => this.host.sounds.play(pick(THUDS), 0.7), 380);
    const at = g.enemy.position;
    setTimeout(() => this.host.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.8), 650);
    setTimeout(() => this.host.effects.bloodPool(at), 900); // spec 0014
    this.host.emit({ type: 'hit', kill: true });
    if (g.spec.carries) setTimeout(() => this.thought('pocket'), 1100);
  }

  /** Thomas fired a shot. */
  /** He shot out a lamp (spec 0025): the first time, he says why. */
  onLightOut(): void {
    if (this.lightsOut++ === 0) this.thought('lightOut');
  }

  onShot(silenced: boolean): void {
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
      // Hurt: his own voice; down: a death cry, then the body hitting the street.
      const at = enemy.position;
      if (killed) {
        this.host.sounds.playAt(pick(SFX.death), at.x, at.z, 0.9, 45);
        setTimeout(() => this.host.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.8), 600);
      } else {
        this.guardSays(g, pick(['aagh', "I'm hit!"]), false);
      }
    }
    this.guards.onGuardHit(enemy, killed);
  }

  /** The UI clicked a hotspot in the open room. */
  useHotspot(id: string): void {
    if (!this.open.room) return;
    if (id === 'exit') {
      this.host.sounds.play(DOORS[0], 0.6);
      this.show(null, null);
      if (this.found.has('message') && this.objective === OBJECTIVES.agency) this.setObjective(OBJECTIVES.docks);
      return;
    }
    const clue = CLUES[id] ?? SIGHTS[id];
    if (clue) this.look(id, clue, this.open.room);
  }

  /** The UI closed the clue (back to the room, or to the street). */
  closeClue(): void {
    this.host.sounds.stop('thomas'); // he stops reading when it's put away
    const after = this.afterClue;
    this.afterClue = null;
    this.show(null, this.open.room);
    after?.();
  }

  /** Esc in a room. */
  leaveRoom(): void {
    if (this.open.clue) this.closeClue();
    else this.useHotspot('exit');
  }

  dispose(): void {
    this.guards.dispose();
    if (this.car) this.host.scene.remove(this.car);
    this.car = null;
  }

  // ---------------------------------------------------------------- the street's things

  private buildInteractables(): void {
    const S = STORY_SPOTS;
    const add = (id: string, at: { x: number; z: number }, radius: number, prompt: () => string | null, use: () => void) =>
      this.interactables.push({ id, x: at.x, z: at.z, radius, prompt, use });
    const alleyGuard = () => this.guards.guards.find((g) => g.spec.id === 'alley' && g.alive && g.role === 'lookout');

    add('agency', S.agencyDoor, 1.9, () => 'ENTER PIERCE & HART', () => {
      this.host.sounds.play(pick(DOORS), 0.6);
      this.host.enterRoom('office');
    });

    // The office (spec 0015): what the painted room's hotspots were.
    const O = OFFICE_SPOTS;
    add('officeExit', O.streetDoor, 1.3, () => 'BACK TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.6);
      this.host.leaveRoom();
      if (this.found.has('message') && this.objective === OBJECTIVES.agency) this.setObjective(OBJECTIVES.docks);
    });
    const sight = (id: string, spot: { x: number; z: number }, radius: number, label: string) =>
      add(id, spot, radius, () => label, () => this.look(id, CLUES[id] ?? SIGHTS[id]));
    sight('cabinet', O.cabinet, 1.1, 'THE FILING CABINET');
    sight('map', O.map, 0.95, 'THE CITY MAP');
    sight('message', O.message, 0.95, 'THE ANSWERING MACHINE');
    sight('desk', O.desk, 0.95, "HART'S DESK");
    sight('bottle', O.bottle, 0.85, "HART'S BOTTLE");
    sight('hartsDoor', O.hartsDoor, 1.3, "HART'S ROOM");
    add('poster', S.poster, 2, () => 'READ THE POSTER', () => this.look('poster', CLUES['poster']));
    add('gunsmith', S.gunsmithDoor, 1.9, () => 'MORELLI & SONS · GUNSMITH', () => this.host.openShop());
    add('alleyDoor', S.alleyDoor, 1.8, () => (alleyGuard() ? null : this.found.has('alley') ? 'TRY THE DOOR' : 'LISTEN AT THE DOOR'), () => {
      if (!this.found.has('alley')) return this.look('alley', CLUES['alley']);
      // Listened once: the bolt's off now, the men inside think the street is theirs.
      this.host.sounds.play(pick(DOORS), 0.35);
      this.host.enterRoom('backroom');
      if (!this.seen.has('inBackroom')) {
        this.seen.add('inBackroom');
        this.thought('backroomIn');
      }
    });
    this.backroomInteractables(add, sight);
    this.flatInteractables(add, sight);
    this.barInteractables(add, sight);
    // The lookouts (spec 0017): E at his post, while the street is quiet, to talk.
    for (const spec of LOOKOUTS) {
      const g = () => this.guards.guards.find((x) => x.spec.id === spec.id && x.alive && x.role === 'lookout');
      const posted = () => {
        const it = g();
        if (!it || !this.guards.peace || !it.unaware) return null;
        return Math.hypot(it.enemy.position.x - spec.x, it.enemy.position.z - spec.z) < 1.5 ? it : null;
      };
      add(`talk-${spec.id}`, spec, 2.3, () => (posted() ? 'TALK TO THE LOOKOUT' : null), () => {
        const it = posted();
        if (it) this.startTalk(this.lookoutTalk(it));
      });
    }
    // The man in the diner's doorway (spec 0020), while he's there and not hiding his head.
    add('talk-vagrant', VAGRANT_SPOT, 2.1, () => (this.host.personHere('vagrant') ? 'TALK TO THE MAN IN THE DOORWAY' : null), () =>
      this.startTalk(this.vagrantTalk()),
    );
    add('hotel', S.hotelDoor, 1.9, () => 'THE RIVERSIDE HOTEL', () =>
      this.thought('hotel'),
    );
    add('pawn', S.pawnDoor, 1.9, () => 'KNOCK', () => this.look('pawn', SIGHTS['pawn']));
    add('sals', S.salsCart, 2.2, () => (this.salsUsed ? null : "SAL'S HOT DOGS"), () => {
      this.salsUsed = true;
      this.host.heal(25);
      this.thought('sals');
    });
    add('lastCall', S.lastCallDoor, 1.9, () => 'THE LAST CALL', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('bar');
      if (!this.seen.has('inBar')) {
        this.seen.add('inBar');
        this.thought('barIn');
      }
    });
    add('fireEscape', FIRE_ESCAPE, 1.7, () => (this.seen.has('ladder') ? 'CLIMB THE FIRE ESCAPE' : 'PULL DOWN THE LADDER'), () => {
      this.seen.add('ladder');
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('flat');
      if (!this.seen.has('inFlat')) {
        this.seen.add('inFlat');
        this.thought('flatIn');
      }
    });
    add('paper', S.newsStand, 2.2, () => 'TAKE A PAPER', () => this.look('paper', SIGHTS['paper']));
    add('manifest', MACHINE_PARTS[0], 2.4, () => (this.found.has('manifest') ? null : 'READ THE MANIFEST'), () => {
      this.afterClue = () => this.startAmbush();
      this.look('manifest', CLUES['manifest']);
    });
    add('river', S.riverGate, 2.5, () => (this.ambush === 'over' ? 'TAKE THE RIVER ROAD' : null), () => this.end());
  }

  // ---------------------------------------------------------------- the rooms off the street (spec 0025)

  /** The Eye's back room: the cork board (a clue), the open crate, the ledger, the cash on the card table, the way out. */
  private backroomInteractables(add: AddInteractable, sight: AddSight): void {
    const B = BACKROOM_SPOTS;
    add('backroomExit', B.alleyDoor, 1.2, () => 'BACK TO THE ALLEY', () => {
      this.host.sounds.play(pick(DOORS), 0.4);
      this.host.leaveRoom();
    });
    add('board', B.corkBoard, 1.1, () => 'THE CORK BOARD', () => this.look('board', CLUES['board']));
    sight('crate', B.crate, 1.2, 'THE OPEN CRATE');
    sight('ledger', B.ledger, 0.9, 'THE LEDGER');
    sight('shutter', B.shutter, 1.3, 'THE LOADING SHUTTER');
    // The trapdoor under the hoist (spec 0025): first he works out what it is, then he goes down.
    add('trapdoor', B.trapdoor, 1.1, () => (this.seen.has('trapdoor') ? 'DOWN THE TRAPDOOR' : 'THE FLOOR PLATE'), () => {
      if (!this.seen.has('trapdoor')) return this.look('trapdoor', SIGHTS['trapdoor']);
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('tunnel');
      if (!this.seen.has('inTunnel')) {
        this.seen.add('inTunnel');
        this.thought('tunnelIn');
      }
    });
    this.tunnelInteractables(add, sight);
    add('cash', B.cash, 1.0, () => (this.seen.has('cashTaken') ? null : 'TAKE THE CASH'), () => {
      this.seen.add('cashTaken');
      this.host.pocket({ kind: 'money', amount: 40 });
      this.host.takeBackroomCash();
      this.host.sounds.play(pick(SFX.coins), 0.5);
      this.host.emit({ type: 'note', text: '+$40' });
      this.thought('cash');
    });
  }

  /** The tunnel: up the ladder at either end, and what the Eye's men leave down here. */
  private tunnelInteractables(add: AddInteractable, sight: AddSight): void {
    const T = TUNNEL_SPOTS;
    add('tunnelUp', T.westLadder, 1.1, () => 'UP TO THE BACK ROOM', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('backroom', BACKROOM_SPOTS.fromTunnel);
    });
    add('tunnelOut', T.eastLadder, 1.1, () => 'UP THE LADDER', () => {
      this.host.sounds.play(pick(DOORS), 0.4);
      this.host.leaveRoom();
      this.seen.add('hatchOpen');
      if (!this.seen.has('outOfTunnel')) {
        this.seen.add('outOfTunnel');
        this.thought('tunnelOut');
      }
    });
    sight('tunnelPhone', T.phone, 1.0, 'THE TELEPHONE');
    sight('trolley', T.trolley, 1.6, 'THE TROLLEY');
    sight('barrels', T.barrels, 1.3, 'THE OLD BARRELS');
    sight('tally', T.tally, 1.3, 'THE CHALK MARKS');
    // The other end, from the yard: bolted from below until he has come up through it.
    add('hatch', YARD_HATCH, 1.5, () => (this.seen.has('hatchOpen') ? 'DOWN THE HATCH' : 'THE IRON HATCH'), () => {
      if (!this.seen.has('hatchOpen')) return this.thought('hatchBolted');
      this.host.sounds.play(pick(DOORS), 0.4);
      this.host.enterRoom('tunnel', T.east);
    });
  }

  /** The flat: in by the fire-escape window. Nobody home, the kettle still warm. */
  private flatInteractables(add: AddInteractable, sight: AddSight): void {
    const F = FLAT_SPOTS;
    add('flatExit', F.window, 1.1, () => 'BACK DOWN THE FIRE ESCAPE', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.leaveRoom();
    });
    sight('kettle', F.kettle, 0.9, 'THE KETTLE');
    sight('flatPaper', F.paper, 0.9, "TONIGHT'S PAPER");
    sight('radio', F.radio, 1.0, 'THE RADIO');
    sight('frontDoor', F.frontDoor, 1.0, 'THE FRONT DOOR');
    sight('wardrobe', F.wardrobe, 1.1, 'THE WARDROBE');
    add('dresser', F.dresser, 1.0, () => (this.seen.has('dresserSearched') ? null : 'SEARCH THE DRESSER'), () => {
      this.seen.add('dresserSearched');
      this.host.pocket({ kind: 'money', amount: 12 });
      this.host.emit({ type: 'note', text: '+$12' });
      this.thought('dresser');
    });
  }

  /** The Last Call: a peaceful place. The barman, the jukebox, Hart's stool, the phone, the cards. */
  private barInteractables(add: AddInteractable, sight: AddSight): void {
    const B = BAR_SPOTS;
    add('barExit', B.streetDoor, 1.2, () => 'BACK TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.leaveRoom();
    });
    add('barman', B.barman, 1.3, () => 'TALK TO THE BARMAN', () => this.startTalk(this.barmanTalk()));
    sight('hartsStool', B.hartsStool, 1.0, "HART'S STOOL");
    sight('phone', B.phone, 1.0, 'THE PAY PHONE');
    sight('cards', B.cards, 1.4, 'THE CARD TABLE');
    add('jukebox', B.jukebox, 1.2, () => (this.host.cash() >= 5 ? 'THE JUKEBOX · $5' : 'THE JUKEBOX'), () => {
      if (this.host.cash() < 5) return this.thought('jukeboxBroke');
      this.host.spend(5);
      this.host.sounds.play(pick(SFX.coins), 0.5);
      const song = JUKEBOX[this.songs++ % JUKEBOX.length];
      this.host.emit({ type: 'note', text: `♪ "${song}"` });
    });
    add('restrooms', B.restrooms, 1.0, () => 'RESTROOMS', () => this.thought('restrooms'));
  }

  private barmanTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE BARMAN', text, voice: streetVoice('barman', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'barman',
      title: 'THE BARMAN',
      sub: 'Sleeves rolled, a towel over his shoulder. He polishes the same glass the whole time he talks.',
      choices: [
        {
          id: 'hart',
          label: '"Has Hart been in?"',
          reply: [
            he("Not since Tuesday. Sat on his stool, had his two, didn't finish the second. Kept looking at the door."),
            he('Then a call came on the pay phone for him. He took it, and he went.'),
            me("Hart doesn't leave a drink. Not for anybody."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'eye',
          label: '"The men out on the street. Whose are they?"',
          reply: [he("Nobody's, mister. That's what you say in here, and that's what I say.")],
        },
        {
          id: 'drink',
          label: '[BUY A DRINK · $2]',
          when: () => this.host.cash() >= 2,
          reply: [
            he('On Hart, then. He drinks rye.'),
            he("Something else. The girl from the hotel up the street, she was in here once with him. Scared. She kept her coat on the whole time."),
            me('The girl from the Riverside. So Hart met her.'),
          ],
          then: () => {
            this.host.spend(2);
            this.host.heal(10);
            this.host.sounds.play(pick(SFX.coins), 0.5);
            this.host.addXp(XP.talk);
          },
        },
        {
          id: 'clock',
          label: '"Your clock has no hands."',
          charisma: 1,
          reply: [
            he("Never has. Nobody in here wants to know what time it is. They'll hear it soon enough."),
            me('The six o\'clock tone. Everybody in this city sets his life by it.'),
          ],
          then: () => this.host.addXp(XP.talk),
        },
      ],
    };
  }

  private nearest(): Interactable | null {
    const p = this.host.player.position;
    // Bodies to search (spec 0016): whatever is left in their pockets; the gate guard has Hart's matchbook.
    for (const g of this.guards.guards) {
      if (g.alive || !g.loot?.length) continue;
      const e = g.enemy.position;
      if (Math.hypot(e.x - p.x, e.z - p.z) < 1.9) {
        return {
          id: 'body',
          x: e.x,
          z: e.z,
          radius: 1.9,
          prompt: () => 'SEARCH THE BODY',
          use: () => this.searchBody(g),
        };
      }
    }
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.interactables) {
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d < it.radius && d < bestD && it.prompt()) {
        best = it;
        bestD = d;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- conversations (spec 0017)

  /** What the Eye's lookouts will say to Thomas: their own recorded lines, and VESPER's talk at the alley door. */
  private lookoutTalk(g: Guard): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'LOOKOUT', text, voice: `${VO}vo_guard${g.spec.voice}_${voiceSlug(text)}.ogg` });
    const me = (text: string, voice = thomasSays(text)): TalkLine => ({ speaker: 'THOMAS', text, voice });
    switch (g.spec.id) {
      case 'agency':
        return {
          id: 'agency',
          title: 'THE LOOKOUT',
          sub: "A red eye on his armband. He's been watching the agency door all night.",
          choices: [
            { id: 'hart', label: '"Where\'s Hart?"', reply: [he("Hart's not in, Pierce. Hasn't been all week.")] },
            {
              id: 'waiting',
              label: '"Who are you waiting for?"',
              reply: [he("Go home. It's late."), me('He knows my name. They all seem to, tonight.')],
            },
            {
              id: 'eye',
              label: '"The Eye pays you to stand in the rain?"',
              charisma: 2,
              reply: [
                he('Nice night for a walk. Somewhere else.'),
                me("His hand goes to the red eye on his sleeve before he can stop it. The Eye, then. Not some small-time crew."),
              ],
              then: () => this.host.addXp(XP.talk),
            },
          ],
        };
      case 'hotel':
        return {
          id: 'hotel',
          title: 'THE LOOKOUT',
          sub: "Another red armband, under the Riverside Hotel's dead neon.",
          choices: [
            { id: 'room', label: '"I need a room."', reply: [he('Rooms are all taken tonight, detective.')] },
            { id: 'riverside', label: '"What\'s going on at the Riverside?"', reply: [he("The Riverside's no place for you, Pierce.")] },
            {
              id: '305',
              label: '"Who\'s in room three-oh-five?"',
              when: () => this.found.has('matchbook'),
              reply: [he('Keep walking.'), me('Too quick, and he never asked which room. He knows the number.')],
              then: () => this.host.addXp(XP.talk),
            },
          ],
        };
      case 'pawn':
        return {
          id: 'pawn',
          title: 'THE LOOKOUT',
          sub: "He's leaning on the pawnshop's shutter, smoking, watching the river end of the street.",
          choices: [
            { id: 'open', label: '"Is the pawnshop open?"', reply: [he("Pawn's closed. Everything's closed.")] },
            { id: 'river', label: '"What\'s down by the river?"', reply: [he('Nothing down there but the river.')] },
            { id: 'desk', label: '"You know me?"', reply: [he("You're a long way from your desk, Pierce.")] },
          ],
        };
      default:
        // The alley door: VESPER's room_door.gd, word for word where it can be.
        return {
          id: 'alley',
          title: 'THE LOOKOUT',
          sub: 'A red eye on his armband, his back to the alley door.',
          choices: [
            {
              id: 'boss',
              label: '"The boss wants you in the yard. Now."',
              charisma: 1,
              reply: [
                me(
                  "He looks at me for a long moment. A man who doesn't want to be the one who didn't go. He flicks his cigarette into the gutter and walks off towards the yard.",
                ),
              ],
              ends: true,
              then: () => {
                this.host.addXp(XP.talk);
                this.guardSays(g, 'huh', false);
                this.guards.sendTo(g, 68, -1.5, 'yard');
              },
            },
            {
              id: 'door',
              label: '"What\'s behind the door?"',
              reply: [
                he("Bar's next door, Pierce."),
                he("This door's taken."),
                me("He isn't moving. If he won't go, I'll have to find a way to make him."),
              ],
            },
          ],
        };
    }
  }

  /** The man in the doorway (spec 0020): the night schedule from someone who doesn't keep it. */
  private vagrantTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE MAN', text, voice: streetVoice('vagrant', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'vagrant',
      title: 'THE MAN IN THE DOORWAY',
      sub: "An army greatcoat gone green at the seams, a grey beard, a tin cup by his boot. He's out of the rain in the diner's doorway.",
      choices: [
        {
          id: 'night',
          label: '"Rough night?"',
          reply: [he("Every night's the same night, mister. Ever notice that?"), me("It's the kind of thing drunks say. He doesn't sound drunk.")],
        },
        {
          id: 'hart',
          label: '"Seen Jack Hart? The detective across the street."',
          reply: [
            he("The tall one with the cigars? Not for three nights. Last I saw him he was headed down toward the river, in a hurry."),
            he("Didn't drop me a nickel. He always drops me a nickel."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'dollar',
          label: '[GIVE HIM A DOLLAR]',
          when: () => this.host.cash() >= 1,
          reply: [
            he('God bless you, mister.'),
            he("Here's one for free. Them boys with the red eyes, they ain't from around here. A truck brings 'em up from the docks every night, half past one."),
            me('The docks again. Every road on this street runs down to the river.'),
          ],
          then: () => {
            this.host.spend(1);
            this.host.sounds.play(pick(SFX.coins), 0.5);
            this.host.addXp(XP.talk);
          },
        },
        {
          id: 'dawn',
          label: '"Where do you go when the dawn tone sounds?"',
          charisma: 2,
          reply: [
            he("Nowhere. That's my secret. Everybody goes in at six, and I stay right here."),
            he("You know what I seen at noon? People. A whole street full of 'em. Same faces as the night, only they walk right past me like they never met me."),
            me("A drunk's story. That's what anybody would say. So why do I want to believe him?"),
          ],
          then: () => this.host.addXp(XP.talk),
        },
      ],
    };
  }

  private startTalk(conv: Conversation): void {
    let asked = this.asked.get(conv.id);
    if (!asked) this.asked.set(conv.id, (asked = new Set()));
    this.talk = new Talk(conv, () => this.host.charisma(), asked);
    this.host.showTalk(this.talk.view());
  }

  /** The UI picked choice i. */
  chooseTalk(i: number): void {
    if (!this.talk) return;
    // Thomas asks it out loud first (spec 0024); the answer comes when he's done.
    const ask = spokenChoice(this.talk.view().choices?.[i]?.label);
    const line = this.talk.choose(i);
    if (ask) {
      const token = ++this.talkToken;
      this.host.sounds.stop('talk');
      this.host.sounds.play(thomasSays(ask), 1, 0, 0, 'talk', () => {
        if (token === this.talkToken) this.speak(line);
      });
    } else {
      this.speak(line);
    }
    this.refreshTalk();
  }

  /** The UI read the line on screen: the next one, or back to the choices. */
  talkNext(): void {
    if (!this.talk) return;
    this.speak(this.talk.next());
    this.refreshTalk();
  }

  /** Esc: walks off. */
  closeTalk(): void {
    if (!this.talk) return;
    this.talkToken++;
    this.talk = null;
    this.host.sounds.stop('talk');
    this.host.showTalk(null);
    this.show(null, null);
  }

  private refreshTalk(): void {
    if (this.talk?.open) this.host.showTalk(this.talk.view());
    else this.closeTalk();
  }

  /** Bumped whenever the talk moves on: a question still being asked then doesn't start its answer. */
  private talkToken = 0;

  private speak(line: TalkLine | null): void {
    this.talkToken++;
    this.host.sounds.stop('talk');
    if (line?.voice) this.host.sounds.play(line.voice, 1, 0, 0, 'talk');
  }

  // ---------------------------------------------------------------- looting (spec 0016)

  /** What he had on him, once he's down. */
  private rollLoot(g: Guard, takedown: boolean): void {
    if (g.loot) return;
    const id = g.spec.carries;
    const clue = id && CLUES[id] && !this.found.has(id) ? { id, name: CLUES[id].title } : undefined;
    g.loot = rollLoot(this.host.lootTable(g.enemy), { luck: this.host.luck(), takedown, clue });
  }

  /** E on a body: his pockets, on the evidence envelope. */
  private searchBody(g: Guard): void {
    if (!g.loot?.length) return;
    this.searching = g;
    this.host.sounds.play(pick(SFX.pickup), 0.3);
    this.host.showLoot(lootView('SEARCHING: THE BODY', g.loot));
  }

  /** The UI took line i of the open body's pockets. */
  takeLoot(i: number): void {
    const g = this.searching;
    const it = g?.loot?.[i];
    if (!g?.loot || !it) return;
    g.loot.splice(i, 1);
    if (it.kind === 'clue' && it.id) this.takenClue = it.id;
    else this.host.pocket(it);
    this.host.sounds.play(pick(it.kind === 'money' ? SFX.coins : SFX.pickup), 0.55);
    if (g.loot.length) this.host.showLoot(lootView('SEARCHING: THE BODY', g.loot));
    else this.closeLoot();
  }

  /** TAKE ALL. */
  takeAllLoot(): void {
    while (this.searching?.loot?.length) this.takeLoot(0);
  }

  /** LEAVE, or emptied: back to the street, or on to the clue he found in the pockets. */
  closeLoot(): void {
    if (!this.searching) return;
    this.searching = null;
    this.host.showLoot(null);
    const id = this.takenClue;
    this.takenClue = null;
    if (id && CLUES[id]) this.look(id, CLUES[id]);
    else this.show(null, null);
  }

  /** Opens a clue (over `room` if one is open) and puts it on the case notes. */
  private look(id: string, clue: ClueView, room: RoomView | null = null): void {
    if (clue.isClue && !this.found.has(id)) {
      this.found.add(id);
      this.notes.push({ id, title: clue.title, text: clue.text, picture: clue.picture });
      this.host.emit({ type: 'case-notes', notes: [...this.notes] });
      this.host.emit({ type: 'note', text: `NEW CLUE: ${clue.title}` });
      this.host.addXp(XP.clue);
    }
    this.seen.add(id);
    this.show(clue, room);
    // Paper in his hands, and Thomas reading it to himself.
    if (clue.picture) this.host.sounds.play(pick(SFX.paper), 0.5);
    const read = THOMAS_READS[id];
    if (read) this.host.sounds.play(THOMAS_VO(id), 1, 0, 0, 'thomas');
  }

  private show(clue: ClueView | null, room: RoomView | null): void {
    this.open = { clue, room };
    this.host.show(clue, room);
  }

  private setObjective(text: string): void {
    if (this.objective === text) return;
    this.objective = text;
    this.host.emit({ type: 'objective', text });
  }

  /** Thomas thinks out loud, in his own voice (spec 0012). */
  private thought(key: ThomasLine): void {
    this.say('THOMAS', THOMAS[key], THOMAS_VO(key), 1, 0, 'thomas');
  }

  private say(speaker: string, text: string, voice: string | null, volume = 1, pan = 0, channel?: string): void {
    // Thomas takes his time; the Eye's men bark.
    const perWord = speaker === 'THOMAS' ? 0.42 : 0.36;
    const seconds = Math.max(2.4, text.split(/\s+/).length * perWord + 1);
    this.host.emit({ type: 'say', speaker, text, seconds });
    if (voice) this.host.sounds.play(voice, volume, pan, 0, channel);
  }

  private guardSays(g: Guard, text: string, subtitle: boolean): void {
    const e = g.enemy.position;
    const cam = this.host.camera.position;
    const d = Math.hypot(e.x - cam.x, e.z - cam.z);
    const volume = Math.max(0, Math.min(1, 1.25 - d / 24));
    this.right.set(1, 0, 0).applyQuaternion(this.host.camera.quaternion);
    const pan = this.right.dot(this.tmp.set(e.x - cam.x, 0, e.z - cam.z).normalize()) * 0.8;
    const voice = `${VO}vo_guard${g.spec.voice}_${voiceSlug(text)}.ogg`;
    const speaker = g.role === 'lookout' ? 'LOOKOUT' : g.role === 'yard' ? 'YARD GUARD' : "THE EYE'S MAN";
    if (subtitle && volume > 0.05) this.say(speaker, text, voice, volume, pan);
    else this.host.sounds.play(voice, volume, pan, 0.02);
  }

  private guardShoots(g: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void {
    const fx = this.host.effects;
    fx.tracer(from, to, 0xffe2a0);
    fx.muzzleFlash(from, 0.8);
    if (!hit) fx.spark(to);
    // Into Thomas: his blood, out along the shot (spec 0014).
    else fx.blood(to, this.tmp.subVectors(to, from).normalize(), null, 0.6);
    const cam = this.host.camera.position;
    const d = from.distanceTo(cam);
    // The shot from where he stands; then where it went: into Thomas, or past him into the street.
    const s = this.host.sounds;
    s.playAt(pick(g.spec.gun === 'tommy' ? TOMMY : GUNSHOTS), from.x, from.z, Math.min(0.85, 0.5 + 12 / (d + 12)), 110, 0.06);
    if (hit) s.play(pick(SFX.flesh), 0.45, 0, 0.08);
    else s.playAt(pick(Math.random() < 0.3 ? SFX.hitMetal : SFX.impact), to.x, to.z, 0.35, 30);
  }

  // ---------------------------------------------------------------- the black car

  private startAmbush(): void {
    if (this.ambush) return;
    this.ambush = 'arriving';
    this.ambushTime = 0;
    this.setObjective(OBJECTIVES.ambush);
    this.thought('ambush');
    void this.host.carModels.then((scene) => {
      if (this.ended || !scene) return;
      const car = this.blackCar(scene);
      if (car) this.car = car;
    });
  }

  private blackCar(scene: THREE.Object3D): THREE.Object3D | null {
    const src = scene.getObjectByName('car_sedan');
    if (!src) return null;
    const car = src.clone(true);
    const black = new THREE.MeshPhysicalMaterial({ color: 0x08090a, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 });
    car.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      if (m.name.startsWith('Paint')) {
        black.envMap = m.envMap;
        o.material = black;
      } else if (m.name.startsWith('CarPlate')) {
        o.visible = false; // no plates
      } else if (m.name.startsWith('CarHeadlight')) {
        const lit = m.clone();
        lit.emissive = new THREE.Color(0xfff1d0);
        lit.emissiveIntensity = 1.6;
        o.material = lit;
      }
    });
    car.position.set(CAR_START_X, 0, 0);
    car.rotation.set(0, Math.PI / 2, 0); // front (−z) toward the street (−x)
    const light = new THREE.SpotLight(0xfff0d0, 60, 45, 0.42, 0.5, 1.6);
    light.position.set(0, 0.75, -2.3);
    light.target.position.set(0, 0, -20);
    car.add(light, light.target);
    this.carLight = light;
    this.host.scene.add(car);
    return car;
  }

  private updateAmbush(dt: number): void {
    if (!this.ambush || this.ambush === 'over') return;
    this.ambushTime += dt;
    const car = this.car;
    if (this.ambush === 'arriving') {
      // Rolls in from the river road and stops past the gate; or, if the model never loaded, they come on foot.
      const t = Math.min(1, this.ambushTime / 5.5);
      if (car) car.position.x = CAR_START_X + (CAR_STOP_X - CAR_START_X) * (1 - Math.pow(1 - t, 3));
      if (t >= 1) {
        this.ambush = 'fight';
        this.ambushTime = 0;
        this.host.sounds.play(DOORS[1] ?? DOORS[0], 0.7);
        const spots = [
          { x: CAR_STOP_X - 1.6, z: -1.7 },
          { x: CAR_STOP_X - 1.6, z: 1.7 },
          { x: CAR_STOP_X + 1.2, z: -1.8 },
          { x: CAR_STOP_X + 1.2, z: 1.8 },
        ];
        AMBUSH.forEach((s, i) => {
          const g = this.guards.spawn({ ...s, ...spots[i] });
          this.guards.alert(g, false);
        });
      }
      return;
    }
    const men = this.guards.guards.filter((g) => g.role === 'ambush');
    const alive = men.filter((g) => g.alive);
    if (this.ambush === 'fight') {
      if (!alive.length) return this.ambushDone(true);
      if (this.ambushTime > AMBUSH_SECONDS) {
        this.ambush = 'leaving';
        this.ambushTime = 0;
        this.guards.withdraw('ambush', CAR_STOP_X - 1, 0);
      }
      return;
    }
    // Leaving: whoever is left gets back in, and the car backs away up the river road.
    if (!alive.length || this.ambushTime > 20) {
      for (const g of alive) this.guards.remove(g);
      if (car) {
        car.position.x += dt * Math.min(14, 2 + this.ambushTime * 2);
        if (car.position.x < CAR_START_X + 10) return;
      }
      this.ambushDone(false);
    }
  }

  private ambushDone(allDown: boolean): void {
    this.ambush = 'over';
    if (this.car) {
      this.host.scene.remove(this.car);
      this.carLight?.dispose();
      this.car = null;
    }
    this.setObjective(OBJECTIVES.river);
    this.thought(allDown ? 'ambushDown' : 'ambushGone');
  }

  // ---------------------------------------------------------------- the end

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    const bonuses: string[] = [];
    if (this.spotted === 0) bonuses.push('GHOST: NEVER SEEN');
    if (this.takedowns >= 3) bonuses.push('SILENT HANDS: THREE TAKEDOWNS');
    if (this.guards.peace) bonuses.push('PEACEKEEPER: NO SHOTS ON THE STREET');
    if (this.found.size >= Object.keys(CLUES).length) bonuses.push('DETECTIVE: EVERY CLUE');
    // Each award pays XP, as VESPER's chapter awards do.
    if (bonuses.length) this.host.addXp(XP.award * bonuses.length);
    // The outro is read over the results.
    setTimeout(() => this.host.sounds.play(THOMAS_VO('outro'), 1, 0, 0, 'thomas'), 900);
    this.host.finish({
      chapter: 'CHAPTER ONE',
      title: 'RAIN ON DELANCEY STREET',
      outro: THOMAS.outro.toUpperCase(),
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      clues: this.found.size,
      cluesTotal: Object.keys(CLUES).length,
      spotted: this.spotted,
      bonuses,
    });
  }
}
