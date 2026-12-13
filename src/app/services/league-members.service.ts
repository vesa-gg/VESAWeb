import { Injectable, inject } from '@angular/core';
import { Observable, from, of, throwError } from 'rxjs';
import { NhostService } from './nhost.service';
import { errorMessage } from './league-application.service';

/** A member of the VESA League Discord server. */
export interface LeagueMember {
  discordId: string;
  /** Server nickname, else global name, else username. */
  displayName: string;
  username: string;
  avatarUrl: string;
}

/**
 * Searches members of the League Discord through the Worker, which calls
 * Discord's member search with the bot token. Signed-in users only, so the
 * member list can't be scraped anonymously. A failed search errors, so it
 * isn't mistaken for "nobody matches".
 */
@Injectable({ providedIn: 'root' })
export class LeagueMembersService {
  private readonly nhost = inject(NhostService);

  search(query: string): Observable<LeagueMember[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return of([]);
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return throwError(() => new Error('Your sign-in has expired. Sign in with Discord again to search.'));
    }
    return from(
      fetch(`/api/league-members?query=${encodeURIComponent(trimmed)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .catch(() => {
          throw new Error('Could not reach the server to search the League Discord. Try again in a moment.');
        })
        .then(async res => {
          const data = await res.json().catch(() => null);
          if (!res.ok || !Array.isArray(data)) {
            throw new Error(errorMessage(data ?? {}, `League Discord search failed (${res.status})`));
          }
          return data as LeagueMember[];
        }),
    );
  }
}
