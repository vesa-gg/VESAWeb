import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, catchError, shareReplay } from 'rxjs/operators';
import { MatchLoaderService } from './match-loader.service';
import { getApexMapDisplayName, APEX_MAP_NAMES } from '../models/apex-map-names';
import { switchMap, forkJoin } from 'rxjs'; // add switchMap and forkJoin to the rxjs import

export interface LeagueMatch {
  game: number;
  teams: LeagueTeam[];
}

export interface LeagueTeam {
  name?: string;
  player_stats: PlayerStats[];
  overall_stats?: TeamStats;
}

export interface PlayerStats {
  playerId?: string | number;
  playerName: string;
  teamName?: string;        // player's team name from the data
  kills: number;
  assists: number;
  damageDealt: number;
  revivesGiven?: number;
  revives?: number;
}

export interface TeamStats {
    teamPlacement: number;
    name?: string;          // matches overall_stats.name in the data
    teamName?: string;      // legacy support
}

export interface StandingEntry {
  rank: number;
  teamId: number;
  teamName: string;
  points: number;
  wins?: number;
  matchDaysPlayed?: number;
  kills?: number;
  trend?: 'up' | 'down' | 'same';
  trendDelta?: number;
}

export interface MatchPointChampion {
  teamId: number;
  teamName: string;
  players: string[];
}

export interface DivisionSummary {
  season: string;
  division: string;
  generatedAt: string;
  seasonStandings: StandingEntry[];
  matchPointFinalsStandings: StandingEntry[];
  matchPointChampion: MatchPointChampion | null;
}

export interface LeagueMatchDay {
  season: string;
  division: string;
  week: string | number;
  isPlayoffs: boolean;
  stats: {
    games: Array<{
      game: number;
      mapName?: string;
      /** Legend banned after this game, if recorded. */
      legendBan?: string | null;
      legendBanPicks?: number;
      teams: Array<{
        name?: string;
        player_stats: Array<{
          playerId?: string | number;
          name?: string;
          playerName?: string;
          player_name?: string;
          teamName?: string;
          kills: number;
          assists: number;
          damageDealt: number;
          damage_dealt?: number;
          knockdowns?: number;
          headshots?: number;
          revivesGiven?: number;
          revives_given?: number;
          revives?: number;
          legend?: string;
        }>;
        overall_stats?: {
          teamPlacement: number;
          name?: string;
          teamName?: string;
          score?: number;
          kills?: number;
        };
      }>;
    }>;
  };
}

export interface PlayerLeagueAppearance {
  season: string;
  division: string;
  week: string;
  isPlayoffs: boolean;
  teamName: string;
  teamPlacement: number;
  kills: number;
  assists: number;
  damage: number;
  revives: number;
}

@Injectable({ providedIn: 'root' })
export class LeagueService {
  private seasonsCache$?: Observable<string[]>;
  private divisionsCache = new Map<string, Observable<string[]>>();
  private matchFilesCache = new Map<string, Observable<string[]>>();
  private summaryCache = new Map<string, Observable<DivisionSummary | null>>();

  constructor(
    private http: HttpClient,
    private matchLoaderService: MatchLoaderService
  ) {}

  getSeasons(): Observable<string[]> {
    if (!this.seasonsCache$) {
      this.seasonsCache$ = this.matchLoaderService.loadLeagueSeasons().pipe(
        catchError(err => {
          console.error('Error loading league seasons from HuggingFace:', err);
          return of([]);
        }),
        shareReplay(1)
      );
    }
    return this.seasonsCache$;
  }

  getDivisions(season: string): Observable<string[]> {
    if (!this.divisionsCache.has(season)) {
      const divisions$ = this.matchLoaderService.loadLeagueDivisions(season).pipe(
        catchError(err => {
          console.error(`Error loading divisions for ${season}:`, err);
          return of([]);
        }),
        shareReplay(1)
      );
      this.divisionsCache.set(season, divisions$);
    }
    return this.divisionsCache.get(season)!;
  }

  getMatchFiles(season: string, division: string): Observable<string[]> {
    const key = `${season}_${division}`;
    if (!this.matchFilesCache.has(key)) {
      const files$ = this.matchLoaderService.loadLeagueMatchFiles(season, division).pipe(
        catchError(err => {
          console.error(`Error loading match files for ${season} Division ${division}:`, err);
          return of([]);
        }),
        shareReplay(1)
      );
      this.matchFilesCache.set(key, files$);
    }
    return this.matchFilesCache.get(key)!;
  }

  getDivisionSummary(season: string, division: string): Observable<DivisionSummary | null> {
    const key = `${season}_${division}`;
    if (!this.summaryCache.has(key)) {
      const summary$ = this.matchLoaderService.loadLeagueDivisionSummary(season, division).pipe(
        map((raw: any) => raw ? this.normalizeSummary(raw) : null),
        catchError(() => of(null)),
        shareReplay(1)
      );
      this.summaryCache.set(key, summary$);
    }
    return this.summaryCache.get(key)!;
  }

  private normalizeSummary(raw: any): DivisionSummary {
    const normalize = (name: string) => this.matchLoaderService.normalizeTeamName(name);
    return {
      season: raw.season,
      division: raw.division,
      generatedAt: raw.generatedAt,
      seasonStandings: (raw.seasonStandings || []).map((e: any) => ({
        ...e,
        teamName: normalize(e.teamName)
      })),
      matchPointFinalsStandings: (raw.matchPointFinalsStandings || []).map((e: any) => ({
        ...e,
        teamName: normalize(e.teamName)
      })),
      matchPointChampion: raw.matchPointChampion ? {
        ...raw.matchPointChampion,
        teamName: normalize(raw.matchPointChampion.teamName)
      } : null
    };
  }

