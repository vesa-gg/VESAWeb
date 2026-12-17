/** Bindings, vars and secrets the Worker reads (see wrangler.jsonc). */
export interface Env {
  /** The Angular build (assets binding, SPA fallback). */
  ASSETS: Fetcher;
  /** Secret: NEWT's bot token, for /api/discord-users, /api/league-members and /api/me role lookups, and to post alerts to the alert channel. */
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
  /** Var: "true" turns website league signups on; anything else is off. Signups write to Nhost and the active season's signup_sheet. */
  LEAGUE_SIGNUPS_ENABLED?: string;
  /** Var: "true" serves the public signed-up teams list (/api/league/teams); anything else answers 404. */
  LEAGUE_TEAMS_ENABLED?: string;
}
