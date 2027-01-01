import {
  LobbyBoardService,
  LobbyBoardStateError,
  LobbyBoardValidationError,
  UnauthorizedError,
} from '@vesa-gg/core/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from './auth';
import type { Env } from './env';
import { LOBBY_BOARD_PATH, handleLobbyBoardRoute, lobbyBoardSubscriptions } from './lobby-board';

const actor = { id: '1', roleIds: ['r'], displayName: 'Alex' };
const actorFor = vi.hoisted(() => vi.fn());
vi.mock('./me', () => ({ actorFor, rolesFor: async () => [], authService: () => ({}) }));

const env = { NHOST_SUBDOMAIN: 'sub', NHOST_REGION: 'us', NHOST_ADMIN_SECRET: 'secret' } as Env;
const id = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;
const [BOARD, TEAM, LOBBY, SEASON] = [id(1), id(2), id(3), id(4)];

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const url = new URL(`https://vesa.gg${LOBBY_BOARD_PATH}${path}`);
  const request = new Request(url, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const response = await handleLobbyBoardRoute(request, url, env, {} as ExecutionContext)!;
  return { status: response.status, body: await response.json() };
}

describe(LOBBY_BOARD_PATH, () => {
  beforeEach(() => {
    actorFor.mockResolvedValue(actor);
  });
  afterEach(() => vi.restoreAllMocks());
  const spy = (method: keyof LobbyBoardService) =>
    vi.spyOn(LobbyBoardService.prototype, method).mockResolvedValue({ ok: 1 } as never);

  it('leaves other paths to other routes, and refuses unknown ones under its own', async () => {
    const url = new URL('https://vesa.gg/api/admin/league/seasons');
    expect(handleLobbyBoardRoute(new Request(url), url, env, {} as ExecutionContext)).toBeNull();
    for (const path of ['/waitlist', '/keep-viewing', '/toString', '/move/x']) {
      expect((await call('POST', path, {})).status).toBe(404);
    }
    expect((await call('GET', '/move')).status).toBe(405);
    expect((await call('POST', '', {})).status).toBe(405);
  });

  it('loads the latest round, or the one asked for', async () => {
    const getBoard = spy('getBoard');
    expect((await call('GET', `?season=${SEASON}`)).status).toBe(200);
    expect(getBoard).toHaveBeenLastCalledWith(actor, SEASON, { round: null });
    await call('GET', `?season=${SEASON}&round=2`);
    expect(getBoard).toHaveBeenLastCalledWith(actor, SEASON, { round: 2 });
    expect((await call('GET', '?season=nope')).status).toBe(400);
    expect((await call('GET', `?season=${SEASON}&round=x`)).status).toBe(400);
    getBoard.mockClear();
    for (const empty of ['', '%20']) expect((await call('GET', `?season=${SEASON}&round=${empty}`)).status).toBe(400);
    expect(getBoard).not.toHaveBeenCalled();
  });

  it('checks who is asking before what they ask', async () => {
    actorFor.mockRejectedValue(new HttpError(401, 'Sign in first'));
    expect((await call('GET', '?season=nope')).status).toBe(401);
    expect((await call('POST', '/move')).status).toBe(401);
    expect((await call('POST', '/move', { boardId: 'nope' })).status).toBe(401);
  });

  it.each([
    ['claim', 'claimTeam', { teamId: TEAM }, [TEAM]],
    ['release', 'releaseTeam', { teamId: TEAM }, [TEAM]],
    ['undo', 'undo', { logId: TEAM }, [TEAM]],
    ['seed', 'seedByElo', {}, []],
    ['seed-by-division', 'seedByPreviousDivision', {}, []],
    ['lobby-count', 'setLobbyCount', { count: 3 }, [3]],
    ['add-lobby', 'addLobby', { afterLobbyId: null }, [null]],
    ['add-lobby', 'addLobby', { afterLobbyId: LOBBY }, [LOBBY]],
    ['edit-lobby', 'editLobby', { lobbyId: LOBBY, name: 'Lobby 1.5a' }, [LOBBY, { name: 'Lobby 1.5a' }]],
    ['edit-lobby', 'editLobby', { lobbyId: LOBBY, division: 'Division2' }, [LOBBY, { division: 'Division2' }]],
    ['move-lobby', 'moveLobby', { lobbyId: LOBBY, direction: 'up' }, [LOBBY, 'up']],
    ['remove-lobby', 'removeLobby', { lobbyId: LOBBY }, [LOBBY]],
    ['publish', 'publish', {}, []],
    ['reopen', 'reopen', {}, []],
  ] as const)('passes %s to core', async (action, method, body, args) => {
    const method_ = spy(method);
    expect(await call('POST', `/${action}`, { boardId: BOARD, ...body })).toEqual({ status: 200, body: { ok: 1 } });
    expect(method_).toHaveBeenCalledWith(actor, BOARD, ...args);
    expect((await call('POST', `/${action}`, body)).status).toBe(400);
  });

  it('passes a move and a new round to core', async () => {
    const move = spy('moveTeam');
    const input = { boardId: BOARD, teamId: TEAM, lobbyId: LOBBY, afterTeamId: null };
    await call('POST', '/move', input);
    expect(move).toHaveBeenLastCalledWith(actor, { ...input, beforeTeamId: null });
    await call('POST', '/move', { ...input, lobbyId: null, beforeTeamId: TEAM });
    expect(move).toHaveBeenLastCalledWith(actor, { ...input, lobbyId: null, beforeTeamId: TEAM });
    // Leaving the lobby out isn't the same as taking the team off the board.
    expect((await call('POST', '/move', { ...input, lobbyId: undefined })).status).toBe(400);

    const start = spy('startRound');
    await call('POST', '/start-round', { seasonId: SEASON });
    expect(start).toHaveBeenCalledWith(actor, SEASON);
  });

  it('refuses bad lobby changes before core sees them', async () => {
    const edit = spy('editLobby');
    const count = spy('setLobbyCount');
    const lobby = { boardId: BOARD, lobbyId: LOBBY };
    expect((await call('POST', '/edit-lobby', { ...lobby, name: 4 })).status).toBe(400);
    expect((await call('POST', '/edit-lobby', { ...lobby, division: 'Division9' })).status).toBe(400);
    expect((await call('POST', '/move-lobby', { ...lobby, direction: 'left' })).status).toBe(400);
    expect((await call('POST', '/lobby-count', { boardId: BOARD, count: 1.5 })).status).toBe(400);
    expect(edit).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  it("answers core's refusals", async () => {
    const publish = vi.spyOn(LobbyBoardService.prototype, 'publish');
    const send = () => call('POST', '/publish', { boardId: BOARD });
    publish.mockRejectedValueOnce(new UnauthorizedError('manage_seasons'));
    expect(await send()).toEqual({ status: 403, body: { error: 'Only Head of League can do this' } });
    publish.mockRejectedValueOnce(new UnauthorizedError('league_admin'));
    expect(await send()).toEqual({ status: 403, body: { error: 'Only League admins can do this' } });
    publish.mockRejectedValueOnce(new LobbyBoardStateError('Published'));
    expect(await send()).toEqual({ status: 409, body: { error: 'Published' } });
    publish.mockRejectedValueOnce(new LobbyBoardValidationError('No such lobby board'));
    expect((await send()).status).toBe(400);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    publish.mockRejectedValueOnce(new Error('Graph ql error: secret detail'));
    expect(JSON.stringify(await send())).not.toContain('secret');
  });

  it('only upgrades the live route', async () => {
    expect((await call('GET', `/live?season=${SEASON}&board=${BOARD}`)).status).toBe(426);
  });

  it('streams the board and the teams as separate messages', () => {
    const [board, teams] = lobbyBoardSubscriptions(SEASON, BOARD);
    expect(board.variables).toEqual({ boardId: BOARD });
    expect(teams.variables).toEqual({ seasonId: SEASON });
    expect(
      teams.toMessage({
        league_seasons_by_pk: { name: 'S16', application_form_id: null, lobby_boards: [], league_teams: [] },
      }),
    ).toEqual({ type: 'teams', season: { seasonName: 'S16', takesApplications: false, teams: [] } });
  });
});
