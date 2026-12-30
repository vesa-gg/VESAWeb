import { Injectable, inject } from '@angular/core';
import type {
  ApplicationForReview,
  LeagueApplicationComment,
  LeagueApplicationForm,
  LeagueApplicationReview,
  LeagueApplicationReviewView,
  LeagueApplicationSeason,
  LoadedApplicationVersion,
  OpenedApplication,
  PlayerOnOtherTeam,
  ReviewBoardRow,
  ReviewLogEntry,
  SignupHistoryEntry,
} from '@vesa-gg/core/web';
import { AuthService } from '../auth/auth.service';
import { NhostService } from '../services/nhost.service';

const API = '/api/admin/league/applications';

/** GET /api/admin/league/applications (worker/src/league-application-review.ts). */
export interface ReviewListResponse {
  seasons: LeagueApplicationSeason[];
  seasonId: string | null;
  applications: ApplicationForReview[];
  forms: Record<string, LeagueApplicationForm>;
}

export interface ReviewDetailResponse {
  application: OpenedApplication;
  form: LeagueApplicationForm;
}

export interface ReviewHistoryResponse {
  signupHistory: SignupHistoryEntry[];
  reviewLog: ReviewLogEntry[];
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      error: string;
      problems?: string[];
      /** Saving puts these players on two teams: ask, then save again confirmed. */
      playersOnOtherTeams?: PlayerOnOtherTeam[];
    };

/** State of the live list connection, for the page's indicator. */
export type LiveState =
  | { state: 'connecting' }
  | { state: 'live' }
  | { state: 'reconnecting'; reason: string }
  /** Won't retry: signed out or not a reviewer. */
  | { state: 'stopped'; reason: string };

export interface LiveHandlers {
  board(rows: ReviewBoardRow[]): void;
  state(state: LiveState): void;
}

// Close codes from the Worker (LIVE_CLOSE there).
const CLOSE_BAD_REQUEST = 4400;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_FORBIDDEN = 4403;
const MAX_BACKOFF_MS = 30_000;
/** Hasura pings every 5 seconds and the Worker passes it on, so this long without a message means the connection died. */
const MAX_SILENCE_MS = 30_000;
const SILENCE_CHECK_MS = 5_000;

/**
 * The review page's calls to the Worker, with the signed-in user's Nhost
 * token. Core checks league_application_reviewer on every one.
 */
@Injectable({ providedIn: 'root' })
export class ApplicationReviewApiService {
  private readonly nhost = inject(NhostService);
  private readonly auth = inject(AuthService);

  list(seasonId: string | null): Promise<ApiResult<ReviewListResponse>> {
    return this.call('GET', seasonId ? `?season=${encodeURIComponent(seasonId)}` : '');
  }

  detail(teamId: string): Promise<ApiResult<ReviewDetailResponse>> {
    return this.call('GET', teamPath(teamId));
  }

  history(teamId: string): Promise<ApiResult<ReviewHistoryResponse>> {
    return this.call('GET', `${teamPath(teamId)}/history`);
  }

  comments(teamId: string): Promise<ApiResult<LeagueApplicationComment[]>> {
    return this.call('GET', `${teamPath(teamId)}/comments`);
  }

  /** Every comment on the season's applications, without deleted ones. */
  seasonComments(seasonId: string): Promise<ApiResult<LeagueApplicationComment[]>> {
    return this.call('GET', `/comments?season=${encodeURIComponent(seasonId)}`);
  }

  review(
    teamId: string,
    review: LeagueApplicationReview,
    loaded: LoadedApplicationVersion,
    confirmPlayersOnOtherTeams: boolean,
  ): Promise<ApiResult<LeagueApplicationReviewView>> {
    return this.call('PUT', `${teamPath(teamId)}/review`, { ...review, loaded, confirmPlayersOnOtherTeams });
  }

  /** Sets or clears "revisit after placements" without a review. */
  setRevisit(teamId: string, revisit: boolean): Promise<ApiResult<{ revisitAfterPlacements: boolean }>> {
    return this.call('PUT', `${teamPath(teamId)}/revisit`, { revisit });
  }

