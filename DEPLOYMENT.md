# Deployment

VESAWeb is deployed as a **Cloudflare Worker** that serves the Angular
static build and proxies external API calls (see `wrangler.jsonc` and
`worker/src/`), in two environments: **https://dev.vesa.gg** (dev) and
**https://vesa.gg** (prod).

## Architecture

- `ng build` outputs the SPA to `dist/angular-app/browser`.
- The Worker serves those files via the assets binding, with
  single-page-application fallback so deep links to Angular routes work.
- Requests to `/hf-api`, `/hf-resolve`, `/hf-league-api` and `/hf-league-resolve`
  are proxied by the Worker (in dev, `proxy.conf.json` handles the same
  routes). HuggingFace responses are edge-cached for 5 minutes.
- `GET /api/discord-users/:id` returns `{ id, username, avatarUrl }` for a
  Discord user. The Worker makes that one Discord call with the bot token and
  caches the result for an hour; there is no general Discord proxy, because
  one would let anyone use the bot token.
- Nhost (auth/db) is called directly from the browser — no proxy involved.

> **Transitional:** the HuggingFace proxy routes exist only until the Nhost
> migration (#39) makes Nhost the primary data source. When that lands, delete
> the HF entries from `worker/src/proxies.ts` and `proxy.conf.json`.

## Environments and branch flow

| Environment | Worker | Domain | Deploys from |
|---|---|---|---|
| dev | `vesaweb-dev` | dev.vesa.gg | `main` (every merge) |
| prod | `vesaweb` | vesa.gg, www.vesa.gg | `release` (manual promotion) |

Each has its own Angular config. dev builds with `npm run build:dev` and uses
`src/environments/environment.ts` (also used by `npm start`), so features under
test (`playerStats`, `vtsPage`, `adminPreview`, `discordLogin`, ...) are on. prod builds with
`npm run build` and uses `environment.prod.ts`. To launch a feature, flip its
flag in `environment.prod.ts`.

- **Feature branches are local-only** (`npm start`). Nothing deploys until the
  branch merges to `main`.
- **Merge to `main`** → Workers Builds auto-deploys to **dev.vesa.gg**.
- **Promote to prod** by fast-forwarding `release` to `main`:

  ```sh
  git checkout release
  git merge --ff-only main
  git push
  ```

  The push triggers the prod build → **vesa.gg**. Nothing else ever deploys
  to prod, and `--ff-only` guarantees `release` never diverges from `main`.

### One-time setup (Cloudflare dashboard)

1. **Clean up DNS first**: in the vesa.gg zone → DNS, delete any placeholder
   A/CNAME records on `vesa.gg` (apex) and `www`. The Workers' custom domains
   create their own records and the deploy fails if conflicting records exist.
   (Cloudflare is the authoritative DNS, so proxied records update near-instantly;
   low TTLs only matter for unproxied records you manage manually.)
2. **Create the `release` branch** from the commit considered prod-ready:
   `git checkout -b release main && git push -u origin release`. Consider a
   GitHub branch protection rule restricting who can push to it.
3. **Connect the repo twice** under Compute (Workers) → Create → Import a
   repository — once per environment:
   - Worker **`vesaweb-dev`** — production branch `main`,
     build command `npm ci && npm run build:dev`,
     deploy command `npx wrangler deploy --env dev`.
   - Worker **`vesaweb`** — production branch `release`,
     build command `npm ci && npm run build`,
     deploy command `npx wrangler deploy`.
   - Uncheck **Enable Preview Builds** on both (Settings → Build → Branch control);
     feature branches are local-only.
   - Everything else (assets dir, custom domains) comes from `wrangler.jsonc`.
4. **Secrets**: on **each** Worker → Settings → Variables and Secrets, add:
   - `DISCORD_BOT_TOKEN` (used by `/api/discord-users/:id` for avatar lookups).
     Without it that route returns 503 and the site shows no Discord avatars.
   - `GOOGLE_SERVICE_ACCOUNT_KEY` — see "League signup → Google Sheet" below.
     Without it, `/api/league-signup` returns a 503 and the signup form shows
     an error instead of silently losing data.
   - `NHOST_ADMIN_SECRET` (Hasura admin secret, used by `/api/me` to read
     `auth.user_providers`, `players` and `role_permissions`). Without it
     `/api/me` returns 503 and signed-in users get no permissions. The bot
     behind `DISCORD_BOT_TOKEN` must be in both servers named by
     `SCRIM_GUILD_ID` / `LEAGUE_GUILD_ID` (vars in `wrangler.jsonc`), or
     `/api/me` returns 502.

   Never commit any of these values.
5. After the first deploys, confirm **dev.vesa.gg** (on `vesaweb-dev`) and
   **vesa.gg** + **www.vesa.gg** (on `vesaweb`) appear under each Worker's
   Domains & Routes with active certificates.

## League signup → Google Sheet

`/api/league-signup` (`worker/src/league-signup.ts`) signs a team up through
core's `LeagueService`, the same code as the Discord bot's `/league-signup`:
it writes Nhost first (`league_teams`, `league_team_players` and the team's
league application) and mirrors a row to the active season's signup sheet
(`league_seasons.signup_sheet` in Nhost), in the bot's column order with the
application answers after the comments. A sheet failure is logged and the
signup still succeeds; an Nhost failure fails the signup.

It needs a signed-in user (Discord login) who is one of the team's three
players, and a `league_seasons` row whose signups are open. When that season
has an application form (`league_seasons.application_form_id`), the
application is required and checked against it. The service-account
credential lives only in the Worker secret and never reaches the browser.

**One-time GCP setup** (do this once; the same service account can be reused
if the sheet ever needs to change):

1. In a Google Cloud project (new or existing), enable the **Google Sheets
   API** (APIs & Services → Library).
2. **IAM & Admin → Service Accounts → Create Service Account.** Name it
   something like `vesaweb-league-signup`. No project roles needed — it only
   needs access to the one sheet, granted in the next step.
3. On the new service account, **Keys → Add Key → Create new key → JSON**.
   Download it — this is the only copy of the private key.
4. Open the signup sheet, click **Share**, and share it with the service
   account's `client_email` (from the JSON) as **Editor**.
5. On **both** Cloudflare Workers (`vesaweb` and `vesaweb-dev`) → Settings →
   Variables and Secrets, add `GOOGLE_SERVICE_ACCOUNT_KEY` with the **entire
   contents of the downloaded JSON file** as the value (not just the
   private key — the Worker reads `client_email` and `private_key` out of it).
6. `LEAGUE_SIGNUPS_ENABLED` is a non-secret var in `wrangler.jsonc`: `"true"`
   turns website signups on; with anything else the page says signups aren't
   open, and the rest of the site hides its links to it. It's on for prod and off for dev and Previews: **dev.vesa.gg and
   Previews use production Nhost**, so a signup there would add a real team to
   the active season and its signup sheet. Test signups against local Nhost.
   The sheet itself comes from the season in Nhost.
7. `LEAGUE_TEAMS_ENABLED` (also in `wrangler.jsonc`): `"true"` serves the
   public signed-up teams list at `/api/league/teams`; anything else answers
   404. It's on everywhere, and the page itself is the `leagueTeamsPage` flag
   in the Angular environments. Every environment reads production Nhost, so
   to hide the real list before a launch, set it to `"false"`.

**Optional hardening** (not required for launch, worth doing after): add a
Cloudflare **Rate Limiting Rule** (Security → WAF) on `POST /api/league-signup`
— e.g. 5 requests/minute per IP — to blunt spam without any code changes,
since the endpoint has no other abuse protection.

## League season setup (/admin → League → Seasons)

`GET/POST/PATCH /api/admin/league/seasons` (`worker/src/league-seasons.ts`)
runs core's `LeagueSeasonService`. Any `league_admin` or `manage_seasons`
holder sees the seasons. Only `manage_seasons` holders can create or edit one;
core's migrations grant it to Head of League, CEO, Head of Tech and Head of
Operations (change it in `role_permissions`, not in the Worker).

To create a season, an admin copies the Signups, Sub Input Log and Rosters
templates from League Ops › COPY THESE FOR NEW SEASON, shares each copy with
the service account (`GOOGLE_SERVICE_ACCOUNT_KEY`) as an editor, and pastes
the three links. Core checks the service account can edit each one and that it
has the tabs the bot uses, then adds the season and its sheet links. Editing a
season can change its name, dates, match days, rule settings (roster change
limit and review cutoff), spreadsheet links and application form. Once a season
has started, its start date can't change and its first match day can only be
postponed.

The public schedule doesn't read the match days from Nhost. When one moves,
change `src/app/config/season.ts` too.

Without `GOOGLE_SERVICE_ACCOUNT_KEY` the page lists seasons but says season
setup isn't configured, and `POST`/`PATCH` answer 503. Preview deployments use
the production Nhost project, so a season created or edited there is real.

## Worker code

The Worker is TypeScript in `worker/src/` (Wrangler bundles it; no build
step of its own). It uses `@vesa-gg/core/web`, the part of the shared core
library that runs on Cloudflare: for example, `/api/league-signup` signs teams
up with core's `LeagueService`. PR checks run `npm run worker:check`
(type-check) and `npm run worker:bundle` (the same bundle Workers Builds
deploys, as a dry run).

## Local deploys / debugging

Angular 22 and Wrangler 4 both need **Node 22** (`.node-version` pins the
version Cloudflare Workers Builds and CI use). With Node 22 installed:

```sh
npm run build
npx wrangler dev                 # serve the production build + proxy locally
npx wrangler deploy --env dev    # manual deploy to dev.vesa.gg (normally not needed)
npx wrangler deploy              # manual deploy to PROD vesa.gg (avoid; promote via release branch)
```

The `/api/*` routes (`/api/me`, `/api/discord-users/:id`,
`/api/league-signup`) only exist inside the Worker. For local dev with
sign-in, run both:

```sh
npm run build                    # once: wrangler dev needs dist/ to exist
npm run worker:dev               # Worker on http://localhost:8787
npm start                        # Angular on http://localhost:4200
```

and use **http://localhost:4200**: it's the local origin Nhost allows as a
sign-in redirect, and `proxy.conf.json` forwards `/api` to the Worker on 8787.
Put the Worker's secrets (`NHOST_ADMIN_SECRET`, `DISCORD_BOT_TOKEN`,
`GOOGLE_SERVICE_ACCOUNT_KEY`) in a local `.dev.vars` file (gitignored). Without
`npm run worker:dev`, `/api` calls fail and the site runs with no permissions
and no Discord avatars.

`npm start` uses the production Nhost project. To use a local Nhost, run
`npm run start:local` instead, and set `NHOST_SUBDOMAIN=local` and
`NHOST_REGION=local` in `.dev.vars` so the Worker uses it too. Keep the two in
step: with one local and one production, sign-in tokens don't match. The local
project is in `src/environments/nhost.local.ts`.

## Related follow-ups

- Nhost dashboard: add `https://vesa.gg` to the allowed redirect URLs before
  enabling Discord OAuth (#11).
