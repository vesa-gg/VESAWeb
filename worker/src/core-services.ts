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
  SignupSheetMirror,
  type AlertSink,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { HttpError } from './auth';

// Core's services, built the way scrim-bot builds them (src/services/index.ts),
// with one difference: the website writes Nhost first and mirrors to the
// signup sheet, so Nhost is the source of truth and the sheet a backup.

/** Shadow (sheet) failures are logged; the signup still succeeds. */
const consoleAlerts: AlertSink = {
  warn: async (message) => console.warn(message),
  error: async (message) => console.error(message),
};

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

/**
 * LeagueApplicationService. Where signups are on, answer edits are copied to
 * the season's signup sheet too, like the rest of a signup (see leagueService).
 */
export function leagueApplicationService(env: Env): LeagueApplicationService {
  const db = nhostDb(env);
  const authService = new AuthService(db);
  const sheetSync =
    leagueSignupsEnabled(env) && env.GOOGLE_SERVICE_ACCOUNT_KEY
      ? new SignupSheetMirror(
          new LeagueDbRepository(db, new OverstatService(db, authService)),
          new LeagueSheetRepository(db, sheetsClient(env.GOOGLE_SERVICE_ACCOUNT_KEY)),
          consoleAlerts,
        )
      : undefined;
  return new LeagueApplicationService(db, authService, undefined, sheetSync);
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
export function leagueService(env: Env): LeagueService {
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
    consoleAlerts,
  );
  // Signup change requests and their admin decisions live in Nhost only.
  return new LeagueService(repository, overstatService, {
    editRequests: nhostRepository,
    authService,
  });
}
