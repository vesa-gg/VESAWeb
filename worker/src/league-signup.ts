import {
  LeagueApplicationAccessError,
  LeagueApplicationStateError,
  LeagueApplicationValidationError,
  Platform,
  PlayerRank,
  VesaDivision,
  type DiscordUserRef,
  type PreparedLeagueApplication,
  type SheetsPlayer,
  type SignupApplicationInput,
  type TeamSignupView,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { HttpError, hasura, signedInDiscordUser } from './auth';
import { activeSeasonId, leagueApplicationService, leagueService, leagueSignupsEnabled } from './core-services';
import { errorResponse, jsonResponse } from './http';
import { applicationErrorResponse } from './league-application';
import { leagueMember, leagueMemberName, type LeagueMember } from './league-members';

// GET /api/league-signup -> whether signups are open, and the application form
//   { open: false } when no season is open for signups, or this environment
//   doesn't take them (LEAGUE_SIGNUPS_ENABLED)
//   { open: true, seasonId, signupEndDate, form } where form is null when the season
//   takes signups without an application. Public.
//
// POST /api/league-signup -> { success: true, teamId, timing }
//
//   Authorization: Bearer <Nhost access token>
//   { teamName, compExperience, daysUnableToPlay, additionalComments,
//     players: [{ discordId, rank, vesaDivision,
//                 previousTeamName, overstatLink, platform }] x3,
//     application: { formId, formUpdatedAt, answers } }
//
// Signs a team up through core's LeagueService, as the bot's /league-signup
// does, but writing Nhost first and mirroring to the active season's signup
// sheet (see core-services.ts). Core checks that the signed-in caller is one
// of the three players, resolves overstat links, and validates the
// application against the season's form. Every player must be in the League
// Discord, and their names come from Discord, not the browser; ELO is read
// from Nhost.
//
// GET /api/league-signup/teams/{teamId} -> the team's signup, for one of its
//   three players to edit: { teamId, teamName, compExperience, daysUnableToPlay,
//   additionalComments, players: [{ member, rank, vesaDivision, previousTeamName,
//   overstatLink, platform }] x3, form, answers, updatedAt, editable }
//
// PUT /api/league-signup/teams/{teamId} -> { success: true, updatedAt }
//   The POST body's fields, with `answers` (optional: leave out to keep the
//   saved ones) in place of `application`, and `updatedAt` as loaded.
//
// Both need `Authorization: Bearer <Nhost access token>`. An edit goes through
// core's LeagueService.editSignup, which checks every signup rule again and
// rewrites the team's row in the signup sheet; the League Discord, name and
// ELO checks below run for it as for a signup.
export const LEAGUE_SIGNUP_PATH = '/api/league-signup';
const TEAM_ROUTE = /^\/api\/league-signup\/teams\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const ROUTE = LEAGUE_SIGNUP_PATH;
const MAX_TEXT = 2000;
const MAX_NAME = 100;
/** Messages core's NhostDb throws; they can name tables and constraints. */
const DB_ERROR = /Graph ql error|^Db Error|^Changes not made/;
const UNKNOWN_OUTCOME =
  'Something went wrong, and your team may already be signed up. Check with a League admin in Discord before submitting again.';
const DISCORD_ID = /^\d{17,20}$/;
/** The unique constraint on players.overstat_id (named for the old column). */
const OVERSTAT_TAKEN = /players_overstat_link_key/;

interface SignupBody {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: [SheetsPlayer, SheetsPlayer, SheetsPlayer];
  application?: SignupApplicationInput;
}

export async function handleLeagueSignup(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') {
    return openSignup(env);
  }
  if (request.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  let caller: DiscordUserRef;
  let body: SignupBody;
  let application: PreparedLeagueApplication | undefined;
  try {
    body = parseBody(raw);
    caller = await signedInDiscordUser(request, env);
    // Checks the form version first (409 "reload"), then the answers (400).
    // Undefined when the season has no form.
    application = await leagueApplicationService(env).prepareSignupApplication(body.application);
    await fillNames(body.players, env);
    await fillElo(body.players, env);
  } catch (err) {
    return await withSuccessFalse(applicationErrorResponse(ROUTE, err));
  }

  try {
    const result = await leagueService(env).signup(
      body.teamName,
      body.daysUnableToPlay || 'Open schedule',
      body.compExperience,
      ...body.players,
      body.additionalComments,
      caller,
      application,
    );
    return jsonResponse({ success: true, teamId: result?.teamId ?? null, timing: result?.timing ?? null });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(ROUTE, err, { success: false });
    }
    // Core's league rules throw plain Errors with messages written for the
    // user (as the bot shows them in Discord): not one of the players, bad
    // overstat link, a link that doesn't match the stored one, no open season.
    console.error(`${ROUTE} failed:`, err);
    if (err instanceof Error && OVERSTAT_TAKEN.test(err.message)) {
      // Core saves the players (and their links) in one mutation before the
      // team, so nothing was signed up and the captain can fix the link.
      return jsonResponse({ success: false, error: await overstatTakenMessage(body.players, env) }, 422);
    }
    if (!isLeagueRuleError(err)) {
      // Core may have saved the team before failing, so don't invite a retry.
      return jsonResponse({ success: false, error: UNKNOWN_OUTCOME }, 502);
    }
    return jsonResponse({ success: false, error: err.message }, 422);
  }
}

