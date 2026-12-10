import {
  addLobby,
  boardAsText,
  createBoard,
  lobbyOf,
  lobbyStats,
  moveTeam,
  movePlayer,
  movedTeamCount,
  removeLastLobby,
  teamMissing,
  teamRating,
  WAIT_LIST_ID,
  type ScrimSeeding,
  type SeedingTeam,
} from './lobby-board';

const team = (key: string, lobby: number | null, elos: (number | undefined)[], mmrs: (number | undefined)[] = []): SeedingTeam => ({
  key,
  teamName: `Team ${key}`,
  signedUpAt: '2026-12-10T00:00:00.000Z',
  players: elos.map((elo, i) => ({
    id: `${key}-${i}`,
    discordId: `d-${key}-${i}`,
    displayName: `${key} ${i}`,
    overstatId: `o-${key}-${i}`,
    elo,
    mmr: mmrs[i],
  })),
  elo: 0,
  missingElo: false,
  mmr: 0,
  missingMmr: false,
  lobby,
});

const seeding: ScrimSeeding = {
  scrim: { id: 's', discordChannel: 'c', dateTime: '2026-12-11T01:00:00.000Z', scrimType: 'regular' },
  lobbySize: 2,
  lobbyCount: 2,
  seededBy: 'elo',
  teams: [
    team('D', 1, [1700, undefined, 1700], [0.6, 0.6, 0.6]),
    team('B', 1, [1800, 1800, 1800]),
    team('E', 2, [1600, 1600, 1600], [0.5, 0.5, 0.5]),
    team('A', 2, [1500, 1500, 1500], [0.4, 0.4, 0.4]),
  ],
  waitList: [team('C', null, [1400, 1400, 1400])],
};

describe('lobby board', () => {
  it('builds lobbies and the wait list from the suggested seeding', () => {
    const board = createBoard(seeding);
    expect(board.lobbies.map((l) => [l.id, l.teams.map((t) => t.key)])).toEqual([
      ['1', ['D', 'B']],
      ['2', ['E', 'A']],
    ]);
    expect(board.waitList.teams.map((t) => t.key)).toEqual(['C']);
    expect(movedTeamCount(board)).toBe(0);
  });

  it('moves a team between lobbies and to the wait list', () => {
    let board = createBoard(seeding);
    board = moveTeam(board, 'D', '2', 'A');
    expect(board.lobbies[0].teams.map((t) => t.key)).toEqual(['B']);
    expect(board.lobbies[1].teams.map((t) => t.key)).toEqual(['E', 'D', 'A']);
    expect(lobbyOf(board, 'D')).toBe('2');

    board = moveTeam(board, 'C', '1');
    board = moveTeam(board, 'A', WAIT_LIST_ID);
    expect(board.lobbies[0].teams.map((t) => t.key)).toEqual(['B', 'C']);
    expect(board.waitList.teams.map((t) => t.key)).toEqual(['A']);
    expect(movedTeamCount(board)).toBe(3);
  });

  it('ignores moves of unknown teams or to unknown lobbies', () => {
    const board = createBoard(seeding);
    expect(moveTeam(board, 'nope', '1')).toBe(board);
    expect(moveTeam(board, 'D', '9')).toBe(board);
  });

  it('flags teams and lobbies missing ELO or MMR', () => {
    const board = createBoard(seeding);
    const [d, b] = board.lobbies[0].teams;
    expect(teamRating(d, 'elo')).toEqual({ average: 1700, missing: 1 });
    expect(teamMissing(d, 'elo')).toBe(true);
    expect(teamMissing(d, 'mmr')).toBe(false);
    expect(teamMissing(b, 'mmr')).toBe(true);

    const stats = lobbyStats(board.lobbies[0], board.lobbySize);
    expect(stats).toMatchObject({
      teams: 2,
      overCapacity: false,
      teamsMissingElo: 1,
      teamsMissingMmr: 1,
      elo: { average: 1750, min: 1700, max: 1800, spread: 100, missing: 1 },
      mmr: { average: 0.6, missing: 3 },
    });
  });

  it('flags a lobby over its size, but never the wait list', () => {
    let board = moveTeam(createBoard(seeding), 'E', '1');
    expect(lobbyStats(board.lobbies[0], board.lobbySize).overCapacity).toBe(true);
    board = moveTeam(moveTeam(board, 'B', WAIT_LIST_ID), 'D', WAIT_LIST_ID);
    expect(lobbyStats(board.waitList, board.lobbySize).overCapacity).toBe(false);
  });

  it('adds lobbies and removes only an empty last one', () => {
    let board = addLobby(createBoard(seeding));
    expect(board.lobbies.map((l) => l.id)).toEqual(['1', '2', '3']);
    board = moveTeam(board, 'A', '3');
    expect(removeLastLobby(board)).toBe(board);
    board = removeLastLobby(moveTeam(board, 'A', '2'));
    expect(board.lobbies.map((l) => l.id)).toEqual(['1', '2']);
  });

  it('recomputes ratings when a player moves to another team', () => {
    const board = movePlayer(createBoard(seeding), 'D-1', 'A');
    const d = board.lobbies[0].teams.find((t) => t.key === 'D')!;
    const a = board.lobbies[1].teams.find((t) => t.key === 'A')!;
    expect(teamMissing(d, 'elo')).toBe(false);
    expect(a.players).toHaveLength(4);
    expect(teamMissing(a, 'elo')).toBe(true);
  });

  it('writes the lobbies as text', () => {
    expect(boardAsText(createBoard(seeding))).toBe(
      'Lobby 1 (2)\n1. Team D\n2. Team B\n\nLobby 2 (2)\n1. Team E\n2. Team A\n\nWait list (1)\n1. Team C',
    );
  });
});
