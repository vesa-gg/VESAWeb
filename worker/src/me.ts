import { AuthService, NhostDb, type Permission } from '@vesa-gg/core/web';
import type { Env } from './env';
import { jsonResponse } from './http';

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

/** Thrown for failures that should become a specific HTTP status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface NhostUser {
  id: string;
  displayName?: string | null;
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

function bearerToken(request: Request): string | null {
  const match = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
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

function nhostUrl(service: 'auth' | 'graphql', env: Env): string {
  return service === 'auth'
    ? `https://${env.NHOST_SUBDOMAIN}.auth.${env.NHOST_REGION}.nhost.run/v1`
    : `https://${env.NHOST_SUBDOMAIN}.graphql.${env.NHOST_REGION}.nhost.run/v1`;
}

/** 1. Ask Nhost Auth whose token this is. 401 if it's invalid or expired. */
async function nhostUser(token: string, env: Env): Promise<NhostUser> {
  let response: Response;
  try {
    response = await fetch(`${nhostUrl('auth', env)}/user`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    throw new HttpError(502, `Nhost Auth is unreachable: ${err}`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(401, 'Your session has expired; sign in again');
  }
  if (!response.ok) {
    throw new HttpError(502, `Nhost Auth returned ${response.status}`);
  }
  const user = (await response.json()) as NhostUser;
  if (!user?.id) {
    throw new HttpError(502, 'Nhost Auth returned no user');
  }
  return user;
}

/** Admin-secret GraphQL with variables, never string-built queries. */
export async function hasura<T>(query: string, variables: Record<string, unknown>, env: Env): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${nhostUrl('graphql', env)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': env.NHOST_ADMIN_SECRET!,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch (err) {
    throw new HttpError(502, `Hasura is unreachable: ${err}`);
  }
  const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null;
  if (!response.ok || !body?.data || body.errors?.length) {
    const detail = body?.errors?.map((e) => e.message).join('; ') ?? `HTTP ${response.status}`;
    throw new HttpError(502, `Hasura query failed: ${detail}`);
  }
  return body.data;
}

/** 2a. The Discord user ID linked to this Nhost account, if any. */
async function discordIdFor(userId: string, env: Env): Promise<string | null> {
  const data = await hasura<{ authUserProviders: { providerUserId: string }[] }>(
    `query DiscordIdForUser($userId: uuid!) {
      authUserProviders(where: { userId: { _eq: $userId }, providerId: { _eq: "discord" } }, limit: 1) {
        providerUserId
      }
    }`,
    { userId },
    env,
  );
  return data.authUserProviders[0]?.providerUserId ?? null;
}

/** 2b. Their players row, if they've ever signed up for anything. */
async function playerFor(discordId: string, env: Env): Promise<{ id: string; display_name: string | null } | null> {
  const data = await hasura<{ players: { id: string; display_name: string | null }[] }>(
    `query PlayerForDiscordId($discordId: String!) {
      players(where: { discord_id: { _eq: $discordId } }, limit: 1) {
        id
        display_name
      }
    }`,
    { discordId },
    env,
  );
  return data.players[0] ?? null;
}

/** 3. Role IDs from the scrim and league servers combined, cached briefly. */
async function rolesFor(discordId: string, url: URL, env: Env, ctx: ExecutionContext): Promise<string[]> {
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

/** Nhost auth 0.33.0 stores Discord names as "name#0". */
function cleanName(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/#0$/, '');
}
