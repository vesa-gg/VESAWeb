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
import { WorkerApiService, type ApiResult } from '../services/worker-api.service';
import { LiveConnectionService, type LiveState } from './live-connection.service';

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

export interface LiveHandlers {
  board(rows: ReviewBoardRow[]): void;
  state(state: LiveState): void;
}

/**
 * The review page's calls to the Worker, with the signed-in user's Nhost
 * token. Core checks league_application_reviewer on every one.
 */
@Injectable({ providedIn: 'root' })
export class ApplicationReviewApiService {
  private readonly worker = inject(WorkerApiService);
  private readonly connection = inject(LiveConnectionService);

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

  /** Opens the live review list for a season: `board` fires with every row whenever anything on it changes. */
  live(seasonId: string, handlers: LiveHandlers): () => void {
    return this.connection.open<{ type: 'board'; rows: ReviewBoardRow[] }>(
      `${API}/live?season=${encodeURIComponent(seasonId)}`,
      { message: ({ rows }) => handlers.board(rows), state: handlers.state },
    );
  }

  private call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
    return this.worker.call(method, `${API}${path}`, body);
  }
}

function teamPath(teamId: string): string {
  return `/teams/${encodeURIComponent(teamId)}`;
}
