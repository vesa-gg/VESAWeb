import type {
  BoardLobby,
  LobbyBoardLogEntry,
  LobbyBoardTeam,
  LobbyClaim,
  LobbyPlacement,
  TeamList,
} from '@vesa-gg/core/web';

/**
 * Pure helpers for the lobby board page: which team sits where, what a drop
 * means, how the activity log reads and what gets copied. Kept apart from
 * the component so they can be tested without a browser.
 */

/** A team the page shows, with where it sits and who (if anyone) holds it. */
export interface BoardCard {
  team: LobbyBoardTeam;
  /** Null when the team isn't in a lobby. */
  lobbyId: string | null;
  rank: number | null;
  /** The list it's in while it isn't in a lobby, or goes back to. */
  list: TeamList;
  /** Someone else's live claim, or null. */
  heldBy: string | null;
  /** The signed-in admin's own live claim. */
  heldByMe: boolean;
  /** A move this browser sent that the live board hasn't shown yet. */
  pending: boolean;
}

export interface LobbyColumn extends BoardLobby {
  cards: BoardCard[];
  /** Average combined ELO of the teams with one, or null. */
  averageElo: number | null;
}

export interface BoardLayout {
  /** Teams not in a lobby, in signup order. */
  lists: Record<TeamList, BoardCard[]>;
  /** Strongest first. */
  lobbies: LobbyColumn[];
}

/** A move this browser has sent and is showing before the live board confirms it. */
export interface PendingMove {
  teamId: string;
  lobbyId: string | null;
  rank: number;
}

export const LIST_LABELS: Record<TeamList, string> = {
  unsorted: 'Unsorted',
  waitlist: 'Waitlist',
  pending: 'Pending',
  rejected: 'Rejected',
  dropped: 'Dropped',
};

/** Which list a team belongs to: core's teamList. */
export function teamList(team: Pick<LobbyBoardTeam, 'teamStatus' | 'reviewStatus'>): TeamList {
  if (team.teamStatus === 'dropped') return 'dropped';
  switch (team.reviewStatus) {
    case 'waitlisted':
      return 'waitlist';
    case 'pending':
    case 'rejected':
      return team.reviewStatus;
    default:
      return 'unsorted';
  }
}

/** Whether a team in this list can be put in a lobby: core's isPlaceable. */
export function isPlaceable(list: TeamList): boolean {
  return list !== 'rejected' && list !== 'dropped';
}

/** The claims that haven't run out, apart from the layout so that only this needs the time. */
export function liveClaims(claims: LobbyClaim[], now: number): LobbyClaim[] {
  return claims.filter((claim) => new Date(claim.expiresAt).getTime() > now);
}

/**
 * Where everything sits. `pending` moves are laid over the live placements
 * so a drop shows at once; `rank` there only needs to order the team among
 * its new neighbours. Cards that are the same as in the `previous` layout are
 * the same objects, so only the others are drawn again.
 */
export function buildLayout(
  teams: LobbyBoardTeam[],
  lobbies: BoardLobby[],
  placements: LobbyPlacement[],
  claims: LobbyClaim[],
  pending: PendingMove[],
  myDiscordId: string | null,
  previous: BoardLayout | null = null,
): BoardLayout {
  const where = new Map<string, { lobbyId: string | null; rank: number; pending: boolean }>();
  for (const { teamId, lobbyId, rank } of placements) {
    where.set(teamId, { lobbyId, rank, pending: false });
  }
  for (const { teamId, lobbyId, rank } of pending) {
    where.set(teamId, { lobbyId, rank, pending: true });
  }
  const claimOf = new Map(claims.map((claim) => [claim.teamId, claim]));
  const before = new Map(previous ? allCards(previous).map((card) => [card.team.teamId, card]) : []);

  const columns: LobbyColumn[] = lobbies.map((lobby) => ({ ...lobby, cards: [], averageElo: null }));
  const columnById = new Map(columns.map((column) => [column.lobbyId, column]));
  const lists: BoardLayout['lists'] = { unsorted: [], waitlist: [], pending: [], rejected: [], dropped: [] };
  for (const team of [...teams].sort(bySignup)) {
    const spot = where.get(team.teamId);
    const claim = claimOf.get(team.teamId);
    const column = spot?.lobbyId ? columnById.get(spot.lobbyId) : undefined;
    const list = teamList(team);
    const card: BoardCard = {
      team,
      lobbyId: column?.lobbyId ?? null,
      rank: column ? spot!.rank : null,
      list,
      heldBy: claim && claim.claimedByDiscordId !== myDiscordId ? claim.claimedByName : null,
      heldByMe: !!claim && claim.claimedByDiscordId === myDiscordId,
      pending: spot?.pending ?? false,
    };
    const same = before.get(team.teamId);
    (column?.cards ?? lists[list]).push(same && sameCard(same, card) ? same : card);
  }
  for (const column of columns) {
    column.cards.sort((a, b) => a.rank! - b.rank! || (a.team.teamId < b.team.teamId ? -1 : 1));
    column.averageElo = averageElo(column.cards);
  }
  return { lists, lobbies: columns };
}

