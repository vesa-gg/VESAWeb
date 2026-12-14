import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
} from '@angular/core';
import { legendDisplayName } from '../../models/legend-bans';
import { VutCard, awardLabel, tierLabel } from '../../services/vut/vut-rating';
import { VutCardComponent } from './vut-card.component';
import { VutStarfieldComponent } from './vut-starfield.component';
import { VUT_SHIELD_PATH, vutClipId } from './vut-shape';

type Stage = 'sealed' | 'tier' | 'identity' | 'team' | 'ovr' | 'done';

/**
 * A sealed VUT pack and its staged reveal (from the spec):
 *   1. tier hint: the pack glows in the card's tier colour
 *   2. track badge and legend
 *   3. team and division
 *   4. OVR counts up, then the full card flips in
 * Bronze and Silver get a short reveal; Gold, Elite and Specials the full
 * one, with Elite and Specials adding a walkout beam. Reduced motion skips
 * straight to the card. Opening is idempotent.
 */
@Component({
  selector: 'app-vut-pack',
  standalone: true,
  imports: [VutCardComponent, VutStarfieldComponent],
  template: `
    @if (stage === 'done') {
      <div class="revealed">
        <app-vut-card [card]="card" [avatarUrl]="avatarUrl" [seasonLabel]="seasonLabel" />
      </div>
    } @else {
      <svg class="defs" width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <clipPath [attr.id]="clipId" clipPathUnits="objectBoundingBox"><path [attr.d]="shieldPath" /></clipPath>
        </defs>
      </svg>
      <div
        class="pack"
        [class.glowing]="stage !== 'sealed'"
        [class.walkout]="walkout && stage !== 'sealed'"
        [attr.data-tier]="card.tier"
        [attr.data-special]="card.awards[0] ?? null"
      >
        <div class="rim" [style.clip-path]="clip"></div>
        <div class="inner" [style.clip-path]="clip">
        <app-vut-starfield
          [tier]="stage === 'sealed' ? 'neutral' : card.tier"
          [special]="stage === 'sealed' ? null : (card.awards[0] ?? null)"
          [boost]="stage === 'sealed' ? 0 : 1"
        />
        <div class="beam" aria-hidden="true"></div>
        <div class="pack-body">
          <img class="pack-logo" src="/WhiteVesaLogoTransparent.png" alt="" />
          <span class="pack-title">VUT</span>
          <span class="pack-sub">{{ trackName }} · {{ seasonShort }}</span>

          <div class="reveal-lines" aria-live="polite">
            @if (reached('identity')) {
              <span class="line track">{{ trackName }}</span>
              <span class="line legend">{{ legendName }}</span>
            }
            @if (reached('team')) {
              <span class="line team">{{ card.team ?? 'Free agent' }}{{ divisionText }}</span>
            }
            @if (reached('ovr')) {
              <span class="line ovr">{{ countUp }}</span>
            }
          </div>

          @if (stage === 'sealed') {
            <button class="btn primary open-btn" (click)="open()">Open pack</button>
          } @else if (stage === 'tier') {
            <span class="tier-hint">{{ hintLabel }}</span>
          }
        </div>
        </div>
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host { display: block; position: relative; width: 100%; max-width: 300px; container-type: inline-size; }
    .revealed { animation: flip-in 0.7s cubic-bezier(0.2, 0.7, 0.2, 1) both; perspective: 1200px; }
    @keyframes flip-in {
      from { transform: rotateY(-100deg) scale(0.9); opacity: 0; }
      to { transform: none; opacity: 1; }
    }
    .defs { position: absolute; width: 0; height: 0; overflow: hidden; }
    .pack {
      --tier: #9a9aad;
      position: relative;
      aspect-ratio: 5 / 7;
      filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.55));
    }
    .rim {
      position: absolute;
      inset: 0;
      background: linear-gradient(155deg, #62627a, #2a2a3a 45%, #9a9aad 70%, #3a3a4c);
      transition: background 0.5s ease;
    }
    .pack.glowing .rim {
      background: linear-gradient(155deg, var(--tier), color-mix(in srgb, var(--tier) 40%, #000) 45%, var(--tier) 75%);
    }
    .inner {
      position: absolute;
      inset: 1.6cqi;
      overflow: hidden;
      background:
        repeating-linear-gradient(135deg, rgba(235, 235, 245, 0.03) 0 2px, transparent 2px 10px),
        linear-gradient(180deg, var(--vesa-raised), var(--vesa-void));
    }
    .pack[data-tier='bronze'] { --tier: #c07a4a; }
    .pack[data-tier='silver'] { --tier: #c9d0dc; }
    .pack[data-tier='gold'] { --tier: #f0c35a; }
    .pack[data-tier='elite'] { --tier: #00d4ff; }
    .pack[data-special='mvp'] { --tier: #ff2c5c; }
    .pack[data-special='champion'] { --tier: #f5a623; }
    .pack[data-special='top-fragger'] { --tier: #ff7a3d; }
    .pack[data-special='most-improved'] { --tier: #10b981; }
    .pack.glowing .inner {
      background:
        radial-gradient(90% 60% at 50% 50%, color-mix(in srgb, var(--tier) 30%, transparent), transparent 70%),
        linear-gradient(180deg, var(--vesa-raised), var(--vesa-void));
      animation: pulse 1.1s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { filter: brightness(1); }
      50% { filter: brightness(1.35); }
    }
    .beam {
      position: absolute;
      left: 50%;
      top: -10%;
      width: 30%;
      height: 120%;
      transform: translateX(-50%) scaleX(0);
      background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--tier) 55%, transparent), transparent);
      filter: blur(6px);
      pointer-events: none;
    }
    .pack.walkout .beam { animation: beam 1.4s ease-out forwards; }
    @keyframes beam {
      from { transform: translateX(-50%) scaleX(0); opacity: 0; }
      40% { opacity: 1; }
      to { transform: translateX(-50%) scaleX(1.6); opacity: 0.55; }
    }
    .pack-body {
      position: relative;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2cqi;
      padding: 10cqi 8cqi 18cqi;
      text-align: center;
    }
    .pack-logo { width: 34cqi; opacity: 0.9; }
    .pack-title {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 16cqi;
      letter-spacing: 0.12em;
      line-height: 1;
      color: var(--vesa-text);
    }
    .pack-sub, .tier-hint {
      font-family: var(--font-mono);
      font-size: 3.8cqi;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--vesa-dim);
    }
    .tier-hint { color: var(--tier); margin-top: 4cqi; }
    .reveal-lines {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.4cqi;
      min-height: 30cqi;
      margin-top: 4cqi;
    }
    .line { animation: rise 0.35s ease-out both; }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    .line.track {
      text-transform: uppercase;
      font-family: var(--font-mono);
      font-size: 3.6cqi;
      letter-spacing: 0.16em;
      padding: 0.6cqi 2cqi;
      border: 1px solid var(--tier);
      color: var(--tier);
      border-radius: 1cqi;
    }
    .line.legend, .line.team {
      font-family: var(--font-display);
      font-weight: 600;
      font-size: 7cqi;
      text-transform: uppercase;
      color: var(--vesa-text);
      line-height: 1.05;
    }
    .line.team { font-size: 5.2cqi; color: var(--vesa-dim); }
    .line.ovr {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 22cqi;
      line-height: 1;
      color: var(--tier);
      font-variant-numeric: tabular-nums;
    }
    .open-btn { margin-top: 6cqi; }
    @media (prefers-reduced-motion: reduce) {
      .revealed, .line, .pack.glowing .inner, .pack.walkout .beam { animation: none; }
    }
  `],
})
export class VutPackComponent implements OnDestroy {
  @Input({ required: true }) card!: VutCard;
  @Input() avatarUrl: string | null = null;
  @Input() seasonLabel = '';
  /** Fires once, when the card is fully revealed. */
  @Output() opened = new EventEmitter<string>();

