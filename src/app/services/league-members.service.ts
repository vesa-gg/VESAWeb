import { Injectable, inject } from '@angular/core';
import { Observable, from, of } from 'rxjs';
import { NhostService } from './nhost.service';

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
 * member list can't be scraped anonymously.
 */
@Injectable({ providedIn: 'root' })
export class LeagueMembersService {
  private readonly nhost = inject(NhostService);

  search(query: string): Observable<LeagueMember[]> {
    const token = this.nhost.auth.getAccessToken();
    const trimmed = query.trim();
    if (!token || trimmed.length < 2) return of([]);
    return from(
      fetch(`/api/league-members?query=${encodeURIComponent(trimmed)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then(res => (res.ok ? res.json() : []))
        .catch(() => []) as Promise<LeagueMember[]>,
    );
  }
}
