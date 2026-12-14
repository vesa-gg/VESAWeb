import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { legendDisplayName } from '../../models/legend-bans';
import {
  VUT_STATS,
  VUT_STAT_KEYS,
  VutCard,
  awardLabel,
  tierLabel,
} from '../../services/vut/vut-rating';

const DIVISION_NAMES: Record<string, string> = {
  '1': 'Pinnacle', '2': 'Vanguard', '3': 'Ascendant', '4': 'Emergent',
  '5': 'Challenger', '6': 'Prospect', '7': 'Aspirant', '8': 'Contenders',
};

/**
 * A VESA Ultimate Team card. Front: OVR and tier top-left, player image
 * centre-left, most-played legend centre, name bar, badges, six face stats.
 * Click (or Enter) flips to the back: the raw season numbers behind the
 * ratings. Sizes itself from its container width (container query units).
 */
@Component({
  selector: 'app-vut-card',
  standalone: true,
  imports: [DecimalPipe],
  template: `
    <div
      class="card"
      [class.flipped]="flipped"
      [attr.data-tier]="card.tier"
      [attr.data-special]="special"
      [attr.role]="flippable ? 'button' : null"
      [attr.tabindex]="flippable ? 0 : null"
      [attr.aria-pressed]="flippable ? flipped : null"
      [attr.aria-label]="ariaLabel"
      (click)="toggle()"
      (keydown.enter)="toggle()"
      (keydown.space)="toggle(); $event.preventDefault()"
    >
      <div class="face front">
        <div class="sheen"></div>
        <div class="top">
          <div class="ovr-block">
            <span class="ovr">{{ card.ovr }}</span>
            <span class="tier">{{ special ? specialLabel : tierName }}</span>
          </div>
          <div class="season-block">
            <span class="track">{{ card.track === 'open' ? 'OPEN' : 'LEAGUE' }}</span>
            <span class="season">{{ seasonShort }}</span>
          </div>
        </div>

        <div class="mid">
          <div class="portrait">
            @if (avatarUrl) {
              <img [src]="avatarUrl" alt="" />
            } @else {
              <span class="initials">{{ initials }}</span>
            }
          </div>
          <div class="legend">
            <span class="legend-mark" aria-hidden="true">{{ legendInitials }}</span>
            <span class="legend-label">Main</span>
            <span class="legend-name">{{ legendName }}</span>
          </div>
        </div>

        <div class="namebar"><span>{{ card.name }}</span></div>

        <div class="badges">
          @if (card.team) {
            <span class="badge team">{{ card.team }}</span>
          }
          @if (divisionName) {
            <span class="badge">{{ divisionName }}</span>
          }
        </div>

        <div class="stats">
          @for (k of statKeys; track k) {
            <div class="stat">
              <span class="stat-value">{{ card.stats[k] }}</span>
              <span class="stat-label">{{ statLabel(k) }}</span>
            </div>
          }
        </div>
      </div>

      @if (flippable) {
        <div class="face back">
          <div class="back-head">
            <span class="back-name">{{ card.name }}</span>
            <span class="back-season">{{ seasonLong }}</span>
          </div>
          <dl class="raw">
            <div><dt>Matches</dt><dd>{{ card.raw.matches }}</dd></div>
            <div><dt>{{ card.track === 'open' ? 'Scrim nights' : 'Sets' }}</dt><dd>{{ card.raw.sets }}</dd></div>
            <div><dt>Kills / match</dt><dd>{{ card.raw.kills / card.raw.matches | number: '1.2-2' }}</dd></div>
            <div><dt>Damage / match</dt><dd>{{ card.raw.damage / card.raw.matches | number: '1.0-0' }}</dd></div>
            <div><dt>Avg placement</dt><dd>{{ card.raw.avgPlacement | number: '1.1-1' }}</dd></div>
            <div><dt>Ast + knocks / match</dt><dd>{{ (card.raw.assists + card.raw.knockdowns) / card.raw.matches | number: '1.2-2' }}</dd></div>
            <div><dt>Time alive</dt><dd>{{ card.raw.survivalShare * 100 | number: '1.0-0' }}%</dd></div>
            <div><dt>Wins</dt><dd>{{ card.raw.wins }}</dd></div>
          </dl>
          @if (card.raw.best; as best) {
            <div class="best">
              <span class="best-label">Best match</span>
              <span class="best-line">{{ best.kills }} kills · {{ best.damage | number: '1.0-0' }} dmg · #{{ best.placement }}</span>
              @if (best.date) {
                <span class="best-date">{{ best.date }}</span>
              }
            </div>
          }
          @if (card.awards.length) {
            <div class="awards">
              @for (a of card.awards; track a) {
                <span class="award">{{ awardName(a) }}</span>
              }
            </div>
          }
          <span class="flip-hint">Click to flip back</span>
        </div>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
      width: 100%;
      max-width: 300px;
      container-type: inline-size;
      perspective: 1200px;
    }
    .card {
      --tier: #c07a4a;
      --tier-deep: #3a2114;
      --tier-ink: #f6e2d2;
      position: relative;
      width: 100%;
      aspect-ratio: 5 / 7;
      transform-style: preserve-3d;
      transition: transform 0.6s cubic-bezier(0.2, 0.7, 0.2, 1);
      font-family: var(--font-body);
      color: var(--tier-ink);
      outline: none;
    }
    .card[role='button'] { cursor: pointer; }
    .card:focus-visible .face { box-shadow: 0 0 0 2px var(--vesa-blue); }
    .card.flipped { transform: rotateY(180deg); }

    .card[data-tier='silver'] { --tier: #c9d0dc; --tier-deep: #22262e; --tier-ink: #eef1f6; }
    .card[data-tier='gold']   { --tier: #f0c35a; --tier-deep: #33260a; --tier-ink: #fff4d6; }
    .card[data-tier='elite']  { --tier: #00d4ff; --tier-deep: #0a1030; --tier-ink: #e6f9ff; --tier-2: #8a6bff; }
    .card[data-special='mvp']           { --tier: #ff2c5c; --tier-deep: #2a0710; --tier-ink: #ffe4ea; }
    .card[data-special='champion']      { --tier: #f5a623; --tier-deep: #2c1a02; --tier-ink: #fff0d2; }
    .card[data-special='top-fragger']   { --tier: #ff7a3d; --tier-deep: #2b0f04; --tier-ink: #ffe9dd; }
    .card[data-special='most-improved'] { --tier: #10b981; --tier-deep: #032218; --tier-ink: #dcfff2; }

    .face {
      position: absolute;
      inset: 0;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      clip-path: polygon(9% 0, 100% 0, 100% 91%, 91% 100%, 0 100%, 0 9%);
      background:
        linear-gradient(160deg, color-mix(in srgb, var(--tier) 22%, transparent) 0%, transparent 42%),
        repeating-linear-gradient(135deg, color-mix(in srgb, var(--tier) 7%, transparent) 0 2px, transparent 2px 9px),
        linear-gradient(180deg, var(--tier-deep) 0%, var(--vesa-void) 100%);
      padding: 6.5cqi 7cqi 6cqi;
      display: flex;
      flex-direction: column;
    }
    /* Hairline frame that follows the cut corners. */
    .face::before {
      content: '';
      position: absolute;
      inset: 0;
      padding: 1.2cqi;
      clip-path: inherit;
      background: linear-gradient(150deg, var(--tier), color-mix(in srgb, var(--tier-2, var(--tier)) 35%, transparent) 55%, var(--tier));
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
      mask-composite: exclude;
      pointer-events: none;
    }
    .card[data-tier='elite'] .face {
      background:
        radial-gradient(120% 60% at 50% 115%, color-mix(in srgb, var(--tier-2) 45%, transparent) 0%, transparent 60%),
        linear-gradient(160deg, color-mix(in srgb, var(--tier) 25%, transparent) 0%, transparent 45%),
        repeating-linear-gradient(0deg, color-mix(in srgb, var(--tier) 9%, transparent) 0 1px, transparent 1px 7cqi),
        linear-gradient(180deg, var(--tier-deep) 0%, var(--vesa-void) 100%);
    }
    .sheen {
      position: absolute;
      inset: 0;
      background: linear-gradient(115deg, transparent 30%, rgba(255, 255, 255, 0.08) 45%, transparent 60%);
      pointer-events: none;
    }

    .top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      position: relative;
    }
    .ovr-block { display: flex; flex-direction: column; line-height: 1; }
    .ovr {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 19cqi;
      color: var(--tier);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }
    .tier {
      margin-top: 1.2cqi;
      font-family: var(--font-mono);
      font-size: 3.6cqi;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--tier-ink);
      opacity: 0.85;
    }
    .season-block {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 1.2cqi;
      font-family: var(--font-mono);
      font-size: 3.4cqi;
      letter-spacing: 0.14em;
    }
    .track {
      padding: 0.6cqi 2cqi;
      border: 1px solid var(--tier);
      color: var(--tier);
      border-radius: 1cqi;
    }
    .season { opacity: 0.75; }

    .mid {
      flex: 1;
      display: grid;
      grid-template-columns: 52% 1fr;
      align-items: center;
      gap: 3cqi;
      margin: 2cqi 0 1cqi;
      position: relative;
    }
    .portrait {
      aspect-ratio: 1;
      border-radius: 50%;
      overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--tier) 60%, transparent);
      background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--tier) 30%, transparent), var(--vesa-panel) 70%);
      display: grid;
      place-items: center;
    }
    .portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .initials {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 14cqi;
      color: var(--tier);
      text-transform: uppercase;
    }
    .legend {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.8cqi;
      min-width: 0;
    }
    .legend-mark {
      width: 10cqi;
      height: 10cqi;
      display: grid;
      place-items: center;
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 4.4cqi;
      color: var(--vesa-void);
      background: var(--tier);
      clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
      margin-bottom: 1cqi;
    }
    .legend-label {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      opacity: 0.7;
    }
    .legend-name {
      font-family: var(--font-display);
      font-weight: 600;
      font-size: 6.4cqi;
      line-height: 1.05;
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }

    .namebar {
      position: relative;
      text-align: center;
      padding: 1.6cqi 0;
      border-top: 1px solid color-mix(in srgb, var(--tier) 45%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--tier) 45%, transparent);
    }
    .namebar span {
      display: block;
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 8.4cqi;
      line-height: 1.05;
      text-transform: uppercase;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .badges {
      display: flex;
      justify-content: center;
      gap: 1.6cqi;
      min-height: 6.4cqi;
      margin: 1.6cqi 0 1.4cqi;
    }
    .badge {
      font-family: var(--font-mono);
      font-size: 3.2cqi;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 0.6cqi 1.8cqi;
      border-radius: 1cqi;
      background: color-mix(in srgb, var(--tier) 14%, transparent);
      max-width: 60%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 1.2cqi 2cqi;
    }
    .stat {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 1.4cqi;
    }
    .stat-value {
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: 6.2cqi;
      font-variant-numeric: tabular-nums;
      color: var(--tier-ink);
    }
    .stat-label {
      font-family: var(--font-mono);
      font-size: 3.4cqi;
      letter-spacing: 0.1em;
      opacity: 0.7;
    }

    .back {
      transform: rotateY(180deg);
      gap: 2.4cqi;
    }
    .back-head { display: flex; flex-direction: column; gap: 0.6cqi; }
    .back-name {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 7.6cqi;
      text-transform: uppercase;
      color: var(--tier);
      line-height: 1.05;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .back-season {
      font-family: var(--font-mono);
      font-size: 3.2cqi;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      opacity: 0.75;
    }
    .raw { display: grid; gap: 1cqi; }
    .raw div {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px solid rgba(235, 235, 245, 0.08);
      padding-bottom: 0.8cqi;
      font-size: 3.8cqi;
    }
    .raw dt { opacity: 0.75; }
    .raw dd { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .best { display: flex; flex-direction: column; gap: 0.4cqi; font-size: 3.8cqi; }
    .best-label, .flip-hint {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      opacity: 0.65;
    }
    .best-line { font-family: var(--font-mono); }
    .best-date { font-family: var(--font-mono); opacity: 0.6; font-size: 3.2cqi; }
    .awards { display: flex; flex-wrap: wrap; gap: 1.2cqi; }
    .award {
      font-family: var(--font-mono);
      font-size: 3.2cqi;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 0.6cqi 1.8cqi;
      border: 1px solid var(--tier);
      color: var(--tier);
      border-radius: 1cqi;
    }
    .flip-hint { margin-top: auto; text-align: center; }

    @media (prefers-reduced-motion: reduce) {
      .card { transition: none; }
    }
  `],
})
export class VutCardComponent {
  @Input({ required: true }) card!: VutCard;
  @Input() avatarUrl: string | null = null;
  /** e.g. "Apex Legends Season 30"; shortened for the front. */
  @Input() seasonLabel = '';
  @Input() flippable = true;