export function handleLeagueSignupTeamRoute(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> | Response | null {
  const team = url.pathname.match(TEAM_ROUTE);
  if (!team) {
    return null;
  }
  const teamId = team[1]!.toLowerCase();
  if (request.method === 'GET') return getTeamSignup(request, teamId, env);
  if (request.method === 'PUT') return editTeamSignup(request, teamId, env);
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

/** What the edit page needs; overstat links, names and Discord IDs only for the team's own players. */
interface TeamSignupResponse {
  teamId: string;
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: {
    /** Null when the player has left the League Discord. */
    member: LeagueMember | null;
    discordId: string;
    name: string;
    rank: string;
    vesaDivision: string;
    previousTeamName: string;
    overstatLink: string;
    platform: string;
  }[];
  form: NonNullable<TeamSignupView['application']>['form'] | null;
  answers: Record<string, string | string[]>;
  updatedAt: string | null;
  editable: boolean;
}

async function getTeamSignup(request: Request, teamId: string, env: Env): Promise<Response> {
  try {
    const caller = await signedInDiscordUser(request, env);
    const team = await leagueService(env).getTeamSignup(caller, teamId);
    const members = await Promise.all(team.players.map((player) => leagueMember(player.discordId, env)));
    const body: TeamSignupResponse = {
      teamId: team.teamId,
      teamName: team.teamName,
      compExperience: team.teamCompKnowledge,
      daysUnableToPlay: team.teamNoDays,
      additionalComments: team.additionalComments,
      players: team.players.map((player, i) => ({
        member: members[i] ?? null,
        discordId: player.discordId,
        name: player.name,
        rank: PlayerRank[player.rank],
        vesaDivision: VesaDivision[player.previous_season_vesa_division],
        previousTeamName: player.previous_season_team_name ?? '',
        overstatLink: player.overstatLink ?? '',
        platform: Platform[player.platform],
      })),
      form: team.application?.form ?? null,
      answers: team.application?.answers ?? {},
      updatedAt: team.application?.updatedAt ?? null,
      editable: team.editable,
    };
    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return applicationErrorResponse(`GET ${ROUTE}/teams`, err);
  }
}

async function editTeamSignup(request: Request, teamId: string, env: Env): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }
  const route = `PUT ${ROUTE}/teams`;
  let caller: DiscordUserRef;
  let body: SignupBody;
  let updatedAt: string;
  let answers: unknown;
  try {
    body = parseBody(raw);
    const value = raw as Record<string, unknown>;
    if (typeof value['updatedAt'] !== 'string' || !value['updatedAt']) {
      throw new HttpError(400, 'updatedAt is required');
    }
    updatedAt = value['updatedAt'];
    answers = value['answers'];
    caller = await signedInDiscordUser(request, env);
    await fillNames(body.players, env);
    await fillElo(body.players, env);
  } catch (err) {
    return await withSuccessFalse(applicationErrorResponse(route, err));
  }

  try {
    const result = await leagueService(env).editSignup(
      teamId,
      {
        teamName: body.teamName,
        teamNoDays: body.daysUnableToPlay || 'Open schedule',
        teamCompKnowledge: body.compExperience,
        players: body.players,
        additionalComments: body.additionalComments,
        ...(answers !== undefined && { answers }),
      },
      caller,
      updatedAt,
    );
    return jsonResponse({ success: true, updatedAt: result.updatedAt });
  } catch (err) {
    if (err instanceof HttpError || err instanceof LeagueApplicationAccessError || err instanceof LeagueApplicationStateError || err instanceof LeagueApplicationValidationError) {
      return await withSuccessFalse(applicationErrorResponse(route, err));
    }
    console.error(`${route} failed:`, err);
    if (err instanceof Error && OVERSTAT_TAKEN.test(err.message)) {
      return jsonResponse({ success: false, error: await overstatTakenMessage(body.players, env) }, 422);
    }
    if (!isLeagueRuleError(err)) {
      // The edit is one transaction in Nhost, so a failure saved nothing; a
      // sheet failure is reported to admins and doesn't reach here.
      return jsonResponse({ success: false, error: 'Something went wrong saving your changes. Reload and try again, or reach out in Discord if it keeps failing.' }, 502);
    }
    return jsonResponse({ success: false, error: err.message }, 422);
  }
}

