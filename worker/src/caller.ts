import type { DiscordUserRef } from '@vesa-gg/core/web';
import type { Env } from './env';
import { jsonResponse } from './http';
import { HttpError, bearerToken, cleanName, discordIdFor, nhostUser, playerFor } from './me';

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

/**
 * Turns a failure into a JSON error. HttpErrors keep their status; 5xx
 * details stay in the logs. Anything else is unexpected: a 502 with a
 * generic message.
 */
export function errorResponse(route: string, err: unknown, extra: Record<string, unknown> = {}): Response {
  if (err instanceof HttpError) {
    if (err.status >= 500) console.error(`${route} failed:`, err.message);
    const message = err.status === 502 ? 'Something went wrong; try again shortly' : err.message;
    return jsonResponse({ ...extra, error: message }, err.status);
  }
  console.error(`${route} failed:`, err);
  return jsonResponse({ ...extra, error: 'Something went wrong; try again shortly' }, 502);
}
