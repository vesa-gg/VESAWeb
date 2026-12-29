import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { ChipComponent } from '../../components/ui';
import { AdminSessionService } from '../../admin/admin-session.service';
import {
  LeagueSeasonApiService,
  type CreatedSeason,
  type SeasonsLoad,
  type UpdatedSeason,
} from '../../admin/league-season-api.service';
import {
  DATE_FIELDS,
  DATE_LABELS,
  SPREADSHEET_FIELDS,
  SPREADSHEET_LABELS,
  describeChanges,
  hasSeasonChanges,
  hasStarted,
  seasonToForm,
  sheetUrl,
  suggestNextName,
  toSeasonRequest,
  toSeasonUpdateRequest,
  validateSeasonForm,
  type SeasonForm,
  type SeasonRecord,
} from '../../admin/season-form';
import { etDay } from '../../admin/eastern-time';
import { earliestEnd, usualSchedule, type MatchDayForm } from '../../admin/season-schedule';
import { LeagueSeasonService } from '../../services/league-season.service';
import { SeasonScheduleEditorComponent } from './season-schedule-editor.component';
import { FieldValueDirective } from './field-value.directive';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';

/** Preview only: the "All staff" sample account stands in for a season creator. */
const PREVIEW_SEASON_CREATORS = ['100000000000000004'];

const EMPTY_FORM: SeasonForm = {
  name: '',
  signupStartDate: '',
  signupPrioEndDate: '',
  signupEndDate: '',
  startDate: '',
  endDate: '',
  rosterChangeLimit: '2',
  reviewCutoff: '19:00',
  schedule: usualSchedule(''),
  signups: '',
  subLog: '',
  rosters: '',
  applicationFormId: '',
};

const NOT_SEASON_MANAGER = 'Only Head of League can create a season';

/**
 * League admin: seasons. Any `league_admin` sees them and can fill in the
 * form; only `manage_seasons` holders (Head of League and leadership) can
 * create or edit one. The admin copies the season spreadsheets from the templates and
 * pastes their links; core checks the service account can edit each one and
 * adds the season. See core's LeagueSeasonService.
 */
