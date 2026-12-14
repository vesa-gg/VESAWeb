import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, of, forkJoin } from 'rxjs';
import { map, catchError, switchMap } from 'rxjs/operators';
import { AuthService } from '../../auth/auth.service';
import {
  PlayerLinksService,
  PlayerLinks,
} from '../../services/player-links.service';
import { FormsModule } from '@angular/forms';
import {
  NhostService,
  Player,
  ScrimPlayerStats,
} from '../../services/nhost.service';
import {
  LeagueService,
  PlayerLeagueAppearance,
} from '../../services/league.service';
import {
  SectionHeaderComponent,
  ChipComponent,
  StatStripComponent,
  type StatItem,
} from '../../components/ui';
import { DiscordService } from '../../services/discord.service';
import { VutRewardsComponent } from '../../components/vut/vut-rewards.component';
import { environment } from '../../../environments/environment';

const DIVISION_NAMES: Record<number, string> = {
  1: 'Pinnacle',
  2: 'Vanguard',
  3: 'Ascendant',
  4: 'Emergent',
  5: 'Challenger',
  6: 'Prospect',
  7: 'Aspirant',
  8: 'Contenders',
};

interface AggregateStats {
  totalScrims: number;
  totalGames: number;
  totalKills: number;
  totalDamage: number;
  totalKnockdowns: number;
  totalRevives: number;
  totalRespawns: number;
  avgKillsPerGame: number;
  avgDamagePerGame: number;
  kdRatio: number;
}

interface LeagueSummary {
  division: string;
  teamName: string;
  avgPlacement: number;
  avgKills: number;
  avgDamage: number;
  topLegend: string | null;
  gamesPlayed: number;
}

interface PlayerSeasonRecord {
  season: string;
  divisionNum: number;
  divisionName: string;
  divisionSlug: string;
  teamName: string;
  gamesPlayed: number;
  seasonPlacement: number | null;
  totalPoints: number | null;
}

