import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';

import { PlayerBadgeComponent, TierMarkComponent } from '../ui';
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

/** Column the list is ordered by; 'elo' is rating order. */
export type LeaderboardSortKey = 'elo' | 'totalKills' | 'winRate' | 'gamesPlayed' | 'averageKills';

/**
 * Rated-player leaderboard table, shared by /players (top 100) and the
 * scrims page (top 10, `compact`). Rank is always the rating rank; when the
 * parent reorders by another column it passes `sortKey` so that column is
 * marked (aria-sort + highlight). Secondary columns collapse on narrow
 * containers: kills/games first, then badges move under the name, then
 * K/G and win rate fold into a meta line.
 */
@Component({
  selector: 'app-scrims-leaderboard',
  imports: [DecimalPipe, PlayerBadgeComponent, TierMarkComponent],
  template: `
    <div class="board" [class.compact]="compact">
      <table>
        <caption class="sr-only">{{ caption }}</caption>
        <thead>
          <tr>
            <th scope="col" class="c-rank">Rank</th>
            <th scope="col" class="c-player">Player</th>
            <th scope="col" class="c-num c-rating" [attr.aria-sort]="ariaSort('elo')" [class.sorted]="sortKey === 'elo'">Rating</th>
            <th scope="col" class="c-num c-games" [attr.aria-sort]="ariaSort('gamesPlayed')" [class.sorted]="sortKey === 'gamesPlayed'">Games</th>
            <th scope="col" class="c-num c-kills" [attr.aria-sort]="ariaSort('totalKills')" [class.sorted]="sortKey === 'totalKills'">Kills</th>
            <th scope="col" class="c-num c-kpg" [attr.aria-sort]="ariaSort('averageKills')" [class.sorted]="sortKey === 'averageKills'">
              <abbr title="Kills per game">K/G</abbr>
            </th>
            <th scope="col" class="c-num c-win" [attr.aria-sort]="ariaSort('winRate')" [class.sorted]="sortKey === 'winRate'">Win %</th>
            <th scope="col" class="c-badges">Badges</th>
          </tr>
        </thead>
        <tbody>
          @for (p of players; track p.rank) {
            <tr [class.podium]="p.rank <= 3" [class.first]="p.rank === 1">
              <td class="c-rank">{{ p.rank < 10 ? '0' + p.rank : p.rank }}</td>
              <th scope="row" class="c-player">
                <div class="who">
                  <app-tier-mark [elo]="p.elo" [decorative]="true" />
                  <div class="who-text">
                    <span class="name" [attr.title]="p.name">{{ p.name }}</span>
                    <span class="tier" [style.color]="tierColor(p.elo)">{{ tierName(p.elo) }}</span>
                  </div>
                </div>
                <div class="meta">
                  <span>{{ p.averageKills | number: '1.1-1' }} K/G</span>
                  <span>{{ p.winRate | number: '1.1-1' }}% win</span>
                  <span>{{ p.gamesPlayed }} games</span>
                </div>
                @if (p.badges.length) {
                  <div class="inline-badges">
                    @for (badge of p.badges; track badge) {
                      <app-player-badge [badge]="badge" [size]="16" />
                    }
                  </div>
                }
              </th>
              <td class="c-num c-rating" [class.sorted]="sortKey === 'elo'">
                <span class="elo">{{ p.elo }}</span>
                @if (p.eloChange > 0) {
                  <span class="delta up"><span aria-hidden="true">▲</span>{{ p.eloChange }}<span class="sr-only"> up last session</span></span>
                } @else if (p.eloChange < 0) {
                  <span class="delta down"><span aria-hidden="true">▼</span>{{ -p.eloChange }}<span class="sr-only"> down last session</span></span>
                } @else {
                  <span class="delta flat"><span aria-hidden="true">–</span><span class="sr-only">no change last session</span></span>
                }
              </td>
              <td class="c-num c-games" [class.sorted]="sortKey === 'gamesPlayed'">{{ p.gamesPlayed }}</td>
              <td class="c-num c-kills" [class.sorted]="sortKey === 'totalKills'">{{ p.totalKills }}</td>
              <td class="c-num c-kpg" [class.sorted]="sortKey === 'averageKills'">{{ p.averageKills | number: '1.1-1' }}</td>
              <td class="c-num c-win" [class.sorted]="sortKey === 'winRate'">{{ p.winRate | number: '1.1-1' }}</td>
              <td class="c-badges">
                @if (p.badges.length) {
                  <div class="badges">
                    @for (badge of p.badges; track badge) {
                      <app-player-badge [badge]="badge" [size]="compact ? 18 : 20" />
                    }
                  </div>
                } @else {
                  <span class="none"><span aria-hidden="true">–</span><span class="sr-only">None</span></span>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './scrims-leaderboard.component.css',
})
export class ScrimsLeaderboardComponent {
  @Input() players: ScrimPlayer[] = [];
  /** Tighter rows for embedding (scrims page top 10). */
  @Input() compact = false;
  /** Column the parent ordered the list by. */
  @Input() sortKey: LeaderboardSortKey = 'elo';
  /** Accessible table caption. */
  @Input() caption = 'Rated players by VESA rating';

  ariaSort(key: LeaderboardSortKey): 'descending' | null {
    return this.sortKey === key ? 'descending' : null;
  }

  // Tier names/colors come from the shared ELO_TIERS definition so this
  // table always matches the rating-explanation panel.
  tierName(elo: number): string {
    return tierFor(elo).name;
  }

  tierColor(elo: number): string {
    return tierFor(elo).color;
  }
}
