import { Injectable, computed, signal } from '@angular/core';
import { environment } from '../../environments/environment';

/**
 * Permissions, mirroring vesa-gg/core's `PERMISSIONS` and the `permissions`
 * enum table (see core auth-design.md). Keep in step with core.
 */
export type Permission = 'scrim_admin' | 'lobby_host' | 'league_admin' | 'moderator';

/** Shape of the Worker's planned `GET /me` response (#78, core step 5). */
export interface AdminSession {
  discordId: string;
  displayName: string;
  permissions: Permission[];
}

export interface PreviewPersona {
  id: string;
  label: string;
  session: AdminSession | null;
}

/**
 * Personas for the admin preview. Each one is what `/me` would return for
 * that kind of user, so every permission combination can be checked
 * before real Discord login exists.
 */
export const PREVIEW_PERSONAS: PreviewPersona[] = [
  {
    id: 'league-admin',
    label: 'League admin',
    session: { discordId: '100000000000000001', displayName: 'Preview League Admin', permissions: ['league_admin'] },
  },
  {
    id: 'scrim-admin',
    label: 'Scrim admin',
    session: { discordId: '100000000000000002', displayName: 'Preview Scrim Admin', permissions: ['scrim_admin', 'moderator'] },
  },
  {
    id: 'lobby-host',
    label: 'Lobby host',
    session: { discordId: '100000000000000003', displayName: 'Preview Lobby Host', permissions: ['lobby_host'] },
  },
  {
    id: 'staff',
    label: 'All staff',
    session: {
      discordId: '100000000000000004',
      displayName: 'Preview Staff',
      permissions: ['league_admin', 'scrim_admin', 'lobby_host', 'moderator'],
    },
  },
  { id: 'player', label: 'Regular player', session: { discordId: '100000000000000005', displayName: 'Preview Player', permissions: [] } },
  { id: 'signed-out', label: 'Signed out', session: null },
];

/** Whether the admin preview is available on this host (localhost and dev.vesa.gg only). */
export function adminPreviewEnabled(hostname: string = globalThis.location?.hostname ?? ''): boolean {
  return environment.features.adminPreviewHosts.includes(hostname);
}

/**
 * Who the current user is and what they may do.
 *
 * PREVIEW: the session comes from a mock persona. When Discord login and the
 * Worker's `/me` exist (#78), replace `selectPersona` / `session` with a
 * call to `GET /me` using the Nhost access token. Pages only read
 * `session`, `can()` and the derived signals, so they don't need to change.
 */
@Injectable({ providedIn: 'root' })
export class AdminSessionService {
  private readonly personaId = signal(PREVIEW_PERSONAS[3].id);

  readonly persona = computed(() => PREVIEW_PERSONAS.find((p) => p.id === this.personaId()) ?? PREVIEW_PERSONAS[0]);
  readonly session = computed(() => this.persona().session);

  readonly canLeague = computed(() => this.can('league_admin'));
  readonly canScrims = computed(() => this.can('scrim_admin') || this.can('lobby_host'));
  readonly isAnyAdmin = computed(() => this.canLeague() || this.canScrims() || this.can('moderator'));

  selectPersona(id: string): void {
    this.personaId.set(id);
  }

  can(permission: Permission): boolean {
    return this.session()?.permissions.includes(permission) ?? false;
  }
}
