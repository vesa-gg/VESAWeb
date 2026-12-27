import {
  Platform,
  PlayerRank,
  PlayersOnOtherTeamsError,
  VesaDivision,
  changedSignupFields,
  signupSnapshot,
  type PlayerOnOtherTeam,
  type PlayerOnOtherTeamView,
  type SheetsPlayer,
  type SignupEditProposal,
  type SignupEditRequest,
  type SignupEditRequestForReview,
  type SignupEditRequestStatus,
  type SignupSnapshot,
  type StoredTeamSignup,
  type TeamSignupView,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { HttpError, signedInDiscordUser } from './auth';
import { leagueService } from './core-services';
import { leagueMemberName } from './league-members';
import { errorResponse, jsonResponse } from './http';
import { applicationErrorResponse } from './league-application';
import {
  MAX_NAME,
  MAX_TEXT,
  OVERSTAT_TAKEN,
  confirmPlayers,
  fillElo,
  fillNames,
  isLeagueRuleError,
  overstatTakenMessage,
  parsePlayer,
  text,
} from './league-signup';
import { actorFor } from './me';

// Changing a team's signup after it's submitted, through core's LeagueService
// (docs/features/signup-change-requests.md in core). Any of the team's three
// players can change it: saved straight away until the season's priority
// deadline, a request a League admin approves after it.
//
//   GET    /api/league-signup/teams/{teamId}          -> TeamSignupResponse
//   PUT    /api/league-signup/teams/{teamId}          { teamName, compExperience, daysUnableToPlay,
//                                                       additionalComments, players: [...] x3,
//                                                       answers, updatedAt, confirmPlayersOnOtherTeams? }
//                                                     -> { status: "saved", updatedAt } | { status: "requested", requestId }
//                                                        409 { error, playersOnOtherTeams } when a player is already
//                                                        on another active team: send it again, confirmed
//   DELETE /api/league-signup/teams/{teamId}/request  -> 204, withdraws the team's open request
//
//   GET    /api/admin/league/signup-requests?seasonId=&status=   -> AdminSignupRequest[] (manage_signups_league)
//   POST   /api/admin/league/signup-requests/{id}/approve  { note? } -> { updatedAt }
//   POST   /api/admin/league/signup-requests/{id}/deny     { note? } -> 204
//
// All need `Authorization: Bearer <Nhost access token>`. Players are sent as
// the signup sends them; their names come from the League Discord and their
// ELO from Nhost, as on signup.
export const SIGNUP_EDIT_PATH = '/api/league-signup/teams';
export const SIGNUP_REQUESTS_PATH = '/api/admin/league/signup-requests';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const TEAM_ROUTE = new RegExp(`^${SIGNUP_EDIT_PATH}/(${UUID})(/request)?$`, 'i');
const DECIDE_ROUTE = new RegExp(`^${SIGNUP_REQUESTS_PATH}/(${UUID})/(approve|deny)$`, 'i');
const STATUSES: SignupEditRequestStatus[] = ['pending', 'approved', 'denied', 'withdrawn', 'replaced'];
const MAX_NOTE = 1000;

/** A player as the signup page sends and shows them (enum values as their names). */
export interface SignupPlayerWire {
  discordId: string;
  name: string;
  rank: string;
  vesaDivision: string;
  previousTeamName: string;
  overstatLink: string;
  platform: string;
}

/** A whole signup as the signup page shows it. */
export interface SignupWire {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: SignupPlayerWire[];
  answers: Record<string, string | string[]>;
}

/** A change request as its team sees it. */
export interface TeamSignupRequestWire {
  id: string;
  requestedBy: { discordId: string; name: string | null };
  requestedAt: string;
  status: SignupEditRequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  proposed: SignupWire;
}

export interface TeamSignupResponse {
  teamId: string;
  seasonId: string;
  status: string;
  signupPrioEndDate: string;
  startDate: string;
  signup: SignupWire;
  application: TeamSignupView['application'] extends infer A
    ? A extends { form: infer F; updatedAt: string; reviewStatus: string }
      ? { form: F; updatedAt: string; reviewStatus: string } | null
      : null
    : null;
  editMode: TeamSignupView['editMode'];
  closedReason: string | null;
  editResetsReview: boolean;
  pendingRequest: TeamSignupRequestWire | null;
  pastRequests: TeamSignupRequestWire[];
  /** Discord IDs of the team's players, or its open request's, who aren't in the League Discord. */
  notInLeagueDiscord: string[];
  /** Players on the team who are on another active team too. */
  playersOnOtherTeams: PlayerOnOtherTeamView[];
}

/** A request as League admins see it: the signup before, as asked, and now. */
export interface AdminSignupRequest {
  id: string;
  teamId: string;
  teamName: string;
  requestedBy: { discordId: string; name: string | null };
  requestedAt: string;
  status: SignupEditRequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Pending, but the signup changed since it was made: it can only be denied. */
  stale: boolean;
  /** Fields the request changes, from `previous` to `proposed`. */
  changedFields: string[];
  previous: SignupSnapshot;
  proposed: SignupSnapshot;
  /** Null when the team is gone. */
  current: SignupSnapshot | null;
  /** Question labels by key, from the team's form, to name `answers.<key>` fields. */
  questionLabels: Record<string, string>;
  /**
   * Discord IDs of players a pending request adds who aren't in the League
   * Discord now. Approving still works; the admin decides.
   */
  newPlayersNotInLeagueDiscord: string[];
  /** The team's own review status now; null without an application. */
  reviewStatus: string | null;
  /** A pending request's players who are on another active team now. */
  playersOnOtherTeams: PlayerOnOtherTeam[];
}

export function handleSignupEditRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  const team = url.pathname.match(TEAM_ROUTE);
  if (team) {
    const teamId = team[1]!.toLowerCase();
    if (team[2]) {
      return request.method === 'DELETE' ? withdraw(request, teamId, env, ctx) : methodNotAllowed();
    }
    if (request.method === 'GET') return getTeam(request, teamId, env, ctx);
    if (request.method === 'PUT') return editTeam(request, teamId, env, ctx);
    return methodNotAllowed();
  }
  if (url.pathname === SIGNUP_REQUESTS_PATH) {
    return request.method === 'GET' ? listRequests(request, url, env, ctx) : methodNotAllowed();
  }
  const decide = url.pathname.match(DECIDE_ROUTE);
  if (decide) {
    return request.method === 'POST'
      ? decideRequest(request, url, decide[1]!.toLowerCase(), decide[2]!.toLowerCase() as 'approve' | 'deny', env, ctx)
      : methodNotAllowed();
  }
  if (url.pathname.startsWith(`${SIGNUP_EDIT_PATH}/`) || url.pathname.startsWith(`${SIGNUP_REQUESTS_PATH}/`)) {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  return null;
}

function methodNotAllowed(): Response {
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

async function getTeam(request: Request, teamId: string, env: Env, ctx: ExecutionContext): Promise<Response> {
  try {
    const caller = await signedInDiscordUser(request, env);
    const view = await leagueService(env, ctx).getTeamSignup(caller, teamId);
    return new Response(JSON.stringify(teamResponse(view, await notInLeagueDiscord(view, env))), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return editErrorResponse(`GET ${SIGNUP_EDIT_PATH}`, err);
  }
}

async function editTeam(request: Request, teamId: string, env: Env, ctx: ExecutionContext): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }
  let players: [SheetsPlayer, SheetsPlayer, SheetsPlayer] | null = null;
  try {
    const body = parseEdit(raw);
    players = body.players;
    const caller = await signedInDiscordUser(request, env);
    const service = leagueService(env, ctx);
    // Players already on the team needn't still be in the League Discord.
    const saved = await service.getTeamSignup(caller, teamId);
    await fillNames(body.players, env, new Map(saved.players.map((p) => [p.discordId, p.name])));
    await fillElo(body.players, env);
    const outcome = await service.editSignup(
      teamId,
      {
        teamName: body.teamName,
        teamNoDays: body.daysUnableToPlay || 'Open schedule',
        teamCompKnowledge: body.compExperience,
        players: body.players,
        additionalComments: body.additionalComments,
        answers: body.answers,
        confirmPlayersOnOtherTeams: body.confirmPlayersOnOtherTeams,
      },
      caller,
      body.updatedAt,
    );
    return jsonResponse(
      outcome.status === 'saved'
        ? { status: 'saved', updatedAt: outcome.updatedAt }
        : { status: 'requested', requestId: outcome.requestId },
    );
  } catch (err) {
    if (err instanceof PlayersOnOtherTeamsError) {
      return jsonResponse(confirmPlayers(err), 409);
    }
    if (err instanceof Error && OVERSTAT_TAKEN.test(err.message) && players) {
      return jsonResponse({ error: await overstatTakenMessage(players, env) }, 422);
    }
    return editErrorResponse(`PUT ${SIGNUP_EDIT_PATH}`, err);
  }
}

async function withdraw(request: Request, teamId: string, env: Env, ctx: ExecutionContext): Promise<Response> {
  try {
    const caller = await signedInDiscordUser(request, env);
    await leagueService(env, ctx).withdrawSignupEditRequest(caller, teamId);
    return new Response(null, { status: 204 });
  } catch (err) {
    return editErrorResponse(`DELETE ${SIGNUP_EDIT_PATH}`, err);
  }
}

async function listRequests(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const seasonId = url.searchParams.get('seasonId') ?? '';
  if (!new RegExp(`^${UUID}$`, 'i').test(seasonId)) {
    return jsonResponse({ error: 'seasonId is required' }, 400);
  }
  const status = url.searchParams.get('status') ?? 'pending';
  if (status !== 'all' && !STATUSES.includes(status as SignupEditRequestStatus)) {
    return jsonResponse({ error: 'Unknown status' }, 400);
  }
  try {
    const actor = await actorFor(request, url, env, ctx);
    const requests = await leagueService(env, ctx).listSignupEditRequests(
      actor,
      seasonId.toLowerCase(),
      status as SignupEditRequestStatus | 'all',
    );
    // Pending requests' new players must be in the League Discord to be
    // added; flag any who have left, so the admin knows before approving.
    const newPlayers = new Set(
      requests
        .filter((r) => r.status === 'pending')
        .flatMap((r) => newPlayerIds(r)),
    );
    const missing = new Set(await missingFromLeagueDiscord([...newPlayers], env));
    return new Response(JSON.stringify(requests.map((r) => adminRequest(r, missing))), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return editErrorResponse(`GET ${SIGNUP_REQUESTS_PATH}`, err);
  }
}

async function decideRequest(
  request: Request,
  url: URL,
  requestId: string,
  decision: 'approve' | 'deny',
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  let note: string | null = null;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    note = text(body ?? {}, 'note', MAX_NOTE, false) || null;
  } catch (err) {
    return editErrorResponse(`POST ${SIGNUP_REQUESTS_PATH}`, err);
  }
  try {
    const actor = await actorFor(request, url, env, ctx);
    const service = leagueService(env, ctx);
    if (decision === 'approve') {
      const { updatedAt } = await service.approveSignupEditRequest(actor, requestId, note);
      console.log(`Signup request ${requestId} approved by ${actor.id}`);
      return jsonResponse({ updatedAt });
    }
    await service.denySignupEditRequest(actor, requestId, note);
    console.log(`Signup request ${requestId} denied by ${actor.id}`);
    return new Response(null, { status: 204 });
  } catch (err) {
    return editErrorResponse(`POST ${SIGNUP_REQUESTS_PATH}`, err);
  }
}

/**
 * Core's application errors as 400 / 403 / 409, league rules (plain Errors
 * written for players, e.g. "X is already on Y this season") as 422, and
 * anything else through errorResponse.
 */
function editErrorResponse(route: string, err: unknown): Response {
  if (!(err instanceof HttpError) && isLeagueRuleError(err)) {
    console.error(`${route} refused:`, err.message);
    return jsonResponse({ error: err.message }, 422);
  }
  return applicationErrorResponse(route, err);
}

interface EditBody {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: [SheetsPlayer, SheetsPlayer, SheetsPlayer];
  answers: unknown;
  updatedAt: string;
  confirmPlayersOnOtherTeams: boolean;
}

function parseEdit(raw: unknown): EditBody {
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value !== 'object') {
    throw new HttpError(400, 'Expected a JSON object');
  }
  const players = value['players'];
  if (!Array.isArray(players) || players.length !== 3) {
    throw new HttpError(400, 'A team needs exactly three players');
  }
  const parsed = players.map((p, i) => parsePlayer(p, i + 1)) as [SheetsPlayer, SheetsPlayer, SheetsPlayer];
  if (new Set(parsed.map((player) => player.discordId)).size !== parsed.length) {
    throw new HttpError(400, 'A team needs three different players');
  }
  // The application's updatedAt as loaded, passed back exactly: core refuses
  // the change if a teammate saved since.
  const updatedAt = value['updatedAt'];
  if (typeof updatedAt !== 'string' || !updatedAt) {
    throw new HttpError(400, 'updatedAt is required');
  }
  return {
    teamName: text(value, 'teamName', MAX_NAME, true),
    compExperience: text(value, 'compExperience', MAX_TEXT, true),
    daysUnableToPlay: text(value, 'daysUnableToPlay', MAX_TEXT, false),
    additionalComments: text(value, 'additionalComments', MAX_TEXT, false),
    players: parsed,
    answers: value['answers'],
    updatedAt,
    confirmPlayersOnOtherTeams: value['confirmPlayersOnOtherTeams'] === true,
  };
}

