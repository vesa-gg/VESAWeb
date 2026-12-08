import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

export interface DiscordProfile {
  username: string;
  avatarUrl: string;
}

@Injectable({ providedIn: 'root' })
export class DiscordService {
  constructor(private http: HttpClient) {}

  /** Public profile via the Worker's GET /api/discord-users/:id; null if unknown or failed. */
  getUserById(discordId: string): Observable<DiscordProfile | null> {
    return this.http
      .get<DiscordProfile>(`/api/discord-users/${encodeURIComponent(discordId)}`)
      .pipe(catchError(() => of(null)));
  }
}
