/**
 * VESA Tournament Series (VTS): a cash-prize Apex tournament series.
 *
 * Single source of truth for the /vts page.
 *
 * - VTS_EVENTS[0] is the next (or most recent) event: payouts, start time,
 *   format and how many teams have registered. Update `teamsRegistered` as
 *   signups come in.
 * - VTS_RESULTS holds every finished event: podium teams, what each team
 *   won, and any giveaways. Series totals on the page are summed from it, so
 *   after an event, add its results here and the totals update themselves.
 */

export interface VtsPayout {
  place: number;
  amountUsd: number;
}

export interface VtsEvent {
  name: string;
  /** Start of the event day, Eastern. The page compares against this. */
  date: Date;
  /** Prize money by place. Empty until announced. */
  payouts: VtsPayout[];
  /** Start time as display text (e.g. "5:00 PM ET"), or null until announced. */
  startTime: string | null;
  /**
   * Fallback team count, shown only when the live count from NEWT's signups
   * (/api/vts/signups) isn't available. Null hides the count.
   */
  teamsRegistered: number | null;
  /** Planned number of teams, or null if there is no cap. */
  teamCap: number | null;
  /** How the day runs, one step per line. */
  format: string[];
}

export interface VtsPlacement {
  place: number;
  /** Team name, if one was announced. */
  team?: string;
  /** Discord usernames. */
  players: string[];
  /** What the team won, in total. */
  prizeUsd: number;
}

export interface VtsGiveaway {
  label: string;
  cashUsd?: number;
  apexCoins?: number;
}

export interface VtsResult {
  name: string;
  date: Date;
  placements: VtsPlacement[];
  giveaways: VtsGiveaway[];
}

// November and December are Eastern Standard Time (-05:00).
export const VTS_EVENTS: VtsEvent[] = [
  {
    name: 'VTS Cup #2',
    date: new Date('2026-12-13T00:00:00-05:00'),
    payouts: [
      { place: 1, amountUsd: 175 },
      { place: 2, amountUsd: 75 },
      { place: 3, amountUsd: 50 },
    ],
    startTime: '5:00 PM ET',
    teamsRegistered: 31,
    teamCap: 40,
    format: [
      'Two qualifying groups of 20 teams play 4 games each, starting at 5:00 PM ET.',
      'The top 10 teams from each group move on to Match Point Finals.',
      'The draft for finals starts right after groups, once the top 20 are tallied. If your team makes it, stick around for pings to draft and lobby.',
      'If we don’t reach 40 teams, we’ll post details on how the day will run.',
    ],
  },
];

// Most recent event first.
export const VTS_RESULTS: VtsResult[] = [
  {
    name: 'VTS Cup #2',
    date: new Date('2026-12-13T00:00:00-05:00'),
    placements: [
      { place: 1, team: '#FreedBozoh', players: ['#LetBozohSub', 'Meadzy', 'Koryu'], prizeUsd: 175 },
      { place: 2, team: 'MRM Strike', players: ['awfulyoguys', 'Killua', 'b'], prizeUsd: 75 },
      { place: 3, team: 'GLG', players: ['mysteryz', 'Zboy5z5', '0ptical'], prizeUsd: 50 },
    ],
    giveaways: [],
  },
  {
    name: 'VTS Cup #1',
    date: new Date('2026-11-15T00:00:00-05:00'),
    placements: [
      { place: 1, team: 'Scooby Gang', players: ['#LetBozohSub', 'Meadzy', 'LostAimer'], prizeUsd: 300 },
      { place: 2, team: 'Placeholder', players: ['xXxArchAngelz', 'Scythey', 'TheGr33nB3an'], prizeUsd: 150 },
      { place: 3, team: 'Lost In The Loot', players: ['asome005', 'Nokk', 'caro'], prizeUsd: 75 },
    ],
    giveaways: [
      { label: 'Pass holder giveaways', cashUsd: 75 },
      { label: 'Pass holder giveaway: Apex Coins code', apexCoins: 6700 },
    ],
  },
];

/** Where results and announcements are posted. */
export const VTS_DISCORD_URL = 'https://chat.vesa.gg/league';

export type VtsEventStatus = 'upcoming' | 'today' | 'complete';

const DAY_MS = 24 * 60 * 60 * 1000;

export function vtsEventStatus(event: Pick<VtsEvent, 'date'>, now: Date = new Date()): VtsEventStatus {
  const start = event.date.getTime();
  if (now.getTime() < start) {
    return 'upcoming';
  }
  if (now.getTime() < start + DAY_MS) {
    return 'today';
  }
  return 'complete';
}

/** Total prize money for one event, or 0 if payouts aren't announced. */
export function prizePoolUsd(event: Pick<VtsEvent, 'payouts'>): number {
  return event.payouts.reduce((sum, p) => sum + p.amountUsd, 0);
}

export interface VtsSeriesTotals {
  events: number;
  placementUsd: number;
  giveawayUsd: number;
  /** Placement prizes plus cash giveaways. */
  cashUsd: number;
  apexCoins: number;
}

/** Everything given out across finished events. */
export function seriesTotals(results: VtsResult[]): VtsSeriesTotals {
  let placementUsd = 0;
  let giveawayUsd = 0;
  let apexCoins = 0;
  for (const result of results) {
    for (const p of result.placements) {
      placementUsd += p.prizeUsd;
    }
    for (const g of result.giveaways) {
      giveawayUsd += g.cashUsd ?? 0;
      apexCoins += g.apexCoins ?? 0;
    }
  }
  return {
    events: results.length,
    placementUsd,
    giveawayUsd,
    cashUsd: placementUsd + giveawayUsd,
    apexCoins,
  };
}

/** e.g. "$1,250". Whole dollars only. */
export function formatUsd(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

/** e.g. "1st", "2nd", "3rd", "11th". */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${n}th`;
  }
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/** e.g. "2026-12-13": the event's day in Eastern time. */
export function easternIsoDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(date);
}

/** e.g. "SUN · DEC 13" in Eastern time. */
export function formatVtsDate(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'America/New_York',
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('weekday')} · ${get('month')} ${get('day')}`.toUpperCase();
}
