import * as THREE from 'three';
import type { Aabb } from '../collision';
import type { Effects } from '../effects';
import { type Enemy, hasLineOfSight } from '../enemy';
import type { CaseNote, ChapterResults, ClueView, GameEvent, RoomView } from '../game-events';
import { END, MACHINE_PARTS, QUAY_X, streetFloorY, YARD_X, STREET_FLOOR } from '../map/layout';
import { SCRIPTED_SEDAN } from '../map/cars';
import { setLateEdition } from '../map/props';
import { type FireLadder, LADDER_CLIMB } from '../map/fire-ladder';
import { type Conversation, Talk, type TalkLine, type TalkView } from '../dialogue';
import { type LootItem, type LootTable, type LootView, lootView, rollLoot } from '../loot';
import { OFFICE_SPOTS } from '../map/office';
import type { IntroShot } from '../intro-camera';
import { DELANCEY_SHOT, DELANCEY_WEST, FIRE_ESCAPE, type RoomId, type Spot, TENEMENT_DOOR } from '../map/rooms';
import { type Apartment, APARTMENT_ORIGIN, APARTMENT_SPOTS } from '../map/rooms/apartment';
import { FLAT2_SPOTS } from '../map/rooms/flat2';
import { HALL_SPOTS } from '../map/rooms/hall';
import { HARTS_ROOM_SPOTS } from '../map/rooms/harts-room';
import { SHAFT_SPOTS } from '../map/rooms/shaft';
import { TUNNEL_GUARDS, TUNNEL_SPOTS, YARD_HATCH, TUNNEL_BOUNDS } from '../map/rooms/tunnel';
import { BACKROOM_BOUNDS, BACKROOM_GUARDS, BACKROOM_ORIGIN, BACKROOM_SPOTS } from '../map/rooms/backroom';
import { Nav } from './nav';
import type { Trace } from '../detective';
import { BAR_SPOTS, BEHIND_BAR } from '../map/rooms/bar';
import { GUNSMITH_SPOTS } from '../map/rooms/gunsmith';
import { RANGE_SPOTS } from '../map/rooms/range';
import { MORELLI } from '../shop';
import { FLAT_SPOTS } from '../map/rooms/flat';
import { HOTEL_SPOTS } from '../map/rooms/hotel';
import { HOTEL_FLOOR_GUARDS, HOTEL_FLOOR_SPOTS, HOTEL_FLOOR_BOUNDS } from '../map/rooms/hotel-floor';
import { PED_SPOTS, streetVoice } from '../map/pedestrians';
import { RIVER_FERRY, RIVER_GATE_CHAIN, RIVER_GATE_LEAF, riverGateYaw, STORY_SPOTS } from '../map/story-dressing';
import type { Physics } from '../physics';
import type { Player } from '../player';
import { SoundBank, voiceSlug } from '../sound-bank';
import type { ThugLibrary } from '../thug-model';
import { XP } from '../progression';
import type { WeaponId } from '../weapon';
import { pick, SFX, STREET } from '../sfx';
import { ROCK } from '../rock-throw';
import { Guard, GuardHost, GuardSpec, GuardSystem } from './guards';
import { subdueOutcome } from './perception';
import type { WhitlockProps } from './chapter3';
import type { Chapter, DockSaved } from './chapter';
import type { Dock } from '../map/dock/dock';
import { mergeStatic } from '../map/static-batch';
import { choreographClear, TAKEDOWNS } from './takedowns';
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
  /** The Tenement's drop ladder: pulled down, then climbed up to the flat. */
  readonly fireLadder: FireLadder;
  physics(): Physics | null;
  emit(e: GameEvent): void;
  /** Shows a clue and/or a painted room over the street (status 'reading'); both null to go back to the street. */
  show(clue: ClueView | null, room: RoomView | null): void;
  damagePlayer(amount: number): void;
  /** A guard's shot in the air (spec 0044): its tracer, and where a miss lands and how near it passed. */
  incoming(from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void;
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
  /** Inside one of the rooms, not on the street (spec 0045: only there do guards carry flashlights). */
  indoors(): boolean;
  /** His apartment (spec 0037): the drawer, the keys on the table, the machine's light. */
  readonly apartment: Apartment;
  /** Black, `card` over it ('' for none), for `seconds` of game time; then `then` (spec 0037). */
  fade(card: string, seconds: number, then: () => void): void;
  /** Out of a fade onto the street at `at`: the camera flies `shot` down to him under a chapter card. */
  arriveOnStreet(at: Spot, shot: IntroShot, title: string, subtitle: string): void;
  /** The Riverside's elevator dial, in the lobby: which floor the car is at (spec 0026). */
  setElevator(floor: number): void;
  leaveRoom(): void;
  /** The back room's card-table cash is in his pocket: off the table. */
  takeBackroomCash(): void;
  /** The back room's main switch (spec 0053): its bulbs off, or on again. */
  backroomPower(on: boolean): void;
  /** The spare key on its board, the padlock on the floor plate: shown, or gone. */
  backroomProp(which: 'spareKey' | 'padlock', shown: boolean): void;
  /** The Last Call's jukebox plays `song` (public/audio/music/juke_<song>.ogg). */
  playSong(song: string): void;
  /** A conversation (spec 0017) over the paused street (status 'reading'), or null when it is over. */
  showTalk(view: TalkView | null): void;
  /** Looting (spec 0016): a searched body's pockets over the paused street (status 'reading'), or null to put them away. */
  showLoot(view: LootView | null): void;
  /** A comic-book cutscene (public/cutscenes/<id>/comic.json) over the paused street; the chapter hears comicDone(). */
  showComic(id: string): void;
  /** What kind of man he was, for what he carries. */
  lootTable(enemy: Enemy): LootTable;
  /** Thomas's Luck: more cash on the dead. */
  luck(): number;
  /** Puts a taken item in Thomas's pockets (cash, rounds, a medkit). */
  pocket(item: LootItem): void;
  /** Does Thomas have this gun yet (spec 0031: the story starts with the .38 only)? */
  owns(weapon: WeaponId): boolean;
  /** Someone of the street's people (spec 0020) at their spot, at ease: 'vagrant'. */
  personHere(name: string): boolean;
  /** Dollars in his pockets, and spending them. */
  cash(): number;
  spend(dollars: number): void;
  /** Morelli's counter (spec 0023). */
  openShop(): void;
  /** Is (x, z) in a working lamp's light (spec 0025)? */
  litAt(x: number, z: number, y?: number): boolean;
  /** How hard it rains, 0..1: the streaks and the rain's sound (spec 0042: it stops at the quay). */
  setRain(level: number): void;
  /** A rigged model from public/models (Draco, KTX2), or null if it would not load. */
  loadModel(url: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null>;
  /** Dock Seven's own things (spec 0043): its gates, its boat, where its searchlight falls. */
  readonly dock: Dock;
  /** The Whitlock's things (spec 0055): its drop ladder, her rug and board, her window. */
  readonly whitlock: WhitlockProps | null;
  /** The air outdoors: the fog's density (the street's is 0.016) and how much of the dawn is in the sky, 0..1. */
  setAtmosphere(fog: number, dawn: number): void;
  /** His guns are taken off him (bare hands only), or he has them back. */
  disarm(on: boolean): void;
  /** A count kept on the HUD under the objective ("CRATES 4/12"), or null to take it away. */
  tally(text: string | null): void;
  /** He has reached zone `zone` of the dock: dying sends him back here, with what he has now. */
  checkpoint(zone: number, saved: DockSaved): void;
  /** Stands him at `at` out of doors, looking that way (no fade, no card). */
  placeAt(at: Spot): void;
}

/** The jukebox's five songs (STORYLINE's, all the city's own; made with ACE-Step by tools/audio/gen_jukebox.py). */
const JUKEBOX = [
  { id: 'eleven_forty_seven', key: 'A1', title: 'Eleven Forty-Seven' },
  { id: 'delancey_shuffle', key: 'A2', title: 'Delancey Street Shuffle' },
  { id: 'last_train', key: 'A3', title: 'Last Train to Eastfield' },
  { id: 'neon_and_rain', key: 'B1', title: 'Neon and Rain' },
  { id: 'before_the_tone', key: 'B2', title: 'One More Before the Tone' },
] as const;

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
  /** The meshes the highlight rims (spec 0034); else the props tagged with this id (interact-highlight.ts). */
  meshes?: THREE.Object3D[];
}

const VO = 'audio/vo/';
/** Where the man in the doorway sits (spec 0020): the prompt is a step out from the wall. */
const VAGRANT_SPOT = ((s) => ({ x: s.x, z: s.z - 0.9 }))(PED_SPOTS.find((s) => s.name === 'vagrant') ?? { x: -30.5, z: 10.6 });
const GUNSHOTS = SFX.gunshot;
const TOMMY = SFX.tommy;
const PUNCHES = SFX.punch;
const THUDS = SFX.thud;
/** Seconds from a takedown's blow until the body is down (spec 0040: the falls take about this long). */
const TAKEDOWN_LANDS = 1.2;
/** How far past a takedown's end points the floor must be clear (spec 0041 E2): a body's or a man's half width. */
const TAKEDOWN_CLEAR = 0.3;
const clearFrom = new THREE.Vector3();
const clearTo = new THREE.Vector3();
/** Metres from his post at which the alley lookout still keeps his door shut. */
const ALLEY_POST_REACH = 3;
/** Seconds the river gate takes to swing open. */
const RIVER_GATE_SWING = 1.6;
const DOORS = SFX.door;

/** The clues that go on the case notes (the chapter's "clues found"). */
const CLUES: Record<string, ClueView> = {
  hartsBoard: {
    title: "HART'S CASE BOARD",
    picture: 'clues/hart_board.webp',
    text: 'THE GIRL FROM 305, "I. VALE". THE RIVERSIDE. DOCK SEVEN, MIDNIGHT. SIX NEWSPAPER CUTTINGS, SIX PEOPLE WHO "MOVED AWAY", A RED EYE PENCILLED BY EACH. RED STRING FROM ALL OF THEM TO ONE PHOTOGRAPH IN THE MIDDLE: ME, ON DELANCEY STREET, OUTSIDE OUR DOOR, TAKEN FROM HIGH UP ACROSS THE STREET. A GREY JACKET I DON\'T OWN. UNDER IT, IN HART\'S HAND: "WHO\'S WATCHING TOM?"',
    isClue: true,
  },
  message: {
    title: "HART'S ANSWERING MACHINE",
    picture: 'clues/hart_message.webp',
    text: 'THE LANDLORD, ABOUT THE RENT. A CLIENT WHO BREATHES AND HANGS UP. THEN HART, THREE NIGHTS AGO, RAIN BEHIND HIM: "TOM. THE GIRL FROM THE RIVERSIDE, I THINK SHE\'S IN REAL TROUBLE. I\'M GOING TO TAKE A LOOK. DON\'T WAIT UP." END OF MESSAGES.',
    isClue: true,
  },
  map: {
    title: "HART'S CITY MAP",
    picture: 'clues/city_map.webp',
    text: "HART'S MAP OF THE CITY. HE PINS UP EVERY PLACE A CASE TAKES HIM. ONLY TWO PINS LEFT, AND BOTH ARE NEW: THE RIVERSIDE, ACROSS THE STREET, AND THE DOCKS.",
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
    text: 'A MAP OF THE DOCKS, DOCK SEVEN CIRCLED IN RED. PINNED UNDER IT, A ROTA IN PENCIL: "12 · YARD · TRUCK 1:30 · D7 BEFORE THE TONE."',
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
    text: 'A MATCHBOOK FROM THE RIVERSIDE HOTEL, FROM HIS COAT POCKET. "305" IS WRITTEN INSIDE, IN HART\'S HANDWRITING. HART NEVER GAVE A LIGHT AWAY IN HIS LIFE. SOMEBODY TOOK IT OFF HIM.',
    isClue: true,
  },
  // The Riverside (spec 0026).
  register: {
    title: 'THE HOTEL REGISTER',
    picture: null,
    text: 'ROOM 305: "MISS I. VALE", A WEEK PAID IN CASH. AND TONIGHT\'S LAST LINE, IN THE CLERK\'S HAND: TWO "COUSINS", TO SEE MISS VALE. NO NAMES.',
    isClue: true,
  },
  notebook: {
    title: "HART'S NOTEBOOK",
    picture: null,
    text: 'TAPED UNDER THE BED FRAME IN 305, WHERE ONLY A MAN LYING ON THE FLOOR WOULD FIND IT. HART HID IT FOR TOM. THE LAST PAGE, IN A HURRY: "DOCK SEVEN, MIDNIGHT. THE EYE IS SOMEBODY WE KNOW."',
    isClue: true,
  },
  passKey: {
    title: 'THE PASS KEY',
    picture: null,
    text: 'THE MAID\'S PASS KEY, ON A BRASS TAG: "RIVERSIDE · THIRD FLOOR". IT OPENS EVERY DOOR ON THE FLOOR. ONE OF THEM IS 309.',
    isClue: true,
  },
  watchLog: {
    title: 'THE WATCH LOG',
    picture: null,
    text: 'A WEEK OF NIGHTS IN PENCIL, FROM ROOM 309. "V." IN AND OUT. "BIG MAN, LOBBY": HART, FOUR NIGHTS. "PHONED YARD." THE LAST LINES: "1:30 V. WINDOW?" "2:10 TOLD THEM." AND UNDER IT, FRESH: "PIERCE. LET HIM LOOK. HE GOES TO THE DOCK LIKE HART DID."',
    isClue: true,
  },
  manifest: {
    title: 'THE MANIFEST',
    picture: 'clues/manifest.webp',
    text: 'THE CRATES ARE STENCILLED "MACHINE PARTS". A TORN SHIPPING MANIFEST IS TACKED TO THE LID: TWELVE CRATES, CONSIGNED TO A RED EYE. NO NAME. NO RETURN ADDRESS.',
    isClue: true,
  },
  // His apartment (spec 0037).
  photo: {
    title: 'THE PHOTOGRAPH',
    picture: 'clues/photo_frame.webp',
    text: "A CHEAP BRASS FRAME ON MY NIGHTSTAND, TURNED TO THE BED. ME, IN A DINER BOOTH, SMILING AT A WOMAN I'VE NEVER SEEN IN MY LIFE: AUBURN HAIR, A GREEN COAT. I DON'T SMILE LIKE THAT. I NEVER BOUGHT THIS FRAME.",
    isClue: true,
  },
  // The bathroom mirror, once the blood is off his hands (the 2D game's picture, spec 0037).
  mirror: {
    title: 'THE MIRROR',
    picture: 'clues/mirror_face.webp',
    text: "THREE SCRATCHES ON MY NECK. FRESH. THE KIND FINGERNAILS MAKE. SOMEBODY'S BLOOD STILL ON MY COLLAR.",
    isClue: false,
  },
  transfer: {
    title: 'THE BUS TRANSFER',
    picture: 'clues/bus_transfer.webp',
    text: 'ON THE KITCHEN TABLE, BY MY KEYS: A VESPER TRANSIT TRANSFER, PUNCHED FOR LINDEN AV. A RED-BROWN SMUDGE ON ONE CORNER. I\'VE NEVER SET FOOT ON THAT STREET IN MY LIFE.',
    isClue: true,
  },
  // The TV in his apartment (spec 0037 §1b): the screen is the card.
  tvBulletin: {
    title: 'THE BULLETIN',
    picture: 'clues/tv_bulletin.webp',
    text: 'SPECIAL BULLETIN. A WOMAN FOUND DEAD TONIGHT IN HER APARTMENT AT THE WHITLOCK, ON LINDEN AVENUE: DR. ELEANOR GRAVES, 34. SHE WAS ATTACKED, THE POLICE SAY. THEY ASK ANYONE WHO KNEW HER TO COME FORWARD.',
    isClue: true,
  },
  // The Herald's late edition, at the newsstand once he has been through the Riverside (spec 0037).
  lateEdition: {
    title: 'THE LATE EDITION',
    picture: 'clues/late_edition.webp',
    text: 'LATE EDITION. WOMAN FOUND DEAD ON LINDEN AVENUE: DR. ELEANOR GRAVES, 34, OF THE WHITLOCK. POLICE WERE CALLED AT 11:40 P.M. BY A CALLER WHO GAVE NO NAME. A NEIGHBOUR SAW A TALL MAN IN A LONG DARK COAT ON THE STAIRS "AT ABOUT TEN". THE POLICE WISH TO SPEAK TO HIM.',
    isClue: true,
  },
  // The black car's pistol man carries it (spec 0031); if he gets away, it's left in the road.
  slip: {
    title: 'THE COLLECTION SLIP',
    picture: 'clues/slip.webp',
    text: 'A TYPED SLIP FROM HIS INSIDE POCKET. "D7 · BEFORE THE TONE." TWO NAMES UNDER IT. "HART, J.", STRUCK THROUGH IN PENCIL. "PIERCE, T." NOT STRUCK THROUGH. NOT YET.',
    isClue: true,
  },
};