  addComment(teamId: string, body: string): Promise<ApiResult<LeagueApplicationComment>> {
    return this.call('POST', `${teamPath(teamId)}/comments`, { body });
  }

  deleteComment(commentId: string): Promise<ApiResult<LeagueApplicationComment>> {
    return this.call('DELETE', `/comments/${encodeURIComponent(commentId)}`);
  }

  /**
   * Opens the live review list for a season: `board` fires with every row
   * whenever anything on it changes. Reconnects with backoff until the
   * returned function is called.
   */
  live(seasonId: string, handlers: LiveHandlers): () => void {
    let socket: WebSocket | null = null;
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let silenceTimer: ReturnType<typeof setInterval> | undefined;
    let failures = 0;

    const connect = () => {
      if (stopped) return;
      if (failures === 0) handlers.state({ state: 'connecting' });
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}${API}/live?season=${encodeURIComponent(seasonId)}`;
      let lastError: string | null = null;
      const ws = new WebSocket(url);
      socket = ws;
      ws.addEventListener('open', () => {
        // Browsers can't send headers on a WebSocket: the token is the first message.
        const token = this.nhost.auth.getAccessToken();
        ws.send(JSON.stringify({ type: 'auth', token: token ?? '' }));
      });
      // By the clock, not by counting checks: timers don't run during sleep.
      let lastMessage = Date.now();
      silenceTimer = setInterval(() => {
        if (Date.now() - lastMessage <= MAX_SILENCE_MS) return;
        lastError = 'The connection went quiet';
        // A dead connection can take minutes to report that it closed.
        onClose();
        ws.close();
      }, SILENCE_CHECK_MS);
      ws.addEventListener('message', (event) => {
        if (socket !== ws) return;
        lastMessage = Date.now();
        let message: { type?: string; rows?: ReviewBoardRow[]; error?: string };
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message.type === 'board' && Array.isArray(message.rows)) {
          failures = 0;
          handlers.state({ state: 'live' });
          handlers.board(message.rows);
        } else if (message.type === 'error') {
          lastError = message.error ?? null;
        }
      });
      const onClose = (code?: number) => {
        if (socket !== ws) return;
        socket = null;
        clearInterval(silenceTimer);
        if (code === CLOSE_FORBIDDEN || code === CLOSE_BAD_REQUEST) {
          handlers.state({ state: 'stopped', reason: lastError ?? 'Live updates are off' });
          return;
        }
        const unauthorized = code === CLOSE_UNAUTHORIZED;
        if (unauthorized && !this.auth.signedIn()) {
          handlers.state({ state: 'stopped', reason: 'Sign in again to see live updates' });
          return;
        }
        failures++;
        // An expired token: Nhost refreshes it in the background, so the next try sends the new one.
        const reason = unauthorized ? 'Your sign-in is being refreshed' : (lastError ?? 'The connection dropped');
        handlers.state({ state: 'reconnecting', reason });
        retryTimer = setTimeout(connect, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(failures, 5)));
      };
      ws.addEventListener('close', (event) => onClose(event.code));
    };

    void this.auth.ready.then(connect);

    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(silenceTimer);
      const ws = socket;
      socket = null;
      ws?.close(1000, 'Page closed');
    };
  }

  private async call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
    await this.auth.ready;
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return { ok: false, status: 401, error: 'Your sign-in has expired. Sign in with Discord again.' };
    }
    try {
      const response = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || json === null) {
        return {
          ok: false,
          status: response.status,
          error: json?.error ?? `Request failed (${response.status})`,
          problems: json?.problems,
          playersOnOtherTeams: json?.playersOnOtherTeams,
        };
      }
      return { ok: true, data: json as T };
    } catch {
      return { ok: false, status: 0, error: 'Could not reach the server. Check your connection and try again.' };
    }
  }
}

function teamPath(teamId: string): string {
  return `/teams/${encodeURIComponent(teamId)}`;
}
