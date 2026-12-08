import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { PREVIEW_ACCOUNTS, type Permission, type Session } from './preview-accounts';

const STORAGE_KEY = 'vesa.previewSession';

/**
 * Sign-in state for the site.
 *
 * PREVIEW: no Discord application is connected yet (#78), so "Continue with
 * Discord" goes to `/auth/preview`, a stand-in for Discord's authorize screen
 * where you pick a sample account. Everything after that (the callback,
 * the signed-in header, sign-out, permission checks) is the real UI.
 *
 * To connect real login, change two methods and keep the rest:
 * - `signIn()`: call `nhost.auth.signIn({ provider: 'discord', options: { redirectTo } })`
 *   with `redirectTo` = `${origin}/auth/callback?returnTo=...`.
 * - `completeSignIn()`: let Nhost pick up the refresh token from the URL,
 *   then load `session` from the Worker's `GET /me` (including `playerId`,
 *   from the auth.users -> players link).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly sessionState = signal<Session | null>(loadStoredSession());

  readonly session = this.sessionState.asReadonly();
  readonly signedIn = computed(() => this.sessionState() !== null);
  readonly isAnyAdmin = computed(() => (this.sessionState()?.permissions.length ?? 0) > 0);

  /** Start sign-in, coming back to `returnTo` (a path on this site) afterwards. */
  signIn(returnTo: string = this.router.url): void {
    this.router.navigate(['/auth/preview'], { queryParams: { returnTo: safeReturnTo(returnTo) } });
  }

  /** Finish sign-in after the provider redirects back. Returns false if it failed. */
  completeSignIn(previewAccountId: string | null): boolean {
    const account = PREVIEW_ACCOUNTS.find((a) => a.id === previewAccountId);
    if (!account) {
      return false;
    }
    this.setSession(account.session, account.id);
    return true;
  }

  signOut(): void {
    this.setSession(null, null);
  }

  can(permission: Permission): boolean {
    return this.sessionState()?.permissions.includes(permission) ?? false;
  }

  private setSession(session: Session | null, accountId: string | null): void {
    this.sessionState.set(session);
    try {
      if (accountId) {
        localStorage.setItem(STORAGE_KEY, accountId);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Storage unavailable (private mode): the session just won't survive a reload.
    }
  }
}

/** Only same-site paths, so a crafted link can't bounce someone off-site after sign-in. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || value.startsWith('/auth/')) {
    return '/';
  }
  return value;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2);
  return letters.toUpperCase();
}

function loadStoredSession(): Session | null {
  try {
    const id = localStorage.getItem(STORAGE_KEY);
    return PREVIEW_ACCOUNTS.find((a) => a.id === id)?.session ?? null;
  } catch {
    return null;
  }
}
