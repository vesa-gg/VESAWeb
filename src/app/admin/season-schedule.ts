/**
 * Pure helpers for the match days in the season form. Core (LeagueSeasonService)
 * validates again; these only give instant feedback.
 */
import { addDays, etDay, etLocal, etLocalIso } from './eastern-time';

/** In the order they're played (core MATCH_DAY_TYPES). */
export const MATCH_DAY_TYPES = ['placement', 'regular', 'match_point'] as const;
export type MatchDayType = (typeof MATCH_DAY_TYPES)[number];

export const DIVISIONS = [
  'Division1',
  'Division2',
  'Division3',
  'Division4',
  'Division5',
  'Division6',
  'Division7',
  'Division8',
] as const;
export type Division = (typeof DIVISIONS)[number];

/** A stored match day (core LeagueMatchDay). */
export interface MatchDay {
  id: string;
  type: MatchDayType;
  number: number;
  startTimes: Record<Division, string>;
}

/** A match day in the form: start times are `yyyy-mm-ddThh:mm`, Eastern. */
export interface MatchDayForm {
  /** Left out for a day that isn't saved yet. */
  id?: string;
  type: MatchDayType;
  times: Record<Division, string>;
}

/** A match day as the Worker takes it: start times are ISO instants. */
export interface MatchDayRequest {
  id?: string;
  type: MatchDayType;
  startTimes: Record<Division, string>;
}

export const DAY_TYPE_LABELS: Record<MatchDayType, string> = {
  placement: 'placement day',
  regular: 'regular week',
  match_point: 'Match Point day',
};

const USUAL_TIME = 'T20:00';
/** Days after a week's first night that each division plays: Monday, Wednesday, Thursday. */
const USUAL_NIGHT: Record<Division, number> = {
  Division1: 3,
  Division2: 2,
  Division3: 0,
  Division4: 2,
  Division5: 0,
  Division6: 3,
  Division7: 2,
  Division8: 0,
};
/** The usual season: 4 placement days, 6 regular weeks and Match Point, in days after it starts. */
const USUAL_DAYS: [MatchDayType, number][] = [
  ...[0, 2, 7, 9].map((d): [MatchDayType, number] => ['placement', d]),
  ...[14, 21, 28, 35, 42, 49].map((d): [MatchDayType, number] => ['regular', d]),
  ['match_point', 56],
];

/** How long after the last games start a season stays open, at least (core checks the same). */
export const END_AFTER_LAST_GAMES_HOURS = 12;

function mapDivisions<T>(value: (division: Division) => T): Record<Division, T> {
  return Object.fromEntries(DIVISIONS.map((d) => [d, value(d)])) as Record<Division, T>;
}

/** A match day whose first night is `day` (`yyyy-mm-dd`; blank leaves the times to fill in). */
function usualDay(type: MatchDayType, day: string): MatchDayForm {
  return {
    type,
    times: mapDivisions((d) => (day ? addDays(day, type === 'placement' ? 0 : USUAL_NIGHT[d]) + USUAL_TIME : '')),
  };
}

/** The usual schedule for a season that starts on `startDay`, a Monday. */
export function usualSchedule(startDay: string): MatchDayForm[] {
  return USUAL_DAYS.map(([type, days]) => usualDay(type, startDay && addDays(startDay, days)));
}

/** Adds a day after the last of its type, a week after the day before it. */
export function addMatchDay(days: MatchDayForm[], type: MatchDayType): MatchDayForm[] {
  const order = MATCH_DAY_TYPES.indexOf(type);
  const at = days.filter((d) => MATCH_DAY_TYPES.indexOf(d.type) <= order).length;
  const previous = days[at - 1];
  const next: MatchDayForm =
    previous?.type === type
      ? { type, times: mapDivisions((d) => addDays(previous.times[d], 7)) }
      : usualDay(type, previous ? addDays(firstTime(previous).slice(0, 10), 7) : '');
  return [...days.slice(0, at), next, ...days.slice(at)];
}

/** Moves every division's games on one day by whole days. */
export function shiftMatchDay(day: MatchDayForm, by: number): MatchDayForm {
  return { ...day, times: mapDivisions((d) => addDays(day.times[d], by)) };
}

/** "Placement Day 1", "Week 1", "Match Point" (numbered only if there are several). */
export function matchDayName(days: { type: MatchDayType }[], index: number): string {
  const { type } = days[index];
  const number = days.slice(0, index + 1).filter((d) => d.type === type).length;
  if (type === 'placement') return `Placement Day ${number}`;
  if (type === 'regular') return `Week ${number}`;
  return days.filter((d) => d.type === type).length > 1 ? `Match Point ${number}` : 'Match Point';
}

