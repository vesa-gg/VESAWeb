import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { ScrimsLeaderboardComponent, ScrimPlayer } from '../../components/scrims-leaderboard/scrims-leaderboard.component';
import { PlayerStatsHeaderComponent } from '../../components/player-stats/player-stats-header.component';
import { PlayerFiltersComponent } from '../../components/player-stats/player-filters.component';
import { LoadingStatesComponent } from '../../components/player-stats/loading-states.component';
import { EloDataService } from '../../services/elo-data.service';
import { forkJoin } from 'rxjs';

/** Players in the leaderboard: the current Apex season's top 100. */
const TOP_N = 100;

/** Filter dropdown value -> column; 'elo' keeps rating order. */
const SORT_FIELDS: Record<string, 'totalKills' | 'winRate' | 'gamesPlayed' | 'averageKills' | undefined> = {
  kills: 'totalKills',
  winRate: 'winRate',
  gamesPlayed: 'gamesPlayed',
  averageKills: 'averageKills',
};

@Component({
    selector: 'app-player-stats',
    imports: [
    FormsModule,
    ScrimsLeaderboardComponent,
    PlayerStatsHeaderComponent,
    PlayerFiltersComponent,
    LoadingStatesComponent
],
    template: `
    <div class="player-stats-container">
      <app-player-stats-header
        [seasonLabel]="seasonLabel"
        [ratedCount]="ratedCount"
        [shown]="allPlayers.length || topN">
      </app-player-stats-header>
      
      <app-player-filters
        [searchTerm]="searchTerm"
        (sortChange)="onSortChange($event)"
        (searchChange)="onSearchChange($event)">
      </app-player-filters>

      <div class="leaderboard-section">
        @if (loadFailed) {
          <p class="empty">Ratings couldn't be loaded. Try again later.</p>
        } @else if (!isLoading && displayedPlayers.length === 0) {
          <p class="empty">{{ searchTerm ? 'No players match that name.' : 'No rated players yet this season.' }}</p>
        } @else {
          <app-scrims-leaderboard [players]="displayedPlayers"></app-scrims-leaderboard>
        }

        <app-loading-states
          [isLoading]="isLoading"
          [hasMorePlayers]="false">
        </app-loading-states>
      </div>
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    .player-stats-container {
      max-width: 1400px;
      margin: 0 auto;
      padding: 2rem;
      min-height: 100vh;
    }

    .leaderboard-section {
      margin-top: 2rem;
    }

    .empty {
      text-align: center;
      color: var(--color-text-secondary, #9aa0a6);
      padding: 2rem 0;
    }

    @media (max-width: 768px) {
      .player-stats-container {
        padding: 1rem;
      }
    }
  `]
})
/**
 * /players: the top 100 rated (non-provisional) players of the current Apex
 * season, from public/data/elo/leaderboard.json. Rank is the rating rank;
 * sorting by another column reorders the list but keeps each player's rank.
 */
export class PlayerStatsComponent implements OnInit {
  readonly topN = TOP_N;
  /** The top 100 in rating order. */
  allPlayers: ScrimPlayer[] = [];
  displayedPlayers: ScrimPlayer[] = [];
  isLoading = true;
  loadFailed = false;
  searchTerm = '';
  sortBy = 'elo';
  seasonLabel = 'this Apex season';
  ratedCount: number | null = null;

  constructor(
    private eloData: EloDataService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    forkJoin({
      players: this.eloData.getLeaderboard(TOP_N),
      file: this.eloData.getLeaderboardFile(),
    }).subscribe(({ players, file }) => {
      this.allPlayers = players;
      this.loadFailed = file === null;
      this.seasonLabel = file?.label ?? this.seasonLabel;
      this.ratedCount = file?.ratedPlayerCount ?? null;
      this.isLoading = false;
      this.applyView();
      this.cdr.markForCheck();
    });
  }

  onSortChange(sortBy: string): void {
    this.sortBy = sortBy;
    this.applyView();
  }

  onSearchChange(searchTerm: string): void {
    this.searchTerm = searchTerm;
    this.applyView();
  }

  private applyView(): void {
    const term = this.searchTerm.trim().toLowerCase();
    const filtered = term
      ? this.allPlayers.filter(p => p.name.toLowerCase().includes(term))
      : [...this.allPlayers];
    const field = SORT_FIELDS[this.sortBy];
    if (field) {
      filtered.sort((a, b) => b[field] - a[field] || a.rank - b.rank);
    }
    this.displayedPlayers = filtered;
  }
}
