import type { AlertSink, StaticValueService } from '@vesa-gg/core/web';

const DISCORD_API = 'https://discord.com/api/v10';
/** Discord's limit on a message's content. */
const MAX_MESSAGE_LENGTH = 2000;

type AlertSettings = Pick<StaticValueService, 'getAlertChannelId' | 'getAlertPingUserId'>;

/**
 * Posts alerts to the alert channel in Nhost static values (alert_channel_id),
 * as scrim-bot's AlertService does; an error also pings alert_ping_user_id.
 * Every alert is logged to the console too. Posting is best effort: a missing
 * token or channel, or a failed post, never fails the request that alerted.
 * The post runs through waitUntil (the request's ctx.waitUntil), so the request
 * that alerted never waits on Nhost or Discord.
 * See docs/adr/0001-worker-alerts-go-to-discord.md.
 */
export function discordAlerts(
  botToken: string | undefined,
  settings: AlertSettings,
  waitUntil: (promise: Promise<unknown>) => void,
  fetchFn: typeof fetch = fetch,
): AlertSink {
  const post = async (message: string, ping: boolean): Promise<void> => {
    if (!botToken) {
      return;
    }
    try {
      const channelId = await settings.getAlertChannelId();
      if (!channelId) {
        return;
      }
      const pingUserId = ping ? await settings.getAlertPingUserId() : undefined;
      const content = truncate(pingUserId ? `<@${pingUserId}> ${message}` : message);
      const response = await fetchFn(`${DISCORD_API}/channels/${encodeURIComponent(channelId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${botToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content,
          // Ping only the alert user, never @everyone or a role named in the message.
          allowed_mentions: { users: pingUserId ? [pingUserId] : [] },
        }),
      });
      if (!response.ok) {
        console.error(`Discord alert failed: ${response.status} ${await response.text()}`);
      }
    } catch (error) {
      console.error('Discord alert failed:', error);
    }
  };

  return {
    warn: async (message) => {
      console.warn(message);
      waitUntil(post(message, false));
    },
    error: async (message) => {
      console.error(message);
      waitUntil(post(message, true));
    },
  };
}

function truncate(message: string): string {
  return message.length <= MAX_MESSAGE_LENGTH ? message : `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}
