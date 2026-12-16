import type { LobbyBoardTeam, LobbyClaim, LobbyPlacement } from '@vesa-gg/core/web';
import { buildLayout, describeLogEntry, dropIndex, dropSpot, exportRows, toCsv, toTsv, undoableIds } from './lobby-board-layout';
import type { LiveLogEntry } from '../services/lobby-board.service';

const team = (teamId: string, combinedElo: number | null, eligible = true): LobbyBoardTeam => ({
  teamId,
  teamName: teamId.toUpperCase(),
  teamStatus: eligible ? 'pending' : 'dropped',
  reviewStatus: 'accepted',
  affinityScore: null,
  eligible,
  combinedElo,
  eloKnown: combinedElo === null ? 0 : 3,
  players: [],
  submittedAt: '2026-12-01T00:00:00Z',
});

const placed = (teamId: string, lobby: number, rank: number): LobbyPlacement => ({
  teamId,
  lobby,
  rank,
  placedByName: 'Alice',
  updatedAt: '2026-12-16T00:00:00Z',
});

const NOW = new Date('2026-12-16T05:00:00Z').getTime();

describe('buildLayout', () => {
  const teams = [team('a', 9000), team('b', 8000), team('c', 7000), team('d', null), team('gone', 9999, false)];

  it('sorts placed teams by rank and the rest strongest first', () => {
    const layout = buildLayout(teams, 2, [placed('c', 1, 1), placed('a', 1, 2)], [], [], NOW, 'me');
    expect(layout.lobbies[0].cards.map(card => card.team.teamId)).toEqual(['c', 'a']);
    expect(layout.lobbies[0].averageElo).toBe(8000);
    expect(layout.lobbies[1].cards).toEqual([]);
    expect(layout.unsorted.map(card => card.team.teamId)).toEqual(['b', 'd']);
    expect(layout.ineligible.map(card => card.team.teamId)).toEqual(['gone']);
  });

  it('shows a sent move before the stream has it', () => {
    const layout = buildLayout(
      teams,
      2,
      [placed('a', 1, 1024)],
      [],
      [{ teamId: 'b', lobby: 1, rank: 0 }, { teamId: 'a', lobby: null, rank: 0 }],
      NOW,
      'me',
    );
    expect(layout.lobbies[0].cards.map(card => [card.team.teamId, card.pending])).toEqual([['b', true]]);
    expect(layout.unsorted.map(card => card.team.teamId)).toContain('a');
  });

  it('marks live claims by others and by me, and ignores lapsed ones', () => {
    const claims: LobbyClaim[] = [
      { teamId: 'a', claimedByDiscordId: 'bob', claimedByName: 'Bob', expiresAt: '2026-12-16T05:00:20Z' },
      { teamId: 'b', claimedByDiscordId: 'me', claimedByName: 'Me', expiresAt: '2026-12-16T05:00:20Z' },
      { teamId: 'c', claimedByDiscordId: 'bob', claimedByName: 'Bob', expiresAt: '2026-12-16T04:59:59Z' },
    ];
    const layout = buildLayout(teams, 1, [], claims, [], NOW, 'me');
    const byId = new Map(layout.unsorted.map(card => [card.team.teamId, card]));
    expect(byId.get('a')).toMatchObject({ heldBy: 'Bob', heldByMe: false });
    expect(byId.get('b')).toMatchObject({ heldBy: null, heldByMe: true });
    expect(byId.get('c')).toMatchObject({ heldBy: null, heldByMe: false });
  });

  it('keeps a team whose lobby was just removed visible in the last lobby', () => {
    const layout = buildLayout(teams, 1, [placed('a', 3, 1)], [], [], NOW, 'me');
    expect(layout.lobbies[0].cards.map(card => card.team.teamId)).toEqual(['a']);
  });
});