  flipped = false;
  readonly statKeys = VUT_STAT_KEYS;

  toggle(): void {
    if (this.flippable) this.flipped = !this.flipped;
  }

  get special(): string | null {
    return this.card.awards[0] ?? null;
  }

  get specialLabel(): string {
    return this.special ? awardLabel(this.card.awards[0]) : '';
  }

  get tierName(): string {
    return tierLabel(this.card.tier);
  }

  get legendName(): string {
    return this.card.legend ? legendDisplayName(this.card.legend) : 'Unknown';
  }

  get legendInitials(): string {
    const words = this.legendName.split(' ');
    return (words.length > 1 ? words.map(w => w[0]).join('') : this.legendName.slice(0, 2)).toUpperCase();
  }

  get initials(): string {
    return this.card.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || '?';
  }

  get divisionName(): string | null {
    return this.card.division ? (DIVISION_NAMES[this.card.division] ?? `Division ${this.card.division}`) : null;
  }

  get seasonShort(): string {
    const n = this.card.season.match(/\d+/)?.[0];
    return n ? `S${n}` : this.card.season;
  }

  get seasonLong(): string {
    return this.seasonLabel || `${this.card.track === 'open' ? 'Open' : 'League'} ${this.seasonShort}`;
  }

  statLabel(k: (typeof VUT_STAT_KEYS)[number]): string {
    return VUT_STATS[k].label;
  }

  awardName(a: VutCard['awards'][number]): string {
    return awardLabel(a);
  }

  get ariaLabel(): string {
    const s = this.card.stats;
    return `${this.card.name}, ${this.seasonLong} VUT card, overall ${this.card.ovr}, ` +
      `${this.special ? this.specialLabel : this.tierName}. Kills ${s.kil}, damage ${s.dmg}, placement ${s.plc}, ` +
      `assists ${s.ast}, survival ${s.sur}, consistency ${s.con}.` +
      (this.flippable ? ' Press to flip for season numbers.' : '');
  }
}
