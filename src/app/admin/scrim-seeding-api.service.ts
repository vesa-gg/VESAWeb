import { Injectable, inject } from '@angular/core';
import { NhostService } from '../services/nhost.service';
import type { ScrimSeeding, ScrimSummary, SeedingTeam } from './lobby-board';

/** A load result: real data, or why it fell back to sample data. */
export type SeedingLoad<T> = { source: 'live'; data: T } | { source: 'sample'; data: T; reason: string };

/** A real scrim's seeding, or why it couldn't load (never sample data for a real scrim). */
export type SeedingResult = SeedingLoad<ScrimSeeding> | { source: 'error'; reason: string };

/**
 * Lobby seeding data from the Worker (worker/src/scrim-seeding.ts), with the
 * signed-in user's Nhost token. Falls back to sample data when there's no
 * token, the caller isn't a scrim admin, or the Worker isn't running (ng
 * serve), so the board can still be tried in the /admin preview.
 */
@Injectable({ providedIn: 'root' })
export class ScrimSeedingApiService {
  private readonly nhost = inject(NhostService);

  async listScrims(): Promise<SeedingLoad<ScrimSummary[]>> {
    const live = await this.get<{ scrims: ScrimSummary[] }>('/api/admin/scrims');
    return 'error' in live
      ? { source: 'sample', data: [SAMPLE_SCRIM], reason: live.error }
      : { source: 'live', data: live.scrims };
  }

  async getSeeding(scrimId: string): Promise<SeedingResult> {
    if (scrimId === SAMPLE_SCRIM.id) {
      return { source: 'sample', data: SAMPLE_SEEDING, reason: 'Sample scrim' };
    }
    const live = await this.get<ScrimSeeding>(`/api/admin/scrims/${encodeURIComponent(scrimId)}/seeding`);
    return 'error' in live
      ? { source: 'error', reason: live.error }
      : { source: 'live', data: live };
  }

  private async get<T extends object>(path: string): Promise<T | { error: string }> {
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return { error: 'Sign in with Discord to load real scrims' };
    }
    try {
      const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
      const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
      if (!response.ok || !body) {
        return { error: body?.error ?? `Could not load scrims (${response.status})` };
      }
      return body;
    } catch {
      return { error: 'Could not reach the server' };
    }
  }
}

// ---- Sample data (preview) ----

const SAMPLE_SCRIM: ScrimSummary = {
  id: 'sample',
  discordChannel: 'sample',
  dateTime: '2026-12-15T01:00:00.000Z',
  scrimType: 'regular',
  signupCount: 9,
};

let sampleKey = 0;
function sampleTeam(
  name: string,
  lobby: number | null,
  players: [string, number | undefined, number | undefined][],
  prio?: { amount: number; reasons: string },
): SeedingTeam {
  const key = String(sampleKey++);
  const elos = players.map((p) => p[1]).filter((v): v is number => v !== undefined);
  const mmrs = players.map((p) => p[2]).filter((v): v is number => v !== undefined);
  return {
    key,
    teamName: name,
    signedUpAt: '2026-12-12T18:00:00.000Z',
    prio,
    players: players.map(([displayName, elo, mmr], i) => ({
      id: `sample-${key}-${i}`,
      discordId: `sample-${key}-${i}`,
      displayName,
      overstatId: elo !== undefined || mmr !== undefined ? `sample-${key}-${i}` : undefined,
      elo,
      mmr,
    })),
    elo: elos.length ? elos.reduce((s, v) => s + v, 0) / elos.length : 0,
    missingElo: elos.length < players.length,
    mmr: mmrs.length ? mmrs.reduce((s, v) => s + v, 0) / mmrs.length : 0,
    missingMmr: mmrs.length < players.length,
    lobby,
  };
}

/** Lobby size 4 so the sample fits on screen; production lobbies hold 20. */
const SAMPLE_SEEDING: ScrimSeeding = {
  scrim: { id: SAMPLE_SCRIM.id, discordChannel: 'sample', dateTime: SAMPLE_SCRIM.dateTime, scrimType: 'regular' },
  lobbySize: 4,
  lobbyCount: 2,
  seededBy: 'elo',
  teams: [
    sampleTeam('New Faces', 1, [['fresh_one', undefined, undefined], ['fresh_two', 1480, 0.31], ['fresh_three', 1455, undefined]]),
    sampleTeam('Sample Team Alpha', 1, [['captain_alpha', 1842, 0.82], ['player_two', 1790, 0.77], ['player_three', 1765, 0.74]], { amount: 1, reasons: 'League prio' }),
    sampleTeam('Sample Team Bravo', 1, [['captain_bravo', 1712, 0.69], ['player_four', 1688, undefined], ['player_five', 1650, 0.61]]),
    sampleTeam('Sample Team Delta', 1, [['delta_one', 1630, 0.58], ['delta_two', 1602, 0.55], ['delta_three', 1590, 0.57]]),
    sampleTeam('Sample Team Echo', 2, [['echo_one', 1561, 0.49], ['echo_two', 1540, 0.47], ['echo_three', 1522, 0.5]]),
    sampleTeam('Sample Team Foxtrot', 2, [['fox_one', 1501, 0.44], ['fox_two', 1488, 0.41], ['fox_three', 1470, 0.39]]),
    sampleTeam('Sample Team Golf', 2, [['golf_one', 1432, 0.36], ['golf_two', 1410, 0.33], ['golf_three', 1395, 0.3]]),
    sampleTeam('Sample Team Hotel', 2, [['hotel_one', 1380, 0.29], ['hotel_two', 1350, 0.27], ['hotel_three', 1322, 0.25]]),
  ],
  waitList: [
    sampleTeam('Late Signups', null, [['late_one', 1520, 0.45], ['late_two', 1500, 0.43], ['late_three', 1490, 0.42]], { amount: -1, reasons: 'Low prio' }),
  ],
};
