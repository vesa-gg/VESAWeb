/** Dates and times as admins type them: always Eastern, whatever the browser's time zone. */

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

function etParts(instant: number): Record<string, string> {
  return Object.fromEntries(ET_PARTS.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
}

/** Minutes ET is ahead of UTC at `instant` (-300 in winter, -240 in summer). */
function etOffsetMinutes(instant: number): number {
  const parts = etParts(instant);
  const wall = Date.UTC(+parts['year'], +parts['month'] - 1, +parts['day'], +parts['hour'], +parts['minute']);
  return Math.round((wall - Math.floor(instant / 60000) * 60000) / 60000);
}

/** `yyyy-mm-ddThh:mm` in New York, as an ISO instant; null if not a date and time. */
export function etLocalIso(local: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(local);
  if (!match) return null;
  const utc = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
  if (isNaN(utc) || new Date(utc).getUTCDate() !== +match[3]) return null;
  // Twice, in case the first guess lands on the other side of a DST change.
  let instant = utc - etOffsetMinutes(utc) * 60000;
  instant = utc - etOffsetMinutes(instant) * 60000;
  return new Date(instant).toISOString();
}

/** `yyyy-mm-dd` → that day's midnight in New York, as an ISO instant; null if not a date. */
export function etMidnightIso(day: string): string | null {
  return etLocalIso(`${day}T00:00`);
}

/** An ISO instant → its `yyyy-mm-dd` day in New York. */
export function etDay(iso: string): string {
  return etLocal(iso).slice(0, 10);
}

/** An ISO instant → `yyyy-mm-ddThh:mm` in New York, as `<input type="datetime-local">` takes it. */
export function etLocal(iso: string): string {
  const p = etParts(Date.parse(iso));
  return `${p['year']}-${p['month']}-${p['day']}T${p['hour']}:${p['minute']}`;
}

/** Moves a `yyyy-mm-dd` or `yyyy-mm-ddThh:mm` by whole days, keeping the time of day; blank stays blank. */
export function addDays(local: string, days: number): string {
  const date = new Date(`${local.slice(0, 10)}T00:00:00Z`);
  if (isNaN(date.getTime())) return local;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10) + local.slice(10);
}
