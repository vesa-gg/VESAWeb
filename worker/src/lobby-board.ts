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

// League lobby sorting board, through core's LobbyBoardService (league_admin).
//
//   GET  /api/admin/league/lobby-board?season=<id>   the whole board (LobbyBoardView);
//        also lets the caller's browser subscribe to it through Hasura for a few hours
//   POST /api/admin/league/lobby-board/claim    { seasonId, teamId }     -> ClaimResult
//   POST /api/admin/league/lobby-board/release  { seasonId, teamId }     -> { released }
//   POST /api/admin/league/lobby-board/move     { seasonId, teamId, lobby (null: unsorted),
//                                                 afterTeamId (null: top), beforeTeamId? } -> MoveResult
//   POST /api/admin/league/lobby-board/undo     { seasonId, logId }      -> MoveResult
//   POST /api/admin/league/lobby-board/lobbies  { seasonId, lobbyCount } -> LobbyCountResult
//   POST /api/admin/league/lobby-board/seed     { seasonId, lobbySize? } -> SeedResult
//   POST /api/admin/league/lobby-board/publish  { seasonId }             -> { unsorted }
//   POST /api/admin/league/lobby-board/reopen   { seasonId }             -> { status: 'draft' }
//   POST /api/admin/league/lobby-board/keep-viewing                      -> { viewerExpiresAt }
//        renews the caller's Hasura read access; the open page calls it every 30 minutes
//
//   Authorization: Bearer <Nhost access token>
//
// The caller is verified like /api/me; core checks league_admin itself, and
// manage_seasons (Head of League) for publish and reopen.
// Errors: 400 bad request, 403 not a league admin, 409 the board can't do
// that now (published, someone else holds the team, it changed meanwhile).
export const LOBBY_BOARD_PATH = '/api/admin/league/lobby-board';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = ['claim', 'release', 'move', 'undo', 'lobbies', 'seed', 'publish', 'reopen', 'keep-viewing'] as const;
type Action = (typeof ACTIONS)[number];

export function handleLobbyBoardRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, LOBBY_BOARD_PATH)) {
    return null;
  }
  if (url.pathname === LOBBY_BOARD_PATH) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return respond(url, async () => {
      const seasonId = uuid(url.searchParams.get('season'), 'season');
      const caller = await resolveCaller(request, url, env, ctx);
      const board = await service(env).getBoard(actorFor(caller), seasonId, { viewerUserId: caller.user.id });
      return board;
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
    const seasonId = uuid(body['seasonId'], 'seasonId');
    const actor = actorFor(await resolveCaller(request, url, env, ctx));
    const board = service(env);
    switch (action) {
      case 'claim':
        return board.claimTeam(actor, seasonId, uuid(body['teamId'], 'teamId'));
      case 'release':
        return board.releaseTeam(actor, seasonId, uuid(body['teamId'], 'teamId'));
      case 'move':
        return board.moveTeam(actor, {
          seasonId,
          teamId: uuid(body['teamId'], 'teamId'),
          lobby: lobbyNumber(body['lobby']),
          afterTeamId: optionalUuid(body['afterTeamId'], 'afterTeamId'),
          beforeTeamId: optionalUuid(body['beforeTeamId'], 'beforeTeamId'),
        });
      case 'undo':
        return board.undo(actor, seasonId, uuid(body['logId'], 'logId'));
      case 'lobbies':
        return board.setLobbyCount(actor, seasonId, wholeNumber(body['lobbyCount'], 'lobbyCount'));
      case 'seed':
        return board.seedByElo(actor, seasonId, {
          lobbySize: body['lobbySize'] === undefined ? undefined : wholeNumber(body['lobbySize'], 'lobbySize'),
        });
      case 'publish':
        return board.publish(actor, seasonId);
      case 'reopen':
        return board.reopen(actor, seasonId);
    }
  });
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
        err.permission === 'manage_seasons' ? 'Only Head of League can publish or reopen the lobbies' : 'League admins only';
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
