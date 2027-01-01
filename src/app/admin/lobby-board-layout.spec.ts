import type { BoardLobby, LobbyBoardLogEntry, LobbyBoardTeam, LobbyClaim, LobbyPlacement } from '@vesa-gg/core/web';
import * as core from '@vesa-gg/core/web';
import {
  LIST_LABELS,
  LOBBY_SIZE,
  MAX_LOBBIES,
  buildLayout,
  closestLobby,
  describeLogEntry,
  dropIndex,
  dropSpot,
  exportRows,
  exportTable,
  isPlaceable,
  liveClaims,
  lobbyCountOptions,
  ordinal,
  roleAssignList,
  suggestedLobbyCount,
  teamList,
  toCsv,
  toTsv,
  undoableIds,
} from './lobby-board-layout';

const team = (
  teamId: string,
  combinedElo: number | null,
  overrides: Partial<LobbyBoardTeam> = {},
): LobbyBoardTeam => ({
  teamId,
  teamName: teamId.toUpperCase(),
  teamStatus: 'pending',
  reviewStatus: 'accepted',
  affinityScore: null,
  combinedElo,
  eloKnown: combinedElo === null ? 0 : 3,
  averagePreviousDivision: null,
  returningPlayers: 0,
  players: [],
  submittedAt: '2026-12-01T00:00:00Z',
  teamNoDays: 'Open schedule',
  teamCompKnowledge: '',
  additionalComments: '',
  review: null,
  publishedLobbies: [],
  ...overrides,
});

/** The Nth lobby. */
const lobby = (n: number): BoardLobby => ({ lobbyId: `l${n}`, rank: n, name: `Lobby ${n}`, division: 'Division1' });

const placed = (teamId: string, n: number, rank: number): LobbyPlacement => ({
  teamId,
  lobbyId: `l${n}`,
  rank,
  placedByName: 'Alice',
  updatedAt: '2026-12-16T00:00:00Z',
});

const NOW = new Date('2026-12-16T05:00:00Z').getTime();
const ids = (cards: { team: LobbyBoardTeam }[]) => cards.map((card) => card.team.teamId);

// The page can't bundle core, so it has its own copy of these few rules.
describe('rules shared with core', () => {
  it('are the same as in core', () => {
    expect(Object.keys(LIST_LABELS)).toEqual([...core.TEAM_LISTS]);
    expect([LOBBY_SIZE, MAX_LOBBIES]).toEqual([core.LOBBY_SIZE, core.MAX_LOBBIES]);
    for (const reviewStatus of ['accepted', 'waitlisted', 'pending', 'rejected', null] as const) {
      for (const teamStatus of ['pending', 'dropped']) {
        const status = { reviewStatus, teamStatus };
        expect(teamList(status)).toBe(core.teamList(status));
        expect(isPlaceable(teamList(status))).toBe(core.isPlaceable(status));
        for (const count of [0, 19, 20, 45, 1200]) {
          const teams = Array.from({ length: count }, () => status);
          expect(suggestedLobbyCount(teams)).toBe(core.suggestedLobbyCount(teams));
        }
      }
    }
  });
});

describe('lobby counts', () => {
  it('shows spots and teams left waiting around the current count', () => {
    const options = lobbyCountOptions(185, 8);
    expect(options[0]).toEqual({ lobbies: 6, spots: 120, waiting: 65 });
    expect(options.find((o) => o.lobbies === 8)).toEqual({ lobbies: 8, spots: 160, waiting: 25 });
    expect(options.at(-1)).toEqual({ lobbies: 10, spots: 200, waiting: 0 });
    expect(lobbyCountOptions(10, 1)[0].lobbies).toBe(1);
  });

  it('suggests one per 20 accepted or pending teams', () => {
    const teams = (count: number, reviewStatus: LobbyBoardTeam['reviewStatus'], teamStatus = 'pending') =>
      Array.from({ length: count }, () => ({ reviewStatus, teamStatus }));
    expect(suggestedLobbyCount([...teams(30, 'accepted'), ...teams(15, 'pending')])).toBe(2);
    expect(
      suggestedLobbyCount([
        ...teams(30, 'accepted'),
        ...teams(40, 'waitlisted'),
        ...teams(40, 'rejected'),
        ...teams(40, 'pending', 'dropped'),
      ]),
    ).toBe(1);
    expect(suggestedLobbyCount([])).toBe(1);
    expect(suggestedLobbyCount(teams(1200, 'accepted'))).toBe(MAX_LOBBIES);
  });
});

