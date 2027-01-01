import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { LobbyBoardLive, LobbyBoardTeam } from '@vesa-gg/core/web';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LobbyBoardService } from '../services/lobby-board.service';
import { buildLayout } from './lobby-board-layout';
import { LobbyMovesService } from './lobby-moves.service';

const team = (teamId: string) =>
  ({ teamId, teamName: `Team ${teamId}`, teamStatus: 'pending', reviewStatus: 'accepted', combinedElo: null, submittedAt: teamId }) as LobbyBoardTeam;
const TEAMS = ['a', 'b', 'c'].map(team);
const board = (...placed: [teamId: string, rank: number][]) =>
  ({
    boardId: 'board',
    lobbies: [{ lobbyId: 'l1', rank: 1, name: 'Lobby 1', division: 'Division1' }],
    placements: placed.map(([teamId, rank]) => ({ teamId, lobbyId: 'l1', rank })),
  }) as unknown as LobbyBoardLive;

describe('LobbyMovesService', () => {
  const api = { claim: vi.fn(), release: vi.fn(), move: vi.fn() };
  const showError = vi.fn();
  const live = signal(board());
  let moves: LobbyMovesService;
  const layout = computed(() => buildLayout(TEAMS, live().lobbies, live().placements, [], moves.sent(), null));
  const lobby = () => layout().lobbies[0];
  const order = () => lobby().cards.map((card) => card.team.teamId);
  /** An answer to give later. */
  const later = <T>() => {
    let answer!: (value: T) => void;
    return { promise: new Promise<T>((resolve) => (answer = resolve)), answer: (value: T) => answer(value) };
  };
  const held = { ok: true, value: { held: true } };
  const moved = (rank: number) => ({ ok: true, value: { moved: true, lobbyId: 'l1', rank } });

  beforeEach(() => {
    vi.resetAllMocks();
    api.claim.mockResolvedValue(held);
    TestBed.configureTestingModule({ providers: [LobbyMovesService, { provide: LobbyBoardService, useValue: api }] });
    moves = TestBed.inject(LobbyMovesService);
    moves.attach({ board: live, layout, showError });
    live.set(board(['a', 1], ['b', 2]));
  });

  it('shows a drop at once, and keeps it until the live board has it', async () => {
    const answer = later<unknown>();
    api.move.mockReturnValue(answer.promise);
    moves.pickUp(TEAMS[2]);
    expect(moves.draggingTeamId()).toBe('c');
    const dropped = moves.drop(lobby(), 1);
    moves.putBack();
    expect(moves.draggingTeamId()).toBeNull();
    expect(order()).toEqual(['a', 'c', 'b']);
    answer.answer(moved(1.5));
    expect(await dropped).toBe(true);
    expect(api.move).toHaveBeenCalledWith('board', 'c', 'l1', 'a', 'b');
    // An older board on its way in doesn't count.
    moves.confirm(live());
    expect(moves.sent()).toHaveLength(1);
    live.set(board(['a', 1], ['c', 1.5], ['b', 2]));
    moves.confirm(live());
    expect(moves.sent()).toEqual([]);
    // The server lets go of a team it has moved.
    expect(api.release).not.toHaveBeenCalled();
  });

  it('lets go of a team that went nowhere', async () => {
    moves.pickUp(TEAMS[2]);
    moves.putBack();
    moves.pickUp(TEAMS[0]);
    expect(await moves.drop(lobby(), 0)).toBe(false);
    moves.pickUp(TEAMS[2]);
    expect(await moves.drop(null, 0)).toBe(false);
    await vi.waitFor(() => expect(api.release.mock.calls).toEqual([['board', 'c'], ['board', 'a'], ['board', 'c']]));
    expect(api.move).not.toHaveBeenCalled();
  });

  it('puts a team back when someone else holds it, or the move is refused', async () => {
    api.claim.mockResolvedValue({ ok: true, value: { held: false, claim: { claimedByName: 'Bob' } } });
    moves.pickUp(TEAMS[2]);
    expect(await moves.drop(lobby(), 0)).toBe(false);
    expect(showError).toHaveBeenLastCalledWith('Bob is moving Team c');
    expect(api.move).not.toHaveBeenCalled();
    api.move.mockResolvedValue({ ok: false, error: 'It was published' });
    expect(await moves.moveNext('c', lobby(), 0)).toBe(false);
    expect(showError).toHaveBeenLastCalledWith('It was published');
    expect(order()).toEqual(['a', 'b']);
  });

  it('sends moves from the menu one after the other', async () => {
    const first = later<unknown>();
    api.move.mockReturnValueOnce(first.promise).mockResolvedValue(moved(0.5));
    void moves.moveNext('c', lobby(), 2);
    const second = moves.moveNext('c', lobby(), 0);
    expect(order()).toEqual(['c', 'a', 'b']);
    await vi.waitFor(() => expect(api.move).toHaveBeenCalledTimes(1));
    first.answer(moved(3));
    await second;
    expect(api.move).toHaveBeenCalledTimes(2);
  });

  it('calls a move off when another round opens before the team is held', async () => {
    const claim = later<unknown>();
    api.claim.mockReturnValue(claim.promise);
    moves.pickUp(TEAMS[2]);
    const dropped = moves.drop(lobby(), 0);
    moves.reset();
    expect(moves.sent()).toEqual([]);
    claim.answer(held);
    expect(await dropped).toBe(false);
    expect(api.move).not.toHaveBeenCalled();
    expect(api.release).toHaveBeenCalledWith('board', 'c');
  });

  it('gives up on a move the live board never shows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      api.move.mockResolvedValue(moved(3));
      await moves.moveNext('c', lobby(), 2);
      vi.setSystemTime(Date.now() + 7_000);
      moves.expire();
      expect(moves.sent()).toHaveLength(1);
      vi.setSystemTime(Date.now() + 2_000);
      moves.expire();
      expect(moves.sent()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets go of a team still held when the page closes', async () => {
    moves.pickUp(TEAMS[2]);
    TestBed.resetTestingModule();
    await vi.waitFor(() => expect(api.release).toHaveBeenCalledWith('board', 'c'));
  });
});
