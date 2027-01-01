import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import { LIVE_CLOSE, recheckAccess, relaySubscriptions, serveLive, type LiveSubscription, type SocketLike } from './live-relay';

/** What the Worker waits on before it can relay. Each test says how long. */
const waits = vi.hoisted(() => ({
  actorFor: async (): Promise<unknown> => ({ id: '1' }),
  can: async (): Promise<boolean> => true,
  rolesFor: async (): Promise<string[]> => [],
}));
vi.mock('./me', () => ({
  actorFor: () => waits.actorFor(),
  rolesFor: () => waits.rolesFor(),
  authService: () => ({ can: () => waits.can() }),
}));

/** A socket the test drives by hand. */
class FakeSocket implements SocketLike {
  sent: { type: string; [key: string]: unknown }[] = [];
  closed: number | null = null;
  /** The other side has left, so sending throws. */
  gone = false;
  private listeners: Record<string, ((event: { data: unknown }) => void)[]> = {};
  accept(): void {}
  send(data: string): void {
    if (this.gone) throw new Error('The socket is closed');
    this.sent.push(JSON.parse(data));
  }
  close(code?: number): void {
    this.closed ??= code ?? 1000;
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }
  emit(type: string, message?: unknown): void {
    for (const listener of this.listeners[type] ?? []) listener({ data: JSON.stringify(message) });
  }
}

describe('relaySubscriptions', () => {
  /** A subscription whose message is the names in its result. */
  const names = (id: string): LiveSubscription => ({
    id,
    query: `subscription { ${id} { name } }`,
    variables: { seasonId: 'season' },
    toMessage: (data) => ({ type: id, names: (data as { names: string[] }).names }),
  });
  const start = () => {
    const client = new FakeSocket();
    const upstream = new FakeSocket();
    const stop = relaySubscriptions(client, upstream, [names('teams'), names('players')], 'secret');
    upstream.emit('message', { type: 'connection_ack' });
    return { client, upstream, stop };
  };

  it('makes every subscription, and sends the browser each one\'s own message', () => {
    const { client, upstream } = start();
    expect(upstream.sent).toEqual([
      { type: 'connection_init', payload: { headers: { 'x-hasura-admin-secret': 'secret' } } },
      ...['teams', 'players'].map((id) => ({
        id,
        type: 'subscribe',
        payload: { query: names(id).query, variables: { seasonId: 'season' } },
      })),
    ]);
    upstream.emit('message', { type: 'next', id: 'players', payload: { data: { names: ['Ace'] } } });
    upstream.emit('message', { type: 'next', id: 'teams', payload: { data: { names: [] } } });
    expect(client.sent).toEqual([
      { type: 'players', names: ['Ace'] },
      { type: 'teams', names: [] },
    ]);
    expect(JSON.stringify(client.sent)).not.toContain('secret');
  });

  it('answers pings and passes them on, and never passes on what the browser sends', () => {
    const { client, upstream, stop } = start();
    upstream.emit('message', { type: 'ping' });
    expect(upstream.sent.at(-1)).toEqual({ type: 'pong' });
    expect(client.sent).toEqual([{ type: 'ping' }]);
    const sent = upstream.sent.length;
    client.emit('message', { type: 'subscribe', payload: { query: '{ players { id } }' } });
    expect(upstream.sent).toHaveLength(sent);
    stop();
    upstream.emit('message', { type: 'ping' });
    expect(client.sent).toHaveLength(1);
  });

  it('closes Hasura when the browser leaves, or the relay is stopped', () => {
    const left = start();
    left.client.emit('close');
    expect(left.upstream.closed).toBe(1000);
    const stopped = start();
    stopped.stop();
    expect(stopped.upstream.closed).toBe(1000);
  });

  it('stops when a ping finds the browser gone', () => {
    const { client, upstream } = start();
    client.gone = true;
    expect(() => upstream.emit('message', { type: 'ping' })).not.toThrow();
    expect(upstream.closed).toBe(1000);
  });

  it('tells the browser to reconnect when Hasura fails', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client, upstream } = start();
    upstream.emit('message', { type: 'next', id: 'teams', payload: { errors: [{ message: 'secret detail' }] } });
    expect(client.sent).toEqual([{ type: 'error', status: 502, error: 'The live connection closed' }]);
    expect(client.closed).toBe(LIVE_CLOSE.upstream);
  });
});

