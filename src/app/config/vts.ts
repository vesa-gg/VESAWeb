/**
 * VESA Tournament Series (VTS): a cash-prize Apex tournament series.
 *
 * Single source of truth for the /vts page. Fill in the TBA fields when the
 * details are final; the page hides or shows "TBA" for anything left null.
 */

export interface VtsEvent {
  name: string;
  /** Start of the event day, Eastern. The page compares against this. */
  date: Date;
  /** Prize pool as display text (e.g. "$500"), or null until announced. */
  prizePool: string | null;
  /** Start time as display text (e.g. "2:00 PM ET"), or null until announced. */
  startTime: string | null;
}

// December is Eastern Standard Time (-05:00).
export const VTS_EVENTS: VtsEvent[] = [
  {
    name: 'VTS Cup #1',
    date: new Date('2026-12-13T00:00:00-05:00'),
    prizePool: null,
    startTime: null,
  },
];

/** Where results and announcements are posted. */
export const VTS_DISCORD_URL = 'https://chat.vesa.gg/league';

export type VtsEventStatus = 'upcoming' | 'today' | 'complete';

const DAY_MS = 24 * 60 * 60 * 1000;

export function vtsEventStatus(event: VtsEvent, now: Date = new Date()): VtsEventStatus {
  const start = event.date.getTime();
  if (now.getTime() < start) {
    return 'upcoming';
  }
  if (now.getTime() < start + DAY_MS) {
    return 'today';
  }
  return 'complete';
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
