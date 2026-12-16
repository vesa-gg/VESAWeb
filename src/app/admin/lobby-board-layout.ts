import type { LobbyBoardTeam, LobbyClaim, LobbyPlacement } from '@vesa-gg/core/web';
import type { LiveLogEntry } from '../services/lobby-board.service';

/**
 * Pure helpers for the lobby sorting board page: which team sits where,
 * what a drop means, and how the activity log reads. Kept apart from the
 * component so they can be tested without a browser.
 */

/** A team the page shows, with where it sits and who (if anyone) holds it. */
export interface BoardCard {
  team: LobbyBoardTeam;
  lobby: number | null;
  rank: number | null;
  /** Someone else's live claim, or null. */
  heldBy: string | null;
  /** The signed-in admin's own live claim. */
  heldByMe: boolean;
  /** A move this browser sent that the stream hasn't shown yet. */
  pending: boolean;
}

export interface LobbyColumn {
  lobby: number;
  cards: BoardCard[];
  /** Average combined ELO of the teams with one, or null. */
  averageElo: number | null;
}

export interface BoardLayout {
  /** Eligible teams not placed yet, strongest first. */
  unsorted: BoardCard[];
  lobbies: LobbyColumn[];
  /** Ineligible teams (dropped, not accepted) that aren't placed: listed, not sortable. */
  ineligible: BoardCard[];
}

/** A move this browser has sent and is showing before the stream confirms it. */
export interface PendingMove {
  teamId: string;
  lobby: number | null;
  rank: number;
}

/**
 * Where everything sits. `pending` moves are laid over the streamed
 * placements so a drop shows at once; `rank` there only needs to order the
 * team among its new neighbours.
 */
export function buildLayout(
  teams: LobbyBoardTeam[],
  lobbyCount: number,
  placements: LobbyPlacement[],
  claims: LobbyClaim[],
  pending: PendingMove[],
  now: number,
  myDiscordId: string | null,
): BoardLayout {
  const where = new Map<string, { lobby: number | null; rank: number | null; pending: boolean }>();
  for (const p of placements) {
    where.set(p.teamId, { lobby: p.lobby, rank: p.rank, pending: false });
  }
  for (const move of pending) {
    where.set(move.teamId, { lobby: move.lobby, rank: move.lobby === null ? null : move.rank, pending: true });
  }
  const liveClaims = new Map(
    claims.filter(claim => new Date(claim.expiresAt).getTime() > now).map(claim => [claim.teamId, claim]),
  );

  const lobbies: LobbyColumn[] = Array.from({ length: lobbyCount }, (_, i) => ({
    lobby: i + 1,
    cards: [],
    averageElo: null,
  }));
  const unsorted: BoardCard[] = [];
  const ineligible: BoardCard[] = [];
  for (const team of teams) {
    const spot = where.get(team.teamId);
    const claim = liveClaims.get(team.teamId);
    const card: BoardCard = {
      team,
      lobby: spot?.lobby ?? null,
      rank: spot?.rank ?? null,
      heldBy: claim && claim.claimedByDiscordId !== myDiscordId ? claim.claimedByName : null,
      heldByMe: !!claim && claim.claimedByDiscordId === myDiscordId,
      pending: spot?.pending ?? false,
    };
    if (card.lobby !== null && card.lobby <= lobbyCount) {
      lobbies[card.lobby - 1].cards.push(card);
    } else if (card.lobby !== null) {
      // A lobby removed by someone else a moment ago: show it in the last one.
      lobbies[lobbyCount - 1]?.cards.push(card);
    } else if (team.eligible) {
      unsorted.push(card);
    } else {
      ineligible.push(card);
    }
  }
  for (const column of lobbies) {
    column.cards.sort((a, b) => a.rank! - b.rank! || (a.team.teamId < b.team.teamId ? -1 : 1));
    column.averageElo = averageElo(column.cards);
  }
  unsorted.sort(bySkill);
  ineligible.sort(bySkill);
  return { unsorted, lobbies, ineligible };
}

