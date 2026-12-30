import {
  LeagueApplicationAccessError,
  LeagueApplicationService,
  LeagueApplicationStateError,
  PlayersOnOtherTeamsError,
  REVIEW_BOARD_SUBSCRIPTION,
} from '@vesa-gg/core/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import {
  LEAGUE_APPLICATION_REVIEW_PATH,
  LIVE_CLOSE,
  handleLeagueApplicationReviewRoute,
  recheckAccess,
  relayReviewBoard,
  type SocketLike,
} from './league-application-review';

const actor = { id: '1', roleIds: ['r'], displayName: 'Alex' };
vi.mock('./me', () => ({ actorFor: async () => actor, rolesFor: async () => [] }));

const env = { NHOST_SUBDOMAIN: 'sub', NHOST_REGION: 'us', NHOST_ADMIN_SECRET: 'secret' } as Env;
const TEAM = '11111111-1111-4111-8111-111111111111';

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const url = new URL(`https://vesa.gg${LEAGUE_APPLICATION_REVIEW_PATH}${path}`);
  const request = new Request(url, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const response = await handleLeagueApplicationReviewRoute(request, url, env, {} as ExecutionContext)!;
  return { status: response.status, body: await response.json() };
}

describe(LEAGUE_APPLICATION_REVIEW_PATH, () => {
  afterEach(() => vi.restoreAllMocks());

  const loaded = { updatedAt: 'u', reviewedAt: null, revisitAfterPlacements: false };
  const review = {
    reviewStatus: 'accepted',
    vesaAffinityScore: 8,
    reviewNotes: null,
    revisitAfterPlacements: false,
    loaded,
  };

  it('leaves other paths to other routes, and refuses unknown ones under its own', async () => {
    const url = new URL('https://vesa.gg/api/admin/league/seasons');
    expect(handleLeagueApplicationReviewRoute(new Request(url), url, env, {} as ExecutionContext)).toBeNull();
    expect((await call('GET', '/teams/not-a-uuid')).status).toBe(404);
    expect((await call('DELETE', `/teams/${TEAM}/review`)).status).toBe(405);
  });

  it('passes a review to core with the version it was made against', async () => {
    const save = vi.spyOn(LeagueApplicationService.prototype, 'reviewApplication').mockResolvedValue({} as never);
    expect((await call('PUT', `/teams/${TEAM}/review`, review)).status).toBe(200);
    const { loaded: _, ...saved } = review;
    expect(save).toHaveBeenCalledWith(actor, TEAM, saved, loaded, { confirmPlayersOnOtherTeams: false });

    await call('PUT', `/teams/${TEAM}/review`, { ...review, confirmPlayersOnOtherTeams: true });
    expect(save).toHaveBeenLastCalledWith(actor, TEAM, saved, loaded, { confirmPlayersOnOtherTeams: true });
  });

  it('refuses a review that leaves something out', async () => {
    const save = vi.spyOn(LeagueApplicationService.prototype, 'reviewApplication');
    for (const missing of ['loaded', 'reviewStatus', 'vesaAffinityScore', 'reviewNotes', 'revisitAfterPlacements']) {
      expect((await call('PUT', `/teams/${TEAM}/review`, { ...review, [missing]: undefined })).status).toBe(400);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it("answers core's refusals with what the page needs", async () => {
    const save = vi.spyOn(LeagueApplicationService.prototype, 'reviewApplication');
    const send = () => call('PUT', `/teams/${TEAM}/review`, review);

    save.mockRejectedValueOnce(new LeagueApplicationStateError('Reload'));
    expect(await send()).toEqual({ status: 409, body: { error: 'Reload' } });

    save.mockRejectedValueOnce(new LeagueApplicationAccessError('Reviewers only'));
    expect((await send()).status).toBe(403);

    const players = [
      { player: { discordId: '2', name: 'Ace' }, team: { teamId: 't', teamName: 'Hawks', reviewStatus: 'pending' as const } },
    ];
    save.mockRejectedValueOnce(new PlayersOnOtherTeamsError(players));
    expect(await send()).toEqual({
      status: 409,
      body: { error: 'Ace is already on Hawks this season.', playersOnOtherTeams: players },
    });
  });

  it("answers with a season's comments", async () => {
    const load = vi.spyOn(LeagueApplicationService.prototype, 'listSeasonComments').mockResolvedValue([]);
    expect((await call('GET', '/comments')).status).toBe(400);
    expect((await call('GET', '/comments?season=nope')).status).toBe(400);
    expect((await call('POST', '/comments')).status).toBe(405);
    expect(load).not.toHaveBeenCalled();
    expect(await call('GET', `/comments?season=${TEAM}`)).toEqual({ status: 200, body: [] });
    expect(load).toHaveBeenCalledWith(actor, TEAM);
  });

  it('sets the placements flag on its own', async () => {
    const set = vi.spyOn(LeagueApplicationService.prototype, 'setRevisitAfterPlacements').mockResolvedValue({} as never);
    expect((await call('PUT', `/teams/${TEAM}/revisit`, { revisit: 'yes' })).status).toBe(400);
    expect((await call('PUT', `/teams/${TEAM}/revisit`, { revisit: true })).status).toBe(200);
    expect(set).toHaveBeenCalledWith(actor, TEAM, true);
  });
});

/** A socket the test drives by hand. */
class FakeSocket implements SocketLike {
  sent: { type: string; [key: string]: unknown }[] = [];
  closed: number | null = null;
  private listeners: Record<string, ((event: { data: unknown }) => void)[]> = {};
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number): void {
    this.closed ??= code ?? 1000;
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }
  emit(type: string, message?: unknown): void {
    for (const listener of this.listeners[type] ?? []) listener({ data: JSON.stringify(message) });
  }
}

describe('relayReviewBoard', () => {
  const start = () => {
    const client = new FakeSocket();
    const upstream = new FakeSocket();
    const stop = relayReviewBoard(client, upstream, 'season', 'secret');
    upstream.emit('message', { type: 'connection_ack' });
    return { client, upstream, stop };
  };

  it("subscribes to core's one query for the season, and sends the browser its rows only", () => {
    const { client, upstream } = start();
    expect(upstream.sent).toEqual([
      { type: 'connection_init', payload: { headers: { 'x-hasura-admin-secret': 'secret' } } },
      {
        id: 'board',
        type: 'subscribe',
        payload: { query: REVIEW_BOARD_SUBSCRIPTION, variables: { seasonId: 'season' } },
      },
    ]);
    upstream.emit('message', { type: 'next', id: 'board', payload: { data: { league_teams: [] } } });
    expect(client.sent).toEqual([{ type: 'board', rows: [] }]);
    expect(JSON.stringify(client.sent)).not.toContain('secret');
  });

  it('answers pings and passes them on, and never passes on what the browser sends', () => {
    const { client, upstream, stop } = start();
    upstream.emit('message', { type: 'ping' });
    expect(upstream.sent.at(-1)).toEqual({ type: 'pong' });
    expect(client.sent).toEqual([{ type: 'ping' }]);
    const sent = upstream.sent.length;
    client.emit('message', { type: 'subscribe', payload: { query: '{ players { id } }' } });
    expect(upstream.sent).toHaveLength(sent);
    stop();
    upstream.emit('message', { type: 'ping' });
    expect(client.sent).toHaveLength(1);
  });

  it('closes Hasura when the browser leaves, or the relay is stopped', () => {
    const left = start();
    left.client.emit('close');
    expect(left.upstream.closed).toBe(1000);
    const stopped = start();
    stopped.stop();
    expect(stopped.upstream.closed).toBe(1000);
  });

  it('tells the browser to reconnect when Hasura fails', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client, upstream } = start();
    upstream.emit('message', { type: 'next', id: 'board', payload: { errors: [{ message: 'secret detail' }] } });
    expect(client.sent).toEqual([{ type: 'error', status: 502, error: 'The live connection closed' }]);
    expect(client.closed).toBe(LIVE_CLOSE.upstream);
  });
});

