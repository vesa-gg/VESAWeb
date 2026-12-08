import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ChipComponent } from '../../components/ui';
import { PREVIEW_ACCOUNTS } from '../../auth/preview-accounts';
import { safeReturnTo } from '../../auth/auth.service';
import { AUTH_PAGE_STYLES } from './auth-page.styles';

/**
 * /auth/preview: stands in for Discord's authorize screen until a Discord
 * application is connected (#78). Pick a sample account, then Authorize or
 * Cancel; both go to /auth/callback just as Discord (via Nhost) will.
 * Delete this page when real login lands.
 */
@Component({
    selector: 'app-auth-preview',
    imports: [ChipComponent],
    template: `
    <div class="auth-page">
      <div class="preview-note" role="note">
        <app-chip variant="red">Preview</app-chip>
        <span>This screen stands in for Discord's. No Discord app is connected yet, so pick a sample account.</span>
      </div>

      <div class="card">
        <p class="eyebrow"><span class="tick">▸</span> Discord authorization</p>
        <h1>VESA wants to access your Discord account</h1>
        <p class="lede">Discord will share:</p>
        <ul class="scopes">
          <li><span class="scope">identify</span> Your username, avatar and Discord ID</li>
          <li><span class="scope">email</span> Your email address</li>
        </ul>
        <p class="fine">VESA never sees your Discord password, and can't read your messages or join servers for you.</p>

        <fieldset class="accounts">
          <legend>Sign in as</legend>
          @for (a of accounts; track a.id) {
            <label class="account" [class.selected]="selected() === a.id">
              <input type="radio" name="account" [value]="a.id" [checked]="selected() === a.id" (change)="selected.set(a.id)" />
              <span class="account-name">{{ a.label }}</span>
              <span class="perms">
                @for (p of a.session.permissions; track p) {
                  <app-chip variant="neutral">{{ p }}</app-chip>
                } @empty {
                  <span class="no-perms">no staff roles</span>
                }
              </span>
            </label>
          }
        </fieldset>

        <div class="actions">
          <button type="button" class="btn ghost small" (click)="cancel()">Cancel</button>
          <button type="button" class="btn primary small" (click)="authorize()">Authorize</button>
        </div>
      </div>
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        AUTH_PAGE_STYLES,
        `
      .scopes {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: 8px;
        font-size: 14px;
      }
      .scopes li { display: flex; gap: 10px; align-items: baseline; }
      .scope {
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--vesa-blue);
        min-width: 64px;
      }
      .accounts {
        border: none;
        border-top: 1px solid var(--vesa-line);
        margin: 22px 0 0;
        padding: 18px 0 0;
        display: grid;
        gap: 8px;
      }
      .accounts legend {
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        color: var(--vesa-faint);
        padding: 0;
        margin-bottom: 10px;
        float: left;
        width: 100%;
      }
      .account {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        border: 1px solid var(--vesa-line);
        border-radius: 6px;
        cursor: pointer;
        font-size: 14px;
      }
      .account:hover { border-color: var(--vesa-line-strong); }
      .account.selected { border-color: var(--vesa-blue); background: var(--vesa-blue-dim); }
      .account input { accent-color: var(--vesa-blue); margin: 0; }
      .account-name { flex: 1; }
      .perms { display: inline-flex; gap: 4px; flex-wrap: wrap; }
      .no-perms { font-size: 12px; color: var(--vesa-faint); }
    `,
    ]
})
export class AuthPreviewComponent {
  private readonly router = inject(Router);
  private readonly returnTo = safeReturnTo(inject(ActivatedRoute).snapshot.queryParamMap.get('returnTo'));

  readonly accounts = PREVIEW_ACCOUNTS;
  readonly selected = signal(PREVIEW_ACCOUNTS[0].id);

  authorize(): void {
    this.router.navigate(['/auth/callback'], { queryParams: { preview: this.selected(), returnTo: this.returnTo }, replaceUrl: true });
  }

  cancel(): void {
    this.router.navigate(['/auth/callback'], { queryParams: { error: 'access_denied', returnTo: this.returnTo }, replaceUrl: true });
  }
}
