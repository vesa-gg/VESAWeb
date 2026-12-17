import {
  LeagueApplicationAccessError,
  LeagueApplicationStateError,
  LeagueApplicationValidationError,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { signedInDiscordUser } from './auth';
import { leagueApplicationService } from './core-services';
import { errorResponse, jsonResponse, matchPrefix } from './http';

// League applications, through core's LeagueApplicationService:
//
//   GET /api/league-application/mine   the caller's teams' applications, each with its form
//
// Needs `Authorization: Bearer <Nhost access token>`. The open season's form
// comes with GET /api/league-signup. Answers are changed with the rest of the
// signup, through PUT /api/league-signup/teams/{teamId} (league-signup-edit.ts).
// Scores and review notes are never returned here.
export const LEAGUE_APPLICATION_PATH = '/api/league-application';

const ROUTE = LEAGUE_APPLICATION_PATH;

export function handleLeagueApplicationRoute(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, LEAGUE_APPLICATION_PATH)) {
    return null;
  }
  if (url.pathname === `${ROUTE}/mine`) {
    return request.method === 'GET' ? mine(request, env) : methodNotAllowed();
  }
  return jsonResponse({ error: 'Not found' }, 404);
}

function methodNotAllowed(): Response {
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

async function mine(request: Request, env: Env): Promise<Response> {
  try {
    const caller = await signedInDiscordUser(request, env);
    const applications = await leagueApplicationService(env).listOwnApplications(caller);
    return new Response(JSON.stringify(applications), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return errorResponse(`${ROUTE}/mine`, err);
  }
}

/** Core's application errors as 400 / 403 / 409; anything else via errorResponse. */
export function applicationErrorResponse(route: string, err: unknown): Response {
  if (err instanceof LeagueApplicationValidationError) {
    return jsonResponse({ error: 'Some answers need fixing', problems: err.problems }, 400);
  }
  if (err instanceof LeagueApplicationAccessError) {
    return jsonResponse({ error: err.message }, 403);
  }
  if (err instanceof LeagueApplicationStateError) {
    return jsonResponse({ error: err.message }, 409);
  }
  return errorResponse(route, err);
}
