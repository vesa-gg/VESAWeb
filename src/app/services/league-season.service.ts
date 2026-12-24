import { Injectable, computed, signal } from '@angular/core';
import { Observable, defer } from 'rxjs';
import { CURRENT_SEASON, ScheduleEntry, formatTickerDate } from '../config/season';

/** Worker route (worker/src/league-season.ts): the season dates admins set in Nhost. */
const LEAGUE_SEASON_API = '/api/league/season';

export interface LeagueSeasonDates {
  name: string;
  /** ISO timestamps. */
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  /** Null when the season takes signups without an application. */
  applicationFormId: string | null;
}

export interface LeagueSeasons {
  /** False where this environment takes no website signups (previews, dev), whatever the dates say. */
  signupsEnabled: boolean;
  /** The latest season whose signups have opened, even once they close. */
  current: LeagueSeasonDates | null;
  /** The next season whose signups haven't opened yet. */
  next: LeagueSeasonDates | null;
}

/** e.g. "S16" for "Season 16"; the name itself when it has no number. */
export function shortSeasonName(name: string): string {
  const number = /\d+/.exec(name)?.[0];
  return number ? `S${number}` : name;
}

/**
 * The season taking signups, if any; none where signups are disabled. `next` counts once its start passes, since
 * the page may have loaded before then.
 */
export function openSeason(seasons: LeagueSeasons, now = new Date()): LeagueSeasonDates | null {
  if (!seasons.signupsEnabled) return null;
  const { current, next } = seasons;
  const latest = next && now >= new Date(next.signupStartDate) ? next : current;
  return latest && now <= new Date(latest.signupEndDate) ? latest : null;
}

/** "SIGNUPS OPEN" while they are, else the days until the next season's open; '' when neither, or signups are disabled. */
export function signupCountdown(seasons: LeagueSeasons, now = new Date()): string {
  if (openSeason(seasons, now)) return 'SIGNUPS OPEN';
  if (!seasons.signupsEnabled || !seasons.next) return '';
  const days = Math.ceil((new Date(seasons.next.signupStartDate).getTime() - now.getTime()) / 86_400_000);
  return days > 0 ? `T-${days} DAYS` : '';
}

/**
 * The header ticker. The name and whether signups are open come from the same
 * dates, so they can't disagree. Without dates, or where signups are disabled,
 * it only names the season.
 */
export function signupTicker(seasons: LeagueSeasons | null, now = new Date()): { text: string; value: string; open: boolean } {
  if (!seasons?.signupsEnabled) {
    return { text: (seasons?.current?.name ?? `Season ${CURRENT_SEASON}`).toUpperCase(), value: '', open: false };
  }
  const open = openSeason(seasons, now);
  if (open) return { text: `${open.name.toUpperCase()} SIGNUPS OPEN`, value: 'NOW', open: true };
  const next = seasons.next;
  if (next && now < new Date(next.signupStartDate)) {
    return {
      text: `${next.name.toUpperCase()} SIGNUPS OPEN`,
      value: formatTickerDate(new Date(next.signupStartDate)),
      open: false,
    };
  }
  // A `next` that got here has opened and closed since the page loaded.
  const latest = next ?? seasons.current;
  if (latest) return { text: `${latest.name.toUpperCase()} SIGNUPS`, value: 'CLOSED', open: false };
  return { text: `SEASON ${CURRENT_SEASON}`, value: '', open: false };
}

/**
 * The home page's season stat: the season taking signups, else the current one
 * until it starts, else the next one, else the current one.
 */
export function seasonStat(seasons: LeagueSeasons | null, now = new Date()): { label: string; value: string; suffix?: string } {
  const open = seasons && openSeason(seasons, now);
  const upcoming = seasons?.current && now < new Date(seasons.current.startDate) ? seasons.current : null;
  const season = open ?? upcoming ?? seasons?.next ?? seasons?.current;
  // Without dates, there's no telling whether the season has started.
  if (!seasons || !season) return { label: 'Season', value: `S${CURRENT_SEASON}` };
  return {
    // Signups can stay open after the season starts.
    label: now < new Date(season.startDate) ? 'Next season' : 'Current season',
    value: shortSeasonName(season.name),
    // The countdown is to `next`'s signups, so it doesn't belong beside `current`.
    suffix: (season === open || season === seasons.next) && signupCountdown(seasons, now) || undefined,
  };
}

const EASTERN_DEADLINE = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h12',
  timeZone: 'America/New_York',
});
const EASTERN_CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/New_York',
});

/**
 * The moment to show for a deadline. One at midnight Eastern ends the day
 * before, so 12:00 AM on Dec 29 shows as 11:59 PM on Dec 28. Any other time
 * shows as it is.
 */
