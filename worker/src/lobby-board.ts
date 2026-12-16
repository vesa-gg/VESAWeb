import {
  AuthService,
  LobbyBoardService,
  LobbyBoardStateError,
  LobbyBoardValidationError,
  NhostDb,
  UnauthorizedError,
  type Actor,
} from '@vesa-gg/core/web';
import { HttpError, cleanName } from './auth';
import type { Env } from './env';
import { errorResponse, jsonResponse, matchPrefix } from './http';
import { resolveCaller } from './me';

// League lobby sorting board, through core's LobbyBoardService. A season is
// sorted in rounds (placement days, then the final divisions), each its own
// board.
//
//   GET  /api/admin/league/lobby-board?season=<id>[&round=<n>]   one round (LobbyBoardView),
//        the latest by default, made on first load; also lets the caller's browser
//        subscribe to boards through Hasura for a few hours
//   POST /api/admin/league/lobby-board/claim     { boardId, teamId }     -> ClaimResult
//   POST /api/admin/league/lobby-board/release   { boardId, teamId }     -> { released }
//   POST /api/admin/league/lobby-board/move      { boardId, teamId, lobby (null: unsorted),
//                                                  afterTeamId (null: top), beforeTeamId? } -> MoveResult
//   POST /api/admin/league/lobby-board/undo      { boardId, logId }      -> MoveResult
//   POST /api/admin/league/lobby-board/seed      { boardId }             -> SeedResult
//   POST /api/admin/league/lobby-board/waitlist  { boardId, teamId, waitlisted } -> WaitlistResult
//   POST /api/admin/league/lobby-board/lobbies   { boardId, lobbyCount } -> LobbyCountResult  (Head of League)
//   POST /api/admin/league/lobby-board/publish   { boardId }             -> { unsorted }      (Head of League)
//   POST /api/admin/league/lobby-board/reopen    { boardId }             -> { status: 'draft' } (Head of League)
//   POST /api/admin/league/lobby-board/start-round { seasonId, kind: 'placement' | 'divisions' }
//                                                                        -> StartRoundResult  (Head of League)
//   POST /api/admin/league/lobby-board/keep-viewing                      -> { viewerExpiresAt }
//        renews the caller's Hasura read access; the open page calls it every 30 minutes
//
//   Authorization: Bearer <Nhost access token>
//
// The caller is verified like /api/me; core checks league_admin itself, and
// manage_seasons (Head of League) where marked.
// Errors: 400 bad request, 403 not allowed, 409 the board can't do that now
// (published, someone else holds the team, it changed meanwhile).
export const LOBBY_BOARD_PATH = '/api/admin/league/lobby-board';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = [
  'claim',
  'release',
  'move',
  'undo',
  'lobbies',
  'seed',
  'waitlist',
  'publish',
  'reopen',
  'start-round',
  'keep-viewing',
] as const;
type Action = (typeof ACTIONS)[number];

export function handleLobbyBoardRoute(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, LOBBY_BOARD_PATH)) {
    return null;
  }
  if (url.pathname === LOBBY_BOARD_PATH) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return respond(url, async () => {
      const seasonId = uuid(url.searchParams.get('season'), 'season');
      const roundParam = url.searchParams.get('round');
      const round = roundParam === null ? null : wholeNumber(Number(roundParam), 'round');
      const caller = await resolveCaller(request, url, env, ctx);
      return service(env).getBoard(actorFor(caller), seasonId, {
        round,
        viewerUserId: caller.user.id,
      });
    });
  }
  const action = url.pathname.slice(LOBBY_BOARD_PATH.length + 1) as Action;
  if (!ACTIONS.includes(action)) {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return respond(url, async () => {
    if (action === 'keep-viewing') {
      const caller = await resolveCaller(request, url, env, ctx);
      return service(env).keepViewing(actorFor(caller), caller.user.id);
    }
    const body = await readJson(request);
    const actor = actorFor(await resolveCaller(request, url, env, ctx));
    const board = service(env);
    if (action === 'start-round') {
      return board.startRound(actor, uuid(body['seasonId'], 'seasonId'), roundKind(body['kind']));
    }
    const boardId = uuid(body['boardId'], 'boardId');
    switch (action) {
      case 'claim':
        return board.claimTeam(actor, boardId, uuid(body['teamId'], 'teamId'));
      case 'release':
        return board.releaseTeam(actor, boardId, uuid(body['teamId'], 'teamId'));
      case 'move':
        return board.moveTeam(actor, {
          boardId,
          teamId: uuid(body['teamId'], 'teamId'),
          lobby: lobbyNumber(body['lobby']),
          afterTeamId: optionalUuid(body['afterTeamId'], 'afterTeamId'),
          beforeTeamId: optionalUuid(body['beforeTeamId'], 'beforeTeamId'),
        });
      case 'undo':
        return board.undo(actor, boardId, uuid(body['logId'], 'logId'));
      case 'lobbies':
        return board.setLobbyCount(actor, boardId, wholeNumber(body['lobbyCount'], 'lobbyCount'));
      case 'seed':
        return board.seedByElo(actor, boardId);
      case 'waitlist':
        return board.setWaitlisted(actor, boardId, uuid(body['teamId'], 'teamId'), flag(body['waitlisted'], 'waitlisted'));
      case 'publish':
        return board.publish(actor, boardId);
      case 'reopen':
        return board.reopen(actor, boardId);
    }
  });
}

async function respond(url: URL, run: () => Promise<unknown>): Promise<Response> {
  try {
    const body = await run();
    return new Response(JSON.stringify(body), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      const message =
        err.permission === 'manage_seasons'
          ? 'Only Head of League can set the lobby count, publish, reopen or start a round'
          : 'League admins only';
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

function actorFor(caller: Awaited<ReturnType<typeof resolveCaller>>): Actor {
  if (!caller.discordId) {
    throw new HttpError(403, 'Link your Discord account first');
  }
  return {
    id: caller.discordId,
    displayName: cleanName(caller.user.displayName) || caller.discordId,
    roleIds: caller.roleIds,
  };
}

function service(env: Env): LobbyBoardService {
  const db = new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!);
  return new LobbyBoardService(db, new AuthService(db));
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

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new HttpError(400, `${field} must be an id`);
  }
  return value.toLowerCase();
}

function optionalUuid(value: unknown, field: string): string | null {
  return value === undefined || value === null ? null : uuid(value, field);
}

function wholeNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new HttpError(400, `${field} must be a whole number`);
  }
  return value;
}

function lobbyNumber(value: unknown): number | null {
  return value === null ? null : wholeNumber(value, 'lobby');
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new HttpError(400, `${field} must be true or false`);
  }
  return value;
}

function roundKind(value: unknown): 'placement' | 'divisions' {
  if (value !== 'placement' && value !== 'divisions') {
    throw new HttpError(400, "kind must be 'placement' or 'divisions'");
  }
  return value;
}
