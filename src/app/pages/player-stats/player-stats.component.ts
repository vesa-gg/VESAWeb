import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';

import {
  ScrimsLeaderboardComponent,
  type LeaderboardSortKey,
  type ScrimPlayer,
} from '../../components/scrims-leaderboard/scrims-leaderboard.component';
import { PlayerStatsHeaderComponent } from '../../components/player-stats/player-stats-header.component';
import { PlayerFiltersComponent } from '../../components/player-stats/player-filters.component';
import { LoadingStatesComponent } from '../../components/player-stats/loading-states.component';
import { PlayerLegendComponent } from '../../components/player-stats/player-legend.component';
import { ChipComponent, SectionHeaderComponent } from '../../components/ui';
import { EloDataService } from '../../services/elo-data.service';
import { forkJoin } from 'rxjs';

/** Players in the leaderboard: the current Apex season's top 100. */
const TOP_N = 100;

/** Filter value -> column; 'elo' keeps rating order. */
const SORT_FIELDS: Record<string, Exclude<LeaderboardSortKey, 'elo'> | undefined> = {
  kills: 'totalKills',
  winRate: 'winRate',
  gamesPlayed: 'gamesPlayed',
  averageKills: 'averageKills',
};

const SORT_LABELS: Record<string, string> = {
  kills: 'kills',
  winRate: 'win rate',
  gamesPlayed: 'games',
  averageKills: 'kills per game',
};

@Component({
    selector: 'app-player-stats',
    imports: [
    ScrimsLeaderboardComponent,
    PlayerStatsHeaderComponent,
    PlayerFiltersComponent,
    LoadingStatesComponent,
    PlayerLegendComponent,
    ChipComponent,
    SectionHeaderComponent,
],
    template: `
    <div class="players">
      <app-player-stats-header
        [seasonLabel]="seasonLabel"
        [ratedCount]="ratedCount"
        [shown]="allPlayers.length || topN"
        [topElo]="highestElo"
        [averageElo]="averageElo">
      </app-player-stats-header>

      <section class="wrap block">
        <app-section-header index="01" [title]="'Top ' + (allPlayers.length || topN)">
          <app-chip variant="red">Beta</app-chip>
        </app-section-header>

        <app-player-filters
          [searchTerm]="searchTerm"
          [sortBy]="sortBy"
          (sortChange)="onSortChange($event)"
          (searchChange)="onSearchChange($event)">
        </app-player-filters>

        <p class="count" aria-live="polite">
          @if (!isLoading && !loadFailed) {
            {{ displayedPlayers.length }} of {{ allPlayers.length }} players
            @if (sortBy !== 'elo') { · ordered by {{ sortLabel }}, rank is still rating rank }
          }
        </p>

        @if (loadFailed) {
          <p class="empty">Ratings couldn't be loaded. Try again later.</p>
        } @else if (!isLoading && displayedPlayers.length === 0) {
          <p class="empty">{{ searchTerm ? 'No players match that name.' : 'No rated players yet this season.' }}</p>
        } @else if (!isLoading) {
          <app-scrims-leaderboard
            [players]="displayedPlayers"
            [sortKey]="sortKey"
            [caption]="'Top ' + allPlayers.length + ' rated players, ' + seasonLabel">
          </app-scrims-leaderboard>
        }

        <app-loading-states
          [isLoading]="isLoading"
          [hasMorePlayers]="false">
        </app-loading-states>
      </section>

      <app-player-legend />
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    .players {
      min-height: 100vh;
      width: 100%;
      background: var(--vesa-void);
      color: var(--vesa-text);
      padding-bottom: 80px;
    }

    .block {
      padding-top: 64px;
    }

    .count {
      min-height: 1.5em;
      margin: 0 0 12px;
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-dim);
    }

    .empty {
      padding: 48px 24px;
      text-align: center;
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-dim);
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
    }

    @media (max-width: 768px) {
      .block {
        padding-top: 48px;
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
  highestElo: number | null = null;
  averageElo: number | null = null;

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
      this.highestElo = file?.highestElo ?? null;
      this.averageElo = file?.averageElo ?? null;
      this.isLoading = false;
      this.applyView();
      this.cdr.markForCheck();
    });
  }

  /** Column the table marks as sorted. */
  get sortKey(): LeaderboardSortKey {
    return SORT_FIELDS[this.sortBy] ?? 'elo';
  }

  get sortLabel(): string {
    return SORT_LABELS[this.sortBy] ?? 'rating';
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
