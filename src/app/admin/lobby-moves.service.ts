import { DestroyRef, Injectable, computed, inject, signal, type Signal } from '@angular/core';
import type { LobbyBoardLive, LobbyBoardTeam } from '@vesa-gg/core/web';
import { LobbyBoardService } from '../services/lobby-board.service';
import { dropSpot, type BoardLayout, type LobbyColumn, type PendingMove } from './lobby-board-layout';

/** A move sent to the server, shown until the live board has it. */
interface SentMove extends PendingMove {
  /** Where the server put it, once it answered. */
  confirmed: { lobbyId: string | null; rank: number | null } | null;
  sentAt: number;
}

interface Drag {
  boardId: string;
  teamId: string;
  /** Whether the team is ours to move. */
  claim: Promise<boolean>;
}

/** What the lobby board page knows, and shows when a move fails. */
export interface MovesPage {
  board: Signal<LobbyBoardLive | null>;
  /** With the moves in `sent` already in it. */
  layout: Signal<BoardLayout | null>;
  /** Null clears the last one. */
  showError: (error: string | null) => void;
}

/** Stop showing a sent move after this long even if the live board never confirms it. */
const PENDING_TIMEOUT_MS = 8000;

/**
 * Moves made on this page: claiming a team while it's dragged, sending where
 * it went, and keeping it there until the live board has it too. The lobby
 * board provides its own and attaches itself to it.
 */
@Injectable()
export class LobbyMovesService {
  private readonly api = inject(LobbyBoardService);
  private page!: MovesPage;

  private readonly sentMoves = signal<SentMove[]>([]);
  /** To lay over the live board. */
  readonly sent: Signal<PendingMove[]> = this.sentMoves.asReadonly();

  private readonly drag = signal<Drag | null>(null);
  readonly draggingTeamId = computed(() => this.drag()?.teamId ?? null);

  /** The last of `moveNext`'s moves, for the next to wait for. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Bumped whenever another round or season opens, so answers for the last one are dropped. */
  private boardShown = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.putBack();
      this.boardShown++;
    });
  }

  attach(page: MovesPage): void {
    this.page = page;
  }

  /** For another round or season. */
  reset(): void {
    this.boardShown++;
    this.sentMoves.set([]);
    this.drag.set(null);
  }

  // ---- Dragging ---------------------------------------------------------

  /** Claims the team, so nobody else moves it meanwhile. */
  pickUp({ teamId, teamName }: Pick<LobbyBoardTeam, 'teamId' | 'teamName'>): void {
    const boardId = this.page.board()?.boardId;
    if (!boardId) return;
    const shown = this.boardShown;
    const claim = this.api.claim(boardId, teamId).then((result) => {
      if (result.ok && result.value.held) return true;
      if (shown === this.boardShown) {
        this.page.showError(result.ok ? `${result.value.claim.claimedByName} is moving ${teamName}` : result.error);
      }
      return false;
    });
    this.drag.set({ boardId, teamId, claim });
  }

  /** The drag ended. Does nothing after a drop. */
  putBack(): void {
    const drag = this.drag();
    this.drag.set(null);
    if (drag) this.release(drag);
  }

  /** Drops the dragged team at that place in a lobby, or back on its list for null. */
  async drop(column: LobbyColumn | null, index: number): Promise<boolean> {
    const drag = this.drag();
    if (!drag) return false;
    if (this.isThere(drag.teamId, column, index)) {
      this.putBack();
      return false;
    }
    this.drag.set(null);
    return this.send(drag.teamId, column, index, drag.claim);
  }

  private release({ boardId, teamId, claim }: Drag): void {
    void claim.then((held) => {
      if (held) void this.api.release(boardId, teamId);
    });
  }

  // ---- Moving -----------------------------------------------------------

  /**
   * Moves a team without a drag, in the order these were made: a quick second
   * one mustn't reach the server before the first.
   */
  moveNext(teamId: string, column: LobbyColumn | null, index: number): Promise<boolean> {
    if (this.isThere(teamId, column, index)) return Promise.resolve(false);
    const sent = this.send(teamId, column, index, this.queue.then(() => true));
    this.queue = sent.catch(() => false);
    return sent;
  }

  private isThere(teamId: string, column: LobbyColumn | null, index: number): boolean {
    const at = (cards: LobbyColumn['cards']) => cards.findIndex((card) => card.team.teamId === teamId);
    if (column) return at(column.cards) === index;
    return !this.page.layout()?.lobbies.some(({ cards }) => at(cards) >= 0);
  }

  /** Shows the move at once, and sends it when `claim` says the team is ours. */
  private async send(teamId: string, column: LobbyColumn | null, index: number, claim: Promise<boolean>): Promise<boolean> {
    const boardId = this.page.board()?.boardId;
    if (!boardId) return false;
    const shown = this.boardShown;
    const spot = column ? dropSpot(column.cards, teamId, index) : { afterTeamId: null, beforeTeamId: null, rank: 0 };
    const lobbyId = column?.lobbyId ?? null;
    const move: SentMove = { teamId, lobbyId, rank: spot.rank, confirmed: null, sentAt: Date.now() };
    const forget = () => this.sentMoves.update((moves) => moves.filter((other) => other !== move));
    this.sentMoves.update((moves) => [...moves.filter((other) => other.teamId !== teamId), move]);
    this.page.showError(null);

    const held = await claim;
    // Another round or season is on screen now, so this move is off.
    if (shown !== this.boardShown) {
      if (held) void this.api.release(boardId, teamId);
      return false;
    }
    if (!held) {
      forget();
      return false;
    }
    const result = await this.api.move(boardId, teamId, lobbyId, spot.afterTeamId, spot.beforeTeamId);
    if (shown !== this.boardShown) return false;
    if (!result.ok || !result.value.moved) {
      forget();
      if (!result.ok) this.page.showError(result.error);
      return false;
    }
    const { rank, lobbyId: confirmedLobby } = result.value;
    const confirmed = { lobbyId: confirmedLobby, rank };
    const board = this.page.board();
    if (board && isConfirmed(board, teamId, confirmed)) {
      // The live board was faster than the answer.
      forget();
      return true;
    }
    // Keep showing it until the live board has it where the server put it.
    this.sentMoves.update((moves) =>
      moves.map((other) => (other === move ? { ...move, rank: rank ?? move.rank, confirmed } : other)),
    );
    return true;
  }

  /** Forgets the moves a newer live board shows where the server put them. */
  confirm(board: LobbyBoardLive): void {
    this.sentMoves.update((moves) =>
      moves.filter(({ teamId, confirmed }) => !confirmed || !isConfirmed(board, teamId, confirmed)),
    );
  }

  /** Forgets the moves the live board never confirmed. */
  expire(): void {
    const cutoff = Date.now() - PENDING_TIMEOUT_MS;
    if (this.sentMoves().some((move) => move.sentAt < cutoff)) {
      this.sentMoves.update((moves) => moves.filter((move) => move.sentAt >= cutoff));
    }
  }
}

function isConfirmed(board: LobbyBoardLive, teamId: string, at: { lobbyId: string | null; rank: number | null }): boolean {
  const placed = board.placements.find((placement) => placement.teamId === teamId);
  return (placed?.lobbyId ?? null) === at.lobbyId && (placed?.rank ?? null) === at.rank;
}