/**
 * Core throws plain Errors for both league rules and database failures, so
 * the database ones are told apart by NhostDb's messages. Other error classes
 * (TypeError, ...) are bugs or network failures.
 */
function isLeagueRuleError(err: unknown): err is Error {
  return err instanceof Error && err.name === 'Error' && !DB_ERROR.test(err.message);
}

/**
 * Names the players whose Overstat link is already linked to someone else.
 * Falls back to a general message if the lookup fails or finds nobody.
 */
async function overstatTakenMessage(players: SheetsPlayer[], env: Env): Promise<string> {
  const fallback =
    "One of the Overstat links is already linked to another player. Check each player's link, or ask a League admin in Discord.";
  const ids = players.map((player) => overstatId(player.overstatLink));
  const wanted = ids.filter((id): id is string => id !== null);
  if (wanted.length === 0) {
    return fallback;
  }
  try {
    const data = await hasura<{ players: { discord_id: string; overstat_id: string }[] }>(
      `query OverstatOwners($ids: [String!]!) {
        players(where: { overstat_id: { _in: $ids } }) {
          discord_id
          overstat_id
        }
      }`,
      { ids: wanted },
      env,
    );
    const taken = players
      .map((player, i) => ({ number: i + 1, player, id: ids[i] }))
      .filter(({ player, id }) =>
        data.players.some((owner) => owner.overstat_id === id && owner.discord_id !== player.discordId),
      );
    if (taken.length === 0) {
      return fallback;
    }
    const who = taken.map(({ number, player }) => `${player.name || `Player ${number}`}'s`).join(' and ');
    return `${who} Overstat link is already linked to another player. Check the link, or ask a League admin in Discord if it really is theirs.`;
  } catch (lookupErr) {
    console.error(`${ROUTE} overstat owner lookup failed:`, lookupErr);
    return fallback;
  }
}

/** The player ID in an overstat.gg/player/<id> link, as core reads it. */
function overstatId(link: string | undefined): string | null {
  if (!link) {
    return null;
  }
  try {
    const url = new URL(link.trim());
    const [kind, rest] = url.pathname.slice(1).split('/');
    if (url.hostname !== 'overstat.gg' || kind !== 'player') {
      return null;
    }
    return /[0-9]+/.exec(rest ?? '')?.[0] ?? null;
  } catch {
    return null;
  }
}

async function openSignup(env: Env): Promise<Response> {
  try {
    if (!leagueSignupsEnabled(env)) {
      return jsonResponse({ open: false });
    }
    if (!env.GOOGLE_SERVICE_ACCOUNT_KEY) {
      // POST needs it, so don't offer a form that can't be submitted.
      throw new HttpError(503, 'League signup is not configured on this environment');
    }
    // seasonId keys the browser's saved draft: unlike signupEndDate, admins
    // can't change it.
    const [signup, seasonId] = await Promise.all([
      leagueApplicationService(env).getOpenSignup(),
      activeSeasonId(env),
    ]);
    return jsonResponse(signup ? { open: true, seasonId, ...signup } : { open: false });
  } catch (err) {
    return errorResponse(`GET ${ROUTE}`, err);
  }
}

/**
 * Each player's name from the League Discord, which also checks they're in it.
 * The browser's name is never used: core saves it as the player's display name.
 */
async function fillNames(players: SheetsPlayer[], env: Env): Promise<void> {
  const names = await Promise.all(players.map((player) => leagueMemberName(player.discordId, env)));
  names.forEach((name, i) => {
    if (name === null) {
      throw new HttpError(400, `Player ${i + 1} isn't in the League Discord`);
    }
    players[i]!.name = name;
  });
}

