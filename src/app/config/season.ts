/**
 * The current league season's number and match schedule. Bump both on season
 * rollover: the signup page badge and the schedule widget read from here.
 *
 * Signup dates are not here. They come from the season's row in Nhost, which
 * admins edit (LeagueSeasonService). Season setup also stores the match days in
 * Nhost, but this public schedule doesn't read them: when a match day moves,
 * change it in both places.
 */

export interface MatchDaySlot {
  date: Date;
  divisions?: string;
}

export interface ScheduleEntry {
  label: string;
  type: 'signup' | 'placement' | 'regular' | 'match-point' | 'award' | 'break';
  date?: Date;       // single-date entries: signup open/close, award show
  slots?: MatchDaySlot[]; // multi-date entries: placement week, regular weeks, MP
}

export const CURRENT_SEASON = 16;

// December–March is Eastern Standard Time (-05:00); DST starts 2027-03-14,
// after the award show.
//
// Same shape as Season 15: two weeks of Mon/Wed
// placements, six regular weeks plus a BYE for the expected Apex season update, Match Point, then a
// Saturday award show. Placements skip the Christmas/New Year week.
// Division day assignments — Monday: III/V/VIII, Wednesday: II/IV/VII, Thursday: I/VI
export const SEASON_SCHEDULE: ScheduleEntry[] = [
  {
    label: 'Placements',
    type: 'placement',
    slots: [
      { date: new Date('2027-01-04T20:00:00-05:00'), divisions: 'All Divisions' },
      { date: new Date('2027-01-06T20:00:00-05:00'), divisions: 'All Divisions' },
      { date: new Date('2027-01-11T20:00:00-05:00'), divisions: 'All Divisions' },
      { date: new Date('2027-01-13T20:00:00-05:00'), divisions: 'All Divisions' },
    ],
  },
  {
    label: 'Week 1',
    type: 'regular',
    slots: [
      { date: new Date('2027-01-18T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-01-20T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-01-21T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: 'Week 2',
    type: 'regular',
    slots: [
      { date: new Date('2027-01-25T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-01-27T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-01-28T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: 'Week 3',
    type: 'regular',
    slots: [
      { date: new Date('2027-02-01T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-02-03T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-02-04T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    // Planned for the Apex mid-season update; moves to whichever week that
    // update actually lands.
    label: 'BYE Week (Expected Apex Season Update)',
    type: 'break',
    date: new Date('2027-02-08T00:00:00-05:00'),
  },
  {
    label: 'Week 4',
    type: 'regular',
    slots: [
      { date: new Date('2027-02-15T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-02-17T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-02-18T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: 'Week 5',
    type: 'regular',
    slots: [
      { date: new Date('2027-02-22T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-02-24T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-02-25T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: 'Week 6',
    type: 'regular',
    slots: [
      { date: new Date('2027-03-01T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-03-03T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-03-04T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: 'Match Point',
    type: 'match-point',
    slots: [
      { date: new Date('2027-03-08T20:00:00-05:00'), divisions: 'Div III, V & VIII' },
      { date: new Date('2027-03-10T20:00:00-05:00'), divisions: 'Div II, IV & VII' },
      { date: new Date('2027-03-11T20:00:00-05:00'), divisions: 'Div I & VI' },
    ],
  },
  {
    label: `Season ${CURRENT_SEASON} Award Show`,
    type: 'award',
    date: new Date('2027-03-13T00:00:00-05:00'),
  },
];

/** e.g. "07.16.2026" — ET, for the nav ticker. */
export function formatTickerDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'America/New_York',
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('month')}.${get('day')}.${get('year')}`;
}