@Component({
  selector: 'app-admin-league-seasons',
  imports: [ChipComponent, FieldValueDirective, SeasonScheduleEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel-block">
      <div class="panel-head">
        <h3>{{ editing() ? 'Edit ' + editing()!.name : 'New season' }}</h3>
        @if (!liveOnly) {
          <span class="hint">{{ load()?.source === 'live' ? 'Live' : 'Preview · sample seasons' }}</span>
        }
      </div>
      <div class="panel-body">
        <p class="note">
          Copy the Signups, Sub Input Log and Rosters templates from League Ops › COPY THESE FOR NEW SEASON, share each copy
          with the service account as an editor, and paste their links here. The bot and website use the new sheets once
          signups open. Dates are midnight Eastern, and every time is Eastern.
        </p>
        @if (editing()) {
          <p class="note">
            Changing a spreadsheet only moves where the bot writes from now on; rows already in the old one stay there.
          </p>
        }

        @if (load(); as l) {
          @if (l.source === 'sample') {
            @if (liveOnly) {
              <div class="banner error" role="alert">Seasons failed to load: {{ l.reason }}.</div>
            } @else {
              <div class="banner warn" role="status">Showing sample seasons: {{ l.reason }}. Creating a season needs the live site.</div>
            }
          }
          @if (createDisabledReason(); as reason) {
            <div class="banner warn" role="status">{{ reason }}.</div>
          }
        } @else {
          <p class="note">Loading seasons…</p>
        }

        @if (updated(); as u) {
          <div class="banner ok" role="status">
            @if (u.changed.length) {
              <strong>{{ u.season.name }} saved.</strong> Changed: {{ describeChanges(u.changed) }}.
            } @else {
              <strong>Nothing changed on {{ u.season.name }}.</strong>
            }
          </div>
        }

        @if (created(); as c) {
          <div class="banner ok" role="status">
            <strong>{{ c.name }} is set up.</strong>
            <ul>
              @for (field of sheetFields; track field) {
                <li><a [href]="sheetUrl(c.spreadsheetIds[field])" target="_blank" rel="noopener noreferrer">{{ sheetLabels[field] }}</a></li>
              }
            </ul>
          </div>
        }

        <form class="season-form" novalidate (submit)="$event.preventDefault(); review()">
          <div class="form-row">
            <div class="field name">
              <label for="season-name">Season</label>
              <input id="season-name" type="text" autocomplete="off" [placeholder]="suggestedName() || 'S16'"
                [value]="form().name" (input)="set('name', $event)" />
            </div>
            @for (field of dateFields; track field) {
              <div class="field">
                <label [for]="'season-' + field">{{ labels[field] }}</label>
                <input [id]="'season-' + field" type="date" [appFieldValue]="form()[field]"
                  [disabled]="field === 'startDate' && started()" (input)="set(field, $event)" />
              </div>
            }
            <div class="field end">
              <label for="season-endDate">Season ends</label>
              <input id="season-endDate" type="datetime-local" [appFieldValue]="form().endDate" (input)="set('endDate', $event)" />
            </div>
          </div>
          <p class="note">
            @if (started()) { The season has started, so its start date can't change. }
            The season has to stay open for at least 12 hours after its last games start.
          </p>

          <app-season-schedule-editor [days]="form().schedule" [seasonId]="editing()?.id ?? null" [started]="started()"
            (daysChange)="setSchedule($event)" />
          @if (!editing()) {
            <p class="note">
              The match days follow the season start until you change one.
              @if (scheduleEdited()) {
                <button type="button" class="mini-btn" (click)="resetSchedule()">Go back to the usual schedule</button>
              }
            </p>
          }

          <div class="form-row sheets">
            <div class="field">
              <label for="season-rosterChangeLimit">Roster changes per team</label>
              <input id="season-rosterChangeLimit" type="number" min="0" step="1" [appFieldValue]="form().rosterChangeLimit"
                (input)="set('rosterChangeLimit', $event)" />
            </div>
            <div class="field">
              <label for="season-reviewCutoff">Review cutoff on match days</label>
              <input id="season-reviewCutoff" type="time" [appFieldValue]="form().reviewCutoff" (input)="set('reviewCutoff', $event)" />
            </div>
          </div>
          <div class="form-row sheets">
            @for (field of sheetFields; track field) {
              <div class="field">
                <label [for]="'season-' + field">{{ sheetLabels[field] }}</label>
                <input [id]="'season-' + field" type="text" inputmode="url" autocomplete="off"
                  placeholder="https://docs.google.com/spreadsheets/d/…" [value]="form()[field]" (input)="set(field, $event)" />
              </div>
            }
          </div>
          <div class="form-row sheets">
            <div class="field">
              <label for="season-applicationFormId">Application form ID (optional)</label>
              <input id="season-applicationFormId" type="text" autocomplete="off" placeholder="Blank for no application"
                [value]="form().applicationFormId" (input)="set('applicationFormId', $event)" />
            </div>
          </div>

          @if (touched() && problems().length) {
            <ul class="problems" role="alert">
              @for (p of problems(); track p) { <li>{{ p }}</li> }
            </ul>
          }
          @if (error(); as e) {
            <div class="banner error" role="alert">{{ e }}</div>
          }

          @if (confirming()) {
            <div class="confirm" role="group" [attr.aria-label]="editing() ? 'Confirm season changes' : 'Confirm new season'">
              @if (editing(); as e) {
                <p>
                  Save changes to <strong>{{ e.name }}</strong>? Any new spreadsheet is checked before anything is saved.
                </p>
              } @else {
                <p>
                  Create <strong>{{ form().name.trim() }}</strong>? This checks the three spreadsheets and adds the season.
                  Signups open {{ form().signupStartDate }}.
                </p>
              }
              <div class="confirm-actions">
                <button type="button" class="btn primary small" [disabled]="busy()" (click)="submit()">
                  @if (editing()) {
                    {{ busy() ? 'Saving…' : 'Save ' + editing()!.name }}
                  } @else {
                    {{ busy() ? 'Creating…' : 'Create ' + form().name.trim() }}
                  }
                </button>
                <button type="button" class="mini-btn" [disabled]="busy()" (click)="confirming.set(false)">Back</button>
              </div>
            </div>
          } @else {
            <div class="form-actions">
              <button type="submit" class="btn primary small" [disabled]="!canCreate()"
                [attr.title]="createDisabledReason()">Review</button>
              @if (editing()) {
                <button type="button" class="mini-btn" (click)="cancelEdit()">Cancel</button>
              }
            </div>
          }
        </form>
      </div>

      @if (shownLoad(); as l) {
        <table class="admin-table">
          <thead>
            <tr>
              <th>Season</th>
              @for (field of dateFields; track field) { <th [class.hide-sm]="field === 'signupPrioEndDate'">{{ labels[field] }}</th> }
              <th>Season ends</th>
              <th><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (s of l.seasons; track s.id) {
              <tr>
                <td>{{ s.name }} @if (s.id === created()?.seasonId) { <app-chip variant="blue">new</app-chip> }</td>
                @for (field of dateFields; track field) {
                  <td class="num muted" [class.hide-sm]="field === 'signupPrioEndDate'">{{ day(s[field]) }}</td>
                }
                <td class="num muted">{{ day(s.endDate) }}</td>
                <td class="actions">
                  @if (!createDisabledReason() && editing()?.id !== s.id) {
                    <button type="button" class="mini-btn" [disabled]="busy()" (click)="startEdit(s)">Edit</button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="7" class="muted">No seasons yet.</td></tr>
            }
          </tbody>
        </table>
      }
    </div>
  `,
  styles: [
    ADMIN_SHARED_STYLES,
    `
      .field.name { flex: 0 0 110px; min-width: 110px; }
      .field.end { flex: 0 1 260px; }
      .form-row.sheets { margin-top: 12px; }
      td.actions { text-align: right; white-space: nowrap; }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .field input { color-scheme: dark; }
      .field input:disabled { opacity: 0.6; }
      .season-form .note { margin: 12px 0 0; color: var(--vesa-dim); font-size: 13px; }
      .form-actions, .confirm-actions { display: flex; gap: 10px; align-items: center; margin-top: 16px; }
      .confirm {
        margin-top: 16px;
        padding: 14px 16px;
        border: 1px solid var(--vesa-line-strong);
        border-radius: 4px;
        background: var(--vesa-raised);
      }
      .confirm p { margin: 0; color: var(--vesa-text); font-size: 13px; }
      .confirm .confirm-actions { margin-top: 12px; }
      .problems { margin: 14px 0 0; padding-left: 18px; color: var(--vesa-red); font-size: 13px; }
      .banner {
        margin: 0 0 16px;
        padding: 12px 14px;
        border-radius: 4px;
        font-size: 13px;
        border: 1px solid var(--vesa-line-strong);
        color: var(--vesa-text);
      }
      .banner.warn { border-color: var(--vesa-line-strong); color: var(--vesa-dim); }
      .banner.error { margin: 14px 0 0; border-color: var(--vesa-red); }
      .banner.ok { border-color: var(--vesa-blue); }
      .banner ul { margin: 8px 0 0; padding-left: 18px; }
      .banner p { margin: 10px 0 0; color: var(--vesa-dim); }
      .banner a { color: var(--vesa-blue); }
    `,
  ],
})
export class AdminLeagueSeasonsComponent implements OnInit {
  /** Emits what would have been saved, for the preview notice. */
  @Output() preview = new EventEmitter<string>();
  /**
   * On the live /admin/seasons page: never fall back to sample seasons or the
   * preview accounts. A failed load shows its error and nothing can be saved.
   */
  @Input() liveOnly = false;

  private readonly api = inject(LeagueSeasonApiService);
  private readonly session = inject(AdminSessionService);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** The dates the rest of the site shows. */
  private readonly publicSeasons = inject(LeagueSeasonService);

  readonly dateFields = DATE_FIELDS;
  readonly labels = DATE_LABELS;
  readonly sheetFields = SPREADSHEET_FIELDS;
  readonly sheetLabels = SPREADSHEET_LABELS;

  readonly load = signal<SeasonsLoad | null>(null);
  readonly form = signal<SeasonForm>({ ...EMPTY_FORM });
  readonly touched = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly created = signal<CreatedSeason | null>(null);
  readonly updated = signal<UpdatedSeason | null>(null);
  /** The season being edited; null for a new season. */
  readonly editing = signal<SeasonRecord | null>(null);

  /** New season: whether the admin changed the match days or end date from the ones worked out from the start date. */
  readonly scheduleEdited = signal(false);
  private readonly endEdited = signal(false);
  /** The season being edited has started: its start date and first match day are fixed. */
  readonly started = computed(() => hasStarted(this.editing()));

  readonly seasons = computed(() => this.load()?.seasons ?? []);
  readonly suggestedName = computed(() => suggestNextName(this.seasons()));
  readonly problems = computed(() => {
    const editing = this.editing();
    const others = editing ? this.seasons().filter((s) => s.id !== editing.id) : this.seasons();
    return validateSeasonForm(this.form(), others, this.editing());
  });
  /** Why the create button is off: no manage_seasons, or the environment isn't set up. */
  readonly createDisabledReason = computed(() => {
    const l = this.load();
    if (!l) return null;
    if (l.source === 'live') return l.createDisabledReason;
    if (this.liveOnly) return null; // the load error banner says why
    // Preview: the sample account's permissions stand in for the Worker's answer.
    const id = this.session.session()?.discordId;
    return id && PREVIEW_SEASON_CREATORS.includes(id) ? null : NOT_SEASON_MANAGER;
  });
  readonly canCreate = computed(
    () => !!this.load() && !(this.liveOnly && this.load()!.source !== 'live') && !this.createDisabledReason() && !this.busy(),
  );
  /** The seasons to list: none on the live page when they failed to load. */
  readonly shownLoad = computed(() => {
    const l = this.load();
    return l && !(this.liveOnly && l.source !== 'live') ? l : null;
  });

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  set(field: Exclude<keyof SeasonForm, 'schedule'>, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (field === 'endDate') this.endEdited.set(true);
    this.form.update((f) => {
      const next = { ...f, [field]: value };
      if (field === 'startDate' && !this.editing() && !this.scheduleEdited()) next.schedule = usualSchedule(value);
      return this.withEnd(next);
    });
    this.changed();
  }

  setSchedule(schedule: MatchDayForm[]): void {
    this.scheduleEdited.set(true);
    this.form.update((f) => this.withEnd({ ...f, schedule }));
    this.changed();
  }

  resetSchedule(): void {
    this.scheduleEdited.set(false);
    this.form.update((f) => this.withEnd({ ...f, schedule: usualSchedule(f.startDate) }));
    this.changed();
  }

  /** A new season ends as early as its match days allow, until the admin picks an end. */
  private withEnd(form: SeasonForm): SeasonForm {
    return this.editing() || this.endEdited() ? form : { ...form, endDate: earliestEnd(form.schedule) };
  }

  private changed(): void {
    this.confirming.set(false);
    this.error.set(null);
  }

  startEdit(season: SeasonRecord): void {
    this.editing.set(season);
    this.form.set(seasonToForm(season));
    this.resetStatus();
  }

  cancelEdit(): void {
    this.editing.set(null);
    this.form.set({ ...EMPTY_FORM });
    this.resetStatus();
  }

  review(): void {
    if (!this.editing() && !this.form().name.trim() && this.suggestedName()) {
      this.form.update((f) => ({ ...f, name: this.suggestedName() }));
    }
    this.touched.set(true);
    if (this.problems().length > 0) return;
    const editing = this.editing();
    if (editing && !hasSeasonChanges(toSeasonUpdateRequest(this.form(), editing))) {
      this.error.set(`Nothing changed. Edit a field of ${editing.name} before saving.`);
      return;
    }
    this.confirming.set(true);
  }

  async submit(): Promise<void> {
    if (this.problems().length || !this.canCreate()) return;
    const request = toSeasonRequest(this.form());
    const editing = this.editing();
    if (this.load()?.source !== 'live') {
      this.preview.emit(editing ? `Edit season ${editing.name}` : `Create season ${request.name}`);
      this.confirming.set(false);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const result = editing
      ? await this.api.updateSeason(toSeasonUpdateRequest(this.form(), editing))
      : await this.api.createSeason(request);
    this.busy.set(false);
    this.confirming.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    if ('updated' in result) {
      this.updated.set(result.updated);
      this.editing.set(null);
    } else {
      this.created.set(result.season);
    }
    this.form.set({ ...EMPTY_FORM });
    this.touched.set(false);
    this.scheduleEdited.set(false);
    this.endEdited.set(false);
    await Promise.all([this.refresh(), this.publicSeasons.refresh()]);
  }

  day(iso: string): string {
    return etDay(iso);
  }

  describeChanges(changed: string[]): string {
    return describeChanges(changed);
  }

  sheetUrl(id: string): string {
    return sheetUrl(id);
  }

  private resetStatus(): void {
    // A half-filled date is only on screen, so resetting the form's values doesn't clear it.
    this.host.querySelectorAll('input').forEach((field) => {
      if (field.validity.badInput) field.value = '';
    });
    this.scheduleEdited.set(false);
    this.endEdited.set(false);
    this.touched.set(false);
    this.confirming.set(false);
    this.error.set(null);
    this.created.set(null);
    this.updated.set(null);
  }

  private async refresh(): Promise<void> {
    this.load.set(await this.api.listSeasons());
  }
}