/** Things looked at that are not clues. */
const SIGHTS: Record<string, ClueView> = {
  gunsmithLedger: {
    title: "MORELLI'S ORDER BOOK",
    picture: null,
    text: 'OPEN BY THE REGISTER, IN A CAREFUL HAND: "J. HART · ONE .32 AUTOMATIC, WITH SILENCER · PAID IN FULL." DATED A WEEK AGO. UNDER IT, PENCILLED: "T. PIERCE WILL COLLECT."',
    isClue: false,
  },
  hartsLock: {
    title: "HART'S ROOM",
    picture: 'clues/hart_keyhole.webp',
    text: "LOCKED. FRESH SCRATCHES ROUND THE KEYHOLE, AND THE TIP OF A PICK SNAPPED OFF IN IT. IT HELD. HART KEEPS A SPARE KEY WITH THE BARMAN AT THE LAST CALL.",
    isClue: false,
  },
  // The Riverside's lobby and third floor (spec 0026).
  h_keys: { title: 'THE KEY RACK', picture: null, text: "A KEY ON EVERY HOOK BUT FOUR. 305'S HOOK IS EMPTY.", isClue: false },
  h_switch: { title: 'THE SWITCHBOARD', picture: null, text: 'ONE LAMP LIT ON THE BOARD, BLINKING: 305. NOBODY ANSWERS IT.', isClue: false },
  h_mail: { title: 'THE MAIL CHUTE', picture: null, text: 'A BRASS CHUTE FROM EVERY FLOOR. A LETTER IS STUCK HALFWAY DOWN THE GLASS, GOING NOWHERE.', isClue: false },
  h_booth: {
    title: 'THE TELEPHONE BOOTH',
    picture: null,
    text: 'THE DIRECTORY HANGS OPEN AT THE D\'S. DOCKS, DOCK SEVEN, THE HARBOUR OFFICE: SOMEBODY HAS TORN THE PAGE OUT.',
    isClue: false,
  },
  h_letter: {
    title: 'A LETTER HOME',
    picture: null,
    text: '"DEAR MARGARET. THE CITY IS THE SAME. I SLEEP ALL DAY AND I CAN\'T REMEMBER MY DREAMS. KISS THE CHILDREN. I DON\'T REMEMBER THEIR FACES TONIGHT."',
    isClue: false,
  },
  h_painting: { title: 'THE PAINTING', picture: null, text: 'A RIVERBOAT AT SUNSET. NOBODY IN THIS CITY HAS SEEN A SUNSET. SOMEBODY PAINTED ONE ANYWAY.', isClue: false },
  h_door: { title: 'THE DOOR OF 305', picture: null, text: 'KICKED IN, THE FRAME SPLIT AT THE LOCK. A SMALL RED EYE PAINTED ON THE DOOR, THE SAME AS THE ONE OVER THE BED.', isClue: false },
  h_eye: {
    title: 'THE EYE',
    picture: null,
    text: "A RED EYE, PAINTED OVER HER BED WHILE SHE SLEPT, OR WHILE SHE LAY THERE LISTENING. IT'S HOW THE EYE MARKS SOMEBODY FOR COLLECTING.",
    isClue: false,
  },
  h_prints: { title: 'FOOTPRINTS', picture: null, text: 'BARE FEET, DRIED INTO THE DUST, FROM THE BED TO THE WINDOW: HERS. WET SHOE PRINTS FROM THE DOOR, ALL OVER: THEIRS.', isClue: false },
  h_dresser: { title: 'THE DRESSER', picture: null, text: "EVERY DRAWER OUT AND DUMPED. STOCKINGS, A SLIP, A BLOUSE. THEY WEREN'T LOOKING FOR JEWELLERY.", isClue: false },
  h_wardrobe: { title: 'THE WARDROBE', picture: null, text: 'ONE COAT, THROWN DOWN. SHE LEFT IT. SHE WENT OUT IN HER NIGHTDRESS, INTO THE RAIN.', isClue: false },
  h_lamp: { title: 'THE LAMP', picture: null, text: "ON THE FLOOR, ITS SHADE CRUSHED, STILL BURNING. THEY DIDN'T EVEN SWITCH IT OFF.", isClue: false },
  h_sink: { title: 'THE SINK', picture: null, text: 'HER TOOTHBRUSH IN THE GLASS. THE MIRROR CRACKED FROM ONE PUNCH.', isClue: false },
  h_tray: { title: 'ROOM SERVICE', picture: null, text: 'A TRAY FOR 309: A STEAK, NOT TOUCHED. THE BILL IS MADE OUT TO A "MR. SMITH".', isClue: false },
  // 309, the Eye's watch room (spec 0027).
  ashes: {
    title: 'THE WASTE BIN',
    picture: null,
    text: 'STILL SMOKING. A WEEK OF PAGES BURNT TO BLACK. ONE CORNER LEFT: "...DOCK 7..." WHOEVER KEPT THIS LOG HEARD THE SHOOTING AND WENT OUT THE WINDOW.',
    isClue: false,
  },
  photos309: {
    title: 'THE PHOTOGRAPHS',
    picture: null,
    text: 'THREE PHOTOGRAPHS PINNED UP, RED STRING BETWEEN THEM. "VALE". "HART". AND "PIERCE", WITH A RED EYE DRAWN OVER HIS FACE. THE PAINT IS STILL WET.',
    isClue: false,
  },
  binoculars: {
    title: 'THE BINOCULARS',
    picture: null,
    text: 'ON THE SILL, FOCUSED ACROSS THE STREET ON THE WINDOW OF PIERCE & HART. NEXT TO THEM A CAMERA WITH A LONG LENS. SO THAT\'S WHERE HART\'S PHOTOGRAPH CAME FROM.',
    isClue: false,
  },
  phone309: {
    title: 'THE FIELD TELEPHONE',
    picture: null,
    text: 'AN ARMY FIELD TELEPHONE, ITS WIRE OUT OF THE WINDOW AND DOWN TO THE STREET. CHALKED ON THE CASE: "1 · ROOM. 2 · YARD. 3 · HOTEL." THE HOTEL IS THIS. THE YARD IS DELANCEY FREIGHT. WHERE\'S THE ROOM?',
    isClue: false,
  },
  h_phone: { title: 'THE HOUSE PHONE', picture: null, text: 'OFF THE HOOK IT BUZZES. SOMEBODY DOWNSTAIRS IS LISTENING, OR NOBODY IS.', isClue: false },
  cabinet: { title: 'THE FILING CABINET', picture: null, text: 'OLD CASES. DIVORCES, INSURANCE JOBS, A STOLEN TRUMPET. NOTHING THAT GETS A MAN TAKEN.', isClue: false },
  desk: { title: "HART'S DESK", picture: null, text: "HART'S DESK. NEAT, LIKE HART. HE LEFT IN A HURRY ANYWAY.", isClue: false },
  bottle: { title: "HART'S BOTTLE", picture: 'clues/hart_bottle.webp', text: "HART'S BOTTLE, STILL HALF FULL. HART NEVER LEFT A BOTTLE HALF FULL IN HIS LIFE.", isClue: false },
  pawn: { title: 'THE PAWN SHOP', picture: 'clues/pawn_card.webp', text: 'A CARD IN THE WINDOW: "CLOSED UNTIL FURTHER NOTICE." THE LIGHTS ARE STILL ON.', isClue: false },
  // The Eye's back room (spec 0025).
  crate: {
    title: 'THE OPEN CRATE',
    picture: 'clues/eye_crate.webp',
    text: 'STENCILLED MACHINE PARTS. INSIDE, NO PARTS: A LINING OF TIN, COLD AND WET, LIKE THE INSIDE OF AN ICEBOX. WHATEVER RIDES IN THESE HAS TO BE KEPT COLD.',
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
    text: 'THE SAME ARMY SET AS IN 309, ON THE BRICK, ITS WIRE RUNNING BOTH WAYS. CHALKED NEXT TO IT: "1 · ROOM. 2 · YARD."',
    isClue: false,
  },
  trolley: {
    title: 'THE TROLLEY',
    picture: null,
    text: 'A TROLLEY ON THE TRACK, TWO CRATES ROPED ON IT: MACHINE PARTS. UNDER THE LIDS, A LINING OF TIN, COLD AND WET, LIKE THE INSIDE OF AN ICEBOX.',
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
  // The back room's counting room and tin shop (spec 0041).
  brPhone: {
    title: 'THE FIELD TELEPHONE',
    picture: null,
    text: 'AN ARMY FIELD TELEPHONE ON THE BRICK, ITS WIRE IN OVER THE ALLEY DOOR FROM ACROSS THE STREET. CHALKED ON THE CASE: "1 · ROOM. 2 · YARD. 3 · HOTEL." THE ROOM IS THIS ONE.',
    isClue: false,
  },
  brPhoneRang: {
    title: 'THE FIELD TELEPHONE',
    picture: null,
    text: "THE RECEIVER HANGS OFF ITS HOOK, STILL SWINGING. SOMEBODY GOT THROUGH TO THE YARD. THEY KNOW I'M COMING.",
    isClue: false,
  },
  brTinning: {
    title: 'THE PACKING BENCH',
    picture: null,
    text: "SHEETS OF TIN CUT TO SIZE, SOLDER, A BLOWLAMP STILL WARM. A CRATE HALF LINED, MACHINE PARTS STENCILLED ON IT LIKE THE REST. THEY MAKE THE ICEBOXES HERE. TWELVE A NIGHT DON'T LINE THEMSELVES.",
    isClue: false,
  },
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
  // The way through the Tenement: the plank over the air shaft, 2B, the hall.
  plank: {
    title: 'THE BEDROOM WINDOW',
    picture: null,
    text: 'THE SASH IS UP. A SCAFFOLD PLANK LAID SILL TO SILL ACROSS THE AIR SHAFT, TO THE WINDOW OF 2B. COAL DUST ON THIS SILL, AND ON THE PLANK.',
    isClue: false,
  },
  machine: {
    title: 'THE SEWING MACHINE',
    picture: null,
    text: 'A TREADLE MACHINE, A RED ARMBAND HALF SEWN UNDER THE FOOT. A BUNDLE OF THEM, DONE, BY THE DOOR. PIECEWORK. SHE WORKS NIGHTS AT THE LAUNDRY AND SEWS THE REST.',
    isClue: false,
  },
  unionCard: {
    title: 'THE UNION CARD',
    picture: null,
    text: "UNDER THE SOCKS, A UNION CARD: DOCK SEVEN GANG, W. KOZAK. HE DIDN'T MOVE AWAY. HE WENT TO WORK.",
    isClue: false,
  },
  bootprints: { title: 'THE BOOT PRINTS', picture: null, text: "COAL DUST, A DOCKER'S BOOTS, FROM THE SILL STRAIGHT TO THE DOOR. HE DIDN'T STOP TO LOOK ROUND. HE KNEW THE WAY.", isClue: false },
  soldier: { title: 'THE PHOTOGRAPH', picture: null, text: 'A BOY IN UNIFORM. A BLACK RIBBON ON THE FRAME.', isClue: false },
  door2A: { title: 'FLAT 2A', picture: null, text: 'THE DOOR OF 2A. CHAINED FROM THE INSIDE. THE ONLY WAY OUT OF THAT FLAT IS OVER A PLANK.', isClue: false },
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
  wash: 'Wash it off.',
  call: 'Call the agency.',
  passKey: 'Lift the pass key off the man in the hall. Unseen.',
  room309: 'Get into 309 before they know you are here.',
  agency: 'Check the agency. Hart always shows up.',
  riverside: 'Find out what Hart found at the Riverside.',
  room: 'Find the Eye\'s "room" on Delancey.',
  backroom: "Find where the Eye's crates go from here.",
  plateKey: 'The floor plate is padlocked. The foreman carries the keys; the bookkeeper keeps a spare.',
  docks: 'Follow Hart to the docks: through Delancey Freight.',
  yard: 'Find what the Eye is moving through the yard.',
  ambush: 'Someone stayed in the back seat. Get to the black car.',
  chase: 'After the car.',
  river: 'Take the river road to Dock Seven.',
  hartsKey: "Get Hart's spare key from the barman at the Last Call.",
  hartsRoom: "Open Hart's room, in the office.",
} as const;

/** The office's leads, in the order they come: they give way to the Riverside, never to each other backwards. */
const OFFICE_LEADS: readonly string[] = [OBJECTIVES.agency, OBJECTIVES.hartsKey, OBJECTIVES.hartsRoom];
/** What the Riverside's turn (spec 0031) may replace: the office's leads and the Riverside itself. */
const HOTEL_LEADS: readonly string[] = [...OFFICE_LEADS, OBJECTIVES.riverside];
/** Read any of these and he knows about the Eye's "room" (309's field telephone: "1 · ROOM"). */
const TURN_CLUES = ['phone309', 'watchLog', 'ashes', 'notebook'] as const;
/** The apartment's sounds (spec 0037; audio/sfx/apartment/<name>.ogg). */
const APT_SFX = (name: string) => `audio/sfx/apartment/${name}.ogg`;
/** Where the loose rocks lie (world x, floor y, z): east of the alley door, short of the yard, inside the back room's door. */
const ROCK_PILES: readonly { x: number; y: number; z: number }[] = [
  { x: -54.5, y: streetFloorY(-54.5, 9.2), z: 9.2 },
  { x: YARD_X - 7, y: streetFloorY(YARD_X - 7, -9.2), z: -9.2 },
  { x: BACKROOM_SPOTS.arrive.x - 0.5, y: 0, z: BACKROOM_SPOTS.arrive.z + 0.7 },
  { ...BACKROOM_SPOTS.rocks, y: 0 },
];
/**
 * The apartment's loops, each from its own spot (2026-12-18: they used to be the same in every room): their level close
 * to, and the metres to silence. The radio's next door, through the wall by it.
 */
const APT_LOOP = { radio_loop: 0.17, tape_hiss: 0.2, tv_hum: 0.24 } as const;
const APT_RANGE = 10;
/** The radio's, the machine's and the TV's voices, close to (they fade over APT_RANGE + 2). */
const APT_VOICE = 1.3;
/** The Eye's men, close to; silent this far off (2026-12-18: they fade as he walks away, mid-line too). */
const GUARD_VOICE = 1.2;
const GUARD_VOICE_RANGE = 30;
/**
 * He wakes sitting on the bed's edge and gets up (spec 0037, the stand_up clip: 4.83 s). The seat is the bed's south
 * edge (z -1.25 in the room) 0.08 m behind him, facing away from it, south; the clip leaves him 0.27 m ahead, and 0.1 m
 * more clears his capsule (0.45 m) of the bed. The camera looks the way he does, south to the open bathroom door ("Wash
 * it off."), the nightstand and the lamp at the left of the frame (east, at the spawn's -1.25, it is all lamp glare).
 */
const STAND_UP = { seat: { x: 3.2, z: -1.17, facing: Math.PI }, seconds: 4.83, forward: 0.37, view: Math.PI } as const;
/** Over black, between his door and Delancey. */
const GARNET_CARD = 'GARNET STREET → DELANCEY';
/**
 * Who speaks in the apartment (spec 0037), besides Thomas: each `name` is voiced by tools/audio/gen_street.py from its
 * `text`, into audio/vo/street/<name>_<slug>.ogg (streetVoice). `speaker` is the subtitle's name.
 */
const APARTMENT_VOICES = {
  kowalski: { speaker: 'THE MACHINE · KOWALSKI', name: 'kowalski', text: "Pierce. Kowalski. The rent was Friday. I'm not running a charity." },
  eleanor: { speaker: 'THE MACHINE · A WOMAN', name: 'eleanor', text: "It's me. Please pick up... Whatever happens, don't be-" },
  hart: { speaker: "HART'S TAPE", name: 'hart', text: "Pierce and Hart. We're out. Leave it after the tone." },
  abernathy: {
    speaker: 'MRS. ABERNATHY',
    name: 'abernathy',
    text: "Mister Pierce? You looked straight through me on the stairs the other night, like you'd never seen me before.",
  },
  radioTag: { speaker: 'THE RADIO', name: 'announcer', text: "And remember, folks. The night is for living. The day is for sleeping. Six o'clock is six o'clock." },
} as const;
/** The Health Board's bulletin on his radio (spec 0037): its file has a fixed name (the slug would be too long). */
/** The TV's special bulletin (spec 0037 §1b), about 25 s. */
const ANCHOR = {
  speaker: 'THE ANCHOR',
  voice: 'audio/vo/street/anchor_bulletin.ogg',
  text: 'We interrupt this program for a special bulletin. A woman has been found dead tonight in her apartment at the Whitlock, on Linden Avenue. Police have named her as Doctor Eleanor Graves, thirty-four. Detectives say she was attacked, and they are asking anyone who knew Doctor Graves to come forward. The Vesper Health Board reminds viewers to report the signs. We now return you to our program.',
};
const BULLETIN = {
  speaker: 'THE RADIO',
  voice: 'audio/vo/street/announcer_bulletin.ogg',
  text: "This is the Vesper Health Board with tonight's bulletin. The cordon holds on all bridges and roads. If you wake where you don't remember going, stay where you are and ask for a Board officer. Day two thousand one hundred and ninety-one. No new cases.",
};

/** Where the slip lands if its man gets away (spec 0031): in the road, just inside the river gate. */
const SLIP_ROAD = { x: END - 1.2, z: 1.2 };


/**
 * The Eye's five men in the back room (spec 0041 §4): the card man, his back to the crates; one walking the aisle; the
 * bookkeeper between his desk and the door; the tinsmith; and the bay man with the Thompson.
 */
export const BACKROOM_MEN: GuardSpec[] = [
  // Six men in a house three times the size (spec 0053), who notice by degrees.
  { id: 'cards', role: 'room', ...BACKROOM_GUARDS.table, kind: 'grunt', voice: 2, gun: 'pistol', glance: { facing: 0, every: 14, hold: 3 } },
  { id: 'aisle', role: 'room', ...BACKROOM_GUARDS.aisle[0], facing: Math.PI / 2, kind: 'gunner', voice: 4, gun: 'pistol', patrol: BACKROOM_GUARDS.aisle },
  { id: 'counter', role: 'room', ...BACKROOM_GUARDS.desk[0], facing: Math.PI, kind: 'gunner', voice: 1, gun: 'pistol', patrol: BACKROOM_GUARDS.desk },
  { id: 'tin', role: 'room', ...BACKROOM_GUARDS.tin, kind: 'grunt', voice: 5, gun: 'pistol', glance: { facing: 0, every: 16, hold: 3 } },
  { id: 'bay', role: 'room', ...BACKROOM_GUARDS.bay[0], facing: 0, kind: 'gunner', voice: 3, gun: 'tommy', patrol: BACKROOM_GUARDS.bay },
  { id: 'foreman', role: 'room', ...BACKROOM_GUARDS.foreman[0], facing: 0, kind: 'gunner', voice: 2, gun: 'pistol', patrol: BACKROOM_GUARDS.foreman },
];
/** The back room's tools (spec 0053). */
const BACKROOM_TOOLS = {
  /** The fuse box: the roamer notices after this long (s), and takes this long at the box (s). */
  fuseNoticed: 8,
  fuseMend: 4,
  /** The wireless: heard this far (m), plays this long (s), and can be turned up again after this (s). */
  radioHeard: 11,
  radioPlays: 12,
  radioAgain: 25,
  /** Lifting the foreman's keys: this near (m), behind him, crouched. */
  lift: 1.3,
} as const;
const RADIO_SONG = 'audio/music/juke_delancey_shuffle.ogg';
/** What a detective would notice in there (spec 0052: seen only in detective mode). */
const BACKROOM_TRACES: readonly Trace[] = [
  { id: 'brTraceChute', kind: 'board', label: 'Coal dust, and a chute door that swings: it runs under the card room', ...BACKROOM_SPOTS.chuteTop, to: BACKROOM_SPOTS.chuteFoot },
  { id: 'brTraceKeys', kind: 'smoke', label: "Cigar ash, the same round every time: the foreman's, and the keys are on his belt", x: BACKROOM_ORIGIN.x + 7.2, z: BACKROOM_ORIGIN.z - 2.2, to: BACKROOM_GUARDS.foreman[2], required: true },
  { id: 'brTraceDrag', kind: 'drag', label: 'Sawdust dragged in one line: the crates end at the floor plate', x: BACKROOM_ORIGIN.x + 6.8, z: BACKROOM_ORIGIN.z + 7.6, to: BACKROOM_SPOTS.trapdoor },
];
/** O1 (spec 0041 §6): the bookkeeper, alerted this many seconds while he lives, has rung the yard. */
const RING_YARD_AFTER = 5;

/** The Eye's two men in the tunnel (spec 0025): one at the telephone, one walking the track. */
export const TUNNEL_MEN: GuardSpec[] = [
  { id: 'phone', role: 'room', ...TUNNEL_GUARDS.phone, facing: Math.PI, kind: 'grunt', voice: 1, gun: 'pistol' },
  { id: 'track', role: 'room', ...TUNNEL_GUARDS.track[0], facing: -Math.PI / 2, kind: 'gunner', voice: 5, gun: 'tommy', patrol: TUNNEL_GUARDS.track },
];

/** The Eye's "cousins" in 305 (spec 0026), still taking it apart, and the man they left smoking in the corridor. */
/** The barman, friendly, when Thomas walks round behind his counter (tools/audio/gen_street.py voices them). */
const BARMAN_SHOO = [
  'Whoa there, mister. Customers stay on that side of the wood.',
  "Easy, friend. Back here's my side. Pull up a stool.",
  "Come on now. You want a drink, I'll pour it. Out you go.",
];

export const HOTEL_MEN: GuardSpec[] = [
  { id: 'cousin1', role: 'room', ...HOTEL_FLOOR_GUARDS.dresser, facing: Math.PI / 2, kind: 'grunt', voice: 3, gun: 'pistol' },
  { id: 'cousin2', role: 'room', ...HOTEL_FLOOR_GUARDS.window, facing: Math.PI, kind: 'gunner', voice: 2, gun: 'pistol' },
  // The man in the hall (spec 0027) walks it end to end, with the maid's pass key in his pocket.
  {
    id: 'hall',
    role: 'room',
    ...HOTEL_FLOOR_GUARDS.hallBeat[0],
    facing: Math.PI / 2,
    kind: 'gunner',
    voice: 4,
    gun: 'tommy',
    patrol: HOTEL_FLOOR_GUARDS.hallBeat,
    carries: 'passKey',
  },
];

export const LOOKOUTS: GuardSpec[] = [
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
    x: -42,
    z: 8.8,
    facing: 0,
    kind: 'gunner',
    voice: 2,
    lines: ['Rooms are all taken tonight, detective.', "The Riverside's no place for you, Pierce.", 'Keep walking.'],
    patrol: [
      { x: -46, z: 8.6 },
      { x: -38, z: 8.6 },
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
    // He stands his door, back to the fence and eyes on the street: along the wall from either side is behind him.
  },
  {
    id: 'pawn',
    role: 'lookout',
    x: 2.5,
    z: -8.8,
    facing: Math.PI,
    kind: 'gunner',
    voice: 4,
    lines: ["Pawn's closed. Everything's closed.", "You're a long way from your desk, Pierce.", 'Nothing down there but the river.'],
    patrol: [
      { x: 0.5, z: -9 },
      { x: 6, z: -9 },
    ],
  },
];

export const YARD_GUARDS: GuardSpec[] = [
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

/**
 * The black car's four: two tommy guns, a knife man, a thug with a pistol. They get out by the car and sweep the yard
 * with their lights (spec 0042): two down its length, one round the manifest's crates, and the slip's man at the
 * river gate, between Thomas and the car.
 */
export const AMBUSH: GuardSpec[] = [
  { id: 'amb1', role: 'ambush', x: 95.4, z: -1.7, facing: Math.PI / 2, kind: 'gunner', voice: 1, gun: 'tommy', patrol: [{ x: 84, z: -2.2 }, { x: 70, z: -7 }, { x: 58, z: -6 }, { x: 70, z: -3 }] },
  { id: 'amb2', role: 'ambush', x: 95.4, z: 1.7, facing: Math.PI / 2, kind: 'grunt', voice: 2, patrol: [{ x: 84, z: 2.2 }, { x: 72, z: 7 }, { x: 60, z: 6 }, { x: 72, z: 3 }] },
  { id: 'amb3', role: 'ambush', x: 98.2, z: -1.8, facing: Math.PI / 2, kind: 'gunner', voice: 4, gun: 'tommy', patrol: [{ x: 86, z: -1 }, { x: 79, z: -8.4 }, { x: 76, z: 0 }, { x: 83, z: 3 }] },
  { id: 'amb4', role: 'ambush', x: 98.2, z: 1.8, facing: Math.PI / 2, kind: 'gunner', voice: 5, gun: 'pistol', carries: 'slip', patrol: [{ x: 91, z: 1.6 }, { x: 86, z: 2.6 }, { x: 91, z: -1.6 }] },
];
/** They want him alive (spec 0031): who shouts what once one of them has seen him, and when (seconds after that). */
const AMBUSH_BARKS = [
  { id: 'amb1', text: 'Alive, he said! Take him alive!', at: 0.5 },
  { id: 'amb3', text: "Don't kill him, you idiot!", at: 2.8 },
] as const;
const CAR_STOP_X = 97;
/** Far down the river road, in the fog by the quay (map/layout.ts QUAY_X). */
const CAR_START_X = 165;
/** The car's back door, from the road beside it; and how far past the car he gets while its men are out. */
const BACK_SEAT = { x: CAR_STOP_X + 0.6, z: 0 };
const CAR_BLOCKS_X = CAR_STOP_X + 4.5;
/** Where Hart sits in the car (its own space: front at -z), and his size next to its roof. */
const HART_SEAT = { x: 0.36, y: -0.08, z: 0.35, scale: 0.9 };
/** Hart, in the back seat (public/audio/vo/hart; tools/audio/gen_hart.py). */
const HART_LINE = 'Tom? ...Which one are you?';
const HART_VO = { car: 'audio/vo/hart/which_one_are_you.ogg', trunk: 'audio/vo/hart/which_one_are_you_trunk.ogg' };
/** Along the river road the rain thins from here to nothing at the quay (spec 0042). */
const RAIN_STOPS = { from: QUAY_X - 50, to: QUAY_X - 10 };
const QUAY_LOOK = { x: QUAY_X - 1.6, z: 0 };
/**
 * The getaway (2026-12-19, the user: the car backed down to a dead end "and there is nowhere for it to have
 * escaped"): it backs down the river road and up the ferry's ramp, and she takes it over the river to Dock Seven.
 * Where the car stops on her deck (world x), where her ramp meets the kerb, and when (s, from the car aboard) her ramp
 * comes up, her lines go and she sails; how fast she goes, and how far out she is gone in the fog.
 */
const FERRY_CAR_X = RIVER_FERRY.x + 9.5;
const FERRY_KERB = RIVER_FERRY.x - 2;
const FERRY = { rampUp: 5, linesGo: 7, sails: 8.5, speed: 3.6, accel: 0.3, gone: 170 } as const;

export class Chapter1 implements Chapter {
  readonly guards: GuardSystem;
  private readonly found = new Set<string>();
  private readonly seen = new Set<string>();
  /** What happens once the comic playing now is over. */
  private afterComic: (() => void) | null = null;
  readonly interactables: Interactable[] = [];
  private readonly notes: CaseNote[] = [];
  private objective = '';
  private time = 0;
  private kills = 0;
  private takedowns = 0;
  /** Seconds the back room's bookkeeper has been alerted and alive (spec 0041 O1: at RING_YARD_AFTER he rings the yard). */
  private bookkeeperAlert = 0;
  /** The back room's main switch (spec 0053): seconds the power has been off (null: on), and seconds the roamer has been at the box. */
  private fuseOut: number | null = null;
  private fuseMending = 0;
  /** The wireless: seconds it has left to play, and until it can be turned up again. */
  private radioFor = 0;
  private radioWait = 0;
  /** What a detective notices (spec 0052): the back room's, for now. */
  readonly traces = BACKROOM_TRACES;
  /** The body whose pockets are open (spec 0016), and a clue taken from them, read once they're put away. */
  private searching: Guard | null = null;
  private takenClue: string | null = null;
  private spotted = 0;
  private sinceSpotted = 99;
  private salsUsed = false;
  /** The open conversation (spec 0017), and what has been asked in each. */
  private talk: Talk | null = null;
  /** Behind the bar: whether he is now, the next of the barman's lines, and how long before he says another. */
  private behindBar = false;
  private shooLine = 0;
  private shooWait = 0;
  private readonly asked = new Map<string, Set<string>>();
  private yardHinted = false;
  private riverHinted = 0;
  /** The river gate's parts (found by name once built) and how far it has swung open, 0..1. */
  private riverGate: { chain: THREE.Object3D; leaves: { side: number; o: THREE.Object3D }[] } | null = null;
  private riverGateOpen = 0;
  /** Counts down once he is on Delancey (spec 0037: the game opens at home). */
  private streetHint = 0;
  /** The opening (spec 0037): still in the apartment; something playing that [E] waits for; the radio's bulletin on. */
  private home = true;
  private homeBusy = false;
  private bulletin = false;
  /** The tape hiss under the machine's messages. */
  private hiss = false;
  /** The TV's hum, once it's on (spec 0037 §1b). */
  private tvHum = false;
  /** The alarm clock, ringing as control starts, till he silences it. */
  private alarm = 1.4;
  /** Things to happen a moment from now, in the chapter's time (the machine's tape, the phone). */
  private cues: { at: number; run: () => void }[] = [];
  private disposed = false;
  /**
   * null → not started; 'arriving' → the car drives in; 'hunt' → the four are out looking for him, Hart in the back
   * seat; 'fled' → he opened the door, and the car is going down the river road; 'over' → it is gone in the fog.
   */
  private ambush: null | 'arriving' | 'hunt' | 'fled' | 'over' = null;
  private ambushTime = 0;
  /** How many of AMBUSH_BARKS have been shouted, and when the first of the four saw him (chapter time; -1: not yet). */
  private ambushBarks = 0;
  private ambushSeen = -1;
  /** Hart in the back seat: his sitting clip. */
  private hartMixer: THREE.AnimationMixer | null = null;
  /** The four are all down: said once. */
  private fourDown = false;
  /** At the quay: the rain has stopped (said once); he is looking across the river (the chapter's last seconds). */
  private rainStopped = false;
  private looking = false;
  private car: THREE.Object3D | null = null;
  /** The ferry the car gets away on (map/story-dressing), and seconds since the car was aboard (-1: not yet / gone). */
  private ferry: THREE.Object3D | null = null;
  private ferryTime = -1;
  private ferrySpeed = 0;
  private carLight: THREE.SpotLight | null = null;
  private ended = false;
  private lightsOut = 0;
  private open: { clue: ClueView | null; room: RoomView | null } = { clue: null, room: null };
  /** The objective to go back to once 309 is done with (spec 0027). */
  private before309 = '';
  /** After the clue closes, run this (the manifest starts the ambush). */
  private afterClue: (() => void) | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  constructor(private readonly host: StoryHost) {
    const guardHost: GuardHost = {
      scene: host.scene,
      indoors: () => host.indoors(),
      player: host.player,
      boxes: host.boxes,
      thugs: host.thugs,
      physics: () => host.physics(),
      say: (g, text) => this.guardSays(g, text, true),
      bark: (g, text) => this.guardSays(g, text, false),
      shoot: (g, from, to, hit) => this.guardShoots(g, from, to, hit),
      damagePlayer: (n) => host.damagePlayer(n),
      subduePlayer: (n) => this.subdued(n),
      addEnemy: (e) => host.addEnemy(e),
      removeEnemy: (e) => host.removeEnemy(e),
      spotted: () => {
        if (this.sinceSpotted > 4) this.spotted++;
        this.sinceSpotted = 0;
      },
      peaceBroken: () => this.thought('peaceBroken'),
      litAt: (x, z, y) => host.litAt(x, z, y),
    };
    host.setRain(1); // it rains all night, until the quay (spec 0042)
    this.guards = new GuardSystem(guardHost);
    this.guards.nav = new Nav(() => host.boxes, [STREET_FLOOR, BACKROOM_BOUNDS, TUNNEL_BOUNDS, HOTEL_FLOOR_BOUNDS]);
    for (const s of [...LOOKOUTS, ...YARD_GUARDS, ...BACKROOM_MEN, ...TUNNEL_MEN, ...HOTEL_MEN]) this.guards.spawn(s);
    this.buildInteractables();
    host.sounds.preload([...GUNSHOTS, ...TOMMY, ...PUNCHES.slice(0, 2), ...THUDS.slice(0, 2), DOORS[0]]);
    // The game opens in his apartment (spec 0037), at 23:47, with somebody else's blood on his hands.
    setLateEdition(false); // tonight's ordinary Herald on the stand, until the late edition (spec 0037)
    host.enterRoom('apartment', { ...APARTMENT_SPOTS.arrive, yaw: STAND_UP.view });
    host.player.setCoat(false); // in his shirt sleeves: the coat is over the armchair
    const seat = STAND_UP.seat;
    host.player.standUp(APARTMENT_ORIGIN.x + seat.x, APARTMENT_ORIGIN.z + seat.z, seat.facing, STAND_UP.seconds, STAND_UP.forward);
    this.setObjective(OBJECTIVES.wash);
    this.later(1.2, () => this.thought('wake'));
    host.emit({ type: 'case-notes', notes: [] });
  }

  get prompt(): string | null {
    if (this.ended || !this.host.player.alive || this.host.player.rising) return null;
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
    this.updateHome(dt);
    if (this.cues.length) {
      const due = this.cues.filter((c) => c.at <= this.time);
      if (due.length) {
        this.cues = this.cues.filter((c) => c.at > this.time);
        for (const c of due) c.run();
      }
    }
    // The late edition hits the newsstand (spec 0037): her face on the board and the stack.
    if (!this.seen.has('lateOut') && this.lateOut) {
      this.seen.add('lateOut');
      setLateEdition(true);
    }
    // Past the avenue, once he knows her name (spec 0037).
    if (!this.home && !this.seen.has('notLinden') && this.found.has('lateEdition') && p.x < -78 && Math.abs(p.z) < 12) {
      this.seen.add('notLinden');
      this.thought('notLinden');
    }

    if (this.streetHint > 0) {
      this.streetHint -= dt;
      if (this.streetHint <= 0) this.thought('streetHint');
    }
    // (On the street only: the rooms stand far off to the north, some of them, Morelli's among them, at the yard's x.)
    const outside = p.z > -100;
    if (!this.yardHinted && outside && p.x > YARD_X - 6) {
      this.yardHinted = true;
      this.thought('yardHint');
    }
    // 309 (spec 0027): shooting on the floor before he gets in, and whoever keeps the log burns it.
    if (!this.seen.has('in309') && !this.seen.has('logBurnt') && this.guards.guards.some((g) => HOTEL_MEN.some((s) => s.id === g.spec.id) && g.alive && g.state === 'alert')) {
      this.seen.add('logBurnt');
      this.thought('logBurnt');
    }
    this.updateBookkeeper(dt);
    this.updateBackroomTools(dt);
    // Into 305 for the first time (spec 0026).
    const r305 = HOTEL_FLOOR_SPOTS.eye;
    if (!this.seen.has('in305') && Math.abs(p.x - (r305.x + 1.0)) < 2.7 && p.z > r305.z - 4.2 && p.z < r305.z + 1.0) {
      this.seen.add('in305');
      this.thought('room305');
    }
    if (outside && p.x > YARD_X + 1 && this.objective !== OBJECTIVES.yard && !this.found.has('manifest')) this.setObjective(OBJECTIVES.yard);

    // The river gate stays shut to him until the yard has given up what it hides and the car has come and gone, and
    // (spec 0031) until he has been where Hart went first: 305's notebook, or inside 309.
    if (!this.riverOpen && p.x > END + 0.8 && Math.abs(p.z) < 4) {
      this.host.player.limitX(END + 0.8);
      this.riverHinted -= dt;
      if (this.riverHinted <= 0) {
        this.riverHinted = 8;
        this.thought(this.ambush ? 'riverBusy' : 'riverNotYet');
      }
    }
    this.updateRiverGate(dt);
    // While the four are out, the car stands across the river road: no way past it (spec 0042).
    if (this.ambush === 'hunt' && p.x > CAR_BLOCKS_X) this.host.player.limitX(CAR_BLOCKS_X);
    // After it, down the river road: the rain thins and, at the quay, stops. For the first time tonight.
    if (this.ambush === 'fled' || this.ambush === 'over') {
      const k = THREE.MathUtils.clamp((p.x - RAIN_STOPS.from) / (RAIN_STOPS.to - RAIN_STOPS.from), 0, 1);
      this.host.setRain(1 - k);
      if (k >= 1 && !this.rainStopped) {
        this.rainStopped = true;
        this.thought('rainStops');
      }
    }

    this.updateBehindBar(dt, p.x, p.z);
    this.updateGunsmith(dt, p.x, p.z);
    this.updateAmbush(dt);
    this.updateFerry(dt);
  }

  /**
   * The back room's stake (spec 0041 O1, its version of 309's burnt log): the bookkeeper, alive and alerted for
   * RING_YARD_AFTER seconds in all, rings the yard on the field telephone, and the yard's men give no warning after.
   */
  private updateBookkeeper(dt: number): void {
    if (this.seen.has('roomRang')) return;
    const g = this.guards.guards.find((x) => x.spec.id === 'counter' && x.spec.role === 'room');
    if (!g?.alive || g.state !== 'alert') return;
    this.bookkeeperAlert += dt;
    if (this.bookkeeperAlert < RING_YARD_AFTER) return;
    this.seen.add('roomRang');
    this.guards.yardWarned = true;
    this.host.emit({ type: 'note', text: 'SOMEBODY RANG THE YARD' });
  }

  /** The back room's fuse box and wireless (spec 0053). */
  private updateBackroomTools(dt: number): void {
    const T = BACKROOM_TOOLS;
    if (this.radioWait > 0) this.radioWait -= dt;
    if (this.radioFor > 0) {
      this.radioFor -= dt;
      // Somebody got to it, or it has played long enough: off.
      const R = BACKROOM_SPOTS.radio;
      const reached = this.guards.guards.some((g) => g.alive && g.spec.role === 'room' && Math.hypot(g.enemy.position.x - R.x, g.enemy.position.z - R.z) < 1.6);
      if (reached || this.radioFor <= 0) {
        this.radioFor = 0;
        this.host.sounds.stop('radio');
      }
    }
    if (this.fuseOut === null) return;
    this.fuseOut += dt;
    const r = this.guards.guards.find((g) => g.spec.id === 'aisle' && g.spec.role === 'room');
    if (!r?.alive || !r.unaware) return; // nobody to mend it: the dark stays
    const F = BACKROOM_SPOTS.fuse;
    const e = r.enemy.position;
    if (Math.hypot(e.x - F.x, e.z - F.z) < 1.4) {
      // At the box: he stands there with it a moment, and the bulbs come back.
      r.pause = Math.max(r.pause, 0.5);
      this.fuseMending += dt;
      if (this.fuseMending < T.fuseMend) return;
      this.fuseOut = null;
      this.host.backroomPower(true);
      this.host.sounds.play(pick(SFX.pickup), 0.4);
      this.guardSays(r, 'Damn fuses.', true);
      return;
    }
    this.fuseMending = 0;
    // After a while in the dark he goes to it, round the shelving (story/nav.ts).
    if (this.fuseOut > T.fuseNoticed && r.state !== 'walk') {
      r.target = { x: F.x, z: F.z + 0.6 };
      r.setState('walk');
      this.guardSays(r, 'Fuse again. I got it.', true);
    }
  }

  /** The river gate: chained shut until the river road opens to him, then its leaves swing back (and stay so). */
  private updateRiverGate(dt: number): void {
    if (this.riverGateOpen >= 1) return;
    if (!this.riverGate) {
      const scene = this.host.scene;
      const chain = scene.getObjectByName(RIVER_GATE_CHAIN);
      const leaves = [-1, 1].map((side) => ({ side, o: scene.getObjectByName(RIVER_GATE_LEAF + side) }));
      if (!chain || leaves.some((l) => !l.o)) return;
      this.riverGate = { chain, leaves: leaves.map((l) => ({ side: l.side, o: l.o! })) };
    }
    if (!this.riverOpen) return;
    if (this.riverGate.chain.visible) {
      // The chain drops and the leaves swing: heard from up the street.
      this.riverGate.chain.visible = false;
      this.host.sounds.playAt(pick(DOORS), END + 0.5, 0, 0.7);
    }
    this.riverGateOpen = Math.min(1, this.riverGateOpen + dt / RIVER_GATE_SWING);
    const k = 1 - (1 - this.riverGateOpen) ** 2; // eases to a stop
    for (const { side, o } of this.riverGate.leaves) {
      o.rotation.y = riverGateYaw(side, false) + (riverGateYaw(side, true) - riverGateYaw(side, false)) * k;
    }
  }

  /** Round behind the Last Call's counter: the barman, friendly, sends him back to the customers' side. */
  private updateBehindBar(dt: number, x: number, z: number): void {
    this.shooWait -= dt;
    const B = BEHIND_BAR;
    const inside = x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1;
    // Once on the way in, and again if he stays put; not while they're talking.
    if (inside && !this.talk && (!this.behindBar || this.shooWait <= -6) && this.shooWait <= 0) {
      const text = BARMAN_SHOO[this.shooLine++ % BARMAN_SHOO.length];
      this.say('THE BARMAN', text, streetVoice('barman', text), 1.3, 0, 'barman', BAR_SPOTS.barman, 14);
      this.shooWait = 6;
    }
    this.behindBar = inside;
  }

  /** [E] pressed. */
  interact(): void {
    if (this.ended || this.host.player.rising) return;
    this.alarm = Math.min(this.alarm, 0.01); // the first thing he does is shut the clock up
    const it = this.nearest();
    if (it?.prompt()) it.use();
  }

  /** [F] pressed. */
  takedown(): void {
    if (this.host.player.rising) return;
    const g = this.guards.tryTakedown();
    if (!g) return;
    this.takedowns++;
    this.kills++;
    this.rollLoot(g, true);
    this.host.addXp(this.host.killXp(g.enemy, true));
    // One of the four, at random, each with its own fall on him (spec 0040): lined up so the blow lands. Kept only if it
    // stays clear of the walls (spec 0041 E2), else the zombie punch, which ends where it starts.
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
    setTimeout(() => this.host.sounds.play(pick(PUNCHES), 0.8), hit);
    setTimeout(() => this.host.sounds.play(pick(THUDS), 0.7), hit + 120);
    const at = e.position;
    setTimeout(() => this.host.sounds.playAt(pick(SFX.bodyFall), at.x, at.z, 0.8), hit + TAKEDOWN_LANDS * 1000);
    setTimeout(() => this.host.effects.bloodPool(at), hit + TAKEDOWN_LANDS * 1000 + 300); // spec 0014
    setTimeout(() => this.host.emit({ type: 'hit', kill: true }), hit);
    if (g.spec.carries) setTimeout(() => this.thought('pocket'), (c.thomasWait + c.seconds) * 1000);
  }

  /** A clear line at knee height from (ax, az) to (bx, bz) and 0.3 m on past it: room for a man to end up there (E2). */
  private clearLine(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const k = d > 1e-6 ? (d + TAKEDOWN_CLEAR) / d : 1;
    return hasLineOfSight(clearFrom.set(ax, 0.5, az), clearTo.set(ax + (bx - ax) * k, 0.5, az + (bz - az) * k), this.host.boxes);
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
      this.officeLead();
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
    this.disposed = true;
    this.guards.dispose();
    if (this.car) this.host.scene.remove(this.car);
    this.car = null;
    // The ferry back at her stage, as the map has her.
    const f = this.ferry;
    if (f) {
      f.position.x = RIVER_FERRY.x;
      f.visible = true;
      const ramp = f.getObjectByName(RIVER_FERRY.ramp);
      if (ramp && this.rampDown !== null) ramp.rotation.z = this.rampDown;
      const lines = f.getObjectByName(RIVER_FERRY.lines);
      if (lines) lines.visible = true;
    }
    for (const pile of this.rockMeshes) this.host.scene.remove(pile);
    const first = this.rockMeshes[0]?.children[0] as THREE.Mesh | undefined;
    first?.geometry.dispose();
    (first?.material as THREE.Material | undefined)?.dispose();
    this.rockMeshes.length = 0;
  }

  // ---------------------------------------------------------------- the street's things

  private buildInteractables(): void {
    const S = STORY_SPOTS;
    const add = (id: string, at: { x: number; z: number }, radius: number, prompt: () => string | null, use: () => void) =>
      this.interactables.push({ id, x: at.x, z: at.z, radius, prompt, use });
    // The door's lookout keeps it shut while he stands at it: whistled off (spec 0031 beat 9) or dead, it's open.
    const alleyGuard = () =>
      this.guards.guards.find(
        (g) =>
          g.spec.id === 'alley' &&
          g.alive &&
          g.role === 'lookout' &&
          Math.hypot(g.enemy.position.x - g.spec.x, g.enemy.position.z - g.spec.z) < ALLEY_POST_REACH,
      );

    add('agency', S.agencyDoor, 1.9, () => 'ENTER PIERCE & HART', () => {
      this.host.sounds.play(pick(DOORS), 0.6);
      this.host.enterRoom('office');
      // The first time: somebody's in there (the comic, public/cutscenes/office_intruder), and gone by the window.
      if (!this.seen.has('intruder')) {
        this.seen.add('intruder');
        this.afterComic = () => {
          this.thought('intruder');
          this.officeLead();
        };
        this.host.showComic('office_intruder');
      }
    });

    // The office (spec 0015): what the painted room's hotspots were.
    const O = OFFICE_SPOTS;
    add('officeExit', O.streetDoor, 1.3, () => 'BACK TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.6);
      this.host.leaveRoom();
      this.officeLead();
    });
    const sight = (id: string, spot: { x: number; z: number }, radius: number, label: string) =>
      add(id, spot, radius, () => label, () => this.look(id, CLUES[id] ?? SIGHTS[id]));
    sight('cabinet', O.cabinet, 1.1, 'THE FILING CABINET');
    sight('map', O.map, 0.95, 'THE CITY MAP');
    sight('message', O.message, 0.95, 'THE ANSWERING MACHINE');
    sight('desk', O.desk, 0.95, "HART'S DESK");
    sight('bottle', O.bottle, 0.85, "HART'S BOTTLE");
    // Hart's door: the intruder's pick broke in it; the spare key's at the Last Call.
    add('hartsDoor', O.hartsDoor, 1.3, () => (this.seen.has('hartsKey') ? "UNLOCK HART'S ROOM" : "HART'S ROOM"), () => {
      if (!this.seen.has('hartsKey')) return this.look('hartsLock', SIGHTS['hartsLock']);
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('hartsRoom');
      if (!this.seen.has('inHartsRoom')) {
        this.seen.add('inHartsRoom');
        this.thought('hartsRoomIn');
      }
    });
    this.hartsRoomInteractables(add);
    this.homeInteractables(add);
    add('poster', S.poster, 2, () => 'READ THE POSTER', () => this.look('poster', CLUES['poster']));
    add('gunsmith', S.gunsmithDoor, 1.9, () => 'MORELLI & SONS · GUNSMITH', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('gunsmith');
      this.shopLinger = 45;
      if (!this.seen.has('inGunsmith')) {
        this.seen.add('inGunsmith');
        this.morelli(MORELLI.walkIn);
      }
    });
    this.gunsmithInteractables(add, sight);
    add('alleyDoor', S.alleyDoor, 1.8, () => (alleyGuard() ? null : this.found.has('alley') ? 'TRY THE DOOR' : 'LISTEN AT THE DOOR'), () => {
      if (!this.found.has('alley')) return this.look('alley', CLUES['alley']);
      // Listened once: the bolt's off now, the men inside think the street is theirs.
      this.host.sounds.play(pick(DOORS), 0.35);
      this.host.enterRoom('backroom');
      if (!this.seen.has('inBackroom')) {
        this.seen.add('inBackroom');
        this.thought('backroomIn');
        if (this.objective === OBJECTIVES.room) this.setObjective(OBJECTIVES.backroom); // the room found (spec 0041 O0)
      }
    });
    this.backroomInteractables(add, sight);
    this.flatInteractables(add, sight);
    this.barInteractables(add, sight);
    this.hotelInteractables(add, sight);
    this.rockPiles(add);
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
    add('hotel', S.hotelDoor, 1.9, () => 'THE RIVERSIDE HOTEL', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('hotel');
      if (!this.seen.has('inHotel')) {
        this.seen.add('inHotel');
        this.thought('hotelIn');
      }
    });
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
    // The drop ladder: pulled down once (it stays down), then climbed (W up, S down); at the landing, in at the window.
    const ladder = this.host.fireLadder;
    add('fireEscape', FIRE_ESCAPE, 1.4, () => {
      if (this.host.player.climbing) return null;
      if (this.seen.has('ladder') && !ladder.down) ladder.lower(true); // pulled on an earlier visit
      return this.seen.has('ladder') ? 'CLIMB THE FIRE ESCAPE' : 'PULL DOWN THE LADDER';
    }, () => {
      if (!this.seen.has('ladder')) {
        this.seen.add('ladder');
        ladder.lower();
        this.host.sounds.play(pick(DOORS), 0.35);
        return;
      }
      const C = LADDER_CLIMB;
      this.host.player.startClimb(C.x, C.z, C.facing, C.top, () => {
        this.host.sounds.play(pick(DOORS), 0.3);
        this.host.enterRoom('flat');
        if (!this.seen.has('inFlat')) {
          this.seen.add('inFlat');
          this.thought('flatIn');
        }
      });
    });
    // The Herald (spec 0037): once he's been through the Riverside, the late edition is out, her face on the front page.
    add('paper', S.newsStand, 2.2, () => (this.lateOut ? 'THE LATE EDITION' : 'TAKE A PAPER'), () =>
      this.lateOut ? this.look('lateEdition', CLUES['lateEdition']) : this.look('paper', SIGHTS['paper']),
    );
    add('manifest', MACHINE_PARTS[0], 2.4, () => (this.found.has('manifest') ? null : 'READ THE MANIFEST'), () => {
      this.afterClue = () => this.startAmbush();
      this.look('manifest', CLUES['manifest']);
    });
    // The black car's back door (spec 0042): Hart. Not with one of the four on him.
    add('backSeat', BACK_SEAT, 2.6, () => (this.ambush === 'hunt' && this.car && !this.hunted ? 'OPEN THE BACK DOOR' : null), () => {
      this.host.sounds.play(DOORS[0], 0.6);
      this.afterComic = () => this.carFlees();
      this.host.showComic('passenger');
    });
    // The quay, at the end of the river road: Dock Seven across the water, and the chapter's last words.
    add('quay', QUAY_LOOK, 3.4, () => ((this.ambush === 'fled' || this.ambush === 'over') && !this.looking ? 'LOOK ACROSS THE RIVER' : null), () => {
      this.looking = true;
      this.host.setRain(0);
      this.thought('quay');
      this.later(11, () => this.end('THE RIVER ROAD'));
    });
    // The collection slip (spec 0031), dropped in the road if the man who had it got back in the car.
    add('slip', SLIP_ROAD, 1.4, () => (this.seen.has('slipDropped') && !this.found.has('slip') ? 'A SLIP OF PAPER' : null), () => {
      this.host.sounds.play(pick(SFX.pickup), 0.3);
      this.look('slip', CLUES['slip']);
    });
  }

  // ---------------------------------------------------------------- the rooms off the street (spec 0025)

  /** The Eye's back room: the cork board (a clue), the open crate, the ledger, the cash on the card table, the way out. */
  /**
   * Loose rocks (2026-12-18): broken kerb and brick by the alley, the yard and the back room's door. [E] fills his
   * pockets (ROCK.max); hold G to throw one. A pile never runs out: one mesh of a few stones each, sharing one material.
   */
  private rockPiles(add: AddInteractable): void {
    const stone = new THREE.MeshStandardMaterial({ color: 0x55524b, roughness: 0.95 });
    const geo = new THREE.DodecahedronGeometry(1);
    for (const [i, at] of ROCK_PILES.entries()) {
      const pile = new THREE.Group();
      pile.name = `rockPile${i}`;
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
      add(`rocks${i}`, at, 1.1, () => 'PICK UP ROCKS', () => this.host.pocket({ kind: 'rock', amount: ROCK.max }));
    }
  }

  private readonly rockMeshes: THREE.Object3D[] = [];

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
    const plate = () => (!this.seen.has('trapdoor') ? 'THE FLOOR PLATE' : this.seen.has('plateOpen') ? 'DOWN THE TRAPDOOR' : this.seen.has('plateKey') ? 'UNLOCK THE PLATE' : 'THE PADLOCK');
    add('trapdoor', B.trapdoor, 1.1, plate, () => {
      if (!this.seen.has('trapdoor')) return this.look('trapdoor', SIGHTS['trapdoor']);
      if (!this.seen.has('plateOpen')) {
        if (!this.seen.has('plateKey')) {
          // Locked (spec 0053): the way down is somebody's key.
          this.host.sounds.play(pick(SFX.hitMetal), 0.25);
          this.host.emit({ type: 'note', text: 'PADLOCKED' });
          this.say('THOMAS', 'A padlock the size of my fist. Somebody in here carries the key. A man like the Eye keeps a spare.', null);
          this.setObjective(OBJECTIVES.plateKey);
          return;
        }
        this.seen.add('plateOpen');
        this.host.backroomProp('padlock', false);
        this.host.sounds.play(pick(SFX.pickup), 0.5);
        this.host.emit({ type: 'note', text: 'THE PLATE IS OPEN' });
        return;
      }
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('tunnel');
      // The room found, and the way its crates go: on down the line.
      if (this.objective === OBJECTIVES.room || this.objective === OBJECTIVES.backroom || this.objective === OBJECTIVES.plateKey) this.setObjective(OBJECTIVES.docks);
      if (!this.seen.has('inTunnel')) {
        this.seen.add('inTunnel');
        this.thought('tunnelIn');
      }
    });
    this.tunnelInteractables(add, sight);
    // The trench gun on the rack (spec 0031): his shotgun, in the story.
    add('gunRack', B.gunRack, 1.0, () => (this.host.owns('shotgun') ? null : 'TAKE THE TRENCH GUN'), () => {
      this.host.sounds.play(pick(SFX.pickup), 0.5);
      this.host.pocket({ kind: 'gun', amount: 1, weapon: 'shotgun' });
      const prop = this.host.scene.getObjectByName('trenchGunProp'); // off the rack, if the room has one
      if (prop) prop.visible = false;
    });
    add('cash', B.cash, 1.0, () => (this.seen.has('cashTaken') ? null : 'TAKE THE CASH'), () => {
      this.seen.add('cashTaken');
      this.host.pocket({ kind: 'money', amount: 40 });
      this.host.takeBackroomCash();
      this.host.sounds.play(pick(SFX.coins), 0.5);
      this.host.emit({ type: 'gain', text: '$40', icon: '/ui/loot/loot_money.png' });
      this.thought('cash');
    });
    // Spec 0053: the key, two ways; the fuse box; the wireless; three places to hide; the coal chute.
    const gotKey = (how: string) => {
      this.seen.add('plateKey');
      this.host.sounds.play(pick(SFX.pickup), 0.5);
      this.host.emit({ type: 'gain', text: how, icon: '/ui/loot/loot_money.png' });
      if (this.objective === OBJECTIVES.plateKey) this.setObjective(OBJECTIVES.backroom);
    };
    add('brKeyBoard', B.keyBoard, 1.0, () => (this.seen.has('plateKey') || this.seen.has('spareTaken') ? null : 'TAKE THE SPARE KEY'), () => {
      this.seen.add('spareTaken');
      this.host.backroomProp('spareKey', false);
      gotKey('THE SPARE KEY');
    });
    // The foreman's own: lifted off his belt from behind, crouched, while he suspects nothing; or taken once he is down.
    const foreman = () => this.guards.guards.find((g) => g.spec.id === 'foreman' && g.spec.role === 'room');
    const host = this.host;
    const liftable = (): string | null => {
      const f = foreman();
      if (!f || this.seen.has('plateKey')) return null;
      if (!f.enemy.alive) return 'TAKE HIS KEYS';
      const p = host.player;
      const dx = p.position.x - f.enemy.position.x;
      const dz = p.position.z - f.enemy.position.z;
      const behind = dx * -Math.sin(f.enemy.facing) + dz * -Math.cos(f.enemy.facing) < 0;
      return f.unaware && f.notice < 0.3 && p.crouching && behind && Math.hypot(dx, dz) < BACKROOM_TOOLS.lift ? 'LIFT HIS KEYS' : null;
    };
    this.interactables.push({
      id: 'brForemanKeys',
      get x() {
        return foreman()?.enemy.position.x ?? 0;
      },
      get z() {
        return foreman()?.enemy.position.z ?? 0;
      },
      radius: 1.5,
      prompt: liftable,
      use: () => {
        const lifted = foreman()?.enemy.alive === true;
        gotKey("THE FOREMAN'S KEYS");
        if (lifted) this.host.addXp(XP.takedownBonus);
      },
      meshes: [],
    });
    add('brFuse', B.fuse, 1.0, () => (this.fuseOut === null ? 'PULL THE MAIN SWITCH' : null), () => {
      this.fuseOut = 0;
      this.fuseMending = 0;
      this.host.backroomPower(false);
      this.host.sounds.play(pick(SFX.hitMetal), 0.35);
      this.host.emit({ type: 'note', text: 'THE LIGHTS GO OUT' });
    });
    add('brRadio', B.radio, 1.0, () => (this.radioWait > 0 ? null : 'TURN THE WIRELESS UP'), () => {
      this.radioFor = BACKROOM_TOOLS.radioPlays;
      this.radioWait = BACKROOM_TOOLS.radioAgain;
      this.host.sounds.play(RADIO_SONG, 0.4, 0, 0, 'radio');
      this.guards.hearNoise(B.radio.x, B.radio.z, BACKROOM_TOOLS.radioHeard, 'punch');
      this.host.emit({ type: 'note', text: 'THE WIRELESS BLARES' });
    });
    const hide = (id: string, spot: { x: number; z: number }, label: string) =>
      add(id, spot, 1.0, () => (host.player.hidden ? 'STEP OUT' : this.guards.awareness() === 'combat' ? null : label), () => {
        host.sounds.play(pick(DOORS), 0.25);
        host.player.setHidden(!host.player.hidden);
        if (host.player.hidden) host.emit({ type: 'note', text: 'HIDDEN' });
      });
    hide('brLocker', B.locker, 'HIDE IN THE LOCKER');
    hide('brHideCrate', B.hideCrate, 'HIDE IN THE CRATE');
    hide('brTarp', B.tarp, 'UNDER THE TARP');
    const crawl = (id: string, from: { x: number; z: number }, to: Spot, label: string) =>
      add(id, from, 1.0, () => (this.guards.awareness() === 'combat' ? null : label), () => {
        host.sounds.play(pick(DOORS), 0.3);
        host.fade('', 1.1, () => host.enterRoom('backroom', to));
      });
    crawl('brChuteTop', B.chuteTop, B.chuteFoot, 'DOWN THE COAL CHUTE');
    crawl('brChuteFoot', B.chuteFoot, B.chuteTop, 'BACK UP THE CHUTE');
    // The counting room and the tin shop (spec 0041).
    add('brPhone', B.phone, 1.0, () => 'THE FIELD TELEPHONE', () => {
      const id = this.seen.has('roomRang') ? 'brPhoneRang' : 'brPhone';
      this.look(id, SIGHTS[id]);
    });
    sight('brTinning', B.tinning, 1.1, 'THE PACKING BENCH');
    add('brCashBox', B.cashBox, 0.9, () => (this.seen.has('cashBoxTaken') ? null : 'OPEN THE CASH BOX'), () => {
      this.seen.add('cashBoxTaken');
      this.host.pocket({ kind: 'money', amount: 25 });
      this.host.sounds.play(pick(SFX.coins), 0.5);
      this.host.emit({ type: 'gain', text: '$25', icon: '/ui/loot/loot_money.png' });
      this.thought('cashBox');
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
    // The shaft window: first he sees the plank, then he goes out on it.
    add('plankWindow', F.shaftWindow, 1.0, () => (this.seen.has('plank') ? 'OUT ONTO THE PLANK' : 'THE BEDROOM WINDOW'), () => {
      if (!this.seen.has('plank')) return this.look('plank', SIGHTS['plank']);
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('shaft');
      if (!this.seen.has('inShaft')) {
        this.seen.add('inShaft');
        this.thought('shaftIn');
      }
    });
    this.tenementInteractables(add, sight);
    add('dresser', F.dresser, 1.0, () => (this.seen.has('dresserSearched') ? null : 'SEARCH THE DRESSER'), () => {
      this.seen.add('dresserSearched');
      this.host.pocket({ kind: 'money', amount: 12 });
      this.host.emit({ type: 'gain', text: '$12', icon: '/ui/loot/loot_money.png' });
      // Under the socks with the money, where he went (spec 0031): the card first, then the rent money.
      this.afterClue = () => this.thought('dresser');
      this.look('unionCard', SIGHTS['unionCard']);
    });
  }

  /** The rest of the way through the Tenement: the plank, 2B, the hall, the stairs down and the street door. */
  private tenementInteractables(add: AddInteractable, sight: AddSight): void {
    const P = SHAFT_SPOTS;
    const B = FLAT2_SPOTS;
    const H = HALL_SPOTS;
    add('shaftBack', P.westWindow, 0.8, () => 'BACK IN THROUGH 2A', () => {
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('flat', FLAT_SPOTS.fromShaft);
    });
    add('shaftAcross', P.eastWindow, 0.8, () => 'IN THROUGH THE WINDOW', () => {
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('flat2');
      if (!this.seen.has('inFlat2')) {
        this.seen.add('inFlat2');
        this.thought('flat2In');
      }
    });
    add('flat2Window', B.window, 1.0, () => 'BACK ONTO THE PLANK', () => {
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('shaft', SHAFT_SPOTS.east);
    });
    add('flat2Door', B.door, 1.0, () => 'OUT TO THE HALL', () => {
      this.host.sounds.play(pick(DOORS), 0.4);
      this.host.enterRoom('hall', H.from2B);
      if (!this.seen.has('inHall')) {
        this.seen.add('inHall');
        this.thought('hallIn');
      }
    });
    sight('machine', B.machine, 1.0, 'THE SEWING MACHINE');
    sight('bootprints', B.bootprints, 1.0, 'THE BOOT PRINTS');
    sight('soldier', B.photo, 0.9, 'THE PHOTOGRAPH');
    add('hallStairs', H.stairs, 1.1, () => 'DOWN TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.leaveRoom();
    });
    add('door2B', H.door2B, 0.9, () => 'INTO 2B', () => {
      this.host.sounds.play(pick(DOORS), 0.4);
      this.host.enterRoom('flat2', FLAT2_SPOTS.fromHall);
    });
    sight('door2A', H.door2A, 0.9, 'FLAT 2A');
    add('tenementDoor', TENEMENT_DOOR, 1.4, () => 'INTO THE TENEMENT', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('hall');
    });
  }

  /** The Riverside (spec 0026): the lobby's people and things, the ride up, the third floor and 305. */
  private hotelInteractables(add: AddInteractable, sight: AddSight): void {
    const L = HOTEL_SPOTS;
    const F = HOTEL_FLOOR_SPOTS;
    add('hotelExit', L.streetDoor, 1.3, () => 'BACK TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.leaveRoom();
    });
    add('clerk', L.desk, 1.2, () => 'TALK TO THE CLERK', () => this.startTalk(this.clerkTalk()));
    add('register', L.register, 0.9, () => 'THE REGISTER', () => this.look('register', CLUES['register']));
    sight('h_keys', L.keyRack, 0.9, 'THE KEY RACK');
    sight('h_switch', L.switchboard, 0.9, 'THE SWITCHBOARD');
    add('bellhop', L.bellhop, 1.3, () => 'TALK TO THE BELLHOP', () => this.startTalk(this.bellhopTalk()));
    add('lady', L.lady, 1.4, () => 'TALK TO THE LADY', () => this.startTalk(this.ladyTalk()));
    add('elevator', L.elevator, 1.3, () => 'THE ELEVATOR', () => this.startTalk(this.operatorTalk()));
    add('hotelStairs', L.stairs, 1.3, () => 'TAKE THE STAIRS', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('hotel3', F.fromStairs);
      if (!this.seen.has('hotelStairs')) {
        this.seen.add('hotelStairs');
        this.thought('hotelStairs');
      }
    });
    sight('h_mail', L.mailChute, 0.9, 'THE MAIL CHUTE');
    sight('h_booth', L.phoneBooth, 1.1, 'THE TELEPHONE BOOTH');
    sight('h_letter', L.writingDesk, 1.0, 'THE WRITING DESK');
    sight('h_painting', L.painting, 1.4, 'THE PAINTING');
    // Upstairs.
    add('elevatorDown', F.elevator, 1.2, () => 'RING FOR THE ELEVATOR', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.setElevator(1);
      this.host.enterRoom('hotel', L.elevator);
    });
    add('stairsDown', F.stairs, 1.1, () => 'DOWN THE STAIRS', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.enterRoom('hotel', L.stairs);
    });
    sight('h_door', F.door305, 1.0, 'THE DOOR OF 305');
    sight('h_eye', F.eye, 1.1, 'THE EYE');
    sight('h_prints', F.footprints, 1.0, 'FOOTPRINTS');
    sight('h_dresser', F.dresser, 1.0, 'THE DRESSER');
    sight('h_wardrobe', F.wardrobe, 1.0, 'THE WARDROBE');
    sight('h_lamp', F.lamp, 0.8, 'THE LAMP');
    sight('h_sink', F.sink, 0.9, 'THE SINK');
    sight('h_tray', F.tray, 1.0, 'ROOM SERVICE');
    sight('h_phone', F.housePhone, 0.9, 'THE HOUSE PHONE');
    // 309 (spec 0027): locked, the pass key on the man in the hall; lift it from behind, or take it off him.
    add('liftKey', F.door305, 99, () => (this.liftable() ? 'LIFT THE PASS KEY' : null), () => {
      const g = this.liftable();
      if (!g) return;
      this.host.sounds.play(pick(SFX.pickup), 0.25);
      this.host.addXp(XP.talk);
      this.look('passKey', CLUES['passKey']);
      if (this.objective !== OBJECTIVES.passKey) this.before309 = this.objective;
      this.setObjective(OBJECTIVES.room309);
    });
    add('door309', F.door309, 1.0, () => (this.found.has('passKey') ? 'UNLOCK 309' : 'THE DOOR OF 309'), () => {
      if (!this.found.has('passKey')) {
        this.thought('locked309');
        if (this.objective !== OBJECTIVES.room309 && this.objective !== OBJECTIVES.passKey) {
          this.before309 = this.objective;
          this.setObjective(OBJECTIVES.passKey);
        }
        return;
      }
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('hotel3', F.inside309);
      if (!this.seen.has('in309')) {
        this.seen.add('in309');
        this.thought(this.seen.has('logBurnt') ? 'in309Late' : 'in309');
        if (this.before309 && (this.objective === OBJECTIVES.room309 || this.objective === OBJECTIVES.passKey)) this.setObjective(this.before309);
        this.hotelLead(); // after the car, with 309 done: on to the river
      }
    });
    add('exit309', F.exit309, 0.8, () => 'BACK TO THE CORRIDOR', () => {
      this.host.sounds.play(pick(DOORS), 0.25);
      this.host.enterRoom('hotel3', { ...F.door309, yaw: 0 });
    });
    add('watchLog', F.watchLog, 1.0, () => (this.seen.has('logBurnt') ? 'THE WASTE BIN' : 'THE WATCH LOG'), () =>
      this.seen.has('logBurnt') ? this.look('ashes', SIGHTS['ashes']) : this.look('watchLog', CLUES['watchLog']),
    );
    sight('photos309', F.photos309, 1.1, 'THE PHOTOGRAPHS');
    sight('binoculars', F.binoculars, 0.9, 'THE BINOCULARS');
    sight('phone309', F.phone309, 0.9, 'THE FIELD TELEPHONE');
    add('envelope', F.envelope, 0.9, () => (this.seen.has('envelope') ? null : 'THE COAT ON THE HOOK'), () => {
      this.seen.add('envelope');
      this.host.pocket({ kind: 'money', amount: 30 });
      this.host.sounds.play(pick(SFX.coins), 0.5);
      this.host.emit({ type: 'gain', text: '$30', icon: '/ui/loot/loot_money.png' });
      this.thought('envelope');
    });
    add('maid', F.maidCart, 1.5, () => 'TALK TO THE MAID', () => this.startTalk(this.maidTalk()));
    add('underBed', F.underBed, 1.0, () => (this.found.has('notebook') ? null : 'LOOK UNDER THE BED'), () => {
      this.look('notebook', CLUES['notebook']);
    });
    add('hotelWindow', F.window, 1.1, () => 'OUT THE WINDOW', () => {
      this.host.sounds.play(pick(DOORS), 0.3);
      this.host.leaveRoom();
      if (!this.seen.has('hotelWindow')) {
        this.seen.add('hotelWindow');
        this.thought('hotelWindow');
      }
    });
  }

  /** The man in the hall, if Thomas is right behind him and he hasn't noticed: his pockets are in reach. */
  private liftable(): Guard | null {
    const g = this.guards.guards.find((x) => x.spec.id === 'hall');
    if (!g?.alive || !g.unaware || this.found.has('passKey')) return null;
    const p = this.host.player.position;
    const e = g.enemy;
    const dx = p.x - e.position.x;
    const dz = p.z - e.position.z;
    const d = Math.hypot(dx, dz);
    return d < 1.5 && (-Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / (d || 1) < -0.3 ? g : null;
  }

  private clerkTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE CLERK', text, voice: streetVoice('clerk', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'clerk',
      title: 'THE NIGHT CLERK',
      sub: 'Thin and grey, sleeve garters, a pen. He finishes the line he is writing before he looks up.',
      choices: [
        { id: 'room', label: '"I need a room."', reply: [he("We're full, sir. We're full every night."), he('Nobody checks out of the Riverside. They just stop coming down.')] },
        {
          id: '305',
          label: '"Who\'s in three-oh-five?"',
          reply: [
            he('A young lady. Miss Vale. Paid a week in cash and never once came down for breakfast.'),
            he('Her cousins went up an hour ago. Two of them. They knew the room without asking.'),
            me("Cousins. With red armbands, I'd bet."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'hart',
          label: '"A big man, grey hat, kind face. Was he here?"',
          reply: [
            he('Four nights running. In the armchair by the window, reading the same newspaper.'),
            he("He asked after the young lady. Then one night he took the stairs instead of the elevator, and I didn't see him come down."),
            me('Hart went up there. And from there he went to the docks.'),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'key',
          label: '"I\'ll need the key to three-oh-five."',
          reply: [he("The hook's been empty a week, sir. Since before the cousins. They didn't need a key."), he("I didn't give it to them. I want you to know that.")],
        },
        {
          id: 'shaking',
          label: '"You\'re shaking, friend."',
          charisma: 2,
          reply: [
            he("Thirty-one years at this desk. Every morning the tone goes, and I go home, and I can't remember the walk."),
            he("Last week I found a key from this rack in my day coat. Three-oh-five. I don't know how it got there."),
            me("Nobody remembers the day, friend. That's what the day is for."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
      ],
    };
  }

  private bellhopTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE BELLHOP', text, voice: streetVoice('bellhop', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'bellhop',
      title: 'THE BELLHOP',
      sub: 'Nineteen, freckles, a pillbox cap. His eyes go to your hands before your face.',
      choices: [
        {
          id: 'bag',
          label: '"Can you carry something for me?"',
          reply: [he("Sure thing, mister. Where's your bag?"), me('I travel light.'), he('Everybody in this town travels light. Some go up light and come down lighter.')],
        },
        {
          id: 'cousins',
          label: '"The two who went up. Which way did they go?"',
          reply: [
            he("Not the elevator. Mr. Pruitt would've seen their faces. They took the stairs, two at a time."),
            he("One of them stayed in the hall up there. Smoking. He's still up there."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'tip',
          label: '[TIP HIM · $1]',
          when: () => this.host.cash() >= 1,
          reply: [
            he('Thanks, mister.'),
            he("Three nights ago I saw a lady on the fire escape over the street. No shoes. Going down like she'd done it before."),
            me('She got out. Good girl.'),
          ],
          then: () => {
            this.host.spend(1);
            this.host.sounds.play(pick(SFX.coins), 0.5);
            this.host.addXp(XP.talk);
          },
        },
      ],
    };
  }

  private ladyTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE LADY', text, voice: streetVoice('lady', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'lady',
      title: 'THE LADY AT THE TEA TABLE',
      sub: 'A fox stole, a cup of tea gone cold, a cigarette. She has taken the chair that sees the doors.',
      choices: [
        {
          id: 'waiting',
          label: '"Waiting for someone?"',
          reply: [he("Everyone in this lobby is waiting for someone, darling. The difference is, I know they aren't coming.")],
        },
        {
          id: '305',
          label: '"The girl in three-oh-five."',
          reply: [
            he('She cried at night. The walls in this place are paper.'),
            he('Three nights ago she stopped. Then the window went up, and the fire escape rang like a bell.'),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'sleep',
          label: '"You don\'t sleep."',
          charisma: 1,
          reply: [
            he('I sleep all day, like a good citizen. And every evening I wake up with mud on my shoes.'),
            he("I've never once been down to the river, detective."),
            me('Mud from the river, on a woman who has never been there.'),
          ],
          then: () => this.host.addXp(XP.talk),
        },
      ],
    };
  }

  /** The elevator man: a ride to the third floor, and what he noticed. */
  private operatorTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE ELEVATOR MAN', text, voice: streetVoice('operator', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'operator',
      title: 'THE ELEVATOR MAN',
      sub: 'Old as the building, white gloves on the brass. "Going up?"',
      choices: [
        {
          id: 'up',
          label: '"Third floor."',
          repeat: true,
          ends: true,
          reply: [],
          then: () => {
            this.host.sounds.play(pick(DOORS), 0.4);
            this.host.setElevator(3);
            this.host.enterRoom('hotel3', HOTEL_FLOOR_SPOTS.fromElevator);
            if (!this.seen.has('hotelUp')) {
              this.seen.add('hotelUp');
              this.thought('hotelUp');
            }
          },
        },
        {
          id: 'rode',
          label: '"Did two men ride up tonight?"',
          reply: [
            he('Nobody rode up tonight but you, sir. But the bell rang for three an hour ago, and when I went up there was nobody waiting.'),
            he('Somebody up there wanted me to see the hall was empty.'),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'years',
          label: '"How long have you run this car?"',
          reply: [he('Since nineteen eleven. Before the tone. I remember when the night had an end to it.'), me('Before the tone. Sure. And I was a choirboy.')],
          then: () => this.host.addXp(XP.talk),
        },
      ],
    };
  }

  private maidTalk(): Conversation {
    const he = (text: string): TalkLine => ({ speaker: 'THE MAID', text, voice: streetVoice('maid', text) });
    const me = (text: string): TalkLine => ({ speaker: 'THOMAS', text, voice: thomasSays(text) });
    return {
      id: 'maid',
      title: 'THE MAID',
      sub: 'Her back to the wall, her ring of keys in her fist.',
      choices: [
        {
          id: '305',
          label: '"What happened in three-oh-five?"',
          reply: [he("I don't do three-oh-five tonight. I don't do it any night now."), he('They told me to keep to my cart, so I keep to my cart.')],
        },
        {
          id: 'who',
          label: '"Who told you?"',
          reply: [
            he('The one in the hall. He tipped his hat to me. There was a red eye stitched where the band goes.'),
            he("Then he took my pass key right off my ring. Nobody goes in three-oh-nine, he said. Not even to turn down the bed."),
            me("Three-oh-nine. Mister Smith's room."),
          ],
          then: () => {
            this.host.addXp(XP.talk);
            if (!this.found.has('passKey') && !this.seen.has('in309') && this.objective !== OBJECTIVES.passKey) {
              this.before309 = this.objective;
              this.setObjective(OBJECTIVES.passKey);
            }
          },
        },
        {
          id: 'tip',
          label: '[TIP HER · $2]',
          when: () => this.host.cash() >= 2,
          reply: [
            he('Bless you.'),
            he('Before all this, the big man who came asking. I saw him on his knees by her bed. He said nothing is ever under a bed but trouble.'),
            me('Under the bed.'),
          ],
          then: () => {
            this.host.spend(2);
            this.host.sounds.play(pick(SFX.coins), 0.5);
            this.host.addXp(XP.talk);
          },
        },
      ],
    };
  }

  /** Hart's room, behind the office's inner door: his case board, his drawer, the way back out. */
  private hartsRoomInteractables(add: AddInteractable): void {
    const R = HARTS_ROOM_SPOTS;
    add('hartsRoomExit', R.door, 1.1, () => 'BACK TO THE OFFICE', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('office', { x: OFFICE_SPOTS.hartsDoor.x - 0.3, z: OFFICE_SPOTS.hartsDoor.z, yaw: -Math.PI / 2 });
    });
    add('hartsBoard', R.board, 1.2, () => "HART'S CASE BOARD", () => {
      this.look('hartsBoard', CLUES['hartsBoard']);
      this.officeLead();
    });
    add('hartsDrawer', R.drawer, 1.0, () => (this.seen.has('hartsDrawer') ? null : "HART'S DESK DRAWER"), () => {
      this.seen.add('hartsDrawer');
      this.host.pocket({ kind: 'money', amount: 40 });
      this.host.pocket({ kind: 'ammo', amount: 12, weapon: 'pistol' });
      this.host.sounds.play(pick(SFX.coins), 0.55);
      this.host.emit({ type: 'note', text: '$40 · 12 ROUNDS (.38)' });
      this.thought('hartsDrawer');
    });
  }

  /** The comic is over: back to the street, then whatever it led to. */
  comicDone(): void {
    const then = this.afterComic;
    this.afterComic = null;
    this.show(null, null);
    then?.();
  }

  /** Where the office points him next: the key, Hart's room, then the Riverside (once he's seen Hart's board). */
  private officeLead(): void {
    if (!OFFICE_LEADS.includes(this.objective)) return;
    if (this.found.has('hartsBoard')) {
      this.setObjective(OBJECTIVES.riverside);
      this.hotelLead(); // the hotel done first: straight on past it
    } else if (this.seen.has('hartsKey')) this.setObjective(OBJECTIVES.hartsRoom);
    else if (this.seen.has('intruder')) this.setObjective(OBJECTIVES.hartsKey);
  }

  /**
   * The turn (spec 0031): 309's telephone, the log or its ashes, or 305's notebook send him after the Eye's "room";
   * if the car has already been, the river road. While 309's own objectives are up, it waits behind them. Also
   * called on entering 309: with the car gone, that alone opens the river.
   */
  private hotelLead(): void {
    if (this.riverOpen && HOTEL_LEADS.includes(this.objective)) return this.setObjective(OBJECTIVES.river);
    if (!TURN_CLUES.some((id) => this.seen.has(id))) return;
    const next = this.ambush === 'over' ? OBJECTIVES.river : OBJECTIVES.room;
    if (this.objective === OBJECTIVES.passKey || this.objective === OBJECTIVES.room309) {
      if (HOTEL_LEADS.includes(this.before309)) this.before309 = next;
    } else if (HOTEL_LEADS.includes(this.objective)) this.setObjective(next);
  }

  /** The river road: the car has come and gone, and he has been where Hart went first (305's notebook, or 309). */
  private get riverOpen(): boolean {
    // The car's men unchain it to come in for him (spec 0042); it stays open behind them.
    return this.ambush === 'hunt' || this.ambush === 'fled' || this.ambush === 'over';
  }

  /** Clues found; with the log burnt, its ashes count for it (spec 0031). */
  private get cluesFound(): number {
    return this.found.size + (!this.found.has('watchLog') && this.seen.has('ashes') ? 1 : 0);
  }

  /** Morelli & Sons (spec 0047): the counter is the price list; the rest is to look at. */
  private gunsmithInteractables(add: AddInteractable, sight: AddSight): void {
    const G = GUNSMITH_SPOTS;
    add('gunsmithExit', G.streetDoor, 1.2, () => 'BACK TO THE STREET', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      if (!this.seen.has('morelliGoHome')) {
        this.seen.add('morelliGoHome');
        this.morelli(MORELLI.goHome);
      }
      this.host.leaveRoom();
    });
    add('gunsmithCounter', G.counter, 1.3, () => 'TALK TO MORELLI', () => {
      this.shopLinger = Infinity;
      this.startTalk(this.morelliTalk());
    });
    // The range out the back (2026-12-19): the door there brings him up into the shop again, at the counter.
    add('rangeExit', RANGE_SPOTS.door, 1.3, () => 'BACK UP TO THE SHOP', () => {
      this.host.sounds.play(pick(DOORS), 0.5);
      this.host.enterRoom('gunsmith', { x: G.counter.x, z: G.counter.z, yaw: Math.PI });
    });
    sight('gunsmithLedger', G.ledger, 1.1, 'THE ORDER BOOK');
    const see = (id: 'gunsmithRifles' | 'gunsmithTarget' | 'gunsmithBench' | 'gunsmithCabinet', spot: { x: number; z: number }, label: string) =>
      add(id, spot, 1.2, () => label, () => this.thought(id));
    see('gunsmithRifles', G.rifles, 'THE RIFLE WALL');
    see('gunsmithTarget', G.target, 'THE TARGET');
    see('gunsmithBench', G.bench, 'THE WORKBENCH');
    see('gunsmithCabinet', G.cabinet, 'THE LOCKED CABINET');
    // The photograph: Thomas first; ask again and the old man answers.
    add('gunsmithPhoto', G.photo, 1.2, () => 'THE PHOTOGRAPH', () => {
      if (this.seen.has('gunsmithPhoto')) return this.morelli(MORELLI.sons);
      this.seen.add('gunsmithPhoto');
      this.thought('gunsmithPhoto');
    });
  }

  /** Across the counter: what he has in, or a turn on the range out the back. */
  private morelliTalk(): Conversation {
    return {
      id: 'morelli',
      title: 'MORELLI',
      sub: 'White moustache, a jeweller\'s loupe pushed up on his forehead, both hands flat on the glass.',
      choices: [
        { id: 'stock', label: '"Show me what you have in."', repeat: true, ends: true, reply: [], then: () => void (this.afterTalk = () => this.host.openShop()) },
        {
          id: 'range',
          label: '"I want to try my guns on your range."',
          repeat: true,
          ends: true,
          reply: [],
          then: () => {
            this.say('MORELLI', MORELLI.range, streetVoice('morelli', MORELLI.range), 1.1, 0, 'morelli');
            this.host.sounds.play(pick(DOORS), 0.5);
            this.host.enterRoom('range');
          },
        },
      ],
    };
  }

  /** Old Morelli, from behind his counter. */
  private morelli(text: string): void {
    this.say('MORELLI', text, streetVoice('morelli', text), 1.2, 0, 'morelli', GUNSMITH_SPOTS.morelli, 16);
  }

  /** Seconds he may still stand about in the shop before Morelli remarks on it (once a visit; never after the price list). */
  private shopLinger = Infinity;

  private updateGunsmith(dt: number, x: number, z: number): void {
    if (this.shopLinger === Infinity) return;
    const G = GUNSMITH_SPOTS.counter;
    if (Math.hypot(x - G.x, z - G.z) > 9) return;
    this.shopLinger -= dt;
    if (this.shopLinger > 0 || this.open.clue) return;
    this.shopLinger = Infinity;
    this.morelli(MORELLI.linger);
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
      this.startTalk(this.jukeboxPick());
    });
    add('restrooms', B.restrooms, 1.0, () => 'RESTROOMS', () => this.thought('restrooms'));
  }

  /** The jukebox's song list: a nickel's worth of song for five dollars, picked by its number. */
  private jukeboxPick(): Conversation {
    return {
      id: 'jukebox',
      title: 'THE JUKEBOX',
      sub: 'Chrome and coloured glass, five records in the window, typed cards under them. FIVE DOLLARS A SONG, says a card taped over the slot.',
      choices: JUKEBOX.map((s) => ({
        id: s.id,
        label: `[${s.key}] ${s.title.toUpperCase()}`,
        repeat: true,
        ends: true,
        when: () => this.host.cash() >= 5,
        reply: [],
        then: () => {
          this.host.spend(5);
          this.host.sounds.play(pick(SFX.coins), 0.5);
          this.host.playSong(s.id);
          this.host.emit({ type: 'note', text: `♪ "${s.title}"` });
        },
      })),
    };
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
            he('Then a call came on the pay phone for him. A woman. He took it, and he went.'),
            me("Hart doesn't leave a drink. Not for anybody."),
          ],
          then: () => this.host.addXp(XP.talk),
        },
        {
          id: 'key',
          label: '"Hart leaves a spare key with you."',
          when: () => this.seen.has('intruder') && !this.seen.has('hartsKey'),
          reply: [
            he('Under the till, where he left it. "For the night I lose mine," he says.'),
            he("Funny thing. A fella in a flat cap asked me for that key tonight. Said he was Hart's cousin."),
            me("Hart hasn't got a cousin."),
            he("That's what I told him. Then I told him there's no key."),
          ],
          then: () => {
            this.seen.add('hartsKey');
            this.host.sounds.play(pick(SFX.pickup), 0.5);
            this.host.emit({ type: 'note', text: "HART'S SPARE KEY" });
            this.host.addXp(XP.talk);
            this.officeLead();
          },
        },
        {
          // Points him to Hart's order at Morelli's (spec 0031 #19), until he's been.
          id: 'gift',
          label: '"Did Hart leave anything else?"',
          when: () => this.seen.has('hartsKey') && !this.host.owns('silenced'),
          reply: [
            he("Only word. If his partner came asking, I was to send him to Morelli's. Said there's a present waiting for you there."),
            me('Hart never bought me a present in his life.'),
            he("Then I'd go and see what it is, mister."),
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
            he("Something else. The girl from the hotel across from your office, she was in here once with him. Scared. She kept her coat on the whole time."),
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

  // ---------------------------------------------------------------- the opening: his apartment (spec 0037)

  /** Is the Herald's late edition on the stand (spec 0037: after the notebook, or 309)? */
  private get lateOut(): boolean {
    return this.found.has('notebook') || this.seen.has('in309');
  }

  /** The apartment falls quiet: its loops off (the tap too). */
  private quietHome(): void {
    for (const name of Object.keys(APT_LOOP) as (keyof typeof APT_LOOP)[]) this.aptLoop(name, APARTMENT_SPOTS[name === 'radio_loop' ? 'radio' : name === 'tv_hum' ? 'tv' : 'machine'], false);
    this.host.sounds.bed(APT_SFX('tap'), 0);
  }

  /** Runs `run` `seconds` from now, in the chapter's time (it waits while the game is paused). */
  private later(seconds: number, run: () => void): void {
    this.cues.push({ at: this.time + seconds, run });
  }

  /** The alarm clock, the neighbour's radio through the wall, the tape hiss. */
  private updateHome(dt: number): void {
    const s = this.host.sounds;
    if (this.alarm > 0) {
      this.alarm -= dt;
      s.bed(APT_SFX('alarm'), this.alarm > 0 ? 0.5 : 0);
    }
    if (!this.home) return;
    this.aptLoop('radio_loop', APARTMENT_SPOTS.radio, !this.bulletin);
    this.aptLoop('tape_hiss', APARTMENT_SPOTS.machine, this.hiss);
    this.aptLoop('tv_hum', APARTMENT_SPOTS.tv, this.tvHum);
  }

  /** One of the apartment's sounds, from where it is in the room (quieter from the bedroom or the bathroom). */
  private aptLoop(name: keyof typeof APT_LOOP, at: { x: number; z: number }, on: boolean): void {
    const e = this.host.sounds.emitter(`apt_${name}`, APT_SFX(name), { volume: APT_LOOP[name], range: APT_RANGE });
    e.setPos(at.x, at.z);
    e.setLevel(on ? 1 : 0);
  }

  /** Someone other than Thomas, heard in the apartment: on the voice bus, not from anywhere in the room. */
  private homeVoice(v: { speaker: string; text: string; voice: string | null }, at?: { x: number; z: number }): void {
    const seconds = Math.max(2.4, v.text.split(/\s+/).length * 0.36 + 1);
    this.host.emit({ type: 'say', speaker: v.speaker, text: v.text, seconds });
    if (!v.voice) return;
    // The radio and the machine speak from where they stand; a voice on the phone, in his ear.
    if (at) this.host.sounds.playFrom(v.voice, at, APT_VOICE, APT_RANGE + 2, 'home', undefined, 'voice');
    else this.host.sounds.play(v.voice, 1, 0, 0, 'home', undefined, 'voice');
  }

  private aptVoice(key: keyof typeof APARTMENT_VOICES): { speaker: string; text: string; voice: string } {
    const v = APARTMENT_VOICES[key];
    return { speaker: v.speaker, text: v.text, voice: streetVoice(v.name, v.text) };
  }

  /** Wash it off, then call the agency, then go and find Hart (the objective as he does them, either order). */
  private homeLead(): void {
    if (!this.seen.has('washed')) this.setObjective(OBJECTIVES.wash);
    else if (!this.seen.has('called')) this.setObjective(OBJECTIVES.call);
    else this.setObjective(OBJECTIVES.agency);
  }

  private homeInteractables(add: AddInteractable): void {
    const A = APARTMENT_SPOTS;
    const sfx = (name: string, volume: number) => this.host.sounds.play(APT_SFX(name), volume, 0, 0);
    // The sink: the blood off, under a fade; then the mirror over it.
    add('aptSink', A.sink, 0.8, () => (this.homeBusy ? null : this.seen.has('washed') ? 'LOOK IN THE MIRROR' : 'WASH YOUR HANDS'), () => {
      if (this.seen.has('washed')) {
        this.look('mirror', CLUES['mirror']);
        return this.host.sounds.play(THOMAS_VO('mirror'), 1, 0, 0, 'thomas');
      }
      this.seen.add('washed');
      this.host.player.face(-Math.PI / 2); // to the sink, on the bathroom's east wall
      this.host.sounds.bed(APT_SFX('tap'), 0.45);
      this.host.fade('', 2, () => {
        this.host.sounds.bed(APT_SFX('tap'), 0);
        sfx('drain', 0.5);
        this.thought('sink');
        this.homeLead();
      });
    });
    // The nightstand: the photograph, then the drawer and the .38.
    add('aptNightstand', A.nightstand, 0.9, () => (!this.found.has('photo') ? 'THE PHOTOGRAPH' : this.seen.has('drawer') ? null : 'THE DRAWER'), () => {
      if (!this.found.has('photo')) {
        this.look('photo', CLUES['photo']);
        this.afterClue = () => this.tvDecide(); // the bulletin first, then her in the frame
        return;
      }
      this.seen.add('drawer');
      this.host.apartment.openDrawer();
      this.host.sounds.play(pick(SFX.pickup), 0.6);
      this.host.pocket({ kind: 'gun', weapon: 'pistol', amount: 1 });
      this.host.pocket({ kind: 'ammo', weapon: 'pistol', amount: 12 });
      this.thought('gun');
    });
    // The coat: he puts it on, under a short fade, and the one over the armchair is gone.
    add('aptCoat', A.coat, 0.9, () => (this.homeBusy || this.seen.has('coat') ? null : 'PUT ON YOUR COAT'), () => this.putOnCoat());
    add('aptTable', A.table, 1.0, () => (this.found.has('transfer') ? null : 'YOUR KEYS'), () => {
      this.host.apartment.takeKeys();
      this.host.sounds.play(pick(SFX.pickup), 0.5);
      this.host.emit({ type: 'note', text: 'KEYS' });
      this.look('transfer', CLUES['transfer']);
    });
    // The answering machine, then the phone beside it.
    add('aptMachine', A.machine, 0.8, () => (this.homeBusy ? null : !this.seen.has('messages') ? 'PLAY THE MESSAGES' : this.seen.has('called') ? null : 'CALL THE AGENCY'), () =>
      this.seen.has('messages') ? this.callAgency() : this.playMessages(),
    );
    // Once: the bulletin and the tag, then the radio is just furniture.
    add('aptRadio', A.radio, 0.8, () => (this.bulletin || this.seen.has('radioHeard') ? null : 'THE RADIO'), () => {
      this.seen.add('radioHeard');
      this.bulletin = true;
      this.homeVoice(BULLETIN, APARTMENT_SPOTS.radio);
      this.later(18.5, () => this.homeVoice(this.aptVoice('radioTag'), APARTMENT_SPOTS.radio));
      this.later(25, () => (this.bulletin = false));
    });
    add('aptTv', A.tv, 0.9, () => (this.homeBusy || this.seen.has('tvOn') ? null : 'TURN ON THE TV'), () => this.watchTv());
    // The front door: not with blood on him, not without the .38; his coat on, on the way out if need be.
    add('aptDoor', A.frontDoor, 0.9, () => (this.home && !this.homeBusy ? 'THE FRONT DOOR' : null), () => {
      if (!this.seen.has('washed')) return this.thought('doorBlood');
      if (!this.host.owns('pistol')) return this.thought('doorGun');
      if (!this.seen.has('tv')) return this.thought('doorTv');
      if (!this.seen.has('coat')) return this.putOnCoat(() => this.leaveHome()); // not out in his shirt sleeves
      this.leaveHome();
    });
  }

  /**
   * The TV (spec 0037 §1b): the set warms up, the anchor's special bulletin, her face on the screen. When it's over, the
   * screen as a clue card, then what he makes of it.
   */
  private watchTv(): void {
    this.homeBusy = true;
    this.seen.add('tvOn');
    this.host.sounds.play(APT_SFX('tv_on'), 0.6, 0, 0);
    this.host.apartment.tvOn();
    this.tvHum = true;
    const after = () => {
      this.seen.add('tv');
      this.look('tvBulletin', CLUES['tvBulletin']);
      this.afterClue = () => {
        this.homeBusy = false;
        this.thought(this.found.has('photo') ? 'tvSawPhoto' : 'tvNoPhoto');
        this.homeLead();
        if (this.found.has('photo')) this.later(11.5, () => this.tvDecide());
      };
    };
    this.later(1.2, () => {
      // As long as the anchor's voice, or (no file yet) most of the time it takes to read him.
      const start = this.time;
      const read = (ANCHOR.text.split(/\s+/).length * 0.36 + 1) * 0.8;
      this.host.emit({ type: 'say', speaker: ANCHOR.speaker, text: ANCHOR.text, seconds: read / 0.8 });
      this.host.sounds.playFrom(ANCHOR.voice, APARTMENT_SPOTS.tv, APT_VOICE, APT_RANGE + 2, 'tv', () => {
        if (this.home) this.later(Math.max(0, start + read - this.time) + 0.6, after);
      }, 'voice');
    });
  }

  /** Once he has seen both the bulletin and the photograph, whichever came second (spec 0037 §1b). */
  private tvDecide(): void {
    if (!this.home || !this.seen.has('tv') || !this.found.has('photo') || this.seen.has('tvDecide')) return;
    this.seen.add('tvDecide');
    this.thought('tvDecide');
  }

  /** Three messages on his own machine (spec 0037): the landlord, a woman he doesn't know, somebody breathing. */
  private playMessages(): void {
    this.homeBusy = true;
    const sfx = (name: string, volume: number) => () => this.host.sounds.play(APT_SFX(name), volume, 0, 0);
    sfx('machine_click', 0.6)();
    this.later(0.4, sfx('machine_rewind', 0.5));
    this.later(3.2, () => {
      sfx('machine_click', 0.6)();
      this.hiss = true;
    });
    const messages = [
      { line: this.aptVoice('kowalski'), length: 4.8 },
      { line: this.aptVoice('eleanor'), length: 7.0 }, // 6.9 s: her words, the phone grabbed, the receiver slammed down
      { line: { speaker: 'THE MACHINE · NOBODY', text: '(Breathing. Then the line goes dead.)', voice: APT_SFX('breath') }, length: 4.4 },
    ];
    let at = 3.7;
    for (const m of messages) {
      this.later(at, sfx('machine_beep', 0.35));
      this.later(at + 0.5, () => this.homeVoice(m.line, APARTMENT_SPOTS.machine));
      at += 0.9 + m.length;
    }
    this.later(at, () => {
      sfx('machine_click', 0.6)();
      this.hiss = false;
      this.seen.add('messages');
      this.host.apartment.messagesHeard();
    });
    this.later(at + 0.7, () => {
      this.homeBusy = false;
      this.thought('machineHeard');
    });
  }

  /** He calls the agency: the ringing, then Hart's outgoing tape (spec 0037). */
  private callAgency(): void {
    this.homeBusy = true;
    this.seen.add('called');
    const sfx = (name: string, volume: number) => () => this.host.sounds.play(APT_SFX(name), volume, 0, 0);
    sfx('pickup', 0.6)();
    this.later(0.5, sfx('dial', 0.6));
    // The dial is 5 s, one ring 4 s, Hart's tape about 4 s (the audio director's lengths).
    this.later(5.6, sfx('ring', 0.5));
    this.later(9.8, () => this.homeVoice(this.aptVoice('hart')));
    this.later(14.0, sfx('machine_beep', 0.35));
    this.later(14.6, sfx('pickup', 0.6));
    this.later(15.2, () => {
      this.homeBusy = false;
      this.thought('phoneHart');
      this.homeLead();
    });
  }

  /**
   * Out of his door (spec 0037): the lock and the chain, Mrs. Abernathy through the door of 4D, then over black "GARNET
   * STREET → DELANCEY", his steps in the rain, and Delancey's west end under the CHAPTER ONE card.
   */
  /** He takes the coat off the armchair and puts it on (spec 0037). */
  private putOnCoat(then?: () => void): void {
    this.seen.add('coat');
    this.host.sounds.play(APT_SFX('coat_on'), 0.6, 0, 0);
    this.host.fade('', 1, () => {
      this.host.player.setCoat(true);
      this.host.apartment.takeCoat();
      if (then) return then();
      this.thought('coat');
    });
  }

  /**
   * Dev map select (title screen): the apartment done with as if he had walked out of it, no fades. Washed, the .38
   * and its rounds in his pocket, his coat on, the bulletin seen; the agency is next. Then `enterRoom` puts him anywhere.
   */
  devSkipHome(): void {
    for (const k of ['washed', 'drawer', 'coat', 'tv', 'messages', 'radioHeard']) this.seen.add(k);
    this.cues = [];
    this.home = false;
    this.homeBusy = false;
    this.host.sounds.stop('home');
    this.host.sounds.stop('tv');
    this.hiss = false;
    this.bulletin = false;
    this.tvHum = false;
    this.quietHome();
    this.host.pocket({ kind: 'gun', weapon: 'pistol', amount: 1 });
    this.host.pocket({ kind: 'ammo', weapon: 'pistol', amount: 12 });
    this.host.player.setCoat(true);
    this.host.apartment.takeCoat();
    this.host.apartment.openDrawer();
    this.setObjective(OBJECTIVES.agency);
  }

  private leaveHome(): void {
    this.home = false;
    this.homeBusy = true;
    // Whatever was still to come in here stays in here: the radio's next line, its voice.
    this.cues = [];
    this.host.sounds.stop('home');
    this.host.sounds.stop('tv');
    if (this.bulletin) this.host.emit({ type: 'say', speaker: '', text: '', seconds: 0 }); // and its subtitle
    this.hiss = false;
    this.bulletin = false;
    const s = this.host.sounds;
    this.tvHum = false;
    this.quietHome();
    s.play(APT_SFX('lock'), 0.6, 0, 0);
    setTimeout(() => !this.disposed && s.play(APT_SFX('chain'), 0.6, 0, 0), 450);
    if (this.objective === OBJECTIVES.wash || this.objective === OBJECTIVES.call) this.setObjective(OBJECTIVES.agency);
    // The landing, in the dark: 4D's door, and her voice through it.
    this.host.fade('', 1, () => {
      this.homeVoice(this.aptVoice('abernathy'));
      this.host.fade('', 6, () => this.toDelancey());
    });
  }

  /** Over black, his steps in the rain; then Delancey's west end. */
  private toDelancey(): void {
    this.host.sounds.play(APT_SFX('steps_rain'), 0.7, 0, 0);
    this.host.fade(GARNET_CARD, 1, () => {
      this.thought('delancey');
      this.host.fade(GARNET_CARD, 1.2, () => {
        this.host.arriveOnStreet(DELANCEY_WEST, DELANCEY_SHOT, DELANCEY_SHOT.title, DELANCEY_SHOT.subtitle);
        this.streetHint = 5;
      });
    });
  }

  private nearest(): Interactable | null {
    const p = this.host.player.position;
    // Bodies to search (spec 0016): whatever is left in their pockets; the gate guard has Hart's matchbook.
    for (const g of this.guards.guards) {
      if (g.enemy.alive || !g.loot?.length) continue;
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
              when: () => this.found.has('register'),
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
    // Straight on to another panel (the price list): the screen stays his to read, and the game stays stopped.
    const next = this.afterTalk;
    this.afterTalk = null;
    if (next) {
      this.open = { clue: null, room: null };
      next();
    } else this.show(null, null);
  }

  /** What a talk leads straight into when it closes, instead of back to the game. */
  private afterTalk: (() => void) | null = null;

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
    const table = this.host.lootTable(g.enemy);
    // A tommy man's Thompson and his drum, while Thomas has none of his own (spec 0031).
    const gun = table === 'tommy' && !this.host.owns('thompson') ? 'thompson' : undefined;
    g.loot = rollLoot(table, { luck: this.host.luck(), takedown, clue, gun });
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
    // One Thompson is all he needs (spec 0031): the other bodies' guns stay where they fell.
    if (it.kind === 'gun') for (const o of this.guards.guards) if (o.loot) o.loot = o.loot.filter((x) => !(x.kind === 'gun' && x.weapon === it.weapon));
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
    if ((TURN_CLUES as readonly string[]).includes(id)) this.hotelLead();
    this.show(clue, room);
    // Paper in his hands, and Thomas reading it to himself.
    if (clue.picture) this.host.sounds.play(pick(SFX.paper), 0.5);
    // The photograph, once the bulletin has given her a name (spec 0037 §1b).
    const voice = id === 'photo' && this.seen.has('tv') ? 'photoAfterTv' : id;
    if (THOMAS_READS[voice]) this.host.sounds.play(THOMAS_VO(voice), 1, 0, 0, 'thomas');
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

  /** A line, subtitled; with `at`, heard from there (fading as he walks off, `range` metres to silence). */
  private say(speaker: string, text: string, voice: string | null, volume = 1, pan = 0, channel?: string, at?: { x: number; z: number }, range = 30): void {
    // Thomas takes his time; the Eye's men bark.
    const perWord = speaker === 'THOMAS' ? 0.42 : 0.36;
    const seconds = Math.max(2.4, text.split(/\s+/).length * perWord + 1);
    this.host.emit({ type: 'say', speaker, text, seconds });
    if (!voice) return;
    if (at) this.host.sounds.playFrom(voice, at, volume, range, channel, undefined, 'sfx');
    else this.host.sounds.play(voice, volume, pan, 0, channel);
  }

  /** From where he stands, and it keeps with him: walk off and it fades (silent at GUARD_VOICE_RANGE). */
  private guardSays(g: Guard, text: string, subtitle: boolean): void {
    const e = g.enemy.position;
    const cam = this.host.camera.position;
    const d = Math.hypot(e.x - cam.x, e.z - cam.z);
    const voice = `${VO}vo_guard${g.spec.voice}_${voiceSlug(text)}.ogg`;
    const speaker = g.role === 'lookout' ? 'LOOKOUT' : g.role === 'yard' ? 'YARD GUARD' : "THE EYE'S MAN";
    if (subtitle && d < GUARD_VOICE_RANGE * 0.8) this.say(speaker, text, voice, GUARD_VOICE, 0, undefined, e, GUARD_VOICE_RANGE);
    else if (d < GUARD_VOICE_RANGE) this.host.sounds.playAt(voice, e.x, e.z, GUARD_VOICE, GUARD_VOICE_RANGE, 0.02, 'sfx', 1, e);
  }

  private guardShoots(g: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void {
    const fx = this.host.effects;
    this.host.incoming(from, to, hit); // the tracer, and where a miss lands (spec 0044)
    fx.muzzleFlash(from, 0.8);
    // Into Thomas: his blood, out along the shot (spec 0014).
    if (hit) fx.blood(to, this.tmp.subVectors(to, from).normalize(), null, 0.6);
    const cam = this.host.camera.position;
    const d = from.distanceTo(cam);
    // The shot from where he stands; then where it went: into Thomas, or past him into the street.
    const s = this.host.sounds;
    s.playAt(pick(g.spec.gun === 'tommy' ? TOMMY : GUNSHOTS), from.x, from.z, Math.min(0.85, 0.5 + 12 / (d + 12)), 110, 0.06);
    if (hit) s.play(pick(SFX.flesh), 0.45, 0, 0.08);
  }

  // ---------------------------------------------------------------- the black car

  /**
   * The car's men want him breathing (spec 0031 #11): a sap or a round in the legs hurts, and the one that would
   * finish him only brings him down. Then he is taken: the street fades to black on a capture, not a death.
   */
  private subdued(amount: number): void {
    const p = this.host.player;
    if (this.ended || !p.alive) return;
    if (subdueOutcome(p.health, amount) === 'hurt') return this.host.damagePlayer(amount);
    // Taken (spec 0042): not a death and not a retry. The trunk is the other way to Dock Seven, and Hart is in the car.
    this.ended = true;
    this.thought('takenAlive'); // his last words before the dark, over the fade
    this.host.sounds.play(pick(THUDS), 0.8);
    this.host.fade('', 9, () => {
      this.host.sounds.play(DOORS[0], 0.8);
      this.say('HART', HART_LINE, HART_VO.trunk, 1, 0, 'hart');
      this.host.fade('', 6, () => this.finish('THE TRUNK'));
    });
  }

  private startAmbush(): void {
    if (this.ambush) return;
    this.ambush = 'arriving';
    this.ambushTime = 0;
    this.setObjective(OBJECTIVES.ambush);
    // A pickup, not a hit: he can only know it once he has read 309 or the notebook ("he goes to the dock like Hart did").
    this.thought(this.found.has('notebook') || this.seen.has('in309') ? 'ambush' : 'ambushEarly');
    void this.host.carModels.then((scene) => {
      if (this.ended || !scene) return;
      const car = this.blackCar(scene);
      if (!car) return;
      this.car = car;
      // Hart, in the back seat: a shape behind the glass until the door is opened.
      void this.host.loadModel('models/npc_hart.glb').then((hart) => {
        if (!hart || this.car !== car) return;
        hart.scene.position.set(HART_SEAT.x, HART_SEAT.y, HART_SEAT.z);
        hart.scene.rotation.y = 0; // facing the car's front (-z), as his model does (he sat backwards at PI)
        hart.scene.scale.setScalar(HART_SEAT.scale);
        car.add(hart.scene);
        const sit = hart.animations.find((c) => c.name === 'sit_chair');
        if (sit) {
          this.hartMixer = new THREE.AnimationMixer(hart.scene);
          this.hartMixer.clipAction(sit).play();
        }
      });
    });
  }

  private blackCar(scene: THREE.Object3D): THREE.Object3D | null {
    const src = scene.getObjectByName(SCRIPTED_SEDAN) ?? scene.getObjectByName('car_sedan');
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
      } else if (m.name.startsWith('CarHeadlight') || m.name.startsWith('CarTaillight')) {
        const lit = m.clone();
        lit.emissive = new THREE.Color(m.name.startsWith('CarHeadlight') ? 0xfff1d0 : 0xff1a10);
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

  /** One of the four has seen him and is on him (or is still looking where he was). */
  private get hunted(): boolean {
    return this.guards.guards.some((g) => g.alive && g.role === 'ambush' && (g.state === 'alert' || g.state === 'search'));
  }

  private updateAmbush(dt: number): void {
    if (!this.ambush || this.ambush === 'over') return;
    this.ambushTime += dt;
    this.hartMixer?.update(dt);
    const car = this.car;
    if (this.ambush === 'arriving') {
      // Rolls in from the river road and stops past the gate; or, if the model never loaded, they come on foot.
      const t = Math.min(1, this.ambushTime / 8);
      if (car) car.position.x = CAR_START_X + (CAR_STOP_X - CAR_START_X) * (1 - Math.pow(1 - t, 3));
      if (t >= 1) {
        // Out, with their lights: they know he is in the yard, not where (spec 0042).
        this.ambush = 'hunt';
        this.ambushTime = 0;
        this.host.sounds.play(DOORS[1] ?? DOORS[0], 0.7);
        for (const spec of AMBUSH) this.guards.spawn(spec);
      }
      return;
    }
    if (this.ambush === 'hunt') {
      const men = this.guards.guards.filter((g) => g.role === 'ambush');
      const alive = men.filter((g) => g.alive);
      // The first of them to see him shouts it (spec 0031): they want him alive. A man already down says nothing.
      if (this.ambushSeen < 0 && alive.some((g) => g.state === 'alert')) this.ambushSeen = this.time;
      const bark = AMBUSH_BARKS[this.ambushBarks];
      if (bark && this.ambushSeen >= 0 && this.time - this.ambushSeen >= bark.at) {
        this.ambushBarks++;
        const g = alive.find((m) => m.spec.id === bark.id);
        if (g) this.guardSays(g, bark.text, true);
      }
      if (men.length && !alive.length && !this.fourDown) {
        this.fourDown = true;
        this.thought('ambushDown');
      }
      return;
    }
    // Fled: backing down the river road, faster than a man runs, up the ferry's ramp and onto her deck.
    this.ferry ??= this.host.scene.getObjectByName(RIVER_FERRY.name) ?? null;
    if (car && this.ferry) {
      const v = Math.min(15, 1.5 + this.ambushTime * 5, 0.8 + 2.2 * (FERRY_CAR_X - car.position.x));
      car.position.x = Math.min(FERRY_CAR_X, car.position.x + dt * v);
      car.position.y = RIVER_FERRY.deckY * THREE.MathUtils.clamp((car.position.x - FERRY_KERB) / 3.5, 0, 1);
      if (car.position.x < FERRY_CAR_X - 0.01) return;
      this.ferryTime = 0;
      this.ferrySpeed = 0;
    } else if (car) {
      // (No ferry: into the fog as before.)
      car.position.x += dt * Math.min(15, 1.5 + this.ambushTime * 5);
      if (car.position.x < CAR_START_X) return;
      this.dropCar();
    }
    this.ambush = 'over';
  }

  private dropCar(): void {
    if (this.car) this.host.scene.remove(this.car);
    this.carLight?.dispose();
    this.car = null;
    this.hartMixer = null;
  }

  /** The car aboard: her ramp comes up, her lines are let go, her horn, and she goes out into the fog with it. */
  private updateFerry(dt: number): void {
    const f = this.ferry;
    if (this.ferryTime < 0 || !f) return;
    const before = this.ferryTime;
    this.ferryTime += dt;
    const t = this.ferryTime;
    this.hartMixer?.update(dt);
    const ramp = f.getObjectByName(RIVER_FERRY.ramp);
    const down = this.rampDown ??= ramp?.rotation.z ?? 0;
    const k = THREE.MathUtils.smoothstep(t, FERRY.rampUp, FERRY.rampUp + 2.5);
    if (ramp) ramp.rotation.z = down + (1.4 - down) * k;
    if (before < FERRY.linesGo && t >= FERRY.linesGo) {
      const lines = f.getObjectByName(RIVER_FERRY.lines);
      if (lines) lines.visible = false;
    }
    if (before < FERRY.sails && t >= FERRY.sails) {
      this.host.sounds.playAt(STREET.foghorn[0], f.position.x + 10, 0, 0.9, 200, 0, 'amb');
    }
    if (t < FERRY.sails) return;
    this.ferrySpeed = Math.min(FERRY.speed, this.ferrySpeed + dt * FERRY.accel);
    const step = this.ferrySpeed * dt;
    f.position.x += step;
    if (this.car) this.car.position.x += step;
    if (f.position.x < RIVER_FERRY.x + FERRY.gone) return;
    this.dropCar();
    f.visible = false;
    this.ferryTime = -1;
  }

  private rampDown: number | null = null;

  /** The back door is open: "Which one are you?", and the driver puts his foot down. */
  private carFlees(): void {
    if (this.ambush !== 'hunt') return;
    this.ambush = 'fled';
    this.ambushTime = 0;
    this.host.sounds.playAt(pick(DOORS), CAR_STOP_X, 0, 0.8);
    // Whoever is left of the four goes after it, and is gone.
    this.guards.withdraw('ambush', CAR_STOP_X + 6, 0);
    // The slip (spec 0031): on its man if he's down where Thomas can reach him, else left in the road.
    const slipMan = this.guards.guards.find((g) => g.spec.carries === 'slip');
    const onBody = !!slipMan && !slipMan.enemy.alive;
    if (!this.found.has('slip') && !onBody) {
      if (slipMan?.loot) slipMan.loot = slipMan.loot.filter((it) => it.id !== 'slip');
      this.seen.add('slipDropped');
    }
    this.setObjective(OBJECTIVES.chase);
    this.later(1.4, () => this.thought('jackGone'));
  }

  // ---------------------------------------------------------------- the end

  private end(exit: string): void {
    if (this.ended) return;
    this.ended = true;
    this.finish(exit);
  }

  private finish(exit: string): void {
    const bonuses: string[] = [];
    if (this.spotted === 0) bonuses.push('GHOST: NEVER SEEN');
    if (this.takedowns >= 3) bonuses.push('SILENT HANDS: THREE TAKEDOWNS');
    if (this.guards.peace) bonuses.push('PEACEKEEPER: NO SHOTS ON THE STREET');
    if (this.cluesFound >= Object.keys(CLUES).length) bonuses.push('DETECTIVE: EVERY CLUE');
    if (exit === 'THE TRUNK') bonuses.push('TAKEN ALIVE: THE WAY HART WENT');
    // Each award pays XP, as VESPER's chapter awards do.
    if (bonuses.length) this.host.addXp(XP.award * bonuses.length);
    // The outro is read over the results.
    const outro = exit === 'THE TRUNK' ? 'outroTrunk' : 'outro';
    setTimeout(() => this.host.sounds.play(THOMAS_VO(outro), 1, 0, 0, 'thomas'), 900);
    this.host.finish({
      chapter: 'CHAPTER ONE',
      title: 'RAIN ON DELANCEY STREET',
      outro: THOMAS[outro].toUpperCase(),
      time: this.time,
      kills: this.kills,
      takedowns: this.takedowns,
      clues: this.cluesFound,
      cluesTotal: Object.keys(CLUES).length,
      spotted: this.spotted,
      bonuses,
      exit,
      canContinue: true,
    });
  }
}