function allCards({ lists, lobbies }: BoardLayout): BoardCard[] {
  return [...Object.values(lists).flat(), ...lobbies.flatMap((column) => column.cards)];
}

function sameCard(a: BoardCard, b: BoardCard): boolean {
  return (Object.keys(b) as (keyof BoardCard)[]).every((key) => a[key] === b[key]);
}

/**
 * Signup order: first to sign up first. The lists aren't sorted by ELO,
 * since ELO is often not filled in when sorting starts.
 */
function bySignup(a: LobbyBoardTeam, b: LobbyBoardTeam): number {
  return a.submittedAt.localeCompare(b.submittedAt) || a.teamName.localeCompare(b.teamName);
}

/**
 * The lobby whose average ELO is closest to the team's, as a hint for
 * filling a spot from the waitlist. Null when the team's ELO is unknown or
 * no lobby has an average yet.
 */
export function closestLobby(team: { combinedElo: number | null }, lobbies: LobbyColumn[]): LobbyColumn | null {
  if (team.combinedElo === null) return null;
  let best: { column: LobbyColumn; gap: number } | null = null;
  for (const column of lobbies) {
    if (column.averageElo === null) continue;
    const gap = Math.abs(column.averageElo - team.combinedElo);
    if (!best || gap < best.gap) best = { column, gap };
  }
  return best?.column ?? null;
}

/** Teams in an Apex custom lobby (core's LOBBY_SIZE). */
export const LOBBY_SIZE = 20;
/** Core's MAX_LOBBIES. */
export const MAX_LOBBIES = 50;

/** One lobby per 20 accepted or pending teams: core's suggestedLobbyCount. */
export function suggestedLobbyCount(teams: Pick<LobbyBoardTeam, 'teamStatus' | 'reviewStatus'>[]): number {
  const counted = teams.filter((team) => ['unsorted', 'pending'].includes(teamList(team))).length;
  return Math.min(MAX_LOBBIES, Math.max(1, Math.floor(counted / LOBBY_SIZE)));
}

/**
 * Lobby counts around the current one, for Head of League to choose from:
 * how many spots each gives and how many of the teams that signed up (except
 * dropped and rejected ones) would be left waiting.
 */
export function lobbyCountOptions(signedUp: number, current: number): { lobbies: number; spots: number; waiting: number }[] {
  const full = Math.max(1, Math.floor(signedUp / LOBBY_SIZE));
  const from = Math.max(1, Math.min(current, full) - 2);
  const to = Math.min(MAX_LOBBIES, Math.max(current, full) + 1);
  const options = [];
  for (let lobbies = from; lobbies <= to; lobbies++) {
    const spots = lobbies * LOBBY_SIZE;
    options.push({ lobbies, spots, waiting: Math.max(0, signedUp - spots) });
  }
  return options;
}

function averageElo(cards: BoardCard[]): number | null {
  const elos = cards.map(card => card.team.combinedElo).filter((elo): elo is number => elo !== null);
  return elos.length ? Math.round(elos.reduce((sum, elo) => sum + elo, 0) / elos.length) : null;
}

/**
 * The neighbours of a drop at `index` in a column (the index the dragged
 * team should end up at, counting the column without it), plus a rank for
 * showing it there before the server answers.
 */
