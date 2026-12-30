import { ChangeDetectionStrategy, Component, OnInit, effect, inject, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import {
  LeagueApplicationService,
  OwnLeagueApplication,
  REVIEW_STATUS_LABELS,
  isEditable,
} from '../../services/league-application.service';
import { LeagueSignupEditService, SEASON_STARTED_CLOSED, TeamSignup } from '../../services/league-signup-edit.service';
import { LeagueSeasonService, formatDeadline } from '../../services/league-season.service';

/**
 * A team's own league applications: answers and review status, for any of
 * the team's three players. Changes are made on the signup page's edit mode
 * (/league/signup/edit/:teamId): saved straight away until the season's
 * priority deadline, sent to League admins as a request after it. Once the
 * season starts, only an open request can still be changed; past the deadline
 * the page asks the Worker which it is, so core decides. Scores
 * and admin notes are never sent here.
 */
@Component({
  selector: 'app-my-application',
  imports: [DatePipe, RouterModule, ApplicationQuestionsComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="page">
      <div class="page-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <h1>My Application</h1>
      </div>

      <div class="page-body">
        @if (authReady && !auth.signedIn()) {
          <div class="card center">
            <h2>Sign In to See Your Application</h2>
            <p>Any of your team's three players can view and edit it.</p>
            <button type="button" class="btn-primary" (click)="auth.signIn('/league/application')">Sign in with Discord</button>
          </div>
        }

        @if (auth.signedIn()) {
          @if (loadError) {
            <p class="error-banner">{{ loadError }}</p>
          }
          @if (loading) {
            <p class="muted">Loading…</p>
          }

          @if (loaded && applications.length === 0) {
            <div class="card center">
              <h2>No Applications Yet</h2>
              @if (leagueSeasons.showSignupLinks()) {
                <p>You're not on a team that has applied. One of your players can apply from the signup page.</p>
                <a routerLink="/league/signup" class="btn-primary">League Signup</a>
              } @else {
                <p>You're not on a team that has applied.</p>
              }
            </div>
          }

          @for (item of applications; track item.application.teamId) {
            <div class="card" [class.highlight]="item.application.teamId === focusTeamId" [id]="'team-' + item.application.teamId">
              <div class="card-head">
                <div>
                  <h2>{{ item.application.teamName }}</h2>
                  <p class="muted">
                    Submitted {{ item.application.submittedAt | date: 'MMM d, y' }}
                    @if (item.lastEditedAt) {
                      · Edited {{ item.lastEditedAt | date: 'MMM d, y, h:mm a' }}
                    }
                  </p>
                </div>
                <span class="status" [attr.data-status]="item.application.reviewStatus">
                  {{ statusLabels[item.application.reviewStatus] }}
                </span>
              </div>

              <div class="card-actions">
                @if (!leagueSeasons.showSignupLinks()) {
                  <span class="muted">Signups are turned off on this site, so applications can't be changed here.</span>
                } @else if (editable(item)) {
                  <span class="muted">
                    You can change your team, roster and answers until {{ formatDeadline(item.application.signupPrioEndDate) }}.
                    @if (item.application.reviewStatus !== 'pending') {
                      Admins have reviewed it, so a change sends it back to pending review.
                    }
                  </span>
                  <a class="btn-primary" [routerLink]="['/league/signup/edit', item.application.teamId]">Edit Application</a>
                } @else {
                  @switch (lateChange(item)) {
                    @case ('checking') {
                      <span class="muted">Checking whether changes are open…</span>
                    }
                    @case ('closed') {
                      <span class="muted">{{ closedReason(item) }}</span>
                      @if (hasPastRequests(item)) {
                        <a class="btn-outline" [routerLink]="['/league/signup/edit', item.application.teamId]">View Past Requests</a>
                      }
                    }
                    @case ('open-request') {
                      <span class="muted">The season has started, but you can still update or withdraw your open change request.</span>
                      <a class="btn-outline" [routerLink]="['/league/signup/edit', item.application.teamId]">View Your Request</a>
                    }
                    @default {
                      <span class="muted">The priority deadline has passed, so changes go to League admins as a request.</span>
                      <a class="btn-outline" [routerLink]="['/league/signup/edit', item.application.teamId]">Request a Change</a>
                    }
                  }
                }
              </div>

              <h3>About Your Team</h3>
              <app-application-questions [questions]="item.form.questions" section="team"
                [answers]="item.application.answers" [readonly]="true" />
              <h3>League Rules</h3>
              <app-application-questions [questions]="item.form.questions" section="rules"
                [answers]="item.application.answers" [readonly]="true" />

            </div>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .page { min-height: 100vh; background: var(--vesa-void); color: var(--vesa-text); padding-bottom: 5rem; }
    .page-header { text-align: center; padding: 48px 24px 8px; }
    .page-header h1 {
      font-family: var(--font-display);
      font-size: clamp(32px, 5vw, 52px);
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      margin: 0;
    }
    .back-link {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      text-decoration: none;
      margin-bottom: 20px;
    }
    .page-body { max-width: 760px; margin: 2.5rem auto 0; padding: 0 1.5rem; display: flex; flex-direction: column; gap: 1.5rem; }
    .card { background: var(--vesa-panel); border: 1px solid var(--vesa-line); border-radius: 6px; padding: 2rem; }
    .card.highlight { border-color: var(--vesa-red); }
    .card.center { text-align: center; }
    .card h2 { font-family: var(--font-display); text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 4px; }
    .card h3 {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      margin: 1.75rem 0 0.75rem;
      padding-top: 1.25rem;
      border-top: 1px solid var(--vesa-line);
    }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
    .card-actions { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-top: 1.25rem; flex-wrap: wrap; }
    .muted { color: var(--vesa-faint); font-size: 13px; margin: 0; }
    .status {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      padding: 5px 10px;
      border-radius: 4px;
      white-space: nowrap;
      background: var(--vesa-line);
    }
    .status[data-status='accepted'] { background: rgba(46, 204, 113, 0.15); color: #2ecc71; }
    .status[data-status='waitlisted'] { background: rgba(241, 196, 15, 0.15); color: #f1c40f; }
    .status[data-status='rejected'] { background: var(--vesa-red-dim); color: var(--vesa-red); }
    .error-banner {
      font-size: 0.85rem;
      color: var(--vesa-red);
      background: var(--vesa-red-dim);
      border: 1px solid rgba(255, 44, 92, 0.35);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
    }
    .btn-primary, .btn-outline {
      display: inline-block;
      border-radius: 4px;
      padding: 10px 20px;
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary { background: var(--vesa-red); color: #fff; border: none; }
    .btn-primary:disabled, .btn-outline:disabled { opacity: 0.4; cursor: not-allowed; }
    .btn-outline { background: transparent; color: var(--vesa-text); border: 1px solid var(--vesa-line-strong); }
  `],
})
export class MyApplicationComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly leagueApplicationService = inject(LeagueApplicationService);
  private readonly signupEditService = inject(LeagueSignupEditService);
  protected readonly leagueSeasons = inject(LeagueSeasonService);
  /** ?team=<id>, e.g. from the signup success page: shown first and outlined. */
  readonly focusTeamId = inject(ActivatedRoute).snapshot.queryParamMap.get('team');

  readonly statusLabels = REVIEW_STATUS_LABELS;
  readonly formatDeadline = formatDeadline;

  applications: OwnLeagueApplication[] = [];
  loading = false;
  loaded = false;
  loadError: string | null = null;

  authReady = false;
  private loadSub: Subscription | null = null;

  /** By team ID, for teams past the priority deadline when the page loaded, if the check worked. */
  private lateSignups: Record<string, TeamSignup> = {};
  /** Team IDs whose check is running. */
  private readonly checking = new Set<string>();
  private lateSubs = new Subscription();

  constructor() {
    // On a shared computer, signing out must take the team's answers and
    // review status off the screen; signing back in loads them again.
    effect(() => {
      const signedIn = this.auth.signedIn();
      untracked(() => {
        if (!signedIn) this.clear();
        else if (this.authReady && !this.loaded && !this.loading) this.load();
      });
    });
  }

  ngOnInit() {
    void this.auth.ready.then(() => {
      this.authReady = true;
      if (this.auth.signedIn()) {
        this.load();
      }
    });
  }

  editable(item: OwnLeagueApplication): boolean {
    return isEditable(item.application);
  }

  /**
   * What a team past the priority deadline can do now. With no answer (the
   * check failed, or the deadline passed with the page open), offer a request:
   * the edit page checks again.
   */
  lateChange(item: OwnLeagueApplication): 'checking' | 'closed' | 'open-request' | 'request' {
    if (this.checking.has(item.application.teamId)) return 'checking';
    const team: TeamSignup | undefined = this.lateSignups[item.application.teamId];
    if (team?.editMode === 'closed') return 'closed';
    if (!team || new Date() < new Date(team.startDate)) return 'request';
    // The season can have started since this was loaded.
    return team.pendingRequest ? 'open-request' : 'closed';
  }

  closedReason(item: OwnLeagueApplication): string {
    return this.lateSignups[item.application.teamId]?.closedReason ?? SEASON_STARTED_CLOSED;
  }

  /** The edit page lists them, with admins' notes, even once changes are closed. */
  hasPastRequests(item: OwnLeagueApplication): boolean {
    return !!this.lateSignups[item.application.teamId]?.pastRequests.length;
  }

  private checkLateSignups() {
    this.resetLateSignups();
    // The Worker refuses these where signups are disabled, and the page offers no changes there.
    if (!this.leagueSeasons.showSignupLinks()) return;
    for (const item of this.applications) {
      if (this.editable(item)) continue;
      const { teamId } = item.application;
      this.checking.add(teamId);
      this.lateSubs.add(
        this.signupEditService.getTeam(teamId).subscribe({
          next: team => {
            this.checking.delete(teamId);
            this.lateSignups[teamId] = team;
          },
          error: err => {
            this.checking.delete(teamId);
            console.warn('Checking whether a signup can change failed', err);
          },
        }),
      );
    }
  }

  private resetLateSignups() {
    this.lateSubs.unsubscribe();
    this.lateSubs = new Subscription();
    this.lateSignups = {};
    this.checking.clear();
  }

  /** Forgets everything loaded for the signed-in player. */
  private clear() {
    this.loadSub?.unsubscribe();
    this.loadSub = null;
    this.resetLateSignups();
    this.applications = [];
    this.loading = false;
    this.loaded = false;
    this.loadError = null;
  }

  load() {
    this.loadSub?.unsubscribe();
    this.loading = true;
    this.loadError = null;
    this.loadSub = this.leagueApplicationService.mine().subscribe({
      next: applications => {
        if (!this.auth.signedIn()) return;
        // The linked team first; otherwise newest first, as the Worker sends them.
        this.applications = [
          ...applications.filter(a => a.application.teamId === this.focusTeamId),
          ...applications.filter(a => a.application.teamId !== this.focusTeamId),
        ];
        this.loading = false;
        this.loaded = true;
        this.checkLateSignups();
      },
      error: err => {
        this.loading = false;
        this.loadError = 'Your applications failed to load. Refresh the page, or reach out in Discord if it keeps failing.';
        console.error('Loading league applications failed', err);
      },
    });
  }
}
