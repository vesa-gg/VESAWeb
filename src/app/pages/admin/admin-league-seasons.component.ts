import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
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
  etDay,
  seasonToForm,
  sheetUrl,
  suggestNextName,
  toSeasonRequest,
  toSeasonUpdateRequest,
  validateSeasonForm,
  type SeasonForm,
  type SeasonRecord,
} from '../../admin/season-form';
import { LeagueSeasonService } from '../../services/league-season.service';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';

/** Preview only: the "All staff" sample account stands in for a season creator. */
const PREVIEW_SEASON_CREATORS = ['100000000000000004'];

const EMPTY_FORM: SeasonForm = {
  name: '',
  signupStartDate: '',
  signupPrioEndDate: '',
  signupEndDate: '',
  startDate: '',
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
  imports: [ChipComponent],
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
          signups open. Dates are midnight Eastern.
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

        <form class="season-form" (submit)="$event.preventDefault(); review()">
          <div class="form-row">
            <div class="field name">
              <label for="season-name">Season</label>
              <input id="season-name" type="text" autocomplete="off" [placeholder]="suggestedName() || 'S16'"
                [value]="form().name" (input)="set('name', $event)" />
            </div>
            @for (field of dateFields; track field) {
              <div class="field">
                <label [for]="'season-' + field">{{ labels[field] }}</label>
                <input [id]="'season-' + field" type="date" [value]="form()[field]" (input)="set(field, $event)" />
              </div>
            }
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
                <td class="actions">
                  @if (!createDisabledReason() && editing()?.id !== s.id) {
                    <button type="button" class="mini-btn" [disabled]="busy()" (click)="startEdit(s)">Edit</button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="muted">No seasons yet.</td></tr>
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
      .form-row.sheets { margin-top: 12px; }
      td.actions { text-align: right; white-space: nowrap; }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .field input[type='date'] { color-scheme: dark; }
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

  set(field: keyof SeasonForm, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.update((f) => ({ ...f, [field]: value }));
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
