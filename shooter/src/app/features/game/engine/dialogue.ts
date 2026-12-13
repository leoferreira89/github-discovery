/**
 * Conversations (spec 0017), after VESPER's `hud.show_choices`: who Thomas is talking to and what he sees, the things
 * he can say (some need Charisma: "[CHARISMA 1] ..."), NEVERMIND to walk off, and the answer, line by line. Asking
 * something goes back to what's left to ask; a choice can end the talk. Pure: no three.js, no DOM.
 */

export interface TalkLine {
  /** 'THOMAS' for what he says or thinks; otherwise who answers ("LOOKOUT"). */
  speaker: string;
  text: string;
  /** A recording of the line, if there is one. */
  voice?: string;
}

export interface TalkChoice {
  id: string;
  /** What Thomas says: "\"WHERE'S HART?\"". */
  label: string;
  /** Charisma it needs; with less, picking it gets `fail`. */
  charisma?: number;
  /** Offered only while this holds (a clue found, say). */
  when?: () => boolean;
  /** Can be asked again (default: once). */
  repeat?: boolean;
  reply: TalkLine[];
  /** Too little Charisma: what he thinks instead (default: VESPER's "I don't have the voice for it tonight"). */
  fail?: TalkLine[];
  /** Once its reply has been read. */
  then?: () => void;
  /** The talk is over after the reply. */
  ends?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  /** What he sees: "A RED EYE ON HIS ARMBAND, HIS BACK TO THE ALLEY DOOR." */
  sub: string;
  choices: TalkChoice[];
}

/** What the UI shows: the choices, or one line of the answer. */
export interface TalkView {
  title: string;
  sub: string;
  choices: { label: string; locked: boolean }[] | null;
  line: TalkLine | null;
}

export const NEVERMIND = 'NEVERMIND';

export const failLine = (charisma: number): TalkLine => ({
  speaker: 'THOMAS',
  text: `I don't have the voice for it tonight. He'd laugh in my face. (Needs Charisma ${charisma}.)`,
});

/** One conversation, open. `asked` is kept by the caller, so what was asked stays asked the next time. */
export class Talk {
  private lines: TalkLine[] = [];
  private index = 0;
  private picked: TalkChoice | null = null;
  private pickedOk = false;
  open = true;

  constructor(
    readonly conv: Conversation,
    private readonly charisma: () => number,
    private readonly asked: Set<string>,
  ) {}

  /** What's left to ask, in order; NEVERMIND last. */
  offered(): TalkChoice[] {
    return this.conv.choices.filter((c) => (c.when?.() ?? true) && (c.repeat || !this.asked.has(c.id)));
  }

  private locked(c: TalkChoice): boolean {
    return (c.charisma ?? 0) > this.charisma();
  }

  view(): TalkView {
    const { title, sub } = this.conv;
    if (this.lines.length) return { title, sub, choices: null, line: this.lines[this.index] };
    const choices = this.offered().map((c) => ({
      label: c.charisma ? `[CHARISMA ${c.charisma}] ${c.label}` : c.label,
      locked: this.locked(c),
    }));
    return { title, sub, choices: [...choices, { label: NEVERMIND, locked: false }], line: null };
  }

  /** Picks choice i of view().choices; returns the line to voice, if any. */
  choose(i: number): TalkLine | null {
    if (this.lines.length) return null;
    const offered = this.offered();
    if (i === offered.length) {
      this.open = false; // NEVERMIND
      return null;
    }
    const c = offered[i];
    if (!c) return null;
    this.picked = c;
    this.pickedOk = !this.locked(c);
    this.lines = this.pickedOk ? c.reply : (c.fail ?? [failLine(c.charisma ?? 0)]);
    this.index = 0;
    if (this.pickedOk) this.asked.add(c.id);
    if (!this.lines.length) return this.finishReply();
    return this.lines[0];
  }

  /** The next line of the answer (or back to the choices). Returns the new line to voice, if any. */
  next(): TalkLine | null {
    if (!this.lines.length) return null;
    this.index++;
    if (this.index < this.lines.length) return this.lines[this.index];
    return this.finishReply();
  }

  private finishReply(): null {
    const c = this.picked;
    const ok = this.pickedOk;
    this.lines = [];
    this.picked = null;
    if (c && ok) {
      c.then?.();
      if (c.ends) this.open = false;
    }
    return null;
  }
}
