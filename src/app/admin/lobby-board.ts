/**
 * Scrim lobby seeding board: the suggested lobbies from the Worker's
 * `GET /api/admin/scrims/<id>/seeding` (core ScrimSeedingService), which
 * admins rearrange before posting lobbies.
 *
 * Pure and immutable: every move returns a new board. Ratings are computed
 * from a team's current players, so player moves (splitting teams, solo
 * signup events) can use the same board later; the UI only moves teams today.
 * Nothing here is saved.
 */

/** Mirrors core's ScrimSeeding / ScrimSummary (worker/src/scrim-seeding.ts). */
export interface ScrimSummary {
  id: string;
  discordChannel: string;
  dateTime: string;
  scrimType: 'regular' | 'tournament' | 'league';
  signupCount: number;
}

export interface SeedingPlayer {
  id: string;
  discordId: string;
  displayName: string;
  overstatId?: string;
  elo?: number;
  mmr?: number;
}

export interface SeedingTeam {
  key: string;
  teamName: string;
  signedUpAt: string;
  prio?: { amount: number; reasons: string };
  players: SeedingPlayer[];
  elo: number;
  missingElo: boolean;
  mmr: number;
  missingMmr: boolean;
  lobby: number | null;
}

export interface ScrimSeeding {
  scrim: Omit<ScrimSummary, 'signupCount'>;
  lobbySize: number;
  lobbyCount: number;
  seededBy: 'elo';
  teams: SeedingTeam[];
  waitList: SeedingTeam[];
  mmrError?: string;
  scrimPassWarning?: string;
}

export const WAIT_LIST_ID = 'wait';

export interface BoardTeam {
  key: string;
  teamName: string;
  prio?: { amount: number; reasons: string };
  players: SeedingPlayer[];
  /** Where the seeding put it: a lobby number, or null for the wait list. */
  suggestedLobby: number | null;
}

export interface BoardLobby {
  /** "1", "2", … or WAIT_LIST_ID. */
  id: string;
  teams: BoardTeam[];
}

export interface Board {
  lobbySize: number;
  /** Lobbies in order; the wait list is kept separately. */
  lobbies: BoardLobby[];
  waitList: BoardLobby;
}

export interface RatingSummary {
  /** Average of the known ratings; null when none are known. */
  average: number | null;
  /** Players without this rating. */
  missing: number;
}

export interface LobbyStats {
  teams: number;
  overCapacity: boolean;
  /** Average of the teams' average ELO (teams with no known ELO left out). */
  elo: RatingSummary & { min: number | null; max: number | null; spread: number | null };
  mmr: RatingSummary;
  /** Teams with at least one player missing ELO / MMR. */
  teamsMissingElo: number;
  teamsMissingMmr: number;
}

export function createBoard(seeding: ScrimSeeding): Board {
  const toTeam = (t: SeedingTeam): BoardTeam => ({
    key: t.key,
    teamName: t.teamName,
    prio: t.prio,
    players: t.players,
    suggestedLobby: t.lobby,
  });
  const lobbies: BoardLobby[] = [];
  for (let n = 1; n <= Math.max(1, seeding.lobbyCount); n++) {
    lobbies.push({ id: String(n), teams: seeding.teams.filter((t) => (t.lobby ?? 1) === n).map(toTeam) });
  }
  // A team the seeding placed past lobbyCount still needs a lobby.
  for (const t of seeding.teams) {
    if ((t.lobby ?? 1) > lobbies.length) {
      lobbies[lobbies.length - 1].teams.push(toTeam(t));
    }
  }
  return {
    lobbySize: seeding.lobbySize,
    lobbies,
    waitList: { id: WAIT_LIST_ID, teams: seeding.waitList.map(toTeam) },
  };
}

function allLobbies(board: Board): BoardLobby[] {
  return [...board.lobbies, board.waitList];
}

function withLobbies(board: Board, lobbies: BoardLobby[]): Board {
  return {
    ...board,
    lobbies: lobbies.filter((l) => l.id !== WAIT_LIST_ID),
    waitList: lobbies.find((l) => l.id === WAIT_LIST_ID)!,
  };
}

/** Where a team is now: its lobby id, or null if unknown. */
export function lobbyOf(board: Board, teamKey: string): string | null {
  return allLobbies(board).find((l) => l.teams.some((t) => t.key === teamKey))?.id ?? null;
}

/**
 * Moves a team to a lobby (or the wait list), before `beforeKey` if given,
 * else at the end. Unknown team or lobby: the board is returned unchanged.
 */
