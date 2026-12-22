import * as THREE from 'three';
import type { Conversation, TalkChoice, TalkLine } from '../dialogue';
import type { ClueView } from '../game-events';
import type { LootItem } from '../loot';
import type { RoomPerson } from '../map/rooms/bar';
import { RoomPeople } from '../map/rooms/room-people';
import { DINER, DINER_SPOTS, type Diner, inDiner } from '../map/whitlock/whitlock-diner';
import { WX, wx } from '../map/whitlock/whitlock-layout';
import { voiceSlug } from '../sound-bank';
import { THOMAS } from './thomas-lines';

/**
 * The Linden Diner, across the avenue from the Whitlock (the user, 2026-12-21: "make it so the player can enter and
 * maybe get some clues of what the owner thinks happened, like a gossip kind of thing ... He will be able to buy some
 * bread or pastry"). Open all night. Gus, behind his counter, has been watching the patrol car since he came down to
 * open. What he says fits what the night people can know (the story's rule 9: the city wakes at 23:47 and nobody
 * remembers ten o'clock): he saw nothing happen, only the car already there when he opened, a lock nobody owns, a doctor
 * who wrote in a black book at his counter. Two of his things go on the case notes (optional finds), one is a tip for
 * the alley; the rest is the street's talk. The corner booth is the booth in Pierce's photograph (a third find).
 *
 * Gus is voiced by tools/audio/gen_diner.py (IndexTTS-2.5, a LibriVox reader of his own), into audio/vo/diner/.
 */

export const DINER_VO = (text: string): string => `audio/vo/diner/${voiceSlug(text)}.ogg`;
const THOMAS_VO = (key: string): string => `audio/vo/thomas/${key}.ogg`;

/** Everything Gus says (gen_diner.py voices each by its text). */
export const GUS = {
  hello: "Come in, come in, shut the door, you're letting the rain in. Coffee's fresh. The pie's from yesterday.",
  what1: "The doctor, top floor of the Whitlock. Doctor Graves. The gas, they're saying.",
  what2: "I come down to open, ten past twelve, and the prowl car's already sitting there, its lamp going round.",
  what3: "Already there. So who called them? Nobody on this street was up yet. Nobody's ever up yet.",
  knew1: 'She came in late, after midnight, two, three nights a week. Black coffee and a slice of whatever pie.',
  knew2: 'Sat right there, end of the counter, where she could see the door. Wrote in a little black book the whole time.',
  knew3: 'I said to her once, you writing about me, Doctor? She said, I write about everybody, Gus.',
  odd1: "Tonight there's a new padlock on the Whitlock's cellar door, round the back. Shiny. I saw it when I took the cans out.",
  odd2: "The super says it isn't his. So whose is it? Somebody has a key to that house the super doesn't.",
  cops1: "The young one on the door won't come in. Not on duty, not with the captain on the radio.",
  cops2: 'And Mulligan walks the alley, end to end. Twenty years on that beat, and the man has never once looked up.',
  say1: "The late edition says a tall man in a long coat, on her stairs, about ten o'clock.",
  say2: "Ten o'clock! Who's up at ten? I'm asleep at ten. My wife's asleep at ten. The whole street's asleep at ten.",
  say3: 'And Mrs. Kessler at the Linden Arms says the doctor had a fella. Nobody ever saw him. Mrs. Kessler sees everything.',
  biz1: 'Cabbies, nurses off the late shift, a girl who sings down in the Narrows. Now cops who want their coffee for nothing.',
  biz2: "Thirty-one years behind this counter. And every night I open up, somebody's been at my coffee urn. My wife says it's me.",
  biz3: 'Never once have I seen the sun come up over Linden Avenue. Not once.',
  rolls: "Kaiser rolls, baked tonight. A dollar the bag of three, and I'm robbing myself.",
  crullers: "Crullers. My wife fries them. Two for a dollar, and don't tell her.",
  short: "Then you're short. Here, take one. You'll pay me next time.",
} as const;

