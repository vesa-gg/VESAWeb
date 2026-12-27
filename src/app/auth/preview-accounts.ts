/**
 * Permissions, mirroring vesa-gg/core's `PERMISSIONS` and the `permissions`
 * enum table (see core auth-design.md). Keep in step with core.
 */
export type Permission =
  | 'scrim_admin'
  | 'lobby_host'
  | 'league_admin'
  | 'moderator'
  | 'manage_seasons'
  | 'manage_signups_league'
  | 'league_application_reviewer';

/** Who is signed in: the shape of the Worker's planned `GET /me` response (#78, core step 5). */
export interface Session {
  /** Null when it can't be read yet (from the Discord avatar URL) until `/me` exists. */
  discordId: string | null;
  displayName: string;
  /** Discord CDN avatar URL; null shows initials. */
  avatarUrl: string | null;
  /**
   * The user's row in `players`, for "My profile". Comes from the
   * auth.users -> players link by Discord ID (#78 step 4); null if they
   * have no player record yet.
   */
  playerId: string | null;
  permissions: Permission[];
}

export interface PreviewAccount {
  id: string;
  label: string;
  session: Session;
}

/**
 * Real player used as every sample account's profile until Discord login
 * links accounts to players (Supreme, from Nhost `players`).
 */
export const SAMPLE_PLAYER_ID = '7605b2bf-1875-4415-a04b-75fe47768565';

/**
 * Sample accounts for the /admin preview's account switcher. Each is what
 * `/me` would return for that kind of user, so every permission combination
 * can be tried before `/me` exists. Discord IDs are placeholders.
 */
export const PREVIEW_ACCOUNTS: PreviewAccount[] = [
  {
    id: 'player',
    label: 'Regular player',
    session: { discordId: '100000000000000005', displayName: 'Preview Player', avatarUrl: null, playerId: SAMPLE_PLAYER_ID, permissions: [] },
  },
  {
    id: 'league-admin',
    label: 'League admin',
    session: { discordId: '100000000000000001', displayName: 'Preview League Admin', avatarUrl: null, playerId: SAMPLE_PLAYER_ID, permissions: ['league_admin'] },
  },
  {
    id: 'scrim-admin',
    label: 'Scrim admin',
    session: {
      discordId: '100000000000000002',
      displayName: 'Preview Scrim Admin',
      avatarUrl: null,
      playerId: SAMPLE_PLAYER_ID,
      permissions: ['scrim_admin', 'moderator'],
    },
  },
  {
    id: 'lobby-host',
    label: 'Lobby host',
    session: { discordId: '100000000000000003', displayName: 'Preview Lobby Host', avatarUrl: null, playerId: SAMPLE_PLAYER_ID, permissions: ['lobby_host'] },
  },
  {
    id: 'staff',
    label: 'All staff',
    session: {
      discordId: '100000000000000004',
      displayName: 'Preview Staff',
      avatarUrl: null,
      playerId: SAMPLE_PLAYER_ID,
      permissions: ['league_admin', 'scrim_admin', 'lobby_host', 'moderator'],
    },
  },
];
