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
  thomasPain: set('vo_thomas_pain', 6, 'wav'),
  thomasEffort: set('vo_thomas_effort', 4, 'wav'),
  thomasDeath: ['audio/sfx/vo_thomas_death.wav'],
  /** Generic voices for the arena's thugs (VESPER's shared takes). */
  pain: Array.from({ length: 8 }, (_, i) => `audio/vo/vo_pain_${i + 1}.wav`),
  death: Array.from({ length: 8 }, (_, i) => `audio/vo/vo_death_${i + 1}.wav`),
} as const;

/** Looping beds under the street (spec 0012). */
export const BEDS = {
  rain: 'audio/amb/rain_loop.ogg',
  city: 'audio/amb/amb_city.ogg',
  traffic: 'audio/amb/traffic.ogg',
  bar: 'audio/amb/bar_murmur.wav',
  yard: 'audio/amb/amb_warehouse.ogg',
  harbor: 'audio/amb/amb_harbor.ogg',
} as const;

export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
