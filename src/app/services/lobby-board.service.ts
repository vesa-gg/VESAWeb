import { Injectable, inject } from '@angular/core';
import { createClient, type Client } from 'graphql-ws';
import { AuthService } from '../auth/auth.service';
import { NhostService } from './nhost.service';

import type {
  ClaimResult,
  LobbyCountResult,
  SeedResult,
  LobbyBoardAction,
  LobbyBoardStatus,
  LobbyBoardTeam,
  LobbyBoardView,
  LobbyClaim,
  LobbyPlacement,
  MoveResult,
} from '@vesa-gg/core/web';

/**
 * The league lobby sorting board. Reads and writes go through the Worker
 * (worker/src/lobby-board.ts, core's LobbyBoardService), which checks
 * league_admin on every call. Changes then stream in from Hasura as a
 * subscription: loading the board through the Worker grants this browser's
 * Nhost user a few hours of read access to the board tables.
 *
 * The types come from core (type-only, so nothing from core is bundled).
 */
export type {
  ClaimResult,
  LobbyBoardAction,
  LobbyBoardStatus,
  LobbyBoardTeam,
  LobbyBoardView,
  LobbyClaim,
  LobbyPlacement,
  MoveResult,
} from '@vesa-gg/core/web';

const API = '/api/admin/league/lobby-board';

/** A log entry as the subscription sends it. */
export interface LiveLogEntry {
  id: string;
  action: LobbyBoardAction;
  teamId: string | null;
  teamName: string | null;
  fromLobby: number | null;
  toLobby: number | null;
  details: Record<string, unknown> | null;
  undoesId: string | null;
  actorName: string;
  createdAt: string;
}

/** The parts of the board that change while admins sort, as streamed. */
export interface LiveBoard {
  lobbyCount: number;
  status: LobbyBoardStatus;
  publishedAt: string | null;
  publishedByName: string | null;
  updatedAt: string;
  placements: LobbyPlacement[];
  claims: LobbyClaim[];
  log: LiveLogEntry[];
}

export type LiveStatus = 'connecting' | 'live' | 'offline';

export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const BOARD_SUBSCRIPTION = `
  subscription LobbyBoard($seasonId: uuid!) {
    league_lobby_boards_by_pk(season_id: $seasonId) {
      lobby_count status published_at published_by_name updated_at
      placements { team_id lobby rank placed_by_name updated_at }
      claims { team_id claimed_by_discord_id claimed_by_name expires_at }
      log(order_by: { created_at: desc }, limit: 40) {
        id action team_id team_name from_lobby to_lobby details undoes_id actor_name created_at
      }
    }
  }
`;

interface BoardRow {
  lobby_count: number;
  status: LobbyBoardStatus;
  published_at: string | null;
  published_by_name: string | null;
  updated_at: string;
  placements: { team_id: string; lobby: number; rank: number; placed_by_name: string; updated_at: string }[];
  claims: { team_id: string; claimed_by_discord_id: string; claimed_by_name: string; expires_at: string }[];
  log: {
    id: string;
    action: LobbyBoardAction;
    team_id: string | null;
    team_name: string | null;
    from_lobby: number | null;
    to_lobby: number | null;
    details: Record<string, unknown> | null;
    undoes_id: string | null;
    actor_name: string;
    created_at: string;
  }[];
}

@Injectable({ providedIn: 'root' })
export class LobbyBoardService {
  private readonly nhost = inject(NhostService);
  private readonly auth = inject(AuthService);

  /** The whole board, and read access for the live subscription. */
  async load(seasonId: string): Promise<ApiResult<LobbyBoardView>> {
    return this.call<LobbyBoardView>('GET', `${API}?season=${encodeURIComponent(seasonId)}`);
  }

  claim(seasonId: string, teamId: string): Promise<ApiResult<ClaimResult>> {
    return this.post('claim', { seasonId, teamId });
  }

  release(seasonId: string, teamId: string): Promise<ApiResult<{ released: boolean }>> {
    return this.post('release', { seasonId, teamId });
  }

  move(
    seasonId: string,
    teamId: string,
    lobby: number | null,
    afterTeamId: string | null,
    beforeTeamId: string | null,
  ): Promise<ApiResult<MoveResult>> {
    return this.post('move', { seasonId, teamId, lobby, afterTeamId, beforeTeamId });
  }

  undo(seasonId: string, logId: string): Promise<ApiResult<MoveResult>> {
    return this.post('undo', { seasonId, logId });
  }

  setLobbyCount(seasonId: string, lobbyCount: number): Promise<ApiResult<LobbyCountResult>> {
    return this.post('lobbies', { seasonId, lobbyCount });
  }