export function lastMinuteOf(deadline: string): Date {
  const date = new Date(deadline);
  return EASTERN_CLOCK.format(date) === '00:00' ? new Date(date.getTime() - 60_000) : date;
}

/** A deadline in Eastern time for every visitor, e.g. "Dec 28, 2026, 11:59 PM ET". */
export function formatDeadline(deadline: string): string {
  // Some browsers put a narrow no-break space before AM/PM.
  return `${EASTERN_DEADLINE.format(lastMinuteOf(deadline)).replace(/\u202f/g, ' ')} ET`;
}

/** The season the site's schedule (config/season.ts) is for, if Nhost has it. */
export function scheduledSeason(seasons: LeagueSeasons | null): LeagueSeasonDates | null {
  const short = `S${CURRENT_SEASON}`;
  return [seasons?.current, seasons?.next].find((s) => !!s && shortSeasonName(s.name) === short) ?? null;
}

/** The schedule's signup rows. */
export function signupScheduleEntries(season: LeagueSeasonDates | null): ScheduleEntry[] {
  if (!season) return [];
  return [
    { label: 'Signups Open', type: 'signup', date: new Date(season.signupStartDate) },
    { label: 'Priority Signup Deadline', type: 'signup', date: lastMinuteOf(season.signupPrioEndDate) },
  ];
}

/** The dates failed to load, but the Worker may still say whether signups are enabled. */
class SeasonLoadError extends Error {
  constructor(status: number, readonly signupsEnabled: boolean | null) {
    super(`Could not load the season dates (${status})`);
  }
}

/**
 * League season dates from Nhost, fetched once and shared until refresh(). A failed
 * request is made again for the next seasons$ subscriber. Pages leave dates
 * out while they load or if they fail, rather than show dates from the code.
 */
@Injectable({ providedIn: 'root' })
export class LeagueSeasonService {
  /** The shared request; null once it fails. */
  private loading: Promise<LeagueSeasons> | null = null;
  /** The latest dates; completes after one value. */
  readonly seasons$: Observable<LeagueSeasons> = defer(() => this.loading ?? this.start());

  /** Requests made, and the one now shown, so an older, slower answer is dropped. */
  private requests = 0;
  private shown = 0;
  private readonly state = signal<LeagueSeasons | null>(null);
  /** From the latest answer, failed ones included. Null while no answer has said. */
  private readonly signupsEnabled = signal<boolean | null>(null);
  /** Null until loaded, and if loading fails. */
  readonly seasons = this.state.asReadonly();
  /**
   * Whether to show links to sign up or to change a signup. Only hidden once the API says
   * signups are disabled, so a slow request, or one
   * that never reached the Worker, doesn't hide them on prod.
   */
  readonly showSignupLinks = computed(() => this.signupsEnabled() !== false);
  readonly scheduled = computed(() => scheduledSeason(this.seasons()));

  constructor() {
    void this.start();
  }

  /** Fetches again past the browser's cache, e.g. after an admin saves a season. Keeps the old dates if it fails. */
  async refresh(): Promise<void> {
    const previous = this.loading;
    const request = this.load('reload');
    this.share(previous ? request.catch(() => previous) : request);
    await this.show(request);
  }

  private start(): Promise<LeagueSeasons> {
    const request = this.load();
    this.share(request);
    void this.show(request);
    return request;
  }

  /** Gives subscribers this request, until it fails. */
  private share(request: Promise<LeagueSeasons>): void {
    this.loading = request;
    request.catch(() => {
      // A newer request may have replaced it.
      if (this.loading === request) this.loading = null;
    });
  }

  private async show(request: Promise<LeagueSeasons>): Promise<void> {
    const order = ++this.requests;
    try {
      const seasons = await request;
      if (order < this.shown) return;
      this.shown = order;
      this.state.set(seasons);
      this.signupsEnabled.set(seasons.signupsEnabled);
    } catch (err) {
      if (err instanceof SeasonLoadError && err.signupsEnabled !== null && order >= this.shown) {
        this.signupsEnabled.set(err.signupsEnabled);
      }
      console.warn('Season dates failed to load', err);
    }
  }

  private async load(cache: RequestCache = 'default'): Promise<LeagueSeasons> {
    const res = await fetch(LEAGUE_SEASON_API, { cache });
    if (!res.ok) {
      // Not JSON when the error didn't come from the Worker's route.
      const body = (await res.json().catch(() => null)) as { signupsEnabled?: unknown } | null;
      throw new SeasonLoadError(res.status, typeof body?.signupsEnabled === 'boolean' ? body.signupsEnabled : null);
    }
    return (await res.json()) as LeagueSeasons;
  }
}
