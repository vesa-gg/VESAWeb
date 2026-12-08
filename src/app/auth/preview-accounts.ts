/**
 * Permissions, mirroring vesa-gg/core's `PERMISSIONS` and the `permissions`
 * enum table (see core auth-design.md). Keep in step with core.
 */
export type Permission = 'scrim_admin' | 'lobby_host' | 'league_admin' | 'moderator';

/** Who is signed in: the shape of the Worker's planned `GET /me` response (#78, core step 5). */
export interface Session {
  discordId: string;
  displayName: string;
  /** Discord CDN avatar URL; null shows initials. */
  avatarUrl: string | null;
  permissions: Permission[];
}

export interface PreviewAccount {
  id: string;
  label: string;
  session: Session;
}

/**
 * Sample accounts for the sign-in preview. Each is what `/me` would return
 * for that kind of user, so every permission combination can be tried
 * before a Discord application is connected. Discord IDs are placeholders.
 */
export const PREVIEW_ACCOUNTS: PreviewAccount[] = [
  {
    id: 'player',
    label: 'Regular player',
    session: { discordId: '100000000000000005', displayName: 'Preview Player', avatarUrl: null, permissions: [] },
  },
  {
    id: 'league-admin',
    label: 'League admin',
    session: { discordId: '100000000000000001', displayName: 'Preview League Admin', avatarUrl: null, permissions: ['league_admin'] },
  },
  {
    id: 'scrim-admin',
    label: 'Scrim admin',
    session: {
      discordId: '100000000000000002',
      displayName: 'Preview Scrim Admin',
      avatarUrl: null,
      permissions: ['scrim_admin', 'moderator'],
    },
  },
  {
    id: 'lobby-host',
    label: 'Lobby host',
    session: { discordId: '100000000000000003', displayName: 'Preview Lobby Host', avatarUrl: null, permissions: ['lobby_host'] },
  },
  {
    id: 'staff',
    label: 'All staff',
    session: {
      discordId: '100000000000000004',
      displayName: 'Preview Staff',
      avatarUrl: null,
      permissions: ['league_admin', 'scrim_admin', 'lobby_host', 'moderator'],
    },
  },
];