/** What goes on the case notes from the diner (optional finds: chapter 3 spreads these into its clues). */
export const DINER_CLUES: Record<string, ClueView> = {
  whitGusBook: {
    title: 'GUS: HER LITTLE BLACK BOOK',
    picture: null,
    text: 'The Linden Diner\'s owner. She came in after midnight, two or three nights a week: black coffee, a slice of pie, the end of the counter where she could see the door. She wrote in a little black book the whole time. "I write about everybody, Gus."',
    isClue: true,
  },
  whitGusLock: {
    title: 'GUS: A LOCK NOBODY OWNS',
    picture: null,
    text: "Gus saw a new padlock on the Whitlock's cellar door tonight, round the back, shiny. The super says it isn't his. And when Gus came down to open, at ten past twelve, the prowl car was already there: nobody on the street was up to call it.",
    isClue: true,
  },
  whitBooth: {
    title: 'THE CORNER BOOTH',
    picture: 'clues/whitlock_booth.webp',
    text: 'The booth by the window, in the diner across from her house. The red seat, the chrome edge of the table, the dark glass behind it with the gold letters on it, backwards. The booth in the photograph on your nightstand. You have never been in here in your life.',
    isClue: true,
  },
};

/** What the chapter lends the diner. */
export interface DinerHost {
  scene: THREE.Scene;
  map(): Diner | null;
  loadModel(url: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null>;
  cash(): number;
  spend(dollars: number): void;
  pocket(it: LootItem): void;
  /** A clue onto the case notes without its card (heard in a talk); one looked at (its card). */
  note(id: string): void;
  look(id: string): void;
  thought(key: keyof typeof THOMAS): void;
  /** A line said out loud from a place (subtitled). */
  say(speaker: string, text: string, voice: string, at: { x: number; y: number; z: number }): void;
  emit(text: string): void;
  playerAt(): { x: number; y: number; z: number };
  /** The till's coins; the bell over the door. */
  coins(): void;
  bell(): void;
}

/** Who is in tonight (world): Gus behind his counter, an old man on a stool over his coffee, the singer in a booth. */
const CAST: readonly RoomPerson[] = [
  { name: 'gus', role: 'bar', clip: 'idle', x: wx(DINER_SPOTS.gus.x), z: DINER_SPOTS.gus.z, y: DINER.floor, yaw: 0, acts: [{ clip: 'wipe', every: [9, 18] }, { clip: 'nod', every: [12, 24] }] },
  { name: 'gent', role: 'bar', clip: 'sit_chair', x: wx(DINER_SPOTS.stool.x), z: DINER_SPOTS.stool.z - 0.04, y: DINER.floor + 0.3, yaw: Math.PI, acts: [{ clip: 'sit_nod', every: [10, 22] }] },
  { name: 'singer', role: 'bar', clip: 'sit_chair', x: wx(DINER_SPOTS.singer.x), z: DINER_SPOTS.singer.z, y: DINER.floor, yaw: Math.PI / 2, acts: [{ clip: 'sit_look', every: [8, 18] }] },
];
/** The street's figures cut down for here (10k triangles each, from 40k: gltf-transform simplify, their rigs and clips as they were). */
const MODELS: Record<string, string> = { gus: 'models/ped_cook_diner.glb', gent: 'models/ped_gent_diner.glb', singer: 'models/ped_singer_diner.glb' };

/** A spot of the diner (local x) in the world, at the floor. */
const at = (s: { x: number; z: number }) => ({ x: s.x + WX, z: s.z, y: DINER.floor });

export class LindenDiner {
  private inside = false;
  private greeted = false;
  private gaveOne = false;
  private people: RoomPeople | null = null;
  private disposed = false;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly h: DinerHost) {
    void this.cast();
  }