/** Each player's ELO from their players row, if they have one. */
async function fillElo(players: SheetsPlayer[], env: Env): Promise<void> {
  const data = await hasura<{ players: { discord_id: string; elo: number | null }[] }>(
    `query SignupElo($discordIds: [String!]!) {
      players(where: { discord_id: { _in: $discordIds } }) {
        discord_id
        elo
      }
    }`,
    { discordIds: players.map((p) => p.discordId) },
    env,
  );
  const elo = new Map(data.players.map((p) => [p.discord_id, p.elo]));
  for (const player of players) {
    player.elo = elo.get(player.discordId) ?? undefined;
  }
}

/** Every error body from this route carries success: false, as before. */
async function withSuccessFalse(response: Response): Promise<Response> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return jsonResponse({ ...body, success: false }, response.status);
}

function parseBody(raw: unknown): SignupBody {
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value !== 'object') {
    throw new HttpError(400, 'Expected a JSON object');
  }
  const players = value['players'];
  if (!Array.isArray(players) || players.length !== 3) {
    throw new HttpError(400, 'A team needs exactly three players');
  }
  const application = value['application'] as Record<string, unknown> | undefined;
  if (
    application !== undefined &&
    (typeof application !== 'object' ||
      typeof application?.['formId'] !== 'string' ||
      typeof application?.['formUpdatedAt'] !== 'string')
  ) {
    throw new HttpError(400, 'application must be { formId, formUpdatedAt, answers }');
  }
  const parsed = players.map((p, i) => parsePlayer(p, i + 1)) as [SheetsPlayer, SheetsPlayer, SheetsPlayer];
  if (new Set(parsed.map((player) => player.discordId)).size !== parsed.length) {
    throw new HttpError(400, 'A team needs three different players');
  }
  return {
    teamName: text(value, 'teamName', MAX_NAME, true),
    compExperience: text(value, 'compExperience', MAX_TEXT, true),
    daysUnableToPlay: text(value, 'daysUnableToPlay', MAX_TEXT, false),
    additionalComments: text(value, 'additionalComments', MAX_TEXT, false),
    players: parsed,
    ...(application && {
      application: {
        formId: application['formId'] as string,
        formUpdatedAt: application['formUpdatedAt'] as string,
        answers: application['answers'],
      },
    }),
  };
}

function parsePlayer(raw: unknown, number: number): SheetsPlayer {
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value !== 'object') {
    throw new HttpError(400, `Player ${number} is missing`);
  }
  const discordId = text(value, 'discordId', 20, true);
  if (!DISCORD_ID.test(discordId)) {
    throw new HttpError(400, `Player ${number} needs to be picked from the League Discord`);
  }
  const overstatLink = text(value, 'overstatLink', 300, false);
  const previousTeamName = text(value, 'previousTeamName', MAX_NAME, false);
  return {
    // Filled from the League Discord by fillNames.
    name: '',
    discordId,
    ...(overstatLink && { overstatLink }),
    elo: undefined,
    rank: enumValue(PlayerRank, value['rank'], `Player ${number}'s rank`),
    previous_season_vesa_division: enumValue(VesaDivision, value['vesaDivision'], `Player ${number}'s division`),
    ...(previousTeamName && { previous_season_team_name: previousTeamName }),
    platform: enumValue(Platform, value['platform'], `Player ${number}'s platform`),
  };
}

function text(value: Record<string, unknown>, key: string, max: number, required: boolean): string {
  const raw = value[key];
  if (raw === undefined || raw === null) {
    if (required) throw new HttpError(400, `${key} is required`);
    return '';
  }
  if (typeof raw !== 'string') {
    throw new HttpError(400, `${key} must be text`);
  }
  const trimmed = raw.trim();
  if (required && !trimmed) {
    throw new HttpError(400, `${key} is required`);
  }
  if (trimmed.length > max) {
    throw new HttpError(400, `${key} is too long (max ${max} characters)`);
  }
  return trimmed;
}

/**
 * A numeric enum's value from its key name, e.g. "LowDiamond" -> PlayerRank.LowDiamond.
 * Only the enum's own names count (not inherited ones like "toString"), and
 * only names that map to a number (not the reverse-mapped "0" -> "Name" keys).
 */
function enumValue<E extends Record<string, string | number>>(enumObject: E, raw: unknown, what: string): E[keyof E] {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(enumObject, raw)) {
    const value = enumObject[raw as keyof E];
    if (typeof value === 'number') return value;
  }
  throw new HttpError(400, `${what} isn't one of the options`);
}
