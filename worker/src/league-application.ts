import {
  LeagueApplicationAccessError,
  LeagueApplicationStateError,
  LeagueApplicationValidationError,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { errorResponse, signedInDiscordUser } from './caller';
import { leagueApplicationService } from './core-services';
import { jsonResponse, matchPrefix } from './http';

// League applications, through core's LeagueApplicationService:
//
//   GET /api/league-application/form           the open season's form; 404 when it has none (public)
//   GET /api/league-application/mine           the caller's teams' applications, each with its form
//   PUT /api/league-application/teams/{teamId} { answers } -> the updated application
//
// The last two need `Authorization: Bearer <Nhost access token>`. Core decides
// who may see or edit what (one of the team's three players, before signups
// close, while the review is pending) and checks every answer against the form.
// Scores and review notes are never returned here.
export const LEAGUE_APPLICATION_PATH = '/api/league-application';

const ROUTE = LEAGUE_APPLICATION_PATH;
const TEAM_ROUTE = /^\/api\/league-application\/teams\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function handleLeagueApplicationRoute(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> | Response | null {
  if (!matchPrefix(url.pathname, LEAGUE_APPLICATION_PATH)) {
    return null;
  }
  if (url.pathname === `${ROUTE}/form`) {
    return request.method === 'GET' ? activeForm(env) : methodNotAllowed();
  }
  if (url.pathname === `${ROUTE}/mine`) {
    return request.method === 'GET' ? mine(request, env) : methodNotAllowed();
  }
  const team = url.pathname.match(TEAM_ROUTE);
  if (team) {
    return request.method === 'PUT' ? editAnswers(request, team[1].toLowerCase(), env) : methodNotAllowed();
  }
  return jsonResponse({ error: 'Not found' }, 404);
}

function methodNotAllowed(): Response {
  return jsonResponse({ error: 'Method not allowed' }, 405);
}

async function activeForm(env: Env): Promise<Response> {
  try {
    const form = await leagueApplicationService(env).getActiveSeasonForm();
    if (!form) {
      return jsonResponse({ error: 'League applications are not open right now' }, 404);
    }
    return jsonResponse(form);
  } catch (err) {
    return errorResponse(`${ROUTE}/form`, err);
  }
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

async function editAnswers(request: Request, teamId: string, env: Env): Promise<Response> {
  let body: { answers?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }
  try {
    const caller = await signedInDiscordUser(request, env);
    const application = await leagueApplicationService(env).editTeamApplication(caller, teamId, body?.answers);
    return jsonResponse(application);
  } catch (err) {
    return applicationErrorResponse(`${ROUTE}/teams`, err);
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
