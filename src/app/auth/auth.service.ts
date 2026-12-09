import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NhostService } from '../services/nhost.service';
import type { Permission, Session } from './preview-accounts';

/** How a return from Discord (via Nhost) at /auth/callback ended. */
export type SignInResult = 'signed-in' | 'cancelled' | 'failed';

/** The parts of an Nhost user the site uses. */
export interface NhostUserLike {
  displayName?: string | null;
  avatarUrl?: string | null;
}

/**
 * Sign-in state for the site: Discord login through Nhost Auth (the
 * "VESA Login" Discord app, configured in vesa-gg/core's nhost.toml).
 *
 * Flow: `signIn()` sends the browser to Nhost, which sends it to Discord.
 * Discord returns to Nhost, which redirects to `/auth/callback?returnTo=...`
 * with a `refreshToken` (or `error`) in the URL. `completeSignIn()` takes
 * the token out of the address bar and history, then exchanges it for a
 * session. Nhost keeps the session in localStorage and refreshes it.
 *
 * `playerId` (for "My profile") is looked up in `players` by the Discord ID
 * in the user's Discord avatar URL, so users without a Discord avatar don't
 * get one yet; the server-side auth.users -> players link fixes that (#78 step 4).
 *
 * Not yet (#78 steps 2-3): permissions come from the Worker's `GET /me`.
 * Until then every signed-in user has no permissions.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly nhost = inject(NhostService);
  private readonly sessionState = signal<Session | null>(null);

  readonly session = this.sessionState.asReadonly();
  readonly signedIn = computed(() => this.sessionState() !== null);
  readonly isAnyAdmin = computed(() => (this.sessionState()?.permissions.length ?? 0) > 0);

  /** Resolves once a stored session (if any) has been restored. */
  readonly ready: Promise<void>;

  constructor() {
    this.nhost.auth.onAuthStateChanged(() => this.syncFromNhost());
    this.ready = this.nhost.auth
      .isAuthenticatedAsync()
      .then(() => this.syncFromNhost())
      .catch(() => this.sessionState.set(null));
  }

  /** Start Discord sign-in, coming back to `returnTo` (a path on this site) afterwards. */
  signIn(returnTo: string = this.router.url): void {
    const callback = new URL('/auth/callback', window.location.origin);
    callback.searchParams.set('returnTo', safeReturnTo(returnTo));
    // Navigates the browser away to Nhost, then Discord.
    void this.nhost.auth.signIn({ provider: 'discord', options: { redirectTo: callback.toString() } });
  }

  /** Finish sign-in on /auth/callback, using the URL Nhost redirected to. */
  async completeSignIn(url: string = window.location.href): Promise<SignInResult> {
    const { refreshToken, error } = readCallbackParams(url);
    if (refreshToken) {
      // Keep the token out of the address bar and the back button.
      stripCallbackParams();
    }

    if (error) {
      return error === 'access_denied' ? 'cancelled' : 'failed';
    }
    if (!refreshToken) {
      // Reloaded or revisited the callback: fine if a session already exists.
      await this.ready;
      return this.signedIn() ? 'signed-in' : 'failed';
    }

    try {
      const { error: refreshError } = await this.nhost.auth.refreshSession(refreshToken);
      this.syncFromNhost();
      return refreshError || !this.signedIn() ? 'failed' : 'signed-in';
    } catch {
      return 'failed';
    }
  }

  async signOut(): Promise<void> {
    this.sessionState.set(null);
    try {
      await this.nhost.auth.signOut();
    } catch {
      // Already signed out locally; the refresh token expires on its own.
    }
  }

  can(permission: Permission): boolean {
    return this.sessionState()?.permissions.includes(permission) ?? false;
  }

  private syncFromNhost(): void {
    const user = this.nhost.auth.getUser();
    const session = user ? sessionFromUser(user) : null;
    this.sessionState.set(session);
    if (session?.discordId) {
      void this.linkPlayer(session.discordId);
    }
  }

  private async linkPlayer(discordId: string): Promise<void> {
    let playerId: string | null = null;
    try {
      playerId = await this.nhost.getPlayerIdByDiscordId(discordId);
    } catch {
      return;
    }
    const current = this.sessionState();
    // Ignore if they signed out or switched accounts meanwhile.
    if (playerId && current?.discordId === discordId) {
      this.sessionState.set({ ...current, playerId });
    }
  }
}

/** The site's session for a signed-in Nhost user (no permissions or player link yet). */
export function sessionFromUser(user: NhostUserLike): Session {
  const avatarUrl = discordAvatarUrl(user.avatarUrl);
  return {
    discordId: discordIdFromAvatarUrl(avatarUrl),
    // Nhost stores new-style Discord names with the retired `#0` discriminator.
    displayName: user.displayName?.trim().replace(/#0$/, '') || 'Discord user',
    avatarUrl,
    playerId: null,
    permissions: [],
  };
}

/**
 * Only Discord CDN avatars. Users without a Discord avatar get Nhost's
 * Gravatar fallback, which is configured as a blank image; show initials instead.
 */
export function discordAvatarUrl(url: string | null | undefined): string | null {
  return url && /^https:\/\/cdn\.discordapp\.com\//.test(url) ? url : null;
}

/** Discord avatar URLs are `/avatars/{discordId}/{hash}`. */
export function discordIdFromAvatarUrl(url: string | null): string | null {
  return url?.match(/^https:\/\/cdn\.discordapp\.com\/avatars\/(\d+)\//)?.[1] ?? null;
}

/** Reads what Nhost put on the callback URL (query string or hash). */
export function readCallbackParams(url: string): { refreshToken: string | null; error: string | null } {
  const parsed = new URL(url);
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const get = (key: string) => parsed.searchParams.get(key) ?? hash.get(key);
  return { refreshToken: get('refreshToken'), error: get('error') };
}

function stripCallbackParams(): void {
  const url = new URL(window.location.href);
  for (const key of ['refreshToken', 'type']) {
    url.searchParams.delete(key);
  }
  url.hash = '';
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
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
