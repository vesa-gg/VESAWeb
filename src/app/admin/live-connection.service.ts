import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { NhostService } from '../services/nhost.service';

/** State of a live connection, for the page's indicator. */
export type LiveState =
  | { state: 'connecting' }
  | { state: 'live' }
  | { state: 'reconnecting'; reason: string }
  /** Won't retry: signed out, or without the page's permission. */
  | { state: 'stopped'; reason: string };

export interface LiveConnectionHandlers<Message> {
  /** One of the page's own messages. */
  message(message: Message): void;
  state(state: LiveState): void;
}

// Close codes from the Worker (LIVE_CLOSE in worker/src/live-relay.ts).
const CLOSE_BAD_REQUEST = 4400;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_FORBIDDEN = 4403;
const MAX_BACKOFF_MS = 30_000;
/** Hasura pings every 5 seconds and the Worker passes it on, so this long without a message means the connection died. */
const MAX_SILENCE_MS = 30_000;
const SILENCE_CHECK_MS = 5_000;

/**
 * Live updates for admin pages, relayed from Hasura by the Worker
 * (worker/src/live-relay.ts). Why:
 * docs/adr/0003-live-review-list-is-relayed-by-the-worker.md.
 */
@Injectable({ providedIn: 'root' })
export class LiveConnectionService {
  private readonly nhost = inject(NhostService);
  private readonly auth = inject(AuthService);

  /**
   * Connects to a live route (`path` with its query). Reconnects with backoff
   * until the returned function is called. The Worker sends everything again
   * on a new connection, so a page never has to catch up.
   */
  open<Message extends { type: string }>(path: string, handlers: LiveConnectionHandlers<Message>): () => void {
    let socket: WebSocket | null = null;
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let silenceTimer: ReturnType<typeof setInterval> | undefined;
    let failures = 0;

    const connect = () => {
      if (stopped) return;
      if (failures === 0) handlers.state({ state: 'connecting' });
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let lastError: string | null = null;
      const ws = new WebSocket(`${protocol}//${window.location.host}${path}`);
      socket = ws;
      ws.addEventListener('open', () => {
        // Browsers can't send headers on a WebSocket: the token is the first message.
        const token = this.nhost.auth.getAccessToken();
        ws.send(JSON.stringify({ type: 'auth', token: token ?? '' }));
      });
      // By the clock, not by counting checks: timers don't run during sleep.
      let lastMessage = Date.now();
      silenceTimer = setInterval(() => {
        if (Date.now() - lastMessage <= MAX_SILENCE_MS) return;
        lastError = 'The connection went quiet';
        // A dead connection can take minutes to report that it closed.
        onClose();
        ws.close();
      }, SILENCE_CHECK_MS);
      ws.addEventListener('message', (event) => {
        if (socket !== ws) return;
        lastMessage = Date.now();
        let message: { type?: string; error?: string };
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message.type === 'error') {
          lastError = message.error ?? null;
        } else if (message.type && message.type !== 'ping') {
          failures = 0;
          handlers.state({ state: 'live' });
          handlers.message(message as Message);
        }
      });
      const onClose = (code?: number) => {
        if (socket !== ws) return;
        socket = null;
        clearInterval(silenceTimer);
        if (code === CLOSE_FORBIDDEN || code === CLOSE_BAD_REQUEST) {
          handlers.state({ state: 'stopped', reason: lastError ?? 'Live updates are off' });
          return;
        }
        const unauthorized = code === CLOSE_UNAUTHORIZED;
        if (unauthorized && !this.auth.signedIn()) {
          handlers.state({ state: 'stopped', reason: 'Sign in again to see live updates' });
          return;
        }
        failures++;
        // An expired token: Nhost refreshes it in the background, so the next try sends the new one.
        const reason = unauthorized ? 'Your sign-in is being refreshed' : (lastError ?? 'The connection dropped');
        handlers.state({ state: 'reconnecting', reason });
        retryTimer = setTimeout(connect, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(failures, 5)));
      };
      ws.addEventListener('close', (event) => onClose(event.code));
    };

    void this.auth.ready.then(connect);

    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(silenceTimer);
      const ws = socket;
      socket = null;
      ws?.close(1000, 'Page closed');
    };
  }
}
