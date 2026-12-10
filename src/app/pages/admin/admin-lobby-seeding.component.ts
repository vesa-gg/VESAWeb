import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChipComponent } from '../../components/ui';
import {
  WAIT_LIST_ID,
  addLobby,
  boardAsText,
  createBoard,
  lobbyStats,
  moveTeam,
  movedTeamCount,
  removeLastLobby,
  teamMissing,
  teamRating,
  type Board,
  type BoardLobby,
  type BoardTeam,
  type ScrimSeeding,
  type ScrimSummary,
} from '../../admin/lobby-board';
import { ScrimSeedingApiService } from '../../admin/scrim-seeding-api.service';
import { ADMIN_SHARED_STYLES } from './admin-shared.styles';

/**
 * Lobby seeding board for scrim admins. Loads a scrim's suggested lobbies
 * (main list seeded by ELO, prio applied as in /get-signups) and lets admins
 * drag teams between lobbies and the wait list to try other splits. Teams
 * with any player missing ELO or MMR are flagged: the seeding puts them
 * first, so they start in lobby 1 whatever their strength. Nothing is saved.
 */
@Component({
  selector: 'app-admin-lobby-seeding',
  imports: [CommonModule, ChipComponent],
  template: `
    <div class="panel-block">
      <div class="panel-head">
        <h3>Lobby seeding</h3>
        <span class="hint">{{ source() === 'live' ? 'Live signups' : 'Sample data' }} · nothing is saved</span>
      </div>
      <div class="panel-body">
        <div class="form-row">
          <div class="field">
            <label for="seed-scrim">Scrim</label>
            <select id="seed-scrim" (change)="selectScrim($any($event.target).value)">
              @for (s of scrims(); track s.id) {
                <option [value]="s.id" [selected]="s.id === scrimId()">
                  {{ s.dateTime | date: 'EEE MMM d, h:mm a' : '-0500' }} ET · {{ s.scrimType }} · {{ s.signupCount }} teams
                </option>
              }
            </select>
          </div>
          <button type="button" class="mini-btn" (click)="reload()" [disabled]="loading()">Reload</button>
        </div>

        @if (notice(); as n) {
          <p class="note">{{ n }}</p>
        }
        @if (seeding()?.mmrError) {
          <p class="note warn">MMR couldn't be loaded, so every team shows as missing MMR. Seeding uses ELO only.</p>
        }
        @if (seeding()?.scrimPassWarning; as w) {
          <p class="note warn">{{ w }}. The main list may differ from /get-signups.</p>
        }
        <p class="note">
          Suggested lobbies are by team ELO (average of known players), strongest first.
          <span class="flag">ELO?</span> / <span class="flag">MMR?</span> mark teams with a player missing that rating:
          the seeding puts those teams first, so check where they belong. Drag teams, or use a team's "Move to" menu.
        </p>
      </div>

      @if (board(); as b) {
        <div class="toolbar">
          <span class="muted">{{ moved() }} {{ moved() === 1 ? 'team' : 'teams' }} moved from the suggestion · lobby size {{ b.lobbySize }}</span>
          <div class="actions">
            <button type="button" class="mini-btn" (click)="reset()" [disabled]="moved() === 0">Reset to suggested</button>
            <button type="button" class="mini-btn" (click)="update(addLobby)">Add lobby</button>
            <button type="button" class="mini-btn" (click)="update(removeLastLobby)" [disabled]="!canRemoveLobby()">Remove empty lobby</button>
            <button type="button" class="mini-btn" (click)="copy()">{{ copied() ? 'Copied' : 'Copy lobbies' }}</button>
          </div>
        </div>

        <div class="board">
          @for (lobby of columns(); track lobby.id) {
            @let stats = statsFor(lobby);
            <section
              class="lobby"
              [class.wait]="lobby.id === WAIT"
              [class.drop-target]="dropTarget() === lobby.id"
              (dragover)="allowDrop($event, lobby.id)"
              (dragleave)="dropTarget.set(null)"
              (drop)="drop($event, lobby.id)"
              [attr.aria-label]="lobbyLabel(lobby.id)"
            >
              <header>
                <h4>{{ lobbyLabel(lobby.id) }}</h4>
                <span class="count" [class.over]="stats.overCapacity">
                  {{ stats.teams }}@if (lobby.id !== WAIT) {/{{ b.lobbySize }}}
                </span>
              </header>
              @if (lobby.id !== WAIT) {
                <dl class="stats">
                  <div><dt>Avg ELO</dt><dd>{{ fmt(stats.elo.average) }}</dd></div>
                  <div><dt>Spread</dt><dd>{{ fmt(stats.elo.spread) }}</dd></div>
                  <div><dt>Avg MMR</dt><dd>{{ fmtMmr(stats.mmr.average) }}</dd></div>
                </dl>
                @if (stats.teamsMissingElo > 0 || stats.teamsMissingMmr > 0) {
                  <p class="lobby-flags">
                    @if (stats.teamsMissingElo > 0) { <span class="flag">{{ stats.teamsMissingElo }} missing ELO</span> }
                    @if (stats.teamsMissingMmr > 0) { <span class="flag">{{ stats.teamsMissingMmr }} missing MMR</span> }
                  </p>
                }
                @if (stats.overCapacity) {
                  <p class="lobby-flags"><span class="flag">Over lobby size</span></p>
                }
              }

              <ol class="teams">
                @for (t of lobby.teams; track t.key) {
                  @let elo = rating(t, 'elo');
                  @let mmr = rating(t, 'mmr');
                  <li
                    class="team"
                    draggable="true"
                    [class.dragging]="dragging() === t.key"
                    [class.flagged]="missing(t, 'elo') || missing(t, 'mmr')"
                    (dragstart)="dragStart($event, t.key)"
                    (dragend)="dragging.set(null); dropTarget.set(null)"
                    (drop)="drop($event, lobby.id, t.key)"
                  >
                    <div class="team-head">
                      <button type="button" class="team-name" (click)="toggle(t.key)" [attr.aria-expanded]="expanded().has(t.key)">
                        {{ t.teamName }}
                      </button>
                      @if (t.prio && t.prio.amount !== 0) {
                        <app-chip [variant]="t.prio.amount > 0 ? 'blue' : 'red'" [attr.title]="t.prio.reasons">
                          Prio {{ t.prio.amount > 0 ? '+' : '' }}{{ t.prio.amount }}
                        </app-chip>
                      }
                    </div>
                    <div class="team-meta">
                      <span class="num">ELO {{ fmt(elo.average) }}</span>
                      @if (missing(t, 'elo')) { <span class="flag" title="A player has no ELO">ELO?</span> }
                      <span class="num">MMR {{ fmtMmr(mmr.average) }}</span>
                      @if (missing(t, 'mmr')) { <span class="flag" title="A player has no MMR">MMR?</span> }
                      @if (movedFrom(t, lobby.id); as from) { <span class="moved">from {{ from }}</span> }
                    </div>
                    @if (expanded().has(t.key)) {
                      <table class="players">
                        <tbody>
                          @for (p of t.players; track p.id) {
                            <tr>
                              <td>{{ p.displayName }}@if (!p.overstatId) { <span class="flag" title="No Overstat linked">no Overstat</span> }</td>
                              <td class="num" [class.miss]="p.elo == null">{{ p.elo == null ? '—' : fmt(p.elo) }}</td>
                              <td class="num" [class.miss]="p.mmr == null">{{ p.mmr == null ? '—' : fmtMmr(p.mmr) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    }
                    <label class="move">
                      Move to
                      <select (change)="moveTo(t.key, $any($event.target).value)">
                        @for (target of columns(); track target.id) {
                          <option [value]="target.id" [selected]="target.id === lobby.id">{{ lobbyLabel(target.id) }}</option>
                        }
                      </select>
                    </label>
                  </li>
                } @empty {
                  <li class="empty-lobby">Drop teams here</li>
                }
              </ol>
            </section>
          }
        </div>
      } @else if (loading()) {
        <div class="empty">Loading signups…</div>
      } @else {
        <div class="empty">No scrim selected.</div>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    ADMIN_SHARED_STYLES,
    `
      .note.warn { color: var(--vesa-red-bright); }
      .flag {
        display: inline-block;
        font-family: var(--font-mono);
        font-size: 10px;
        letter-spacing: 0.08em;
        padding: 1px 6px;
        border-radius: 3px;
        color: var(--vesa-red-bright);
        background: var(--vesa-red-dim);
        white-space: nowrap;
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding: 12px 22px;
        border-top: 1px solid var(--vesa-line);
        border-bottom: 1px solid var(--vesa-line);
        font-size: 13px;
      }
      .toolbar .actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .muted { color: var(--vesa-dim); }
      .board {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        gap: 16px;
        padding: 20px 22px;
      }
      .lobby {
        background: var(--vesa-void);
        border: 1px solid var(--vesa-line);
        border-radius: 6px;
        padding: 14px;
        min-height: 160px;
      }
      .lobby.wait { border-style: dashed; }
      .lobby.drop-target { border-color: var(--vesa-blue); background: var(--vesa-blue-dim); }
      .lobby header { display: flex; justify-content: space-between; align-items: baseline; }
      .lobby h4 {
        margin: 0;
        font-family: var(--font-display);
        font-size: 17px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--vesa-text);
      }
      .count { font-family: var(--font-mono); font-size: 12px; color: var(--vesa-dim); }
      .count.over { color: var(--vesa-red-bright); }
      .stats { display: flex; gap: 16px; margin: 10px 0 6px; }
      .stats dt {
        font-family: var(--font-mono);
        font-size: 9px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--vesa-faint);
      }
      .stats dd { margin: 2px 0 0; font-family: var(--font-mono); font-size: 13px; color: var(--vesa-text); }
      .lobby-flags { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 0; }
      .teams { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 8px; }
      .team {
        background: var(--vesa-panel);
        border: 1px solid var(--vesa-line);
        border-radius: 4px;
        padding: 8px 10px;
        cursor: grab;
      }
      .team.flagged { border-left: 3px solid var(--vesa-red); }
      .team.dragging { opacity: 0.4; }
      .team-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .team-name {
        background: none;
        border: none;
        padding: 0;
        color: var(--vesa-text);
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
      }
      .team-name:hover, .team-name:focus-visible { color: var(--vesa-blue); }
      .team-meta { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin-top: 4px; font-size: 12px; }
      .num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; color: var(--vesa-dim); }
      .moved { font-size: 11px; color: var(--vesa-blue); }
      .players { width: 100%; margin-top: 8px; border-collapse: collapse; font-size: 12px; }
      .players td { padding: 3px 0; color: var(--vesa-text); border-top: 1px solid var(--vesa-line); }
      .players td.num { text-align: right; padding-left: 10px; }
      .players td.miss { color: var(--vesa-red-bright); }
      .move { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--vesa-faint); }
      .move select {
        background: var(--vesa-void);
        color: var(--vesa-text);
        border: 1px solid var(--vesa-line-strong);
        border-radius: 3px;
        font-size: 11px;
        padding: 2px 4px;
      }
      .empty-lobby {
        padding: 18px;
        text-align: center;
        color: var(--vesa-faint);
        font-size: 12px;
        border: 1px dashed var(--vesa-line-strong);
        border-radius: 4px;
      }
    `,
  ],
})
export class AdminLobbySeedingComponent implements OnInit {
  private readonly api = inject(ScrimSeedingApiService);

  readonly WAIT = WAIT_LIST_ID;
  readonly addLobby = addLobby;
  readonly removeLastLobby = removeLastLobby;

  readonly scrims = signal<ScrimSummary[]>([]);
  readonly scrimId = signal<string | null>(null);
  readonly seeding = signal<ScrimSeeding | null>(null);
  readonly board = signal<Board | null>(null);
  readonly source = signal<'live' | 'sample'>('sample');
  readonly notice = signal<string | null>(null);
  readonly loading = signal(false);
  readonly expanded = signal<Set<string>>(new Set());
  readonly dragging = signal<string | null>(null);
  readonly dropTarget = signal<string | null>(null);
  readonly copied = signal(false);

  readonly columns = computed<BoardLobby[]>(() => {
    const b = this.board();
    return b ? [...b.lobbies, b.waitList] : [];
  });
  readonly moved = computed(() => {
    const b = this.board();
    return b ? movedTeamCount(b) : 0;
  });
  readonly canRemoveLobby = computed(() => {
    const b = this.board();
    return !!b && b.lobbies.length > 1 && b.lobbies[b.lobbies.length - 1].teams.length === 0;
  });

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    const list = await this.api.listScrims();
    this.scrims.set(list.data);
    this.source.set(list.source);
    this.notice.set(list.source === 'sample' ? `Showing sample data: ${list.reason}.` : null);
    this.loading.set(false);
    if (list.data.length > 0) {
      await this.selectScrim(list.data[0].id);
    } else {
      this.notice.set('No active scrims.');
    }
  }

  async selectScrim(id: string): Promise<void> {
    this.scrimId.set(id);
    await this.reload();
  }

  async reload(): Promise<void> {
    const id = this.scrimId();
    if (!id) return;
    this.loading.set(true);
    const result = await this.api.getSeeding(id);
    // A slower load for a previously selected scrim mustn't overwrite this one.
    if (this.scrimId() !== id) return;
    this.loading.set(false);
    this.expanded.set(new Set());
    if (result.source === 'error') {
      this.seeding.set(null);
      this.board.set(null);
      this.notice.set(`Could not load this scrim: ${result.reason}.`);
      return;
    }
    this.seeding.set(result.data);
    this.board.set(createBoard(result.data));
    this.source.set(result.source);
    this.notice.set(result.source === 'sample' ? `Showing sample data: ${result.reason}.` : null);
  }

  update(fn: (b: Board) => Board): void {
    const b = this.board();
    if (b) this.board.set(fn(b));
  }

  reset(): void {
    const s = this.seeding();
    if (s) this.board.set(createBoard(s));
  }

  moveTo(teamKey: string, lobbyId: string): void {
    this.update((b) => moveTeam(b, teamKey, lobbyId));
  }

  dragStart(event: DragEvent, teamKey: string): void {
    this.dragging.set(teamKey);
    event.dataTransfer?.setData('text/plain', teamKey);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  allowDrop(event: DragEvent, lobbyId: string): void {
    if (this.dragging()) {
      event.preventDefault();
      this.dropTarget.set(lobbyId);
    }
  }

  drop(event: DragEvent, lobbyId: string, beforeKey?: string): void {
    const key = this.dragging() ?? event.dataTransfer?.getData('text/plain');
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    this.update((b) => moveTeam(b, key, lobbyId, beforeKey));
    this.dragging.set(null);
    this.dropTarget.set(null);
  }

  toggle(key: string): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async copy(): Promise<void> {
    const b = this.board();
    if (!b) return;
    try {
      await navigator.clipboard.writeText(boardAsText(b));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      this.notice.set('Could not copy to the clipboard.');
    }
  }

  statsFor(lobby: BoardLobby) {
    return lobbyStats(lobby, this.board()?.lobbySize ?? 20);
  }

  rating(team: BoardTeam, which: 'elo' | 'mmr') {
    return teamRating(team, which);
  }

  missing(team: BoardTeam, which: 'elo' | 'mmr'): boolean {
    return teamMissing(team, which);
  }

  movedFrom(team: BoardTeam, lobbyId: string): string | null {
    const suggested = team.suggestedLobby === null ? WAIT_LIST_ID : String(team.suggestedLobby);
    return suggested === lobbyId ? null : this.lobbyLabel(suggested);
  }

  lobbyLabel(id: string): string {
    return id === WAIT_LIST_ID ? 'Wait list' : `Lobby ${id}`;
  }

  fmt(value: number | null | undefined): string {
    return value == null ? '—' : Math.round(value).toString();
  }

  fmtMmr(value: number | null | undefined): string {
    return value == null ? '—' : value.toFixed(2);
  }
}