  /** Gus and his two customers, from the street's own figures (loaded here: map 3 only), lit by the room. */
  private async cast(): Promise<void> {
    const loaded = await Promise.all(Object.entries(MODELS).map(async ([name, url]) => [name, await this.h.loadModel(url)] as const));
    if (this.disposed) return;
    const figures = new Map<string, { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip> }>();
    for (const [name, m] of loaded) {
      if (!m) continue;
      m.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // The regular from the bar keeps his pint in his hand; Gus doesn't serve beer.
        if (mesh.name === 'pint') mesh.visible = false;
        // The room's light on them (a share of their own colours), as on everything in there.
        for (const mat of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
          if (!mat.isMeshStandardMaterial || !mat.map) continue;
          mat.emissive = new THREE.Color(0xffffff);
          mat.emissiveMap = mat.map;
          mat.emissiveIntensity = 0.32;
        }
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5);
      });
      figures.set(name, { scene: m.scene, clips: new Map(m.animations.map((c) => [c.name, c])) });
    }
    this.people = new RoomPeople(this.h.scene, { figure: (name) => figures.get(name) ?? null }, CAST);
  }

  /** Is he in the diner (past its door)? */
  isIn(): boolean {
    const p = this.h.playerAt();
    return inDiner(p.x - WX, p.y, p.z);
  }

  /** Each frame: the door swings for him, the people are there while the room is drawn, Gus says hello. */
  update(dt: number): void {
    const map = this.h.map();
    const p = this.h.playerAt();
    if (map) {
      map.visitor(p.x, p.z);
      if (map.opened) this.h.bell();
      this.people?.show(map.open);
    }
    this.people?.update(dt);
    const now = this.isIn();
    if (now && !this.inside && !this.greeted) {
      this.greeted = true;
      this.h.say('GUS', GUS.hello, DINER_VO(GUS.hello), at(DINER_SPOTS.gus));
      this.timers.push(setTimeout(() => !this.disposed && this.inside && this.h.thought('wlDinerIn'), 6500));
    }
    this.inside = now;
  }

  /** The two things to use: Gus (a talk), the corner booth (a look). */
  interactables(add: (id: string, spot: { x: number; y: number; z: number }, radius: number, prompt: () => string | null, use: () => void) => void, talk: (c: Conversation) => void): void {
    add('wlGus', at(DINER_SPOTS.counter), 1.6, () => (this.isIn() ? 'TALK TO GUS' : null), () => talk(this.conversation()));
    add('wlBooth', at(DINER_SPOTS.booth), 1.2, () => (this.isIn() ? 'LOOK AT THE CORNER BOOTH' : null), () => this.h.look('whitBooth'));
  }

  /** Gus across the counter: what he thinks happened, the street's talk, and something to eat. */
  conversation(): Conversation {
    const gus = (text: string): TalkLine => ({ speaker: 'GUS', text, voice: DINER_VO(text) });
    const me = (key: keyof typeof THOMAS): TalkLine => ({ speaker: 'THOMAS', text: THOMAS[key], voice: THOMAS_VO(key) });
    const buy = (id: string, label: string, line: string, n: number, name: string): TalkChoice => ({
      id,
      label: `${label} · $1`,
      repeat: true,
      when: () => this.h.cash() >= 1,
      reply: [gus(line)],
      then: () => {
        this.h.spend(1);
        this.h.coins();
        this.h.pocket({ kind: 'bread', amount: n, name });
      },
    });
    return {
      id: 'gus',
      title: 'GUS, BEHIND THE COUNTER',
      sub: 'WHITES, A PAPER CAP, A TOWEL OVER ONE SHOULDER. HE HAS BEEN WATCHING THE PATROL CAR ACROSS THE STREET ALL NIGHT.',
      choices: [
        { id: 'gusWhat', label: '"WHAT HAPPENED ACROSS THE STREET?"', reply: [gus(GUS.what1), gus(GUS.what2), gus(GUS.what3), me('wlGusCalled')] },
        { id: 'gusKnew', label: '"DID YOU KNOW HER?"', reply: [gus(GUS.knew1), gus(GUS.knew2), gus(GUS.knew3), me('wlGusBook')], then: () => this.h.note('whitGusBook') },
        { id: 'gusOdd', label: '"ANYTHING ODD OVER THERE LATELY?"', reply: [gus(GUS.odd1), gus(GUS.odd2), me('wlGusLock')], then: () => this.h.note('whitGusLock') },
        { id: 'gusCops', label: '"THE POLICE BEEN IN?"', reply: [gus(GUS.cops1), gus(GUS.cops2), me('wlGusLook')], then: () => this.h.emit('MULLIGAN NEVER LOOKS UP') },
        { id: 'gusSay', label: '"WHAT ARE PEOPLE SAYING?"', reply: [gus(GUS.say1), gus(GUS.say2), me('wlGusTen'), gus(GUS.say3)] },
        { id: 'gusBiz', label: '"QUIET NIGHT?"', reply: [gus(GUS.biz1), gus(GUS.biz2), gus(GUS.biz3)] },
        buy('gusRolls', '"A BAG OF KAISER ROLLS."', GUS.rolls, 3, '3 KAISER ROLLS'),
        buy('gusCrullers', '"A COUPLE OF CRULLERS."', GUS.crullers, 2, '2 CRULLERS'),
        {
          id: 'gusShort',
          label: '"I\'M A LITTLE SHORT TONIGHT."',
          when: () => this.h.cash() < 1 && !this.gaveOne,
          reply: [gus(GUS.short)],
          then: () => {
            this.gaveOne = true;
            this.h.pocket({ kind: 'bread', amount: 1, name: 'A KAISER ROLL' });
          },
        },
      ],
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.timers) clearTimeout(t);
    this.people?.dispose();
    this.people = null;
  }
}
