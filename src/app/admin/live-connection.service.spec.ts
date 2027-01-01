import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { NhostService } from '../services/nhost.service';
import { LiveConnectionService, type LiveState } from './live-connection.service';

/** The browser's end of the live connection, driven by the test. */
class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  readonly sent: { type: string; token: string }[] = [];
  constructor() {
    super();
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  closed = false;
  /** As with a dead connection, no close event follows. */
  close() {
    this.closed = true;
  }
  open() {
    this.dispatchEvent(new Event('open'));
  }
  message(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
  }
  /** Turned away by the Worker, as for an expired token. */
  reject(code: number, error: string) {
    this.message({ type: 'error', status: 0, error });
    this.dispatchEvent(Object.assign(new Event('close'), { code }));
  }
}

describe('LiveConnectionService', () => {
  const signedIn = signal(true);
  let token: string;
  let states: LiveState[];
  let messages: unknown[];
  let stop: () => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    FakeSocket.all = [];
    signedIn.set(true);
    token = 'expired';
    states = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { ready: Promise.resolve(), signedIn } },
        { provide: NhostService, useValue: { auth: { getAccessToken: () => token } } },
      ],
    });
    messages = [];
    stop = TestBed.inject(LiveConnectionService).open('/api/live?season=1', {
      message: (message) => messages.push(message),
      state: (state) => states.push(state),
    });
    await vi.advanceTimersByTimeAsync(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const latest = () => FakeSocket.all.at(-1)!;
  const expire = () => {
    latest().open();
    latest().reject(4401, 'Your session has expired; sign in again');
  };

  it('keeps trying while an expired token is refreshed, and comes back with the new one', async () => {
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      expire();
      expect(states.at(-1)).toEqual({ state: 'reconnecting', reason: 'Your sign-in is being refreshed' });
      const [sockets, from] = [FakeSocket.all.length, Date.now()];
      while (FakeSocket.all.length === sockets) await vi.advanceTimersByTimeAsync(1000);
      waits.push((Date.now() - from) / 1000);
    }
    expect(waits).toEqual([2, 4, 8, 16, 30, 30, 30]);

    token = 'fresh';
    latest().open();
    expect(latest().sent).toEqual([{ type: 'auth', token: 'fresh' }]);
    latest().message({ type: 'board', rows: [] });
    expect(states.at(-1)).toEqual({ state: 'live' });
    // The page gets its own messages only, not errors or pings.
    latest().message({ type: 'ping' });
    expect(messages).toEqual([{ type: 'board', rows: [] }]);
  });

  describe('when the connection goes quiet', () => {
    const goLive = () => {
      latest().open();
      latest().message({ type: 'board', rows: [] });
    };

    it('reconnects, and ignores the old connection', async () => {
      goLive();
      const dead = latest();
      await vi.advanceTimersByTimeAsync(36_000);
      expect(states.at(-1)).toEqual({ state: 'reconnecting', reason: 'The connection went quiet' });
      expect(dead.closed).toBe(true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(FakeSocket.all).toHaveLength(2);
      goLive();
      dead.reject(4403, 'Late');
      expect(states.at(-1)).toEqual({ state: 'live' });
      expect(FakeSocket.all).toHaveLength(2);
    });

    it('stays connected while only pings arrive', async () => {
      goLive();
      for (let i = 0; i < 60; i++) {
        await vi.advanceTimersByTimeAsync(5000);
        latest().message({ type: 'ping' });
      }
      expect(FakeSocket.all).toHaveLength(1);
      expect(states.at(-1)).toEqual({ state: 'live' });
    });

    it('notices soon after waking from sleep', async () => {
      goLive();
      vi.setSystemTime(Date.now() + 60 * 60_000);
      await vi.advanceTimersByTimeAsync(8000);
      expect(FakeSocket.all).toHaveLength(2);
    });

    it('leaves nothing running once stopped', () => {
      goLive();
      stop();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('stops once signed out', async () => {
    signedIn.set(false);
    expire();
    expect(states.at(-1)).toEqual({ state: 'stopped', reason: 'Sign in again to see live updates' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('stops for someone without the permission', async () => {
    latest().open();
    latest().reject(4403, 'You no longer have access to this page');
    expect(states.at(-1)).toEqual({ state: 'stopped', reason: 'You no longer have access to this page' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
