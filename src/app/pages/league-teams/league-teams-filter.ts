export interface SignedUpTeam {
  teamName: string;
  /** Display names. */
  players: string[];
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** Lowercase, accents stripped and whitespace collapsed, for matching. */
function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Alphabetical by team name (case- and accent-insensitive), then by players. */
export function sortTeams(teams: SignedUpTeam[]): SignedUpTeam[] {
  return [...teams].sort(
    (a, b) =>
      collator.compare(a.teamName, b.teamName) ||
      collator.compare(a.players.join('\n'), b.players.join('\n')),
  );
}

/**
 * Teams whose name or any player's name contains the query. Every word of the
 * query has to match somewhere in the team, so "scooby bozoh" finds a team
 * named Scooby Gang with a player named Bozoh. An empty query keeps every team.
 */
export function filterTeams(teams: SignedUpTeam[], query: string): SignedUpTeam[] {
  const words = normalize(query).split(' ').filter(Boolean);
  if (words.length === 0) {
    return teams;
  }
  return teams.filter((team) => {
    const haystack = [team.teamName, ...team.players].map(normalize);
    return words.every((word) => haystack.some((field) => field.includes(word)));
  });
}

/** Player names in the team that contain a word of the query, for highlighting. */
export function matchingPlayers(team: SignedUpTeam, query: string): Set<string> {
  const words = normalize(query).split(' ').filter(Boolean);
  return new Set(
    words.length === 0
      ? []
      : team.players.filter((player) => words.some((word) => normalize(player).includes(word))),
  );
}
