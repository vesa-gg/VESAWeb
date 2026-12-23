import { Injectable, computed, signal } from '@angular/core';
import { Observable, defer } from 'rxjs';
import { CURRENT_SEASON, ScheduleEntry } from '../config/season';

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
 * The season taking signups, if any. `next` counts once its start passes, since
 * the page may have loaded before then.
 */
export function openSeason(seasons: LeagueSeasons, now = new Date()): LeagueSeasonDates | null {
  const { current, next } = seasons;
  const latest = next && now >= new Date(next.signupStartDate) ? next : current;
  return latest && now <= new Date(latest.signupEndDate) ? latest : null;
}

/** "SIGNUPS OPEN" while they are, else the days until the next season's open; '' when neither. */
export function signupCountdown(seasons: LeagueSeasons, now = new Date()): string {
  if (openSeason(seasons, now)) return 'SIGNUPS OPEN';
  if (!seasons.next) return '';
  const days = Math.ceil((new Date(seasons.next.signupStartDate).getTime() - now.getTime()) / 86_400_000);
  return days > 0 ? `T-${days} DAYS` : '';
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

/**
 * League season dates from Nhost, fetched once and shared until refresh(). Pages leave dates
 * out while they load or if they fail, rather than show dates from the code.
 */
@Injectable({ providedIn: 'root' })
export class LeagueSeasonService {
  private loading = this.load();
  /** The latest dates; completes after one value. */
  readonly seasons$: Observable<LeagueSeasons> = defer(() => this.loading);

  /** Requests made, and the one now shown, so an older, slower answer is dropped. */
  private requests = 0;
  private shown = 0;
  private readonly state = signal<LeagueSeasons | null>(null);
  /** Null until loaded, and if loading fails. */
  readonly seasons = this.state.asReadonly();
  readonly scheduled = computed(() => scheduledSeason(this.seasons()));

  constructor() {
    void this.show(this.loading);
  }

  /** Fetches again past the browser's cache, e.g. after an admin saves a season. Keeps the old dates if it fails. */
  async refresh(): Promise<void> {
    const previous = this.loading;
    const request = this.load('reload');
    this.loading = request.catch(() => previous);
    // Handled here too, so a failure with no subscriber isn't an unhandled rejection.
    this.loading.catch(() => {});
    await this.show(request);
  }

  private async show(request: Promise<LeagueSeasons>): Promise<void> {
    const order = ++this.requests;
    try {
      const seasons = await request;
      if (order < this.shown) return;
      this.shown = order;
      this.state.set(seasons);
    } catch (err) {
      console.warn('Season dates failed to load', err);
    }
  }

  private async load(cache: RequestCache = 'default'): Promise<LeagueSeasons> {
    const res = await fetch(LEAGUE_SEASON_API, { cache });
    if (!res.ok) throw new Error(`Could not load the season dates (${res.status})`);
    return (await res.json()) as LeagueSeasons;
  }
}
