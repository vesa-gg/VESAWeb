import {
  PlayersOnOtherTeamsError,
  REVIEW_BOARD_SUBSCRIPTION,
  toReviewBoardRows,
  type Actor,
  type ApplicationForReview,
  type ApplicationReviewStatus,
  type LeagueApplicationForm,
  type LeagueApplicationSeason,
  type OpenedApplication,
  type PlayerOnOtherTeam,
  type ReviewBoardRow,
  type ReviewLogEntry,
  type SignupHistoryEntry,
} from '@vesa-gg/core/web';
import { HttpError } from './auth';
import { activeSeasonId, leagueApplicationService } from './core-services';
import type { Env } from './env';
import { UUID, UUID_PATTERN, jsonResponse, matchPrefix, readJson, respond } from './http';
import { applicationErrorResponse } from './league-application';
import { liveRoute, type LiveServiceMessage, type LiveSubscription } from './live-relay';
import { actorFor } from './me';

// League application review (/admin/applications), through core's
// LeagueApplicationService (docs/specs/application-review.md in core). Every
// route needs league_application_reviewer, except the history, which League
// admins (manage_signups_league) can read too; core checks it.
//
//   GET    /api/admin/league/applications?season={id}       ReviewListResponse (season defaults
//                                                           to the open one, else the newest)
//   GET    /api/admin/league/applications/teams/{teamId}    ReviewDetailResponse
//   PUT    /api/admin/league/applications/teams/{teamId}/review
//            { reviewStatus, vesaAffinityScore, reviewNotes, revisitAfterPlacements,
//              loaded: { updatedAt, reviewedAt, revisitAfterPlacements },
//              confirmPlayersOnOtherTeams? }  -> the application as reviewed
//            409 { error } if the team or another reviewer saved since it was loaded;
//            409 { error, playersOnOtherTeams } when taking back a rejection puts a
//            player on two teams: send it again with confirmPlayersOnOtherTeams
//   PUT    /api/admin/league/applications/teams/{teamId}/revisit   { revisit } -> { teamId, revisitAfterPlacements }
//   GET    /api/admin/league/applications/teams/{teamId}/history   ReviewHistoryResponse
//   GET    /api/admin/league/applications/teams/{teamId}/comments  LeagueApplicationComment[]
//   POST   /api/admin/league/applications/teams/{teamId}/comments  { body } -> 201 comment
//   GET    /api/admin/league/applications/comments?season={id}      LeagueApplicationComment[]: the whole
//                                                           season's, without deleted ones
//   DELETE /api/admin/league/applications/comments/{commentId}     -> the comment, deleted (own comments only)
//   GET    /api/admin/league/applications/live?season={id}  WebSocket: the live review list
//
// All take `Authorization: Bearer <Nhost access token>`, except the WebSocket,
// which browsers can't add headers to: its first message must be
// { "type": "auth", "token": "<Nhost access token>" }.
export const LEAGUE_APPLICATION_REVIEW_PATH = '/api/admin/league/applications';

const ROUTE = LEAGUE_APPLICATION_REVIEW_PATH;
const TEAM_ROUTE = new RegExp(`^${ROUTE}/teams/(${UUID})(?:/(review|revisit|history|comments))?$`, 'i');
const COMMENT_ROUTE = new RegExp(`^${ROUTE}/comments/(${UUID})$`, 'i');

export interface ReviewListResponse {
  seasons: LeagueApplicationSeason[];
  /** The season shown; null when no season takes applications. */
  seasonId: string | null;
  applications: ApplicationForReview[];
  /** The forms those applications answered, by id. */
  forms: Record<string, LeagueApplicationForm>;
}

export interface ReviewDetailResponse {
  application: OpenedApplication;
  form: LeagueApplicationForm;
}

export interface ReviewHistoryResponse {
  /** Every change to the signup, oldest first. */
  signupHistory: SignupHistoryEntry[];
  /** Every review and placements flag change, oldest first. */
  reviewLog: ReviewLogEntry[];
}

/** 409 when a reviewer has to confirm players who'd be on two teams. */
export interface ConfirmPlayersResponse {
  error: string;
  playersOnOtherTeams: PlayerOnOtherTeam[];
}

