/**
 * Pure helpers for the league admin season form (new and edit). The Worker and core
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
  /** The Signups spreadsheet. */
  signupSheet: { spreadsheetId: string };
  /** The Sub Input Log spreadsheet (subSheet and rosterChangeSheet share it). */
  subSheet: { spreadsheetId: string };
  /** The Rosters spreadsheet. */
  rosterSheet: { spreadsheetId: string };
  applicationFormId: string | null;
}

/** The season spreadsheets an admin copies from the templates and links (core SeasonSpreadsheetKey). */
export const SPREADSHEET_FIELDS = ['signups', 'subLog', 'rosters'] as const;
export type SpreadsheetField = (typeof SPREADSHEET_FIELDS)[number];

export const SPREADSHEET_LABELS: Record<SpreadsheetField, string> = {
  signups: 'Signups sheet',
  subLog: 'Sub Input Log sheet',
  rosters: 'Rosters sheet',
};

/**
 * The form's values: dates are `yyyy-mm-dd` from `<input type="date">`, meaning
 * midnight ET; spreadsheets are pasted Google Sheets links.
 */
export interface SeasonForm extends Record<SpreadsheetField, string> {
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  /** The league application form's ID; blank for none. */
  applicationFormId: string;
}

/** What POST /api/admin/league/seasons takes: dates as ISO instants, links as pasted. */
export interface SeasonRequest {
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  spreadsheets: Record<SpreadsheetField, string>;
  /** Null for no application form. */
  applicationFormId: string | null;
}

/**
 * What PATCH /api/admin/league/seasons takes: the season to edit, by its
 * current name, and only the fields the admin changed. A field left out keeps
 * its current value, so another admin's edits to other fields survive.
 */