describe('teamList', () => {
  it('groups teams by review status, with dropped teams apart', () => {
    const list = (reviewStatus: LobbyBoardTeam['reviewStatus'], teamStatus = 'pending') =>
      teamList({ reviewStatus, teamStatus });
    expect(list('accepted')).toBe('unsorted');
    expect(list(null)).toBe('unsorted');
    expect(list('waitlisted')).toBe('waitlist');
    expect(list('pending')).toBe('pending');
    expect(list('rejected')).toBe('rejected');
    expect(list('accepted', 'dropped')).toBe('dropped');
    expect(isPlaceable('pending')).toBe(true);
    expect(isPlaceable('rejected')).toBe(false);
    expect(isPlaceable('dropped')).toBe(false);
  });
});

describe('buildLayout', () => {
  const teams = [team('a', 9000), team('b', 8000), team('c', 7000), team('d', null)];

  it('lists unplaced teams by status, in signup order, not by ELO', () => {
    const on = (day: number, overrides: Partial<LobbyBoardTeam> = {}) => ({
      submittedAt: `2026-12-0${day}T00:00:00Z`,
      ...overrides,
    });
    const { lists, lobbies } = buildLayout(
      [
        team('strong-late', 9999, on(5)),
        team('weak-early', 100, on(1)),
        team('no-elo', null, on(3)),
        team('wait-late', 5000, on(4, { reviewStatus: 'waitlisted' })),
        team('wait-early', 5000, on(2, { reviewStatus: 'waitlisted' })),
        team('undecided', 5000, on(2, { reviewStatus: 'pending' })),
        team('no', 5000, on(2, { reviewStatus: 'rejected' })),
        team('gone', 5000, on(2, { teamStatus: 'dropped' })),
        team('gone-placed', 5000, on(2, { teamStatus: 'dropped' })),
      ],
      [lobby(1)],
      [placed('gone-placed', 1, 1)],
      [],
      [],
      'me',
    );
    expect(ids(lists.unsorted)).toEqual(['weak-early', 'no-elo', 'strong-late']);
    expect(ids(lists.waitlist)).toEqual(['wait-early', 'wait-late']);
    expect(ids(lists.pending)).toEqual(['undecided']);
    expect(ids(lists.rejected)).toEqual(['no']);
    expect(ids(lists.dropped)).toEqual(['gone']);
    // A placed team that dropped stays in its lobby until an admin moves it.
    expect(lobbies[0].cards[0]).toMatchObject({ list: 'dropped', lobbyId: 'l1' });
  });

  it('puts lobbies in order, and their teams by rank', () => {
    const { lists, lobbies } = buildLayout(
      teams,
      [lobby(2), lobby(1)],
      [placed('c', 2, 1), placed('a', 2, 2)],
      [],
      [],
      'me',
    );
    expect(lobbies.map((column) => column.name)).toEqual(['Lobby 2', 'Lobby 1']);
    expect(ids(lobbies[0].cards)).toEqual(['c', 'a']);
    expect(lobbies[0].averageElo).toBe(8000);
    expect(lobbies[1]).toMatchObject({ cards: [], averageElo: null });
    expect(ids(lists.unsorted)).toEqual(['b', 'd']);
  });

  it('shows a sent move before the live board has it', () => {
    const { lists, lobbies } = buildLayout(
      teams,
      [lobby(1), lobby(2)],
      [placed('a', 1, 1024)],
      [],
      [
        { teamId: 'b', lobbyId: 'l1', rank: 0 },
        { teamId: 'a', lobbyId: null, rank: 0 },
      ],
      'me',
    );
    expect(lobbies[0].cards.map((card) => [card.team.teamId, card.pending])).toEqual([['b', true]]);
    expect(ids(lists.unsorted)).toContain('a');
  });

  it('marks live claims by others and by me, and ignores lapsed ones', () => {
    const claim = (teamId: string, by: string, expiresAt: string): LobbyClaim => ({
      teamId,
      claimedByDiscordId: by.toLowerCase(),
      claimedByName: by,
      expiresAt,
    });
    const claims = [
      claim('a', 'Bob', '2026-12-16T05:00:20Z'),
      claim('b', 'Me', '2026-12-16T05:00:20Z'),
      claim('c', 'Bob', '2026-12-16T04:59:59Z'),
    ];
    const { lists } = buildLayout(teams, [lobby(1)], [], liveClaims(claims, NOW), [], 'me');
    expect(lists.unsorted.slice(0, 3).map((card) => [card.heldBy, card.heldByMe])).toEqual([
      ['Bob', false],
      [null, true],
      [null, false],
    ]);
  });

  it('keeps the cards that did not change, so only the others are drawn again', () => {
    const lobbies = [lobby(1)];
    const first = buildLayout(teams, lobbies, [placed('a', 1, 1), placed('b', 1, 2)], [], [], 'me');
    const second = buildLayout(teams, lobbies, [placed('a', 1, 1), placed('b', 1, 3)], [], [], 'me', first);
    expect(second.lobbies[0].cards[0]).toBe(first.lobbies[0].cards[0]);
    expect(second.lobbies[0].cards[1]).not.toBe(first.lobbies[0].cards[1]);
    expect(second.lobbies[0].cards[1].rank).toBe(3);
  });

  it('suggests the lobby with the closest average ELO, only when ELO is known', () => {
    const { lobbies } = buildLayout(
      teams,
      [lobby(1), lobby(2), lobby(3)],
      [placed('a', 1, 1), placed('c', 2, 1)],
      [],
      [],
      'me',
    );
    expect(closestLobby({ combinedElo: 8800 }, lobbies)?.name).toBe('Lobby 1');
    expect(closestLobby({ combinedElo: 7600 }, lobbies)?.name).toBe('Lobby 2');
    expect(closestLobby({ combinedElo: null }, lobbies)).toBeNull();
    expect(closestLobby({ combinedElo: 5000 }, [])).toBeNull();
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

  it('keeps a team dropped on its own card where it is', () => {
    expect(column.map(({ team }) => dropIndex(column, team.teamId, team.teamId, true))).toEqual([0, 1, 2]);
    expect(column.map(({ team }) => dropIndex(column, team.teamId, team.teamId, false))).toEqual([0, 1, 2]);
  });

  it('names the neighbours and guesses a rank between them', () => {
    expect(dropSpot(column, 'x', 1)).toEqual({
      afterTeamId: 'a',
      beforeTeamId: 'b',
      rank: 1536,
    });
    expect(dropSpot(column, 'x', 0)).toEqual({
      afterTeamId: null,
      beforeTeamId: 'a',
      rank: 0,
    });
    expect(dropSpot(column, 'x', 3)).toEqual({
      afterTeamId: 'c',
      beforeTeamId: null,
      rank: 4096,
    });
    expect(dropSpot([], 'x', 0)).toEqual({
      afterTeamId: null,
      beforeTeamId: null,
      rank: 1024,
    });
  });

  it('moves within a column relative to the others', () => {
    expect(dropSpot(column, 'a', 2)).toEqual({
      afterTeamId: 'c',
      beforeTeamId: null,
      rank: 4096,
    });
  });
});

describe('activity log', () => {
  const entry = (overrides: Partial<LobbyBoardLogEntry>): LobbyBoardLogEntry => ({
    id: 'id',
    action: 'move',
    teamId: 't',
    teamName: 'Alpha',
    fromLobbyId: null,
    fromLobbyName: null,
    fromRank: null,
    toLobbyId: 'l2',
    toLobbyName: 'Lobby 2',
    toRank: 1,
    details: null,
    undoesId: null,
    actorDiscordId: '1',
    actorName: 'Alice',
    createdAt: '2026-12-16T05:00:00Z',
    ...overrides,
  });

  it.each<[string, Partial<LobbyBoardLogEntry>]>([
    ['moved Alpha: no lobby → Lobby 2', {}],
    [
      "seeded 40 teams by ELO into 2 lobbies (1 team didn't fit)",
      { action: 'seed', details: { placed: 40, lobbyCount: 2, left: 1 } },
    ],
    [
      'seeded 40 teams by previous division into 2 lobbies',
      { action: 'seed', details: { by: 'previousDivision', placed: 40, lobbyCount: 2, left: 0 } },
    ],
    ['started sorting', { action: 'round', details: { round: 1, kind: 'placement' } }],
    [
      'started this round from Placement Day 1 (without Hawks, Owls: dropped or rejected)',
      { action: 'round', details: { from: 'Placement Day 1', leftOut: ['Hawks', 'Owls'] } },
    ],
    ['published the lobbies (3 accepted teams left unsorted)', { action: 'publish', details: { unsorted: 3 } }],
    ['changed the lobby count from 2 to 3', { action: 'lobbies', details: { change: 'count', from: 2, to: 3 } }],
    ['added Lobby 4', { action: 'lobbies', details: { change: 'add', name: 'Lobby 4' } }],
    ['moved Lobby 4 up', { action: 'lobbies', details: { change: 'move', name: 'Lobby 4', direction: 'up' } }],
    [
      'renamed Lobby 4 to Lobby 1.5a and set Lobby 1.5a to count as Division 2',
      {
        action: 'lobbies',
        details: { change: 'edit', name: 'Lobby 4', newName: 'Lobby 1.5a', division: 'Division2' },
      },
    ],
  ])('reads "%s"', (line, overrides) => {
    expect(describeLogEntry(entry(overrides))).toBe(line);
  });

  it('offers undo only for moves nobody has undone, while the team is still there', () => {
    const log = [
      entry({ id: 'undo-1', action: 'undo', undoesId: 'move-1', teamId: 'a', toLobbyId: null, toRank: null }),
      entry({ id: 'move-1', teamId: 'a' }),
      entry({ id: 'move-3', teamId: 'b', toRank: 5 }),
      entry({ id: 'move-2', teamId: 'b', toRank: 1 }),
      entry({ id: 'seed-1', action: 'seed', teamId: null }),
    ];
    expect([...undoableIds(log, [placed('b', 2, 5)])].sort()).toEqual(['move-3', 'undo-1']);
  });
});

describe('copying lobbies', () => {
  const withPlayers = (teamId: string, elo: number | null, discordIds = ['1', '2', '3']): LobbyBoardTeam => ({
    ...team(teamId, elo),
    players: discordIds.map((id, i) => ({
      playerId: `${teamId}${i}`,
      displayName: `${teamId.toUpperCase()} P${i + 1}`,
      discordId: id && `10000000000000000${id}`,
      elo: null,
      apexRank: null,
      platform: null,
      prevSeasonDivision: null,
      prevSeasonTeamName: null,
      overstatId: null,
    })),
  });
  const { lobbies } = buildLayout(
    [withPlayers('a', 9000), withPlayers('b', 8000, ['4', '5', '']), withPlayers('c', null, ['6', '1', '7'])],
    [lobby(1), lobby(2)],
    [placed('b', 1, 1), placed('a', 1, 2), placed('c', 2, 1)],
    [],
    [],
    null,
  );
  const id = (n: number) => `10000000000000000${n}`;

  it('lists each lobby in board order for a sheet', () => {
    const rows = exportRows(lobbies);
    expect(rows.map((row) => row.slice(0, 4))).toEqual([
      ['Lobby 1', '1', 'B', '8000'],
      ['Lobby 1', '2', 'A', '9000'],
      ['Lobby 2', '1', 'C', ''],
    ]);
    expect(rows[0].slice(4, 6)).toEqual(['B P1', id(4)]);
    expect(exportTable(lobbies, true).map((row) => row[3])).toEqual(['Combined ELO', '8000', '9000', '']);
    expect(exportTable(lobbies, false).map((row) => row.slice(2, 4))).toEqual([['Team', 'Player 1'], ['B', 'B P1'], ['A', 'A P1'], ['C', 'C P1']]);
  });

  it('keeps names from breaking or running as formulas, and Discord IDs whole', () => {
    expect(toTsv([['a\tb', 'c', '=1+1', id(1)]])).toBe(`a b\tc\t'=1+1\t'${id(1)}`);
    // The last cell reads as ="1000…", a formula that gives the ID as text.
    expect(toCsv([['=HYPERLINK("x")', 'Team, Inc', '8000', id(1)]])).toBe(
      `"'=HYPERLINK(""x"")","Team, Inc",8000,"=""${id(1)}"""\r\n`,
    );
    expect(toCsv([[`="${id(1)}"&A1`]])).toMatch(/^"'=/);
  });

  it('lists Discord IDs for /role-assign, each player once, and says who has none', () => {
    expect(roleAssignList(lobbies)).toEqual({
      parts: [[4, 5, 1, 2, 3, 6, 7].map(id).join(' ')],
      players: 7,
      missing: ['B P3'],
    });
    expect(roleAssignList([lobbies[1]]).parts).toEqual([[6, 1, 7].map(id).join(' ')]);
    expect(roleAssignList([])).toEqual({ parts: [], players: 0, missing: [] });
  });

  it('splits a long list into parts under the limit, without cutting an ID', () => {
    const many = Array.from({ length: 700 }, (_, i) => String(100 + i));
    const big = { ...lobbies[0], cards: [{ ...lobbies[0].cards[0], team: withPlayers('big', 1, many) }] };
    const { parts, players } = roleAssignList([big]);
    expect(players).toBe(700);
    expect(parts).toHaveLength(3);
    expect(Math.max(...parts.map((part) => part.length))).toBeLessThan(6000);
    expect(parts.join(' ').split(' ')).toHaveLength(700);
  });
});

describe('ordinal', () => {
  it('ends in what English puts there', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  });
});