/** Messages the live WebSocket sends. */
export type ReviewLiveMessage = { type: 'board'; rows: ReviewBoardRow[] } | LiveServiceMessage;

interface Result {
  body: unknown;
  status?: number;
}

export function handleLeagueApplicationReviewRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, ROUTE)) {
    return null;
  }
  const method = request.method;
  if (url.pathname === `${ROUTE}/live`) {
    return method === 'GET' ? live(request, url, env, ctx) : methodNotAllowed();
  }
  const handler = routeFor(method, url);
  if (typeof handler !== 'function') {
    return handler;
  }
  return respond(
    async () => handler(request, await actorFor(request, url, env, ctx), env),
    (err) => reviewErrorResponse(url.pathname, err),
  );
}

type Handler = (request: Request, actor: Actor, env: Env) => Promise<Result>;

/** The handler for a route, or the response when there's none. */
function routeFor(method: string, url: URL): Handler | Response {
  if (url.pathname === ROUTE) {
    return method === 'GET' ? (_, actor, env) => list(actor, url.searchParams.get('season'), env) : methodNotAllowed();
  }
  if (url.pathname === `${ROUTE}/comments`) {
    return method === 'GET' ? (_, actor, env) => seasonComments(actor, url.searchParams.get('season'), env) : methodNotAllowed();
  }
  const comment = url.pathname.match(COMMENT_ROUTE);
  if (comment) {
    const commentId = comment[1].toLowerCase();
    return method === 'DELETE'
      ? async (_, actor, env) => ({ body: await leagueApplicationService(env).deleteComment(actor, commentId) })
      : methodNotAllowed();
  }
  const team = url.pathname.match(TEAM_ROUTE);
  if (!team) {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  const teamId = team[1].toLowerCase();
  switch (`${method} ${team[2]?.toLowerCase() ?? ''}`) {
    case 'GET ':
      return (_, actor, env) => detail(actor, teamId, env);
    case 'PUT review':
      return (request, actor, env) => review(request, actor, teamId, env);
    case 'PUT revisit':
      return (request, actor, env) => revisit(request, actor, teamId, env);
    case 'GET history':
      return (_, actor, env) => history(actor, teamId, env);
    case 'GET comments':
      return async (_, actor, env) => ({ body: await leagueApplicationService(env).listComments(actor, teamId) });
    case 'POST comments':
      return (request, actor, env) => comments(request, actor, teamId, env);
    default:
      return methodNotAllowed();
  }
}

function methodNotAllowed(): Response {
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

function reviewErrorResponse(route: string, err: unknown): Response {
  if (err instanceof PlayersOnOtherTeamsError) {
    return jsonResponse({ error: err.message, playersOnOtherTeams: err.players } satisfies ConfirmPlayersResponse, 409);
  }
  return applicationErrorResponse(route, err);
}

async function list(actor: Actor, requested: string | null, env: Env): Promise<Result> {
  const service = leagueApplicationService(env);
  const seasons = await service.listReviewSeasons(actor);
  let seasonId: string | null;
  if (requested) {
    if (!seasons.some((s) => s.id === requested)) {
      throw new HttpError(404, 'That season takes no applications');
    }
    seasonId = requested;
  } else {
    const open = await activeSeasonId(env);
    seasonId = seasons.find((s) => s.id === open)?.id ?? seasons[0]?.id ?? null;
  }
  const applications = seasonId ? await service.listApplicationsForReview(actor, seasonId) : [];
  // One form for most seasons, a few if it changed.
  const formIds = [...new Set(applications.map((a) => a.formId))];
  const forms: Record<string, LeagueApplicationForm> = Object.fromEntries(
    await Promise.all(formIds.map(async (formId) => [formId, await service.getForm(actor, formId)] as const)),
  );
  return { body: { seasons, seasonId, applications, forms } satisfies ReviewListResponse };
}

async function seasonComments(actor: Actor, seasonId: string | null, env: Env): Promise<Result> {
  if (!seasonId || !UUID_PATTERN.test(seasonId)) {
    throw new HttpError(400, 'Pick a season');
  }
  return { body: await leagueApplicationService(env).listSeasonComments(actor, seasonId) };
}

async function detail(actor: Actor, teamId: string, env: Env): Promise<Result> {
  const service = leagueApplicationService(env);
  const application = await service.getApplicationForReview(actor, teamId);
  const form = await service.getForm(actor, application.formId);
  return { body: { application, form } satisfies ReviewDetailResponse };
}

async function history(actor: Actor, teamId: string, env: Env): Promise<Result> {
  const service = leagueApplicationService(env);
  const [signupHistory, reviewLog] = await Promise.all([
    service.getSignupHistory(actor, teamId),
    service.getReviewLog(actor, teamId),
  ]);
  return { body: { signupHistory, reviewLog } satisfies ReviewHistoryResponse };
}

async function review(request: Request, actor: Actor, teamId: string, env: Env): Promise<Result> {
  const body = await readJson(request);
  const { reviewStatus, vesaAffinityScore: score, reviewNotes: notes, revisitAfterPlacements } = body;
  const loaded = body['loaded'] as Record<string, unknown> | null | undefined;
  if (
    typeof loaded?.['updatedAt'] !== 'string' ||
    !(typeof loaded['reviewedAt'] === 'string' || loaded['reviewedAt'] === null) ||
    typeof loaded['revisitAfterPlacements'] !== 'boolean'
  ) {
    throw new HttpError(400, 'loaded (updatedAt, reviewedAt and revisitAfterPlacements as loaded) is required');
  }
  // Core checks the status is one it knows and the score is in range.
  if (typeof reviewStatus !== 'string') {
    throw new HttpError(400, 'reviewStatus is required');
  }
  if (!(score === null || typeof score === 'number')) {
    throw new HttpError(400, 'vesaAffinityScore must be a number or null');
  }
  if (!(notes === null || typeof notes === 'string')) {
    throw new HttpError(400, 'reviewNotes must be text or null');
  }
  if (typeof revisitAfterPlacements !== 'boolean') {
    throw new HttpError(400, 'revisitAfterPlacements must be true or false');
  }
  const reviewed = await leagueApplicationService(env).reviewApplication(
    actor,
    teamId,
    {
      reviewStatus: reviewStatus as ApplicationReviewStatus,
      vesaAffinityScore: score,
      reviewNotes: notes,
      revisitAfterPlacements,
    },
    {
      updatedAt: loaded['updatedAt'],
      reviewedAt: loaded['reviewedAt'],
      revisitAfterPlacements: loaded['revisitAfterPlacements'],
    },
    { confirmPlayersOnOtherTeams: body['confirmPlayersOnOtherTeams'] === true },
  );
  return { body: reviewed };
}

async function revisit(request: Request, actor: Actor, teamId: string, env: Env): Promise<Result> {
  const { revisit } = await readJson(request);
  if (typeof revisit !== 'boolean') {
    throw new HttpError(400, 'revisit must be true or false');
  }
  return { body: await leagueApplicationService(env).setRevisitAfterPlacements(actor, teamId, revisit) };
}

async function comments(request: Request, actor: Actor, teamId: string, env: Env): Promise<Result> {
  const { body } = await readJson(request);
  if (typeof body !== 'string') {
    throw new HttpError(400, 'body is required');
  }
  return { body: await leagueApplicationService(env).addComment(actor, teamId, body), status: 201 };
}

/** The live review list: core's one subscription, for the season asked for. */
function live(request: Request, url: URL, env: Env, ctx: ExecutionContext): Response {
  const seasonId = url.searchParams.get('season') ?? '';
  return liveRoute(request, url, env, ctx, {
    permission: 'league_application_reviewer',
    forbidden: 'Only league application reviewers can do this',
    subscriptions: UUID_PATTERN.test(seasonId) ? [reviewBoardSubscription(seasonId)] : null,
    badRequest: 'season must be a season id',
  });
}

export function reviewBoardSubscription(seasonId: string): LiveSubscription {
  return {
    id: 'board',
    query: REVIEW_BOARD_SUBSCRIPTION,
    variables: { seasonId },
    toMessage: (data): ReviewLiveMessage => ({ type: 'board', rows: toReviewBoardRows(data) }),
  };
}
