import { Injectable, inject } from '@angular/core';
import type { PlayerOnOtherTeam } from '../admin/application-review';
import { AuthService } from '../auth/auth.service';
import { NhostService } from './nhost.service';

/** The Worker's answer, or why there isn't one. */
export type ApiResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      /** 0 when the Worker couldn't be reached. */
      status: number;
      /** To show as it is. */
      error: string;
      problems?: string[];
      /** Saving puts these players on two teams: ask, then save again confirmed. */
      playersOnOtherTeams?: PlayerOnOtherTeam[];
    };

/** Calls to the Worker as the signed-in user. Use this instead of a `fetch` with a token. */
@Injectable({ providedIn: 'root' })
export class WorkerApiService {
  private readonly nhost = inject(NhostService);
  private readonly auth = inject(AuthService);

  /** `body` is sent as JSON. Never throws. */
  async call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<ApiResult<T>> {
    // A stored session is restored after the page loads; asking first would read as signed out.
    await this.auth.ready;
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return { ok: false, status: 401, error: 'Your sign-in has expired. Sign in with Discord again.' };
    }
    try {
      const response = await fetch(url, {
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
      return { ok: true, value: json as T };
    } catch {
      return { ok: false, status: 0, error: 'Could not reach the server. Check your connection and try again.' };
    }
  }
}
