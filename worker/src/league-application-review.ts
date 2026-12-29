import {
  AuthService,
  NhostDb,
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
import { HttpError, nhostUrl } from './auth';
import { activeSeasonId, leagueApplicationService } from './core-services';
import type { Env } from './env';
import { jsonResponse, matchPrefix } from './http';
import { applicationErrorResponse } from './league-application';
import { actorFor, rolesFor } from './me';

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
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_PATTERN = new RegExp(`^${UUID}$`, 'i');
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
export type ReviewLiveMessage =
  | { type: 'board'; rows: ReviewBoardRow[] }
  /** Hasura's, every 5 seconds: the page reconnects when they stop. */
  | { type: 'ping' }
  | { type: 'error'; status: number; error: string };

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
  return respond(url, async () => handler(request, await actorFor(request, url, env, ctx), env));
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

async function respond(url: URL, run: () => Promise<Result>): Promise<Response> {
  try {
    const { body, status = 200 } = await run();
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    if (err instanceof PlayersOnOtherTeamsError) {
      return jsonResponse(
        { error: err.message, playersOnOtherTeams: err.players } satisfies ConfirmPlayersResponse,
        409,
      );
    }
    return applicationErrorResponse(url.pathname, err);
  }
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'Expected a JSON object');
  }
  return body as Record<string, unknown>;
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
  const forms: Record<string, LeagueApplicationForm> = {};
  for (const formId of new Set(applications.map((a) => a.formId))) {
    forms[formId] = await service.getForm(actor, formId);
  }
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

// --- Live review list -------------------------------------------------------
//
// The browser can't subscribe to Hasura itself: permissions come from Discord
// roles, which Hasura doesn't know, and the admin secret must stay here. So
// the Worker checks the caller once, then relays one fixed subscription
// (core's REVIEW_BOARD_SUBSCRIPTION, for the season asked for) from Hasura
// over graphql-transport-ws, and rechecks the permission every few minutes.
// The browser never sends GraphQL. Why: docs/adr/0003-live-review-list-is-relayed-by-the-worker.md.

/** How long the browser has to send its token after connecting. */
const AUTH_TIMEOUT_MS = 10_000;
/** How often an open connection rechecks the caller's roles. */
const RECHECK_MS = 5 * 60_000;

// Close codes the page acts on (4000-4999 are for applications).
export const LIVE_CLOSE = {
  /** Not signed in, token expired or not a reviewer: don't retry with the same token. */
  unauthorized: 4401,
  forbidden: 4403,
  badRequest: 4400,
  /** Hasura or the Worker failed: retry after a pause. */
  upstream: 4502,
} as const;

/** The parts of a WebSocket the relay uses: the Workers socket and the browser/Node one share them. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}

function live(request: Request, url: URL, env: Env, ctx: ExecutionContext): Response {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return jsonResponse({ error: 'Expected a WebSocket upgrade' }, 426);
  }
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  const seasonId = url.searchParams.get('season') ?? '';
  if (!UUID_PATTERN.test(seasonId)) {
    server.close(LIVE_CLOSE.badRequest, 'season must be a season id');
  } else {
    ctx.waitUntil(serveLive(server, seasonId, request, url, env, ctx));
  }
  return new Response(null, { status: 101, webSocket: client });
}

async function serveLive(
  client: WebSocket,
  seasonId: string,
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  const token = await firstAuthMessage(client);
  if (!token) {
    closeWith(client, LIVE_CLOSE.unauthorized, 401, 'Sign in first');
    return;
  }
  let actor: Actor;
  try {
    // actorFor reads the token from an ordinary request.
    const authed = new Request(request.url, { headers: { Authorization: `Bearer ${token}` } });
    actor = await actorFor(authed, url, env, ctx);
    if (!(await reviewerCheck(env).can(actor, 'league_application_reviewer'))) {
      closeWith(client, LIVE_CLOSE.forbidden, 403, 'Only league application reviewers can do this');
      return;
    }
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    console.error(`${ROUTE}/live auth failed:`, err);
    closeWith(
      client,
      status === 401 ? LIVE_CLOSE.unauthorized : status === 403 ? LIVE_CLOSE.forbidden : LIVE_CLOSE.upstream,
      status,
      status === 401 || status === 403 ? (err as Error).message : 'Could not check your access',
    );
    return;
  }

  let upstream: WebSocket;
  try {
    upstream = await openHasuraSocket(env);
  } catch (err) {
    console.error(`${ROUTE}/live could not reach Hasura:`, err);
    closeWith(client, LIVE_CLOSE.upstream, 502, 'The live list could not be reached');
    return;
  }
  const stop = relayReviewBoard(client, upstream, seasonId, env.NHOST_ADMIN_SECRET!);

  const stopRechecks = recheckAccess(client, stop, async () => {
    const roleIds = await rolesFor(actor.id, url, env, ctx);
    return reviewerCheck(env).can({ roleIds }, 'league_application_reviewer');
  });
  client.addEventListener('close', stopRechecks);
  upstream.addEventListener('close', stopRechecks);
}

/**
 * Checks every few minutes that the caller may still see the list: roles can
 * be taken away while the page stays open. One failed check is let go, as
 * Discord or Nhost can hiccup. A second in a row closes the connection, and
 * the page only gets back in once its access can be checked. Returns a
 * function that stops the checks.
 */
