import {
  Platform,
  PlayerRank,
  PlayersOnOtherTeamsError,
  VesaDivision,
  toTeamPlayersOnOtherTeams,
  type DiscordUserRef,
  type PlayerOnOtherTeamView,
  type PreparedLeagueApplication,
  type SheetsPlayer,
  type SignupApplicationInput,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { HttpError, hasura, signedInDiscordUser } from './auth';
import { activeSeasonId, leagueApplicationService, leagueService, leagueSignupsEnabled } from './core-services';
import { errorResponse, jsonResponse } from './http';
import { applicationErrorResponse } from './league-application';
import { leagueMemberName } from './league-members';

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
//     application: { formId, formUpdatedAt, answers },
//     confirmPlayersOnOtherTeams? }
//   409 { success: false, error, playersOnOtherTeams } when a player is already
//   on another active team: send it again with confirmPlayersOnOtherTeams: true
//
// Signs a team up through core's LeagueService, as the bot's /league-signup
// does, but writing Nhost first and mirroring to the active season's signup
// sheet (see core-services.ts). Core checks that the signed-in caller is one
// of the three players, resolves overstat links, and validates the
// application against the season's form. Every player must be in the League
// Discord, and their names come from Discord, not the browser; ELO is read
// from Nhost.
export const LEAGUE_SIGNUP_PATH = '/api/league-signup';

const ROUTE = LEAGUE_SIGNUP_PATH;
export const MAX_TEXT = 2000;
export const MAX_NAME = 100;
/** Messages core's NhostDb throws; they can name tables and constraints. */
const DB_ERROR = /Graph ql error|^Db Error|^Changes not made/;
const UNKNOWN_OUTCOME =
  'Something went wrong, and your team may already be signed up. Check with a League admin in Discord before submitting again.';
const DISCORD_ID = /^\d{17,20}$/;
/** The unique constraint on players.overstat_id (named for the old column). */
export const OVERSTAT_TAKEN = /players_overstat_link_key/;

interface SignupBody {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: [SheetsPlayer, SheetsPlayer, SheetsPlayer];
  application?: SignupApplicationInput;
  confirmPlayersOnOtherTeams: boolean;
}

export async function handleLeagueSignup(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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
    const result = await leagueService(env, ctx).signup(
      body.teamName,
      body.daysUnableToPlay || 'Open schedule',
      body.compExperience,
      ...body.players,
      body.additionalComments,
      caller,
      application,
      { confirmPlayersOnOtherTeams: body.confirmPlayersOnOtherTeams },
    );
    return jsonResponse({ success: true, teamId: result?.teamId ?? null, timing: result?.timing ?? null });
  } catch (err) {
    if (err instanceof PlayersOnOtherTeamsError) {
      return jsonResponse({ success: false, ...confirmPlayers(err) }, 409);
    }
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

/**
 * What a team is told, with a 409, when saving would leave its players on
 * another active team too. Teams don't see that team's review status.
 */
export function confirmPlayers(err: PlayersOnOtherTeamsError): {
  error: string;
  playersOnOtherTeams: PlayerOnOtherTeamView[];
} {
  return { error: err.message, playersOnOtherTeams: toTeamPlayersOnOtherTeams(err.players) };
}

/**
 * Core throws plain Errors for both league rules and database failures, so
 * the database ones are told apart by NhostDb's messages. Other error classes
 * (TypeError, ...) are bugs or network failures.
 */
export function isLeagueRuleError(err: unknown): err is Error {
  return err instanceof Error && err.name === 'Error' && !DB_ERROR.test(err.message);
}

/**
 * Names the players whose Overstat link is already linked to someone else.
 * Falls back to a general message if the lookup fails or finds nobody.
 */
export async function overstatTakenMessage(players: SheetsPlayer[], env: Env): Promise<string> {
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
 * Each player's name from the League Discord. The browser's name is never
 * used: core saves it as the player's display name. A player who isn't in the
 * Discord is refused, unless `onRoster` has them: a player already on the team
 * being edited keeps their saved name, so one leaving the Discord doesn't stop
 * the team changing anything else (or replacing them). The rule is core's
 * ADR 0006 (docs/adr/0006-only-new-players-must-be-in-the-league-discord.md).
 */
export async function fillNames(
  players: SheetsPlayer[],
  env: Env,
  onRoster: ReadonlyMap<string, string> = new Map(),
): Promise<void> {
  const names = await Promise.all(players.map((player) => leagueMemberName(player.discordId, env)));
  names.forEach((name, i) => {
    const savedName = onRoster.get(players[i]!.discordId);
    if (name === null && savedName === undefined) {
      throw new HttpError(400, `Player ${i + 1} isn't in the League Discord`);
    }
    players[i]!.name = name ?? savedName!;
  });
}

/** Each player's ELO from their players row, if they have one. */
export async function fillElo(players: SheetsPlayer[], env: Env): Promise<void> {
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
    confirmPlayersOnOtherTeams: value['confirmPlayersOnOtherTeams'] === true,
  };
}

export function parsePlayer(raw: unknown, number: number): SheetsPlayer {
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

export function text(value: Record<string, unknown>, key: string, max: number, required: boolean): string {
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
