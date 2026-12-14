import { ChangeDetectionStrategy, Component, OnInit, effect, inject, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { environment } from '../../../environments/environment';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import {
  LeagueApplicationAnswers,
  LeagueApplicationService,
  OwnLeagueApplication,
  REVIEW_STATUS_LABELS,
  isEditable,
  isSectionComplete,
  answersToSubmit,
} from '../../services/league-application.service';

/**
 * A team's own league applications: answers and review status, for any of
 * the team's three players. Editable until the season's signups close, while
 * the application is still pending. Scores and admin notes are never sent here.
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
              <p>You're not on a team that has applied. One of your players can apply from the signup page.</p>
              <a routerLink="/league/signup" class="btn-primary">League Signup</a>
            </div>
          }

          @for (item of applications; track item.application.teamId; let i = $index) {
            <div class="card" [class.highlight]="item.application.teamId === focusTeamId" [id]="'team-' + item.application.teamId">
              <div class="card-head">
                <div>
                  <h2>{{ item.application.teamName }}</h2>
                  <p class="muted">
                    Submitted {{ item.application.submittedAt | date: 'MMM d, y' }}
                    @if (item.application.updatedAt !== item.application.submittedAt) {
                      · Edited {{ item.application.updatedAt | date: 'MMM d, y, h:mm a' }}
                    }
                  </p>
                </div>
                <span class="status" [attr.data-status]="item.application.reviewStatus">
                  {{ statusLabels[item.application.reviewStatus] }}
                </span>
              </div>

              @if (editingIndex !== i) {
                <h3>About Your Team</h3>
                <app-application-questions [questions]="item.form.questions" section="team"
                  [answers]="item.application.answers" [readonly]="true" />
                <h3>League Rules</h3>
                <app-application-questions [questions]="item.form.questions" section="rules"
                  [answers]="item.application.answers" [readonly]="true" />

                <div class="card-foot">
                  @if (editable(item)) {
                    <span class="muted">You can edit until {{ item.application.signupEndDate | date: 'MMM d, y, h:mm a' }}.</span>
                    @if (signupEdit) {
                      <!-- Team, roster and answers; until the priority deadline (the edit page says if it has passed). -->
                      <a class="btn-outline" routerLink="/league/signup" [queryParams]="{ edit: item.application.teamId }">Edit Team & Roster</a>
                    }
                    <button type="button" class="btn-primary" (click)="startEdit(i)" [disabled]="editingIndex !== null">Edit Application</button>
                  } @else {
                    <span class="muted">
                      {{ item.application.reviewStatus === 'pending'
                        ? 'Signups have closed, so this application can no longer be edited.'
                        : 'Admins have reviewed this application, so it can no longer be edited.' }}
                    </span>
                  }
                </div>
              } @else {
                <h3>About Your Team</h3>
                <app-application-questions [questions]="item.form.questions" section="team" [answers]="draft" />
                <h3>League Rules</h3>
                <app-application-questions [questions]="item.form.questions" section="rules" [answers]="draft" />
                @if (saveError) {
                  <p class="error-banner">{{ saveError }}</p>
                }
                <div class="card-foot end">
                  <button type="button" class="btn-outline" (click)="cancelEdit()" [disabled]="saving">Cancel</button>
                  <button type="button" class="btn-primary" (click)="save(item)" [disabled]="!canSave(item) || saving">
                    {{ saving ? 'Saving…' : 'Save Changes' }}
                  </button>
                </div>
              }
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
    .card-foot { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-top: 1.75rem; flex-wrap: wrap; }
    .card-foot.end { justify-content: flex-end; }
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
  /** ?team=<id>, e.g. from the signup success page: shown first and outlined. */
  readonly focusTeamId = inject(ActivatedRoute).snapshot.queryParamMap.get('team');

  readonly statusLabels = REVIEW_STATUS_LABELS;
  /** "Edit Team & Roster", to the signup page in edit mode. */
  readonly signupEdit = environment.features.leagueSignupEdit;

  applications: OwnLeagueApplication[] = [];
  loading = false;
  loaded = false;
  loadError: string | null = null;

  editingIndex: number | null = null;
  draft: LeagueApplicationAnswers = {};
  saving = false;
  saveError: string | null = null;

  authReady = false;
  private loadSub: Subscription | null = null;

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

  /** Forgets everything loaded for the signed-in player. */
  private clear() {
    this.loadSub?.unsubscribe();
    this.loadSub = null;
    this.applications = [];
    this.loading = false;
    this.loaded = false;
    this.loadError = null;
    this.editingIndex = null;
    this.draft = {};
    this.saving = false;
    this.saveError = null;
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
      },
      error: err => {
        this.loading = false;
        this.loadError = 'Your applications failed to load. Refresh the page, or reach out in Discord if it keeps failing.';
        console.error('Loading league applications failed', err);
      },
    });
  }

  startEdit(index: number) {
    this.editingIndex = index;
    this.saveError = null;
    // Deep copy so Cancel leaves the saved answers untouched.
    this.draft = JSON.parse(JSON.stringify(this.applications[index].application.answers));
  }

  cancelEdit() {
    this.editingIndex = null;
    this.draft = {};
  }

  canSave(item: OwnLeagueApplication): boolean {
    const questions = item.form.questions;
    return isSectionComplete(questions, 'team', this.draft) && isSectionComplete(questions, 'rules', this.draft);
  }

  save(item: OwnLeagueApplication) {
    this.saving = true;
    this.saveError = null;
    const answers = answersToSubmit(item.form.questions, this.draft);
    this.leagueApplicationService.update(item.application.teamId, answers, item.application.updatedAt).subscribe({
      next: application => {
        item.application = application;
        this.saving = false;
        this.editingIndex = null;
      },
      error: err => {
        this.saving = false;
        this.saveError = (err as Error).message || 'Saving failed. Please try again.';
      },
    });
  }
}