  seed(seasonId: string, lobbySize: number): Promise<ApiResult<SeedResult>> {
    return this.post('seed', { seasonId, lobbySize });
  }

  publish(seasonId: string): Promise<ApiResult<{ unsorted: number }>> {
    return this.post('publish', { seasonId });
  }

  reopen(seasonId: string): Promise<ApiResult<{ status: 'draft' }>> {
    return this.post('reopen', { seasonId });
  }

  /** Renews this browser's read access to the board (the live subscription) for a few more hours. */
  keepViewing(): Promise<ApiResult<{ viewerExpiresAt: string }>> {
    return this.post('keep-viewing', {});
  }

  /**
   * Streams the board from Hasura until the returned function is called.
   * Reconnects on its own (Hasura closes the socket when the access token
   * expires; the reconnect sends the refreshed one).
   */
  live(seasonId: string, onBoard: (board: LiveBoard | null) => void, onStatus: (status: LiveStatus) => void): () => void {
    const client: Client = createClient({
      url: this.nhost.graphqlWsUrl,
      lazy: false,
      retryAttempts: Infinity,
      shouldRetry: () => true,
      retryWait: async retries => {
        await new Promise(resolve => setTimeout(resolve, Math.min(1000 * 2 ** retries, 15000)));
      },
      connectionParams: async () => {
        await this.auth.ready;
        const token = this.nhost.auth.getAccessToken();
        return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
      },
      on: {
        connecting: () => onStatus('connecting'),
        connected: () => onStatus('live'),
        closed: () => onStatus('offline'),
        error: () => onStatus('offline'),
      },
    });
    const stop = client.subscribe<{ league_lobby_boards_by_pk: BoardRow | null }>(
      { query: BOARD_SUBSCRIPTION, variables: { seasonId } },
      {
        next: result => {
          if (result.errors?.length) {
            console.warn('Lobby board subscription error', result.errors);
            onStatus('offline');
            return;
          }
          const row = result.data?.league_lobby_boards_by_pk;
          onBoard(row ? toLiveBoard(row) : null);
        },
        error: err => {
          console.warn('Lobby board subscription failed', err);
          onStatus('offline');
        },
        complete: () => undefined,
      },
    );
    return () => {
      stop();
      void client.dispose();
    };
  }

  private post<T>(action: string, body: Record<string, unknown>): Promise<ApiResult<T>> {
    return this.call<T>('POST', `${API}/${action}`, body);
  }

  private async call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<ApiResult<T>> {
    await this.auth.ready;
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return { ok: false, status: 401, error: 'Sign in with Discord first' };
    }
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
      if (!response.ok || !json) {
        return { ok: false, status: response.status, error: json?.error ?? `Request failed (${response.status})` };
      }
      return { ok: true, value: json };
    } catch {
      return { ok: false, status: 0, error: 'Could not reach the server' };
    }
  }
}

function toLiveBoard(row: BoardRow): LiveBoard {
  return {
    lobbyCount: row.lobby_count,
    status: row.status,
    publishedAt: row.published_at,
    publishedByName: row.published_by_name,
    updatedAt: row.updated_at,
    placements: row.placements.map(p => ({
      teamId: p.team_id,
      lobby: p.lobby,
      rank: Number(p.rank),
      placedByName: p.placed_by_name,
      updatedAt: p.updated_at,
    })),
    claims: row.claims.map(c => ({
      teamId: c.team_id,
      claimedByDiscordId: c.claimed_by_discord_id,
      claimedByName: c.claimed_by_name,
      expiresAt: c.expires_at,
    })),
    log: row.log.map(entry => ({
      id: entry.id,
      action: entry.action,
      teamId: entry.team_id,
      teamName: entry.team_name,
      fromLobby: entry.from_lobby,
      toLobby: entry.to_lobby,
      details: entry.details,
      undoesId: entry.undoes_id,
      actorName: entry.actor_name,
      createdAt: entry.created_at,
    })),
  };
}

/** The live board as the page loaded it, before the first streamed update. */
export function liveFromView(view: LobbyBoardView): LiveBoard {
  return {
    lobbyCount: view.lobbyCount,
    status: view.status,
    publishedAt: view.publishedAt,
    publishedByName: view.publishedByName,
    updatedAt: view.updatedAt,
    placements: view.placements,
    claims: view.claims,
    log: view.log.map(entry => ({
      id: entry.id,
      action: entry.action,
      teamId: entry.teamId,
      teamName: entry.teamName,
      fromLobby: entry.fromLobby,
      toLobby: entry.toLobby,
      details: entry.details,
      undoesId: entry.undoesId,
      actorName: entry.actorName,
      createdAt: entry.createdAt,
    })),
  };
}
