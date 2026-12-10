import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { RouterLink } from '@angular/router';

import { ScrimsLeaderboardComponent, ScrimPlayer } from '../scrims-leaderboard/scrims-leaderboard.component';
import { ChipComponent, IconComponent, PlayerBadgeComponent, SectionHeaderComponent } from '../ui';
import { PLAYER_BADGES } from '../../services/elo/player-badges';
import { environment } from '../../../environments/environment';

@Component({
    selector: 'app-scrims-leaderboard-section',
    imports: [
        RouterLink,
        ScrimsLeaderboardComponent,
        ChipComponent,
        IconComponent,
        PlayerBadgeComponent,
        SectionHeaderComponent,
    ],
    template: `
    <section class="wrap block">
      <app-section-header index="01" title="Leaderboard">
        <app-chip variant="red">Beta</app-chip>
        <app-chip variant="blue">{{ seasonLabel || 'Live' }}</app-chip>
      </app-section-header>
      <p class="calibration-note">
        VESA Rating v2 (beta) — computed from every {{ seasonLabel || 'season' }} scrim
        game and refreshed after each scrim night. Ratings are real but the system is
        still being calibrated, so numbers may shift as it tunes. Players with fewer
        than 10 season games are still placing and not shown.
      </p>
      <app-scrims-leaderboard
        [players]="players"
        [compact]="true"
        [caption]="'Top ' + players.length + ' rated players, ' + (seasonLabel || 'this season')">
      </app-scrims-leaderboard>
      <div class="board-foot">
        <ul class="key" aria-label="Badge key">
          @for (b of badges; track b.key) {
            <li><app-player-badge [badge]="b.name" [size]="14" [labelled]="true" /></li>
          }
        </ul>
        @if (showFullBoardLink) {
          <a routerLink="/players" class="btn ghost small">
            Full top 100 <app-icon name="arrow-right" [size]="14" />
          </a>
        }
      </div>
    </section>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    :host {
      display: block;
    }
    .block {
      padding-top: 88px;
    }
    .calibration-note {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.06em;
      color: var(--vesa-faint);
      margin: -16px 0 20px;
      max-width: 620px;
    }
    .board-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-top: 16px;
    }
    .key {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 10px 20px;
    }
    @media (max-width: 860px) {
      .block {
        padding-top: 64px;
      }
    }
  `]
})
export class ScrimsLeaderboardSectionComponent {
  @Input() players!: ScrimPlayer[];
  @Input() seasonLabel = '';

  readonly badges = PLAYER_BADGES;
  readonly showFullBoardLink = environment.features.playersLeaderboard;
}
