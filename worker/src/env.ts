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
  /** Var: teams per scrim lobby, as the bot's lobbySize (/api/admin/scrims); defaults to 20. */
  SCRIM_LOBBY_SIZE?: string;
  /** Secret: the whole Google service-account key JSON. */
  GOOGLE_SERVICE_ACCOUNT_KEY?: string;
  /** Var: spreadsheet the website's league signups are appended to. */
  LEAGUE_SIGNUP_SHEET_ID?: string;
  /** Var: tab in that spreadsheet; defaults to "Discord Submittals". */
  LEAGUE_SIGNUP_SHEET_TAB?: string;
}
