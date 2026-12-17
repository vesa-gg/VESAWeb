import { describe, expect, it, vi } from 'vitest';
import { discordAlerts } from './discord-alerts';

const settings = (channelId?: string, pingUserId?: string) => ({
  getAlertChannelId: vi.fn().mockResolvedValue(channelId),
  getAlertPingUserId: vi.fn().mockResolvedValue(pingUserId),
});

const okFetch = () => vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));

describe('discordAlerts', () => {
  it('posts an error to the alert channel with the bot token, pinging the alert user', async () => {
    const fetchFn = okFetch();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await discordAlerts('token', settings('123', '456'), fetchFn).error('Sheet write failed');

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
    await discordAlerts('token', alertSettings, fetchFn).warn('Heads up');

    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({
      content: 'Heads up',
      allowed_mentions: { users: [] },
    });
    expect(alertSettings.getAlertPingUserId).not.toHaveBeenCalled();
  });

  it("cuts messages to Discord's 2000 characters", async () => {
    const fetchFn = okFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await discordAlerts('token', settings('123'), fetchFn).warn('x'.repeat(5000));
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).content).toHaveLength(2000);
  });

  it('only logs when the token or the channel is missing', async () => {
    const fetchFn = okFetch();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await discordAlerts(undefined, settings('123'), fetchFn).error('a');
    await discordAlerts('token', settings(undefined), fetchFn).error('b');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('a');
    expect(log).toHaveBeenCalledWith('b');
  });

  it('never throws when posting fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sink = discordAlerts('token', settings('123'), vi.fn().mockRejectedValue(new Error('offline')));
    await expect(sink.error('a')).resolves.toBeUndefined();
    const failing = discordAlerts(
      'token',
      settings('123'),
      vi.fn().mockResolvedValue(new Response('nope', { status: 403 })),
    );
    await expect(failing.error('b')).resolves.toBeUndefined();
  });
});