describe('dropIndex and dropSpot', () => {
  const column = [
    { team: { teamId: 'a' }, rank: 1024 },
    { team: { teamId: 'b' }, rank: 2048 },
    { team: { teamId: 'c' }, rank: 3072 },
  ];

  it('puts the team before a card in its top half and after it in the bottom half', () => {
    expect(dropIndex(column, 'x', 'b', true)).toBe(1);
    expect(dropIndex(column, 'x', 'b', false)).toBe(2);
  });

  it('counts the column without the dragged team', () => {
    // Dragging a down below b: the column is [b, c], so after b is index 1.
    expect(dropIndex(column, 'a', 'b', false)).toBe(1);
  });

  it('names the neighbours and guesses a rank between them', () => {
    expect(dropSpot(column, 'x', 1)).toEqual({ afterTeamId: 'a', beforeTeamId: 'b', rank: 1536 });
    expect(dropSpot(column, 'x', 0)).toEqual({ afterTeamId: null, beforeTeamId: 'a', rank: 0 });
    expect(dropSpot(column, 'x', 3)).toEqual({ afterTeamId: 'c', beforeTeamId: null, rank: 4096 });
    expect(dropSpot([], 'x', 0)).toEqual({ afterTeamId: null, beforeTeamId: null, rank: 1024 });
  });

  it('moves within a column relative to the others', () => {
    expect(dropSpot(column, 'a', 2)).toEqual({ afterTeamId: 'c', beforeTeamId: null, rank: 4096 });
  });
});

describe('activity log', () => {
  const entry = (overrides: Partial<LiveLogEntry>): LiveLogEntry => ({
    id: 'id',
    action: 'move',
    teamId: 't',
    teamName: 'Alpha',
    fromLobby: null,
    toLobby: 2,
    details: null,
    undoesId: null,
    actorName: 'Alice',
    createdAt: '2026-12-16T05:00:00Z',
    ...overrides,
  });

  it('reads moves and board changes', () => {
    expect(describeLogEntry(entry({}))).toBe('moved Alpha: Unsorted → Lobby 2');
    expect(describeLogEntry(entry({ action: 'seed', details: { placed: 40, lobbyCount: 2, lobbySize: 20 } }))).toBe(
      'seeded 40 teams by ELO into 2 lobbies of 20',
    );
    expect(describeLogEntry(entry({ action: 'publish', details: { unsorted: 3 } }))).toBe(
      'published the lobbies (3 teams left unsorted)',
    );
  });

  it('offers undo only for moves nobody has undone', () => {
    const log = [
      entry({ id: 'undo-1', action: 'undo', undoesId: 'move-1' }),
      entry({ id: 'move-1' }),
      entry({ id: 'move-2' }),
      entry({ id: 'seed-1', action: 'seed' }),
    ];
    expect([...undoableIds(log)].sort()).toEqual(['move-2', 'undo-1']);
  });
});

describe('export', () => {
  const withPlayers = (teamId: string, elo: number | null): LobbyBoardTeam => ({
    ...team(teamId, elo),
    players: [1, 2, 3].map(n => ({
      playerId: `${teamId}${n}`,
      displayName: `${teamId.toUpperCase()} P${n}`,
      discordId: `10000000000000000${n}`,
      elo: null,
      apexRank: null,
      platform: null,
      prevSeasonDivision: null,
    })),
  });
  const teams = [withPlayers('a', 9000), withPlayers('b', 8000), withPlayers('c', null)];
  const layout = buildLayout(teams, 2, [placed('b', 1, 1), placed('a', 1, 2), placed('c', 2, 1)], [], [], NOW, null);

  it('lists each lobby in board order, or one lobby', () => {
    const all = exportRows(layout.lobbies, null);
    expect(all.map(row => row.slice(0, 4))).toEqual([
      ['1', '1', 'B', '8000'],
      ['1', '2', 'A', '9000'],
      ['2', '1', 'C', ''],
    ]);
    expect(all[0].slice(4, 6)).toEqual(['B P1', '100000000000000001']);
    expect(exportRows(layout.lobbies, 2).map(row => row[2])).toEqual(['C']);
  });

  it('keeps names from breaking or running as formulas', () => {
    expect(toTsv([['a\tb', 'c']])).toBe('a b\tc');
    expect(toCsv([['=HYPERLINK("x")', 'Team, Inc', '100000000000000001']])).toBe(
      `"'=HYPERLINK(""x"")","Team, Inc","100000000000000001"\r\n`,
    );
  });
});