  getMatchDay(season: string, division: string, filename: string): Observable<LeagueMatchDay | null> {
    return this.matchLoaderService.loadLeagueMatch(season, division, filename).pipe(
      map(data => this.transformToLeagueMatchDay(data, season, division, filename)),
      catchError(err => {
        console.error(`Error loading match day ${filename}:`, err);
        return of(null);
      })
    );
  }

  
  private transformToLeagueMatchDay(data: any, season: string, division: string, filename: string): LeagueMatchDay {
    const statsObj = data?.stats ?? data;
    const weekMatch = filename.match(/Week_(\d+)|Playoffs_(\d+)|Finals/i);
    const week = weekMatch ? weekMatch[0] : filename.replace('.json', '');
    const isPlayoffs = week.toLowerCase().includes('playoffs') || week.toLowerCase().includes('finals');

    return {
      season,
      division,
      week,
      isPlayoffs,
      stats: {
        games: (statsObj?.games || []).map((game: any, i: number) => ({
          game: game.game ?? i + 1,
          mapName: game.map_name ? getApexMapDisplayName(game.map_name) : (() => {
            // If the game is missing an explicit map_name, try to infer from the filename
            // by checking for any known internal map keys contained in the filename.
            // Longest key first, so "..._mu1_night" wins over its base map.
            const lowerFile = filename.toLowerCase();
            const keys = Object.keys(APEX_MAP_NAMES).sort((a, b) => b.length - a.length);
            for (const key of keys) {
              if (lowerFile.includes(key.toLowerCase())) return APEX_MAP_NAMES[key];
            }
            return undefined;
          })(),
          legendBan: game.analytics?.legendBan ?? null,
          legendBanPicks: game.analytics?.legendBan
            ? game.analytics?.legendCount?.find((c: { l: string; c: number }) => c.l === game.analytics.legendBan)?.c
            : undefined,
          teams: (game.teams || []).map((team: any) => {
            const teamName = this.matchLoaderService.normalizeTeamName(
              team.name || team.overall_stats?.name || ''
            );
            return {
              name: teamName,
              player_stats: (team.player_stats || team.players || []).map((player: any) => ({
                playerId: player.playerId?.toString() || player.player_id?.toString(),
                name: player.name,
                playerName: player.name || player.playerName || player.player_name || '',
                teamName: player.teamName || teamName,
                kills: player.kills || 0,
                assists: player.assists || 0,
                damageDealt: player.damageDealt || player.damage_dealt || 0,
                knockdowns: player.knockdowns || 0,
                headshots: player.headshots || 0,
                revivesGiven: player.revivesGiven || player.revives_given || 0,
                revives: player.revives,
                legend: player.characterName || undefined
              })),
              overall_stats: team.overall_stats ? {
                teamPlacement: team.overall_stats.teamPlacement,
                name: teamName,
                teamName: teamName,
                score: team.overall_stats.score,
                kills: team.overall_stats.kills
              } : undefined
            };
          })
        }))
      }
    };
  }

  /**
   * A player's league appearances across all divisions of a season, for the
   * player profile. Matched by Overstat ID (stable across in-game renames);
   * by name only for rows without an ID, or players without an Overstat ID.
   */
  getPlayerLeagueHistory(who: LeaguePlayerRef, season: string): Observable<PlayerLeagueAppearance[]> {
    return this.getDivisions(season).pipe(
      switchMap(divisions => {
        if (!divisions.length) return of([]);
        return forkJoin(
          divisions.map(div =>
            this.getMatchFiles(season, div).pipe(
              switchMap(files => {
                if (!files.length) return of([]);
                return forkJoin(
                  files.map(file =>
                    this.getMatchDay(season, div, file).pipe(
                      map(matchDay => matchDay ? this.extractPlayerAppearances(matchDay, who) : []),
                      catchError(() => of([]))
                    )
                  )
                ).pipe(map(results => results.flat()));
              }),
              catchError(() => of([]))
            )
          )
        ).pipe(map(results => results.flat()));
      })
    );
  }

  private extractPlayerAppearances(matchDay: LeagueMatchDay, who: LeaguePlayerRef): PlayerLeagueAppearance[] {
    const appearances: PlayerLeagueAppearance[] = [];
    for (const game of matchDay.stats.games) {
      for (const team of game.teams) {
        const p = team.player_stats.find(ps => isSamePlayer(ps, who));
        if (p) {
          appearances.push({
            season: matchDay.season,
            division: matchDay.division,
            week: String(matchDay.week),
            isPlayoffs: matchDay.isPlayoffs,
            teamName: team.name || '',
            teamPlacement: team.overall_stats?.teamPlacement ?? 0,
            kills: p.kills || 0,
            assists: p.assists || 0,
            damage: p.damageDealt || p.damage_dealt || 0,
            revives: p.revivesGiven || p.revives_given || p.revives || 0
          });
        }
      }
    }
    return appearances;
  }

}

/** Who to look up in league stats: Overstat ID when linked, plus display name. */
export interface LeaguePlayerRef {
  overstatId?: string | null;
  name?: string | null;
}

/**
 * Whether a league stat row is this player. The row's Overstat playerId wins
 * when both sides have one, since in-game names change between seasons;
 * otherwise fall back to a case-insensitive name match.
 */
export function isSamePlayer(
  row: { playerId?: string | number; player_id?: string | number; name?: string; playerName?: string; player_name?: string },
  who: LeaguePlayerRef,
): boolean {
  const rowId = row.playerId ?? row.player_id;
  if (who.overstatId && rowId != null && rowId !== '') return String(rowId) === String(who.overstatId);
  const name = (who.name ?? '').trim().toLowerCase();
  return !!name && (row.playerName || row.name || row.player_name || '').toLowerCase() === name;
}
