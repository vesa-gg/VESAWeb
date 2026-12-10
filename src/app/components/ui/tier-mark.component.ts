import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { ELO_TIERS, tierFor, tierRangeLabel, type EloTier } from '../../services/elo/elo-tiers';

/**
 * Rating tier mark: five ascending bars, lit in the tier's color from
 * the left, one per step above Rookie (Rookie 0 ... Elite 5). Reads as a
 * ladder at a glance and stays legible at 14px. Give it a rating (`elo`)
 * or a tier from ELO_TIERS (`tier`).
 *
 *   <app-tier-mark [elo]="player.elo" />
 */
@Component({
  selector: 'app-tier-mark',
  standalone: true,
  template: `
    <svg
      [attr.role]="decorative ? null : 'img'"
      [attr.aria-hidden]="decorative ? 'true' : null"
      [attr.width]="size * 1.25"
      [attr.height]="size"
      viewBox="0 0 20 16"
      [attr.aria-label]="decorative ? null : 'Tier: ' + resolved.name + ' (' + range + ')'"
    >
      <title>{{ resolved.name }} tier · {{ range }}</title>
      @for (bar of bars; track bar.x) {
        <rect
          [attr.x]="bar.x"
          [attr.y]="16 - bar.h"
          width="3"
          [attr.height]="bar.h"
          rx="0.6"
          [attr.fill]="bar.n <= lit ? resolved.color : 'rgba(235, 235, 245, 0.14)'"
        />
      }
    </svg>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: inline-flex;
      line-height: 0;
    }
  `],
})
export class TierMarkComponent {
  @Input() elo?: number;
  @Input() tier?: EloTier;
  /** Height in px; width is 1.25x. */
  @Input() size = 14;
  /** Hide from assistive tech when the tier name is printed beside it. */
  @Input() decorative = false;

  readonly bars = [1, 2, 3, 4, 5].map(n => ({ n, x: (n - 1) * 4.25, h: 3 + n * 2.6 }));

  get resolved(): EloTier {
    return this.tier ?? tierFor(this.elo ?? -Infinity);
  }

  /** Bars lit: 0 for the lowest tier, 5 for the highest. */
  get lit(): number {
    return ELO_TIERS.length - 1 - ELO_TIERS.indexOf(this.resolved);
  }

  get range(): string {
    return tierRangeLabel(this.resolved);
  }
}
