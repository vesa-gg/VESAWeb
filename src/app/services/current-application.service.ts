import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { LeagueApplicationService, OwnLeagueApplication } from './league-application.service';
import { LeagueSeasonDates, LeagueSeasonService } from './league-season.service';

/**
 * Whether the signed-in player is on a team that applied to the current season:
 * the "My application" link in the account menu shows only then.
 *
 * The current season is the latest one whose signups have opened. It stays
 * current after they close, until the next season's open, so teams can still
 * reach their application to request a change or check on one. A signup must
 * answer its season's form, so an application belongs to the season when its
 * formId is that form's id; past seasons' applications don't count.
 */
export function hasApplicationForSeason(
  season: LeagueSeasonDates | null,
  applications: OwnLeagueApplication[],
): boolean {
  const formId = season?.applicationFormId;
  return !!formId && applications.some(item => item.application.formId === formId);
}

@Injectable({ providedIn: 'root' })
export class CurrentApplicationService {
  private readonly auth = inject(AuthService);
  private readonly applications = inject(LeagueApplicationService);

  private readonly leagueSeasons = inject(LeagueSeasonService);

  private readonly hasApplicationState = signal(false);
  readonly hasApplication = this.hasApplicationState.asReadonly();
  /** Bumped per check so an answer for a signed-out (or other) user is dropped. */
  private generation = 0;

  constructor() {
    effect(() => {
      const userId = this.auth.userId();
      untracked(() => this.check(userId));
    });
  }

  /** Checks again, e.g. after the signed-in player submits a signup. */
  refresh(): void {
    this.check(this.auth.userId());
  }

  private check(userId: string | null): void {
    const generation = ++this.generation;
    this.hasApplicationState.set(false);
    if (!userId || !environment.features.leagueApplicationPage) return;
    this.leagueSeasons.seasons$.subscribe({
      next: ({ current }) => {
        if (generation !== this.generation || !current?.applicationFormId) return;
        this.applications.mine().subscribe({
          next: applications => {
            if (generation !== this.generation) return;
            this.hasApplicationState.set(hasApplicationForSeason(current, applications));
          },
          error: err => console.warn('Checking for a league application failed', err),
        });
      },
      error: () => {},
    });
  }
}
