import { ChangeDetectionStrategy, Component, EventEmitter, OnInit, Output, computed, inject, signal } from '@angular/core';
import { ChipComponent } from '../../components/ui';
import { AdminSessionService } from '../../admin/admin-session.service';
import {
  LeagueSeasonApiService,
  type CreatedSeason,
  type SeasonsLoad,
} from '../../admin/league-season-api.service';
import {
  DATE_FIELDS,
  DATE_LABELS,
  etDay,
  suggestNextName,
  toSeasonRequest,
  validateSeasonForm,
  type DateField,
  type SeasonForm,
} from '../../admin/season-form';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';

/** Preview only: the "All staff" sample account stands in for a season creator. */
const PREVIEW_SEASON_CREATORS = ['100000000000000004'];

const EMPTY_FORM: SeasonForm = { name: '', signupStartDate: '', signupPrioEndDate: '', signupEndDate: '', startDate: '' };

/**
 * League admin: seasons. Any `league_admin` sees them and can fill in the
 * form; only season creators (Head of League Operations, plus named Discord
 * users, configured in the Worker) can create one.
 * The Worker copies the season templates as the service account and adds
 * the season with its sheet links; see core's LeagueSeasonService.
 */
@Component({
  selector: 'app-admin-league-seasons',
  imports: [ChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel-block">
      <div class="panel-head">
        <h3>New season</h3>
        <span class="hint">{{ load()?.source === 'live' ? 'Live' : 'Preview · sample seasons' }}</span>
      </div>
      <div class="panel-body">
        <p class="note">
          Copies the Signups, Sub Input Log and Rosters templates from League Ops › COPY THESE FOR NEW SEASON, names them
          for the season, and links them so the bot and website use the new sheets once signups open. Dates are midnight
          Eastern.
        </p>

        @if (load(); as l) {
          @if (l.source === 'sample') {
            <div class="banner warn" role="status">Showing sample seasons: {{ l.reason }}. Creating a season needs the live site.</div>
          }
          @if (createDisabledReason(); as reason) {
            <div class="banner warn" role="status">{{ reason }}.</div>
          }
        } @else {
          <p class="note">Loading seasons…</p>
        }

        @if (created(); as c) {
          <div class="banner ok" role="status">
            <strong>{{ c.name }} is set up.</strong>
            <ul>
              <li><a [href]="link(c.spreadsheets.signups)" target="_blank" rel="noopener noreferrer">{{ c.spreadsheets.signups.name }}</a></li>
              <li><a [href]="link(c.spreadsheets.subLog)" target="_blank" rel="noopener noreferrer">{{ c.spreadsheets.subLog.name }}</a></li>
              <li><a [href]="link(c.spreadsheets.rosters)" target="_blank" rel="noopener noreferrer">{{ c.spreadsheets.rosters.name }}</a></li>
            </ul>
            @if (c.manualTemplates.length) {
              <p>Still to do by hand (copying a Google Form doesn't link its responses, so copy and re-link these yourself):</p>
              <ul>
                @for (t of c.manualTemplates; track t.id) {
                  <li><a [href]="link(t)" target="_blank" rel="noopener noreferrer">{{ t.name }}</a></li>
                }
              </ul>
            }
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

          @if (touched() && problems().length) {
            <ul class="problems" role="alert">
              @for (p of problems(); track p) { <li>{{ p }}</li> }
            </ul>
          }
          @if (error(); as e) {
            <div class="banner error" role="alert">{{ e }}</div>
          }

          @if (confirming()) {
            <div class="confirm" role="group" aria-label="Confirm new season">
              <p>
                Create <strong>{{ form().name.trim() }}</strong>? This copies three spreadsheets into League Ops and adds the
                season. Signups open {{ form().signupStartDate }}.
              </p>
              <div class="confirm-actions">
                <button type="button" class="btn primary small" [disabled]="busy()" (click)="create()">
                  {{ busy() ? 'Creating…' : 'Create ' + form().name.trim() }}
                </button>
                <button type="button" class="mini-btn" [disabled]="busy()" (click)="confirming.set(false)">Back</button>
              </div>
            </div>
          } @else {
            <div class="form-actions">
              <button type="submit" class="btn primary small" [disabled]="!canCreate()"
                [attr.title]="createDisabledReason()">Review</button>
            </div>
          }
        </form>
      </div>

      @if (load(); as l) {
        <table class="admin-table">
          <thead>
            <tr>
              <th>Season</th>
              @for (field of dateFields; track field) { <th [class.hide-sm]="field === 'signupPrioEndDate'">{{ labels[field] }}</th> }
            </tr>
          </thead>
          <tbody>
            @for (s of l.seasons; track s.id) {
              <tr>
                <td>{{ s.name }} @if (s.id === created()?.seasonId) { <app-chip variant="blue">new</app-chip> }</td>
                @for (field of dateFields; track field) {
                  <td class="num muted" [class.hide-sm]="field === 'signupPrioEndDate'">{{ day(s[field]) }}</td>
                }
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">No seasons yet.</td></tr>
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

  private readonly api = inject(LeagueSeasonApiService);
  private readonly session = inject(AdminSessionService);

  readonly dateFields = DATE_FIELDS;
  readonly labels = DATE_LABELS;

  readonly load = signal<SeasonsLoad | null>(null);
  readonly form = signal<SeasonForm>({ ...EMPTY_FORM });
  readonly touched = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly created = signal<CreatedSeason | null>(null);

  readonly seasons = computed(() => this.load()?.seasons ?? []);
  readonly suggestedName = computed(() => suggestNextName(this.seasons()));
  readonly problems = computed(() => validateSeasonForm(this.form(), this.seasons()));
  /** Why the create button is off: not a season creator, or the environment isn't set up. */
  readonly createDisabledReason = computed(() => {
    const l = this.load();
    if (!l) return null;
    if (l.source === 'live') return l.createDisabledReason;
    // Preview: the sample account's permissions stand in for the Worker's answer.
    const id = this.session.session()?.discordId;
    return id && PREVIEW_SEASON_CREATORS.includes(id) ? null : 'Only Head of League Operations can create a season';
  });
  readonly canCreate = computed(() => !!this.load() && !this.createDisabledReason() && !this.busy());

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  set(field: 'name' | DateField, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.update((f) => ({ ...f, [field]: value }));
    this.confirming.set(false);
    this.error.set(null);
  }

  review(): void {
    if (!this.form().name.trim() && this.suggestedName()) {
      this.form.update((f) => ({ ...f, name: this.suggestedName() }));
    }
    this.touched.set(true);
    if (this.problems().length === 0) {
      this.confirming.set(true);
    }
  }

  async create(): Promise<void> {
    if (this.problems().length || !this.canCreate()) return;
    const request = toSeasonRequest(this.form());
    if (this.load()?.source !== 'live') {
      this.preview.emit(`Create season ${request.name}`);
      this.confirming.set(false);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const result = await this.api.createSeason(request);
    this.busy.set(false);
    this.confirming.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.created.set(result.season);
    this.form.set({ ...EMPTY_FORM });
    this.touched.set(false);
    await this.refresh();
  }

  day(iso: string): string {
    return etDay(iso);
  }

  link(file: { id: string; webViewLink?: string }): string {
    return file.webViewLink ?? `https://drive.google.com/open?id=${encodeURIComponent(file.id)}`;
  }

  private async refresh(): Promise<void> {
    this.load.set(await this.api.listSeasons());
  }
}
