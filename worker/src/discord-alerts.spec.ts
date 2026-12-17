import { describe, expect, it, vi } from 'vitest';
import { discordAlerts } from './discord-alerts';

const settings = (channelId?: string, pingUserId?: string) => ({
  getAlertChannelId: vi.fn().mockResolvedValue(channelId),
  getAlertPingUserId: vi.fn().mockResolvedValue(pingUserId),
});

const okFetch = () => vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));

/** Stands in for ctx.waitUntil: keeps the deferred posts so a test can await them. */
function deferred() {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    settled: () => Promise.all(pending),
  };
}

/** A sink whose alerts resolve once their deferred posts have finished. */
function sink(botToken: string | undefined, alertSettings: ReturnType<typeof settings>, fetchFn: typeof fetch) {
  const { waitUntil, settled } = deferred();
  const alerts = discordAlerts(botToken, alertSettings, waitUntil, fetchFn);
  return {
    warn: async (message: string) => {
      await alerts.warn(message);
      await settled();
    },
    error: async (message: string) => {
      await alerts.error(message);
      await settled();
    },
  };
}

describe('discordAlerts', () => {
  it('posts an error to the alert channel with the bot token, pinging the alert user', async () => {
    const fetchFn = okFetch();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await sink('token', settings('123', '456'), fetchFn).error('Sheet write failed');

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://discord.com/api/v10/channels/123/messages');
    expect(init.headers.Authorization).toBe('Bot token');
    expect(JSON.parse(init.body)).toEqual({
      content: '<@456> Sheet write failed',
      allowed_mentions: { users: ['456'] },
    });
  });

  it("doesn't ping on a warning", async () => {
    const fetchFn = okFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const alertSettings = settings('123', '456');
    await sink('token', alertSettings, fetchFn).warn('Heads up');

    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({
      content: 'Heads up',
      allowed_mentions: { users: [] },
    });
    expect(alertSettings.getAlertPingUserId).not.toHaveBeenCalled();
  });

  it("cuts messages to Discord's 2000 characters", async () => {
    const fetchFn = okFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await sink('token', settings('123'), fetchFn).warn('x'.repeat(5000));
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).content).toHaveLength(2000);
  });

  it('only logs when the token or the channel is missing', async () => {
    const fetchFn = okFetch();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await sink(undefined, settings('123'), fetchFn).error('a');
    await sink('token', settings(undefined), fetchFn).error('b');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('a');
    expect(log).toHaveBeenCalledWith('b');
  });

  it('never throws when posting fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const offline = sink('token', settings('123'), vi.fn().mockRejectedValue(new Error('offline')));
    await expect(offline.error('a')).resolves.toBeUndefined();
    const failing = sink(
      'token',
      settings('123'),
      vi.fn().mockResolvedValue(new Response('nope', { status: 403 })),
    );
    await expect(failing.error('b')).resolves.toBeUndefined();
  });

  it("returns before the post finishes, handing it to waitUntil", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchFn = vi.fn(() => new Promise<Response>(() => {})); // Discord never answers
    const waitUntil = vi.fn();
    await discordAlerts('token', settings('123'), waitUntil, fetchFn).error('Sheet write failed');
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
});