/**
 * Discord IDs of the players on the team, or in its open request, who aren't
 * in the League Discord now, so the edit page can say who to replace. Empty
 * if Discord can't be asked: the page still works without it.
 */
async function notInLeagueDiscord(view: TeamSignupView, env: Env): Promise<string[]> {
  const ids = new Set([
    ...view.players.map((player) => player.discordId),
    ...(view.pendingEditRequest?.proposed.players.map((player) => player.discordId) ?? []),
  ]);
  return missingFromLeagueDiscord([...ids], env);
}

/** Of these Discord IDs, the ones not in the League Discord; empty if Discord can't be asked. */
async function missingFromLeagueDiscord(discordIds: string[], env: Env): Promise<string[]> {
  try {
    const names = await Promise.all(discordIds.map((id) => leagueMemberName(id, env)));
    return discordIds.filter((_, i) => names[i] === null);
  } catch (err) {
    console.error('League Discord check failed:', err);
    return [];
  }
}

function teamResponse(view: TeamSignupView, notInDiscord: string[]): TeamSignupResponse {
  return {
    teamId: view.teamId,
    seasonId: view.seasonId,
    status: view.status,
    signupPrioEndDate: view.signupPrioEndDate,
    startDate: view.startDate,
    signup: signupWire({ ...view, answers: view.application?.answers ?? {} }),
    application: view.application
      ? {
          form: view.application.form,
          updatedAt: view.application.updatedAt,
          reviewStatus: view.application.reviewStatus,
        }
      : null,
    editMode: view.editMode,
    closedReason: view.closedReason ?? null,
    editResetsReview: view.editResetsReview,
    pendingRequest: view.pendingEditRequest ? requestWire(view.pendingEditRequest) : null,
    pastRequests: view.pastEditRequests.map(requestWire),
    notInLeagueDiscord: notInDiscord,
    playersOnOtherTeams: view.playersOnOtherTeams,
  };
}

