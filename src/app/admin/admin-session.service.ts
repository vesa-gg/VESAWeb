import { Injectable, computed, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { PREVIEW_ACCOUNTS, type Permission, type Session } from '../auth/preview-accounts';

export type { Permission } from '../auth/preview-accounts';

/** What the admin pages need from the session (`GET /me`, #78). */
export type AdminSession = Session;

export interface PreviewPersona {
  id: string;
  label: string;
  session: AdminSession | null;
}

/** The sign-in preview's sample accounts, plus "signed out", for the admin page's switcher. */
export const PREVIEW_PERSONAS: PreviewPersona[] = [
  ...PREVIEW_ACCOUNTS,
  { id: 'signed-out', label: 'Signed out', session: null },
];

/**
 * Admin view of the signed-in user. Reads the session from AuthService, so
 * signing in through the header and switching accounts on /admin agree.
 */
@Injectable({ providedIn: 'root' })
export class AdminSessionService {
  private readonly auth = inject(AuthService);

  readonly session = this.auth.session;
  readonly persona = computed(
    () => PREVIEW_PERSONAS.find((p) => p.session?.discordId === this.session()?.discordId) ?? PREVIEW_PERSONAS[PREVIEW_PERSONAS.length - 1],
  );

  readonly canLeague = computed(() => this.can('league_admin'));
  readonly canScrims = computed(() => this.can('scrim_admin') || this.can('lobby_host'));
  readonly isAnyAdmin = computed(() => this.canLeague() || this.canScrims() || this.can('moderator'));

  /** Preview only: switch to another sample account, or sign out. */
  selectPersona(id: string): void {
    if (!this.auth.completeSignIn(id)) {
      this.auth.signOut();
    }
  }

  can(permission: Permission): boolean {
    return this.session()?.permissions.includes(permission) ?? false;
  }
}
