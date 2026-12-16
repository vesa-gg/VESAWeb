import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import type { SeasonRecord } from '../../admin/season-form';
import {
  BoardCard,
  PendingMove,
  buildLayout,
  closestLobby,
  EXPORT_HEADERS,
  lobbyCountOptions,
  describeLogEntry,
  exportRows,
  toCsv,
  toTsv,
  dropIndex,
  dropSpot,
  lobbyLabel,
  timeAgo,
  undoableIds,
} from '../../admin/lobby-board-layout';
import {
  LiveBoard,
  LiveLogEntry,
  LiveStatus,
  LobbyBoardService,
  LobbyBoardView,
  LobbyRound,
  LobbyRoundKind,
  liveFromView,
} from '../../services/lobby-board.service';

/** A move sent to the server, shown until the stream has it. */
interface SentMove extends PendingMove {
  /** Where the server put it, once it answered. */
  confirmed: { lobby: number | null; rank: number | null } | null;
  sentAt: number;
}

type Confirming = 'seed' | 'publish' | 'export' | 'lobbies' | 'round' | null;

const CLOCK_TICK_MS = 5000;
/** Stop showing a sent move after this long even if the stream never confirms it. */
const PENDING_TIMEOUT_MS = 8000;
/** While the stream is down, reload the board this often. */
const FALLBACK_POLL_MS = 10000;
/**
 * Renew the browser's read access this often. The Worker grants a few
 * hours, so the page keeps its live updates however long it stays open.
 */
const KEEP_VIEWING_MS = 30 * 60 * 1000;
/** At most one reload this often when the stream says access lapsed. */
const RELOAD_THROTTLE_MS = 10000;
/** Teams an Apex custom lobby holds. */
const LOBBY_CAPACITY = 20;

/**
 * League lobby sorting board: league admins sort a season's teams into
 * lobbies by skill, lobby 1 the strongest, together and live. A season is
 * sorted in rounds: placement day 1, 2, ..., then the final divisions, each
 * starting as a copy of the round before.
 *
 * Drag a team onto a lobby (or between two teams) to place it; drag it to
 * Unsorted to take it off. While a team is being dragged, everyone else sees
 * who holds it and can't move it. Unplaced teams are listed in signup order,
 * accepted ones under Unsorted and waitlisted ones under Waitlist; a card's
 * Waitlist/Accept button moves a team between them. Head of League sets the
 * lobby count, publishes (which freezes the round), reopens, and starts the
 * next round. Every change shows in the activity list, and a move can be
 * undone there.
 *
 * Writes go through the Worker (core checks the permissions); changes stream
 * back from Hasura. This page only decides what to show.
 */
