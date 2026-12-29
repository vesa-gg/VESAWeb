import { AuthService, NhostDb, type Actor, type Permission } from '@vesa-gg/core/web';
import type { Env } from './env';
import { jsonResponse } from './http';
import { HttpError, bearerToken, cleanName, discordIdFor, nhostUser, playerFor, type NhostUser } from './auth';

// GET /api/me -> who the signed-in caller is and what they may do.
//
//   Authorization: Bearer <Nhost access token>
//   200 { discordId, playerId, displayName, permissions }
//
// Steps (core's auth-design.md, "Enforcement" and "How the Worker gets roles"):
//   1. Nhost Auth checks the access token (GET /v1/user). Our JWTs are HS256,
//      so verifying them here would mean copying Hasura's JWT signing key into
//      the Worker; asking the issuer needs no new secret.
//   2. The Discord ID comes from auth.user_providers, the player from players.
//   3. Roles come live from both Discord servers with the bot token, cached
//      ~60s, and core's permissionsFor() turns them into permissions.
// Nothing the browser sends besides the token is trusted.
export const ME_PATH = '/api/me';

const DISCORD_API = 'https://discord.com/api/v10';
// A removed moderator loses website access within this window (auth-design.md).
const ROLE_CACHE_SECONDS = 60;
// Discord's "Unknown Member" error code: the user isn't in that server.
const DISCORD_UNKNOWN_MEMBER = 10007;

export interface MeResponse {
  /** Null when the account has no linked Discord login. */
  discordId: string | null;
  /** players.id for that Discord ID, or null if they've never played. */
  playerId: string | null;
  displayName: string;
  permissions: Permission[];
}

export function handleMeRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (url.pathname !== ME_PATH) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return handleMe(request, url, env, ctx);
}

/** The verified caller: steps 1-3 below. */
export interface Caller {
  user: NhostUser;
  /** Null when the account has no linked Discord login. */
  discordId: string | null;
  /** Role IDs from both servers; empty without a Discord login. */
  roleIds: string[];
}

/**
 * Verifies the request's Nhost access token and resolves the caller's
 * Discord ID and roles. Throws HttpError: 401 without a valid token, 503
 * when the Worker is missing config, 502/503 when Nhost or Discord fail.
 * Pass `roleIds` to core as the Actor; core makes the permission check.
 */
export async function resolveCaller(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Caller> {
  const token = bearerToken(request);
  if (!token) {
    throw new HttpError(401, 'Sign in first');
  }
  const missing = missingConfig(env);
  if (missing.length > 0) {
    console.error(`${url.pathname} is missing config:`, missing.join(', '));
    throw new HttpError(503, `${url.pathname} is not configured`);
  }
  const user = await nhostUser(token, env);
  const discordId = await discordIdFor(user.id, env);
  const roleIds = discordId ? await rolesFor(discordId, url, env, ctx) : [];
  return { user, discordId, roleIds };
}

/**
 * The verified caller as core's Actor: Discord ID, name and roles from both
 * servers. 403 when the account has no linked Discord login. The name is the
 * one /api/me shows (players.display_name first): core can store it on the
 * caller's players row, so it must not be Nhost's "name#0".
 */
export async function actorFor(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Actor> {
  const caller = await resolveCaller(request, url, env, ctx);
  if (!caller.discordId) {
    throw new HttpError(403, 'Link your Discord account first');
  }
  const player = await playerFor(caller.discordId, env);
  return {
    id: caller.discordId,
    displayName: player?.display_name || cleanName(caller.user.displayName) || caller.discordId,
    roleIds: caller.roleIds,
  };
}

async function handleMe(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  try {
    const { user, discordId, roleIds } = await resolveCaller(request, url, env, ctx);
    const player = discordId ? await playerFor(discordId, env) : null;
    const permissions =
      roleIds.length > 0 ? [...(await authService(env).permissionsFor({ roleIds }))].sort() : [];

    const body: MeResponse = {
      discordId,
      playerId: player?.id ?? null,
      displayName: player?.display_name || cleanName(user.displayName) || 'Discord user',
      permissions,
    };
    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      if (err.status >= 500) console.error('/api/me failed:', err.message);
      // Upstream details (Hasura errors, guild IDs) stay in the logs.
      const message = err.status === 502 ? 'Could not load your account' : err.message;
      return jsonResponse({ error: message }, err.status);
    }
    console.error('/api/me failed:', err);
    return jsonResponse({ error: 'Could not load your account' }, 502);
  }
}

export function missingConfig(env: Env): string[] {
  const required = [
    'NHOST_SUBDOMAIN',
    'NHOST_REGION',
    'NHOST_ADMIN_SECRET',
    'DISCORD_BOT_TOKEN',
    'SCRIM_GUILD_ID',
    'LEAGUE_GUILD_ID',
  ] as const;
  return required.filter((key) => !env[key]);
}

/** 3. Role IDs from the scrim and league servers combined, cached briefly. */
export async function rolesFor(discordId: string, url: URL, env: Env, ctx: ExecutionContext): Promise<string[]> {
  const cache = caches.default;
  // A path no public route serves; only this Worker reads or writes it.
  const cacheKey = new Request(`${url.origin}/__worker-cache/discord-roles/${discordId}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    return (await cached.json()) as string[];
  }

  const guildIds = [...new Set([env.SCRIM_GUILD_ID!, env.LEAGUE_GUILD_ID!])];
  const perGuild = await Promise.all(guildIds.map((guildId) => memberRoles(guildId, discordId, env)));
  const roleIds = [...new Set(perGuild.flat())];

  ctx.waitUntil(
    cache.put(
      cacheKey,
      new Response(JSON.stringify(roleIds), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${ROLE_CACHE_SECONDS}` },
      }),
    ),
  );
  return roleIds;
}

/**
 * One server's roles for a user. Not being in the server is normal and means
 * no roles. Every other failure is an error, not "no roles": showing staff
 * "you have no access" because Discord hiccuped would be misleading.
 */
async function memberRoles(guildId: string, discordId: string, env: Env): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(`${DISCORD_API}/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
  } catch (err) {
    throw new HttpError(502, `Discord is unreachable: ${err}`);
  }
  if (response.ok) {
    const member = (await response.json()) as { roles?: string[] };
    return member.roles ?? [];
  }
  const body = (await response.json().catch(() => null)) as { code?: number; message?: string } | null;
  if (response.status === 404 && body?.code === DISCORD_UNKNOWN_MEMBER) {
    return [];
  }
  if (response.status === 429) {
    throw new HttpError(503, 'Discord is rate limiting role lookups; try again shortly');
  }
  // 401: bad bot token. 403 / 404 Unknown Guild: the bot isn't in that server.
  throw new HttpError(
    502,
    `Discord role lookup in guild ${guildId} failed: ${response.status} ${body?.message ?? ''}`.trim(),
  );
}

export function authService(env: Env): AuthService {
  return new AuthService(new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!));
}
