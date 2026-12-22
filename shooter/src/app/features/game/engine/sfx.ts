/**
 * The game's sound files from VESPER (spec 0012), by what they are for. Paths are relative to the site root.
 * Numbered sets (step_1 … step_5) are played one at a time at random, so repeats don't sound mechanical.
 */
const set = (name: string, n: number, ext = 'ogg') => Array.from({ length: n }, (_, i) => `audio/sfx/${name}_${i + 1}.${ext}`);

export const SFX = {
  step: set('step', 5),
  land: set('land', 5),
  jump: set('jump', 4),
  whoosh: set('whoosh', 6, 'wav'),
  casing: set('casing', 5),
  flesh: set('flesh', 5),
  hitMetal: set('hit_metal', 11),
  hitWood: set('hit_wood', 8),
  impact: set('impact', 5),
  /** A thrown rock landing: stone on stone, a bounce or two (gen_rock.py). */
  rock: set('rock', 4),
  bodyFall: set('body_fall', 5),
  glass: set('glass', 6),
  paper: set('paper', 3),
  door: set('door', 4),
  punch: set('punch', 5),
  thud: set('thud', 5),
  gunshot: set('gunshot', 5, 'wav'),
  tommy: set('tommy', 5, 'wav'),
  train: set('train', 3),
  /** A click: slow motion with too little left (VESPER's "empty"). */
  empty: ['audio/sfx/empty.ogg'],
  thunder: ['audio/sfx/thunder.ogg'],
  /** Looting (spec 0016): VESPER's pickup and coins. */
  pickup: set('pickup', 3),
  coins: set('coins', 2),
  /** Shot or punched: a low grunt or gasp (2026-12-18, gen_efforts.py --kind pain: his own voice, at one loudness). */
  thomasPain: set('vo_thomas_pain', 6),
  /** His breath and grunt on a jump or a dive (2026-12-17, tools/audio/gen_efforts.py: his own voice, low, at one loudness). */
  thomasEffort: set('vo_thomas_effort', 6),
  /** The dive: his coat and clothes through the air (EzAudio, gen_bar_sfx.py dive_whoosh; whoosh is slow motion's). */
  diveWhoosh: set('dive_whoosh', 4),
  /** His last breath (gen_efforts.py --kind death). */
  thomasDeath: ['audio/sfx/vo_thomas_death.ogg'],
  /** Generic voices for the arena's thugs (VESPER's shared takes). */
  pain: Array.from({ length: 8 }, (_, i) => `audio/vo/vo_pain_${i + 1}.wav`),
  death: Array.from({ length: 8 }, (_, i) => `audio/vo/vo_death_${i + 1}.wav`),
} as const;

/**
 * Thomas's body sounds' levels (2026-12-17/18). The efforts, pain, death and dive whooshes are made at -20 LUFS (their
 * loudest 0.4 s); a pistol shot plays at about -30, so his breath sits ~4 dB under it, the coat ~10 dB under it, his
 * pain ~2 dB under it and his death about level with it.
 */
export const EFFORT_LEVEL = { jump: 0.2, dive: 0.24, diveWhoosh: 0.32, pain: 0.25, death: 0.32 } as const;

/** The bar's small sounds (2026-12-16, EzAudio, tools/audio/gen_bar_sfx.py), by the cue the bar's people give. */
export const BAR_SFX = {
  clink: set('bar_clink', 3),
  cough: set('bar_cough', 2),
  laugh: set('bar_laugh', 2),
  cards: set('bar_cards', 2),
  chips: set('bar_chips', 2),
  register: set('bar_register', 1),
  wipe: set('bar_wipe', 1),
  hiccup: set('bar_hiccup', 2),
  knock: set('hit_wood', 8),
  coins: set('coins', 2),
} as const;
/** How loud each is, before distance. */
export const BAR_SFX_LEVEL: Record<keyof typeof BAR_SFX, number> = {
  clink: 0.35,
  cough: 0.45,
  laugh: 0.4,
  cards: 0.4,
  chips: 0.4,
  register: 0.45,
  wipe: 0.25,
  hiccup: 0.5,
  knock: 0.25,
  coins: 0.35,
};

/** The street dogs' barks (2026-12-16, EzAudio): a run of them varies take by take. */
export const DOG_BARK: Record<string, readonly string[]> = {
  jack: [1, 2, 3].map((n) => `audio/sfx/dog_jack_bark_${n}.ogg`),
  podengo: [1, 2, 3].map((n) => `audio/sfx/dog_podengo_bark_${n}.ogg`),
};
export const DOG_BARK_LEVEL: Record<string, number> = { jack: 0.55, podengo: 0.7 };

/** Looping beds under the street (spec 0012). */
export const BEDS = {
  rain: 'audio/amb/rain_loop.ogg',
  city: 'audio/amb/amb_city.ogg',
  traffic: 'audio/amb/traffic.ogg',
  /** The bar's room tone: a dozen people talking, glasses, a laugh (2026-12-17, gen_bar_sfx.py murmur + mix_new_sfx.py). */
  bar: 'audio/amb/bar_murmur.ogg',
  /** Two men talking low: follows whoever is talking in the bar, louder as Thomas comes near. */
  barTalk: 'audio/amb/bar_talk.ogg',
  /** The Riverside's pianist (2026-12-22, gen_jukebox.py hotel_piano + mix_hotel_piano.py): very soft. */
  piano: 'audio/music/hotel_piano.ogg',
  yard: 'audio/amb/amb_warehouse.ogg',
  harbor: 'audio/amb/amb_harbor.ogg',
  /** Outdoors (spec 0033): close rain on the pavement over `rain`, and a far city hum under `city`. */
  streetRain: 'audio/amb/street_rain_pavement.ogg',
  cityHum: 'audio/amb/street_city_hum.ogg',
} as const;

