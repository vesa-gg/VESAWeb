import { computeLegendBans, legendBansEnforced, legendDisplayName } from './legend-bans';

describe('legend bans', () => {
  it('names legends', () => {
    expect(legendDisplayName('madmaggie')).toBe('Mad Maggie');
    expect(legendDisplayName('crypto')).toBe('Crypto');
    expect(legendDisplayName('Mad maggie')).toBe('Mad Maggie');
  });

  it('matches player legend names to ban ids', () => {
    const states = computeLegendBans([
      { gameNumber: 1, legendBan: 'madmaggie', picked: ['Mad Maggie'] },
      { gameNumber: 2, legendBan: 'seer', picked: ['Seer'] },
    ]);
    expect(states[1].banned).toEqual(['madmaggie']);
    expect(legendBansEnforced(states)).toBe(true);
  });

  it('spots sets that did not enforce bans', () => {
    const states = computeLegendBans([
      { gameNumber: 1, legendBan: 'crypto', picked: ['crypto'] },
      { gameNumber: 2, legendBan: 'crypto', picked: ['crypto'] },
    ]);
    expect(legendBansEnforced(states)).toBe(false);
    expect(legendBansEnforced([])).toBe(false);
  });

  it('accumulates bans across the set', () => {
    const states = computeLegendBans([
      { gameNumber: 2, legendBan: 'alter', picked: ['alter', 'seer'] },
      { gameNumber: 1, legendBan: 'crypto', legendBanPicks: 19, picked: ['crypto', 'alter'] },
      { gameNumber: 3, legendBan: 'seer', picked: ['seer', 'wattson'] },
    ]);
    expect(states).toEqual([
      { gameNumber: 1, banned: [], unbanned: [], banAfter: 'crypto', banAfterPicks: 19 },
      { gameNumber: 2, banned: ['crypto'], unbanned: [], banAfter: 'alter', banAfterPicks: undefined },
      { gameNumber: 3, banned: ['crypto', 'alter'], unbanned: [], banAfter: 'seer', banAfterPicks: undefined },
    ]);
  });

  it('treats a banned legend picked again as unbanned', () => {
    const states = computeLegendBans([
      { gameNumber: 1, legendBan: 'crypto', picked: ['crypto'] },
      { gameNumber: 2, legendBan: 'seer', picked: ['seer'] },
      { gameNumber: 3, legendBan: null, picked: ['crypto', 'wattson'] },
    ]);
    expect(states[2].banned).toEqual(['seer']);
    expect(states[2].unbanned).toEqual(['crypto']);
    expect(states[2].banAfter).toBeNull();
    expect(legendBansEnforced(states)).toBe(true);
  });
});
