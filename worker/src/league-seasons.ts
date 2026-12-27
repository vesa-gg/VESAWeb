import {
  AuthService,
  GoogleSheetsClient,
  LeagueSeasonService,
  NhostDb,
  LEAGUE_DIVISIONS,
  SeasonSetupError,
  UnauthorizedError,
  type Actor,
  type CreateSeasonInput,
  type CreatedSeason,
  type LeagueMatchDay,
  type LeagueSeasonRecord,
  type LeagueSeasonRules,
  type MatchDayInput,
  type SeasonChanges,
  type SeasonSpreadsheetKey,
  type UpdatedSeason,
} from '@vesa-gg/core/web';
import { HttpError } from './auth';
import type { Env } from './env';
import { jsonResponse } from './http';
import { resolveCaller } from './me';

// League admin page: season setup (core LeagueSeasonService).
//
//   GET  /api/admin/league/seasons  -> LeagueSeasonsResponse (league_admin or manage_seasons)
//   POST /api/admin/league/seasons  { name, signupStartDate, signupPrioEndDate,
//                                     signupEndDate, startDate, endDate,   (ISO strings)
//                                     schedule: [{ type, startTimes: { Division1: ISO, ... } }],
//                                     rules: { rosterChangeLimit, reviewCutoff },
//                                     spreadsheets: { signups, subLog, rosters } }  (links)
//                                   -> 201 CreatedSeason (manage_seasons)
//   PATCH /api/admin/league/seasons { season: "<current name>", and any of
//                                     POST's fields; applicationFormId too.
//                                     schedule is { matchDays: [{ id?, type, startTimes }],
//                                     loaded: the schedule as GET returned it }.
//                                     Fields left out keep their value. }
//                                   -> 200 UpdatedSeason (manage_seasons)
//
//   Authorization: Bearer <Nhost access token>
//
// The caller is verified like /api/me; core checks the permissions itself.
// The admin copies the season spreadsheets from the "COPY THESE FOR NEW
// SEASON" templates by hand and pastes their links. Core checks the service
// account (GOOGLE_SERVICE_ACCOUNT_KEY) can edit each one and that it has the
// tabs the bot uses, then inserts the season row.
export const LEAGUE_SEASONS_PATH = '/api/admin/league/seasons';