/** Strongest first: combined ELO, unknown last, then by name. */
export function bySkill(a: BoardCard, b: BoardCard): number {
  const ea = a.team.combinedElo;
  const eb = b.team.combinedElo;
  if (ea !== eb) {
    if (ea === null) return 1;
    if (eb === null) return -1;
    return eb - ea;
  }
  return a.team.teamName.localeCompare(b.team.teamName);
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
 * pointer is in its top half, after it otherwise. Returns the index among
 * the column without the dragged team.
 */
export function dropIndex(
  column: { team: { teamId: string } }[],
  draggedTeamId: string,
  targetTeamId: string,
  pointerInTopHalf: boolean,
): number {
  const others = column.filter(card => card.team.teamId !== draggedTeamId);
  const target = others.findIndex(card => card.team.teamId === targetTeamId);
  if (target < 0) return others.length;
  return pointerInTopHalf ? target : target + 1;
}

export function lobbyLabel(lobby: number | null): string {
  return lobby === null ? 'Unsorted' : `Lobby ${lobby}`;
}

/** One line for the activity log. */
export function describeLogEntry(entry: LiveLogEntry): string {
  const team = entry.teamName ?? 'a team';
  switch (entry.action) {
    case 'move':
      return `moved ${team}: ${lobbyLabel(entry.fromLobby)} → ${lobbyLabel(entry.toLobby)}`;
    case 'undo':
      return `undid a move of ${team}: back to ${lobbyLabel(entry.toLobby)}`;
    case 'seed': {
      const details = entry.details ?? {};
      return `seeded ${details['placed'] ?? 'the'} teams by ELO into ${details['lobbyCount'] ?? ''} lobbies of ${details['lobbySize'] ?? ''}`
        .replace(/\s+/g, ' ')
        .trim();
    }
    case 'lobbies': {
      const details = entry.details ?? {};
      return `changed the lobby count from ${details['from']} to ${details['to']}`;
    }
    case 'publish': {
      const unsorted = Number(entry.details?.['unsorted'] ?? 0);
      return unsorted > 0 ? `published the lobbies (${unsorted} teams left unsorted)` : 'published the lobbies';
    }
    case 'reopen':
      return 'reopened the lobbies for changes';
  }
}

/** Log entries that can still be offered for undo: moves and undos nobody has undone. */
export function undoableIds(log: LiveLogEntry[]): Set<string> {
  const undone = new Set(log.map(entry => entry.undoesId).filter((id): id is string => !!id));
  return new Set(
    log.filter(entry => (entry.action === 'move' || entry.action === 'undo') && !undone.has(entry.id)).map(entry => entry.id),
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
 * team, combined ELO and the three players. `lobby` null exports every lobby.
 */
export function exportRows(lobbies: LobbyColumn[], lobby: number | null): string[][] {
  const rows: string[][] = [];
  for (const column of lobbies) {
    if (lobby !== null && column.lobby !== lobby) continue;
    column.cards.forEach((card, i) => {
      const players = [0, 1, 2].flatMap(slot => {
        const player = card.team.players[slot];
        return [player?.displayName ?? '', player?.discordId ?? ''];
      });
      rows.push([
        String(column.lobby),
        String(i + 1),
        card.team.teamName,
        card.team.combinedElo === null ? '' : String(card.team.combinedElo),
        ...players,
      ]);
    });
  }
  return rows;
}

/** Tab-separated, for pasting into Google Sheets. Tabs and newlines in names become spaces. */
export function toTsv(rows: string[][]): string {
  return rows.map(row => row.map(cell => cell.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

/**
 * CSV for a download. Cells that a spreadsheet would read as a formula
 * (starting with = + - @) get a leading apostrophe, so a team name can't run
 * as one; Discord IDs are quoted so they stay text.
 */
export function toCsv(rows: string[][]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) || /^\d{15,}$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