@Component({
  selector: 'app-player-profile',
  imports: [
    CommonModule,
    RouterLink,
    SectionHeaderComponent,
    ChipComponent,
    StatStripComponent,
    FormsModule,
    VutRewardsComponent,
  ],
  template: `
    @if (loading) {
      <div class="state-msg">Loading...</div>
    }

    @if (!loading && !player) {
      <div class="state-msg error">Player not found.</div>
    }

    @if (!loading && player) {
      <div class="profile-container">
        <div class="profile-header">
          @if (avatarUrl) {
            <img [src]="avatarUrl" class="avatar" alt="avatar" />
          }
          @if (!avatarUrl) {
            <div class="avatar-placeholder">
              {{ initials }}
            </div>
          }
          <div class="player-info">
            <div class="name-row">
              <h1>{{ player.display_name }}</h1>
              @if (player.platform) {
                <app-chip variant="neutral">{{
                  platformLabel(player.platform)
                }}</app-chip>
              }
            </div>
            <div class="badges">
              <app-chip variant="blue"
                >ELO {{ player.elo ?? 'Unranked' }}</app-chip
              >
            </div>
            <div class="links">
              @if (player.overstat_id) {
                <a
                  [href]="'https://overstat.gg/player/' + player.overstat_id"
                  target="_blank"
                  rel="noopener"
                  class="overstat-link"
                >
                  <span class="link-label">Overstat</span> overstat.gg/player/{{
                    player.overstat_id
                  }}
                </a>
              }
              @if (twitchUsername) {
                <a
                  [href]="'https://twitch.tv/' + twitchUsername"
                  target="_blank"
                  rel="noopener"
                  class="overstat-link"
                >
                  <span class="link-label">Twitch</span> twitch.tv/{{
                    twitchUsername
                  }}
                </a>
              }
              @if (alsUrl) {
                <a
                  [href]="alsUrl"
                  target="_blank"
                  rel="noopener"
                  class="overstat-link"
                >
                  <span class="link-label">Apex Legends Status</span>
                  {{ alsLabel }}
                </a>
              }
            </div>
            @if (isOwnProfile && !editingLinks) {
              <button
                class="btn ghost small edit-links-btn"
                (click)="startEditingLinks()"
              >
                Edit links
              </button>
            }

            @if (isOwnProfile && editingLinks) {
              <div class="links-form">
                <label>
                  Overstat ID
                  @if (player.overstat_id) {
                    <input [value]="player.overstat_id" disabled />
                    <span class="field-hint"
                      >Already set, can't be changed</span
                    >
                  } @else {
                    <input
                      [(ngModel)]="overstatInput"
                      placeholder="Enter Overstat ID or link"
                    />
                  }
                </label>
                <label>
                  Twitch Username
                  <input
                    [(ngModel)]="twitchInput"
                    placeholder="Enter Twitch Username"
                  />
                </label>
                <label>
                  Apex Legends Status link
                  <input
                    [(ngModel)]="alsInput"
                    placeholder="https://apexlegendsstatus.com/profile/..."
                  />
                </label>
                <div class="links-form-actions">
                  <button class="btn primary small" (click)="saveLinks()">
                    Save
                  </button>
                  <button
                    class="btn ghost small"
                    (click)="editingLinks = false"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            }

            <div>
              <p class="summary-heading">League Summary</p>
              <div class="league-summary">
                <div class="summary-row">
                  <span class="summary-label">Division</span>
                  <span class="summary-value">{{
                    leagueSummary?.division ?? '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Team</span>
                  <span class="summary-value">{{
                    leagueSummary?.teamName ?? '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Avg Placement</span>
                  <span class="summary-value">{{
                    leagueSummary
                      ? (leagueSummary.avgPlacement | number: '1.1-1')
                      : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Avg Kills</span>
                  <span class="summary-value">{{
                    leagueSummary
                      ? (leagueSummary.avgKills | number: '1.1-1')
                      : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Avg Damage</span>
                  <span class="summary-value">{{
                    leagueSummary
                      ? (leagueSummary.avgDamage | number: '1.0-0')
                      : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Top Legend</span>
                  <span class="summary-value">{{
                    leagueSummary?.topLegend ?? '-'
                  }}</span>
                </div>
              </div>
            </div>
            <div>
              <p class="summary-heading">Scrims Summary</p>
              <div class="league-summary">
                <div class="summary-row">
                  <span class="summary-label">Games</span>
                  <span class="summary-value">{{
                    agg ? agg.totalGames : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Avg Kills</span>
                  <span class="summary-value">{{
                    agg ? (agg.avgKillsPerGame | number: '1.1-1') : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Avg Damage</span>
                  <span class="summary-value">{{
                    agg ? (agg.avgDamagePerGame | number: '1.0-0') : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">K/D</span>
                  <span class="summary-value">{{
                    agg ? (agg.kdRatio | number: '1.2-2') : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Revives</span>
                  <span class="summary-value">{{
                    agg ? agg.totalRevives : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Respawns</span>
                  <span class="summary-value">{{
                    agg ? agg.totalRespawns : '-'
                  }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Top Legend</span>
                  <span class="summary-value">{{
                    characterUsage.length > 0 ? characterUsage[0].name : '-'
                  }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        @if (vutCards) {
          <section class="section">
            <app-section-header index="00" title="Season Rewards" />
            <app-vut-rewards
              [overstatId]="player.overstat_id"
              [playerName]="player.display_name"
              [avatarUrl]="avatarUrl"
              [isOwner]="isOwnProfile"
            />
          </section>
        }
        <section class="section">
          <app-section-header index="01" title="Scrim Stats" />
          @if (agg && agg.totalGames > 0) {
            <app-stat-strip [stats]="scrimStatItems" />
          }
          @if (!agg || agg.totalGames === 0) {
            <p class="no-data">No scrim data yet.</p>
          }
        </section>
        @if (recentScrims.length > 0) {
          <section class="section">
            <app-section-header index="02" title="Recent Scrims" />
            <div class="table-scroll">
              <table class="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Games</th>
                    <th>Kills</th>
                    <th>Damage</th>
                    <th>Score</th>
                  </tr>
                </thead>
                <tbody>
                  @for (
                    s of showAllScrims
                      ? recentScrims
                      : recentScrims.slice(0, PAGE_SIZE);
                    track s
                  ) {
                    <tr>
                      <td>
                        @if (s.scrim?.overstat_link) {
                          <a
                            [href]="s.scrim!.overstat_link!"
                            target="_blank"
                            rel="noopener"
                          >
                            {{
                              $safeNavigationMigration(s.scrim?.date_time_field)
                                | date: 'MMM d, y'
                            }}
                          </a>
                        } @else {
                          {{
                            $safeNavigationMigration(s.scrim?.date_time_field)
                              | date: 'MMM d, y'
                          }}
                        }
                      </td>
                      <td>{{ s.games_played }}</td>
                      <td>{{ s.kills }}</td>
                      <td>{{ s.damage_dealt | number }}</td>
                      <td>{{ s.score }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (recentScrims.length > PAGE_SIZE && !showAllScrims) {
              <button
                class="btn ghost small more-btn"
                (click)="showAllScrims = true"
              >
                Show more ({{ recentScrims.length - PAGE_SIZE }} more)
              </button>
            }
          </section>
        }
        <!-- League History — one row per season, click to expand individual
          games -->
        <section class="section">
          <app-section-header index="03" title="League History" />
          @if (leagueLoading) {
            <div class="no-data">Loading...</div>
          }
          @if (!leagueLoading && seasonHistory.length > 0) {
            <div class="table-scroll">
              <table class="table">
                <thead>
                  <tr>
                    <th>Season</th>
                    <th>Division</th>
                    <th>Team</th>
                    <th>Placement</th>
                    <th>Points</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of seasonHistory; track r) {
                    <tr
                      class="season-row"
                      (click)="toggleSeason(r.season + '_' + r.divisionNum)"
                    >
                      <td>{{ seasonLabel(r.season) }}</td>
                      <td>{{ r.divisionName }}</td>
                      <td>{{ r.teamName }}</td>
                      <td>
                        {{
                          r.seasonPlacement != null
                            ? '#' + r.seasonPlacement
                            : '-'
                        }}
                      </td>
                      <td>
                        {{
                          r.totalPoints != null ? r.totalPoints + ' pts' : '-'
                        }}
                      </td>
                      <td>
                        @if (r.divisionSlug) {
                          <a
                            [routerLink]="['/league', r.divisionSlug]"
                            class="div-link"
                            (click)="$event.stopPropagation()"
                            >View Division ↗</a
                          >
                        }
                      </td>
                    </tr>
                    @if (expandedSeasons.has(r.season + '_' + r.divisionNum)) {
                      @for (
                        g of getSeasonGames(r.season, r.divisionNum);
                        track g
                      ) {
                        <tr class="game-row">
                          <td class="game-week">
                            ↳ {{ weekLabel(g.week)
                            }}{{ g.isPlayoffs ? ' · Finals' : '' }}
                          </td>
                          <td></td>
                          <td>{{ g.teamName }}</td>
                          <td>#{{ g.teamPlacement }}</td>
                          <td>
                            {{ g.kills }}K ·
                            {{ g.damage | number: '1.0-0' }} dmg
                          </td>
                          <td>{{ g.assists }} ast · {{ g.revives }} rev</td>
                        </tr>
                      }
                    }
                  }
                </tbody>
              </table>
            </div>
          }
          @if (!leagueLoading && seasonHistory.length === 0) {
            <p class="no-data">No league data yet.</p>
          }
        </section>
        <!-- Character Usage -->
        @if (characterUsage.length > 0) {
          <section class="section">
            <app-section-header index="04" title="Legend Usage" />
            <div class="char-list">
              @for (c of characterUsage; track c) {
                <div class="char-item">
                  <span class="char-name">{{ c.name }}</span>
                  <span class="char-count">{{ c.count }} games</span>
                </div>
              }
            </div>
          </section>
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './player.profile.css',
})
export class PlayerProfileComponent implements OnInit {
  player: Player | null = null;
  editingLinks = false;
  links: PlayerLinks = {};
  overstatInput = '';
  twitchInput = '';
  alsInput = '';
  agg: AggregateStats | null = null;
  recentScrims: ScrimPlayerStats[] = [];
  characterUsage: { name: string; count: number }[] = [];
  leagueHistory: PlayerLeagueAppearance[] = [];
  leagueSummary: LeagueSummary | null = null;
  seasonHistory: PlayerSeasonRecord[] = [];
  expandedSeasons = new Set<string>();
  loading = true;
  leagueLoading = true;
  initials = '';
  showAllScrims = false;
  readonly PAGE_SIZE = 6;
  readonly vutCards = environment.features.vutCards;

  constructor(
    private route: ActivatedRoute,
    private nhost: NhostService,
    private leagueService: LeagueService,
    private auth: AuthService,
    private playerLinks: PlayerLinksService,
    private discord: DiscordService,
  ) {}

  /** Discord avatar from the Worker's lookup, once it answers. */
  private discordAvatar: string | null = null;

  /**
   * The player's Discord avatar: your own from your sign-in session right
   * away, anyone's from the Worker's Discord lookup. Asked at a larger size,
   * since the VUT card shows it well above 64px.
   */
  get avatarUrl(): string | null {
    const own = this.isOwnProfile ? this.auth.session()?.avatarUrl : null;
    const url = own || this.discordAvatar || this.player?.avatar_url || null;
    return url ? largerDiscordAvatar(url) : null;
  }

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id')!;

    this.nhost.getPlayerById(id).subscribe({
      next: (player) => {
        this.player = player;
        this.loading = false;

        if (!player) {
          this.leagueLoading = false;
          return;
        }

        this.playerLinks.getLinks(player.id).subscribe((l) => (this.links = l));
        if (player.discord_id) {
          this.discord.getUserById(player.discord_id).subscribe((d) => (this.discordAvatar = d?.avatarUrl ?? null));
        }
        this.initials = (player.display_name ?? '').slice(0, 2).toUpperCase();

        this.nhost.getPlayerScrimHistory(player.id).subscribe({
          next: (stats) => {
            this.agg = this.computeAggregate(stats);
            this.recentScrims = stats;
            this.characterUsage = this.parseCharacters(stats);
            if (this.leagueSummary && this.characterUsage.length > 0) {
              this.leagueSummary = {
                ...this.leagueSummary,
                topLegend: this.characterUsage[0].name,
              };
            }
          },
          error: () => {},
        });
        const name = player.display_name ?? '';
        const who = { overstatId: player.overstat_id ?? null, name };
        if (!name && !who.overstatId) {
          this.leagueLoading = false;
          return;
        }

        this.leagueService
          .getSeasons()
          .pipe(
            switchMap((seasons) =>
              seasons.length
                ? forkJoin(
                    seasons.map((s) =>
                      this.leagueService.getPlayerLeagueHistory(who, s),
                    ),
                  )
                : of([[]] as PlayerLeagueAppearance[][]),
            ),
            map((results) => results.flat()),
            switchMap((appearances) => {
              this.leagueHistory = this.sortLeagueNewestFirst(appearances);
              this.leagueSummary = this.computeLeagueSummary(
                this.leagueHistory,
              );
              return this.buildSeasonHistory(appearances);
            }),
          )
          .subscribe({
            next: (records) => {
              this.seasonHistory = records;
              this.leagueLoading = false;
            },
            error: () => {
              this.leagueLoading = false;
            },
          });
      },
      error: () => {
        this.loading = false;
        this.leagueLoading = false;
      },
    });
  }

  get twitchUsername(): string | null {
    return this.links.twitch || null;
  }

  get alsUrl(): string | null {
    return this.links.als || null;
  }

  get alsLabel(): string {
    if (!this.alsUrl) return '';
    const parts = this.alsUrl.split('/').filter((p) => p);
    return parts.slice(-2).join(' / ');
  }

  get isOwnProfile(): boolean {
    const myPlayerId = this.auth.session()?.playerId;
    return !!this.player && myPlayerId === this.player.id;
  }

  startEditingLinks() {
    this.overstatInput = '';
    this.twitchInput = this.twitchUsername ?? '';
    this.alsInput = this.alsUrl ?? '';
    this.editingLinks = true;
  }

  saveLinks() {
    if (!this.player) return;

    const overstatText = this.overstatInput.trim();
    const fromLink = overstatText.match(/overstat\.gg\/player\/(\d+)/);
    const overstatId = fromLink
      ? fromLink[1]
      : /^\d+$/.test(overstatText)
        ? overstatText
        : null;

    if (!this.player.overstat_id && overstatId) {
      this.player.overstat_id = overstatId;
    }

    const twitch = this.twitchInput.trim();

    const alsText = this.alsInput.trim();
    const als = alsText.startsWith('https://apexlegendsstatus.com/')
      ? alsText
      : (this.links.als ?? '');

    this.links = { twitch, als: alsText ? als : '' };
    this.playerLinks.saveLinks(this.player.id, this.links);

    this.editingLinks = false;
  }

  seasonLabel(season: string): string {
    const m = season.match(/\d+/);
    return m ? `Season ${m[0]}` : season;
  }

  toggleSeason(key: string): void {
    if (this.expandedSeasons.has(key)) {
      this.expandedSeasons.delete(key);
    } else {
      this.expandedSeasons.add(key);
    }
  }

  weekLabel(week: string): string {
    const m = week.match(/Week_(\d+)/i);
    if (m) return `Week ${m[1]}`;
    if (/playoffs/i.test(week)) return 'Playoffs';
    if (/finals/i.test(week)) return 'Finals';
    return week;
  }

  getSeasonGames(
    season: string,
    divisionNum: number,
  ): PlayerLeagueAppearance[] {
    return this.leagueHistory
      .filter(
        (a) => a.season === season && parseInt(a.division, 10) === divisionNum,
      )
      .sort((a, b) => {
        if (a.isPlayoffs !== b.isPlayoffs) return a.isPlayoffs ? 1 : -1;
        const wA = parseInt(String(a.week).match(/\d+/)?.[0] ?? '0', 10);
        const wB = parseInt(String(b.week).match(/\d+/)?.[0] ?? '0', 10);
        return wA - wB;
      });
  }

  private buildSeasonHistory(
    appearances: PlayerLeagueAppearance[],
  ): Observable<PlayerSeasonRecord[]> {
    if (!appearances.length) return of([]);

    const bySeasonDiv = new Map<string, PlayerLeagueAppearance[]>();
    appearances.forEach((a) => {
      const key = `${a.season}_${a.division}`;
      if (!bySeasonDiv.has(key)) bySeasonDiv.set(key, []);
      bySeasonDiv.get(key)!.push(a);
    });

    const fetches = Array.from(bySeasonDiv.values()).map((apps) => {
      const { season, division } = apps[0];

      const teamCounts: Record<string, number> = {};
      apps.forEach((a) => {
        teamCounts[a.teamName] = (teamCounts[a.teamName] || 0) + 1;
      });
      const teamName = Object.entries(teamCounts).sort(
        (a, b) => b[1] - a[1],
      )[0][0];

      const divNum = parseInt(division, 10);
      const divisionName = DIVISION_NAMES[divNum] ?? `Division ${division}`;
      const divisionSlug = divisionName.toLowerCase();

      return this.leagueService.getDivisionSummary(season, division).pipe(
        map((summary) => {
          const standing = summary?.seasonStandings.find(
            (s) => s.teamName.toLowerCase() === teamName.toLowerCase(),
          );
          return {
            season,
            divisionNum: divNum,
            divisionName,
            divisionSlug,
            teamName,
            gamesPlayed: apps.length,
            seasonPlacement: standing?.rank ?? null,
            totalPoints: standing?.points ?? null,
          } as PlayerSeasonRecord;
        }),
        catchError(() =>
          of({
            season,
            divisionNum: divNum,
            divisionName,
            divisionSlug,
            teamName,
            gamesPlayed: apps.length,
            seasonPlacement: null,
            totalPoints: null,
          } as PlayerSeasonRecord),
        ),
      );
    });

    return forkJoin(fetches).pipe(
      map((records) =>
        records.sort((a, b) => {
          const numA = parseInt(a.season.match(/\d+/)?.[0] ?? '0', 10);
          const numB = parseInt(b.season.match(/\d+/)?.[0] ?? '0', 10);
          return numB - numA;
        }),
      ),
    );
  }

  private computeAggregate(stats: ScrimPlayerStats[]): AggregateStats {
    const totalGames = stats.reduce((s, r) => s + (r.games_played ?? 0), 0);
    const totalKills = stats.reduce((s, r) => s + (r.kills ?? 0), 0);
    const totalDamage = stats.reduce((s, r) => s + (r.damage_dealt ?? 0), 0);
    const totalKnockdowns = stats.reduce((s, r) => s + (r.knockdowns ?? 0), 0);
    const totalRevives = stats.reduce((s, r) => s + (r.revives_given ?? 0), 0);
    const totalRespawns = stats.reduce(
      (s, r) => s + (r.respawns_given ?? 0),
      0,
    );
    return {
      totalScrims: stats.length,
      totalGames,
      totalKills,
      totalDamage,
      totalKnockdowns,
      totalRevives,
      totalRespawns,
      avgKillsPerGame: totalGames > 0 ? totalKills / totalGames : 0,
      avgDamagePerGame: totalGames > 0 ? totalDamage / totalGames : 0,
      kdRatio: totalKnockdowns > 0 ? totalKills / totalKnockdowns : totalKills,
    };
  }

  get scrimStatItems(): StatItem[] {
    if (!this.agg) return [];
    return [
      { label: 'Games Played', value: this.agg.totalGames },
      { label: 'Avg Kills', value: this.agg.avgKillsPerGame.toFixed(1) },
      { label: 'Avg Damage', value: Math.round(this.agg.avgDamagePerGame) },
      { label: 'K/D', value: this.agg.kdRatio.toFixed(2) },
      { label: 'Win Rate', value: '-' },
      { label: 'Top-3 Rate', value: '-' },
      { label: 'Revives Given', value: this.agg.totalRevives },
      { label: 'Respawns Given', value: this.agg.totalRespawns },
    ];
  }

  platformLabel(platform: string): string {
    const labels: Record<string, string> = {
      PC: 'PC',
      pc: 'PC',
      PSN: 'PlayStation',
      psn: 'PlayStation',
      XBOX: 'Xbox',
      xbox: 'Xbox',
    };
    return labels[platform] ?? platform;
  }

  private sortLeagueNewestFirst(
    appearances: PlayerLeagueAppearance[],
  ): PlayerLeagueAppearance[] {
    return [...appearances].sort((a, b) => {
      if (a.isPlayoffs !== b.isPlayoffs) return a.isPlayoffs ? -1 : 1;
      const weekA = parseInt(String(a.week).match(/\d+/)?.[0] ?? '0', 10);
      const weekB = parseInt(String(b.week).match(/\d+/)?.[0] ?? '0', 10);
      return weekB - weekA;
    });
  }

  private computeLeagueSummary(
    appearances: PlayerLeagueAppearance[],
  ): LeagueSummary | null {
    if (!appearances.length) return null;
    const n = appearances.length;
    const avgPlacement =
      appearances.reduce((s, a) => s + a.teamPlacement, 0) / n;
    const avgKills = appearances.reduce((s, a) => s + a.kills, 0) / n;
    const avgDamage = appearances.reduce((s, a) => s + a.damage, 0) / n;

    const divCount: Record<string, number> = {};
    appearances.forEach((a) => {
      divCount[a.division] = (divCount[a.division] || 0) + 1;
    });
    const divNum = parseInt(
      Object.entries(divCount).sort((a, b) => b[1] - a[1])[0][0],
      10,
    );
    const division = DIVISION_NAMES[divNum] ?? `Division ${divNum}`;

    const teamCount: Record<string, number> = {};
    appearances.forEach((a) => {
      teamCount[a.teamName] = (teamCount[a.teamName] || 0) + 1;
    });
    const teamName = Object.entries(teamCount).sort(
      (a, b) => b[1] - a[1],
    )[0][0];

    const topLegend =
      this.characterUsage.length > 0 ? this.characterUsage[0].name : null;

    return {
      division,
      teamName,
      avgPlacement,
      avgKills,
      avgDamage,
      topLegend,
      gamesPlayed: n,
    };
  }

  private parseCharacters(
    stats: ScrimPlayerStats[],
  ): { name: string; count: number }[] {
    const counts: Record<string, number> = {};
    for (const row of stats) {
      if (!row.characters) continue;
      let chars: string[] = [];
      try {
        chars = JSON.parse(row.characters);
      } catch {
        chars = row.characters
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
      }
      chars.forEach((c) => {
        counts[c] = (counts[c] || 0) + (row.games_played ?? 1);
      });
    }
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }
}

/** Discord CDN avatars take a size param; ask for 256 so it stays sharp on cards. */
export function largerDiscordAvatar(url: string): string {
  if (!url.startsWith('https://cdn.discordapp.com/avatars/')) return url;
  const u = new URL(url);
  u.searchParams.set('size', '256');
  return u.toString();
}
