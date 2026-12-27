/**
 * Pure helpers for the league admin season form (new and edit). The Worker and core
 * (LeagueSeasonService) validate again; these only give instant feedback.
 */
import { etDay, etLocal, etLocalIso, etMidnightIso } from './eastern-time';
import {
  scheduleChanged,
  scheduleToForm,
  toMatchDayRequests,
  validateSchedule,
  validateSpan,
  type MatchDay,
  type MatchDayForm,
  type MatchDayRequest,
} from './season-schedule';

/** A season row as GET /api/admin/league/seasons returns it (core LeagueSeasonRecord). */
export interface SeasonRecord {
  id: string;
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  endDate: string;
  rules: SeasonRules;
  /** The match days, in the order they're played. */
  schedule: MatchDay[];
  /** The Signups spreadsheet. */
  signupSheet: { spreadsheetId: string };
  /** The Sub Input Log spreadsheet (subSheet and rosterChangeSheet share it). */
  subSheet: { spreadsheetId: string };
  /** The Rosters spreadsheet. */
  rosterSheet: { spreadsheetId: string };
  applicationFormId: string | null;
}

/** Limits that can change from season to season (core LeagueSeasonRules). */
export interface SeasonRules {
  rosterChangeLimit: number;
  /** Time of day, Eastern, as "HH:MM". */
  reviewCutoff: string;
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
 * midnight ET, except the end, which has a time; spreadsheets are pasted Google Sheets links.
 */
export interface SeasonForm extends Record<SpreadsheetField, string> {
  name: string;
  signupStartDate: string;
  signupPrioEndDate: string;
  signupEndDate: string;
  startDate: string;
  /** `yyyy-mm-ddThh:mm`, Eastern. */
  endDate: string;
  rosterChangeLimit: string;
  reviewCutoff: string;
  schedule: MatchDayForm[];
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
  endDate: string;
  rules: SeasonRules;
  schedule: MatchDayRequest[];
  spreadsheets: Record<SpreadsheetField, string>;
  /** Null for no application form. */
  applicationFormId: string | null;
}

/**
 * What PATCH /api/admin/league/seasons takes: the season to edit, by its
 * current name, and only the fields the admin changed. A field left out keeps
 * its current value, so another admin's edits to other fields survive.
 */
export interface SeasonUpdateRequest extends Partial<Omit<SeasonRequest, 'spreadsheets' | 'rules' | 'schedule'>> {
  season: string;
  rules?: Partial<SeasonRules>;
  /** Every match day as it should be, and the schedule as loaded, so core can refuse to undo someone else's change. */
  schedule?: { matchDays: MatchDayRequest[]; loaded: MatchDay[] };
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

/** The end date's instant; one left as stored keeps its exact time. Null if it isn't a date and time. */
export function formEndIso(form: SeasonForm, editing?: SeasonRecord | null): string | null {
  if (editing && form.endDate === etLocal(editing.endDate)) return editing.endDate;
  return etLocalIso(form.endDate);
}

/** Whether a stored season has started: its start date and first match day are then fixed. */
export function hasStarted(season: SeasonRecord | null | undefined, now = Date.now()): boolean {
  return !!season && Date.parse(season.startDate) <= now;
}

/**
 * Problems with the form, in the order core checks them: name, dates
 * present and ordered, match days and rule settings, links and form ID well formed, name unused, signup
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

  const endIso = formEndIso(form, editing);
  if (!endIso) problems.push('Season ends needs a date and time.');
  else if (close !== undefined && Date.parse(endIso) < close) problems.push("The season can't end before signups close.");

  const scheduleProblems = validateSchedule(form.schedule);
  problems.push(...scheduleProblems);
  if (!scheduleProblems.length && endIso && start !== undefined) {
    const startIso = new Date(start).toISOString();
    problems.push(...validateSpan(form.schedule, { iso: startIso, hasStarted: hasStarted(editing) }, endIso));
  }

  if (!/^\d+$/.test(form.rosterChangeLimit.trim())) {
    problems.push('The roster change limit must be a whole number, 0 or more.');
  }
  if (!form.reviewCutoff) problems.push('The review cutoff needs a time.');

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
  request.endDate = etLocalIso(form.endDate)!;
  request.rules = { rosterChangeLimit: Number(form.rosterChangeLimit), reviewCutoff: form.reviewCutoff };
  request.schedule = toMatchDayRequests(form.schedule);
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
  endDate: 'season end',
  schedule: 'match days',
  rosterChangeLimit: 'roster change limit',
  reviewCutoff: 'review cutoff',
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
  if (form.endDate !== etLocal(season.endDate)) request.endDate = full.endDate;
  if (full.rules.rosterChangeLimit !== season.rules.rosterChangeLimit) {
    (request.rules ??= {}).rosterChangeLimit = full.rules.rosterChangeLimit;
  }
  if (full.rules.reviewCutoff !== season.rules.reviewCutoff) {
    (request.rules ??= {}).reviewCutoff = full.rules.reviewCutoff;
  }
  if (scheduleChanged(form.schedule, season.schedule)) {
    request.schedule = { matchDays: toMatchDayRequests(form.schedule, season.schedule), loaded: season.schedule };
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
    endDate: etLocal(season.endDate),
    rosterChangeLimit: String(season.rules.rosterChangeLimit),
    reviewCutoff: season.rules.reviewCutoff,
    schedule: scheduleToForm(season.schedule),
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
