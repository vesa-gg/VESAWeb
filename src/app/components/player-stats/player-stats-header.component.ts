import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { StatStripComponent, type StatItem } from '../ui';
import { DEFAULT_ELO_CONFIG } from '../../services/elo/elo-engine';

/** /players hero: eyebrow, title, lede and a telemetry strip. */
@Component({
  selector: 'app-player-stats-header',
  standalone: true,
  imports: [StatStripComponent],
  template: `
    <section class="hero">
      <div class="wrap hero-content">
        <p class="eyebrow"><span class="tick">▸</span> VESA // PLAYERS · TOP {{ shown }} RATED</p>
        <h1>Player leaderboard<span class="dot">.</span></h1>
        <p class="lede">
          The top {{ shown }} rated players in VESA scrims, {{ seasonLabel }}.
          Players need {{ minGames }} games this season to be rated.
        </p>
      </div>
      <div class="wrap">
        <app-stat-strip [stats]="stats" />
      </div>
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
    }
    .hero {
      border-bottom: 1px solid var(--vesa-line);
      padding-bottom: 40px;
    }
    .hero-content {
      padding-top: 72px;
      text-align: center;
    }
    h1 {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: clamp(40px, 6vw, 68px);
      line-height: 1;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin: 18px 0 20px;
      color: var(--vesa-text);
      text-wrap: balance;
    }
    h1 .dot {
      color: var(--vesa-red);
    }
    .lede {
      max-width: 560px;
      margin: 0 auto 40px;
      color: var(--vesa-dim);
      font-size: 16px;
    }
    @media (max-width: 768px) {
      .hero-content {
        padding-top: 48px;
      }
    }
  `]
})
export class PlayerStatsHeaderComponent {
  /** Games before a player is rated; follows the engine config. */
  readonly minGames = DEFAULT_ELO_CONFIG.provisionalGames;
  @Input() seasonLabel = 'this Apex season';
  @Input() ratedCount: number | null = null;
  @Input() shown = 100;
  @Input() topElo: number | null = null;
  @Input() averageElo: number | null = null;

  get stats(): StatItem[] {
    const dash = '–';
    return [
      { label: 'Rated players', value: this.ratedCount !== null ? this.ratedCount.toLocaleString('en-US') : dash },
      { label: 'On this board', value: `Top ${this.shown}` },
      { label: 'Top rating', value: this.topElo !== null ? Math.round(this.topElo) : dash },
      { label: 'Season average', value: this.averageElo !== null ? Math.round(this.averageElo) : dash },
    ];
  }
}