describe('serveLive', () => {
  const env = { NHOST_SUBDOMAIN: 'sub', NHOST_REGION: 'us', NHOST_ADMIN_SECRET: 'secret' } as Env;
  const url = new URL('https://vesa.gg/live');
  const page = { permission: 'league_admin', forbidden: 'No', subscriptions: [], badRequest: '' } as const;
  const rolesFor = vi.fn(async () => [] as string[]);
  const allow = { actorFor: waits.actorFor, can: waits.can, rolesFor };

  /** Connects and signs in, with Hasura's socket opening as `hasura` says. */
  const connect = (hasura: (socket: FakeSocket) => Promise<unknown> = async (webSocket) => ({ webSocket })) => {
    vi.useFakeTimers();
    const client = new FakeSocket();
    const upstream = new FakeSocket();
    const opened = vi.fn(() => hasura(upstream));
    vi.stubGlobal('fetch', opened);
    const served = serveLive(client, { ...page, subscriptions: [] }, [], new Request(url), url, env, {} as ExecutionContext);
    client.emit('message', { type: 'auth', token: 't' });
    return { client, upstream, opened, served };
  };
  /** A wait the test ends itself. */
  const held = <T>(value: T) => {
    let release!: () => void;
    const wait = new Promise<T>((resolve) => (release = () => resolve(value)));
    return { wait, release };
  };
  const leave = (client: FakeSocket) => {
    client.gone = true;
    client.emit('close');
  };

  afterEach(() => {
    Object.assign(waits, allow);
    rolesFor.mockClear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('relays and rechecks roles until the browser leaves', async () => {
    Object.assign(waits, allow);
    const { client, upstream, served } = connect();
    await served;
    expect(upstream.sent[0]).toMatchObject({ type: 'connection_init' });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(rolesFor).toHaveBeenCalledTimes(1);
    leave(client);
    expect(upstream.closed).toBe(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['actorFor', 'can'] as const)('never opens Hasura when the browser leaves during %s', async (step) => {
    const { wait, release } = held(step === 'can' ? true : { id: '1' });
    Object.assign(waits, allow, { [step]: () => wait });
    const { client, opened, served } = connect();
    await vi.advanceTimersByTimeAsync(0);
    leave(client);
    release();
    await served;
    expect(opened).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['close', 'error'])("closes Hasura when the browser's %s comes while it opens", async (event) => {
    Object.assign(waits, allow);
    const { wait, release } = held(undefined);
    const { client, upstream, opened, served } = connect(async (webSocket) => {
      await wait;
      return { webSocket };
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toHaveBeenCalled();
    client.gone = true;
    client.emit(event);
    release();
    await served;
    expect(upstream.closed).toBe(1000);
    expect(upstream.sent).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('recheckAccess', () => {
  afterEach(() => vi.useRealTimers());

  /** Runs one check per answer, five minutes apart, and says how the connection ended up. */
  const after = async (...answers: (boolean | Error)[]) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = new FakeSocket();
    const stop = vi.fn();
    const allowed = vi.fn(async () => {
      const answer = answers[allowed.mock.calls.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    });
    recheckAccess(client, stop, allowed);
    await vi.advanceTimersByTimeAsync(answers.length * 5 * 60_000);
    return { closed: client.closed, stopped: stop.mock.calls.length, checks: allowed.mock.calls.length };
  };
  const down = new Error('Discord is unreachable');

  it('stays open while the caller keeps the permission, and through one failed check', async () => {
    expect(await after(true, down, true)).toEqual({ closed: null, stopped: 0, checks: 3 });
  });

  it('closes for a reconnect after two failed checks in a row', async () => {
    expect(await after(down, down, true)).toEqual({ closed: LIVE_CLOSE.upstream, stopped: 1, checks: 2 });
  });

  it('starts counting again after a check that works', async () => {
    expect((await after(down, true, down)).closed).toBeNull();
  });

  it('closes for good once the caller has lost the permission', async () => {
    expect(await after(false, true)).toEqual({ closed: LIVE_CLOSE.forbidden, stopped: 1, checks: 1 });
  });
});
