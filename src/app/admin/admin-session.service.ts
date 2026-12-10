import { Injectable, computed, signal } from '@angular/core';
import { PREVIEW_ACCOUNTS, type Permission, type Session } from '../auth/preview-accounts';

export type { Permission } from '../auth/preview-accounts';

/** What the admin pages need from the session (`GET /me`, #78). */
export type AdminSession = Session;

export interface PreviewPersona {
  id: string;
  label: string;
  session: AdminSession | null;
}

/** Sample accounts, plus "signed out", for the admin page's switcher. */
export const PREVIEW_PERSONAS: PreviewPersona[] = [
  ...PREVIEW_ACCOUNTS,
  { id: 'signed-out', label: 'Signed out', session: null },
];

const DEFAULT_PERSONA_ID = 'staff';

/**
 * Admin view of the signed-in user.
 *
 * PREVIEW: real Discord sign-in works, but nobody has permissions until the
 * Worker's `GET /me` exists (#78 steps 2-3). Until then /admin uses its own
 * sample-account switcher, separate from the real session, so every
 * permission combination can still be tried.
 */
@Injectable({ providedIn: 'root' })
export class AdminSessionService {
  private readonly personaId = signal(DEFAULT_PERSONA_ID);

  readonly persona = computed(
    () => PREVIEW_PERSONAS.find((p) => p.id === this.personaId()) ?? PREVIEW_PERSONAS[PREVIEW_PERSONAS.length - 1],
  );
  readonly session = computed(() => this.persona().session);

  readonly canLeague = computed(() => this.can('league_admin'));
  readonly canScrims = computed(() => this.can('scrim_admin') || this.can('lobby_host'));
  readonly isAnyAdmin = computed(() => this.canLeague() || this.canScrims() || this.can('moderator'));

  /** Preview only: switch to another sample account, or sign out. */
  selectPersona(id: string): void {
    this.personaId.set(PREVIEW_PERSONAS.some((p) => p.id === id) ? id : 'signed-out');
  }

  can(permission: Permission): boolean {
    return this.session()?.permissions.includes(permission) ?? false;
  }
}