const DATE_FIELDS = ['signupStartDate', 'signupPrioEndDate', 'signupEndDate', 'startDate', 'endDate'] as const;
const SPREADSHEET_KEYS: SeasonSpreadsheetKey[] = ['signups', 'subLog', 'rosters'];
const NOT_SEASON_MANAGER = 'Only Head of League can create a season';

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
      const db = nhostDb(env);
      const seasons = await seasonService(env, db).getSeasons(actor);
      const canCreate = (await new AuthService(db).permissionsFor(actor)).has('manage_seasons');
      const body: LeagueSeasonsResponse = {
        seasons,
        createDisabledReason: canCreate ? setupMissing(env) : NOT_SEASON_MANAGER,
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
      const created: CreatedSeason = await seasonService(env, nhostDb(env)).createSeason(actor, input);
      console.log(`Season ${created.name} created by ${actor.id}`);
      return { body: created, status: 201 };
    });
  }
  if (request.method === 'PATCH') {
    return respond(url, async () => {
      const actor = await actorFor(request, url, env, ctx);
      const missing = setupMissing(env);
      if (missing) {
        throw new HttpError(503, missing);
      }
      const { season, changes } = await parseUpdate(request);
      const updated: UpdatedSeason = await seasonService(env, nhostDb(env)).updateSeason(actor, season, changes);
      if (updated.changed.length > 0) {
        console.log(`Season ${season} edited by ${actor.id}: ${updated.changed.join(', ')}`);
      }
      return { body: updated };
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
    if (err instanceof UnauthorizedError) {
      const message = err.permission === 'manage_seasons' ? NOT_SEASON_MANAGER : 'League admins only';
      return jsonResponse({ error: message }, 403);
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

export async function actorFor(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Actor> {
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
  if (!env.GOOGLE_SERVICE_ACCOUNT_KEY) {
    return 'Season setup is not configured on this environment';
  }
  return null;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const payload = (await request.json()) as unknown;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      return payload as Record<string, unknown>;
    }
  } catch {
    // Falls through to the 400 below.
  }
  throw new HttpError(400, 'Invalid JSON body');
}

/** The application form ID: a string, blank or null for none; left out keeps the current one. */
function parseFormId(payload: Record<string, unknown>): string | null | undefined {
  const value = payload['applicationFormId'];
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') {
    throw new HttpError(400, 'applicationFormId must be a string or null');
  }
  return value.trim() || null;
}

/**
 * PATCH sends only the fields the admin edited; a field left out keeps its
 * current value (core reads it from the season), so two admins editing
 * different fields don't overwrite each other.
 */
async function parseUpdate(request: Request): Promise<{ season: string; changes: SeasonChanges }> {
  const payload = await readJson(request);
  const season = payload['season'];
  if (typeof season !== 'string' || !season.trim()) {
    throw new HttpError(400, 'season (the name of the season to edit) is required');
  }
  const changes: SeasonChanges = {};
  if (payload['name'] !== undefined) {
    const name = payload['name'];
    if (typeof name !== 'string' || !name.trim()) {
      throw new HttpError(400, 'Season name must not be blank');
    }
    changes.name = name.trim();
  }
  for (const field of DATE_FIELDS) {
    if (payload[field] === undefined) continue;
    (changes.dates ??= {})[field] = parseDate(payload, field);
  }
  const rules = parseRules(payload);
  if (rules) changes.rules = rules;
  if (payload['schedule'] !== undefined) {
    const schedule = asObject(payload['schedule'], 'schedule');
    changes.schedule = {
      matchDays: parseMatchDays(schedule['matchDays'], 'schedule.matchDays'),
      loaded: parseLoadedSchedule(schedule['loaded']),
    };
  }
  const links = payload['spreadsheets'];
  if (links !== undefined) {
    if (!links || typeof links !== 'object' || Array.isArray(links)) {
      throw new HttpError(400, 'spreadsheets must be an object');
    }
    for (const key of SPREADSHEET_KEYS) {
      const link = (links as Record<string, unknown>)[key];
      if (link === undefined) continue;
      (changes.spreadsheets ??= {})[key] = parseLink(link, key);
    }
  }
  const applicationFormId = parseFormId(payload);
  if (applicationFormId !== undefined) changes.applicationFormId = applicationFormId;
  return { season: season.trim(), changes };
}

async function parseInput(request: Request): Promise<CreateSeasonInput> {
  return parseFields(await readJson(request));
}

/** The fields POST takes, all required. */
function parseFields(payload: Record<string, unknown>): CreateSeasonInput {
  if (typeof payload?.name !== 'string' || !payload.name.trim()) {
    throw new HttpError(400, 'Season name is required');
  }
  const dates = {} as Record<(typeof DATE_FIELDS)[number], Date>;
  for (const field of DATE_FIELDS) {
    dates[field] = parseDate(payload, field);
  }
  const links = payload['spreadsheets'] as Record<string, unknown> | undefined;
  const spreadsheets = {} as Record<SeasonSpreadsheetKey, string>;
  for (const key of SPREADSHEET_KEYS) {
    spreadsheets[key] = parseLink(links?.[key], key);
  }
  return {
    name: payload.name.trim(),
    ...dates,
    schedule: parseMatchDays(payload['schedule'], 'schedule'),
    rules: parseRules(payload),
    spreadsheets,
    applicationFormId: parseFormId(payload),
  };
}

function asObject(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asList(value: unknown, field: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, `${field} must be a list`);
  }
  return value.map((item) => asObject(item, `Each of ${field}`));
}

/** Only the shape; core checks the types, times and order, and words those errors for admins. */
function parseMatchDays(value: unknown, field: string): MatchDayInput[] {
  return asList(value, field).map((day) => {
    const times = asObject(day['startTimes'], 'startTimes');
    return {
      ...(typeof day['id'] === 'string' ? { id: day['id'] } : {}),
      type: String(day['type']) as MatchDayInput['type'],
      startTimes: Object.fromEntries(
        LEAGUE_DIVISIONS.map((division) => {
          const time = times[division];
          return [division, new Date(typeof time === 'string' ? time : NaN)];
        }),
      ) as MatchDayInput['startTimes'],
    };
  });
}

/** Core only compares it with the stored schedule. */
function parseLoadedSchedule(value: unknown): LeagueMatchDay[] {
  const days = asList(value, 'schedule.loaded');
  days.forEach((day) => asObject(day['startTimes'], 'startTimes'));
  return days as unknown as LeagueMatchDay[];
}

function parseRules(payload: Record<string, unknown>): Partial<LeagueSeasonRules> | undefined {
  if (payload['rules'] === undefined) return undefined;
  const { rosterChangeLimit, reviewCutoff } = asObject(payload['rules'], 'rules');
  const rules: Partial<LeagueSeasonRules> = {};
  if (rosterChangeLimit !== undefined) {
    if (typeof rosterChangeLimit !== 'number') throw new HttpError(400, 'rules.rosterChangeLimit must be a number');
    rules.rosterChangeLimit = rosterChangeLimit;
  }
  if (reviewCutoff !== undefined) {
    if (typeof reviewCutoff !== 'string') throw new HttpError(400, 'rules.reviewCutoff must be a time like 19:00');
    rules.reviewCutoff = reviewCutoff;
  }
  return rules;
}

function parseDate(payload: Record<string, unknown>, field: (typeof DATE_FIELDS)[number]): Date {
  const value = payload[field];
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || isNaN(date.getTime())) {
    throw new HttpError(400, `${field} must be an ISO date`);
  }
  return date;
}

function parseLink(link: unknown, key: SeasonSpreadsheetKey): string {
  if (typeof link !== 'string' || !link.trim()) {
    throw new HttpError(400, `spreadsheets.${key} must be a Google Sheets link`);
  }
  return link.trim();
}

function nhostDb(env: Env): NhostDb {
  return new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!);
}

function seasonService(env: Env, db: NhostDb): LeagueSeasonService {
  // GET works without the Google key; only POST checks the spreadsheets.
  const key = env.GOOGLE_SERVICE_ACCOUNT_KEY ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_KEY) : null;
  return new LeagueSeasonService(
    db,
    new AuthService(db),
    key ? new GoogleSheetsClient(key) : unavailable<GoogleSheetsClient>(),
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
