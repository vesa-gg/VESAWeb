/** Bindings, vars and secrets the Worker reads (see wrangler.jsonc). */
export interface Env {
  /** The Angular build (assets binding, SPA fallback). */
  ASSETS: Fetcher;
  /** Secret: NEWT's bot token, for /api/discord-users and /api/me role lookups. */
  DISCORD_BOT_TOKEN?: string;
  /** Var: the Nhost project (/api/me, /api/vts/signups). */
  NHOST_SUBDOMAIN?: string;
  NHOST_REGION?: string;
  /** Secret: Hasura admin secret, for server-side reads: /api/me (auth.user_providers, role_permissions) and /api/vts/signups (scrims, scrim_signups). */
  NHOST_ADMIN_SECRET?: string;
  /** Vars: the Discord servers whose roles grant permissions (/api/me). */
  SCRIM_GUILD_ID?: string;
  LEAGUE_GUILD_ID?: string;
  /** Secret: the whole Google service-account key JSON. */
  GOOGLE_SERVICE_ACCOUNT_KEY?: string;
  /** Var: spreadsheet the website's league signups are appended to. */
  LEAGUE_SIGNUP_SHEET_ID?: string;
  /** Var: tab in that spreadsheet; defaults to "Discord Submittals". */
  LEAGUE_SIGNUP_SHEET_TAB?: string;
  /**
   * Var: the "COPY THESE FOR NEW SEASON" Drive folder (/api/admin/league/seasons).
   * Unset means season setup is off on this environment. It must be in a
   * Shared Drive the service account is a Content manager of.
   */
  LEAGUE_SEASON_TEMPLATE_FOLDER_ID?: string;
  /** Var: where new season copies go; defaults to the template folder's parent. */
  LEAGUE_SEASON_DESTINATION_FOLDER_ID?: string;
  /** Var: comma-separated Discord role IDs whose holders can create a season (Head of League Operations). */
  LEAGUE_SEASON_CREATOR_ROLE_IDS?: string;
  /** Var: comma-separated Discord user IDs who can create a season regardless of roles. */
  LEAGUE_SEASON_CREATOR_DISCORD_IDS?: string;
}
