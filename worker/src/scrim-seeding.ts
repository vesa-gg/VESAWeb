import {
  AuthService,
  LeagueDbRepository,
  LeagueService,
  NhostDb,
  OverstatService,
  PrioService,
  ScrimSeedingService,
  StaticValueService,
  UnauthorizedError,
  type AlertSink,
  type ScrimSeeding,
  type ScrimSummary,
} from '@vesa-gg/core/web';
import type { Env } from './env';
import { jsonResponse } from './http';
import { HttpError, resolveCaller } from './me';

// Scrim admin screen: lobby seeding (core ScrimSeedingService).
//
//   GET /api/admin/scrims                -> { scrims: ScrimSummary[] }
//   GET /api/admin/scrims/<id>/seeding   -> ScrimSeedingResponse
//
//   Authorization: Bearer <Nhost access token>
//
// The caller is verified like /api/me; core checks `scrim_admin` itself.
// Nothing is written: admins move teams between lobbies in the browser.
export const ADMIN_SCRIMS_PATH = '/api/admin/scrims';

const SEEDING_RE = /^\/api\/admin\/scrims\/([0-9a-f-]{36})\/seeding$/i;
/** The bot's lobby size in production (scrim-bot config). */
const DEFAULT_LOBBY_SIZE = 20;
const DISCORD_API = 'https://discord.com/api/v10';
/** Scrim pass holders change rarely; one guild member listing per few minutes. */
const SCRIM_PASS_CACHE_SECONDS = 300;

export interface ScrimSeedingResponse extends ScrimSeeding {
  /**
   * Set when the scrim pass role's members couldn't be read: prio then
   * ignores the scrim pass, so the main list may differ from /get-signups.
   */
  scrimPassWarning?: string;
}

export function handleAdminScrimsRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  const seedingMatch = url.pathname.match(SEEDING_RE);
  if (url.pathname !== ADMIN_SCRIMS_PATH && !seedingMatch) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return seedingMatch
    ? respond(url, () => seeding(seedingMatch[1], request, url, env, ctx))
    : respond(url, () => scrims(request, url, env, ctx));
}

async function respond(url: URL, run: () => Promise<unknown>): Promise<Response> {
  try {
    const body = await run();
    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return jsonResponse({ error: 'Scrim admins only' }, 403);
    }
    if (err instanceof HttpError) {
      if (err.status >= 500) console.error(`${url.pathname} failed:`, err.message);
      const message = err.status === 502 ? 'Could not load scrims' : err.message;
      return jsonResponse({ error: message }, err.status);
    }
    if (err instanceof Error && err.message.startsWith('No active scrim')) {
      return jsonResponse({ error: 'That scrim is closed or does not exist' }, 404);
    }
    console.error(`${url.pathname} failed:`, err);
    return jsonResponse({ error: 'Could not load scrims' }, 502);
  }
}

async function scrims(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<{ scrims: ScrimSummary[] }> {
  const caller = await resolveCaller(request, url, env, ctx);
  return { scrims: await services(env).seeding.listActiveScrims(actor(caller)) };
}

async function seeding(
  scrimId: string,
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<ScrimSeedingResponse> {
  const caller = await resolveCaller(request, url, env, ctx);
  const { seeding, staticValues, auth } = services(env);
  // Check before listing guild members, so non-admins can't trigger it.
  await auth.requirePermission(actor(caller), 'scrim_admin');

  let scrimPassIds: string[] = [];
  let scrimPassWarning: string | undefined;
  try {
    scrimPassIds = await scrimPassMemberIds(staticValues, url, env, ctx);
  } catch (err) {
    console.error('Scrim pass lookup failed:', err);
    scrimPassWarning = 'Could not read scrim pass holders; prio ignores the scrim pass';
  }
  const result = await seeding.getScrimSeeding(actor(caller), scrimId, scrimPassIds);
  return scrimPassWarning ? { ...result, scrimPassWarning } : result;
}

function actor(caller: { discordId: string | null; roleIds: string[]; user: { displayName?: string | null } }) {
  return { id: caller.discordId ?? '', displayName: caller.user.displayName ?? '', roleIds: caller.roleIds };
}

function services(env: Env) {
  const db = new NhostDb(env.NHOST_ADMIN_SECRET!, env.NHOST_REGION!, env.NHOST_SUBDOMAIN!);
  const auth = new AuthService(db);
  const overstat = new OverstatService(db, auth);
  const league = new LeagueService(new LeagueDbRepository(db, overstat), overstat);
  const alerts: AlertSink = {
    warn: async (message: string) => console.warn(message),
    error: async (message: string) => console.error(message),
  };
  const prio = new PrioService(db, league, alerts, auth);
  const lobbySize = Number(env.SCRIM_LOBBY_SIZE) || DEFAULT_LOBBY_SIZE;
  return {
    auth,
    staticValues: new StaticValueService(db),
    seeding: new ScrimSeedingService(db, auth, prio, lobbySize),
  };
}

/**
 * Discord IDs holding the scrim pass role in the scrim server, as the bot's
 * /get-signups passes to prio. Lists guild members (needs the bot's Server
 * Members intent, which the bot already uses for role.members).
 */
async function scrimPassMemberIds(
  staticValues: StaticValueService,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<string[]> {
  const roleId = await staticValues.getScrimPassRoleId();
  if (!roleId) {
    throw new Error('No scrim pass role id in static values');
  }
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/__worker-cache/scrim-pass/${roleId}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    return (await cached.json()) as string[];
  }

  const ids: string[] = [];
  let after = '0';
  for (;;) {
    const response = await fetch(`${DISCORD_API}/guilds/${env.SCRIM_GUILD_ID}/members?limit=1000&after=${after}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
    if (!response.ok) {
      throw new Error(`Discord member listing failed: ${response.status}`);
    }
    const page = (await response.json()) as { user: { id: string }; roles: string[] }[];
    for (const member of page) {
      if (member.roles.includes(roleId)) {
        ids.push(member.user.id);
      }
    }
    if (page.length < 1000) {
      break;
    }
    after = page[page.length - 1].user.id;
  }

  ctx.waitUntil(
    cache.put(
      cacheKey,
      new Response(JSON.stringify(ids), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${SCRIM_PASS_CACHE_SECONDS}` },
      }),
    ),
  );
  return ids;
}
