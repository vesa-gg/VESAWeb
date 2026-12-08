import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../auth/auth.service';

import { RouterModule } from '@angular/router';
import { ChipComponent } from '../../components/ui';
import { AdminSessionService, PREVIEW_PERSONAS } from '../../admin/admin-session.service';
import { AdminLeagueComponent } from './admin-league.component';
import { AdminScrimsComponent } from './admin-scrims.component';

type AdminTab = 'league' | 'scrims';

/**
 * /admin: league and scrim admin tools.
 *
 * PREVIEW: dev only (adminPreview flag), with mock data. The session comes from
 * AuthService (sample accounts until Discord is connected, #78); the account
 * switcher here is for trying permission combinations and goes away then.
 */
@Component({
    selector: 'app-admin',
    imports: [RouterModule, ChipComponent, AdminLeagueComponent, AdminScrimsComponent],
    template: `
    <div class="admin">
      <div class="preview-banner" role="note">
        <div class="wrap banner-row">
          <app-chip variant="red">Preview</app-chip>
          <span>
            Sample data only. Nothing is saved, and sign-in uses sample accounts until Discord is connected
            (<a href="https://github.com/vesa-gg/VESAWeb/issues/78" target="_blank" rel="noopener noreferrer">#78</a>).
          </span>
        </div>
      </div>

      <section class="wrap head">
        <div>
          <p class="eyebrow"><span class="tick">▸</span> VESA // ADMIN</p>
          <h1>Admin<span class="dot">.</span></h1>
        </div>
        <div class="persona">
          <label for="persona">Switch account</label>
          <select id="persona" (change)="selectPersona($event)">
            @for (p of personas; track p.id) {
              <option [value]="p.id" [selected]="p.id === sessionService.persona().id">{{ p.label }}</option>
            }
          </select>
          @if (session(); as s) {
            <span class="who">
              {{ s.displayName }}
              @for (perm of s.permissions; track perm) {
                <app-chip variant="neutral">{{ perm }}</app-chip>
              }
            </span>
          }
        </div>
      </section>

      <section class="wrap">
        @if (!session()) {
          <div class="gate">
            <h2>Sign in required</h2>
            <p>Staff sign in with Discord and see the tools their roles allow.</p>
            @if (discordLogin) {
              <button type="button" class="btn primary small gate-action" (click)="auth.signIn('/admin')">Sign in with Discord</button>
            }
          </div>
        } @else if (!sessionService.canLeague() && !sessionService.canScrims()) {
          <div class="gate">
            <h2>No admin access</h2>
            <p>Your Discord roles don't grant any admin permissions. Staff roles are managed in Discord.</p>
          </div>
        } @else {
          <div class="tabs" role="tablist">
            @if (sessionService.canLeague()) {
              <button type="button" role="tab" [attr.aria-selected]="tab() === 'league'" [class.active]="tab() === 'league'" (click)="tab.set('league')">League</button>
            }
            @if (sessionService.canScrims()) {
              <button type="button" role="tab" [attr.aria-selected]="tab() === 'scrims'" [class.active]="tab() === 'scrims'" (click)="tab.set('scrims')">Scrims</button>
            }
          </div>

          @if (notice(); as n) {
            <div class="notice" role="status">{{ n }}</div>
          }

          @switch (tab()) {
            @case ('league') { <app-admin-league (preview)="showNotice($event)" /> }
            @case ('scrims') { <app-admin-scrims (preview)="showNotice($event)" /> }
          }
        }
      </section>
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    .admin {
      min-height: 100vh;
      background: var(--vesa-void);
      color: var(--vesa-text);
      padding-bottom: 64px;
    }
    .preview-banner {
      background: var(--vesa-red-dim);
      border-bottom: 1px solid var(--vesa-line);
      font-size: 13px;
      color: var(--vesa-text);
    }
    .banner-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-top: 10px;
      padding-bottom: 10px;
    }
    .preview-banner a { color: var(--vesa-text); }

    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 24px;
      flex-wrap: wrap;
      padding-top: 48px;
      padding-bottom: 28px;
    }
    .head h1 {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: clamp(36px, 5vw, 56px);
      line-height: 1;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin: 14px 0 0;
    }
    .head h1 .dot { color: var(--vesa-red); }

    .persona {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .persona label {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .persona select {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      color: var(--vesa-text);
      font: inherit;
      font-size: 13px;
      padding: 8px 10px;
    }
    .who {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      color: var(--vesa-dim);
      font-size: 13px;
    }

    .tabs {
      display: flex;
      gap: 4px;
      border-bottom: 1px solid var(--vesa-line);
      margin-bottom: 28px;
    }
    .tabs button {
      background: none;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--vesa-dim);
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      padding: 12px 18px;
      margin-bottom: -1px;
      cursor: pointer;
    }
    .tabs button:hover, .tabs button:focus-visible { color: var(--vesa-text); }
    .tabs button.active {
      color: var(--vesa-text);
      border-bottom-color: var(--vesa-red);
    }

    .notice {
      background: var(--vesa-blue-dim);
      border: 1px solid var(--vesa-line);
      border-radius: 4px;
      color: var(--vesa-text);
      font-size: 13px;
      padding: 10px 14px;
      margin-bottom: 20px;
    }

    .gate {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 40px 28px;
      text-align: center;
    }
    .gate h2 {
      font-family: var(--font-display);
      font-size: 26px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin: 0 0 8px;
    }
    .gate p {
      color: var(--vesa-dim);
      max-width: 480px;
      margin: 0 auto;
      font-size: 14px;
    }
    .gate-action { margin-top: 20px; }
  `]
})
export class AdminComponent {
  readonly sessionService = inject(AdminSessionService);
  readonly auth = inject(AuthService);
  readonly discordLogin = environment.features.discordLogin;
  readonly personas = PREVIEW_PERSONAS;
  readonly session = this.sessionService.session;

  private readonly requestedTab = signal<AdminTab>('league');
  readonly notice = signal<string | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;

  /** The requested tab if this session may see it, otherwise the first one it can. */
  readonly tab = Object.assign(
    computed<AdminTab>(() => {
      const want = this.requestedTab();
      if (want === 'league' && this.sessionService.canLeague()) return 'league';
      if (want === 'scrims' && this.sessionService.canScrims()) return 'scrims';
      return this.sessionService.canLeague() ? 'league' : 'scrims';
    }),
    { set: (t: AdminTab) => this.requestedTab.set(t) },
  );

  selectPersona(event: Event): void {
    this.sessionService.selectPersona((event.target as HTMLSelectElement).value);
    this.notice.set(null);
  }

  showNotice(action: string): void {
    this.notice.set(`Preview only: "${action}" would be saved here once admin tools are connected.`);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), 5000);
  }
}
