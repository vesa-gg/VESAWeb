import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import {
  DAY_TYPE_LABELS,
  DIVISIONS,
  MATCH_DAY_TYPES,
  addMatchDay,
  divisionLabel,
  firstTime,
  lastTime,
  matchDayName,
  shiftMatchDay,
  type Division,
  type MatchDayForm,
  type MatchDayType,
} from '../../admin/season-schedule';
import { FieldValueDirective } from './field-value.directive';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';

/**
 * A season's match days in the season form: add and remove days of any type,
 * and set when each division's games start (one time for a placement day,
 * when they all play together). Only edits the form; nothing saves here.
 */
@Component({
  selector: 'app-season-schedule-editor',
  imports: [FieldValueDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend>Match days</legend>
      <ol>
        @for (day of days(); track $index; let i = $index) {
          <li>
            <div class="day-head">
              @if (day.type === 'placement') {
                <strong>{{ names()[i] }}</strong>
                <input type="datetime-local" [attr.aria-label]="names()[i] + ' start, every division'"
                  [appFieldValue]="day.times.Division1" (input)="setAll(i, $event)" />
              } @else {
                <button type="button" class="toggle" [attr.aria-expanded]="open() === i" (click)="toggle(i)">
                  <strong>{{ names()[i] }}</strong>
                  <span class="muted">{{ summary(day) }}</span>
                  <span class="hint">{{ open() === i ? 'Hide times' : 'Edit times' }}</span>
                </button>
              }
              <span class="day-actions">
                <button type="button" class="mini-btn" [attr.aria-label]="'Move ' + names()[i] + ' a week earlier'"
                  (click)="shift(i, -7)">− 1 week</button>
                <button type="button" class="mini-btn" [attr.aria-label]="'Move ' + names()[i] + ' a week later'"
                  (click)="shift(i, 7)">+ 1 week</button>
                @if (started() && i === 0) {
                  <span class="muted">Can only be postponed</span>
                } @else {
                  <button type="button" class="mini-btn danger" [attr.aria-label]="'Remove ' + names()[i]"
                    (click)="askRemove(i)">Remove</button>
                }
              </span>
            </div>

            @if (removing() === i) {
              <div class="warning" role="alert">
                <p>
                  Remove {{ names()[i] }}? It goes away for every division, and any sub requests for it no longer apply.
                  Later days of its type are renumbered.
                  @if (i === 0) {
                    It's the first match day, so also change the season start to the new first match day before you save.
                  }
                </p>
                <button type="button" class="mini-btn danger" (click)="remove(i)">Remove {{ names()[i] }}</button>
                <button type="button" class="mini-btn" (click)="removing.set(null)">Keep it</button>
              </div>
            }

            @if (open() === i && day.type !== 'placement') {
              <div class="times">
                @for (division of divisions; track division) {
                  <div class="field">
                    <label [for]="'day-' + i + '-' + division">{{ label(division) }}</label>
                    <input [id]="'day-' + i + '-' + division" type="datetime-local" [appFieldValue]="day.times[division]"
                      (input)="setOne(i, division, $event)" />
                  </div>
                }
              </div>
            }
          </li>
        }
      </ol>
      <div class="add">
        @for (type of types; track type) {
          <button type="button" class="mini-btn" (click)="add(type)">Add {{ typeLabels[type] }}</button>
        }
      </div>
    </fieldset>
  `,
  styles: [
    ADMIN_SHARED_STYLES,
    `
      :host { display: block; margin-top: 16px; }
      fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
      legend {
        padding: 0 0 6px;
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        color: var(--vesa-faint);
      }
      ol { list-style: none; margin: 0; padding: 0; border: 1px solid var(--vesa-line-strong); border-radius: 4px; }
      li { padding: 8px 12px; border-top: 1px solid var(--vesa-line); font-size: 13px; }
      li:first-child { border-top: 0; }
      .day-head { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
      .day-head strong { min-width: 130px; text-align: left; color: var(--vesa-text); }
      .day-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-left: auto; }
      .muted { color: var(--vesa-dim); }
      .toggle {
        display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center;
        padding: 4px 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer;
      }
      .toggle:focus-visible { outline: 1px solid var(--vesa-blue); outline-offset: 2px; }
      .toggle .hint { color: var(--vesa-blue); }
      input {
        color-scheme: dark;
        background: var(--vesa-void);
        border: 1px solid var(--vesa-line-strong);
        border-radius: 4px;
        color: var(--vesa-text);
        font: inherit;
        padding: 6px 10px;
      }
      .times { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; padding: 10px 0 6px; }
      .warning { margin: 10px 0 4px; padding: 10px 12px; border: 1px solid var(--vesa-red); border-radius: 4px; }
      .warning p { margin: 0 0 10px; color: var(--vesa-text); }
      .warning .mini-btn + .mini-btn { margin-left: 8px; }
      .add { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    `,
  ],
})
export class SeasonScheduleEditorComponent {
  readonly days = input.required<MatchDayForm[]>();
  /** The season being edited; null for a new one. */
  readonly seasonId = input<string | null>(null);
  /** The season has started, so its first match day has to stay. */
  readonly started = input(false);
  readonly daysChange = output<MatchDayForm[]>();

  readonly types = MATCH_DAY_TYPES;
  readonly typeLabels = DAY_TYPE_LABELS;
  readonly divisions = DIVISIONS;
  readonly label = divisionLabel;

  /** The day whose division times are shown. Closes when another season is edited. */
  readonly open = this.perSeason();
  /** The day waiting for its removal to be confirmed. */
  readonly removing = this.perSeason();
  readonly names = computed(() => this.days().map((_, i) => matchDayName(this.days(), i)));

  toggle(index: number): void {
    this.open.update((open) => (open === index ? null : index));
  }

  setAll(index: number, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.replace(index, (day) => ({
      ...day,
      times: Object.fromEntries(DIVISIONS.map((d) => [d, value])) as MatchDayForm['times'],
    }));
  }

  setOne(index: number, division: Division, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.replace(index, (day) => ({ ...day, times: { ...day.times, [division]: value } }));
  }

  shift(index: number, days: number): void {
    this.replace(index, (day) => shiftMatchDay(day, days));
  }

  add(type: MatchDayType): void {
    this.closePanels();
    this.daysChange.emit(addMatchDay(this.days(), type));
  }

  /** A day that isn't saved yet has nothing to lose, so it goes without a warning. */
  askRemove(index: number): void {
    if (this.days()[index].id) this.removing.set(index);
    else this.remove(index);
  }

  remove(index: number): void {
    this.closePanels();
    this.daysChange.emit(this.days().filter((_, i) => i !== index));
  }

  /** "Mon Jan 18 to Thu Jan 21, 8:00 PM", leaving out what's the same. */
  summary(day: MatchDayForm): string {
    const first = firstTime(day);
    const last = lastTime(day);
    if (!first) return 'No times yet';
    // A mistyped year, like 20266, can't be formatted.
    if (DIVISIONS.some((d) => day.times[d] && isNaN(asUtc(day.times[d]).getTime()))) return 'Check the dates';
    const date = (local: string) => format(local, { weekday: 'short', month: 'short', day: 'numeric' });
    const time = (local: string) => format(local, { hour: 'numeric', minute: '2-digit' });
    const nights = first.slice(0, 10) === last.slice(0, 10) ? date(first) : `${date(first)} to ${date(last)}`;
    const sameTime = DIVISIONS.every((d) => day.times[d].slice(11) === first.slice(11));
    return `${nights}, ${sameTime ? time(first) : 'times vary'}`;
  }

  private perSeason() {
    return linkedSignal<string | null, number | null>({ source: this.seasonId, computation: () => null });
  }

  /** The panels are kept by position, so they close when positions change. */
  private closePanels(): void {
    this.open.set(null);
    this.removing.set(null);
  }

  private replace(index: number, change: (day: MatchDayForm) => MatchDayForm): void {
    this.daysChange.emit(this.days().map((day, i) => (i === index ? change(day) : day)));
  }
}

/** Formats an Eastern `yyyy-mm-ddThh:mm` as it reads, without converting time zones. */
function format(local: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(asUtc(local));
}

function asUtc(local: string): Date {
  return new Date(`${local}:00Z`);
}
