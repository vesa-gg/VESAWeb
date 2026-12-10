import type { Env } from './env';
import { jsonResponse } from './http';

// GET /api/vts/signups?date=YYYY-MM-DD -> { teams: number | null }
//
// Live team count for a VTS event, read from NEWT's signups in Nhost. A VTS
// event is a scrims row with scrim_type "tournament"; each team is one
// scrim_signups row (a dropped team's row is deleted). `date` is the event
// day in Eastern time; every tournament scrim starting that day counts.
//
// teams is null when no tournament scrim exists for that day yet, or once it
// has been closed (closing deletes its signups). The page then falls back to
// the count in src/app/config/vts.ts.
//
// Public and anonymous: it returns only a number. Cached ~60s so page views
// don't each hit Hasura.
export const VTS_SIGNUPS_PATH = '/api/vts/signups';

const CACHE_SECONDS = 60;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface VtsSignupsResponse {
  teams: number | null;
}

interface TournamentScrims {
  scrims: { id: string; date_time_field: string }[];
}

interface SignupCount {
  scrim_signups_aggregate: { aggregate: { count: number } | null };
}

export function handleVtsSignupsRoute(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> | Response | null {
  if (url.pathname !== VTS_SIGNUPS_PATH) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  const date = url.searchParams.get('date') ?? '';
  if (!DATE_RE.test(date) || !easternDayBounds(date)) {
    return jsonResponse({ error: 'date must be YYYY-MM-DD' }, 400);
  }
  if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION || !env.NHOST_ADMIN_SECRET) {
    console.error('/api/vts/signups is missing Nhost config');
    return jsonResponse({ error: '/api/vts/signups is not configured' }, 503);
  }
  return vtsSignups(date, url, env, ctx);
}

async function vtsSignups(date: string, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}${VTS_SIGNUPS_PATH}?date=${date}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    return cached;
  }

  let teams: number | null;
  try {
    teams = await countTeams(date, env);
  } catch (err) {
    console.error('/api/vts/signups failed:', err);
    return jsonResponse({ error: 'Could not load signups' }, 502);
  }

  const body: VtsSignupsResponse = { teams };
  const response = new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` },
  });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

/**
 * Open tournament scrims are few, so fetch them all and match the day here;
 * then count signups for the ones on that day.
 */
async function countTeams(date: string, env: Env): Promise<number | null> {
  const { start, end } = easternDayBounds(date)!;
  const { scrims } = await hasura<TournamentScrims>(
    `query VtsTournamentScrims {
      scrims(where: { scrim_type: { _eq: "tournament" }, active: { _eq: true } }) {
        id
        date_time_field
      }
    }`,
    {},
    env,
  );
  const ids = scrims
    .filter((s) => {
      const t = new Date(s.date_time_field).getTime();
      return t >= start.getTime() && t < end.getTime();
    })
    .map((s) => s.id);
  if (ids.length === 0) {
    return null;
  }
  const data = await hasura<SignupCount>(
    `query VtsSignupCount($ids: [uuid!]!) {
      scrim_signups_aggregate(where: { scrim_id: { _in: $ids } }) {
        aggregate { count }
      }
    }`,
    { ids },
    env,
  );
  return data.scrim_signups_aggregate.aggregate?.count ?? 0;
}

/**
 * Midnight-to-midnight in America/New_York for a YYYY-MM-DD day, as UTC
 * instants (handles EST/EDT). Null for an impossible date.
 */
export function easternDayBounds(date: string): { start: Date; end: Date } | null {
  const [y, m, d] = date.split('-').map(Number);
  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12));
  if (noonUtc.getUTCFullYear() !== y || noonUtc.getUTCMonth() !== m - 1 || noonUtc.getUTCDate() !== d) {
    return null;
  }
  // 05:00 UTC is local midnight or 1 AM, before any 2 AM DST switch, so
  // it has the offset that applies at that day's midnight.
  const midnight = (day: number) =>
    new Date(Date.UTC(y, m - 1, day) - easternOffsetMs(new Date(Date.UTC(y, m - 1, day, 5))));
  return { start: midnight(d), end: midnight(d + 1) };
}

/** Eastern's offset from UTC at that instant, e.g. -5h in winter. */
function easternOffsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return asUtc - at.getTime();
}

/** Admin-secret GraphQL with variables. Throws on any HTTP or GraphQL error. */
async function hasura<T>(query: string, variables: Record<string, unknown>, env: Env): Promise<T> {
  const response = await fetch(`https://${env.NHOST_SUBDOMAIN}.graphql.${env.NHOST_REGION}.nhost.run/v1`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': env.NHOST_ADMIN_SECRET!,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null;
  if (!response.ok || !body?.data || body.errors?.length) {
    const detail = body?.errors?.map((e) => e.message).join('; ') ?? `HTTP ${response.status}`;
    throw new Error(`Hasura query failed: ${detail}`);
  }
  return body.data;
}
