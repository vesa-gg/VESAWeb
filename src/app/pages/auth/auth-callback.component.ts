import { Component, OnDestroy, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService, safeReturnTo } from '../../auth/auth.service';
import { AUTH_PAGE_STYLES } from './auth-page.styles';

type CallbackState = 'working' | 'cancelled' | 'failed';

/**
 * /auth/callback: where Discord (via Nhost) sends people back after sign-in.
 * Finishes sign-in, then returns to the page they started from.
 */
@Component({
    selector: 'app-auth-callback',
    imports: [RouterModule],
    template: `
    <div class="auth-page">
      <div class="card center" aria-live="polite">
        @switch (state()) {
          @case ('working') {
            <div class="spinner" aria-hidden="true"></div>
            <h1>Signing you in</h1>
            <p class="lede">Finishing up with Discord…</p>
          }
          @case ('cancelled') {
            <p class="eyebrow"><span class="tick">▸</span> Sign-in cancelled</p>
            <h1>You're not signed in</h1>
            <p class="lede">Discord sign-in was cancelled, so nothing was shared with VESA.</p>
            <div class="actions">
              <a class="btn ghost small" [routerLink]="returnTo">Go back</a>
              <button type="button" class="btn primary small" (click)="retry()">Try again</button>
            </div>
          }
          @case ('failed') {
            <p class="eyebrow"><span class="tick">▸</span> Sign-in failed</p>
            <h1>Something went wrong</h1>
            <p class="lede">We couldn't finish signing you in. Try again, and if it keeps happening, let us know in Discord.</p>
            <div class="actions">
              <a class="btn ghost small" [routerLink]="returnTo">Go back</a>
              <button type="button" class="btn primary small" (click)="retry()">Try again</button>
            </div>
          }
        }
      </div>
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        AUTH_PAGE_STYLES,
        `
      .spinner {
        width: 28px;
        height: 28px;
        margin: 4px auto 18px;
        border: 2px solid var(--vesa-line-strong);
        border-top-color: var(--vesa-red);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
    `,
    ]
})
export class AuthCallbackComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;
  private timer?: ReturnType<typeof setTimeout>;

  readonly returnTo = safeReturnTo(this.params.get('returnTo'));
  readonly state = signal<CallbackState>('working');

  ngOnInit(): void {
    if (this.params.get('error')) {
      this.state.set('cancelled');
      return;
    }
    if (!this.auth.completeSignIn(this.params.get('preview'))) {
      this.state.set('failed');
      return;
    }
    // Brief pause so the step is visible in the preview; real sign-in waits on Nhost and /me here.
    this.timer = setTimeout(() => this.router.navigateByUrl(this.returnTo, { replaceUrl: true }), 600);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  retry(): void {
    this.auth.signIn(this.returnTo);
  }
}
