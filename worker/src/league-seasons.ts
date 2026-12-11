import {
  AuthService,
  GoogleDriveClient,
  GoogleSheetsClient,
  LeagueSeasonService,
  NhostDb,
  NotSeasonCreatorError,
  SeasonSetupError,
  UnauthorizedError,
  type Actor,
  type CreatedSeason,
  type LeagueSeasonRecord,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { jsonResponse } from './http';
import { HttpError, resolveCaller } from './me';

// League admin page: season setup (core LeagueSeasonService).
//
//   GET  /api/admin/league/seasons  -> LeagueSeasonsResponse (league_admin)
//   POST /api/admin/league/seasons  { name, signupStartDate, signupPrioEndDate,
//                                     signupEndDate, startDate }  (ISO strings)
//                                   -> 201 CreatedSeason (season creators)
//
//   Authorization: Bearer <Nhost access token>
//
// The caller is verified like /api/me; core checks the permissions itself.
// Any league admin sees the seasons; only season creators create one:
// holders of LEAGUE_SEASON_CREATOR_ROLE_IDS (Head of League Operations) and
// the users in LEAGUE_SEASON_CREATOR_DISCORD_IDS.
// Creating a season copies the "COPY THESE FOR NEW SEASON" templates as the
// service account (GOOGLE_SERVICE_ACCOUNT_KEY) and inserts the season row.
export const LEAGUE_SEASONS_PATH = '/api/admin/league/seasons';

const DATE_FIELDS = ['signupStartDate', 'signupPrioEndDate', 'signupEndDate', 'startDate'] as const;

export interface LeagueSeasonsResponse {
  seasons: LeagueSeasonRecord[];
  /** Null when the caller can create a season here; otherwise why not. */
  createDisabledReason: string | null;
}

export function handleLeagueSeasonsRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (url.pathname !== LEAGUE_SEASONS_PATH) {
    return null;
  }
  if (request.method === 'GET') {
    return respond(url, async () => {
      const actor = await actorFor(request, url, env, ctx);
      const service = seasonService(env);
      const seasons = await service.getSeasons(actor);
      const canCreate = service.canCreateSeasons(actor);
      const body: LeagueSeasonsResponse = {
        seasons,
        createDisabledReason: canCreate
          ? setupMissing(env)
          : 'Only Head of League Operations can create a season',
      };
      return { body };
    });
  }
  if (request.method === 'POST') {
    return respond(url, async () => {
      const actor = await actorFor(request, url, env, ctx);
      const missing = setupMissing(env);
      if (missing) {
        throw new HttpError(503, missing);
      }
      const input = await parseInput(request);
      const created: CreatedSeason = await seasonService(env).createSeason(actor, input);
      console.log(`Season ${created.name} created by ${actor.id}`);
      return { body: created, status: 201 };
    });
  }
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

async function respond(url: URL, run: () => Promise<{ body: unknown; status?: number }>): Promise<Response> {
  try {
    const { body, status = 200 } = await run();
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    if (err instanceof NotSeasonCreatorError) {
      return jsonResponse({ error: 'Only Head of League Operations can create a season' }, 403);
    }
    if (err instanceof UnauthorizedError) {
      return jsonResponse({ error: 'League admins only' }, 403);
    }
    // Validation and template problems: the message is written for admins.
    if (err instanceof SeasonSetupError) {
      return jsonResponse({ error: err.message }, 400);
    }
    if (err instanceof HttpError) {
      if (err.status >= 500) console.error(`${url.pathname} failed:`, err.message);
      const message = err.status === 502 ? 'Could not reach Nhost or Discord' : err.message;
      return jsonResponse({ error: message }, err.status);
    }
    console.error(`${url.pathname} failed:`, err);
    return jsonResponse({ error: 'Season setup failed; see the Worker logs' }, 502);
  }
}

async function actorFor(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Actor> {
  const caller = await resolveCaller(request, url, env, ctx);
  if (!caller.discordId) {
    throw new HttpError(403, 'Link your Discord account first');
  }
  return {
    id: caller.discordId,
    displayName: caller.user.displayName ?? caller.discordId,
    roleIds: caller.roleIds,
  };
}

/** Why this environment can't create seasons, or null if it can. */
function setupMissing(env: Env): string | null {
  if (!env.GOOGLE_SERVICE_ACCOUNT_KEY || !env.LEAGUE_SEASON_TEMPLATE_FOLDER_ID) {
    return 'Season setup is not configured on this environment';
  }
  return null;
}

async function parseInput(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
  if (typeof payload?.name !== 'string' || !payload.name.trim()) {
    throw new HttpError(400, 'Season name is required');
  }
  const dates = {} as Record<(typeof DATE_FIELDS)[number], Date>;
  for (const field of DATE_FIELDS) {
    const value = payload[field];
    const date = typeof value === 'string' ? new Date(value) : null;
    if (!date || isNaN(date.getTime())) {
      throw new HttpError(400, `${field} must be an ISO date`);
    }
    dates[field] = date;
  }
  return { name: payload.name.trim(), ...dates };
}

/** A comma-separated var as a list of IDs. */
function idList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function seasonService(env: Env): LeagueSeasonService {
  const db = new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!);
  // GET works without the Google key; only POST uses Drive and Sheets.
  const key = env.GOOGLE_SERVICE_ACCOUNT_KEY ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_KEY) : null;
  return new LeagueSeasonService(
    db,
    new AuthService(db),
    key ? GoogleDriveClient.fromServiceAccount(key) : unavailable<GoogleDriveClient>(),
    key ? new GoogleSheetsClient(key) : unavailable<GoogleSheetsClient>(),
    {
      templateFolderId: env.LEAGUE_SEASON_TEMPLATE_FOLDER_ID ?? '',
      destinationFolderId: env.LEAGUE_SEASON_DESTINATION_FOLDER_ID || undefined,
    },
    {
      roleIds: idList(env.LEAGUE_SEASON_CREATOR_ROLE_IDS),
      discordIds: idList(env.LEAGUE_SEASON_CREATOR_DISCORD_IDS),
    },
  );
}

/** Stands in for a Google client when there's no key; POST is refused first. */
function unavailable<T extends object>(): T {
  return new Proxy({} as T, {
    get() {
      throw new HttpError(503, 'Season setup is not configured on this environment');
    },
  });
}
