import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { Team } from '../../pages/league/division/division.component';
import { BaseGridComponent, GridConfig } from '../base-grid/base-grid.component';

@Component({
    selector: 'app-division-standings',
    imports: [BaseGridComponent],
    template: `
    <section class="standings-section">
      <div class="standings-content">
        <h2>Current Standings</h2>
    
        <app-base-grid
          [data]="teams"
          [config]="gridConfig"
          containerClass="division-standings-grid">
    
          <ng-template #cellTemplate let-item let-column="column" let-value="value" let-index="index">
            @switch (column.key) {
              <!-- Rank Column -->
              @case ('rank') {
                <span class="rank-number" [class]="'rank-' + (index + 1)">{{ index + 1 }}</span>
              }
              <!-- Team Column -->
              @case ('name') {
                <span class="team-name">{{ value }}</span>
              }
              <!-- Points Column -->
              @case ('points') {
                <span class="points-value">{{ value }}</span>
              }
              <!-- Wins Column -->
              @case ('wins') {
                <span class="wins-value">{{ value }}</span>
              }
              <!-- Games Column -->
              @case ('gamesPlayed') {
                <span class="games-value">{{ value }}</span>
              }
              <!-- Kills Column -->
              @case ('kills') {
                <span class="kills-value">{{ value }}</span>
              }
              <!-- Trend Column -->
              @case ('trend') {
                <span class="trend-indicator" [class]="getTrendClass(item.trend)">
                  @switch (item.trend) {
                    @case ('up') {
                      <svg class="trend-icon" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <polyline points="1,9 6,3 11,9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                    }
                    @case ('down') {
                      <svg class="trend-icon" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <polyline points="1,3 6,9 11,3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                    }
                    @default {
                      <span class="trend-dash">—</span>
                    }
                  }
                  @if (item.trendDelta > 0) {
                    <span class="trend-delta">{{ item.trendDelta }}</span>
                  }
                </span>
              }
              <!-- Default -->
              @default {
                <span>{{ value }}</span>
              }
            }
          </ng-template>
        </app-base-grid>
      </div>
    </section>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './division-standings.component.css'
})
export class DivisionStandingsComponent {
  @Input() teams: Team[] = [];

  gridConfig: GridConfig = {
    columns: [
      { key: 'rank', label: 'Rank', width: '80px', class: 'rank-col' },
      { key: 'name', label: 'Team', width: '2fr', class: 'team-col', sortable: true },
      { key: 'points', label: 'Points', width: '1fr', class: 'points-col', sortable: true },
      { key: 'wins', label: 'Wins', width: '1fr', class: 'wins-col', sortable: true },
      { key: 'gamesPlayed', label: 'Match Days', width: '1fr', class: 'games-col', sortable: true },
      { key: 'kills', label: 'Kills', width: '1fr', class: 'kills-col', sortable: true },
      { key: 'trend', label: 'Trend', width: '100px', class: 'trend-col' }
    ],
    hoverable: true,
    showHeader: true,
    showScrollbar: false
  };

  getTrendClass(trend: string): string {
    switch (trend) {
      case 'up': return 'trend-up';
      case 'down': return 'trend-down';
      default: return 'trend-same';
    }
  }
}
