import { Injectable } from '@angular/core';
  import { HttpClient } from '@angular/common/http';
  import { Observable, of } from 'rxjs';
  import { catchError, map, shareReplay } from 'rxjs/operators';

  export interface PlayerLinks {
    twitch?: string;
    als?: string;
  }

  type LinksFile = Record<string, PlayerLinks>;

  const STORAGE_KEY = 'vesa.playerLinks';

  @Injectable({ providedIn: 'root' })
  export class PlayerLinksService {
    private file$?: Observable<LinksFile>;

    constructor(private http: HttpClient) {}

    getLinks(playerId: string): Observable<PlayerLinks> {
      if (!this.file$) {
        this.file$ = this.http.get<LinksFile>('/data/player-links.json').pipe(
          catchError(() => of({})),
          shareReplay(1),
        );
      }
      return this.file$.pipe(
        map((file) => ({ ...file[playerId], ...this.loadSaved()[playerId] })),
      );
    }

    saveLinks(playerId: string, links: PlayerLinks): void {
      const saved = this.loadSaved();
      saved[playerId] = links;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }

    private loadSaved(): LinksFile {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
      } catch {
        return {};
      }
    }
  }