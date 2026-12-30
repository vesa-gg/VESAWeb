import {
  LEAGUE_DIVISIONS,
  LOBBY_BOARD_SUBSCRIPTION,
  LOBBY_BOARD_TEAMS_SUBSCRIPTION,
  LobbyBoardService,
  LobbyBoardStateError,
  LobbyBoardValidationError,
  NhostDb,
  UnauthorizedError,
  toLobbyBoardLive,
  toLobbyBoardSeasonTeams,
  type Actor,
  type LeagueDivisionName,
  type LobbyBoardLive,
  type LobbyBoardSeasonTeams,
} from '@vesa-gg/core/web';
import { HttpError } from './auth';
import type { Env } from './env';
import { errorResponse, jsonResponse, matchPrefix } from './http';
import { liveRoute, type LiveServiceMessage, type LiveSubscription } from './live-relay';
import { actorFor, authService } from './me';

// League lobby board, through core's LobbyBoardService (docs/specs/lobby-board.md
// in core). A season is sorted in rounds (placement days, then the final
// divisions), each its own board.
//
//   GET  /api/admin/league/lobby-board?season=<id>[&round=<n>]   LobbyBoardView: one round,
//        the latest by default; the first one is made on first load
//   GET  /api/admin/league/lobby-board/live?season=<id>&board=<id>   WebSocket (live-relay.ts):
//        LobbyLiveMessage whenever the board or the season's teams change
//   POST /api/admin/league/lobby-board/<action>, with a JSON body:
//     claim        { boardId, teamId }                 -> ClaimResult
//     release      { boardId, teamId }                 -> { released }
//     move         { boardId, teamId, lobbyId (null: back to its list),
//                    afterTeamId (null: top), beforeTeamId? }  -> MoveResult
//     undo         { boardId, logId }                  -> MoveResult
//     seed         { boardId }                         -> SeedResult (by ELO)
//     seed-by-division { boardId }                     -> PreviousDivisionSeedResult
//   Head of League only:
//     lobby-count  { boardId, count }                  -> LobbiesResult
//     add-lobby    { boardId, afterLobbyId (null: top) }       -> LobbiesResult
//     edit-lobby   { boardId, lobbyId, name?, division? }      -> LobbiesResult
//     move-lobby   { boardId, lobbyId, direction: 'up' | 'down' } -> LobbiesResult
//     remove-lobby { boardId, lobbyId }                -> LobbiesResult
//     publish      { boardId }                         -> { placed, unsorted }
//     reopen       { boardId }                         -> { status: 'draft' }
//     start-round  { seasonId }                        -> StartRoundResult
//
//   Authorization: Bearer <Nhost access token> (the WebSocket sends it as its first message)
//
// The caller is verified like /api/me; core checks league_admin itself, and
// manage_seasons for the Head of League ones.
// Errors: 400 bad request, 403 not allowed, 409 the board can't do that now
// (published, someone else holds the team, it changed meanwhile).
export const LOBBY_BOARD_PATH = '/api/admin/league/lobby-board';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Messages the live WebSocket sends. */
export type LobbyLiveMessage =
  | { type: 'board'; board: LobbyBoardLive }
  | { type: 'teams'; season: LobbyBoardSeasonTeams }
  | LiveServiceMessage;

type Body = Record<string, unknown>;
type Action = (board: LobbyBoardService, actor: Actor, body: Body) => Promise<unknown>;

const ACTIONS: Record<string, Action> = {
  claim: (board, actor, body) => board.claimTeam(actor, uuid(body, 'boardId'), uuid(body, 'teamId')),
  release: (board, actor, body) => board.releaseTeam(actor, uuid(body, 'boardId'), uuid(body, 'teamId')),
  move: (board, actor, body) =>
    board.moveTeam(actor, {
      boardId: uuid(body, 'boardId'),
      teamId: uuid(body, 'teamId'),
      lobbyId: uuidOrNull(body, 'lobbyId'),
      afterTeamId: uuidOrNull(body, 'afterTeamId'),
      beforeTeamId: body['beforeTeamId'] === undefined ? null : uuidOrNull(body, 'beforeTeamId'),
    }),
  undo: (board, actor, body) => board.undo(actor, uuid(body, 'boardId'), uuid(body, 'logId')),
  seed: (board, actor, body) => board.seedByElo(actor, uuid(body, 'boardId')),
  'seed-by-division': (board, actor, body) => board.seedByPreviousDivision(actor, uuid(body, 'boardId')),
  'lobby-count': (board, actor, body) =>
    board.setLobbyCount(actor, uuid(body, 'boardId'), wholeNumber(body['count'], 'count')),
  'add-lobby': (board, actor, body) => board.addLobby(actor, uuid(body, 'boardId'), uuidOrNull(body, 'afterLobbyId')),
  'edit-lobby': (board, actor, body) =>
    board.editLobby(actor, uuid(body, 'boardId'), uuid(body, 'lobbyId'), {
      ...(body['name'] !== undefined && { name: text(body, 'name') }),
      ...(body['division'] !== undefined && { division: division(body['division']) }),
    }),
  'move-lobby': (board, actor, body) =>
    board.moveLobby(actor, uuid(body, 'boardId'), uuid(body, 'lobbyId'), direction(body['direction'])),
  'remove-lobby': (board, actor, body) => board.removeLobby(actor, uuid(body, 'boardId'), uuid(body, 'lobbyId')),
  publish: (board, actor, body) => board.publish(actor, uuid(body, 'boardId')),
  reopen: (board, actor, body) => board.reopen(actor, uuid(body, 'boardId')),
  'start-round': (board, actor, body) => board.startRound(actor, uuid(body, 'seasonId')),
};