/** The earliest start, or '' if none is filled in. `yyyy-mm-ddThh:mm` sorts as text. */
export function firstTime(day: MatchDayForm): string {
  return DIVISIONS.map((d) => day.times[d]).filter(Boolean).sort()[0] ?? '';
}

export function lastTime(day: MatchDayForm): string {
  return DIVISIONS.map((d) => day.times[d]).filter(Boolean).sort().at(-1) ?? '';
}

/** The earliest end date the schedule allows, as `yyyy-mm-ddThh:mm`; '' while it has gaps. */
export function earliestEnd(days: MatchDayForm[]): string {
  const last = days.at(-1);
  const iso = last && etLocalIso(lastTime(last));
  return iso ? etLocal(new Date(Date.parse(iso) + END_AFTER_LAST_GAMES_HOURS * 3600000).toISOString()) : '';
}

/** Problems with the match days themselves, in the order core checks them. */
export function validateSchedule(days: MatchDayForm[]): string[] {
  const problems: string[] = [];
  days.forEach((day, i) => {
    const name = matchDayName(days, i);
    const missing = DIVISIONS.filter((d) => !etLocalIso(day.times[d]));
    if (missing.length) {
      problems.push(
        day.type === 'placement'
          ? `${name} needs a start time.`
          : `${name} needs a start time for ${missing.map(divisionLabel).join(', ')}.`,
      );
    } else if (day.type === 'placement' && firstTime(day) !== lastTime(day)) {
      problems.push(`${name} must start at the same time for every division.`);
    }
  });
  if (!days.some((d) => d.type === 'regular')) problems.push('The schedule needs at least one regular week.');
  if (problems.length) return problems;
  days.slice(1).forEach((day, i) => {
    const late = DIVISIONS.find((d) => day.times[d] <= days[i].times[d]);
    if (late) {
      problems.push(`${matchDayName(days, i + 1)} must start after ${matchDayName(days, i)} (${divisionLabel(late)}).`);
    }
  });
  return problems;
}

/** Problems with the season's start and end against its (valid) schedule. */
export function validateSpan(
  days: MatchDayForm[],
  start: { iso: string; hasStarted: boolean },
  endIso: string,
): string[] {
  const problems: string[] = [];
  const name = matchDayName(days, 0);
  const firstGames = firstTime(days[0]);
  const firstDay = firstGames.slice(0, 10);
  const startDay = etDay(start.iso);
  if (firstDay < startDay) {
    problems.push(`${name} (${firstDay}) can't be before the season starts (${startDay}).`);
  } else if (!start.hasStarted && firstDay !== startDay) {
    problems.push(`The season start (${startDay}) must be the day of ${name} (${firstDay}).`);
  } else if (Date.parse(start.iso) > Date.parse(etLocalIso(firstGames)!)) {
    problems.push(`The season can't start later than ${name}'s first games.`);
  }
  const lastGames = Date.parse(etLocalIso(lastTime(days.at(-1)!))!);
  if (Date.parse(endIso) < lastGames + END_AFTER_LAST_GAMES_HOURS * 3600000) {
    problems.push(
      `The season must end at least ${END_AFTER_LAST_GAMES_HOURS} hours after ${matchDayName(days, days.length - 1)}'s last games start.`,
    );
  }
  return problems;
}

/** Stored match days as the form shows them. */
export function scheduleToForm(schedule: MatchDay[]): MatchDayForm[] {
  return schedule.map(({ id, type, startTimes }) => ({ id, type, times: mapDivisions((d) => etLocal(startTimes[d])) }));
}

/** The form's match days as the Worker takes them; a time left as stored keeps its exact instant. */
export function toMatchDayRequests(days: MatchDayForm[], stored: MatchDay[] = []): MatchDayRequest[] {
  return days.map(({ id, type, times }) => {
    const current = id && stored.find((s) => s.id === id);
    return {
      ...(id ? { id } : {}),
      type,
      startTimes: mapDivisions((d) =>
        current && etLocal(current.startTimes[d]) === times[d] ? current.startTimes[d] : etLocalIso(times[d])!,
      ),
    };
  });
}

/** Whether the form's match days differ from the stored ones. */
export function scheduleChanged(days: MatchDayForm[], stored: MatchDay[]): boolean {
  const before = scheduleToForm(stored);
  return (
    days.length !== before.length ||
    days.some((day, i) => day.id !== before[i].id || DIVISIONS.some((d) => day.times[d] !== before[i].times[d]))
  );
}

export function divisionLabel(division: Division): string {
  return division.replace('Division', 'Division ');
}