export function recheckAccess(client: SocketLike, stop: () => void, allowed: () => Promise<boolean>): () => void {
  let failures = 0;
  const end = (code: number, status: number, error: string) => {
    clearInterval(timer);
    stop();
    closeWith(client, code, status, error);
  };
  const timer = setInterval(async () => {
    try {
      if (await allowed()) failures = 0;
      else end(LIVE_CLOSE.forbidden, 403, 'You no longer have access to applications');
    } catch (err) {
      console.warn(`${ROUTE}/live recheck failed:`, err);
      if (++failures >= 2) end(LIVE_CLOSE.upstream, 502, 'Could not check your access');
    }
  }, RECHECK_MS);
  return () => clearInterval(timer);
}

function reviewerCheck(env: Env): AuthService {
  return new AuthService(new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!));
}

/** Resolves with the token from the browser's first message, or null. */
function firstAuthMessage(client: SocketLike): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), AUTH_TIMEOUT_MS);
    let done = false;
    const finish = (token: string | null) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(token);
      }
    };
    client.addEventListener('message', (event) => {
      if (done) return;
      try {
        const message = JSON.parse(String(event.data)) as { type?: unknown; token?: unknown };
        finish(message.type === 'auth' && typeof message.token === 'string' && message.token ? message.token : null);
      } catch {
        finish(null);
      }
    });
    client.addEventListener('close', () => finish(null));
  });
}

async function openHasuraSocket(env: Env): Promise<WebSocket> {
  const response = await fetch(nhostUrl('graphql', env), {
    headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'graphql-transport-ws' },
  });
  const socket = response.webSocket;
  if (!socket) {
    throw new Error(`Hasura refused the WebSocket: HTTP ${response.status}`);
  }
  socket.accept();
  return socket;
}

function closeWith(client: SocketLike, code: number, status: number, error: string): void {
  try {
    client.send(JSON.stringify({ type: 'error', status, error } satisfies ReviewLiveMessage));
    client.close(code, error.slice(0, 120));
  } catch {
    // Already closed.
  }
}

/**
 * Relays REVIEW_BOARD_SUBSCRIPTION for one season from an open Hasura socket
 * (graphql-transport-ws) to the browser as `board` messages. Closing either
 * side closes the other. Returns a function that stops the relay.
 */
export function relayReviewBoard(
  client: SocketLike,
  upstream: SocketLike,
  seasonId: string,
  adminSecret: string,
): () => void {
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    try {
      upstream.send(JSON.stringify({ id: 'board', type: 'complete' }));
    } catch {
      // Already closed.
    }
    try {
      upstream.close(1000, 'Done');
    } catch {
      // Already closed.
    }
  };
  const fail = (reason: string) => {
    if (closed) return;
    console.error(`${ROUTE}/live: ${reason}`);
    stop();
    closeWith(client, LIVE_CLOSE.upstream, 502, 'The live connection closed');
  };

  upstream.send(
    JSON.stringify({ type: 'connection_init', payload: { headers: { 'x-hasura-admin-secret': adminSecret } } }),
  );
  upstream.addEventListener('message', (event) => {
    if (closed) return;
    let message: { type?: string; id?: string; payload?: unknown };
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    switch (message.type) {
      case 'connection_ack':
        upstream.send(
          JSON.stringify({
            id: 'board',
            type: 'subscribe',
            payload: { query: REVIEW_BOARD_SUBSCRIPTION, variables: { seasonId } },
          }),
        );
        return;
      case 'ping':
        upstream.send(JSON.stringify({ type: 'pong' }));
        client.send(JSON.stringify({ type: 'ping' } satisfies ReviewLiveMessage));
        return;
      case 'next': {
        const payload = message.payload as { data?: unknown; errors?: { message: string }[] };
        if (payload?.errors?.length) {
          fail(`subscription error: ${payload.errors.map((e) => e.message).join('; ')}`);
          return;
        }
        try {
          const rows = toReviewBoardRows(payload?.data);
          client.send(JSON.stringify({ type: 'board', rows } satisfies ReviewLiveMessage));
        } catch (err) {
          fail(`bad subscription result: ${err}`);
        }
        return;
      }
      case 'error':
        fail(`subscription error: ${JSON.stringify(message.payload)}`);
        return;
      case 'complete':
        fail('Hasura ended the subscription');
        return;
    }
  });
  upstream.addEventListener('close', () => fail('Hasura closed the connection'));
  upstream.addEventListener('error', () => fail('Hasura connection error'));
  client.addEventListener('close', stop);
  client.addEventListener('error', stop);
  return stop;
}
