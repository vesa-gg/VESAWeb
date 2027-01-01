import { Injectable, inject } from '@angular/core';
import type {
  ClaimResult,
  LeagueDivisionName,
  LobbiesResult,
  LobbyBoardLive,
  LobbyBoardSeasonTeams,
  LobbyBoardView,
  MoveResult,
  PreviousDivisionSeedResult,
  SeedResult,
  StartRoundResult,
} from '@vesa-gg/core/web';
import { WorkerApiService, type ApiResult } from '../services/worker-api.service';
import { LiveConnectionService, type LiveState } from './live-connection.service';

const API = '/api/admin/league/lobby-board';

export interface LobbyLiveHandlers {
  board(board: LobbyBoardLive): void;
  teams(season: LobbyBoardSeasonTeams): void;
  state(state: LiveState): void;
}

/**
 * The league lobby board's calls to the Worker (worker/src/lobby-board.ts,
 * core's LobbyBoardService), which checks permissions on every one, and its
 * live updates.
 *
 * The types come from core (type-only, so nothing from core is bundled).
 */
@Injectable({ providedIn: 'root' })
export class LobbyBoardService {
  private readonly worker = inject(WorkerApiService);
  private readonly connection = inject(LiveConnectionService);

  /** One round's board: the latest when `round` is null. */
  load(seasonId: string, round: number | null = null): Promise<ApiResult<LobbyBoardView>> {
    const query = `season=${encodeURIComponent(seasonId)}${round === null ? '' : `&round=${round}`}`;
    return this.worker.call('GET', `${API}?${query}`);
  }

  /** Streams a round's board and its season's teams until the returned function is called. */
  live(seasonId: string, boardId: string, handlers: LobbyLiveHandlers): () => void {
    const query = `season=${encodeURIComponent(seasonId)}&board=${encodeURIComponent(boardId)}`;
    return this.connection.open<
      { type: 'board'; board: LobbyBoardLive } | { type: 'teams'; season: LobbyBoardSeasonTeams }
    >(`${API}/live?${query}`, {
      state: handlers.state,
      message: (message) =>
        message.type === 'board' ? handlers.board(message.board) : handlers.teams(message.season),
    });
  }

  claim(boardId: string, teamId: string): Promise<ApiResult<ClaimResult>> {
    return this.post('claim', { boardId, teamId });
  }

  release(boardId: string, teamId: string): Promise<ApiResult<{ released: boolean }>> {
    return this.post('release', { boardId, teamId });
  }

  /** `lobbyId` null takes the team back to its list. */
  move(
    boardId: string,
    teamId: string,
    lobbyId: string | null,
    afterTeamId: string | null,
    beforeTeamId: string | null,
  ): Promise<ApiResult<MoveResult>> {
    return this.post('move', { boardId, teamId, lobbyId, afterTeamId, beforeTeamId });
  }

  undo(boardId: string, logId: string): Promise<ApiResult<MoveResult>> {
    return this.post('undo', { boardId, logId });
  }

  seed(boardId: string): Promise<ApiResult<SeedResult>> {
    return this.post('seed', { boardId });
  }

  seedByDivision(boardId: string): Promise<ApiResult<PreviousDivisionSeedResult>> {
    return this.post('seed-by-division', { boardId });
  }

  // --- Head of League only ---

  setLobbyCount(boardId: string, count: number): Promise<ApiResult<LobbiesResult>> {
    return this.post('lobby-count', { boardId, count });
  }

  /** `afterLobbyId` null adds it at the top. */
  addLobby(boardId: string, afterLobbyId: string | null): Promise<ApiResult<LobbiesResult>> {
    return this.post('add-lobby', { boardId, afterLobbyId });
  }

  editLobby(
    boardId: string,
    lobbyId: string,
    changes: { name?: string; division?: LeagueDivisionName },
  ): Promise<ApiResult<LobbiesResult>> {
    return this.post('edit-lobby', { boardId, lobbyId, ...changes });
  }

  moveLobby(boardId: string, lobbyId: string, direction: 'up' | 'down'): Promise<ApiResult<LobbiesResult>> {
    return this.post('move-lobby', { boardId, lobbyId, direction });
  }

  removeLobby(boardId: string, lobbyId: string): Promise<ApiResult<LobbiesResult>> {
    return this.post('remove-lobby', { boardId, lobbyId });
  }

  publish(boardId: string): Promise<ApiResult<{ placed: number; unsorted: number }>> {
    return this.post('publish', { boardId });
  }

  reopen(boardId: string): Promise<ApiResult<{ status: 'draft' }>> {
    return this.post('reopen', { boardId });
  }

  /** The season's next round, copied from the latest one. */
  startRound(seasonId: string): Promise<ApiResult<StartRoundResult>> {
    return this.post('start-round', { seasonId });
  }

  private post<T>(action: string, body: Record<string, unknown>): Promise<ApiResult<T>> {
    return this.worker.call('POST', `${API}/${action}`, body);
  }
}
