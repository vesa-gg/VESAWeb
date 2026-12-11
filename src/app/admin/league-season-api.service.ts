import { Injectable, inject } from '@angular/core';
import { NhostService } from '../services/nhost.service';
import type { SeasonRecord, SeasonRequest } from './season-form';

/** A spreadsheet the Worker copied for the new season (core DriveFile). */
export interface CopiedFile {
  id: string;
  name: string;
  webViewLink?: string;
}

/** POST /api/admin/league/seasons's answer (core CreatedSeason). */
export interface CreatedSeason {
  seasonId: string;
  name: string;
  spreadsheets: { signups: CopiedFile; subLog: CopiedFile; rosters: CopiedFile };
  /** Templates (e.g. the Available Sub form) an admin still sets up by hand. */
  manualTemplates: CopiedFile[];
}

export type SeasonsLoad =
  | { source: 'live'; seasons: SeasonRecord[]; createDisabledReason: string | null }
  | { source: 'sample'; seasons: SeasonRecord[]; reason: string };

export type CreateResult = { ok: true; season: CreatedSeason } | { ok: false; error: string };

/**
 * Season setup through the Worker (worker/src/league-seasons.ts), with the
 * signed-in user's Nhost token; core checks `league_admin` to list and the
 * season creators (Worker vars) to create. Listing falls
 * back to sample seasons when there's no token or no Worker (ng serve), so
 * the form can be tried in the /admin preview, but creating never pretends.
 */
@Injectable({ providedIn: 'root' })
export class LeagueSeasonApiService {
  private readonly nhost = inject(NhostService);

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

  private async call<T extends object>(method: 'GET' | 'POST', body?: unknown): Promise<T | { error: string }> {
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

/** Sample seasons for the preview; the dates are illustrative. */
const SAMPLE_SEASONS: SeasonRecord[] = [
  {
    id: 'sample-s15',
    name: 'S15',
    signupStartDate: '2026-07-22T04:00:00.000Z',
    signupPrioEndDate: '2026-08-05T04:00:00.000Z',
    signupEndDate: '2026-08-06T04:00:00.000Z',
    startDate: '2026-08-10T04:00:00.000Z',
  },
  {
    id: 'sample-s14',
    name: 'S14',
    signupStartDate: '2026-03-25T04:00:00.000Z',
    signupPrioEndDate: '2026-04-08T04:00:00.000Z',
    signupEndDate: '2026-04-09T04:00:00.000Z',
    startDate: '2026-04-13T04:00:00.000Z',
  },
];
