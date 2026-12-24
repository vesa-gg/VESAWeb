import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { CURRENT_SEASON } from '../config/season';
import {
  LeagueSeasonDates,
  LeagueSeasonService,
  formatDeadline,
  lastMinuteOf,
  openSeason,
  scheduledSeason,
  seasonStat,
  shortSeasonName,
  signupCountdown,
  signupScheduleEntries,
  signupTicker,
} from './league-season.service';

const season = (name: string, changes: Partial<LeagueSeasonDates> = {}): LeagueSeasonDates => ({
  name,
  signupStartDate: '2026-12-13T05:00:00+00:00',
  signupPrioEndDate: '2026-12-29T05:00:00+00:00',
  signupEndDate: '2027-03-07T05:00:00+00:00',
  startDate: '2027-01-04T05:00:00+00:00',
  applicationFormId: 'form',
  ...changes,
});

const easternDay = (date: Date) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(date);

describe('lastMinuteOf', () => {
  it('shows a midnight deadline as the day it ends', () => {
    expect(easternDay(lastMinuteOf('2026-12-29T05:00:00+00:00'))).toBe('Dec 28');
  });

  it('keeps the day of a deadline at 11:59 PM', () => {
    expect(easternDay(lastMinuteOf('2026-12-29T04:59:00+00:00'))).toBe('Dec 28');
  });
});

describe('formatDeadline', () => {
  it('shows midnight Eastern as 11:59 PM the day before', () => {
    expect(formatDeadline('2026-12-29T05:00:00+00:00')).toBe('Dec 28, 2026, 11:59 PM ET');
  });

  it('shows any other time as it is', () => {
    expect(formatDeadline('2026-12-29T04:59:00+00:00')).toBe('Dec 28, 2026, 11:59 PM ET');
    expect(formatDeadline('2026-12-29T06:00:00+00:00')).toBe('Dec 29, 2026, 1:00 AM ET');
  });

  it('follows daylight saving time', () => {
    expect(formatDeadline('2027-04-11T04:00:00+00:00')).toBe('Apr 10, 2027, 11:59 PM ET');
  });
});

describe('signupCountdown', () => {
  const now = new Date('2027-03-20T12:00:00Z');

  it('says signups are open until they close', () => {
    expect(signupCountdown({ signupsEnabled: true, current: season('Season 16'), next: null }, new Date('2027-01-20T00:00:00Z'))).toBe('SIGNUPS OPEN');
  });

  it('counts down to the next season once they close', () => {
    const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z' });
    expect(signupCountdown({ signupsEnabled: true, current: season('Season 16'), next }, now)).toBe('T-5 DAYS');
  });

  it('is blank when signups are closed and no season is planned', () => {
    expect(signupCountdown({ signupsEnabled: true, current: season('Season 16'), next: null }, now)).toBe('');
  });
});

describe('openSeason', () => {
  const current = season('Season 16');
  const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z', signupEndDate: '2027-06-01T04:00:00Z' });

  it('is the current season until its signups close', () => {
    expect(openSeason({ signupsEnabled: true, current, next }, new Date('2027-01-20T00:00:00Z'))).toBe(current);
    expect(openSeason({ signupsEnabled: true, current, next }, new Date('2027-03-20T00:00:00Z'))).toBeNull();
  });

  it('is the next season once its start passes on an open page', () => {
    const now = new Date('2027-03-25T04:00:00Z');
    expect(openSeason({ signupsEnabled: true, current, next }, now)).toBe(next);
    expect(signupCountdown({ signupsEnabled: true, current, next }, now)).toBe('SIGNUPS OPEN');
  });
});

