import {
  etDay,
  etMidnightIso,
  suggestNextName,
  toSeasonRequest,
  validateSeasonForm,
  type SeasonForm,
  type SeasonRecord,
} from './season-form';

const S15: SeasonRecord = {
  id: 's15',
  name: 'S15',
  signupStartDate: '2026-07-22T04:00:00+00:00',
  signupPrioEndDate: '2026-08-05T04:00:00+00:00',
  signupEndDate: '2026-08-06T04:00:00+00:00',
  startDate: '2026-08-10T04:00:00+00:00',
};

const S16: SeasonForm = {
  name: 'S16',
  signupStartDate: '2026-12-13',
  signupPrioEndDate: '2026-12-27',
  signupEndDate: '2026-12-28',
  startDate: '2027-01-04',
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
      validateSeasonForm({ ...S16, signupPrioEndDate: '2026-12-10', signupEndDate: '2026-12-01', startDate: '2026-12-13' }, []),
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

describe('toSeasonRequest', () => {
  it('trims the name and sends midnight ET instants', () => {
    expect(toSeasonRequest({ ...S16, name: ' S16 ' })).toEqual({
      name: 'S16',
      signupStartDate: '2026-12-13T05:00:00.000Z',
      signupPrioEndDate: '2026-12-27T05:00:00.000Z',
      signupEndDate: '2026-12-28T05:00:00.000Z',
      startDate: '2027-01-04T05:00:00.000Z',
    });
  });
});
