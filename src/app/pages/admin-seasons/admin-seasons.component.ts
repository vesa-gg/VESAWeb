import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { AdminLeagueSeasonsComponent } from '../admin/admin-league-seasons.component';

/**
 * Season setup on its own page, live in production while the rest of /admin
 * is still a preview. Signed-in league admins see the seasons; only
 * `manage_seasons` holders can create or edit one. The Worker and core check
 * both, so this page only decides what to show.
 */
@Component({
  selector: 'app-admin-seasons',
  imports: [RouterModule, AdminLeagueSeasonsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <h1>League Seasons</h1>
      </div>
      <div class="page-body">
        @if (authReady()) {
          @if (auth.signedIn()) {
            <app-admin-league-seasons [liveOnly]="true" />
          } @else {
            <div class="card">
              <h2>Sign In to Set Up Seasons</h2>
              <p>Head of League can create and edit seasons here.</p>
              <button type="button" class="btn-primary" (click)="auth.signIn('/admin/seasons')">Sign in with Discord</button>
            </div>
          }
        } @else {
          <p class="muted">Loading…</p>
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
    .page-body { max-width: 1040px; margin: 2.5rem auto 0; padding: 0 1.5rem; }
    .card { background: var(--vesa-panel); border: 1px solid var(--vesa-line); border-radius: 6px; padding: 2rem; text-align: center; }
    .card h2 { font-family: var(--font-display); text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 4px; }
    .card p { color: var(--vesa-dim); margin: 0 0 1.25rem; }
    .muted { color: var(--vesa-faint); font-size: 13px; text-align: center; }
    .btn-primary {
      display: inline-block;
      border-radius: 4px;
      padding: 10px 20px;
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
      background: var(--vesa-red);
      color: #fff;
      border: none;
    }
  `],
})
export class AdminSeasonsComponent {
  readonly auth = inject(AuthService);
  /** False until a stored session is restored, so signed-in admins don't see the sign-in card flash. */
  readonly authReady = signal(false);

  constructor() {
    void this.auth.ready.then(() => this.authReady.set(true));
  }
}
