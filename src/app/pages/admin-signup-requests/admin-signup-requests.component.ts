import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { ChangedValueComponent } from '../../components/application-review/changed-value.component';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import type { SeasonRecord } from '../../admin/season-form';
import {
  AdminSignupRequest,
  FieldValue,
  LeagueSignupEditService,
  REQUEST_STATUS_LABELS,
  RequestStatusFilter,
  fieldLabel,
  fieldValue,
  sameFieldValue,
} from '../../services/league-signup-edit.service';
import { REVIEW_STATUS_LABELS, type ApplicationReviewStatus } from '../../services/league-application.service';

/** One changed field of a request, as the table shows it. */
export interface RequestFieldRow {
  field: string;
  label: string;
  /** The signup when the team made the request. */
  before: FieldValue | null;
  requested: FieldValue | null;
  /** The signup now; differs from `before` when it changed since. */
  now: FieldValue | null;
  changedSince: boolean;
}

/** The rows for a request: every field it changes, before, as requested, and now. */
export function requestRows(request: AdminSignupRequest): RequestFieldRow[] {
  return request.changedFields.map(field => {
    const before = fieldValue(request.previous, field);
    const now = fieldValue(request.current, field);
    return {
      field,
      label: fieldLabel(field, request.questionLabels),
      before,
      requested: fieldValue(request.proposed, field),
      now,
      changedSince: request.current !== null && !sameFieldValue(request.previous, request.current, field),
    };
  });
}

const reviewStatusLabel = (status: string) => REVIEW_STATUS_LABELS[status as ApplicationReviewStatus] ?? status;

/** The newest season first, by start date. */
export function newestFirst(seasons: SeasonRecord[]): SeasonRecord[] {
  return [...seasons].sort((a, b) => b.startDate.localeCompare(a.startDate));
}

/**
 * Teams' signup change requests, made after the season's priority deadline
 * (docs/features/signup-change-requests.md in core). League admins see what
 * each request changes, before and as requested, and the signup as it is now,
 * and approve or deny it with an optional note for the team. Approving
 * applies the change without touching the application's review status. A
 * request made against a signup that has changed since is stale: it can only
 * be denied. The Worker and core check `manage_signups_league` (League Admin, Head of League).
 */
