import { etDay, etLocalIso, etMidnightIso } from './eastern-time';
import { addMatchDay, matchDayName, toMatchDayRequests, usualSchedule, type MatchDay } from './season-schedule';
import {
  describeChanges,
  hasSeasonChanges,
  seasonToForm,
  spreadsheetId,
  suggestNextName,
  toSeasonRequest,
  toSeasonUpdateRequest,
  validateSeasonForm,
  type SeasonForm,
  type SeasonRecord,
} from './season-form';

const stored = (startDay: string): MatchDay[] =>
  toMatchDayRequests(usualSchedule(startDay)).map((day, i) => ({ ...day, id: `d${i}`, number: 1 }));

const S15: SeasonRecord = {
  id: 's15',
  name: 'S15',
  signupStartDate: '2026-07-22T04:00:00+00:00',
  signupPrioEndDate: '2026-08-05T04:00:00+00:00',
  signupEndDate: '2026-08-06T04:00:00+00:00',
  startDate: '2026-08-10T04:00:00+00:00',
  endDate: '2026-10-09T12:00:00+00:00',
  rules: { rosterChangeLimit: 2, reviewCutoff: '19:00' },
  schedule: stored('2026-08-10'),
  signupSheet: { spreadsheetId: 'S15signups_0123456789abcdef' },
  subSheet: { spreadsheetId: 'S15sublog_0123456789abcdefg' },
  rosterSheet: { spreadsheetId: 'S15rosters_0123456789abcdef' },
  applicationFormId: null,
};

