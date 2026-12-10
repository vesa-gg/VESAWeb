import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { PlayerBadgeComponent, SectionHeaderComponent, TierMarkComponent } from '../ui';
import { PLAYER_BADGES } from '../../services/elo/player-badges';
import { ELO_TIERS, tierRangeLabel } from '../../services/elo/elo-tiers';

/**
 * Key for the leaderboard's marks: every badge emblem with the rule that
 * earns it, and the rating tier ladder. Doubles as the explanation for
 * touch users, who never see the emblems' tooltips.
 */
@Component({
  selector: 'app-player-legend',
  standalone: true,
  imports: [PlayerBadgeComponent, SectionHeaderComponent, TierMarkComponent],
  template: `
    <section class="wrap block">
      <app-section-header [index]="badgesIndex" title="Badges" />
      <p class="section-sub">
        Earned from this season's scrim games and recalculated after every scrim night.
      </p>
      <ul class="badges">
        @for (b of badges; track b.key) {
          <li class="badge">
            <app-player-badge [badge]="b.name" [size]="40" [decorative]="true" />
            <div class="badge-body">
              <h3>{{ b.name }}</h3>
              <p class="meaning">{{ b.meaning }}</p>
              <p class="rule">{{ b.rule }}</p>
            </div>
          </li>
        }
      </ul>
    </section>

    <section class="wrap block">
      <app-section-header [index]="tiersIndex" title="Rating tiers" />
      <p class="section-sub">
        The bars next to each name show the player's tier. Tiers follow the season rating.
      </p>
      <ul class="tiers">
        @for (tier of tiers; track tier.name) {
          <li class="tier">
            <app-tier-mark [tier]="tier" [size]="18" [decorative]="true" />
            <span class="tier-name" [style.color]="tier.color">{{ tier.name }}</span>
            <span class="tier-range">{{ rangeLabel(tier) }}</span>
          </li>
        }
      </ul>
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
    }
    .block {
      padding-top: 80px;
    }
    .section-sub {
      color: var(--vesa-dim);
      font-size: 14px;
      margin: -12px 0 24px;
      max-width: 560px;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .badges {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 1px;
      background: var(--vesa-line);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
    }
    .badge {
      background: var(--vesa-panel);
      padding: 28px 24px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      transition: background 0.15s;
    }
    .badge:hover {
      background: var(--vesa-raised);
    }
    h3 {
      font-family: var(--font-display);
      font-size: 19px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--vesa-text);
      margin: 0 0 6px;
    }
    .meaning {
      color: var(--vesa-dim);
      font-size: 14px;
      line-height: 1.6;
      margin: 0 0 12px;
    }
    .rule {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.06em;
      line-height: 1.6;
      color: var(--vesa-dim);
      margin: 0;
      padding-top: 12px;
      border-top: 1px solid var(--vesa-line);
    }

    .tiers {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 1px;
      background: var(--vesa-line);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
    }
    .tier {
      background: var(--vesa-panel);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tier-name {
      font-family: var(--font-display);
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .tier-range {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 12px;
      color: var(--vesa-dim);
    }

    @media (max-width: 960px) {
      .badges {
        grid-template-columns: repeat(2, 1fr);
      }
      .tiers {
        grid-template-columns: repeat(3, 1fr);
      }
    }
    @media (max-width: 560px) {
      .badges {
        grid-template-columns: 1fr;
      }
      .badge {
        flex-direction: row;
        align-items: flex-start;
        padding: 22px 20px;
      }
      .tiers {
        grid-template-columns: repeat(2, 1fr);
      }
      .block {
        padding-top: 56px;
      }
    }
  `]
})
export class PlayerLegendComponent {
  @Input() badgesIndex = '02';
  @Input() tiersIndex = '03';

  readonly badges = PLAYER_BADGES;
  readonly tiers = ELO_TIERS;
  readonly rangeLabel = tierRangeLabel;
}
