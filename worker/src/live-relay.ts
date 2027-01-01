import type { Actor, Permission } from '@vesa-gg/core/web';
import { HttpError, nhostUrl } from './auth';
import type { Env } from './env';
import { jsonResponse } from './http';
import { actorFor, authService, rolesFor } from './me';

// Live admin pages: a WebSocket that relays core's own Hasura subscriptions.
//
// The browser can't subscribe to Hasura itself: permissions come from Discord
// roles, which Hasura doesn't know, and the admin secret must stay here. So
// the Worker checks the caller once, then relays fixed subscriptions from
// Hasura over graphql-transport-ws, and rechecks the permission every few
// minutes. The browser never sends GraphQL. Browsers can't add headers to a
// WebSocket, so its first message must be
// { "type": "auth", "token": "<Nhost access token>" }.
// Why: docs/adr/0003-live-review-list-is-relayed-by-the-worker.md.

/** How long the browser has to send its token after connecting. */
const AUTH_TIMEOUT_MS = 10_000;
/** How often an open connection rechecks the caller's roles. */
const RECHECK_MS = 5 * 60_000;

// Close codes the page acts on (4000-4999 are for applications).
export const LIVE_CLOSE = {
  /** Not signed in, or token expired: don't retry with the same token. */
  unauthorized: 4401,
  /** Doesn't hold the page's permission, or lost it. */
  forbidden: 4403,
  badRequest: 4400,
  /** Hasura or the Worker failed: retry after a pause. */
  upstream: 4502,
} as const;

/** Messages every live WebSocket can send, besides its page's own. */
export type LiveServiceMessage =
  /** Hasura's, every 5 seconds: the page reconnects when they stop. */
  { type: 'ping' } | { type: 'error'; status: number; error: string };

/** One of core's subscriptions, and what the browser gets for each result. */
export interface LiveSubscription {
  id: string;
  query: string;
  variables: Record<string, string>;
  /** Maps a result's `data`; `type` must not be one of LiveServiceMessage's. */
  toMessage(data: unknown): { type: string };
}

export interface LivePage {
  permission: Permission;
  /** Told to a caller without the permission. */
  forbidden: string;
  /** Null when the request is missing something; `badRequest` says what. */
  subscriptions: LiveSubscription[] | null;
  badRequest: string;
}

/** The parts of a WebSocket the relay uses: the Workers socket and the browser/Node one share them. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}

/** Answers a page's live route: takes the WebSocket, checks the caller, and relays. */
export function liveRoute(request: Request, url: URL, env: Env, ctx: ExecutionContext, page: LivePage): Response {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return jsonResponse({ error: 'Expected a WebSocket upgrade' }, 426);
  }
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  if (!page.subscriptions) {
    server.close(LIVE_CLOSE.badRequest, page.badRequest);
  } else {
    ctx.waitUntil(serveLive(server, page, page.subscriptions, request, url, env, ctx));
  }
  return new Response(null, { status: 101, webSocket: client });
}

/** Checks the caller once the browser sends its token, then relays until either side closes. */
export async function serveLive(
  client: SocketLike,
  page: LivePage,
  subscriptions: LiveSubscription[],
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  // Listened for from the start: a browser that leaves during the waits below
  // says so only once, before the relay is there to hear it.
  let gone = false;
  const onGone = () => (gone = true);
  client.addEventListener('close', onGone);
  client.addEventListener('error', onGone);

  const token = await firstAuthMessage(client);
  if (!token) {
    closeWith(client, LIVE_CLOSE.unauthorized, 401, 'Sign in first');
    return;
  }
  let actor: Actor;
  try {
    // actorFor reads the token from an ordinary request.
    const authed = new Request(request.url, { headers: { Authorization: `Bearer ${token}` } });
    actor = await actorFor(authed, url, env, ctx);
    if (!(await authService(env).can(actor, page.permission))) {
      closeWith(client, LIVE_CLOSE.forbidden, 403, page.forbidden);
      return;
    }
    if (gone) return;
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    console.error(`${url.pathname} auth failed:`, err);
    closeWith(
      client,
      status === 401 ? LIVE_CLOSE.unauthorized : status === 403 ? LIVE_CLOSE.forbidden : LIVE_CLOSE.upstream,
      status,
      status === 401 || status === 403 ? (err as Error).message : 'Could not check your access',
    );
    return;
  }

  let upstream: WebSocket;
  try {
    upstream = await openHasuraSocket(env);
  } catch (err) {
    console.error(`${url.pathname} could not reach Hasura:`, err);
    closeWith(client, LIVE_CLOSE.upstream, 502, 'Live updates could not be reached');
    return;
  }
  if (gone) {
    upstream.close(1000, 'Done');
    return;
  }
  const stop = relaySubscriptions(client, upstream, subscriptions, env.NHOST_ADMIN_SECRET!);

  const stopRechecks = recheckAccess(client, stop, async () => {
    const roleIds = await rolesFor(actor.id, url, env, ctx);
    return authService(env).can({ roleIds }, page.permission);
  });
  client.addEventListener('close', stopRechecks);
  client.addEventListener('error', stopRechecks);
  upstream.addEventListener('close', stopRechecks);
}