export function moveTeam(board: Board, teamKey: string, toLobbyId: string, beforeKey?: string): Board {
  const lobbies = allLobbies(board);
  const team = lobbies.flatMap((l) => l.teams).find((t) => t.key === teamKey);
  if (!team || !lobbies.some((l) => l.id === toLobbyId) || beforeKey === teamKey) {
    return board;
  }
  const next = lobbies.map((l) => {
    const teams = l.teams.filter((t) => t.key !== teamKey);
    if (l.id !== toLobbyId) {
      return { ...l, teams };
    }
    const at = beforeKey ? teams.findIndex((t) => t.key === beforeKey) : -1;
    teams.splice(at === -1 ? teams.length : at, 0, team);
    return { ...l, teams };
  });
  return withLobbies(board, next);
}

/**
 * Moves a player onto another team (for splitting teams or solo signups).
 * Not exposed in the UI yet. Unknown player or team: unchanged.
 */
export function movePlayer(board: Board, playerId: string, toTeamKey: string): Board {
  const teams = allLobbies(board).flatMap((l) => l.teams);
  const player = teams.flatMap((t) => t.players).find((p) => p.id === playerId);
  if (!player || !teams.some((t) => t.key === toTeamKey)) {
    return board;
  }
  const next = allLobbies(board).map((l) => ({
    ...l,
    teams: l.teams.map((t) => {
      const players = t.players.filter((p) => p.id !== playerId);
      return t.key === toTeamKey ? { ...t, players: [...players, player] } : { ...t, players };
    }),
  }));
  return withLobbies(board, next);
}

/** Adds an empty lobby at the end. */
export function addLobby(board: Board): Board {
  return { ...board, lobbies: [...board.lobbies, { id: String(board.lobbies.length + 1), teams: [] }] };
}

/** Removes the last lobby if it's empty; lobbies are numbered, so only the last goes. */
export function removeLastLobby(board: Board): Board {
  const last = board.lobbies[board.lobbies.length - 1];
  if (board.lobbies.length <= 1 || last.teams.length > 0) {
    return board;
  }
  return { ...board, lobbies: board.lobbies.slice(0, -1) };
}

export function teamRating(team: BoardTeam, rating: 'elo' | 'mmr'): RatingSummary {
  const known = team.players.map((p) => p[rating]).filter((v): v is number => v !== undefined && v !== null);
  return {
    average: known.length > 0 ? known.reduce((s, v) => s + v, 0) / known.length : null,
    missing: team.players.length - known.length,
  };
}

/** Whether a team needs an admin's eye: no players, or anyone missing the rating. */
export function teamMissing(team: BoardTeam, rating: 'elo' | 'mmr'): boolean {
  return team.players.length === 0 || teamRating(team, rating).missing > 0;
}

export function lobbyStats(lobby: BoardLobby, lobbySize: number): LobbyStats {
  const teamElos = lobby.teams.map((t) => teamRating(t, 'elo').average).filter((v): v is number => v !== null);
  const teamMmrs = lobby.teams.map((t) => teamRating(t, 'mmr').average).filter((v): v is number => v !== null);
  const avg = (vs: number[]) => (vs.length > 0 ? vs.reduce((s, v) => s + v, 0) / vs.length : null);
  const min = teamElos.length > 0 ? Math.min(...teamElos) : null;
  const max = teamElos.length > 0 ? Math.max(...teamElos) : null;
  return {
    teams: lobby.teams.length,
    overCapacity: lobby.id !== WAIT_LIST_ID && lobby.teams.length > lobbySize,
    elo: {
      average: avg(teamElos),
      missing: lobby.teams.reduce((s, t) => s + teamRating(t, 'elo').missing, 0),
      min,
      max,
      spread: min !== null && max !== null ? max - min : null,
    },
    mmr: {
      average: avg(teamMmrs),
      missing: lobby.teams.reduce((s, t) => s + teamRating(t, 'mmr').missing, 0),
    },
    teamsMissingElo: lobby.teams.filter((t) => teamMissing(t, 'elo')).length,
    teamsMissingMmr: lobby.teams.filter((t) => teamMissing(t, 'mmr')).length,
  };
}

/** Teams not in the lobby the seeding suggested. */
export function movedTeamCount(board: Board): number {
  return allLobbies(board).reduce(
    (count, l) =>
      count +
      l.teams.filter((t) => (t.suggestedLobby === null ? WAIT_LIST_ID : String(t.suggestedLobby)) !== l.id).length,
    0,
  );
}

/** Plain-text lobby list for pasting into Discord or a sheet. */
export function boardAsText(board: Board): string {
  const block = (title: string, lobby: BoardLobby) =>
    [`${title} (${lobby.teams.length})`, ...lobby.teams.map((t, i) => `${i + 1}. ${t.teamName}`)].join('\n');
  return [
    ...board.lobbies.map((l) => block(`Lobby ${l.id}`, l)),
    ...(board.waitList.teams.length > 0 ? [block('Wait list', board.waitList)] : []),
  ].join('\n\n');
}
