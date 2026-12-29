# 0003. The live review list is relayed by the Worker

_Status: accepted (2026-12-27)._

_Correction (2026-12-29): someone who loses the reviewer role stops getting updates within about 6 minutes, not 5. The Worker caches Discord roles for 60 seconds, so a recheck can still see the old ones._

## Context

Several reviewers work through a season's league applications at the same time, so the list on `/admin/applications` has to update as others review, comment or edit ([spec](https://github.com/vesa-gg/core/blob/main/docs/specs/application-review.md)). Hasura already has live queries (GraphQL subscriptions over a WebSocket).

A browser can't use them directly here. Who may review comes from Discord roles, which the Worker looks up with the bot token. Hasura only knows that someone is signed in, so it can't tell a reviewer from anyone else.

## Decision

The browser opens a WebSocket to the Worker (`/api/admin/league/applications/live`), and the Worker relays Hasura's live query to it.

- **The Worker checks the permission** the same way as for every other admin route, when the connection opens and again every 5 minutes. Someone who loses the reviewer role stops getting updates within that time.
- **The Worker sends the query**, using the admin secret. The browser never sends GraphQL and never sees the secret.
- **The access token goes in the first message**, not in the address: browsers can't set headers on a WebSocket, and addresses end up in logs.
- **The Worker passes on Hasura's pings** (every 5 seconds). A page that hears nothing for 30 seconds reconnects, because a dead connection can stay "open" for minutes. One ping covers both hops: it stops if either the browser's connection or Hasura's dies.
- **Signing out closes the connection** and clears the page. The Worker's recheck looks at Discord roles, not the session, so the page does this itself.
- **The live list only shows things.** Reading an application and saving a review stay ordinary requests, checked by core. If the live list stops, the page says so and reconnects, and reviewers can keep working.

## Alternatives considered

- **Subscribe to Hasura from the browser:** Hasura would need the Discord roles, by copying them into the database or adding them to Nhost's access tokens. Both go out of date when a role changes, and the rule for who may review would live in two places.
- **Ask the Worker for the list every few seconds:** simpler, but slower to show changes, and every open page would load the full list each time, even when nothing changed.
- **A ping timer in the Worker:** it would show the browser's connection is alive, but not Hasura's.
- **A Durable Object holding one connection per season:** fewer connections to Hasura, but more to build and run. A handful of reviewers doesn't need it.

## Consequences

- One Hasura connection per open review page. That's fine for a handful of reviewers; a page for every player would need another design.
- If a Hasura upgrade stops its pings, or makes them rarer than every 30 seconds, idle pages will keep reconnecting.
- A Worker deploy or a Hasura restart drops the connection, so the page has to reconnect on its own, and does.
- Another live admin page, like the lobby board, can use the same relay.
