import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  output,
  signal,
} from '@angular/core';
import { type HealKind, HEALS } from '../engine/loot';
import {
  ATTRIBUTE_INFO,
  ATTRIBUTES,
  Attribute,
  Progression,
  Skill,
  SKILL_INFO,
  SKILL_MAX_RANK,
  SKILLS,
} from '../engine/progression';
import { GameStore } from '../state/game-store';

/**
 * Thomas Pierce's case file, open on the desk (VESPER's character sheet, spec 0013). The left page holds his stats:
 * photo, level, XP, the attributes to spend points on, and what they add up to. The right page holds his skills.
 * Typed in a typewriter face, headings stamped in red, over VESPER's painting of the folder.
 * Turn the page (the corner button, or the arrow keys) for what he has on him (spec 0046): his pockets on the left,
 * his guns and the evidence so far on the right.
 */
@Component({
  selector: 'app-case-file',
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    @if (store.progress(); as p) {
      <div class="desk" role="dialog" aria-modal="true" aria-labelledby="cf-name">
        <img class="photo" [src]="photo()" alt="Thomas Pierce's ID photo" />

        @if (page() === 0) {
          <section class="page left turn" aria-label="Stats">
            <h2 class="stamp">Stats</h2>
            <p id="cf-name" class="name">Thomas Pierce</p>
            <p class="sub">Private investigator</p>
            <dl class="facts">
              <dt>Level</dt>
              <dd>{{ p.level }}</dd>
              <dt>XP</dt>
              <dd>
                {{ p.xp }} / {{ p.xpNext }}
                <span class="xpbar" aria-hidden="true"
                  ><span [style.width.%]="(p.xp / p.xpNext) * 100"></span
                ></span>
              </dd>
              <dt>Points</dt>
              <dd [class.red]="p.statPoints > 0">
                {{ p.statPoints }}
                @if (p.statPoints > 0) {
                  <small>to spend</small>
                }
              </dd>
            </dl>

            <h3 class="heading">Attributes</h3>
            <ul class="attrs">
              @for (a of attributes; track a) {
                <li>
                  <span class="attr">{{ a }}</span>
                  <span class="num">{{ p.attributes[a] }}</span>
                  <button
                    type="button"
                    class="ink"
                    [disabled]="p.statPoints <= 0"
                    [attr.aria-label]="'Add a point to ' + a"
                    (click)="spendAttribute.emit(a)"
                  >
                    +
                  </button>
                  <span class="info">{{ attributeInfo[a] }}</span>
                </li>
              }
            </ul>

            <h3 class="heading">Condition</h3>
            <dl class="cond">
              <dt>Health</dt>
              <dd>{{ store.health() }}/{{ p.maxHealth }}</dd>
              <dt>Damage</dt>
              <dd>x{{ p.damageMult.toFixed(2) }}</dd>
              <dt>Reload</dt>
              <dd>x{{ (1 / p.reloadMult).toFixed(2) }}</dd>
              <dt>Critical</dt>
              <dd>{{ (p.critChance * 100).toFixed(0) }}%</dd>
            </dl>
          </section>

          <section class="page right turn" aria-label="Skills">
            <h2 class="stamp">Skills</h2>
            <p class="points">
              Points <b [class.red]="p.skillPoints > 0">{{ p.skillPoints }}</b>
            </p>
            <ul class="skills">
              @for (s of skillRows(); track s.id) {
                <li [class.locked]="!s.unlocked">
                  <div class="row">
                    <span class="sname">{{ s.name }}</span>
                    @if (s.unlocked) {
                      <span class="rank">Rank {{ s.rank }}</span>
                      <button
                        type="button"
                        class="ink"
                        [disabled]="p.skillPoints <= 0 || s.rank >= maxRank"
                        [attr.aria-label]="'Raise ' + s.name"
                        (click)="spendSkill.emit(s.id)"
                      >
                        +
                      </button>
                    } @else {
                      <span class="locked-stamp">Locked</span>
                      <button
                        type="button"
                        class="ink wide"
                        [disabled]="p.skillPoints <= 0"
                        [attr.aria-label]="'Unlock ' + s.name"
                        (click)="spendSkill.emit(s.id)"
                      >
                        Unlock
                      </button>
                    }
                  </div>
                  <p class="desc">{{ s.desc }}</p>
                  <p class="effect">{{ s.effect }}</p>
                </li>
              }
            </ul>
            <p class="hint">Each level gives a point of each</p>
          </section>
        } @else {
          <section class="page left turn" aria-label="Pockets">
            <h2 class="stamp">Pockets</h2>
            <p class="name">On his person</p>
            <p class="sub">What Thomas Pierce carries</p>
            @if (store.pockets(); as k) {
              <ul class="carry">
                <li>
                  <img src="/ui/loot/loot_money.png" alt="" />
                  <span class="what">Cash</span>
                  <span class="num">\${{ k.money }}</span>
                </li>
                <li [class.none]="!k.syringes">
                  <img src="/ui/loot/loot_medkit.png" alt="" />
                  <span class="what">Syringes</span>
                  <span class="num">{{ k.syringes }}</span>
                  <span class="use">{{ heal.syringe }}</span>
                  <button type="button" class="ink wide" [disabled]="!canUse(k.syringes)" aria-label="Use a syringe" (click)="useItem.emit('syringe')">Use</button>
                </li>
                <li [class.none]="!k.medkits">
                  <img src="/ui/loot/loot_medkit.png" alt="" />
                  <span class="what">Medkits</span>
                  <span class="num">{{ k.medkits }}</span>
                  <span class="use">{{ heal.medkit }}</span>
                  <button type="button" class="ink wide" [disabled]="!canUse(k.medkits)" aria-label="Use a medkit" (click)="useItem.emit('medkit')">Use</button>
                </li>
                @if (k.bread) {
                  <li>
                    <img src="/ui/loot/loot_bread.png" alt="" />
                    <span class="what">Bread</span>
                    <span class="num">{{ k.bread }}</span>
                    <span class="use">{{ heal.bread }}</span>
                  <button type="button" class="ink wide" [disabled]="!canUse(k.bread)" aria-label="Use bread" (click)="useItem.emit('bread')">Eat</button>
                  </li>
                }
                <li [class.none]="!k.rocks">
                  <img src="/ui/loot/loot_note.png" alt="" class="blank" />
                  <span class="what">Rocks</span>
                  <span class="num">{{ k.rocks }}</span>
                  <span class="use">Thrown, they turn a man's head</span>
                </li>
                @if (k.knuckles) {
                  <li>
                    <img src="/ui/loot/loot_note.png" alt="" class="blank" />
                    <span class="what">Brass knuckles</span>
                    <span class="num">1</span>
                    <span class="use">Fists hit half again as hard</span>
                  </li>
                }
              </ul>
            }
          </section>

          <section class="page right turn" aria-label="Guns and evidence">
            <h2 class="stamp">Guns</h2>
            @if (store.pockets(); as k) {
              @if (k.guns.length) {
                <ul class="guns">
                  @for (g of k.guns; track g.name) {
                    <li>
                      <img src="/ui/loot/loot_ammo.png" alt="" />
                      <span class="sname">{{ g.name }}</span>
                      <span class="rounds"
                        >{{ g.loaded }} loaded ·
                        {{ g.spare === null ? '∞' : g.spare }} spare</span
                      >
                      @if (g.inHand) {
                        <span class="in-hand">In hand</span>
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p class="desc">No gun. Bare hands.</p>
              }
            }
            <h3 class="heading evidence">Evidence</h3>
            @if (store.caseNotes().length) {
              <ol class="notes">
                @for (n of store.caseNotes(); track n.id) {
                  <li>{{ n.title }}</li>
                }
              </ol>
            } @else {
              <p class="desc">Nothing yet.</p>
            }
          </section>
        }

        <button
          type="button"
          class="turn-page ink wide"
          (click)="turn()"
          [attr.aria-label]="page() === 0 ? 'Turn to his pockets' : 'Turn back to his stats'"
        >
          {{ page() === 0 ? 'Pockets  ›' : '‹  Stats' }}
        </button>

        <button type="button" class="close ink wide" (click)="closed.emit()">Close</button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: 5;
      display: grid;
      place-items: center;
      background: rgb(0 0 0 / 72%);
      /* The overlay host lets clicks through to the game; the case file must take them (its buttons). */
      pointer-events: auto;
    }
    .desk {
      position: relative;
      width: min(100vw, calc(100vh * 16 / 9));
      aspect-ratio: 16 / 9;
      container-type: inline-size;
      background: url('/ui/casefile/menu_case_file.webp') center / cover no-repeat;
      font-family: 'Courier New', Courier, monospace;
      color: #2a1f17;
      text-transform: uppercase;
    }
    .photo {
      position: absolute;
      left: 12.9%;
      top: 18.2%;
      width: 11.2%;
      height: 25.6%;
      object-fit: cover;
      filter: sepia(0.25) contrast(1.05);
    }
    .page {
      position: absolute;
      top: 13%;
      font-size: 1.05cqw;
      line-height: 1.6;
    }
    .left {
      left: 26.4%;
      width: 22%;
    }
    .right {
      left: 54.5%;
      width: 33%;
    }
    p,
    dl,
    ul,
    h2,
    h3 {
      margin: 0;
    }
    .stamp {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 1.9cqw;
      letter-spacing: 0.15em;
      color: #9e1a14;
      margin-bottom: 0.4em;
    }
    .name {
      font-size: 1.35cqw;
      font-weight: 700;
    }
    .sub {
      color: #54453a;
      margin-bottom: 0.5em;
    }
    .facts,
    .cond {
      display: grid;
      grid-template-columns: auto 1fr;
      column-gap: 1.2em;
      dt {
        color: #54453a;
      }
    }
    .cond {
      grid-template-columns: 6em 1fr;
      line-height: 1.45;
    }
    .xpbar {
      display: inline-block;
      width: 5em;
      height: 0.45em;
      margin-left: 0.6em;
      border: 1px solid #54453a;
      vertical-align: middle;
      span {
        display: block;
        height: 100%;
        background: #9e1a14;
      }
    }
    .red {
      color: #9e1a14;
      font-weight: 700;
    }
    small {
      font-size: 0.8em;
      color: #9e1a14;
    }
    .heading {
      font-family: Georgia, serif;
      font-size: 1.25cqw;
      letter-spacing: 0.12em;
      color: #9e1a14;
      border-bottom: 1px solid rgb(158 26 20 / 50%);
      margin: 0.9em 0 0.35em;
      font-weight: 400;
    }
    .heading:first-of-type {
      margin-top: 0;
    }
    .left .heading {
      margin-top: 0.9em;
    }
    .attrs {
      list-style: none;
      padding: 0;
      li {
        display: grid;
        grid-template-columns: 8.2em 1.4em 1.9em 1fr;
        align-items: center;
      }
    }
    .info {
      font-size: 0.78em;
      color: #54453a;
      text-transform: none;
    }
    .num,
    .rank {
      font-weight: 700;
    }
    .ink {
      font: inherit;
      font-weight: 700;
      color: #9e1a14;
      background: rgb(255 248 230 / 35%);
      border: 1px solid rgb(84 69 58 / 70%);
      border-radius: 2px;
      width: 1.5em;
      height: 1.4em;
      line-height: 1;
      padding: 0;
      cursor: pointer;
      text-transform: uppercase;
    }
    .ink.wide {
      width: auto;
      padding: 0 0.6em;
    }
    .ink:hover:not(:disabled),
    .ink:focus-visible {
      background: #9e1a14;
      color: #f4ead6;
      outline: none;
    }
    .ink:disabled {
      color: #8f8272;
      border-color: rgb(84 69 58 / 30%);
      cursor: default;
    }
    .points {
      margin-bottom: 0.8em;
      color: #54453a;
    }
    .skills {
      list-style: none;
      padding: 0;
      li {
        margin-bottom: 1.3em;
      }
    }
    .row {
      display: flex;
      align-items: center;
      gap: 1.2em;
    }
    .sname {
      font-size: 1.2cqw;
      font-weight: 700;
      min-width: 9em;
    }
    .locked .sname {
      color: #54453a;
    }
    .locked-stamp {
      color: #6d5f52;
      border: 2px solid #6d5f52;
      padding: 0 0.4em;
      transform: rotate(-4deg);
      font-weight: 700;
      letter-spacing: 0.1em;
    }
    .desc {
      color: #54453a;
      padding-left: 0.6em;
    }
    .effect {
      color: #9e1a14;
      padding-left: 0.6em;
      font-size: 0.9em;
    }
    .locked .effect {
      color: #6d5f52;
    }
    .hint {
      color: #6d5f52;
      font-size: 0.85em;
    }
    /* The page turns (spec 0046): each sheet swings in from the spine. */
    .turn {
      animation: turn-in 380ms ease-out both;
      transform-origin: left center;
    }
    .left.turn {
      transform-origin: right center;
    }
    @keyframes turn-in {
      from {
        opacity: 0;
        transform: perspective(60cqw) rotateY(-70deg);
      }
      to {
        opacity: 1;
        transform: perspective(60cqw) rotateY(0deg);
      }
    }
    .left.turn {
      animation-name: turn-in-left;
    }
    @keyframes turn-in-left {
      from {
        opacity: 0;
        transform: perspective(60cqw) rotateY(70deg);
      }
      to {
        opacity: 1;
        transform: perspective(60cqw) rotateY(0deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .turn {
        animation-duration: 1ms;
      }
    }
    .carry,
    .guns,
    .notes {
      list-style: none;
      padding: 0;
    }
    .carry li {
      display: grid;
      grid-template-columns: 2.4em 1fr 3em;
      align-items: center;
      margin-top: 0.7em;
      img {
        width: 1.9em;
        height: 1.9em;
        object-fit: contain;
        grid-row: span 2;
      }
      .blank {
        opacity: 0.35;
      }
      .num {
        text-align: right;
        font-size: 1.25cqw;
      }
      .use {
        grid-column: 2 / 4;
        font-size: 0.78em;
        color: #54453a;
        text-transform: none;
        line-height: 1.25;
      }
    }
    .carry li:has(.ink) .use {
      grid-column: 2;
    }
    .carry .ink {
      justify-self: end;
    }
    .carry li.none {
      color: #8f8272;
      img {
        opacity: 0.35;
      }
    }
    .guns li {
      display: grid;
      grid-template-columns: 2.2em 11em 1fr auto;
      align-items: center;
      margin-bottom: 0.45em;
      img {
        width: 1.7em;
        height: 1.7em;
        object-fit: contain;
      }
    }
    .rounds {
      color: #54453a;
    }
    .in-hand {
      color: #9e1a14;
      border: 2px solid #9e1a14;
      padding: 0 0.4em;
      transform: rotate(-4deg);
      font-weight: 700;
      letter-spacing: 0.1em;
      font-size: 0.85em;
    }
    .heading.evidence {
      margin-top: 1.4em;
    }
    .notes {
      columns: 2;
      column-gap: 1.5em;
      font-size: 0.9em;
      line-height: 1.5;
      li::before {
        content: '· ';
        color: #9e1a14;
      }
    }
    .turn-page {
      position: absolute;
      right: 19%;
      bottom: 9.5%;
      font-family: 'Courier New', Courier, monospace;
      font-size: 1.1cqw;
      height: 1.8em;
    }
    .close {
      position: absolute;
      right: 11%;
      bottom: 9.5%;
      font-family: 'Courier New', Courier, monospace;
      font-size: 1.1cqw;
      height: 1.8em;
    }
  `,
})
export class CaseFile {
  protected readonly store = inject(GameStore);
  readonly spendAttribute = output<Attribute>();
  readonly spendSkill = output<Skill>();
  /** Something of his to use now: the case file closes and he does it. */
  readonly useItem = output<HealKind>();
  readonly closed = output<void>();
  /** Which spread is open: 0 his stats and skills, 1 his pockets, guns and evidence. */
  protected readonly page = signal(0);
  /** What each of them does. */
  protected readonly heal = {
    syringe: `${HEALS.syringe.seconds} s · +${HEALS.syringe.share * 100}% health`,
    medkit: `${HEALS.medkit.seconds} s · +${HEALS.medkit.share * 100}% health`,
    bread: `${HEALS.bread.seconds} s · +${HEALS.bread.share * 100}% health`,
  };

  /** Can he use one of these: he has one, he's hurt, and his hands are free. */
  protected canUse(count: number | undefined): boolean {
    return !!count && !this.store.tending() && this.store.health() < this.store.maxHealth();
  }

  protected turn(): void {
    this.page.update((p) => 1 - p);
  }

  protected onKey(e: KeyboardEvent): void {
    if (
      e.code === 'ArrowRight' ||
      e.code === 'ArrowLeft' ||
      e.code === 'PageDown' ||
      e.code === 'PageUp'
    ) {
      e.preventDefault();
      this.turn();
    }
  }
  protected readonly attributes = ATTRIBUTES;
  protected readonly attributeInfo = ATTRIBUTE_INFO;
  protected readonly maxRank = SKILL_MAX_RANK;

  /** His photo gets worse as he loses health (VESPER's four prints). */
  protected readonly photo = computed(() => {
    const f = this.store.health() / Math.max(1, this.store.maxHealth());
    const stage = f > 0.75 ? 1 : f > 0.5 ? 2 : f > 0.25 ? 3 : 4;
    return `/ui/casefile/photo_pierce_${stage}.png`;
  });

  protected readonly skillRows = computed(() => {
    const p = this.store.progress();
    // A throwaway Progression gives the skill's effect text at its rank, as the engine computes it.
    const calc = new Progression();
    for (const [id, r] of Object.entries(p?.skills ?? {})) calc.ranks.set(id as Skill, r as number);
    return SKILLS.map((id) => {
      const info = SKILL_INFO[id];
      const unlocked = calc.has(id);
      return {
        id,
        name: info.name,
        desc: info.desc,
        unlocked,
        rank: calc.rank(id),
        effect: unlocked
          ? `${calc.skillEffect(id)} · next ${info.perRank}`
          : `1 point; then a rank: ${info.perRank}`,
      };
    });
  });

  constructor() {
    const host = inject(ElementRef<HTMLElement>);
    afterNextRender(() =>
      (host.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus(),
    );
  }
}
