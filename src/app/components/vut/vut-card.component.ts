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
import { VutStarfieldComponent } from './vut-starfield.component';
import { VUT_SHIELD_PATH, vutClipId } from './vut-shape';

const DIVISION_NAMES: Record<string, string> = {
  '1': 'Pinnacle', '2': 'Vanguard', '3': 'Ascendant', '4': 'Emergent',
  '5': 'Challenger', '6': 'Prospect', '7': 'Aspirant', '8': 'Contenders',
};

/**
 * A VESA Ultimate Team card: a shield with a tier-coloured rim around a
 * live night sky (see VutStarfieldComponent) that wakes under the cursor,
 * more intensely with each tier. Front: OVR and tier top-left, player image
 * centre-left, most-played legend centre, name bar, six face stats, then
 * team and division in the point. Click (or Enter) flips to the back: the
 * raw season numbers. Sizes itself from its container width (cqi units).
 */
@Component({
  selector: 'app-vut-card',
  standalone: true,
  imports: [DecimalPipe, VutStarfieldComponent],
  template: `
    <svg class="defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <clipPath [attr.id]="clipId" clipPathUnits="objectBoundingBox">
          <path [attr.d]="shieldPath" />
        </clipPath>
      </defs>
    </svg>
    <div
      class="vut-card"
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
        <div class="rim" [style.clip-path]="clip"></div>
        <div class="inner" [style.clip-path]="clip">
          <app-vut-starfield [tier]="card.tier" [special]="card.awards[0] ?? null" />
          @if (card.tier === 'elite' || special) {
            <div class="gridfloor" aria-hidden="true"></div>
          }
          <div class="glare" aria-hidden="true"></div>
          <div class="content">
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

            <div class="stats">
              @for (k of statKeys; track k) {
                <div class="stat">
                  <span class="stat-value">{{ card.stats[k] }}</span>
                  <span class="stat-label">{{ statLabel(k) }}</span>
                </div>
              }
            </div>

            <div class="badges">
              @if (card.team) {
                <span class="badge team">{{ card.team }}</span>
              }
              @if (divisionName) {
                <span class="badge">{{ divisionName }}</span>
              }
            </div>
          </div>
        </div>
      </div>

      @if (flippable) {
        <div class="face back">
          <div class="rim" [style.clip-path]="clip"></div>
          <div class="inner" [style.clip-path]="clip">
            <app-vut-starfield [tier]="card.tier" [special]="card.awards[0] ?? null" />
            <div class="content back-content">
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
            </div>
          </div>
        </div>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
      position: relative;
      width: 100%;
      max-width: 300px;
      container-type: inline-size;
      perspective: 1200px;
    }
    .defs { position: absolute; width: 0; height: 0; overflow: hidden; }
    .vut-card {
      --tier: #c07a4a;
      --tier-2: #e0a27a;
      --tier-deep: #170c06;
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
    .vut-card[role='button'] { cursor: pointer; }
    .vut-card:focus-visible .rim { filter: drop-shadow(0 0 0 var(--vesa-blue)) brightness(1.4); }
    .vut-card.flipped { transform: rotateY(180deg); }

    .vut-card[data-tier='silver'] { --tier: #c9d0dc; --tier-2: #7f8aa0; --tier-deep: #0a0d14; --tier-ink: #eef1f6; }
    .vut-card[data-tier='gold']   { --tier: #f0c35a; --tier-2: #a87a1c; --tier-deep: #140e03; --tier-ink: #fff4d6; }
    .vut-card[data-tier='elite']  { --tier: #00d4ff; --tier-2: #8a6bff; --tier-deep: #05071a; --tier-ink: #e6f9ff; }
    .vut-card[data-special='mvp']           { --tier: #ff2c5c; --tier-2: #ff9fb5; --tier-deep: #14040a; --tier-ink: #ffe4ea; }
    .vut-card[data-special='champion']      { --tier: #f5a623; --tier-2: #fff1c9; --tier-deep: #140c02; --tier-ink: #fff0d2; }
    .vut-card[data-special='top-fragger']   { --tier: #ff7a3d; --tier-2: #ffd2bd; --tier-deep: #140703; --tier-ink: #ffe9dd; }
    .vut-card[data-special='most-improved'] { --tier: #10b981; --tier-2: #b7f5df; --tier-deep: #02110c; --tier-ink: #dcfff2; }

    .face {
      position: absolute;
      inset: 0;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.55));
    }
    .back { transform: rotateY(180deg); }

    /* Tier rim: the shield filled with the tier gradient, showing as a ring
       around the inset face. */
    .rim {
      position: absolute;
      inset: 0;
      background:
        linear-gradient(155deg, var(--tier) 0%, var(--tier-2) 30%, var(--tier) 52%, var(--tier-2) 78%, var(--tier) 100%);
    }
    .vut-card[data-tier='bronze'] .rim { background: linear-gradient(155deg, #c07a4a, #6e3f22 45%, #e0a27a 70%, #8a5030); }
    .inner {
      position: absolute;
      inset: 1.6cqi;
      overflow: hidden;
      background:
        radial-gradient(120% 70% at 50% 0%, color-mix(in srgb, var(--tier) 10%, transparent), transparent 60%),
        linear-gradient(180deg, var(--tier-deep) 0%, var(--vesa-void) 100%);
    }
    .gridfloor {
      position: absolute;
      left: -30%;
      right: -30%;
      bottom: -6%;
      height: 46%;
      background:
        repeating-linear-gradient(90deg, color-mix(in srgb, var(--tier-2) 40%, transparent) 0 1px, transparent 1px 9cqi),
        repeating-linear-gradient(0deg, color-mix(in srgb, var(--tier) 34%, transparent) 0 1px, transparent 1px 5cqi);
      transform: perspective(60cqi) rotateX(62deg);
      transform-origin: top center;
      -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 40%, transparent 100%);
      mask-image: linear-gradient(to bottom, transparent 0%, #000 40%, transparent 100%);
      opacity: 0.55;
      pointer-events: none;
    }
    .glare {
      position: absolute;
      inset: 0;
      background: radial-gradient(45% 35% at var(--mx, 30%) var(--my, 15%), rgba(255, 255, 255, 0.07), transparent 70%);
      pointer-events: none;
      transition: background-position 0.2s;
    }
    .content {
      position: relative;
      height: 100%;
      display: flex;
      flex-direction: column;
      padding: 9cqi 9cqi 9cqi;
    }

    .top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .ovr-block { display: flex; flex-direction: column; line-height: 1; }
    .ovr {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 18cqi;
      color: var(--tier);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
      text-shadow: 0 0 6cqi color-mix(in srgb, var(--tier) 45%, transparent);
    }
    .tier {
      margin-top: 1.2cqi;
      font-family: var(--font-mono);
      font-size: 3.4cqi;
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
      margin-top: 1cqi;
      font-family: var(--font-mono);
      font-size: 3.2cqi;
      letter-spacing: 0.14em;
    }
    .track {
      padding: 0.6cqi 2cqi;
      border: 1px solid var(--tier);
      color: var(--tier);
      border-radius: 1cqi;
      background: color-mix(in srgb, var(--vesa-void) 50%, transparent);
    }
    .season { opacity: 0.75; }

    .mid {
      flex: 1;
      display: grid;
      grid-template-columns: 50% 1fr;
      align-items: center;
      gap: 3cqi;
      margin: 1cqi 0;
      min-height: 0;
    }
    .portrait {
      aspect-ratio: 1;
      border-radius: 50%;
      overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--tier) 60%, transparent);
      background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--tier) 28%, transparent), color-mix(in srgb, var(--vesa-panel) 80%, transparent) 70%);
      box-shadow: 0 0 8cqi color-mix(in srgb, var(--tier) 22%, transparent);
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
      font-size: 6.2cqi;
      line-height: 1.05;
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }

    .namebar {
      text-align: center;
      padding: 1.4cqi 0;
      border-top: 1px solid color-mix(in srgb, var(--tier) 45%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--tier) 45%, transparent);
    }
    .namebar span {
      display: block;
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 8cqi;
      line-height: 1.05;
      text-transform: uppercase;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 1cqi 2cqi;
      margin-top: 2cqi;
    }
    .stat {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 1.2cqi;
    }
    .stat-value {
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: 6cqi;
      font-variant-numeric: tabular-nums;
      color: var(--tier-ink);
    }
    .stat-label {
      font-family: var(--font-mono);
      font-size: 3.2cqi;
      letter-spacing: 0.1em;
      opacity: 0.7;
    }
    /* Team and division sit in the shield's point. */
    .badges {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1cqi;
      min-height: 12cqi;
      margin-top: 2.4cqi;
      padding: 0 14cqi;
    }
    .badge {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 0.5cqi 1.8cqi;
      border-radius: 1cqi;
      background: color-mix(in srgb, var(--tier) 16%, transparent);
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .back-content { gap: 2.2cqi; padding-bottom: 16cqi; }
    .back-head { display: flex; flex-direction: column; gap: 0.6cqi; }
    .back-name {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 7.4cqi;
      text-transform: uppercase;
      color: var(--tier);
      line-height: 1.05;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .back-season {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      opacity: 0.75;
    }
    .raw { display: grid; gap: 0.9cqi; }
    .raw div {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px solid rgba(235, 235, 245, 0.08);
      padding-bottom: 0.7cqi;
      font-size: 3.6cqi;
    }
    .raw dt { opacity: 0.75; }
    .raw dd { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .best { display: flex; flex-direction: column; gap: 0.4cqi; font-size: 3.6cqi; }
    .best-label {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      opacity: 0.65;
    }
    .best-line { font-family: var(--font-mono); }
    .best-date { font-family: var(--font-mono); opacity: 0.6; font-size: 3cqi; }
    .awards { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.2cqi; }
    .award {
      font-family: var(--font-mono);
      font-size: 3cqi;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 0.5cqi 1.8cqi;
      border: 1px solid var(--tier);
      color: var(--tier);
      border-radius: 1cqi;
    }

    @media (prefers-reduced-motion: reduce) {
      .vut-card { transition: none; }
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
  readonly shieldPath = VUT_SHIELD_PATH;
  readonly clipId = vutClipId();
  readonly clip = `url(#${this.clipId})`;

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
