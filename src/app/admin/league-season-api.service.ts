import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { NhostService } from '../services/nhost.service';
import { toMatchDayRequests, usualSchedule, type MatchDay } from './season-schedule';
import type { SeasonRecord, SeasonRequest, SeasonUpdateRequest, SpreadsheetField } from './season-form';

/** POST /api/admin/league/seasons's answer (core CreatedSeason). */
export interface CreatedSeason {
  seasonId: string;
  name: string;
  /** The spreadsheet ID parsed from each pasted link. */
  spreadsheetIds: Record<SpreadsheetField, string>;
  applicationFormId: string | null;
}

/** PATCH /api/admin/league/seasons's answer (core UpdatedSeason). */
export interface UpdatedSeason {
  season: SeasonRecord;
  /** What actually changed; empty when nothing did. */
  changed: string[];
}

export type SeasonsLoad =
  | { source: 'live'; seasons: SeasonRecord[]; createDisabledReason: string | null }
  | { source: 'sample'; seasons: SeasonRecord[]; reason: string };

export type CreateResult = { ok: true; season: CreatedSeason } | { ok: false; error: string };
export type UpdateResult = { ok: true; updated: UpdatedSeason } | { ok: false; error: string };

/**
 * Season setup through the Worker (worker/src/league-seasons.ts), with the
 * signed-in user's Nhost token; core checks `league_admin` or `manage_seasons`
 * to list and `manage_seasons` to create. Listing falls
 * back to sample seasons when there's no token or no Worker (ng serve), so
 * the form can be tried in the /admin preview, but creating never pretends.
 */
@Injectable({ providedIn: 'root' })
export class LeagueSeasonApiService {
  private readonly nhost = inject(NhostService);
  private readonly auth = inject(AuthService);

  async listSeasons(): Promise<SeasonsLoad> {
    const live = await this.call<{ seasons: SeasonRecord[]; createDisabledReason: string | null }>('GET');
    return 'error' in live
      ? { source: 'sample', seasons: SAMPLE_SEASONS, reason: live.error }
      : { source: 'live', seasons: live.seasons, createDisabledReason: live.createDisabledReason };
  }

  async createSeason(request: SeasonRequest): Promise<CreateResult> {
    const result = await this.call<CreatedSeason>('POST', request);
    return 'error' in result ? { ok: false, error: result.error } : { ok: true, season: result };
  }

  async updateSeason(request: SeasonUpdateRequest): Promise<UpdateResult> {
    const result = await this.call<UpdatedSeason>('PATCH', request);
    return 'error' in result ? { ok: false, error: result.error } : { ok: true, updated: result };
  }

  private async call<T extends object>(method: 'GET' | 'POST' | 'PATCH', body?: unknown): Promise<T | { error: string }> {
    // A stored session is restored after the page loads; asking first would read as signed out.
    await this.auth.ready;
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return { error: 'Sign in with Discord to load real seasons' };
    }
    try {
      const response = await fetch('/api/admin/league/seasons', {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
      if (!response.ok || !json) {
        return { error: json?.error ?? `Season request failed (${response.status})` };
      }
      return json;
    } catch {
      return { error: 'Could not reach the server' };
    }
  }
}

/** The usual match days, as if stored. */
const sampleSchedule = (startDay: string): MatchDay[] =>
  toMatchDayRequests(usualSchedule(startDay)).map((day, i, days) => ({
    ...day,
    id: `sample-${startDay}-${i}`,
    number: days.slice(0, i + 1).filter((d) => d.type === day.type).length,
  }));

/** Sample seasons for the preview; the dates are illustrative. */
const SAMPLE_SEASONS: SeasonRecord[] = [
  {
    id: 'sample-s15',
    name: 'S15',
    signupStartDate: '2026-07-22T04:00:00.000Z',
    signupPrioEndDate: '2026-08-05T04:00:00.000Z',
    signupEndDate: '2026-08-06T04:00:00.000Z',
    startDate: '2026-08-10T04:00:00.000Z',
    endDate: '2026-10-09T12:00:00.000Z',
    rules: { rosterChangeLimit: 2, reviewCutoff: '19:00' },
    schedule: sampleSchedule('2026-08-10'),
    signupSheet: { spreadsheetId: 'sample-s15-signups-00000000000' },
    subSheet: { spreadsheetId: 'sample-s15-sub-log-00000000000' },
    rosterSheet: { spreadsheetId: 'sample-s15-rosters-00000000000' },
    applicationFormId: null,
  },
  {
    id: 'sample-s14',
    name: 'S14',
    signupStartDate: '2026-03-25T04:00:00.000Z',
    signupPrioEndDate: '2026-04-08T04:00:00.000Z',
    signupEndDate: '2026-04-09T04:00:00.000Z',
    startDate: '2026-04-13T04:00:00.000Z',
    endDate: '2026-06-12T12:00:00.000Z',
    rules: { rosterChangeLimit: 2, reviewCutoff: '19:00' },
    schedule: sampleSchedule('2026-04-13'),
    signupSheet: { spreadsheetId: 'sample-s14-signups-00000000000' },
    subSheet: { spreadsheetId: 'sample-s14-sub-log-00000000000' },
    rosterSheet: { spreadsheetId: 'sample-s14-rosters-00000000000' },
    applicationFormId: null,
  },
];