function requestWire(request: SignupEditRequest): TeamSignupRequestWire {
  return {
    id: request.id,
    requestedBy: request.requestedBy,
    requestedAt: request.requestedAt,
    status: request.status,
    decidedBy: request.decidedBy,
    decidedAt: request.decidedAt,
    decisionNote: request.decisionNote,
    proposed: signupWire(request.proposed),
  };
}

/** Players a request adds: in its proposal, not on the team when it was made. */
function newPlayerIds(request: SignupEditRequest): string[] {
  const onTeam = new Set(request.previous.players.map((player) => player.discordId));
  return request.proposed.players.map((player) => player.discordId).filter((id) => !onTeam.has(id));
}

function adminRequest(request: SignupEditRequestForReview, notInDiscord: ReadonlySet<string>): AdminSignupRequest {
  const proposed = signupSnapshot(request.proposed);
  return {
    id: request.id,
    teamId: request.teamId,
    teamName: request.teamName,
    requestedBy: request.requestedBy,
    requestedAt: request.requestedAt,
    status: request.status,
    decidedBy: request.decidedBy,
    decidedAt: request.decidedAt,
    decisionNote: request.decisionNote,
    stale: request.stale,
    changedFields: changedSignupFields(request.previous, proposed),
    previous: request.previous,
    proposed,
    current: request.current ? currentSnapshot(request.current) : null,
    newPlayersNotInLeagueDiscord:
      request.status === 'pending' ? newPlayerIds(request).filter((id) => notInDiscord.has(id)) : [],
    reviewStatus: request.current?.application?.reviewStatus ?? null,
    playersOnOtherTeams: request.playersOnOtherTeams,
    questionLabels: Object.fromEntries(
      (request.current?.application?.form.questions ?? []).map((question) => [question.key, question.label]),
    ),
  };
}

function currentSnapshot(team: StoredTeamSignup): SignupSnapshot {
  return signupSnapshot({ ...team, answers: team.application?.answers ?? {} });
}

function signupWire(signup: Omit<SignupEditProposal, 'answers'> & { answers: SignupEditProposal['answers'] }): SignupWire {
  return {
    teamName: signup.teamName,
    compExperience: signup.teamCompKnowledge,
    daysUnableToPlay: signup.teamNoDays,
    additionalComments: signup.additionalComments,
    players: signup.players.map(playerWire),
    answers: signup.answers,
  };
}

function playerWire(player: SheetsPlayer): SignupPlayerWire {
  return {
    discordId: player.discordId,
    name: player.name,
    rank: PlayerRank[player.rank],
    vesaDivision: VesaDivision[player.previous_season_vesa_division],
    previousTeamName: player.previous_season_team_name ?? '',
    overstatLink: player.overstatLink ?? '',
    platform: Platform[player.platform],
  };
}
