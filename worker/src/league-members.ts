import type { Env } from './env';
import { HttpError, signedInDiscordUser } from './auth';
import { errorResponse, jsonResponse } from './http';

// GET /api/league-members?query=<name> -> up to 10 League Discord members whose
// username or server nickname starts with `query`:
//   [{ discordId, displayName, username, avatarUrl }]
// Discord's search doesn't match global display names, so a query that is a
// Discord user ID looks that member up directly instead.
//
// For the league signup's player picker, so every player on a team is a
// League Discord member with a known Discord ID. Signed-in callers only, so
// the member list can't be scraped anonymously, and only these public profile
// fields are returned.
export const LEAGUE_MEMBERS_PATH = '/api/league-members';

const DISCORD_API = 'https://discord.com/api/v10';
const MIN_QUERY = 2;
const MAX_QUERY = 32;
const LIMIT = 10;
const DISCORD_ID = /^\d{17,20}$/;

export interface LeagueMember {
  discordId: string;
  /** Server nickname, else global name, else username. */
  displayName: string;
  username: string;
  avatarUrl: string;
}

interface DiscordGuildMember {
  nick?: string | null;
  avatar?: string | null;
  user?: { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
}

export function handleLeagueMembersRoute(request: Request, url: URL, env: Env): Promise<Response> | Response | null {
  if (url.pathname !== LEAGUE_MEMBERS_PATH) {
    return null;
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  const query = (url.searchParams.get('query') ?? '').trim();
  if (query.length < MIN_QUERY || query.length > MAX_QUERY) {
    return jsonResponse({ error: `query must be ${MIN_QUERY} to ${MAX_QUERY} characters` }, 400);
  }
  return searchMembers(request, query, env);
}

async function searchMembers(request: Request, query: string, env: Env): Promise<Response> {
  try {
    await signedInDiscordUser(request, env);
    if (!env.DISCORD_BOT_TOKEN || !env.LEAGUE_GUILD_ID) {
      throw new HttpError(503, 'Member search is not configured on this environment');
    }
    if (DISCORD_ID.test(query)) {
      const member = await fetchMember(query, env);
      const members = member ? [toLeagueMember(member, env.LEAGUE_GUILD_ID)] : [];
      return new Response(JSON.stringify(members), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
      });
    }
    const search = new URL(`${DISCORD_API}/guilds/${env.LEAGUE_GUILD_ID}/members/search`);
    search.searchParams.set('query', query);
    search.searchParams.set('limit', String(LIMIT));

    let response: Response;
    try {
      response = await fetch(search, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
    } catch (err) {
      throw new HttpError(502, `Discord is unreachable: ${err}`);
    }
    if (response.status === 429) {
      throw new HttpError(503, 'Discord is rate limiting member search; try again in a moment');
    }
    if (!response.ok) {
      throw new HttpError(502, `Discord member search failed: ${response.status} ${await response.text()}`);
    }
    const members = ((await response.json()) as DiscordGuildMember[])
      .filter((member) => member.user && !member.user.bot)
      .map((member) => toLeagueMember(member, env.LEAGUE_GUILD_ID!));
    return new Response(JSON.stringify(members), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return errorResponse(LEAGUE_MEMBERS_PATH, err);
  }
}

/**
 * A League Discord member by ID, with their name as the bot sees it
 * (discord.js `user.displayName`: global name, else username); null when they
 * aren't in the server. Throws HttpError when Discord can't be asked.
 */
export async function leagueMemberName(discordId: string, env: Env): Promise<string | null> {
  if (!env.DISCORD_BOT_TOKEN || !env.LEAGUE_GUILD_ID) {
    throw new HttpError(503, 'League Discord checks are not configured on this environment');
  }
  const member = await fetchMember(discordId, env);
  return member ? member.user!.global_name || member.user!.username : null;
}

/**
 * A League Discord member by ID, as member search returns them; null when
 * they aren't in the server. Throws HttpError when Discord can't be asked.
 */
export async function leagueMember(discordId: string, env: Env): Promise<LeagueMember | null> {
  if (!env.DISCORD_BOT_TOKEN || !env.LEAGUE_GUILD_ID) {
    throw new HttpError(503, 'League Discord checks are not configured on this environment');
  }
  const member = await fetchMember(discordId, env);
  return member ? toLeagueMember(member, env.LEAGUE_GUILD_ID) : null;
}

/** A League Discord member (not a bot) by ID, or null when they aren't in the server. */
async function fetchMember(discordId: string, env: Env): Promise<DiscordGuildMember | null> {
  let response: Response;
  try {
    response = await fetch(`${DISCORD_API}/guilds/${env.LEAGUE_GUILD_ID}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    });
  } catch (err) {
    throw new HttpError(502, `Discord is unreachable: ${err}`);
  }
  if (response.status === 404) {
    return null;
  }
  if (response.status === 429) {
    throw new HttpError(503, 'Discord is rate limiting member checks; try again in a moment');
  }
  if (!response.ok) {
    throw new HttpError(502, `Discord member lookup failed: ${response.status} ${await response.text()}`);
  }
  const member = (await response.json()) as DiscordGuildMember;
  return member.user && !member.user.bot ? member : null;
}

function toLeagueMember(member: DiscordGuildMember, guildId: string): LeagueMember {
  const user = member.user!;
  return {
    discordId: user.id,
    displayName: member.nick || user.global_name || user.username,
    username: user.username,
    avatarUrl: avatarUrl(member, guildId),
  };
}

function avatarUrl(member: DiscordGuildMember, guildId: string): string {
  const user = member.user!;
  if (member.avatar) {
    return `https://cdn.discordapp.com/guilds/${guildId}/users/${user.id}/avatars/${member.avatar}.png?size=64`;
  }
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
  }
  const index = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}
