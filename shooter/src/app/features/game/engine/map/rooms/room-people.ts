import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Pedestrians } from '../pedestrians';
import type { BarCue, RoomPerson } from './bar';
import { pianist } from './pianist';

const FADE = 0.45;
const rand = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

interface Figure {
  person: RoomPerson;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  base: THREE.AnimationAction;
  clips: Map<string, THREE.AnimationClip>;
  /** What's playing over the base, if anything (an act, or their turn to talk). */
  current: THREE.AnimationAction | null;
  /** Seconds until they next do one of their acts. */
  wait: number;
  talking: boolean;
  /** Seconds until their next noise of their own. */
  noise: number;
  /** Hands at the piano, on top of the clip. */
  play?: ReturnType<typeof pianist>;
}

interface TalkGroup {
  members: Figure[];
  speaker: number;
  /** Seconds left in this turn; a pause between turns is a turn with nobody speaking (speaker -1). */
  left: number;
  /** Who spoke last. */
  last?: number;
}

/**
 * The people who stay inside a room (spec 0025; behaviour 2026-12-16): the street's own figures (ped GLBs), cloned and
 * set at their places. Each rests in a base clip (standing, sitting, smoking) and, now and then, after a pause of its
 * own, does one of its acts once (a drink, a hiccup, pouring a pint) before going back to it. People in a talk group
 * take turns: one plays the talking clip while the others listen in their base clip, with a beat between turns. A
 * drinker holds their glass in the right hand all along (the model's own glass, shown only for them). They are only drawn and animated while Thomas is in the room.
 */