describe('signupTicker', () => {
  const current = season('Season 16');
  const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z', signupEndDate: '2027-06-01T04:00:00Z' });
  const ticker = (seasons: Parameters<typeof signupTicker>[0], now: string) => signupTicker(seasons, new Date(now));

  it('names the season taking signups', () => {
    expect(ticker({ signupsEnabled: true, current, next }, '2027-01-20T00:00:00Z')).toEqual({ text: 'SEASON 16 SIGNUPS OPEN', value: 'NOW', open: true });
  });

  it('gives the next opening date once signups close', () => {
    expect(ticker({ signupsEnabled: true, current, next }, '2027-03-20T00:00:00Z')).toEqual({ text: 'SEASON 17 SIGNUPS OPEN', value: '03.25.2027', open: false });
  });

  it('names the new season when it opens after the dates were fetched', () => {
    expect(ticker({ signupsEnabled: true, current, next }, '2027-03-25T04:00:00Z')).toEqual({ text: 'SEASON 17 SIGNUPS OPEN', value: 'NOW', open: true });
  });

  it('says closed when no opening is ahead', () => {
    expect(ticker({ signupsEnabled: true, current, next: null }, '2027-03-20T00:00:00Z')).toEqual({ text: 'SEASON 16 SIGNUPS', value: 'CLOSED', open: false });
    expect(ticker({ signupsEnabled: true, current, next }, '2027-06-02T00:00:00Z')).toEqual({ text: 'SEASON 17 SIGNUPS', value: 'CLOSED', open: false });
  });

  it('only names the season without dates', () => {
    expect(signupTicker(null)).toEqual({ text: `SEASON ${CURRENT_SEASON}`, value: '', open: false });
  });
});

describe('where signups are disabled', () => {
  afterEach(() => vi.unstubAllGlobals());

  // The dates say signups are open.
  const now = new Date('2027-01-20T00:00:00Z');
  const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z' });
  const disabled = { signupsEnabled: false, current: season('Season 16'), next };

  it('never says they are open or will be', () => {
    expect(openSeason(disabled, now)).toBeNull();
    expect(signupCountdown(disabled, now)).toBe('');
    expect(signupTicker(disabled, now)).toEqual({ text: 'SEASON 16', value: '', open: false });
    expect(seasonStat({ ...disabled, next: null }, now)).toEqual({ label: 'Current season', value: 'S16', suffix: undefined });
  });

  it('hides signup links when the dates fail to load, if the Worker says signups are disabled', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = (signupsEnabled: boolean) => Response.json({ error: 'No dates', signupsEnabled }, { status: 502 });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('<html>', { status: 502 }))
      .mockResolvedValueOnce(failure(true))
      .mockResolvedValueOnce(failure(false)));
    const service = TestBed.inject(LeagueSeasonService);
    await expect(firstValueFrom(service.seasons$)).rejects.toThrow('502');
    expect(service.showSignupLinks()).toBe(true);
    await service.refresh();
    expect(service.showSignupLinks()).toBe(true);
    await service.refresh();
    expect(service.showSignupLinks()).toBe(false);
    expect(service.seasons()).toBeNull();
  });

  it('hides signup links, but not while loading or where signups are on', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json(disabled))
      .mockResolvedValueOnce(Response.json({ ...disabled, signupsEnabled: true })));
    const service = TestBed.inject(LeagueSeasonService);
    expect(service.showSignupLinks()).toBe(true);
    await firstValueFrom(service.seasons$);
    expect(service.showSignupLinks()).toBe(false);
    await service.refresh();
    expect(service.showSignupLinks()).toBe(true);
  });
});