const LINK = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`;

const S16: SeasonForm = {
  name: 'S16',
  signupStartDate: '2026-12-13',
  signupPrioEndDate: '2026-12-27',
  signupEndDate: '2026-12-28',
  startDate: '2027-01-04',
  endDate: '2027-03-05T08:00',
  rosterChangeLimit: '2',
  reviewCutoff: '19:00',
  schedule: usualSchedule('2027-01-04'),
  signups: LINK('S16signups_0123456789abcdef'),
  subLog: LINK('S16sublog_0123456789abcdefg'),
  rosters: 'S16rosters_0123456789abcdef',
  applicationFormId: '',
};

describe('etMidnightIso', () => {
  it('uses EST in winter and EDT in summer', () => {
    expect(etMidnightIso('2026-12-13')).toBe('2026-12-13T05:00:00.000Z');
    expect(etMidnightIso('2026-07-22')).toBe('2026-07-22T04:00:00.000Z');
  });

  it('handles the days clocks change', () => {
    expect(etMidnightIso('2026-03-08')).toBe('2026-03-08T05:00:00.000Z');
    expect(etMidnightIso('2026-11-01')).toBe('2026-11-01T04:00:00.000Z');
  });

  it('rejects anything that is not a real date', () => {
    expect(etMidnightIso('')).toBeNull();
    expect(etMidnightIso('2026-02-30')).toBeNull();
    expect(etMidnightIso('12/13/2026')).toBeNull();
  });

  it('round-trips through etDay', () => {
    expect(etDay(etMidnightIso('2026-12-13')!)).toBe('2026-12-13');
    expect(etDay(S15.signupStartDate)).toBe('2026-07-22');
  });
});

describe('suggestNextName', () => {
  it('numbers the next season after the highest one', () => {
    expect(suggestNextName([S15, { ...S15, id: 's9', name: 'S9' }])).toBe('S16');
    expect(suggestNextName([])).toBe('');
  });
});

describe('validateSeasonForm', () => {
  it('accepts a well-formed season', () => {
    expect(validateSeasonForm(S16, [S15])).toEqual([]);
  });

  it('requires a name and every date', () => {
    expect(validateSeasonForm({ ...S16, name: ' ', startDate: '' }, [])).toEqual([
      'Give the season a name, like S16.',
      'Season starts needs a date.',
    ]);
  });

  it('checks the dates are in order', () => {
    expect(
      validateSeasonForm({ ...S16, signupPrioEndDate: '2026-12-10', signupEndDate: '2026-12-01', startDate: '2026-12-13', schedule: usualSchedule('2026-12-13') }, []),
    ).toEqual([
      "Prio signups can't end before signups open.",
      "Signups can't close before prio signups end.",
      'The season must start after signups open.',
    ]);
  });

  it('rejects a duplicate name, ignoring case', () => {
    expect(validateSeasonForm({ ...S16, name: 's15' }, [S15])).toEqual(['A season named S15 already exists.']);
  });

  it('rejects a signup window that overlaps another season', () => {
    expect(validateSeasonForm({ ...S16, signupStartDate: '2026-08-01' }, [S15])).toEqual([
      'Signups would overlap S15 (2026-07-22 to 2026-08-06).',
    ]);
  });
});

describe('spreadsheet links and form IDs', () => {
  it('reads the ID from a link, a /u/1/ link or a bare ID', () => {
    expect(spreadsheetId(LINK('abcdefghijklmnopqrstuv'))).toBe('abcdefghijklmnopqrstuv');
    expect(spreadsheetId('https://docs.google.com/spreadsheets/u/1/d/abc_DEF-123/edit')).toBe('abc_DEF-123');
    expect(spreadsheetId(' abcdefghijklmnopqrstuv ')).toBe('abcdefghijklmnopqrstuv');
    expect(spreadsheetId('https://docs.google.com/document/d/abcdefghijklmnopqrstuv')).toBeNull();
    expect(spreadsheetId('short')).toBeNull();
  });

  it('requires all three links and a well-formed form ID', () => {
    expect(validateSeasonForm({ ...S16, signups: ' ', rosters: 'nope', applicationFormId: 'abc' }, [])).toEqual([
      'Paste the Signups sheet link.',
      "The Rosters sheet link isn't a Google Sheets link.",
      "The application form ID isn't a valid ID.",
    ]);
    expect(
      validateSeasonForm({ ...S16, applicationFormId: '6a1f3c2e-8d4b-4f7a-9c1e-2b5d7e9f0a13' }, []),
    ).toEqual([]);
  });
});

describe('the same spreadsheet twice', () => {
  it('names both links', () => {
    expect(validateSeasonForm({ ...S16, rosters: S16.signups }, [])).toEqual([
      'The Signups sheet and Rosters sheet links are the same spreadsheet.',
    ]);
  });
});

describe('describeChanges', () => {
  it('uses the form labels', () => {
    expect(describeChanges(['startDate', 'rosters', 'applicationForm'])).toBe(
      'season start, Rosters sheet, application form',
    );
  });
});

describe('seasonToForm', () => {
  it('fills the form from a season, ready to validate against the other seasons', () => {
    const form = seasonToForm({ ...S15, applicationFormId: '6a1f3c2e-8d4b-4f7a-9c1e-2b5d7e9f0a13' });
    expect(form).toEqual({
      name: 'S15',
      signupStartDate: '2026-07-22',
      signupPrioEndDate: '2026-08-05',
      signupEndDate: '2026-08-06',
      startDate: '2026-08-10',
      endDate: '2026-10-09T08:00',
      rosterChangeLimit: '2',
      reviewCutoff: '19:00',
      schedule: usualSchedule('2026-08-10').map((day, i) => ({ ...day, id: `d${i}` })),
      signups: 'https://docs.google.com/spreadsheets/d/S15signups_0123456789abcdef/edit',
      subLog: 'https://docs.google.com/spreadsheets/d/S15sublog_0123456789abcdefg/edit',
      rosters: 'https://docs.google.com/spreadsheets/d/S15rosters_0123456789abcdef/edit',
      applicationFormId: '6a1f3c2e-8d4b-4f7a-9c1e-2b5d7e9f0a13',
    });
    expect(validateSeasonForm(form, [], S15)).toEqual([]);
  });
});

describe('validateSeasonForm when editing', () => {
  it('checks unchanged days at their stored times, not midnight', () => {
    // Signups open at noon ET and the season starts at 8 PM ET the same day.
    const season: SeasonRecord = {
      ...S15,
      signupStartDate: '2026-08-10T16:00:00+00:00',
      signupPrioEndDate: '2026-08-10T17:00:00+00:00',
      signupEndDate: '2026-08-10T18:00:00+00:00',
      startDate: '2026-08-11T00:00:00+00:00',
    };
    const form = seasonToForm(season);
    expect(validateSeasonForm(form, [], season)).toEqual([]);
    expect(validateSeasonForm(form, [])).toContain('The season must start after signups open.');
  });
});

describe('toSeasonUpdateRequest', () => {
  it('keeps the stored time of an unchanged date and sends midnight ET for a changed one', () => {
    const season: SeasonRecord = { ...S15, signupEndDate: '2026-08-07T03:59:00+00:00' };
    const form = { ...seasonToForm(season), startDate: '2026-08-11' };
    const request = toSeasonUpdateRequest(form, season);
    expect(request).toEqual({ season: 'S15', startDate: '2026-08-11T04:00:00.000Z' });
  });

  it('sends only the edited name, links and form', () => {
    const season: SeasonRecord = { ...S15, applicationFormId: '6a1f3c2e-8d4b-4f7a-9c1e-2b5d7e9f0a13' };
    const form = {
      ...seasonToForm(season),
      name: ' S15b ',
      rosters: 'https://docs.google.com/spreadsheets/d/S15newrosters_0123456789ab/edit#gid=0',
      applicationFormId: '',
    };
    expect(toSeasonUpdateRequest(form, season)).toEqual({
      season: 'S15',
      name: 'S15b',
      spreadsheets: { rosters: 'https://docs.google.com/spreadsheets/d/S15newrosters_0123456789ab/edit#gid=0' },
      applicationFormId: null,
    });
  });

  it('sends nothing to change when the form is as stored, even with a re-pasted link', () => {
    const form = {
      ...seasonToForm(S15),
      signups: `https://docs.google.com/spreadsheets/u/1/d/${S15.signupSheet.spreadsheetId}/edit`,
    };
    const request = toSeasonUpdateRequest(form, S15);
    expect(request).toEqual({ season: 'S15' });
    expect(hasSeasonChanges(request)).toBe(false);
  });
});

