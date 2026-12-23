import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import { LEAGUE_SEASON_PATH, handleLeagueSeasonRoute } from './league-season';

const env = { NHOST_SUBDOMAIN: 'sub', NHOST_REGION: 'us', NHOST_ADMIN_SECRET: 'secret', LEAGUE_SIGNUPS_ENABLED: 'true' } as Env;
const url = new URL(`https://vesa.gg${LEAGUE_SEASON_PATH}`);

const row = {
  name: 'Season 16',
  signup_start_date: '2026-12-13T05:00:00+00:00',
  signup_prio_end_date: '2026-12-29T05:00:00+00:00',
  signup_end_date: '2027-03-07T05:00:00+00:00',
  start_date: '2027-01-04T05:00:00+00:00',
  application_form_id: 'form-16',
};

const nhost = (response: Response) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

describe('GET /api/league/season', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns the current season with its dates, and no next season', async () => {
    nhost(new Response(JSON.stringify({ data: { current: [row], next: [] } })));
    const res = await handleLeagueSeasonRoute(new Request(url), url, env)!;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      signupsEnabled: true,
      current: {
        name: 'Season 16',
        signupStartDate: '2026-12-13T05:00:00+00:00',
        signupPrioEndDate: '2026-12-29T05:00:00+00:00',
        signupEndDate: '2027-03-07T05:00:00+00:00',
        startDate: '2027-01-04T05:00:00+00:00',
        applicationFormId: 'form-16',
      },
      next: null,
    });
  });

  it('says when this environment takes no signups', async () => {
    for (const LEAGUE_SIGNUPS_ENABLED of ['false', undefined]) {
      nhost(new Response(JSON.stringify({ data: { current: [row], next: [] } })));
      const res = await handleLeagueSeasonRoute(new Request(url), url, { ...env, LEAGUE_SIGNUPS_ENABLED })!;
      expect(await res.json()).toMatchObject({ signupsEnabled: false, current: { name: 'Season 16' } });
    }
  });

  it('hides why Nhost failed, and is never cached then', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    nhost(new Response(JSON.stringify({ errors: [{ message: 'secret detail' }] })));
    const res = await handleLeagueSeasonRoute(new Request(url), url, env)!;
    expect(res.status).toBe(502);
    expect(res.headers.get('Cache-Control')).toBeNull();
    expect(await res.text()).not.toContain('secret detail');
  });

  it('still says whether signups are on when the dates fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const get = (changes: Partial<Env>) =>
      handleLeagueSeasonRoute(new Request(url), url, { ...env, ...changes })!;

    nhost(new Response('', { status: 500 }));
    const failed = await get({ LEAGUE_SIGNUPS_ENABLED: 'false' });
    expect(failed.ok).toBe(false);
    expect(await failed.json()).toEqual({ error: expect.any(String), signupsEnabled: false });

    const unconfigured = await get({ LEAGUE_SIGNUPS_ENABLED: 'false', NHOST_ADMIN_SECRET: undefined });
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toMatchObject({ signupsEnabled: false });

    nhost(new Response('', { status: 500 }));
    expect(await (await get({})).json()).toMatchObject({ signupsEnabled: true });
  });

  it('only takes GET, and leaves other paths alone', async () => {
    const res = await handleLeagueSeasonRoute(new Request(url, { method: 'POST' }), url, env)!;
    expect(res.status).toBe(405);
    const other = new URL('https://vesa.gg/api/league/teams');
    expect(handleLeagueSeasonRoute(new Request(other), other, env)).toBeNull();
  });
});
