import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { LeagueApplicationService, OpenSignup, OwnLeagueApplication } from './league-application.service';

/**
 * Whether the signed-in player is on a team that applied to the season taking
 * signups now: the "My application" link in the account menu shows only then.
 *
 * Core's active season is the one whose signups are open, and a signup there
 * must answer that season's form, so an application belongs to it when its
 * formId is the open form's id. Applications to past seasons (another form)
 * don't count, and the link goes away once signups close.
 */
export function hasApplicationForOpenSignup(
  signup: OpenSignup | null,
  applications: OwnLeagueApplication[],
): boolean {
  const formId = signup?.form?.id;
  return !!formId && applications.some(item => item.application.formId === formId);
}

@Injectable({ providedIn: 'root' })
export class CurrentApplicationService {
  private readonly auth = inject(AuthService);
  private readonly applications = inject(LeagueApplicationService);

  /** GET /api/league-signup, fetched once and shared (the header's ticker uses it too). */
  readonly openSignup$: Observable<OpenSignup | null> = this.applications.openSignup().pipe(shareReplay(1));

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
    this.openSignup$.subscribe({
      next: signup => {
        if (generation !== this.generation || !signup?.form) return;
        this.applications.mine().subscribe({
          next: applications => {
            if (generation !== this.generation) return;
            this.hasApplicationState.set(hasApplicationForOpenSignup(signup, applications));
          },
          error: err => console.warn('Checking for a league application failed', err),
        });
      },
      error: () => {},
    });
  }
}
