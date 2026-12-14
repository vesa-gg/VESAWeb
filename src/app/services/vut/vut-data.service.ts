import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, shareReplay, switchMap } from 'rxjs/operators';
import {
  VutCard,
  VutIndexEntry,
  VutIndexFile,
  VutSeasonFile,
  VutTrack,
} from './vut-rating';

/** A player's standing in one track-season: a card, or how far short they fell. */
export interface VutPlayerSeason {
  entry: VutIndexEntry;
  card: VutCard | null;
  /** Set when the player played that season but is under the threshold. */
  shortfall: { matches: number; sets: number; needMatches: number; needSets: number } | null;
}

/** Who a profile belongs to, for finding their cards. */
export interface VutPlayerRef {
  /** Overstat player id: cards are keyed by it. */
  overstatId?: string | null;
  /** Fallback when no Overstat id is linked. */
  name?: string | null;
}

const OPENED_KEY = 'vesa.vut.opened.v1';

/**
 * Loads the pre-generated VUT card files (public/data/vut, written by
 * npm run generate-vut) and tracks which packs this browser has opened.
 *
 * Opened state is local to the browser for the mock-up: the spec's
 * server-side opened_at needs a database table, which is out of scope until
 * the data side is settled.
 */
@Injectable({ providedIn: 'root' })
export class VutDataService {
  private index$?: Observable<VutIndexFile | null>;
  private seasonCache = new Map<string, Observable<VutSeasonFile | null>>();

  constructor(private http: HttpClient) {}

  getIndex(): Observable<VutIndexFile | null> {
    if (!this.index$) {
      this.index$ = this.http.get<VutIndexFile>('/data/vut/index.json').pipe(
        catchError(() => of(null)),
        shareReplay(1),
      );
    }
    return this.index$;
  }

  /** Index entries for one track, newest season first. */
  seasonsFor(track: VutTrack): Observable<VutIndexEntry[]> {
    return this.getIndex().pipe(
      map(index => (index?.seasons ?? []).filter(s => s.track === track).reverse()),
    );
  }

  getSeason(track: VutTrack, season: string): Observable<VutSeasonFile | null> {
    const key = `${track}-${season}`;
    if (!this.seasonCache.has(key)) {
      this.seasonCache.set(
        key,
        this.http.get<VutSeasonFile>(`/data/vut/${key}.json`).pipe(
          catchError(() => of(null)),
          shareReplay(1),
        ),
      );
    }
    return this.seasonCache.get(key)!;
  }

  /**
   * Every season on file where the player has a card or fell short, both
   * tracks, newest first within each track.
   */
  playerSeasons(ref: VutPlayerRef): Observable<VutPlayerSeason[]> {
    return this.getIndex().pipe(
      switchMap(index => {
        const entries = [...(index?.seasons ?? [])].reverse();
        if (!entries.length) return of([] as VutPlayerSeason[]);
        return forkJoin(
          entries.map(entry =>
            this.getSeason(entry.track, entry.season).pipe(map(file => this.findPlayer(entry, file, ref))),
          ),
        );
      }),
      map(results => results.filter((r): r is VutPlayerSeason => r !== null)),
    );
  }

  private findPlayer(entry: VutIndexEntry, file: VutSeasonFile | null, ref: VutPlayerRef): VutPlayerSeason | null {
    if (!file) return null;
    const id = ref.overstatId ? String(ref.overstatId) : null;
    const name = ref.name?.trim().toLowerCase() || null;
    const matches = (p: { playerId: string; name: string }) =>
      id ? p.playerId === id : !!name && p.name.toLowerCase() === name;
    const card = file.cards.find(matches) ?? null;
    if (card) return { entry, card, shortfall: null };
    const short = file.ineligible.find(matches);
    if (short) {
      return {
        entry,
        card: null,
        shortfall: {
          matches: short.matches,
          sets: short.sets,
          needMatches: Math.max(0, file.eligibility.minMatches - short.matches),
          needSets: Math.max(0, file.eligibility.minSets - short.sets),
        },
      };
    }
    return null;
  }

  // ── Opened packs (this browser) ───────────────────────────────────────────

  isOpened(cardId: string): boolean {
    return this.readOpened().has(cardId);
  }

  /** Idempotent: opening twice changes nothing. */
  markOpened(cardId: string): void {
    const opened = this.readOpened();
    if (opened.has(cardId)) return;
    opened.add(cardId);
    this.writeOpened(opened);
  }

  /** Dev helper: seal a card again so the reveal can be re-watched. */
  reseal(cardId: string): void {
    const opened = this.readOpened();
    if (opened.delete(cardId)) this.writeOpened(opened);
  }

  private readOpened(): Set<string> {
    try {
      const raw = globalThis.localStorage?.getItem(OPENED_KEY);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  }

  private writeOpened(opened: Set<string>): void {
    try {
      globalThis.localStorage?.setItem(OPENED_KEY, JSON.stringify([...opened]));
    } catch {
      // Storage full or blocked: the pack just opens again next visit.
    }
  }
}
