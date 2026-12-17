# 0001. The Worker's alerts go to the Discord alert channel

_Status: accepted (2026-12-16)._

## Context

The website writes league signups to Nhost first, then copies them to the season's signup sheet as a backup (`MirrorLeagueRepository`). If the sheet write fails, the failure goes to an `AlertSink`. In scrim-bot, that sink is `AlertService`. It posts to the channel in the `alert_channel_id` static value and pings `alert_ping_user_id` on errors. In the Worker, the sink is `consoleAlerts`, which only writes to `console.error`. So a failed sheet write from the website, whether on a new signup or a signup edit, goes unnoticed and leaves the backup sheet stale.

## Decision

Replace `consoleAlerts` with a Worker sink that behaves like scrim-bot's `AlertService`:

- **Where it posts:** it reads `alert_channel_id` and `alert_ping_user_id` from Nhost static values, through core's `StaticValueService`.
- **How it posts:** it uses Discord's REST API (`POST /channels/{id}/messages`) with the Worker's existing `DISCORD_BOT_TOKEN` secret.
- **Pings:** an `error` pings the alert user, and a `warn` doesn't.
- **Length:** messages are cut to Discord's 2,000-character limit, which matters because stack traces can be long.
- **Failure:** it always logs to the console as well. If the channel isn't set, the token is missing, or the post fails, it stops there. An alert failure never fails the request.

## Alternatives considered

- **A Discord webhook URL as a new secret:** this needs setup in Discord and a second place that names the channel. It would also drift from the channel stored in Nhost.
- **Keep console logs only:** nobody watches the Worker logs, so failures stay silent.
- **Have the Worker ask scrim-bot to post the alert:** there's no channel between the two today, and it would add a dependency for a one-call job.

## Consequences

- There are no new secrets or setup. Alerts from the website and from the bot land in the same channel.
- The bot behind `DISCORD_BOT_TOKEN` must be able to post in the alert channel. That holds if it's the same bot as scrim-bot. If it's a different bot, it needs that channel permission.
- Each alert costs one static-values read and one Discord call. That only happens on failures, so the cost is negligible.
- It's a small Worker change (the sink, plus wiring in `core-services.ts`) with a unit test. It ships as its own PR, independent of the signup change requests work.