export class RoomPeople {
  private readonly figures: Figure[] = [];
  private readonly groups = new Map<string, TalkGroup>();
  private shown = false;
  /** Seconds into the piano's piece as it is heard now (null: not sounding), for whoever plays it. */
  heard: () => number | null = () => null;
  /** Sounds due during an act: seconds left, what, who. */
  private cues: { t: number; cue: BarCue; f: Figure }[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    peds: Pick<Pedestrians, 'figure'>,
    people: readonly RoomPerson[],
    private readonly sound?: (cue: BarCue, x: number, z: number) => void,
  ) {
    for (const p of people) {
      const fig = peds.figure(p.name, p.role);
      const clip = fig?.clips.get(p.clip);
      if (!fig || !clip) continue;
      const root = cloneSkinned(fig.scene);
      root.position.set(p.x, p.y ?? 0, p.z);
      root.rotation.y = p.yaw;
      root.visible = false;
      root.traverse((o) => {
        // The glass the model carries in its hand: only drinkers have one.
        if (/^(pint|tumbler)/.test(o.name)) o.visible = o.name.startsWith(p.hold ?? '-');
        if (!(o instanceof THREE.Mesh)) return;
        for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
          if (m.name !== 'Glass') continue;
          m.transparent = true;
          m.opacity = 0.32;
          m.depthWrite = false;
          m.roughness = 0.08;
        }
        o.castShadow = true;
        o.frustumCulled = false;
        if (p.tint === undefined) return;
        // Their clothes another colour; skin and hair stay.
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const tinted = mats.map((m) => {
          const s = m as THREE.MeshStandardMaterial;
          if (!/coat|jacket|suit|cloth|trouser|vest/i.test(s.name)) return s;
          const c = s.clone();
          c.color.setHex(p.tint ?? 0xffffff);
          return c;
        });
        o.material = Array.isArray(o.material) ? tinted : tinted[0];
      });
      const mixer = new THREE.AnimationMixer(root);
      const base = mixer.clipAction(clip);
      base.play();
      base.time = Math.random() * clip.duration;
      scene.add(root);
      const f: Figure = {
        person: p,
        root,
        mixer,
        base,
        clips: fig.clips,
        current: null,
        // The first act comes some way into the visit, not as he walks in.
        wait: p.acts?.length ? rand(p.acts[0].every) * (0.3 + Math.random() * 0.7) : Infinity,
        talking: false,
        noise: p.noises ? rand(p.noises.every) * Math.random() : Infinity,
        play: p.piano ? pianist(root, p.piano) : null,
      };
      mixer.addEventListener('finished', (e) => {
        if (e.action === f.current && !f.talking) this.backToBase(f);
      });
      this.figures.push(f);
      if (p.talk) {
        const g = this.groups.get(p.talk.group) ?? { members: [], speaker: -1, left: 1 + Math.random() * 2 };
        g.members.push(f);
        this.groups.set(p.talk.group, g);
      }
    }
  }

  private play(f: Figure, name: string, once: boolean): boolean {
    for (const [cue, t] of f.person.acts?.find((a) => a.clip === name)?.sfx ?? []) this.cues.push({ t, cue, f });
    const clip = f.clips.get(name);
    if (!clip) return false;
    const a = f.mixer.clipAction(clip);
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.play();
    (f.current ?? f.base).crossFadeTo(a, FADE, false);
    f.current = a;
    return true;
  }

  private backToBase(f: Figure): void {
    const from = f.current;
    f.current = null;
    f.base.enabled = true;
    f.base.setEffectiveWeight(1);
    f.base.play();
    if (from) from.crossFadeTo(f.base, FADE, false);
    const acts = f.person.acts;
    f.wait = acts?.length ? rand(acts[Math.floor(Math.random() * acts.length)].every) : Infinity;
  }

  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    if (!on) this.cues = [];
    for (const f of this.figures) f.root.visible = on;
  }

  update(dt: number): void {
    if (!this.shown) return;
    for (const g of this.groups.values()) this.converse(g, dt);
    for (const c of this.cues) c.t -= dt;
    for (const c of this.cues) if (c.t <= 0) this.say(c.cue, c.f);
    this.cues = this.cues.filter((c) => c.t > 0);
    for (const f of this.figures) {
      f.mixer.update(dt);
      f.play?.(dt, this.heard());
      const n = f.person.noises;
      if (n && (f.noise -= dt) <= 0) {
        if (f.talking) f.noise = 1.5;
        else {
          this.say(n.cues[Math.floor(Math.random() * n.cues.length)], f);
          f.noise = rand(n.every);
        }
      }
      if (f.talking || f.current) continue;
      f.wait -= dt;
      if (f.wait > 0) continue;
      const acts = f.person.acts ?? [];
      const act = acts[Math.floor(Math.random() * acts.length)];
      if (!act || !this.play(f, act.clip, true)) f.wait = Infinity;
    }
  }

  private say(cue: BarCue, f: Figure): void {
    this.sound?.(cue, f.root.position.x, f.root.position.z);
  }

  /** Where somebody is talking right now (for the murmur of their conversation). */
  speakers(): { x: number; z: number }[] {
    if (!this.shown) return [];
    return this.figures.filter((f) => f.talking).map((f) => ({ x: f.root.position.x, z: f.root.position.z }));
  }

  /** The talk passes round: a turn of `turn` seconds each, a beat of quiet between, never the same man twice running. */
  private converse(g: TalkGroup, dt: number): void {
    g.left -= dt;
    if (g.left > 0) return;
    const now = g.members[g.speaker];
    if (now) {
      now.talking = false;
      this.backToBase(now);
      g.speaker = -1;
      g.left = 0.6 + Math.random() * 1.4;
      return;
    }
    // Somebody busy with an act (a drink) waits for the next turn.
    const free = g.members.map((m, i) => i).filter((i) => !g.members[i].current && i !== g.last);
    const next = free[Math.floor(Math.random() * free.length)];
    if (next === undefined) {
      g.left = 0.5;
      return;
    }
    const f = g.members[next];
    const talk = f.person.talk;
    if (!talk || !this.play(f, talk.clip, false)) {
      g.left = 2;
      return;
    }
    f.talking = true;
    g.speaker = next;
    g.last = next;
    g.left = rand(talk.turn);
  }

  dispose(): void {
    for (const f of this.figures) {
      f.mixer.stopAllAction();
      this.scene.remove(f.root);
    }
    this.figures.length = 0;
    this.groups.clear();
  }
}
