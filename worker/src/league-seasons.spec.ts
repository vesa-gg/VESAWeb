import { LEAGUE_DIVISIONS, LeagueSeasonService, SeasonSetupError } from '@vesa-gg/core/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import { LEAGUE_SEASONS_PATH, handleLeagueSeasonsRoute } from './league-seasons';

vi.mock('./me', () => ({
  resolveCaller: async () => ({ discordId: '1', roleIds: [], user: { displayName: 'Admin' } }),
}));

const env = {
  NHOST_SUBDOMAIN: 'sub',
  NHOST_REGION: 'us',
  NHOST_ADMIN_SECRET: 'secret',
  GOOGLE_SERVICE_ACCOUNT_KEY: '{"client_email":"a","private_key":"b"}',
} as Env;
const url = new URL(`https://vesa.gg${LEAGUE_SEASONS_PATH}`);

const send = (method: 'POST' | 'PATCH', body: unknown) =>
  handleLeagueSeasonsRoute(new Request(url, { method, body: JSON.stringify(body) }), url, env, {} as ExecutionContext)!;

const TIME = '2027-01-05T01:00:00.000Z';
const startTimes = Object.fromEntries(LEAGUE_DIVISIONS.map((d) => [d, TIME]));
const parsedTimes = Object.fromEntries(LEAGUE_DIVISIONS.map((d) => [d, new Date(TIME)]));
const season = {
  name: 'S17',
  signupStartDate: TIME,
  signupPrioEndDate: TIME,
  signupEndDate: TIME,
  startDate: TIME,
  endDate: TIME,
  schedule: [{ type: 'regular', startTimes }],
  rules: { rosterChangeLimit: 3, reviewCutoff: '18:30' },
  spreadsheets: { signups: 'a', subLog: 'b', rosters: 'c' },
};

describe('/api/admin/league/seasons', () => {
  afterEach(() => vi.restoreAllMocks());

  it('passes a new season with its match days and rule settings to core', async () => {
    const create = vi.spyOn(LeagueSeasonService.prototype, 'createSeason').mockResolvedValue({ name: 'S17' } as never);
    const res = await send('POST', season);
    expect(res.status).toBe(201);
    expect(create.mock.calls[0][1]).toMatchObject({
      endDate: new Date(TIME),
      schedule: [{ type: 'regular', startTimes: parsedTimes }],
      rules: { rosterChangeLimit: 3, reviewCutoff: '18:30' },
    });
  });

  it('passes an edited schedule with the one the admin loaded', async () => {
    const update = vi
      .spyOn(LeagueSeasonService.prototype, 'updateSeason')
      .mockResolvedValue({ season: {}, changed: [] } as never);
    const loaded = [{ id: 'd1', type: 'regular', number: 1, startTimes }];
    const res = await send('PATCH', {
      season: 'S16',
      schedule: { loaded, matchDays: [{ id: 'd1', type: 'regular', startTimes }] },
    });
    expect(res.status).toBe(200);
    expect(update.mock.calls[0].slice(1)).toEqual([
      'S16',
      { schedule: { loaded, matchDays: [{ id: 'd1', type: 'regular', startTimes: parsedTimes }] } },
    ]);
  });

  it("answers core's refusals with their message", async () => {
    vi.spyOn(LeagueSeasonService.prototype, 'updateSeason').mockRejectedValue(new SeasonSetupError('Reload.'));
    const res = await send('PATCH', { season: 'S16', rules: { rosterChangeLimit: 1 } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Reload.' });
  });

  it.each([
    [{ schedule: [] }, 'schedule must be an object'],
    [{ schedule: { matchDays: [], loaded: null } }, 'schedule.loaded must be a list'],
    [{ schedule: { matchDays: [null], loaded: [] } }, 'Each of schedule.matchDays must be an object'],
    [{ schedule: { matchDays: [], loaded: [{ id: 'd1' }] } }, 'startTimes must be an object'],
    [{ rules: { rosterChangeLimit: '2' } }, 'rules.rosterChangeLimit must be a number'],
    [{ endDate: 'soon' }, 'endDate must be an ISO date'],
  ])('refuses a malformed edit %j', async (change, error) => {
    const update = vi.spyOn(LeagueSeasonService.prototype, 'updateSeason');
    const res = await send('PATCH', { season: 'S16', ...change });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(update).not.toHaveBeenCalled();
  });
});
