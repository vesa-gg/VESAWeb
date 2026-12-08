import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { BaseGridComponent, GridConfig } from '../base-grid/base-grid.component';
import { tierFor } from '../../services/elo/elo-tiers';

export interface ScrimPlayer {
  rank: number;
  name: string;
  elo: number;
  eloChange: number;
  gamesPlayed: number;
  totalKills: number;
  averageKills: number;
  averageDamage: number;
  winRate: number;
  isLeaguePlayer: boolean;
  division?: string;
  divisionRank?: number;
  badges: string[];
}

@Component({
    selector: 'app-scrims-leaderboard',
    imports: [BaseGridComponent],
    template: `
    <app-base-grid
      [data]="players"
      [config]="gridConfig"
      containerClass="scrims-leaderboard-grid">
    
      <ng-template #cellTemplate let-item let-column="column" let-value="value" let-index="index">
        @switch (column.key) {
          <!-- Rank Column -->
          @case ('rank') {
            <span class="rank-number">#{{ value }}</span>
          }
          <!-- Player Column -->
          @case ('name') {
            <div class="player-cell">
              <div class="player-info">
                <span class="player-name">{{ value }}</span>
                <div class="player-details">
                  <span class="elo-tier" [style.color]="getEloTierColor(item.elo)">
                    {{ getEloTier(item.elo) }}
                  </span>
                  @if (item.isLeaguePlayer) {
                    <span
                      class="league-badge"
                      [style.color]="getDivisionColor(item.division)"
                      >
                      {{ item.division }} {{ item.divisionRank ? '#' + item.divisionRank : '' }}
                    </span>
                  }
                </div>
              </div>
            </div>
          }
          <!-- ELO Column -->
          @case ('elo') {
            <div class="elo-cell">
              <span class="elo-value">{{ value }}</span>
              <span
                class="elo-change"
                [class.positive]="item.eloChange > 0"
                [class.negative]="item.eloChange < 0"
                >
                {{ item.eloChange > 0 ? '+' : '' }}{{ item.eloChange }}
              </span>
            </div>
          }
          <!-- Stats Column -->
          @case ('stats') {
            <div class="stats-cell">
              <div class="stat-item">
                <span class="stat-label">Games:</span>
                <span class="stat-value">{{ item.gamesPlayed }}</span>
              </div>
              <div class="stat-item">
                <span class="stat-label">Kills:</span>
                <span class="stat-value">{{ item.totalKills }}</span>
              </div>
              <div class="stat-item">
                <span class="stat-label">Avg K/G:</span>
                <span class="stat-value">{{ item.averageKills }}</span>
              </div>
              <div class="stat-item">
                <span class="stat-label">Win Rate:</span>
                <span class="stat-value">{{ item.winRate }}%</span>
              </div>
            </div>
          }
          <!-- Badges Column -->
          @case ('badges') {
            <div class="badges-cell">
              @for (badge of value; track badge) {
                <span
                  class="badge"
                  [class]="getBadgeClass(badge)"
                  >
                  {{ badge }}
                </span>
              }
            </div>
          }
          <!-- Default -->
          @default {
            <span>{{ value }}</span>
          }
        }
      </ng-template>
    </app-base-grid>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './scrims-leaderboard.component.css'
})
export class ScrimsLeaderboardComponent {
  @Input() players: ScrimPlayer[] = [];

  gridConfig: GridConfig = {
    columns: [
      { key: 'rank', label: 'Rank', width: '80px', class: 'rank-col' },
      { key: 'name', label: 'Player', width: '1fr', class: 'player-col', sortable: true },
      { key: 'elo', label: 'ELO', width: '120px', class: 'elo-col', sortable: true },
      { key: 'stats', label: 'Stats', width: '2fr', class: 'stats-col' },
      { key: 'badges', label: 'Badges', width: '1.5fr', class: 'badges-col' }
    ],
    hoverable: true,
    showHeader: true,
    showScrollbar: false
  };

  getDivisionColor(division?: string): string {
    const colors: { [key: string]: string } = {
      'Pinnacle': '#FFD700',
      'Vanguard': '#C0C0C0',
      'Ascendant': '#CD7F32',
      'Emergent': '#4169E1',
      'Challengers': '#32CD32',
      'Contenders': '#FF6347'
    };
    return division ? colors[division] || '#888' : '#888';
  }

  getBadgeClass(badge: string): string {
    const badgeClasses: { [key: string]: string } = {
      'Champion': 'badge badge-champion',
      'High Killer': 'badge badge-high-killer',
      'League Elite': 'badge badge-league-elite',
      'Veteran': 'badge badge-veteran',
      'Rising Star': 'badge badge-rising-star',
      'Consistent': 'badge badge-consistent',
      'Team Player': 'badge badge-team-player',
      'Aggressive': 'badge badge-aggressive',
      'Tactical': 'badge badge-tactical',
      'Support': 'badge badge-support',
      'Tank': 'badge badge-tank',
      'Scout': 'badge badge-scout',
      'Clutch Master': 'badge badge-clutch-master',
      'Elite': 'badge badge-elite',
      'Sharpshooter': 'badge badge-sharpshooter'
    };
    return badgeClasses[badge] || 'badge badge-default';
  }

  // Tier names/colors come from the shared ELO_TIERS definition so this
  // table always matches the rating-explanation panel.
  getEloTier(elo: number): string {
    return tierFor(elo).name;
  }

  getEloTierColor(elo: number): string {
    return tierFor(elo).color;
  }
}