export function handleLobbyBoardRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, LOBBY_BOARD_PATH)) {
    return null;
  }
  const path = url.pathname.slice(LOBBY_BOARD_PATH.length + 1);
  const isRead = path === '' || path === 'live';
  if (!isRead && !Object.hasOwn(ACTIONS, path)) {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  if (request.method !== (isRead ? 'GET' : 'POST')) {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (path === 'live') {
    return live(request, url, env, ctx);
  }
  return respond(url, async () => {
    if (path === '') {
      const seasonId = uuid({ season: url.searchParams.get('season') }, 'season');
      const roundParam = url.searchParams.get('round');
      const round = roundParam === null ? null : wholeNumber(Number(roundParam), 'round');
      return service(env).getBoard(await actorFor(request, url, env, ctx), seasonId, { round });
    }
    const body = await readJson(request);
    return ACTIONS[path](service(env), await actorFor(request, url, env, ctx), body);
  });
}

function live(request: Request, url: URL, env: Env, ctx: ExecutionContext): Response {
  const seasonId = url.searchParams.get('season') ?? '';
  const boardId = url.searchParams.get('board') ?? '';
  return liveRoute(request, url, env, ctx, {
    permission: 'league_admin',
    forbidden: 'Only League admins can do this',
    subscriptions: UUID.test(seasonId) && UUID.test(boardId) ? lobbyBoardSubscriptions(seasonId, boardId) : null,
    badRequest: 'season and board must be ids',
  });
}

/** One round's board, and apart from it the season's teams: far bigger, and they seldom change. */
export function lobbyBoardSubscriptions(seasonId: string, boardId: string): LiveSubscription[] {
  return [
    {
      id: 'board',
      query: LOBBY_BOARD_SUBSCRIPTION,
      variables: { boardId },
      toMessage: (data): LobbyLiveMessage => ({ type: 'board', board: toLobbyBoardLive(data) }),
    },
    {
      id: 'teams',
      query: LOBBY_BOARD_TEAMS_SUBSCRIPTION,
      variables: { seasonId },
      toMessage: (data): LobbyLiveMessage => ({ type: 'teams', season: toLobbyBoardSeasonTeams(data) }),
    },
  ];
}

async function respond(url: URL, run: () => Promise<unknown>): Promise<Response> {
  try {
    const body = await run();
    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      const message =
        err.permission === 'manage_seasons' ? 'Only Head of League can do this' : 'Only League admins can do this';
      return jsonResponse({ error: message }, 403);
    }
    if (err instanceof LobbyBoardValidationError) {
      return jsonResponse({ error: err.message }, 400);
    }
    if (err instanceof LobbyBoardStateError) {
      return jsonResponse({ error: err.message }, 409);
    }
    return errorResponse(url.pathname, err);
  }
}

function service(env: Env): LobbyBoardService {
  const db = new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!);
  return new LobbyBoardService(db, authService(env));
}

async function readJson(request: Request): Promise<Body> {
  const payload: unknown = await request.json().catch(() => null);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError(400, 'Expected a JSON object');
  }
  return payload as Body;
}

function uuid(body: Body, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new HttpError(400, `${field} must be an id`);
  }
  return value.toLowerCase();
}

function uuidOrNull(body: Body, field: string): string | null {
  return body[field] === null ? null : uuid(body, field);
}

function wholeNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new HttpError(400, `${field} must be a whole number`);
  }
  return value;
}

function text(body: Body, field: string): string {
  const value = body[field];
  if (typeof value !== 'string') {
    throw new HttpError(400, `${field} must be text`);
  }
  return value;
}

function division(value: unknown): LeagueDivisionName {
  if (!LEAGUE_DIVISIONS.includes(value as LeagueDivisionName)) {
    throw new HttpError(400, `division must be one of ${LEAGUE_DIVISIONS.join(', ')}`);
  }
  return value as LeagueDivisionName;
}

function direction(value: unknown): 'up' | 'down' {
  if (value !== 'up' && value !== 'down') {
    throw new HttpError(400, "direction must be 'up' or 'down'");
  }
  return value;
}
