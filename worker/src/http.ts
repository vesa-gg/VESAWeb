import { HttpError } from './auth';

export function matchPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + '/');
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A UUID, for building route patterns. */
export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** Matches a string that is a UUID and nothing else. */
export const UUID_PATTERN = new RegExp(`^${UUID}$`, 'i');

/** The request's JSON object; a 400 when it's anything else. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Expected a JSON object');
  }
  return body as Record<string, unknown>;
}

/** Answers with what `run` returns, never cached, or with `onError`'s response when it throws. */
export async function respond(
  run: () => Promise<{ body: unknown; status?: number }>,
  onError: (err: unknown) => Response,
): Promise<Response> {
  try {
    const { body, status = 200 } = await run();
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return onError(err);
  }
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
