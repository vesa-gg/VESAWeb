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
  shortSeasonName,
  signupCountdown,
  signupScheduleEntries,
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
    expect(signupCountdown({ current: season('Season 16'), next: null }, new Date('2027-01-20T00:00:00Z'))).toBe('SIGNUPS OPEN');
  });

  it('counts down to the next season once they close', () => {
    const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z' });
    expect(signupCountdown({ current: season('Season 16'), next }, now)).toBe('T-5 DAYS');
  });

  it('is blank when signups are closed and no season is planned', () => {
    expect(signupCountdown({ current: season('Season 16'), next: null }, now)).toBe('');
  });
});

describe('openSeason', () => {
  const current = season('Season 16');
  const next = season('Season 17', { signupStartDate: '2027-03-25T04:00:00Z', signupEndDate: '2027-06-01T04:00:00Z' });

  it('is the current season until its signups close', () => {
    expect(openSeason({ current, next }, new Date('2027-01-20T00:00:00Z'))).toBe(current);
    expect(openSeason({ current, next }, new Date('2027-03-20T00:00:00Z'))).toBeNull();
  });

  it('is the next season once its start passes on an open page', () => {
    const now = new Date('2027-03-25T04:00:00Z');
    expect(openSeason({ current, next }, now)).toBe(next);
    expect(signupCountdown({ current, next }, now)).toBe('SIGNUPS OPEN');
  });
});

describe('LeagueSeasonService.refresh', () => {
  afterEach(() => vi.unstubAllGlobals());

  const before = { current: season('Season 16'), next: null };
  const after = { current: season('Season 16', { signupPrioEndDate: '2027-01-02T05:00:00+00:00' }), next: null };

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
    expect(scheduledSeason({ current: own, next: other })).toBe(own);
    expect(scheduledSeason({ current: null, next: own })).toBe(own);
    expect(scheduledSeason({ current: other, next: null })).toBeNull();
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
