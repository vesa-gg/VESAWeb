/**
 * Dates from scrim filenames (`scrims_YYYY_MM_DD_id_N.json`).
 *
 * Filenames are stamped with the UTC upload date, which is the calendar day
 * AFTER the evening-ET session they cover (an 8pm ET session crosses into the
 * next UTC day), so the day played is one earlier.
 *
 * Some filenames carry a mistyped year (e.g. `scrims_2027_07_27_id_21455`
 * for a session played 2026-07-26). A scrim can't be uploaded in the future,
 * so an upload date after `now` is moved back a year at a time until it isn't.
 */

const FILE_DATE = /scrims?_(\d{4})_(\d{2})_(\d{2})/;

/** The upload date as a UTC midnight, with a future year corrected, or null if the name has no date. */
export function scrimUploadDate(file: string, now: Date = new Date()): Date | null {
  const match = file.match(FILE_DATE);
  if (!match) return null;
  let year = +match[1];
  const month = +match[2] - 1;
  const day = +match[3];
  const at = (y: number) => new Date(Date.UTC(y, month, day));
  while (at(year).getTime() > now.getTime() && year > 2000) {
    year--;
  }
  return at(year);
}

/** `YYYY_MM_DD` upload date for sorting, or '' if the name has no date. */
export function scrimUploadSortKey(file: string, now: Date = new Date()): string {
  const date = scrimUploadDate(file, now);
  return date ? isoDay(date).replace(/-/g, '_') : '';
}

/** `YYYY-MM-DD` the session was played, or null if the name has no date. */
export function scrimPlayedDate(file: string, now: Date = new Date()): string | null {
  const date = scrimUploadDate(file, now);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() - 1);
  return isoDay(date);
}

function isoDay(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
