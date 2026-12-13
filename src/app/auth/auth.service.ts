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
 * Once signed in, the Worker's `GET /api/me` (worker/src/me.ts) fills in
 * the Discord ID, player and permissions, checked server-side from the
 * user's Discord roles. Permissions here only decide what UI to show; every
 * write is checked again by the Worker.
 *
 * If `/api/me` can't be reached (e.g. under `ng serve`, which doesn't run the
 * Worker), the session keeps no permissions and falls back to the Discord ID
 * in the avatar URL for "My profile".
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly nhost = inject(NhostService);
  private readonly sessionState = signal<Session | null>(null);
  /** Bumped on every sync so a slow /api/me answer can't overwrite a newer one. */
  private syncGeneration = 0;

  readonly session = this.sessionState.asReadonly();
  private readonly userIdState = signal<string | null>(null);
  /**
   * The signed-in Nhost user's ID, null when signed out. Set at once on
   * sign-in (unlike session().discordId, which can wait for /api/me), so
   * per-user state such as the signup draft can be keyed by it.
   */
  readonly userId = this.userIdState.asReadonly();
  readonly signedIn = computed(() => this.sessionState() !== null);
  readonly isAnyAdmin = computed(() => (this.sessionState()?.permissions.length ?? 0) > 0);

  /** Resolves once a stored session (if any) has been restored. */
  readonly ready: Promise<void>;

  constructor() {
    this.nhost.auth.onAuthStateChanged(() => this.syncFromNhost());
    this.ready = this.nhost.auth
      .isAuthenticatedAsync()
      .then(() => this.syncFromNhost())
      .catch(() => {
        this.sessionState.set(null);
        this.userIdState.set(null);
      });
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
    this.syncGeneration++;
    this.sessionState.set(null);
    this.userIdState.set(null);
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
    const generation = ++this.syncGeneration;
    const user = this.nhost.auth.getUser();
    const session = user ? sessionFromUser(user) : null;
    this.sessionState.set(session);
    this.userIdState.set(user?.id ?? null);
    if (session) {
      void this.loadMe(generation, session);
    }
  }

  /** Ask the Worker who we are and what we may do; fall back to the avatar-URL guess. */
  private async loadMe(generation: number, base: Session): Promise<void> {
    const token = this.nhost.auth.getAccessToken();
    const me = token ? await fetchMe(token) : null;
    if (generation !== this.syncGeneration) {
      return; // signed out or refreshed meanwhile
    }
    if (me) {
      this.sessionState.set({
        ...base,
        discordId: me.discordId,
        playerId: me.playerId,
        displayName: me.displayName || base.displayName,
        permissions: me.permissions,
      });
    } else if (base.discordId) {
      void this.linkPlayer(base.discordId);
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

/** What the Worker's `GET /api/me` returns (worker/src/me.ts). */
export interface MeResponse {
  discordId: string | null;
  playerId: string | null;
  displayName: string;
  permissions: Permission[];
}

/** Calls `GET /api/me`; null on any failure (logged), so callers fall back. */
export async function fetchMe(accessToken: string, fetchFn: typeof fetch = fetch): Promise<MeResponse | null> {
  try {
    const response = await fetchFn('/api/me', { headers: { Authorization: `Bearer ${accessToken}` } });
    // Without the Worker (ng serve) this is the SPA's index.html: not JSON.
    const isJson = response.headers.get('Content-Type')?.includes('application/json') ?? false;
    if (!response.ok || !isJson) {
      if (isJson) {
        console.warn('/api/me failed', response.status, await response.text());
      }
      return null;
    }
    const me = (await response.json()) as MeResponse;
    return Array.isArray(me?.permissions) ? me : null;
  } catch (err) {
    console.warn('/api/me failed', err);
    return null;
  }
}

/** The site's session for a signed-in Nhost user, before `/api/me` answers. */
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
