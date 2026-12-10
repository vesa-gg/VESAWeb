/**
 * Legend bans in a game set: after each game, the most-picked legend is
 * banned for the rest of the set. Overstat records it per game as
 * `analytics.legendBan` (with its own tie-break and class rules applied) and
 * the picks behind it in `analytics.legendCount`.
 *
 * Apex can unban legends, e.g. when a whole class would otherwise be banned.
 * The files don't record unbans, so a legend that was banned earlier but is
 * picked again is shown as unbanned from that game on.
 *
 * Overstat records a ban for every game even when the lobby didn't enforce
 * bans (every VESA set before April 2025). legendBansEnforced tells the two
 * apart: in an enforced set, the legend banned after a game is never picked
 * in the next one.
 */

/** Overstat ids are lowercase letters only; player legends can be "Mad Maggie". */
export function legendId(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '');
}

/** Overstat ids that don't title-case cleanly. */
const LEGEND_NAMES: Record<string, string> = {
  madmaggie: 'Mad Maggie',
};

/** "madmaggie" -> "Mad Maggie", "crypto" -> "Crypto". */
export function legendDisplayName(id: string): string {
  const key = legendId(id);
  return LEGEND_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/** What one game of a set needs for ban tracking. */
export interface GameBanInput {
  gameNumber: number;
  /** Legend banned after this game, or null if none was recorded. */
  legendBan: string | null;
  /** How many players picked the banned legend this game, if known. */
  legendBanPicks?: number;
  /** Legends picked this game (Overstat ids). */
  picked: string[];
}

export interface GameBanState {
  gameNumber: number;
  /** Banned going into this game: earlier games' bans still in force. */
  banned: string[];
  /** Banned earlier but picked again this game. */
  unbanned: string[];
  /** Banned after this game for the rest of the set. */
  banAfter: string | null;
  banAfterPicks?: number;
}

/** Ban state for each game, in game order. */
export function computeLegendBans(games: GameBanInput[]): GameBanState[] {
  const inForce: string[] = [];
  return [...games]
    .sort((a, b) => a.gameNumber - b.gameNumber)
    .map(game => {
      const picked = new Set(game.picked.map(legendId));
      const unbanned = inForce.filter(l => picked.has(l));
      for (const l of unbanned) inForce.splice(inForce.indexOf(l), 1);
      const state: GameBanState = {
        gameNumber: game.gameNumber,
        banned: [...inForce],
        unbanned,
        banAfter: game.legendBan ? legendId(game.legendBan) : null,
        banAfterPicks: game.legendBanPicks,
      };
      if (state.banAfter && !inForce.includes(state.banAfter)) inForce.push(state.banAfter);
      return state;
    });
}

/**
 * Whether this set enforced bans: some ban was recorded, and no game's ban
 * was picked in the very next game.
 */
export function legendBansEnforced(states: GameBanState[]): boolean {
  if (!states.some(s => s.banAfter)) return false;
  return states.every((s, i) => {
    const prev = states[i - 1]?.banAfter;
    return !prev || !s.unbanned.includes(prev);
  });
}