/**
 * Checks every few minutes that the caller may still see the page: roles can
 * be taken away while it stays open. One failed check is let go, as Discord or
 * Nhost can hiccup. A second in a row closes the connection, and the page only
 * gets back in once its access can be checked. Returns a function that stops
 * the checks.
 */
export function recheckAccess(client: SocketLike, stop: () => void, allowed: () => Promise<boolean>): () => void {
  let failures = 0;
  const end = (code: number, status: number, error: string) => {
    clearInterval(timer);
    stop();
    closeWith(client, code, status, error);
  };
  const timer = setInterval(async () => {
    try {
      if (await allowed()) failures = 0;
      else end(LIVE_CLOSE.forbidden, 403, 'You no longer have access to this page');
    } catch (err) {
      console.warn('Live access recheck failed:', err);
      if (++failures >= 2) end(LIVE_CLOSE.upstream, 502, 'Could not check your access');
    }
  }, RECHECK_MS);
  return () => clearInterval(timer);
}

/** Resolves with the token from the browser's first message, or null. */
function firstAuthMessage(client: SocketLike): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), AUTH_TIMEOUT_MS);
    let done = false;
    const finish = (token: string | null) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(token);
      }
    };
    client.addEventListener('message', (event) => {
      if (done) return;
      try {
        const message = JSON.parse(String(event.data)) as { type?: unknown; token?: unknown };
        finish(message.type === 'auth' && typeof message.token === 'string' && message.token ? message.token : null);
      } catch {
        finish(null);
      }
    });
    client.addEventListener('close', () => finish(null));
  });
}

async function openHasuraSocket(env: Env): Promise<WebSocket> {
  const response = await fetch(nhostUrl('graphql', env), {
    headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'graphql-transport-ws' },
  });
  const socket = response.webSocket;
  if (!socket) {
    throw new Error(`Hasura refused the WebSocket: HTTP ${response.status}`);
  }
  socket.accept();
  return socket;
}

function closeWith(client: SocketLike, code: number, status: number, error: string): void {
  try {
    client.send(JSON.stringify({ type: 'error', status, error } satisfies LiveServiceMessage));
    client.close(code, error.slice(0, 120));
  } catch {
    // Already closed.
  }
}

/**
 * Relays subscriptions from an open Hasura socket (graphql-transport-ws) to
 * the browser, each result as its subscription's message. Closing either side
 * closes the other, and one subscription failing closes them all, so the page
 * reconnects to a whole view. Returns a function that stops the relay.
 */
export function relaySubscriptions(
  client: SocketLike,
  upstream: SocketLike,
  subscriptions: LiveSubscription[],
  adminSecret: string,
): () => void {
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    try {
      for (const { id } of subscriptions) upstream.send(JSON.stringify({ id, type: 'complete' }));
    } catch {
      // Already closed.
    }
    try {
      upstream.close(1000, 'Done');
    } catch {
      // Already closed.
    }
  };
  const fail = (reason: string) => {
    if (closed) return;
    console.error(`Live relay (${subscriptions.map(({ id }) => id).join(', ')}): ${reason}`);
    stop();
    closeWith(client, LIVE_CLOSE.upstream, 502, 'The live connection closed');
  };

  upstream.send(
    JSON.stringify({ type: 'connection_init', payload: { headers: { 'x-hasura-admin-secret': adminSecret } } }),
  );
  upstream.addEventListener('message', (event) => {
    if (closed) return;
    let message: { type?: string; id?: string; payload?: unknown };
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    switch (message.type) {
      case 'connection_ack':
        for (const { id, query, variables } of subscriptions) {
          upstream.send(JSON.stringify({ id, type: 'subscribe', payload: { query, variables } }));
        }
        return;
      case 'ping':
        upstream.send(JSON.stringify({ type: 'pong' }));
        try {
          client.send(JSON.stringify({ type: 'ping' } satisfies LiveServiceMessage));
        } catch {
          // The browser has gone.
          stop();
        }
        return;
      case 'next': {
        const subscription = subscriptions.find(({ id }) => id === message.id);
        const payload = message.payload as { data?: unknown; errors?: { message: string }[] };
        if (payload?.errors?.length) {
          fail(`subscription error: ${payload.errors.map((e) => e.message).join('; ')}`);
          return;
        }
        if (!subscription) return;
        try {
          client.send(JSON.stringify(subscription.toMessage(payload?.data)));
        } catch (err) {
          fail(`bad subscription result: ${err}`);
        }
        return;
      }
      case 'error':
        fail(`subscription error: ${JSON.stringify(message.payload)}`);
        return;
      case 'complete':
        fail('Hasura ended the subscription');
        return;
    }
  });
  upstream.addEventListener('close', () => fail('Hasura closed the connection'));
  upstream.addEventListener('error', () => fail('Hasura connection error'));
  client.addEventListener('close', stop);
  client.addEventListener('error', stop);
  return stop;
}
