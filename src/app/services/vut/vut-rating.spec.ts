import {
  VUT_STATS,
  VUT_STAT_KEYS,
  awardBonus,
  curveOverall,
  overall,
  percentiles,
  rankAwards,
  statFromPercentile,
  tierFor,
} from './vut-rating';
import { VutMatchRow, VutSeasonAccumulator, mainDivision } from './vut-builder';

describe('VUT rating', () => {
  it('weights the six face stats to 100%', () => {
    const total = VUT_STAT_KEYS.reduce((s, k) => s + VUT_STATS[k].weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('gives mid-rank percentiles with ties sharing a value', () => {
    expect(percentiles([10, 20, 30])).toEqual([0, 0.5, 1]);
    expect(percentiles([5, 5, 9])).toEqual([0.25, 0.25, 1]);
    expect(percentiles([7])).toEqual([1]);
    expect(percentiles([])).toEqual([]);
  });

  it('maps percentiles onto 40-99', () => {
    expect(statFromPercentile(0)).toBe(40);
    expect(statFromPercentile(1)).toBe(99);
    expect(statFromPercentile(0.5)).toBe(70);
    expect(statFromPercentile(2)).toBe(99);
  });

  it('adds only the highest award bonus and caps OVR at 99', () => {
    const flat = { kil: 80, dmg: 80, plc: 80, ast: 80, sur: 80, con: 80 };
    expect(overall(flat)).toBe(80);
    expect(overall(flat, ['top-fragger'])).toBe(81);
    expect(overall(flat, ['top-fragger', 'mvp'])).toBe(83);
    const max = { kil: 99, dmg: 99, plc: 99, ast: 99, sur: 99, con: 99 };
    expect(overall(max, ['mvp'])).toBe(99);
    expect(awardBonus([])).toBe(0);
  });

  it('curves OVR by pool rank onto the tier cut-offs', () => {
    const pool = Array.from({ length: 101 }, (_, i) => 50 + i * 0.1);
    const curved = curveOverall(pool);
    expect(curved[0]).toBe(45);
    expect(curved[35]).toBe(65);
    expect(curved[65]).toBe(75);
    expect(curved[90]).toBe(85);
    expect(curved[100]).toBe(97);
    // About the top 10% land in Elite (84.6 rounds up, so 11-12 of 101).
    const elite = curved.filter(o => o >= 85).length;
    expect(elite).toBeGreaterThanOrEqual(10);
    expect(elite).toBeLessThanOrEqual(12);
  });

  it('ranks awards MVP first', () => {
    expect(rankAwards(['most-improved', 'top-fragger', 'mvp'])).toEqual(['mvp', 'top-fragger', 'most-improved']);
  });

  it('puts tier cut-offs at 65, 75 and 85', () => {
    expect(tierFor(64)).toBe('bronze');
    expect(tierFor(65)).toBe('silver');
    expect(tierFor(75)).toBe('gold');
    expect(tierFor(84)).toBe('gold');
    expect(tierFor(85)).toBe('elite');
  });
});

describe('VUT season builder', () => {
  const row = (playerId: string, kills: number, placement: number, extra: Partial<VutMatchRow> = {}): VutMatchRow => ({
    playerId, name: `P${playerId}`, team: `T${playerId}`, legend: 'wraith',
    kills, damage: kills * 250, assists: 1, knockdowns: kills, placement, survivalTime: 1000 - placement * 40,
    ...extra,
  });

  function season(matchesFor3: number) {
    const acc = new VutSeasonAccumulator();
    for (let m = 0; m < 12; m++) {
      const rows = [row('1', 6, 1), row('2', 3, 5), row('3', 1, 12, { legend: m % 3 ? 'bangalore' : 'lifeline' })];
      acc.addMatch({ setId: `s${Math.floor(m / 6)}`, date: '2026-10-01', rows: m < matchesFor3 ? rows : rows.slice(0, 2) });
    }
    return acc;
  }

  it('only cards players over the match threshold and lists the rest', () => {
    const file = season(5).build({ track: 'open', season: 's', label: 'S', final: true, minMatches: 12, minSets: 0 });
    expect(file.cards.map(c => c.playerId)).toEqual(['1', '2']);
    expect(file.ineligible).toEqual([{ playerId: '3', name: 'P3', matches: 5, sets: 1 }]);
  });

  it('rates the stronger player higher and gives them MVP and Top Fragger', () => {
    const file = season(12).build({ track: 'open', season: 's', label: 'S', final: true, minMatches: 12, minSets: 0 });
    const [first, , last] = file.cards;
    expect(first.playerId).toBe('1');
    expect(first.awards).toEqual(['mvp', 'top-fragger']);
    expect(first.ovr).toBeGreaterThan(last.ovr);
    expect(first.raw).toMatchObject({ matches: 12, sets: 2, kills: 72, wins: 12, avgPlacement: 1 });
    expect(first.raw.best).toEqual({ kills: 6, damage: 1500, placement: 1, date: '2026-10-01' });
    expect(last.legend).toBe('bangalore');
  });

  it('marks league champions and the biggest improver', () => {
    const file = season(12).build({
      track: 'league', season: 's', label: 'S', final: true, minMatches: 0, minSets: 2,
      champions: new Set(['2']),
      previousOvr: new Map([['2', 50], ['3', 20]]),
    });
    const byId = Object.fromEntries(file.cards.map(c => [c.playerId, c]));
    expect(byId['2'].awards).toContain('champion');
    expect(byId['3'].awards).toEqual(['most-improved']);
    expect(file.cards.every(c => c.id === `league:s:${c.playerId}`)).toBe(true);
  });
});

describe('mainDivision', () => {
  it('picks the division with the most matches', () => {
    const counts = new Map([['1', 3], ['2', 8]]);
    const last = new Map([['1', '2026-05-01'], ['2', '2026-03-01']]);
    expect(mainDivision(counts, last)).toBe('2');
  });

  it('breaks ties toward the division played most recently', () => {
    const counts = new Map([['1', 6], ['3', 6]]);
    const last = new Map([['1', '2026-03-01'], ['3', '2026-04-12']]);
    expect(mainDivision(counts, last)).toBe('3');
  });

  it('is null with no divisions', () => {
    expect(mainDivision(new Map(), new Map())).toBeNull();
  });
});
