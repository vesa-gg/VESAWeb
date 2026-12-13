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
