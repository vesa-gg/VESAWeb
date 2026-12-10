import {
  VTS_EVENTS,
  VTS_RESULTS,
  easternIsoDate,
  formatUsd,
  formatVtsDate,
  ordinal,
  prizePoolUsd,
  seriesTotals,
  vtsEventStatus,
  type VtsResult,
} from './vts';

describe('VTS config', () => {
  const event = { date: new Date('2026-12-13T00:00:00-05:00') };

  it('is upcoming before the event day', () => {
    expect(vtsEventStatus(event, new Date('2026-12-12T23:59:00-05:00'))).toBe('upcoming');
  });

  it('is today for the whole event day (Eastern)', () => {
    expect(vtsEventStatus(event, new Date('2026-12-13T00:00:00-05:00'))).toBe('today');
    expect(vtsEventStatus(event, new Date('2026-12-13T23:59:00-05:00'))).toBe('today');
  });

  it('is complete from the next day', () => {
    expect(vtsEventStatus(event, new Date('2026-12-14T00:00:00-05:00'))).toBe('complete');
  });

  it('formats the date in Eastern time', () => {
    expect(formatVtsDate(event.date)).toBe('SUN · DEC 13');
  });

  it('gives the event day as an Eastern ISO date', () => {
    expect(easternIsoDate(event.date)).toBe('2026-12-13');
    expect(easternIsoDate(new Date('2026-12-14T03:00:00Z'))).toBe('2026-12-13');
  });

  it('sums the prize pool from payouts', () => {
    expect(prizePoolUsd({ payouts: [] })).toBe(0);
    expect(prizePoolUsd({ payouts: [{ place: 1, amountUsd: 125 }, { place: 2, amountUsd: 75 }] })).toBe(200);
  });

  it('totals placements, cash giveaways and Apex Coins across events', () => {
    const results: VtsResult[] = [
      {
        name: 'A',
        date: new Date('2026-11-15T00:00:00-05:00'),
        placements: [
          { place: 1, team: 'T1', players: [], prizeUsd: 300 },
          { place: 2, team: 'T2', players: [], prizeUsd: 150 },
        ],
        giveaways: [{ label: 'cash', cashUsd: 75 }, { label: 'coins', apexCoins: 6700 }],
      },
      {
        name: 'B',
        date: new Date('2026-12-13T00:00:00-05:00'),
        placements: [{ place: 1, team: 'T3', players: [], prizeUsd: 125 }],
        giveaways: [],
      },
    ];
    expect(seriesTotals(results)).toEqual({
      events: 2,
      placementUsd: 575,
      giveawayUsd: 75,
      cashUsd: 650,
      apexCoins: 6700,
    });
    expect(seriesTotals([])).toEqual({ events: 0, placementUsd: 0, giveawayUsd: 0, cashUsd: 0, apexCoins: 0 });
  });

  it('formats dollars and places', () => {
    expect(formatUsd(1250)).toBe('$1,250');
    expect(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st'])
      .toEqual([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal));
  });

  it('has the current series data', () => {
    expect(prizePoolUsd(VTS_EVENTS[0])).toBe(250);
    expect(seriesTotals(VTS_RESULTS).cashUsd).toBe(600);
    expect(seriesTotals(VTS_RESULTS).apexCoins).toBe(6700);
  });
});
