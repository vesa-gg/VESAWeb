import type { Env } from './env';
import { hasura } from './auth';
import { leagueSignupsEnabled } from './core-services';
import { errorResponse, jsonResponse } from './http';

// GET /api/league/season -> LeagueSeasonResponse
//
// The league season's signup dates, from league_seasons in Nhost, so the pages
// that show them (header ticker, home countdown, signup schedule) follow what
// admins set instead of dates in the code. Also says whether this environment
// takes signups, so pages don't offer them where it doesn't. Public: names,
// dates and that switch only.
export const LEAGUE_SEASON_PATH = '/api/league/season';

export interface PublicLeagueSeason {
  name: string;
  /** ISO timestamps. */
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  /** Null when the season takes signups without an application. */
  applicationFormId: string | null;
}

export interface LeagueSeasonResponse {
  /** LEAGUE_SIGNUPS_ENABLED, whatever the dates say. Errors carry it too, so pages can still hide signup links. */
  signupsEnabled: boolean;
  /** The latest season whose signups have opened, even once they close (as on /api/league/teams). */
  current: PublicLeagueSeason | null;
  /** The next season whose signups haven't opened yet. */
  next: PublicLeagueSeason | null;
}

interface SeasonRow {
  name: string;
  signup_start_date: string;
  signup_prio_end_date: string;
  signup_end_date: string;
  start_date: string;
  application_form_id: string | null;
}

export interface SeasonRows {
  current: SeasonRow[];
  next: SeasonRow[];
}

export function handleLeagueSeasonRoute(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> | Response | null {
  if (url.pathname !== LEAGUE_SEASON_PATH) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION || !env.NHOST_ADMIN_SECRET) {
    console.error(`${LEAGUE_SEASON_PATH} is missing Nhost config`);
    return jsonResponse(
      { error: 'Season dates are not available on this environment', signupsEnabled: leagueSignupsEnabled(env) },
      503,
    );
  }
  return leagueSeason(env);
}

async function leagueSeason(env: Env, now: Date = new Date()): Promise<Response> {
  try {
    const rows = await hasura<SeasonRows>(
      `query PublicLeagueSeason($now: timestamptz!) {
        current: league_seasons(
          where: { signup_start_date: { _lte: $now } }
          order_by: { signup_start_date: desc }
          limit: 1
        ) { ...dates }
        next: league_seasons(
          where: { signup_start_date: { _gt: $now } }
          order_by: { signup_start_date: asc }
          limit: 1
        ) { ...dates }
      }
      fragment dates on league_seasons {
        name
        signup_start_date
        signup_prio_end_date
        signup_end_date
        start_date
        application_form_id
      }`,
      { now: now.toISOString() },
      env,
    );
    return new Response(JSON.stringify(toSeasonResponse(rows, leagueSignupsEnabled(env))), {
      // Every page load asks for it; a changed date shows within a minute.
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
    });
  } catch (err) {
    return errorResponse(`GET ${LEAGUE_SEASON_PATH}`, err, { signupsEnabled: leagueSignupsEnabled(env) });
  }
}

export function toSeasonResponse(rows: SeasonRows, signupsEnabled: boolean): LeagueSeasonResponse {
  return { signupsEnabled, current: toSeason(rows.current[0]), next: toSeason(rows.next[0]) };
}

function toSeason(row: SeasonRow | undefined): PublicLeagueSeason | null {
  return row
    ? {
        name: row.name,
        signupStartDate: row.signup_start_date,
        signupPrioEndDate: row.signup_prio_end_date,
        signupEndDate: row.signup_end_date,
        startDate: row.start_date,
        applicationFormId: row.application_form_id,
      }
    : null;
}
