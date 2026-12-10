import { BADGE_RULES, PLAYER_BADGES, badgeByName } from './player-badges';

describe('player badges', () => {
  it('has one definition per key and name', () => {
    expect(new Set(PLAYER_BADGES.map(b => b.key)).size).toBe(PLAYER_BADGES.length);
    expect(new Set(PLAYER_BADGES.map(b => b.name)).size).toBe(PLAYER_BADGES.length);
  });

  it('looks badges up by the name stored on players', () => {
    expect(badgeByName('High Killer')?.key).toBe('high-killer');
    expect(badgeByName('Rising Star')?.key).toBe('rising-star');
    expect(badgeByName('Not a badge')).toBeUndefined();
  });

  it('states the same thresholds the rules use', () => {
    expect(badgeByName('High Killer')?.rule).toContain(`${BADGE_RULES.highKillerKillsPerGame}+ kills`);
    expect(badgeByName('Champion')?.rule).toContain('15%');
    expect(badgeByName('Veteran')?.rule).toContain(`${BADGE_RULES.veteranGames}+ games`);
    expect(badgeByName('Rising Star')?.rule).toContain(String(BADGE_RULES.risingStarMaxSeed));
    expect(badgeByName('Rising Star')?.rule).toContain(String(BADGE_RULES.risingStarMaxRank));
  });
});
