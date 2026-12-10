import type { Env } from './env';
import { jsonResponse } from './http';

// GET /api/discord-users/{discordId} -> { id, username, avatarUrl }.
// The Worker makes this one bot-token call itself and returns only the public
// profile fields, so the bot token is never usable for anything else.
const DISCORD_USER_ROUTE = /^\/api\/discord-users\/(\d{17,20})$/;
const DISCORD_API = 'https://discord.com/api/v10';
// Profiles change rarely; caching also keeps repeat lookups off the bot's
// Discord rate limit.
const DISCORD_USER_CACHE_SECONDS = 3600;

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

function discordAvatarUrl(user: DiscordUser): string {
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
  }
  // Discord's default avatar for accounts without one.
  const index = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

/** Returns a response for a /api/discord-users route, or null if `url` isn't one. */
export function handleDiscordUserRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  const match = url.pathname.match(DISCORD_USER_ROUTE);
  if (!match) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return handleDiscordUser(match[1], url, env, ctx);
}

async function handleDiscordUser(
  discordId: string,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (!env.DISCORD_BOT_TOKEN) {
    return jsonResponse({ error: 'Discord lookups are not configured' }, 503);
  }

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/discord-users/${discordId}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    return cached;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${DISCORD_API}/users/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
  } catch (err) {
    console.error('Discord user lookup failed', err);
    return jsonResponse({ error: 'Discord is unreachable' }, 502);
  }

  if (upstream.status === 404) {
    return jsonResponse({ error: 'Unknown Discord user' }, 404);
  }
  if (!upstream.ok) {
    // 401 means the bot token is wrong; 429 means we're rate limited.
    console.error('Discord user lookup failed', upstream.status, await upstream.text());
    return jsonResponse({ error: 'Discord lookup failed' }, 502);
  }

  const user = (await upstream.json()) as DiscordUser;
  const response = new Response(
    JSON.stringify({
      id: user.id,
      username: user.global_name ?? user.username,
      avatarUrl: discordAvatarUrl(user),
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${DISCORD_USER_CACHE_SECONDS}`,
      },
    },
  );
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