export function dropSpot(
  column: { team: { teamId: string }; rank: number | null }[],
  draggedTeamId: string,
  index: number,
): { afterTeamId: string | null; beforeTeamId: string | null; rank: number } {
  const others = column.filter(card => card.team.teamId !== draggedTeamId);
  const at = Math.max(0, Math.min(index, others.length));
  const after = at > 0 ? others[at - 1] : null;
  const before = at < others.length ? others[at] : null;
  const afterRank = after?.rank ?? null;
  const beforeRank = before?.rank ?? null;
  let rank: number;
  if (afterRank === null && beforeRank === null) rank = 1024;
  else if (afterRank === null) rank = beforeRank! - 1024;
  else if (beforeRank === null) rank = afterRank + 1024;
  else rank = (afterRank + beforeRank) / 2;
  return {
    afterTeamId: after?.team.teamId ?? null,
    beforeTeamId: before?.team.teamId ?? null,
    rank,
  };
}

/**
 * Where a drop on a card puts the dragged team: before the card when the
 * pointer is in its top half, after it otherwise. On its own card it stays
 * where it is. Returns the index among the column without the dragged team.
 */
export function dropIndex(
  column: { team: { teamId: string } }[],
  draggedTeamId: string,
  targetTeamId: string,
  pointerInTopHalf: boolean,
): number {
  if (targetTeamId === draggedTeamId) {
    const own = column.findIndex(card => card.team.teamId === draggedTeamId);
    if (own >= 0) return own;
  }
  const others = column.filter(card => card.team.teamId !== draggedTeamId);
  const target = others.findIndex(card => card.team.teamId === targetTeamId);
  if (target < 0) return others.length;
  return pointerInTopHalf ? target : target + 1;
}

/** 1st, 2nd, 3rd, 4th… 11th, 21st. */
export function ordinal(n: number): string {
  const suffix = { one: 'st', two: 'nd', few: 'rd' }[new Intl.PluralRules('en', { type: 'ordinal' }).select(n) as string] ?? 'th';
  return `${n}${suffix}`;
}

const NO_LOBBY = 'no lobby';