describe('seasonStat', () => {
  const current = season('Season 16');

  it('is the next season until it starts', () => {
    expect(seasonStat({ signupsEnabled: true, current, next: null }, new Date('2026-12-20T00:00:00Z')))
      .toEqual({ label: 'Next season', value: 'S16', suffix: 'SIGNUPS OPEN' });
  });

  it('is the current season once it starts, even with signups open', () => {
    expect(seasonStat({ signupsEnabled: true, current, next: null }, new Date('2027-02-01T00:00:00Z')))
      .toEqual({ label: 'Current season', value: 'S16', suffix: 'SIGNUPS OPEN' });
  });

  it('counts down to the next season once signups close', () => {
    const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z', startDate: '2027-04-12T04:00:00Z' });
    expect(seasonStat({ signupsEnabled: true, current, next }, new Date('2027-03-20T12:00:00Z')))
      .toEqual({ label: 'Next season', value: 'S17', suffix: 'T-5 DAYS' });
  });

  it('stays on a season that has not started once its signups close or are disabled', () => {
    const closed = season('Season 16', { signupEndDate: '2026-12-30T05:00:00Z' });
    const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z', startDate: '2027-04-12T04:00:00Z' });
    const s16 = { label: 'Next season', value: 'S16', suffix: undefined };
    const beforeStart = new Date('2027-01-02T00:00:00Z');
    expect(seasonStat({ signupsEnabled: true, current: closed, next }, beforeStart)).toEqual(s16);
    expect(seasonStat({ signupsEnabled: false, current, next }, beforeStart)).toEqual(s16);
    // From its start, the season after it.
    expect(seasonStat({ signupsEnabled: true, current: closed, next }, new Date(closed.startDate)))
      .toMatchObject({ label: 'Next season', value: 'S17', suffix: 'T-80 DAYS' });
  });

  it('does not guess current or next without dates', () => {
    expect(seasonStat(null)).toEqual({ label: 'Season', value: `S${CURRENT_SEASON}` });
  });
});

describe('LeagueSeasonService after a failed first load', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches again for the next subscriber, once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dates = { signupsEnabled: true, current: season('Season 16'), next: null };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(Response.json(dates));
    vi.stubGlobal('fetch', fetchMock);
    const service = TestBed.inject(LeagueSeasonService);
    await expect(firstValueFrom(service.seasons$)).rejects.toThrow('502');
    expect(service.seasons()).toBeNull();

    const both = await Promise.all([firstValueFrom(service.seasons$), firstValueFrom(service.seasons$)]);
    expect(both).toEqual([dates, dates]);
    expect(service.seasons()).toEqual(dates);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('LeagueSeasonService.refresh', () => {
  afterEach(() => vi.unstubAllGlobals());

  const before = { signupsEnabled: true, current: season('Season 16'), next: null };
  const after = { signupsEnabled: true, current: season('Season 16', { signupPrioEndDate: '2027-01-02T05:00:00+00:00' }), next: null };

  it('replaces the dates, past the browser cache', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(before))
      .mockResolvedValueOnce(Response.json(after));
    vi.stubGlobal('fetch', fetchMock);
    const service = TestBed.inject(LeagueSeasonService);
    expect(await firstValueFrom(service.seasons$)).toEqual(before);

    await service.refresh();
    expect(service.seasons()).toEqual(after);
    expect(await firstValueFrom(service.seasons$)).toEqual(after);
    expect(fetchMock.mock.calls[1][1]).toEqual({ cache: 'reload' });
  });

  it('keeps the old dates when it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json(before))
      .mockResolvedValueOnce(new Response('', { status: 500 })));
    const service = TestBed.inject(LeagueSeasonService);
    await firstValueFrom(service.seasons$);

    await service.refresh();
    expect(service.seasons()).toEqual(before);
    expect(await firstValueFrom(service.seasons$)).toEqual(before);
  });
});

describe('the schedule', () => {
  it('uses the season it was written for, current or next', () => {
    const own = season(`Season ${CURRENT_SEASON}`);
    const other = season(`Season ${CURRENT_SEASON + 1}`);
    expect(scheduledSeason({ signupsEnabled: true, current: own, next: other })).toBe(own);
    expect(scheduledSeason({ signupsEnabled: true, current: null, next: own })).toBe(own);
    expect(scheduledSeason({ signupsEnabled: true, current: other, next: null })).toBeNull();
    expect(scheduledSeason(null)).toBeNull();
  });

  it('has the signup dates from the season, and none without one', () => {
    expect(signupScheduleEntries(season('Season 16')).map((e) => [e.label, easternDay(e.date!)])).toEqual([
      ['Signups Open', 'Dec 13'],
      ['Priority Signup Deadline', 'Dec 28'],
    ]);
    expect(signupScheduleEntries(null)).toEqual([]);
  });
});

describe('shortSeasonName', () => {
  it('shortens a numbered season, and keeps any other name', () => {
    expect(shortSeasonName('Season 16')).toBe('S16');
    expect(shortSeasonName('Winter Cup')).toBe('Winter Cup');
  });
});