  stage: Stage = 'sealed';
  readonly shieldPath = VUT_SHIELD_PATH;
  readonly clipId = vutClipId();
  readonly clip = `url(#${this.clipId})`;
  countUp = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private static readonly ORDER: Stage[] = ['sealed', 'tier', 'identity', 'team', 'ovr', 'done'];

  get walkout(): boolean {
    return this.card.tier === 'elite' || this.card.awards.length > 0;
  }

  /** Bronze and Silver get the short reveal. */
  private get full(): boolean {
    return this.card.tier === 'gold' || this.walkout;
  }

  get trackName(): string {
    return this.card.track === 'open' ? 'Open' : 'League';
  }

  get seasonShort(): string {
    const n = this.card.season.match(/\d+/)?.[0];
    return n ? `Season ${n}` : this.card.season;
  }

  get legendName(): string {
    return this.card.legend ? legendDisplayName(this.card.legend) : 'Unknown legend';
  }

  get divisionText(): string {
    return this.card.division ? ` · Div ${this.card.division}` : '';
  }

  get hintLabel(): string {
    return this.card.awards[0] ? `${awardLabel(this.card.awards[0])} pack` : `${tierLabel(this.card.tier)} pack`;
  }

  reached(stage: Stage): boolean {
    const order = VutPackComponent.ORDER;
    return order.indexOf(this.stage) >= order.indexOf(stage);
  }

  open(): void {
    if (this.stage !== 'sealed') return;
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      this.finish();
      return;
    }
    const step = this.full ? 1100 : 650;
    this.stage = 'tier';
    this.after(step, () => (this.stage = 'identity'));
    this.after(step * 2, () => (this.stage = 'team'));
    this.after(step * 3, () => this.startCount(step));
  }

  private startCount(duration: number): void {
    this.stage = 'ovr';
    const ticks = 18;
    for (let i = 1; i <= ticks; i++) {
      this.after((duration / ticks) * i, () => (this.countUp = Math.round((this.card.ovr * i) / ticks)));
    }
    this.after(duration + 350, () => this.finish());
  }

  private finish(): void {
    this.clear();
    this.countUp = this.card.ovr;
    this.stage = 'done';
    this.opened.emit(this.card.id);
  }

  private after(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private clear(): void {
    this.timers.forEach(t => clearTimeout(t));
    this.timers = [];
  }

  ngOnDestroy(): void {
    this.clear();
  }
}
