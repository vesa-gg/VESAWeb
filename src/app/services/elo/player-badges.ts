/**
 * Player badges: the single source of truth for which badges exist, the
 * rule that earns each one, and the copy shown in tooltips and the legend.
 * EloDataService.badgesFor() applies the rules; app-player-badge draws the
 * emblem for each key.
 */
export type PlayerBadgeKey = 'high-killer' | 'veteran' | 'rising-star' | 'champion';

export interface PlayerBadgeDef {
  key: PlayerBadgeKey;
  /** Display name, also the string stored on ScrimPlayer.badges. */
  name: string;
  /** What the badge says about the player. */
  meaning: string;
  /** The rule that earns it, in plain words. */
  rule: string;
}

/** Thresholds, shared by badgesFor() and the rule copy below. */
export const BADGE_RULES = {
  highKillerKillsPerGame: 2,
  veteranGames: 50,
  risingStarMaxSeed: 1520,
  /**
   * Rank, not a rating: a fixed rating bar (was 1700+) is unreachable early
   * in a season, so the top 100 had no Rising Stars for weeks. A top-100
   * rank means the same thing on day 10 and day 80.
   */
  risingStarMaxRank: 100,
  championWinRate: 0.15,
} as const;

/** In display order. */
export const PLAYER_BADGES: PlayerBadgeDef[] = [
  {
    key: 'high-killer',
    name: 'High Killer',
    meaning: 'Wins fights.',
    rule: `${BADGE_RULES.highKillerKillsPerGame}+ kills per game this season`,
  },
  {
    key: 'champion',
    name: 'Champion',
    meaning: 'Closes out games.',
    rule: `Wins ${Math.round(BADGE_RULES.championWinRate * 100)}%+ of games this season`,
  },
  {
    key: 'veteran',
    name: 'Veteran',
    meaning: 'Shows up night after night.',
    rule: `${BADGE_RULES.veteranGames}+ games played this season`,
  },
  {
    key: 'rising-star',
    name: 'Rising Star',
    meaning: 'Climbed from an average start.',
    rule: `Started the season at ${BADGE_RULES.risingStarMaxSeed} or below, now in the top ${BADGE_RULES.risingStarMaxRank}`,
  },
];

export function badgeByName(name: string): PlayerBadgeDef | undefined {
  return PLAYER_BADGES.find(b => b.name === name);
}