export interface SeasonUpdateRequest extends Partial<Omit<SeasonRequest, 'spreadsheets'>> {
  season: string;
  spreadsheets?: Partial<Record<SpreadsheetField, string>>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/**
 * The spreadsheet ID from a Google Sheets link (.../spreadsheets/d/<id>/...,
 * or /u/1/d/<id>) or a bare ID; null if it's neither. Matches core's
 * parseSpreadsheetId, which checks again.
 */
export function spreadsheetId(link: string): string | null {
  const value = link.trim();
  const fromLink = /\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/.exec(value)?.[1];
  if (fromLink) return fromLink;
  return /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : null;
}

/** "S16" after seasons up to "S15"; empty when no name has a number. */
export function suggestNextName(seasons: SeasonRecord[]): string {
  const numbers = seasons.map((s) => /^S(\d+)$/i.exec(s.name.trim())?.[1]).filter((n): n is string => !!n);
  return numbers.length ? `S${Math.max(...numbers.map(Number)) + 1}` : '';
}

/**
 * The instant a form date stands for: when editing, a day left as stored keeps
 * its stored time (as toSeasonUpdateRequest leaves it unchanged); otherwise
 * midnight ET. Null if it isn't a date.
 */
export function formDateIso(form: SeasonForm, field: DateField, editing?: SeasonRecord | null): string | null {
  if (editing && form[field] === etDay(editing[field])) return editing[field];
  return etMidnightIso(form[field]);
}

/**
 * Problems with the form, in the order core checks them: name, dates
 * present and ordered, links and form ID well formed, name unused, signup
 * window clear of other seasons. When editing, pass the season as `editing`
 * (so unchanged dates are checked at their stored times, as core sees them)
 * and leave it out of `seasons`. Empty when it's ready to submit.
 */
export function validateSeasonForm(
  form: SeasonForm,
  seasons: SeasonRecord[],
  editing?: SeasonRecord | null,
): string[] {
  const problems: string[] = [];
  const name = form.name.trim();
  if (!name) problems.push('Give the season a name, like S16.');

  const at: Partial<Record<DateField, number>> = {};
  for (const field of DATE_FIELDS) {
    const iso = formDateIso(form, field, editing);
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

  for (const field of SPREADSHEET_FIELDS) {
    if (!form[field].trim()) problems.push(`Paste the ${SPREADSHEET_LABELS[field]} link.`);
    else if (!spreadsheetId(form[field])) problems.push(`The ${SPREADSHEET_LABELS[field]} link isn't a Google Sheets link.`);
  }
  const ids = SPREADSHEET_FIELDS.map((field) => [field, spreadsheetId(form[field])] as const);
  ids.forEach(([field, id], i) => {
    const earlier = ids.slice(0, i).find(([, other]) => id && other === id);
    if (earlier) problems.push(`The ${SPREADSHEET_LABELS[earlier[0]]} and ${SPREADSHEET_LABELS[field]} links are the same spreadsheet.`);
  });

  const formId = form.applicationFormId.trim();
  if (formId && !UUID.test(formId)) problems.push("The application form ID isn't a valid ID.");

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
  const request = { name: form.name.trim(), spreadsheets: {} } as SeasonRequest;
  for (const field of DATE_FIELDS) request[field] = etMidnightIso(form[field])!;
  for (const field of SPREADSHEET_FIELDS) request.spreadsheets[field] = form[field].trim();
  request.applicationFormId = form.applicationFormId.trim() || null;
  return request;
}

/** Names for the fields core reports as changed (core SeasonField). */
const CHANGED_LABELS: Record<string, string> = {
  name: 'name',
  signupStartDate: 'signups open',
  signupPrioEndDate: 'prio signups end',
  signupEndDate: 'signups close',
  startDate: 'season start',
  signups: 'Signups sheet',
  subLog: 'Sub Input Log sheet',
  rosters: 'Rosters sheet',
  applicationForm: 'application form',
};

/** "season start, Rosters sheet" for core's list of changed fields. */
export function describeChanges(changed: string[]): string {
  return changed.map((field) => CHANGED_LABELS[field] ?? field).join(', ');
}

/**
 * The edit request for `season`: only the fields the form changed from it.
 * An unchanged date is left out, so a deadline at 23:59 doesn't snap to
 * midnight; a changed day means midnight ET, like a new season. Two admins
 * editing the same field is still last save wins.
 */
export function toSeasonUpdateRequest(form: SeasonForm, season: SeasonRecord): SeasonUpdateRequest {
  const full = toSeasonRequest(form);
  const request: SeasonUpdateRequest = { season: season.name };
  if (full.name !== season.name) request.name = full.name;
  for (const field of DATE_FIELDS) {
    if (form[field] !== etDay(season[field])) request[field] = full[field];
  }
  const stored: Record<SpreadsheetField, string> = {
    signups: season.signupSheet.spreadsheetId,
    subLog: season.subSheet.spreadsheetId,
    rosters: season.rosterSheet.spreadsheetId,
  };
  for (const field of SPREADSHEET_FIELDS) {
    if (spreadsheetId(form[field]) !== stored[field]) {
      (request.spreadsheets ??= {})[field] = full.spreadsheets[field];
    }
  }
  if ((full.applicationFormId?.toLowerCase() ?? null) !== (season.applicationFormId?.toLowerCase() ?? null)) {
    request.applicationFormId = full.applicationFormId;
  }
  return request;
}

/** Whether an edit request changes anything. */
export function hasSeasonChanges(request: SeasonUpdateRequest): boolean {
  return Object.keys(request).some((key) => key !== 'season');
}

/** A season as the form shows it, for editing. */
export function seasonToForm(season: SeasonRecord): SeasonForm {
  return {
    name: season.name,
    signupStartDate: etDay(season.signupStartDate),
    signupPrioEndDate: etDay(season.signupPrioEndDate),
    signupEndDate: etDay(season.signupEndDate),
    startDate: etDay(season.startDate),
    signups: sheetUrl(season.signupSheet.spreadsheetId),
    subLog: sheetUrl(season.subSheet.spreadsheetId),
    rosters: sheetUrl(season.rosterSheet.spreadsheetId),
    applicationFormId: season.applicationFormId ?? '',
  };
}

/** A spreadsheet ID as a link an admin can open. */
export function sheetUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
}