@Component({
  selector: 'app-admin-lobbies',
  imports: [RouterModule, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-lobbies.component.html',
  styleUrl: './admin-lobbies.component.css',
})
export class AdminLobbiesComponent implements OnDestroy {
  readonly auth = inject(AuthService);
  private readonly board = inject(LobbyBoardService);
  private readonly seasonsApi = inject(LeagueSeasonApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly authReady = signal(false);
  readonly seasons = signal<SeasonRecord[]>([]);
  readonly seasonId = signal<string | null>(null);
  readonly view = signal<LobbyBoardView | null>(null);
  /** The season's rounds, kept current by the stream. */
  readonly rounds = signal<LobbyRound[]>([]);
  readonly live = signal<LiveBoard | null>(null);
  readonly liveStatus = signal<LiveStatus>('connecting');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly filter = signal('');
  readonly confirming = signal<Confirming>(null);
  /** Which lobby the export covers; null for all of them. */
  readonly exportLobby = signal<number | null>(null);
  readonly dropHint = signal<{ lobby: number | null; index: number } | null>(null);
  readonly draggingTeamId = signal<string | null>(null);
  private readonly sent = signal<SentMove[]>([]);
  private readonly clock = signal(Date.now());
  /** Server time minus this browser's, from the last load, for judging claim expiry. */
  private clockOffset = 0;

  readonly lobbyCapacity = LOBBY_CAPACITY;
  readonly lobbyLabel = lobbyLabel;
  readonly describe = describeLogEntry;

  readonly now = computed(() => this.clock() + this.clockOffset);
  readonly published = computed(() => this.live()?.status === 'published');
  readonly boardId = computed(() => this.view()?.boardId ?? null);
  readonly latestRound = computed(() => this.rounds().at(-1) ?? null);
  /** A later round than the one shown exists (someone started it, or this is an earlier day). */
  readonly newerRound = computed(() => {
    const latest = this.latestRound();
    const view = this.view();
    return latest && view && latest.round > view.round ? latest : null;
  });
  /** Head of League can start the next round from the latest one once it's published. */
  readonly canStartRound = computed(() => {
    const view = this.view();
    const latest = this.latestRound();
    return this.canPublish() && !!view && !!latest && latest.boardId === view.boardId && this.published() && latest.kind !== 'divisions';
  });
  readonly nextPlacementDay = computed(() => this.rounds().filter(r => r.kind === 'placement').length + 1);
  readonly layout = computed(() => {
    const view = this.view();
    const live = this.live();
    if (!view || !live) return null;
    return buildLayout(
      view.teams,
      live.lobbyCount,
      live.placements,
      live.claims,
      this.sent(),
      this.now(),
      this.auth.session()?.discordId ?? null,
    );
  });
  readonly lobbyOptions = computed(() => Array.from({ length: this.live()?.lobbyCount ?? 0 }, (_, i) => i + 1));
  readonly visibleUnsorted = computed(() => this.matching(this.layout()?.unsorted ?? []));
  readonly visibleWaitlist = computed(() => this.matching(this.layout()?.waitlist ?? []));
  /** Teams that signed up and haven't dropped or been rejected, for the lobby count table. */
  readonly signedUp = computed(
    () => this.view()?.teams.filter(team => team.teamStatus !== 'dropped' && team.reviewStatus !== 'rejected').length ?? 0,
  );
  readonly countOptions = computed(() => lobbyCountOptions(this.signedUp(), this.live()?.lobbyCount ?? 1));
  readonly placedCount = computed(() => this.layout()?.lobbies.reduce((sum, column) => sum + column.cards.length, 0) ?? 0);
  readonly undoable = computed(() => undoableIds(this.live()?.log ?? []));
  readonly seasonName = computed(() => this.view()?.seasonName ?? '');

  private stopLive: (() => void) | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private offlineSince: number | null = null;
  private lastPoll = 0;
  private drag: {
    teamId: string;
    claim: Promise<boolean>;
    dropped: boolean;
  } | null = null;
  private reloadingTeams = false;
  private lastAccessReload = 0;

  constructor() {
    void this.auth.ready.then(() => {
      this.authReady.set(true);
      if (this.auth.signedIn()) void this.start();
    });
    this.timers.push(
      setInterval(() => {
        this.clock.set(Date.now());
        this.expirePending();
        void this.pollWhileOffline();
      }, CLOCK_TICK_MS),
      setInterval(() => void this.keepViewing(), KEEP_VIEWING_MS),
    );
  }

  ngOnDestroy(): void {
    this.stopLive?.();
    this.timers.forEach(clearInterval);
    this.releaseDrag();
  }

  signIn(): void {
    this.auth.signIn(this.router.url);
  }

  // ---- Loading ----------------------------------------------------------

  private async start(): Promise<void> {
    const load = await this.seasonsApi.listSeasons();
    if (load.source !== 'live') {
      this.error.set(load.reason);
      return;
    }
    const seasons = [...load.seasons].sort((a, b) => b.startDate.localeCompare(a.startDate));
    this.seasons.set(seasons);
    const wanted = this.route.snapshot.queryParamMap.get('season');
    const season = seasons.find(s => s.id === wanted) ?? seasons[0];
    if (season) {
      await this.openSeason(season.id);
    } else {
      this.error.set('There are no league seasons yet');
    }
  }

  async openSeason(seasonId: string, round: number | null = null): Promise<void> {
    this.stopLive?.();
    this.stopLive = null;
    if (this.seasonId() !== seasonId) this.rounds.set([]);
    this.seasonId.set(seasonId);
    this.view.set(null);
    this.live.set(null);
    this.sent.set([]);
    this.error.set(null);
    this.notice.set(null);
    this.confirming.set(null);
    this.loading.set(true);
    const loaded = await this.board.load(seasonId, round);
    this.loading.set(false);
    if (this.seasonId() !== seasonId) return;
    if (!loaded.ok) {
      this.error.set(loaded.error);
      return;
    }
    const view = loaded.value;
    this.applyView(view);
    const latest = view.rounds.at(-1)?.round === view.round;
    void this.router.navigate([], {
      queryParams: { season: seasonId, round: latest ? null : view.round },
      replaceUrl: true,
    });
    this.stopLive = this.board.live(
      seasonId,
      view.boardId,
      board => this.onLiveBoard(view.boardId, board),
      rounds => this.rounds.set(rounds),
      status => this.onLiveStatus(status),
    );
  }

  openRound(value: string): void {
    const seasonId = this.seasonId();
    if (seasonId) void this.openSeason(seasonId, Number(value));
  }

  /** The round on screen, for reloads that must not jump to a newer one. */
  private shownRound(): number | null {
    return this.view()?.round ?? null;
  }

  private applyView(view: LobbyBoardView): void {
    this.clockOffset = new Date(view.serverTime).getTime() - Date.now();
    this.view.set(view);
    this.rounds.set(view.rounds);
    this.live.set(liveFromView(view));
  }

  private onLiveBoard(boardId: string, board: LiveBoard | null): void {
    if (this.boardId() !== boardId) return;
    if (!board) {
      // Hasura hides the board once this browser's read access has run out
      // (e.g. the laptop slept through a renewal). Loading it again renews
      // the access, or shows why it can't (no longer a league admin).
      void this.reloadAfterLapse();
      return;
    }
    const seen = new Set(this.live()?.log.map(entry => entry.id));
    this.live.set(board);
    // Drop sent moves the stream now shows where the server put them.
    const placed = new Map(board.placements.map(p => [p.teamId, p]));
    this.sent.update(moves =>
      moves.filter(move => {
        if (!move.confirmed) return true;
        const now = placed.get(move.teamId);
        return move.confirmed.lobby === null ? !!now : !(now && now.lobby === move.confirmed.lobby && now.rank === move.confirmed.rank);
      }),
    );
    // A team signed up (or was reviewed) after the page loaded: reload the team list.
    // Or someone moved a team between accepted and waitlisted.
    const known = new Set(this.view()?.teams.map(team => team.teamId));
    if (
      board.placements.some(p => !known.has(p.teamId)) ||
      board.log.some(entry => (entry.action === 'waitlist' || entry.action === 'accept') && !seen.has(entry.id))
    ) {
      void this.reloadTeams();
    }
  }

  private async reloadAfterLapse(): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId || Date.now() - this.lastAccessReload < RELOAD_THROTTLE_MS) return;
    this.lastAccessReload = Date.now();
    const loaded = await this.board.load(seasonId, this.shownRound());
    if (this.seasonId() !== seasonId) return;
    if (loaded.ok) this.applyView(loaded.value);
    else this.error.set(loaded.error);
  }

  private async keepViewing(): Promise<void> {
    if (!this.seasonId()) return;
    const renewed = await this.board.keepViewing();
    if (!renewed.ok && renewed.status === 403) this.error.set(renewed.error);
  }

  private onLiveStatus(status: LiveStatus): void {
    this.liveStatus.set(status);
    this.offlineSince = status === 'live' ? null : (this.offlineSince ?? Date.now());
  }

  /** Without the stream, reload now and then so the board isn't silently stale. */
  private async pollWhileOffline(): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId || this.offlineSince === null || Date.now() - this.offlineSince < CLOCK_TICK_MS) return;
    if (Date.now() - this.lastPoll < FALLBACK_POLL_MS) return;
    this.lastPoll = Date.now();
    const loaded = await this.board.load(seasonId, this.shownRound());
    if (loaded.ok && this.seasonId() === seasonId && this.liveStatus() !== 'live') {
      this.applyView(loaded.value);
    }
  }

  private async reloadTeams(): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId || this.reloadingTeams) return;
    this.reloadingTeams = true;
    const loaded = await this.board.load(seasonId, this.shownRound());
    this.reloadingTeams = false;
    const view = this.view();
    if (loaded.ok && view && this.seasonId() === seasonId) {
      this.view.set({ ...view, teams: loaded.value.teams });
    }
  }

  async refresh(): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId) return;
    const loaded = await this.board.load(seasonId, this.shownRound());
    if (loaded.ok && this.seasonId() === seasonId) this.applyView(loaded.value);
    else if (!loaded.ok) this.error.set(loaded.error);
  }

  private expirePending(): void {
    const cutoff = Date.now() - PENDING_TIMEOUT_MS;
    if (this.sent().some(move => move.sentAt < cutoff)) {
      this.sent.update(moves => moves.filter(move => move.sentAt >= cutoff));
    }
  }

  // ---- Dragging -----------------------------------------------------------

  canDrag(card: BoardCard): boolean {
    return !this.published() && !card.heldBy && (card.team.eligible || card.lobby !== null);
  }

  onDragStart(event: DragEvent, card: BoardCard): void {
    const boardId = this.boardId();
    if (!boardId || !this.canDrag(card)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', card.team.teamId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    this.draggingTeamId.set(card.team.teamId);
    const teamName = card.team.teamName;
    const claim = this.board.claim(boardId, card.team.teamId).then(result => {
      if (!result.ok) {
        this.error.set(result.error);
        return false;
      }
      if (!result.value.held) {
        this.error.set(`${result.value.claim.claimedByName} is moving ${teamName}`);
        return false;
      }
      return true;
    });
    this.drag = { teamId: card.team.teamId, claim, dropped: false };
  }

  onDragEnd(): void {
    this.draggingTeamId.set(null);
    this.dropHint.set(null);
    if (this.drag && !this.drag.dropped) this.releaseDrag();
    this.drag = null;
  }

  /** Over a card: before it in the top half, after it in the bottom half. */
  onCardDragOver(event: DragEvent, lobby: number | null, cards: BoardCard[], target: BoardCard): void {
    if (!this.drag) return;
    event.preventDefault();
    event.stopPropagation();
    if (lobby === null) {
      this.setHint(null, 0);
      return;
    }
    const element = event.currentTarget as HTMLElement;
    const box = element.getBoundingClientRect();
    const topHalf = event.clientY - box.top < box.height / 2;
    this.setHint(lobby, dropIndex(cards, this.drag.teamId, target.team.teamId, topHalf));
  }

  /** Over a column's empty space: the bottom of it. */
  onColumnDragOver(event: DragEvent, lobby: number | null, cards: BoardCard[]): void {
    if (!this.drag) return;
    event.preventDefault();
    const others = cards.filter(card => card.team.teamId !== this.drag!.teamId);
    this.setHint(lobby, lobby === null ? 0 : others.length);
  }

  private setHint(lobby: number | null, index: number): void {
    const hint = this.dropHint();
    if (!hint || hint.lobby !== lobby || hint.index !== index) {
      this.dropHint.set({ lobby, index });
    }
  }

  /** Whether the drop marker shows above the card at `index` (or at the end, index = length). */
  hintAt(lobby: number | null, cards: BoardCard[], card: BoardCard | null): boolean {
    const hint = this.dropHint();
    const dragging = this.draggingTeamId();
    if (!hint || !dragging || hint.lobby !== lobby || lobby === null) return false;
    const others = cards.filter(c => c.team.teamId !== dragging);
    const index = card ? others.findIndex(c => c.team.teamId === card.team.teamId) : others.length;
    return index === hint.index && card?.team.teamId !== dragging;
  }

  async onDrop(event: DragEvent, lobby: number | null): Promise<void> {
    event.preventDefault();
    const drag = this.drag;
    const hint = this.dropHint();
    this.dropHint.set(null);
    this.draggingTeamId.set(null);
    if (!drag) return;
    drag.dropped = true;
    const cards = lobby === null ? [] : (this.layout()?.lobbies[lobby - 1]?.cards ?? []);
    const index = hint && hint.lobby === lobby ? hint.index : cards.length;
    await this.sendMove(drag.teamId, lobby, cards, index, drag.claim);
  }

  /** The "Move to" menu on each card: to the bottom of that lobby. */
  async moveTo(card: BoardCard, value: string): Promise<void> {
    const lobby = value === '' ? null : Number(value);
    if (lobby === card.lobby) return;
    const cards = lobby === null ? [] : (this.layout()?.lobbies[lobby - 1]?.cards ?? []);
    await this.sendMove(card.team.teamId, lobby, cards, cards.length, Promise.resolve(true));
  }

  private async sendMove(teamId: string, lobby: number | null, cards: BoardCard[], index: number, claim: Promise<boolean>): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    const spot = lobby === null ? { afterTeamId: null, beforeTeamId: null, rank: 0 } : dropSpot(cards, teamId, index);
    const current = this.layout()
      ?.lobbies.flatMap(column => column.cards)
      .find(card => card.team.teamId === teamId);
    if (lobby === null && !current) {
      // Already unsorted.
      this.releaseDrag();
      return;
    }
    const move: SentMove = {
      teamId,
      lobby,
      rank: spot.rank,
      confirmed: null,
      sentAt: Date.now(),
    };
    this.sent.update(moves => [...moves.filter(m => m.teamId !== teamId), move]);
    this.error.set(null);

    if (!(await claim)) {
      this.sent.update(moves => moves.filter(m => m !== move));
      return;
    }
    const result = await this.board.move(boardId, teamId, lobby, spot.afterTeamId, spot.beforeTeamId);
    if (!result.ok) {
      this.sent.update(moves => moves.filter(m => m !== move));
      this.error.set(result.error);
      return;
    }
    if (!result.value.moved) {
      this.sent.update(moves => moves.filter(m => m !== move));
      return;
    }
    // Keep showing it until the stream has it where the server put it.
    this.sent.update(moves =>
      moves.map(m =>
        m === move
          ? {
              ...m,
              rank: result.value.rank ?? m.rank,
              confirmed: { lobby: result.value.lobby, rank: result.value.rank },
            }
          : m,
      ),
    );
  }

  private releaseDrag(): void {
    const boardId = this.boardId();
    const drag = this.drag;
    if (!boardId || !drag) return;
    void drag.claim.then(held => {
      if (held) void this.board.release(boardId, drag.teamId);
    });
  }

  // ---- Board actions --------------------------------------------------------

  /** Head of League only; the server checks it too. */
  async setLobbyCount(lobbyCount: number): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    const result = await this.run(() => this.board.setLobbyCount(boardId, lobbyCount));
    if (result?.changed) {
      this.confirming.set(null);
      this.notice.set(`${result.lobbyCount} ${result.lobbyCount === 1 ? 'lobby' : 'lobbies'} for this round.`);
    }
  }

  async seed(): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    this.confirming.set(null);
    this.sent.set([]);
    const seeded = await this.run(() => this.board.seed(boardId));
    if (seeded) {
      this.notice.set(
        `Seeded ${seeded.placed} accepted teams by ELO into ${seeded.lobbyCount} ${seeded.lobbyCount === 1 ? 'lobby' : 'lobbies'}.` +
          (seeded.left > 0 ? ` ${seeded.left} didn't fit and stay unsorted.` : '') +
          ' Adjust by hand from here.',
      );
    }
  }

  async publish(): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    this.confirming.set(null);
    const result = await this.run(() => this.board.publish(boardId));
    if (result) {
      this.notice.set(
        result.unsorted > 0
          ? `Lobbies published. ${result.unsorted} accepted ${result.unsorted === 1 ? 'team was' : 'teams were'} left unsorted.`
          : 'Lobbies published.',
      );
    }
  }

  async reopen(): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    await this.run(() => this.board.reopen(boardId), 'Reopened: this round is a draft again.');
  }

  /** Starts the next placement day, or the final divisions, as a copy of this round. */
  async startRound(kind: LobbyRoundKind): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId) return;
    this.confirming.set(null);
    const started = await this.run(() => this.board.startRound(seasonId, kind));
    if (started) {
      await this.openSeason(seasonId, started.round);
      this.notice.set(`${started.label} started with ${started.copied} teams where they were. Move teams by the results.`);
    }
  }

  async undo(entry: LiveLogEntry): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    await this.run(() => this.board.undo(boardId, entry.id));
  }

  /** Moves a team between accepted and waitlisted. Where it sits doesn't change. */
  async toggleWaitlist(card: BoardCard): Promise<void> {
    const boardId = this.boardId();
    if (!boardId) return;
    const waitlisted = !card.team.waitlisted;
    const result = await this.run(() => this.board.setWaitlisted(boardId, card.team.teamId, waitlisted));
    if (!result) return;
    this.view.update(view =>
      view
        ? {
            ...view,
            teams: view.teams.map(team =>
              team.teamId === card.team.teamId ? { ...team, reviewStatus: result.reviewStatus, waitlisted } : team,
            ),
          }
        : view,
    );
    this.notice.set(`${card.team.teamName} ${waitlisted ? 'moved to the waitlist' : 'accepted'}.`);
  }

  /** Head of League (manage_seasons) sets the lobby count, publishes, reopens and starts rounds; core checks it too. */
  canPublish(): boolean {
    return this.auth.can('manage_seasons');
  }

  canToggleWaitlist(card: BoardCard): boolean {
    return (
      !!this.view()?.requiresAcceptance &&
      card.team.teamStatus !== 'dropped' &&
      (card.team.reviewStatus === 'accepted' || card.team.reviewStatus === 'waitlisted')
    );
  }

  /** For a team on the waitlist: the lobby its ELO fits best, as a hint for filling a spot. */
  fitsLobby(card: BoardCard): number | null {
    const layout = this.layout();
    return layout ? closestLobby(card.team, layout.lobbies) : null;
  }

  setExportLobby(value: string): void {
    this.exportLobby.set(value === '' ? null : Number(value));
  }

  private exportTable(): {
    rows: string[][];
    teams: number;
    name: string;
  } | null {
    const layout = this.layout();
    if (!layout) return null;
    const lobby = this.exportLobby();
    const rows = exportRows(layout.lobbies, lobby);
    const season = this.seasonName() || 'season';
    return {
      rows: [EXPORT_HEADERS, ...rows],
      teams: rows.length,
      name: lobby === null ? `${season} lobbies` : `${season} lobby ${lobby}`,
    };
  }

  /** Copies the lobbies as tab-separated rows, which paste into Google Sheets as cells. */
  async copyExport(): Promise<void> {
    const table = this.exportTable();
    if (!table) return;
    try {
      await navigator.clipboard.writeText(toTsv(table.rows));
      this.notice.set(`Copied ${table.teams} teams (${table.name}). Paste into the sheet.`);
    } catch {
      this.error.set('The browser blocked copying; use Download instead');
    }
  }

  downloadExport(): void {
    const table = this.exportTable();
    if (!table) return;
    const blob = new Blob([toCsv(table.rows)], {
      type: 'text/csv;charset=utf-8',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${table.name.replace(/\s+/g, '-').toLowerCase()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.notice.set(`Downloaded ${table.teams} teams (${table.name}).`);
  }

  private async run<T>(action: () => Promise<{ ok: true; value: T } | { ok: false; error: string }>, success?: string): Promise<T | null> {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    const result = await action();
    this.busy.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return null;
    }
    if (success) this.notice.set(success);
    return result.value;
  }

  // ---- Display ---------------------------------------------------------------

  elo(card: BoardCard): string {
    const elo = card.team.combinedElo;
    if (elo === null) return '—';
    return (card.team.eloKnown < 3 ? '~' : '') + elo.toLocaleString();
  }

  eloTitle(card: BoardCard): string {
    const known = card.team.eloKnown;
    return known === 3
      ? 'Combined ELO of the three players'
      : known === 0
        ? 'No player on this team has an ELO yet'
        : `Only ${known} of 3 players have an ELO; scaled up to three`;
  }

  players(card: BoardCard): string {
    return card.team.players.map(player => player.displayName).join(' · ');
  }

  prevDivisions(card: BoardCard): string[] {
    const divisions = card.team.players
      .map(player => player.prevSeasonDivision?.trim())
      .filter((division): division is string => !!division && !/^(n\/?a|none|-)$/i.test(division));
    return [...new Set(divisions)];
  }

  flag(card: BoardCard): string | null {
    const team = card.team;
    if (team.teamStatus === 'dropped') return 'Dropped';
    if (team.eligible) return null;
    if (!team.reviewStatus) return 'No application';
    return {
      pending: 'Not reviewed',
      waitlisted: 'Waitlisted',
      rejected: 'Not accepted',
      accepted: null,
    }[team.reviewStatus];
  }

  private matching(cards: BoardCard[]): BoardCard[] {
    const query = this.filter().trim().toLowerCase();
    if (!query) return cards;
    return cards.filter(
      card =>
        card.team.teamName.toLowerCase().includes(query) ||
        card.team.players.some(player => player.displayName.toLowerCase().includes(query)),
    );
  }

  ago(iso: string): string {
    return timeAgo(iso, this.now());
  }

  trackCard(_index: number, card: BoardCard): string {
    return card.team.teamId;
  }
}