describe('toSeasonRequest', () => {
  it('trims the name and sends midnight ET instants, the links and the form', () => {
    expect(toSeasonRequest({ ...S16, name: ' S16 ' })).toEqual({
      name: 'S16',
      signupStartDate: '2026-12-13T05:00:00.000Z',
      signupPrioEndDate: '2026-12-27T05:00:00.000Z',
      signupEndDate: '2026-12-28T05:00:00.000Z',
      startDate: '2027-01-04T05:00:00.000Z',
      endDate: '2027-03-05T13:00:00.000Z',
      rules: { rosterChangeLimit: 2, reviewCutoff: '19:00' },
      schedule: toMatchDayRequests(S16.schedule),
      spreadsheets: {
        signups: LINK('S16signups_0123456789abcdef'),
        subLog: LINK('S16sublog_0123456789abcdefg'),
        rosters: 'S16rosters_0123456789abcdef',
      },
      applicationFormId: null,
    });
  });
});

describe('match days', () => {
  const at = (days: SeasonForm['schedule'], index: number, change: Partial<SeasonForm['schedule'][number]['times']>) =>
    days.map((day, i) => (i === index ? { ...day, times: { ...day.times, ...change } } : day));

  it('start from the usual schedule at 8 PM Eastern', () => {
    const days = usualSchedule('2027-01-04');
    expect(days.map((_, i) => matchDayName(days, i))).toEqual([
      ...[1, 2, 3, 4].map((n) => `Placement Day ${n}`),
      ...[1, 2, 3, 4, 5, 6].map((n) => `Week ${n}`),
      'Match Point',
    ]);
    expect(days[1].times.Division1).toBe('2027-01-06T20:00');
    expect(days[4].times).toMatchObject({
      Division3: '2027-01-18T20:00',
      Division2: '2027-01-20T20:00',
      Division1: '2027-01-21T20:00',
    });
    // Summer time starts on March 14.
    expect(etLocalIso('2027-03-15T20:00')).toBe('2027-03-16T00:00:00.000Z');
  });

  it('add after the last day of their type', () => {
    const days = addMatchDay(usualSchedule('2027-01-04'), 'regular');
    expect(matchDayName(days, 10)).toBe('Week 7');
    expect(days[10].times.Division3).toBe('2027-03-01T20:00');
    // It's now in Match Point's week, which has to move.
    expect(validateSeasonForm({ ...S16, schedule: days }, [])).toEqual([
      'Match Point must start after Week 7 (Division 1).',
    ]);
    expect(addMatchDay([], 'regular')[0].times.Division1).toBe('');
  });

  it('are checked like core does', () => {
    const check = (change: Partial<SeasonForm>, editing?: SeasonRecord) =>
      validateSeasonForm({ ...S16, ...change }, [], editing);
    const { schedule } = S16;
    expect(check({ schedule: at(schedule, 0, { Division2: '2027-01-04T21:00' }) })).toEqual([
      'Placement Day 1 must start at the same time for every division.',
    ]);
    expect(check({ schedule: at(schedule, 4, { Division2: '' }) })).toEqual(['Week 1 needs a start time for Division 2.']);
    expect(check({ schedule: schedule.slice(0, 4) })).toEqual(['The schedule needs at least one regular week.']);
    expect(check({ schedule: schedule.slice(1) })).toEqual([
      'The season start (2027-01-04) must be the day of Placement Day 1 (2027-01-06).',
    ]);
    expect(check({ endDate: '2027-03-05T07:59' })).toEqual([
      "The season must end at least 12 hours after Match Point's last games start.",
    ]);
    expect(check({ signupEndDate: '2027-03-20' })).toEqual(["The season can't end before signups close."]);
    expect(check({ rosterChangeLimit: '-1', reviewCutoff: '' })).toEqual([
      'The roster change limit must be a whole number, 0 or more.',
      'The review cutoff needs a time.',
    ]);
  });

  it('let the first one be postponed once the season has started', () => {
    const form = seasonToForm(S15);
    const moved = { ...form, schedule: [usualSchedule('2026-08-11')[0], ...form.schedule.slice(1)] };
    expect(validateSeasonForm(moved, [], S15)).toEqual([]);
  });

  it('are sent with the schedule as loaded, keeping untouched times exactly', () => {
    const form = seasonToForm(S15);
    const request = toSeasonUpdateRequest(
      { ...form, rosterChangeLimit: '3', schedule: at(form.schedule, 4, { Division1: '2026-08-28T21:30' }) },
      S15,
    );
    expect(Object.keys(request)).toEqual(['season', 'rules', 'schedule']);
    expect(request.rules).toEqual({ rosterChangeLimit: 3 });
    expect(request.schedule!.loaded).toBe(S15.schedule);
    expect(request.schedule!.matchDays[4]).toEqual({
      id: 'd4',
      type: 'regular',
      startTimes: { ...S15.schedule[4].startTimes, Division1: '2026-08-29T01:30:00.000Z' },
    });
  });

  it('are sent when one is removed', () => {
    const form = seasonToForm(S15);
    const request = toSeasonUpdateRequest({ ...form, schedule: form.schedule.filter((d) => d.id !== 'd6') }, S15);
    expect(request.schedule!.matchDays).toHaveLength(10);
  });
});