@Component({
  selector: 'app-admin-signup-requests',
  imports: [ChangedValueComponent, DatePipe, FormsModule, RouterModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="page">
      <div class="page-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <h1>Signup Change Requests</h1>
      </div>

      <div class="page-body">
        @if (authReady && !auth.signedIn()) {
          <div class="card center">
            <h2>Sign In to Review Requests</h2>
            <p>League admins approve or deny teams' signup changes here.</p>
            <button type="button" class="btn-primary" (click)="auth.signIn('/admin/signup-requests')">Sign in with Discord</button>
          </div>
        }

        @if (auth.signedIn()) {
          <div class="filters">
            <label>
              Season
              <select class="input" [(ngModel)]="seasonId" (ngModelChange)="load()" [disabled]="seasons.length === 0">
                @for (season of seasons; track season.id) {
                  <option [value]="season.id">{{ season.name }}</option>
                }
              </select>
            </label>
            <label>
              Status
              <select class="input" [(ngModel)]="status" (ngModelChange)="load()">
                <option value="pending">Waiting</option>
                <option value="approved">Approved</option>
                <option value="denied">Denied</option>
                <option value="withdrawn">Withdrawn</option>
                <option value="all">All</option>
              </select>
            </label>
          </div>

          @if (loadError) {
            <p class="error-banner">{{ loadError }}</p>
          }
          @if (loading) {
            <p class="muted">Loading…</p>
          }
          @if (loaded && requests.length === 0) {
            <div class="card center">
              <p class="muted">No {{ status === 'all' ? '' : status === 'pending' ? 'waiting ' : status + ' ' }}requests for this season.</p>
            </div>
          }

          @for (request of requests; track request.id) {
            <div class="card">
              <div class="card-head">
                <div>
                  <h2>{{ request.teamName }}</h2>
                  <p class="muted">
                    Requested by {{ request.requestedBy.name || request.requestedBy.discordId }}
                    on {{ request.requestedAt | date: 'MMM d, y, h:mm a' }}
                  </p>
                </div>
                <div class="badges">
                  @if (request.stale) {
                    <span class="badge stale" title="The signup changed after this request was made">Out of date</span>
                  }
                  <span class="badge" [attr.data-status]="request.status">{{ statusLabels[request.status] }}</span>
                </div>
              </div>

              <table class="diff">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Before</th>
                    <th>Requested</th>
                    @if (request.current && request.stale) {
                      <th>Now</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of rows(request); track row.field) {
                    <tr>
                      <th scope="row">{{ row.label }}</th>
                      <td class="before"><app-changed-value [value]="row.before" /></td>
                      <td class="requested"><app-changed-value [value]="row.requested" /></td>
                      @if (request.current && request.stale) {
                        <td [class.changed]="row.changedSince"><app-changed-value [value]="row.now" /></td>
                      }
                    </tr>
                  }
                </tbody>
              </table>

              @if (request.status === 'pending') {
                @if (request.stale) {
                  <p class="warning">
                    The team's signup changed after this request was made, so it can only be denied.
                    The team can send a new request.
                  </p>
                }
                @if (!request.current) {
                  <p class="warning">This team is gone, so the request can only be denied.</p>
                }
                @if (newPlayersNotInDiscord(request); as names) {
                  <p class="warning">
                    {{ names }} {{ request.newPlayersNotInLeagueDiscord.length === 1 ? "isn't" : "aren't" }} in the League Discord.
                    New players have to be in it to join a team; you can still approve if you know why.
                  </p>
                }
                @for (other of request.playersOnOtherTeams; track other.player.discordId + other.team.teamId) {
                  <p class="warning">{{ onOtherTeam(request, other) }}</p>
                }
                <label class="note">
                  Note for the team <span class="muted">(optional)</span>
                  <textarea class="input" rows="2" maxlength="1000" [(ngModel)]="notes[request.id]"
                    placeholder="e.g. Approved: roster swap confirmed in Discord"></textarea>
                </label>
                @if (decideErrors[request.id]) {
                  <p class="error-banner">{{ decideErrors[request.id] }}</p>
                }
                <div class="card-foot">
                  <button type="button" class="btn-outline" (click)="decide(request, 'deny')" [disabled]="deciding !== null">
                    {{ deciding === request.id + ':deny' ? 'Denying…' : 'Deny' }}
                  </button>
                  <button type="button" class="btn-primary" (click)="decide(request, 'approve')"
                    [disabled]="deciding !== null || request.stale || !request.current">
                    {{ deciding === request.id + ':approve' ? 'Approving…' : 'Approve' }}
                  </button>
                </div>
              } @else if (request.decidedAt) {
                <p class="muted decided">
                  {{ statusLabels[request.status] }} {{ request.decidedAt | date: 'MMM d, y, h:mm a' }}
                  @if (request.decisionNote) {
                    · “{{ request.decisionNote }}”
                  }
                </p>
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
    .page-body { max-width: 1040px; margin: 2.5rem auto 0; padding: 0 1.5rem; display: flex; flex-direction: column; gap: 1.25rem; }
    .filters { display: flex; gap: 1rem; flex-wrap: wrap; }
    .filters label, .note { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--vesa-faint); }
    .input {
      background: var(--vesa-void);
      color: var(--vesa-text);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 8px 10px;
      font: inherit;
      font-size: 14px;
    }
    .card { background: var(--vesa-panel); border: 1px solid var(--vesa-line); border-radius: 6px; padding: 1.5rem; }
    .card.center { text-align: center; }
    .card h2 { font-family: var(--font-display); text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 4px; }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1rem; }
    .card-foot { display: flex; justify-content: flex-end; gap: 0.75rem; margin-top: 1rem; }
    .badges { display: flex; gap: 0.5rem; flex-wrap: wrap; justify-content: flex-end; }
    .badge {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      padding: 5px 10px;
      border-radius: 4px;
      white-space: nowrap;
      background: var(--vesa-line);
    }
    .badge[data-status='approved'] { background: rgba(46, 204, 113, 0.15); color: #2ecc71; }
    .badge[data-status='denied'] { background: var(--vesa-red-dim); color: var(--vesa-red); }
    .badge.stale { background: rgba(241, 196, 15, 0.15); color: #f1c40f; }
    .diff { width: 100%; border-collapse: collapse; font-size: 13px; }
    .diff th, .diff td { text-align: left; vertical-align: top; padding: 8px 10px; border-top: 1px solid var(--vesa-line); }
    .diff thead th {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      border-top: none;
    }
    .diff tbody th { color: var(--vesa-dim); font-weight: 600; white-space: nowrap; }
    .diff td { white-space: pre-wrap; word-break: break-word; }
    .diff .before { color: var(--vesa-faint); }
    .diff .requested { color: var(--vesa-text); }
    .diff .changed { color: #f1c40f; }
    .warning { font-size: 13px; color: #f1c40f; margin: 1rem 0 0; }
    .note { margin-top: 1rem; }
    .muted { color: var(--vesa-faint); font-size: 13px; margin: 0; }
    .decided { margin-top: 1rem; }
    .error-banner {
      font-size: 0.85rem;
      color: var(--vesa-red);
      background: var(--vesa-red-dim);
      border: 1px solid rgba(255, 44, 92, 0.35);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
      margin: 1rem 0 0;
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
    }
    .btn-primary { background: var(--vesa-red); color: #fff; border: none; }
    .btn-outline { background: transparent; color: var(--vesa-text); border: 1px solid var(--vesa-line-strong); }
    .btn-primary:disabled, .btn-outline:disabled { opacity: 0.4; cursor: not-allowed; }
  `],
})
export class AdminSignupRequestsComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly seasonApi = inject(LeagueSeasonApiService);
  private readonly signupEdits = inject(LeagueSignupEditService);

  readonly statusLabels = REQUEST_STATUS_LABELS;

  authReady = false;
  seasons: SeasonRecord[] = [];
  seasonId = '';
  status: RequestStatusFilter = 'pending';
  requests: AdminSignupRequest[] = [];
  loading = false;
  loaded = false;
  loadError: string | null = null;
  notes: Record<string, string> = {};
  decideErrors: Record<string, string> = {};
  /** `<requestId>:<approve|deny>` while a decision is being sent. */
  deciding: string | null = null;
  private loadGeneration = 0;
  private readonly rowCache = new WeakMap<AdminSignupRequest, RequestFieldRow[]>();

  ngOnInit() {
    void this.auth.ready.then(async () => {
      this.authReady = true;
      if (!this.auth.signedIn()) return;
      const load = await this.seasonApi.listSeasons();
      if (load.source !== 'live') {
        this.loadError = `The seasons failed to load: ${load.reason}`;
        return;
      }
      this.seasons = newestFirst(load.seasons);
      this.seasonId = this.seasons[0]?.id ?? '';
      if (this.seasonId) this.load();
      else this.loadError = 'There are no seasons yet.';
    });
  }

  rows(request: AdminSignupRequest): RequestFieldRow[] {
    let rows = this.rowCache.get(request);
    if (!rows) {
      rows = requestRows(request);
      this.rowCache.set(request, rows);
    }
    return rows;
  }

  load() {
    if (!this.seasonId) return;
    const generation = ++this.loadGeneration;
    this.loading = true;
    this.loadError = null;
    this.signupEdits.listRequests(this.seasonId, this.status).subscribe({
      next: requests => {
        if (generation !== this.loadGeneration) return;
        this.requests = requests;
        this.loading = false;
        this.loaded = true;
      },
      error: (err: Error) => {
        if (generation !== this.loadGeneration) return;
        this.loading = false;
        this.loaded = false;
        this.requests = [];
        this.loadError = err.message || 'The requests failed to load.';
      },
    });
  }

  /** Names of the players this request adds who aren't in the League Discord, or null. */
  newPlayersNotInDiscord(request: AdminSignupRequest): string | null {
    const ids = request.newPlayersNotInLeagueDiscord ?? [];
    if (ids.length === 0) return null;
    return request.proposed.players
      .filter(player => ids.includes(player.discordId))
      .map(player => player.name)
      .join(' and ');
  }

  /** "Ace is also on Hawks (Accepted). This team is Pending review." */
  onOtherTeam(request: AdminSignupRequest, { player, team }: AdminSignupRequest['playersOnOtherTeams'][number]): string {
    const other = team.reviewStatus ? ` (${reviewStatusLabel(team.reviewStatus)})` : '';
    const own = request.reviewStatus ? ` ${request.teamName} is ${reviewStatusLabel(request.reviewStatus)}.` : '';
    return `${player.name ?? 'A player'} is also on ${team.teamName}${other}.${own}`;
  }

  decide(request: AdminSignupRequest, decision: 'approve' | 'deny') {
    if (this.deciding) return;
    this.deciding = `${request.id}:${decision}`;
    delete this.decideErrors[request.id];
    const note = this.notes[request.id] ?? '';
    const call: Observable<unknown> = decision === 'approve'
      ? this.signupEdits.approve(request.id, note)
      : this.signupEdits.deny(request.id, note);
    call.subscribe({
      next: () => {
        this.deciding = null;
        delete this.notes[request.id];
        this.load();
      },
      error: (err: Error) => {
        this.deciding = null;
        this.decideErrors[request.id] = err.message || 'That failed. Reload and try again.';
      },
    });
  }
}