describe('recheckAccess', () => {
  afterEach(() => vi.useRealTimers());

  /** Runs one check per answer, five minutes apart, and says how the connection ended up. */
  const after = async (...answers: (boolean | Error)[]) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = new FakeSocket();
    const stop = vi.fn();
    const allowed = vi.fn(async () => {
      const answer = answers[allowed.mock.calls.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    });
    recheckAccess(client, stop, allowed);
    await vi.advanceTimersByTimeAsync(answers.length * 5 * 60_000);
    return { closed: client.closed, stopped: stop.mock.calls.length, checks: allowed.mock.calls.length };
  };
  const down = new Error('Discord is unreachable');

  it('stays open while the caller is a reviewer, and through one failed check', async () => {
    expect(await after(true, down, true)).toEqual({ closed: null, stopped: 0, checks: 3 });
  });

  it('closes for a reconnect after two failed checks in a row', async () => {
    expect(await after(down, down, true)).toEqual({ closed: LIVE_CLOSE.upstream, stopped: 1, checks: 2 });
  });

  it('starts counting again after a check that works', async () => {
    expect((await after(down, true, down)).closed).toBeNull();
  });

  it('closes for good once the caller is no longer a reviewer', async () => {
    expect(await after(false, true)).toEqual({ closed: LIVE_CLOSE.forbidden, stopped: 1, checks: 1 });
  });
});
