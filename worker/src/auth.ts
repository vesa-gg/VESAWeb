import type { DiscordUserRef } from '@vesa-gg/core/web';
import type { Env } from './env';

// Who is calling: shared by /api/me and every route that needs a signed-in
// user. Only the Nhost access token is trusted. Nhost Auth checks it
// (GET /v1/user), and the Discord ID comes from auth.user_providers with the
// Hasura admin secret. See core's auth-design.md.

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

export function bearerToken(request: Request): string | null {
  const match = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
}

export function nhostUrl(service: 'auth' | 'graphql', env: Env): string {
  return service === 'auth'
    ? `https://${env.NHOST_SUBDOMAIN}.auth.${env.NHOST_REGION}.nhost.run/v1`
    : `https://${env.NHOST_SUBDOMAIN}.graphql.${env.NHOST_REGION}.nhost.run/v1`;
}

/** 1. Ask Nhost Auth whose token this is. 401 if it's invalid or expired. */
export async function nhostUser(token: string, env: Env): Promise<NhostUser> {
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
export async function discordIdFor(userId: string, env: Env): Promise<string | null> {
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
export async function playerFor(discordId: string, env: Env): Promise<{ id: string; display_name: string | null } | null> {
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

/** Nhost auth 0.33.0 stores Discord names as "name#0". */
export function cleanName(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/#0$/, '');
}

/**
 * The signed-in caller as core's services take them: their Discord ID and a
 * display name. Only the Nhost access token is trusted; the Discord ID comes
 * from auth.user_providers, as in /api/me. Throws HttpError 401 for a missing
 * or expired token and 403 when the account has no linked Discord login.
 */
export async function signedInDiscordUser(request: Request, env: Env): Promise<DiscordUserRef> {
  const token = bearerToken(request);
  if (!token) {
    throw new HttpError(401, 'Sign in with Discord first');
  }
  if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION || !env.NHOST_ADMIN_SECRET) {
    throw new HttpError(503, 'Sign-in is not configured on this environment');
  }
  const user = await nhostUser(token, env);
  const discordId = await discordIdFor(user.id, env);
  if (!discordId) {
    throw new HttpError(403, 'Your account has no Discord login linked');
  }
  const player = await playerFor(discordId, env);
  return {
    id: discordId,
    displayName: player?.display_name || cleanName(user.displayName) || 'Discord user',
  };
}