/** The street's one-shots (spec 0033 §2c, tools/audio/gen_bar_sfx.py --street): one take each. */
export const STREET = {
  wetStep: set('street_wet_step', 4),
  splash: set('street_splash', 2),
  tyreSplash: set('street_tyre_splash', 1),
  horn: set('street_horn', 1),
  brakes: set('street_brakes', 1),
  drip: set('street_drip', 1),
  foghorn: set('street_foghorn', 1),
  /** VESPER's siren, to be converted from its 4 MB wav. */
  siren: ['audio/sfx/siren.ogg'],
} as const;

/** The street's positional loops (spec 0033 §2b). */
export const STREET_LOOPS = {
  gutter: 'audio/amb/street_gutter.ogg',
  neon: 'audio/amb/street_neon_buzz.ogg',
  sizzle: 'audio/amb/street_sizzle.ogg',
  subway: 'audio/amb/street_subway_rumble.ogg',
  umbrella: 'audio/amb/street_umbrella_rain.ogg',
  carHiss: 'audio/amb/street_car_hiss.ogg',
} as const;

/** The jukebox's five songs (public/audio/music): the jazz club and the radio play them too. */
export const JUKE_SONGS: readonly string[] = ['eleven_forty_seven', 'delancey_shuffle', 'last_train', 'neon_and_rain', 'before_the_tone'].map(
  (id) => `audio/music/juke_${id}.ogg`,
);

/** Volumes before distance, and ranges in metres (spec 0033 §2). */
export const STREET_LEVEL = {
  streetRain: 0.24,
  rain: 0.24,
  cityHum: 0.16,
  city: 0.12,
  jazz: { volume: 0.38, range: 24 },
  bar: { volume: 0.3, range: 16 }, // the bar's room tone at its door (bar_murmur.ogg is -24 LUFS)
  piano: { volume: 0.3, range: 13 }, // the lobby's piano through the revolving door
  neon: { volume: 0.12, range: 6 },
  sizzle: { volume: 0.3, range: 10 },
  subway: { volume: 0.3, range: 18 },
  gutter: { volume: 0.32, range: 7 },
  radio: { volume: 0.16, range: 14 },
  umbrella: { volume: 0.18, range: 5 },
  carHiss: { volume: 0.38, range: 35 },
  horn: { volume: 0.4, range: 60 },
  brakes: { volume: 0.3, range: 30 },
  tyreSplash: { volume: 0.32, range: 20 },
  wetStep: { walk: 0.22, run: 0.32, crouch: 0.08 },
  splash: 0.25,
  walkerStep: { volume: 0.12, range: 10 },
  drip: { volume: 0.25, range: 6 },
  siren: { volume: 0.12, range: 400 },
  foghorn: { volume: 0.18, east: 0.3, range: 400 },
} as const;

export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/**
 * The apartment's sounds (spec 0037 §5; tools/audio/gen_bar_sfx.py --apartment, make_apartment_synth.py,
 * gen_opening.py), and how loud each is (before any bus). Loops: alarm, tapeHiss, radioLoop, tvHum. The rain on the window is
 * the existing beds (ROOM_SOUND).
 */
const apt = (name: string) => `audio/sfx/apartment/${name}.ogg`;
export const APARTMENT_SFX = {
  alarm: apt('alarm'),
  tap: apt('tap'),
  drain: apt('drain'),
  machineClick: apt('machine_click'),
  machineBeep: apt('machine_beep'),
  machineRewind: apt('machine_rewind'),
  tapeHiss: apt('tape_hiss'),
  /** Message 3: nobody, breathing, then the line clicks dead (already on the machine's tape). */
  breath: apt('breath'),
  dial: apt('dial'),
  /** One ring heard down the line: 2 s on, 2 s off (play it twice for two rings). */
  ring: apt('ring'),
  pickup: apt('pickup'),
  chain: apt('chain'),
  lock: apt('lock'),
  /** He takes his wet leather coat off the armchair and shrugs it on. */
  coatOn: apt('coat_on'),
  /** The 1949 set switched on: the knob, the tube warming (1.6 s). Then tvHum, at the same volume, while it's on. */
  tvOn: apt('tv_on'),
  /** The set left on: hum, line whistle, a breath of static (loops). */
  tvHum: apt('tv_hum'),
  /** A neighbour's radio through the wall: duck it while the Health Board's bulletin plays. */
  radioLoop: apt('radio_loop'),
  /** Wet steps in the rain, about 2.4 s, over the fade to Delancey. */
  stepsRain: apt('steps_rain'),
} as const;
export const APARTMENT_SFX_LEVEL: Record<keyof typeof APARTMENT_SFX, number> = {
  alarm: 0.5,
  tap: 0.45,
  drain: 0.5,
  machineClick: 0.6,
  machineBeep: 0.35,
  machineRewind: 0.5,
  tapeHiss: 0.12,
  breath: 1,
  dial: 0.6,
  ring: 0.5,
  pickup: 0.6,
  chain: 0.6,
  lock: 0.6,
  coatOn: 0.6,
  tvOn: 0.35,
  tvHum: 0.35,
  radioLoop: 0.1,
  stepsRain: 0.7,
};
/** The Health Board's bulletin: a fixed name (its text's slug makes too long a path for Windows). */
export const HEALTH_BOARD_BULLETIN = 'audio/vo/street/announcer_bulletin.ogg';
