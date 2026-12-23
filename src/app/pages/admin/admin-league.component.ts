import { Component, EventEmitter, Output, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChipComponent, StatStripComponent, type StatItem } from '../../components/ui';
import { CURRENT_SEASON, SEASON_SCHEDULE } from '../../config/season';
import { LeagueSeasonService, lastMinuteOf } from '../../services/league-season.service';
import {
  ADMIN_DIVISIONS,
  ADMIN_MATCH_DAYS,
  ADMIN_TEAM_SIGNUPS,
  type AdminTeamSignup,
  type SignupStatus,
} from '../../admin/admin-mock';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';
import { AdminLeagueSeasonsComponent } from './admin-league-seasons.component';

const ET_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

/** League admin tab (needs `league_admin`). Season setup is live; signups, channels and VODs are sample data. */
@Component({
    selector: 'app-admin-league',
    imports: [CommonModule, ChipComponent, StatStripComponent, AdminLeagueSeasonsComponent],
    template: `
    <app-stat-strip [stats]="seasonStats()" />
    <div class="spacer"></div>

    <app-admin-league-seasons (preview)="preview.emit($event)" />

    <div class="panel-block">
      <div class="panel-head">
        <h3>Season {{ season }} signups</h3>
        <span class="hint">Sample data · {{ pendingCount() }} pending</span>
      </div>
      <table class="admin-table">
        <thead>
          <tr>
            <th>Team</th>
            <th class="hide-sm">Roster</th>
            <th>Requested</th>
            <th class="hide-sm">Submitted</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @for (s of signups(); track s.id) {
            <tr>
              <td>{{ s.teamName }}<div class="muted">{{ s.captain }}</div></td>
              <td class="hide-sm muted">{{ s.players.join(', ') }}</td>
              <td>{{ s.requestedDivision }}</td>
              <td class="hide-sm num muted">{{ s.submittedAt | date: 'MMM d, h:mm a' : '-0500' }} ET</td>
              <td>
                <app-chip [variant]="s.status === 'approved' ? 'blue' : s.status === 'pending' ? 'red' : 'neutral'">{{ s.status }}</app-chip>
              </td>
              <td>
                <div class="actions">
                  @if (s.status !== 'approved') {
                    <button type="button" class="mini-btn" (click)="setStatus(s, 'approved')">Approve</button>
                  }
                  @if (s.status !== 'waitlist') {
                    <button type="button" class="mini-btn danger" (click)="setStatus(s, 'waitlist')">Waitlist</button>
                  }
                </div>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    <div class="panel-block">
      <div class="panel-head">
        <h3>Division Twitch channels</h3>
        <span class="hint">Issue #30</span>
      </div>
      <div class="panel-body">
        <p class="note">The channel embedded on each division page while that division is live.</p>
        <div class="division-grid">
          @for (d of divisions; track d.id) {
            <div class="division-row" [style.--div-color]="d.color">
              <span class="div-name">{{ d.numeral }} · {{ d.name }}</span>
              <input #channel type="text" [value]="d.twitchChannel" placeholder="twitch channel" [attr.aria-label]="d.name + ' Twitch channel'" />
              <button type="button" class="mini-btn" (click)="preview.emit('Set ' + d.name + ' Twitch channel to ' + (channel.value || '(none)'))">Save</button>
            </div>
          }
        </div>
      </div>
    </div>

    <div class="panel-block">
      <div class="panel-head">
        <h3>Attach VOD to a match day</h3>
        <span class="hint">Issue #31</span>
      </div>
      <div class="panel-body">
        <p class="note">Links a Twitch VOD to a division's match day, shown on the match day page.</p>
        <div class="form-row">
          <div class="field">
            <label for="vod-division">Division</label>
            <select id="vod-division" #vodDivision>
              @for (d of divisions; track d.id) { <option [value]="d.name">{{ d.numeral }} · {{ d.name }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="vod-day">Match day</label>
            <select id="vod-day" #vodDay>
              @for (day of matchDays; track day) { <option [value]="day">{{ day }}</option> }
            </select>
          </div>
          <div class="field wide">
            <label for="vod-url">VOD URL</label>
            <input id="vod-url" #vodUrl type="url" placeholder="https://www.twitch.tv/videos/…" />
          </div>
          <button type="button" class="btn primary small" (click)="preview.emit('Attach VOD to ' + vodDivision.value + ' ' + vodDay.value)">Attach VOD</button>
        </div>
      </div>
    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        ADMIN_SHARED_STYLES,
        `
      .spacer { height: 24px; }
      .division-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 10px 24px;
      }
      .division-row {
        display: grid;
        grid-template-columns: 150px 1fr auto;
        gap: 10px;
        align-items: center;
        padding-left: 10px;
        border-left: 3px solid var(--div-color);
      }
      .div-name {
        font-family: var(--font-mono);
        font-size: 11px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--vesa-text);
      }
      .division-row input {
        background: var(--vesa-void);
        border: 1px solid var(--vesa-line-strong);
        border-radius: 4px;
        color: var(--vesa-text);
        font: inherit;
        font-size: 13px;
        padding: 7px 10px;
        min-width: 0;
      }
      .division-row input:focus { outline: none; border-color: var(--vesa-blue); }
      .field.wide { flex: 2; min-width: 240px; }
      @media (max-width: 860px) {
        .division-grid { grid-template-columns: 1fr; }
        .division-row { grid-template-columns: 1fr auto; }
        .div-name { grid-column: 1 / -1; }
      }
    `,
    ]
})
export class AdminLeagueComponent {
  /** Emits a description of an action that would be saved, for the preview notice. */
  @Output() preview = new EventEmitter<string>();

  readonly season = CURRENT_SEASON;
  readonly divisions = ADMIN_DIVISIONS;
  readonly matchDays = ADMIN_MATCH_DAYS;
  readonly signups = signal<AdminTeamSignup[]>(ADMIN_TEAM_SIGNUPS.map((s) => ({ ...s })));
  readonly pendingCount = computed(() => this.signups().filter((s) => s.status === 'pending').length);

  private readonly leagueSeasons = inject(LeagueSeasonService);
  readonly seasonStats = computed<StatItem[]>(() => {
    const season = this.leagueSeasons.scheduled();
    return [
      { label: 'Season', value: CURRENT_SEASON },
      { label: 'Signups open', value: season ? ET_DATE.format(new Date(season.signupStartDate)) : '—' },
      { label: 'Priority deadline', value: season ? ET_DATE.format(lastMinuteOf(season.signupPrioEndDate)) : '—' },
      { label: 'Signups close', value: season ? ET_DATE.format(lastMinuteOf(season.signupEndDate)) : '—' },
      { label: 'Placements', value: firstSlotDate('placement') },
    ];
  });

  setStatus(signup: AdminTeamSignup, status: SignupStatus): void {
    this.signups.update((list) => list.map((s) => (s.id === signup.id ? { ...s, status } : s)));
    this.preview.emit(`${status === 'approved' ? 'Approve' : 'Waitlist'} ${signup.teamName}`);
  }
}

function firstSlotDate(type: 'placement'): string {
  const slot = SEASON_SCHEDULE.find((e) => e.type === type)?.slots?.[0];
  return slot ? ET_DATE.format(slot.date) : 'TBA';
}
