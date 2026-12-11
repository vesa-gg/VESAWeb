/**
 * Pure helpers for the league admin "New season" form. The Worker and core
 * (LeagueSeasonService) validate again; these only give instant feedback.
 */

/** A season row as GET /api/admin/league/seasons returns it (core LeagueSeasonRecord). */
export interface SeasonRecord {
  id: string;
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
}

/** The form's values: dates are `yyyy-mm-dd` from `<input type="date">`, meaning midnight ET. */
export interface SeasonForm {
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
}

/** What POST /api/admin/league/seasons takes: the same fields as ISO instants. */
export type SeasonRequest = SeasonForm;

export const DATE_FIELDS = ['signupStartDate', 'signupPrioEndDate', 'signupEndDate', 'startDate'] as const;
export type DateField = (typeof DATE_FIELDS)[number];

export const DATE_LABELS: Record<DateField, string> = {
  signupStartDate: 'Signups open',
  signupPrioEndDate: 'Prio signups end',
  signupEndDate: 'Signups close',
  startDate: 'Season starts',
};

const ET = 'America/New_York';
const ET_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** Minutes ET is ahead of UTC at `instant` (-300 in winter, -240 in summer). */
function etOffsetMinutes(instant: number): number {
  const parts = Object.fromEntries(ET_PARTS.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const wall = Date.UTC(+parts['year'], +parts['month'] - 1, +parts['day'], +parts['hour'], +parts['minute']);
  return Math.round((wall - instant) / 60000);
}

/** `yyyy-mm-dd` → that day's midnight in New York, as an ISO instant; null if not a date. */
export function etMidnightIso(day: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const utcMidnight = Date.UTC(+match[1], +match[2] - 1, +match[3]);
  if (isNaN(utcMidnight) || new Date(utcMidnight).getUTCDate() !== +match[3]) return null;
  // Twice, in case the first guess lands on the other side of a DST change.
  let instant = utcMidnight - etOffsetMinutes(utcMidnight) * 60000;
  instant = utcMidnight - etOffsetMinutes(instant) * 60000;
  return new Date(instant).toISOString();
}

/** An ISO instant → its `yyyy-mm-dd` day in New York. */
export function etDay(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ET }).format(new Date(iso));
}

/** "S16" after seasons up to "S15"; empty when no name has a number. */
export function suggestNextName(seasons: SeasonRecord[]): string {
  const numbers = seasons.map((s) => /^S(\d+)$/i.exec(s.name.trim())?.[1]).filter((n): n is string => !!n);
  return numbers.length ? `S${Math.max(...numbers.map(Number)) + 1}` : '';
}

/**
 * Problems with the form, in the order core checks them: name, dates
 * present and ordered, name unused, signup window clear of other seasons.
 * Empty when it's ready to submit.
 */
export function validateSeasonForm(form: SeasonForm, seasons: SeasonRecord[]): string[] {
  const problems: string[] = [];
  const name = form.name.trim();
  if (!name) problems.push('Give the season a name, like S16.');

  const at: Partial<Record<DateField, number>> = {};
  for (const field of DATE_FIELDS) {
    const iso = etMidnightIso(form[field]);
    if (iso) at[field] = Date.parse(iso);
    else problems.push(`${DATE_LABELS[field]} needs a date.`);
  }
  const { signupStartDate: open, signupPrioEndDate: prio, signupEndDate: close, startDate: start } = at;
  if (open !== undefined && prio !== undefined && prio < open) {
    problems.push("Prio signups can't end before signups open.");
  }
  if (prio !== undefined && close !== undefined && close < prio) {
    problems.push("Signups can't close before prio signups end.");
  }
  if (open !== undefined && start !== undefined && start <= open) {
    problems.push('The season must start after signups open.');
  }

  const duplicate = name && seasons.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
  if (duplicate) problems.push(`A season named ${duplicate.name} already exists.`);

  if (open !== undefined && close !== undefined) {
    const overlapping = seasons.find(
      (s) => open <= Date.parse(s.signupEndDate) && Date.parse(s.signupStartDate) <= close,
    );
    if (overlapping) {
      problems.push(
        `Signups would overlap ${overlapping.name} (${etDay(overlapping.signupStartDate)} to ${etDay(overlapping.signupEndDate)}).`,
      );
    }
  }
  return problems;
}

/** The form as the Worker takes it; call only once validateSeasonForm is empty. */
export function toSeasonRequest(form: SeasonForm): SeasonRequest {
  const request = { name: form.name.trim() } as SeasonRequest;
  for (const field of DATE_FIELDS) request[field] = etMidnightIso(form[field])!;
  return request;
}