/** One line for the activity log. */
export function describeLogEntry(entry: LobbyBoardLogEntry): string {
  const team = entry.teamName ?? 'a team';
  const details = entry.details ?? {};
  const to = entry.toLobbyName ?? NO_LOBBY;
  switch (entry.action) {
    case 'move':
      return `moved ${team}: ${entry.fromLobbyName ?? NO_LOBBY} → ${to}`;
    case 'undo':
      return `undid a move of ${team}: back to ${to}`;
    case 'seed': {
      const left = Number(details['left'] ?? 0);
      const by = details['by'] === 'previousDivision' ? 'previous division' : 'ELO';
      return `seeded ${details['placed'] ?? 'the'} teams by ${by} into ${plural(Number(details['lobbyCount'] ?? 0), 'lobby', 'lobbies')}${
        left > 0 ? ` (${plural(left, 'team', 'teams')} didn't fit)` : ''
      }`;
    }
    case 'round': {
      if (!details['from']) return 'started sorting';
      const leftOut = Array.isArray(details['leftOut']) ? (details['leftOut'] as string[]) : [];
      return `started this round from ${details['from']}${
        leftOut.length ? ` (without ${leftOut.join(', ')}: dropped or rejected)` : ''
      }`;
    }
    case 'lobbies':
      return describeLobbyChange(details);
    case 'publish': {
      const unsorted = Number(details['unsorted'] ?? 0);
      return unsorted > 0
        ? `published the lobbies (${plural(unsorted, 'accepted team', 'accepted teams')} left unsorted)`
        : 'published the lobbies';
    }
    case 'reopen':
      return 'reopened the lobbies for changes';
  }
}

function describeLobbyChange(details: Record<string, unknown>): string {
  const name = details['name'];
  switch (details['change']) {
    case 'count':
      return `changed the lobby count from ${details['from']} to ${details['to']}`;
    case 'add':
      return `added ${name}`;
    case 'remove':
      return `removed ${name}`;
    case 'move':
      return `moved ${name} ${details['direction']}`;
    case 'edit': {
      const changes = [
        details['newName'] ? `renamed ${name} to ${details['newName']}` : null,
        details['division'] ? `set ${details['newName'] ?? name} to count as ${divisionLabel(String(details['division']))}` : null,
      ].filter((change) => change !== null);
      return changes.join(' and ');
    }
    default:
      return 'changed the lobbies';
  }
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Division2" as people read it. */
export function divisionLabel(division: string): string {
  return division.replace(/^Division(\d)/, 'Division $1');
}

/**
 * Log entries to offer undo for: moves and undos nobody has undone, whose
 * team is still where they put it. Core checks the same.
 */
export function undoableIds(log: LobbyBoardLogEntry[], placements: LobbyPlacement[]): Set<string> {
  const undone = new Set(log.map((entry) => entry.undoesId));
  const placed = new Map(placements.map((placement) => [placement.teamId, placement]));
  return new Set(
    log
      .filter((entry) => {
        if ((entry.action !== 'move' && entry.action !== 'undo') || !entry.teamId || undone.has(entry.id)) return false;
        const now = placed.get(entry.teamId);
        return (now?.lobbyId ?? null) === entry.toLobbyId && (now?.rank ?? null) === entry.toRank;
      })
      .map((entry) => entry.id),
  );
}

/** "just now", "5m ago", "2h ago", else the date. */
export function timeAgo(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const EXPORT_HEADERS = [
  'Lobby',
  'Seed',
  'Team',
  'Combined ELO',
  'Player 1',
  'Player 1 Discord ID',
  'Player 2',
  'Player 2 Discord ID',
  'Player 3',
  'Player 3 Discord ID',
];

/**
 * One row per team for the export: lobby, its place in the lobby (1 = top),
 * team, combined ELO and the three players.
 */
export function exportRows(lobbies: LobbyColumn[]): string[][] {
  return lobbies.flatMap((column) =>
    column.cards.map(({ team }, i) => [
      column.name,
      String(i + 1),
      team.teamName,
      team.combinedElo === null ? '' : String(team.combinedElo),
      ...[0, 1, 2].flatMap((slot) => {
        const player = team.players[slot];
        return [player?.displayName ?? '', player?.discordId ?? ''];
      }),
    ]),
  );
}

/** The export with its header row, with or without the ELO column. */
export function exportTable(lobbies: LobbyColumn[], withElo: boolean): string[][] {
  const elo = EXPORT_HEADERS.indexOf('Combined ELO');
  return [EXPORT_HEADERS, ...exportRows(lobbies)].map((row) => (withElo ? row : row.filter((_, i) => i !== elo)));
}

/** A cell a spreadsheet would run as a formula gets a leading apostrophe, so a team name can't be one. */
function withoutFormula(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
}

/**
 * Tab-separated, for pasting into Google Sheets. Tabs and newlines in names
 * become spaces. Discord IDs get a leading apostrophe too, which Sheets
 * hides: they have more digits than it keeps in a number.
 */
export function toTsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => (/^\d{15,}$/.test(cell) ? `'${cell}` : withoutFormula(cell.replace(/[\t\r\n]+/g, ' '))))
        .join('\t'),
    )
    .join('\n');
}

/**
 * CSV for a download. Discord IDs are written as ="123": a spreadsheet reads
 * a plain or quoted one as a number and rounds it, and this way the cell shows,
 * and copies as, just the ID.
 */
export function toCsv(rows: string[][]): string {
  const cell = (value: string) => {
    const safe = /^\d{15,}$/.test(value) ? `="${value}"` : withoutFormula(value);
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Discord's limit on a command's text. */
const MAX_COMMAND_TEXT = 6000;

export interface RoleAssignList {
  /** Discord IDs separated by spaces, each part short enough for one command. */
  parts: string[];
  /** How many different players those are. */
  players: number;
  /** Players left out because they have no Discord ID. */
  missing: string[];
}

/** The players in these lobbies, for the bot's /role-assign command. A player on two teams is in it once. */
export function roleAssignList(lobbies: LobbyColumn[], maxLength = MAX_COMMAND_TEXT): RoleAssignList {
  const players = lobbies.flatMap((lobby) => lobby.cards.flatMap(({ team }) => team.players));
  const ids = [...new Set(players.map((player) => player.discordId?.trim()).filter((id) => !!id))];
  const parts: string[] = [];
  for (const id of ids) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + 1 + id.length < maxLength) parts[parts.length - 1] = `${last} ${id}`;
    else parts.push(id);
  }
  const missing = players.filter((player) => !player.discordId?.trim()).map((player) => player.displayName);
  return { parts, players: ids.length, missing: [...new Set(missing)] };
}
