import {
  AuthService,
  GoogleSheetsClient,
  LeagueApplicationService,
  LeagueDbRepository,
  LeagueService,
  LeagueSheetRepository,
  MirrorLeagueRepository,
  NhostDb,
  OverstatService,
  StaticValueService,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { HttpError } from './auth';
import { discordAlerts } from './discord-alerts';

// Core's services, built the way scrim-bot builds them (src/services/index.ts),
// with one difference: the website writes Nhost first and mirrors to the
// signup sheet, so Nhost is the source of truth and the sheet a backup.

// One Sheets client per isolate, so its access token is reused across requests.
let sheets: { key: string; client: GoogleSheetsClient } | null = null;

function sheetsClient(serviceAccountKeyJson: string): GoogleSheetsClient {
  if (sheets?.key !== serviceAccountKeyJson) {
    sheets = { key: serviceAccountKeyJson, client: new GoogleSheetsClient(JSON.parse(serviceAccountKeyJson)) };
  }
  return sheets.client;
}

function nhostDb(env: Env): NhostDb {
  if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION || !env.NHOST_ADMIN_SECRET) {
    throw new HttpError(503, 'League applications are not configured on this environment');
  }
  return new NhostDb(env.NHOST_ADMIN_SECRET, env.NHOST_REGION, env.NHOST_SUBDOMAIN);
}

export function leagueApplicationService(env: Env): LeagueApplicationService {
  const db = nhostDb(env);
  return new LeagueApplicationService(db, new AuthService(db));
}

/** The ID of the season whose signups are open, or null if none is. */
export async function activeSeasonId(env: Env): Promise<string | null> {
  return (await nhostDb(env).getActiveLeagueSeason())?.id ?? null;
}

/**
 * Whether this environment takes website signups. Preview deployments don't,
 * so they can't write production signups.
 */
export function leagueSignupsEnabled(env: Env): boolean {
  return env.LEAGUE_SIGNUPS_ENABLED === 'true';
}

/**
 * LeagueService writing Nhost first, then the active season's signup sheet
 * (league_seasons.signup_sheet in Nhost).
 */
export function leagueService(env: Env, ctx: ExecutionContext): LeagueService {
  if (!leagueSignupsEnabled(env)) {
    throw new HttpError(503, 'League signups are turned off on this environment');
  }
  if (!env.GOOGLE_SERVICE_ACCOUNT_KEY) {
    throw new HttpError(503, 'League signup is not configured on this environment');
  }
  const db = nhostDb(env);
  const authService = new AuthService(db);
  const overstatService = new OverstatService(db, authService);
  const nhostRepository = new LeagueDbRepository(db, overstatService);
  const repository = new MirrorLeagueRepository(
    nhostRepository,
    new LeagueSheetRepository(db, sheetsClient(env.GOOGLE_SERVICE_ACCOUNT_KEY)),
    // Shadow (sheet) failures go to the Discord alert channel after the response;
    // the signup still succeeds and never waits on the alert.
    discordAlerts(env.DISCORD_BOT_TOKEN, new StaticValueService(db), (promise) => ctx.waitUntil(promise)),
  );
  // Signup change requests and their admin decisions live in Nhost only.
  return new LeagueService(repository, overstatService, {
    editRequests: nhostRepository,
    authService,
  });
}
