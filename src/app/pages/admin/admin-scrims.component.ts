import { Component, EventEmitter, Output, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChipComponent } from '../../components/ui';
import { AdminSessionService } from '../../admin/admin-session.service';
import {
  ADMIN_MODERATION,
  ADMIN_SCRIMS,
  type AdminModerationEntry,
  type AdminScrim,
  type AdminScrimSignup,
} from '../../admin/admin-mock';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';
import { AdminLobbySeedingComponent } from './admin-lobby-seeding.component';

/**
 * Scrims admin tab. `scrim_admin` sees and manages every lobby; `lobby_host`
 * sees only the lobbies they host; `moderator` also gets bans and prio.
 * All data is sample data, except the lobby seeding board, which loads real
 * signups for a signed-in scrim admin.
 */
@Component({
    selector: 'app-admin-scrims',
    imports: [CommonModule, ChipComponent, AdminLobbySeedingComponent],
    template: `
    @if (isScrimAdmin()) {
      <app-admin-lobby-seeding />
    }

    @if (isScrimAdmin()) {
      <div class="panel-block">
        <div class="panel-head">
          <h3>Create scrim</h3>
          <span class="hint">Scrim admin</span>
        </div>
        <div class="panel-body">
          <div class="form-row">
            <div class="field">
              <label for="scrim-date">Date &amp; time (ET)</label>
              <input id="scrim-date" #scrimDate type="datetime-local" />
            </div>
            <div class="field">
              <label for="scrim-lobby">Lobby</label>
              <input id="scrim-lobby" #scrimLobby type="text" placeholder="Lobby A · Open" />
            </div>
            <div class="field">
              <label for="scrim-cap">Team cap</label>
              <input id="scrim-cap" type="number" value="20" min="1" max="20" />
            </div>
            <button type="button" class="btn primary small" (click)="preview.emit('Create scrim ' + (scrimLobby.value || 'lobby') + ' at ' + (scrimDate.value || 'TBD'))">Create</button>
          </div>
        </div>
      </div>
    }

    <div class="panel-block">
      <div class="panel-head">
        <h3>{{ isScrimAdmin() ? 'Upcoming scrims' : 'Your lobbies' }}</h3>
        <span class="hint">Sample data · {{ scrims().length }} scheduled</span>
      </div>
      @if (scrims().length === 0) {
        <div class="empty">No upcoming lobbies assigned to you.</div>
      } @else {
        <table class="admin-table">
          <thead>
            <tr>
              <th>When (ET)</th>
              <th>Lobby</th>
              <th class="hide-sm">Host</th>
              <th>Teams</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (s of scrims(); track s.id) {
              <tr [class.selected]="s.id === selected()?.id">
                <td class="num">{{ s.startsAt | date: 'EEE MMM d, h:mm a' : '-0500' }}</td>
                <td>{{ s.lobby }}</td>
                <td class="hide-sm muted">{{ s.host }}</td>
                <td class="num">{{ s.signups.length }}/{{ s.capacity }}</td>
                <td><div class="actions"><button type="button" class="mini-btn" (click)="selectedId.set(s.id)">Signups</button></div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>

    @if (selected(); as s) {
      <div class="panel-block">
        <div class="panel-head">
          <h3>{{ s.lobby }} · signups</h3>
          <span class="hint">{{ s.startsAt | date: 'EEE MMM d' : '-0500' }}</span>
        </div>
        @if (s.signups.length === 0) {
          <div class="empty">No teams signed up yet.</div>
        } @else {
          <table class="admin-table">
            <thead>
              <tr>
                <th>Team</th>
                <th class="hide-sm">Players</th>
                <th>Combined ELO</th>
                <th></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (t of sortedSignups(s); track t.teamName) {
                <tr>
                  <td>{{ t.teamName }}</td>
                  <td class="hide-sm muted">{{ t.players.join(', ') }}</td>
                  <td class="num">{{ t.combinedElo }}</td>
                  <td>@if (t.prio) { <app-chip variant="red">Prio</app-chip> }</td>
                  <td>
                    <div class="actions">
                      @if (isScrimAdmin()) {
                        <button type="button" class="mini-btn danger" (click)="removeSignup(s, t)">Remove</button>
                      } @else {
                        <span class="muted">View only</span>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
        <div class="panel-body lobby-tools">
          <div class="form-row">
            <div class="field">
              <label for="lobby-code">Lobby code</label>
              <input id="lobby-code" #lobbyCode type="text" placeholder="Posted to signed-up teams" />
            </div>
            <button type="button" class="btn ghost small" (click)="preview.emit('Post lobby code for ' + s.lobby)">Post code</button>
            <button type="button" class="btn ghost small" (click)="preview.emit('Upload Overstat results for ' + s.lobby)">Upload results</button>
          </div>
        </div>
      </div>
    }

    @if (isModerator()) {
      <div class="panel-block">
        <div class="panel-head">
          <h3>Bans &amp; prio</h3>
          <span class="hint">Moderator</span>
        </div>
        <table class="admin-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Type</th>
              <th class="hide-sm">Reason</th>
              <th>Until</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (m of moderation(); track m.id) {
              <tr>
                <td>{{ m.player }}</td>
                <td><app-chip [variant]="m.kind === 'ban' ? 'red' : 'blue'">{{ m.kind }}</app-chip></td>
                <td class="hide-sm muted">{{ m.reason }}</td>
                <td class="num muted">{{ m.until ? (m.until | date: 'MMM d, y' : '-0500') : 'Next scrim' }}</td>
                <td><div class="actions"><button type="button" class="mini-btn danger" (click)="removeModeration(m)">Lift</button></div></td>
              </tr>
            }
          </tbody>
        </table>
        <div class="panel-body">
          <div class="form-row">
            <div class="field">
              <label for="mod-player">Player</label>
              <input id="mod-player" #modPlayer type="text" placeholder="display name" />
            </div>
            <div class="field">
              <label for="mod-kind">Type</label>
              <select id="mod-kind" #modKind>
                <option value="ban">Ban</option>
                <option value="prio">Prio</option>
              </select>
            </div>
            <div class="field">
              <label for="mod-reason">Reason</label>
              <input id="mod-reason" type="text" />
            </div>
            <button type="button" class="btn primary small" (click)="preview.emit('Add ' + modKind.value + ' for ' + (modPlayer.value || 'player'))">Add</button>
          </div>
        </div>
      </div>
    }
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [ADMIN_SHARED_STYLES, `.lobby-tools { border-top: 1px solid var(--vesa-line); }`]
})
export class AdminScrimsComponent {
  /** Emits a description of an action that would be saved, for the preview notice. */
  @Output() preview = new EventEmitter<string>();

  private readonly sessionService = inject(AdminSessionService);
  readonly isScrimAdmin = computed(() => this.sessionService.session() !== null && this.sessionService.can('scrim_admin'));
  readonly isModerator = computed(() => this.sessionService.session() !== null && this.sessionService.can('moderator'));

  private readonly allScrims = signal<AdminScrim[]>(ADMIN_SCRIMS.map((s) => ({ ...s, signups: [...s.signups] })));
  readonly moderation = signal<AdminModerationEntry[]>([...ADMIN_MODERATION]);

  /** Scrim admins see every lobby; lobby hosts only their own. */
  readonly scrims = computed(() => {
    const all = this.allScrims();
    if (this.isScrimAdmin()) {
      return all;
    }
    const me = this.sessionService.session()?.discordId;
    return all.filter((s) => s.hostDiscordId === me);
  });

  readonly selectedId = signal<string | null>(null);
  readonly selected = computed<AdminScrim | null>(() => {
    const list = this.scrims();
    return list.find((s) => s.id === this.selectedId()) ?? list[0] ?? null;
  });

  /** Prio teams first, then by combined ELO. */
  sortedSignups(scrim: AdminScrim): AdminScrimSignup[] {
    return [...scrim.signups].sort((a, b) => Number(b.prio) - Number(a.prio) || b.combinedElo - a.combinedElo);
  }

  removeSignup(scrim: AdminScrim, team: AdminScrimSignup): void {
    this.allScrims.update((list) =>
      list.map((s) => (s.id === scrim.id ? { ...s, signups: s.signups.filter((t) => t !== team) } : s)),
    );
    this.preview.emit(`Remove ${team.teamName} from ${scrim.lobby}`);
  }

  removeModeration(entry: AdminModerationEntry): void {
    this.moderation.update((list) => list.filter((m) => m.id !== entry.id));
    this.preview.emit(`Lift ${entry.kind} for ${entry.player}`);
  }
}
