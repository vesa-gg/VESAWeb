import { LeagueApplicationService, LeagueService, Platform, PlayerRank, PlayersOnOtherTeamsError } from '@vesa-gg/core/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import { LEAGUE_SIGNUP_PATH, handleLeagueSignup } from './league-signup';
import { SIGNUP_EDIT_PATH, handleSignupEditRoute } from './league-signup-edit';

vi.mock('./auth', async (original) => ({
  ...(await original<typeof import('./auth')>()),
  signedInDiscordUser: async () => ({ id: '100000000000000001', displayName: 'Ace' }),
  hasura: async () => ({ players: [] }),
}));
vi.mock('./league-members', () => ({ leagueMemberName: async (id: string) => `Player ${id.at(-1)}` }));

const env = {
  NHOST_SUBDOMAIN: 'sub',
  NHOST_REGION: 'us',
  NHOST_ADMIN_SECRET: 'secret',
  LEAGUE_SIGNUPS_ENABLED: 'true',
  GOOGLE_SERVICE_ACCOUNT_KEY: '{"client_email":"a","private_key":"b"}',
} as Env;
const TEAM = '11111111-1111-4111-8111-111111111111';
const signup = {
  teamName: 'Owls',
  compExperience: 'Lots',
  players: [1, 2, 3].map((n) => ({
    discordId: `10000000000000000${n}`,
    rank: PlayerRank[PlayerRank.Gold],
    vesaDivision: 'None',
    platform: Platform[Platform.pc],
  })),
};
const taken = new PlayersOnOtherTeamsError([
  { player: { discordId: '100000000000000002', name: 'Bo' }, team: { teamId: 't', teamName: 'Hawks', reviewStatus: 'rejected' } },
]);
/** What a team is told: never the other team's review status. */
const warning = {
  error: 'Bo is already on Hawks this season.',
  playersOnOtherTeams: [{ player: { discordId: '100000000000000002', name: 'Bo' }, teamName: 'Hawks' }],
};

describe('players on two teams', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks before signing up a player who is on another team, and signs up once confirmed', async () => {
    vi.spyOn(LeagueApplicationService.prototype, 'prepareSignupApplication').mockResolvedValue(undefined);
    const save = vi.spyOn(LeagueService.prototype, 'signup').mockRejectedValueOnce(taken).mockResolvedValue({ teamId: TEAM } as never);
    const post = (body: object) =>
      handleLeagueSignup(
        new Request(`https://vesa.gg${LEAGUE_SIGNUP_PATH}`, { method: 'POST', body: JSON.stringify(body) }),
        env,
        {} as ExecutionContext,
      );

    const refused = await post(signup);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ success: false, ...warning });
    expect(save.mock.calls[0].at(-1)).toEqual({ confirmPlayersOnOtherTeams: false });

    const saved = await post({ ...signup, confirmPlayersOnOtherTeams: true });
    expect(await saved.json()).toMatchObject({ success: true, teamId: TEAM });
    expect(save.mock.calls[1].at(-1)).toEqual({ confirmPlayersOnOtherTeams: true });
  });

  it('asks before an edit too', async () => {
    vi.spyOn(LeagueService.prototype, 'getTeamSignup').mockResolvedValue({ players: [] } as never);
    const edit = vi
      .spyOn(LeagueService.prototype, 'editSignup')
      .mockRejectedValueOnce(taken)
      .mockResolvedValue({ status: 'saved', updatedAt: 'now' } as never);
    const url = new URL(`https://vesa.gg${SIGNUP_EDIT_PATH}/${TEAM}`);
    const put = (body: object) =>
      handleSignupEditRoute(new Request(url, { method: 'PUT', body: JSON.stringify(body) }), url, env, {} as ExecutionContext)!;

    const refused = await put({ ...signup, updatedAt: 'then' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual(warning);

    expect((await put({ ...signup, updatedAt: 'then', confirmPlayersOnOtherTeams: true })).status).toBe(200);
    expect(edit.mock.calls[1][1]).toMatchObject({ confirmPlayersOnOtherTeams: true });
  });
});
