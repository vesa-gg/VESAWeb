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
  handleLeagueApplicationReviewRoute,
  reviewBoardSubscription,
} from './league-application-review';

const actor = { id: '1', roleIds: ['r'], displayName: 'Alex' };
vi.mock('./me', () => ({ actorFor: async () => actor, rolesFor: async () => [], authService: () => ({}) }));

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

  it('loads the forms at the same time, each once', async () => {
    const service = LeagueApplicationService.prototype;
    vi.spyOn(service, 'listReviewSeasons').mockResolvedValue([{ id: TEAM }] as never);
    vi.spyOn(service, 'listApplicationsForReview').mockResolvedValue([{ formId: 'b' }, { formId: 'a' }, { formId: 'b' }] as never);
    const waiting: (() => void)[] = [];
    const getForm = vi.spyOn(service, 'getForm').mockImplementation(
      (_actor, id) => new Promise((resolve) => waiting.push(() => resolve({ id } as never))),
    );
    const answer = call('GET', `?season=${TEAM}`);
    await vi.waitFor(() => expect(getForm).toHaveBeenCalledTimes(2));
    waiting.reverse().forEach((finish) => finish());
    expect((await answer).body).toMatchObject({ forms: { a: { id: 'a' }, b: { id: 'b' } } });

    vi.spyOn(console, 'error').mockImplementation(() => {});
    getForm.mockReset().mockRejectedValue(new LeagueApplicationAccessError('Reviewers only'));
    expect(await call('GET', `?season=${TEAM}`)).toEqual({ status: 403, body: { error: 'Reviewers only' } });
  });

  it('sets the placements flag on its own', async () => {
    const set = vi.spyOn(LeagueApplicationService.prototype, 'setRevisitAfterPlacements').mockResolvedValue({} as never);
    expect((await call('PUT', `/teams/${TEAM}/revisit`, { revisit: 'yes' })).status).toBe(400);
    expect((await call('PUT', `/teams/${TEAM}/revisit`, { revisit: true })).status).toBe(200);
    expect(set).toHaveBeenCalledWith(actor, TEAM, true);
  });
});

describe('reviewBoardSubscription', () => {
  it("is core's one query for the season, sent on as its rows", () => {
    const subscription = reviewBoardSubscription('season');
    expect(subscription).toMatchObject({ query: REVIEW_BOARD_SUBSCRIPTION, variables: { seasonId: 'season' } });
    expect(subscription.toMessage({ league_teams: [] })).toEqual({ type: 'board', rows: [] });
  });
});
