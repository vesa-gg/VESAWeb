import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterModule, type ParamMap } from '@angular/router';
import type { LobbyBoardLive, LobbyBoardLogEntry, LobbyBoardSeasonTeams, LobbyBoardTeam, LobbyBoardView } from '@vesa-gg/core/web';
import { environment } from '../../../environments/environment';
import type { ReviewBoardRow } from '../../admin/application-review';
import { CommentDrafts } from '../../admin/comment-drafts';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import { LobbyBoardService } from '../../admin/lobby-board.service';
import { LobbyMovesService } from '../../admin/lobby-moves.service';
import type { LiveState } from '../../admin/live-connection.service';
import {
  LIST_LABELS,
  LOBBY_SIZE,
  buildLayout,
  closestLobby,
  describeLogEntry,
  divisionLabel,
  dropIndex,
  isPlaceable,
  liveClaims,
  ordinal,
  plural,
  timeAgo,
  undoableIds,
  type BoardCard,
  type BoardLayout,
  type LobbyColumn,
} from '../../admin/lobby-board-layout';
import { OpenApplicationService } from '../../admin/open-application.service';
import type { SeasonRecord } from '../../admin/season-form';
import { AuthService } from '../../auth/auth.service';
import { ApplicationReviewComponent } from '../../components/application-review/application-review.component';
import { LobbyCardComponent } from './lobby-card.component';
import { LobbyCopyComponent } from './lobby-copy.component';
import { LobbyEditorComponent, type RunBoardAction } from './lobby-editor.component';
import { MoveMenuComponent, type MoveTarget } from './move-menu.component';
import { SidewaysScrollComponent } from './sideways-scroll.component';

/** The panel open under the toolbar. */
type Panel = 'seed' | 'seed-division' | 'publish' | 'export' | 'lobbies' | 'round' | 'roles';

const CLOCK_TICK_MS = 5000;

interface CardContext {
  card: BoardCard;
  /** Null on the lists. */
  column: LobbyColumn | null;
}

/** Type-checks the board's card template and what it's given: a plain <ng-template> takes and gives `any`. */
@Directive({ selector: 'ng-template[cardTemplate]', exportAs: 'cardTemplate' })
export class CardTemplateDirective {
  readonly ref = inject<TemplateRef<CardContext>>(TemplateRef);

  static ngTemplateContextGuard(_directive: CardTemplateDirective, _context: unknown): _context is CardContext {
    return true;
  }
}

/**
 * League lobby board: league admins sort a season's teams into lobbies by
 * skill, the strongest first, together and live. Rules:
 * docs/specs/lobby-board.md in core.
 *
 * Writes go through the Worker (core checks the permissions) and changes come
 * back over its live connection. This page only decides what to show.
 *
 * Review opens the review page's own modal over the board.
 */
@Component({
  selector: 'app-admin-lobbies',
  imports: [
    RouterModule,
    NgTemplateOutlet,
    ApplicationReviewComponent,
    CardTemplateDirective,
    LobbyCardComponent,
    LobbyCopyComponent,
    LobbyEditorComponent,
    MoveMenuComponent,
    SidewaysScrollComponent,
  ],
  providers: [CommentDrafts, LobbyMovesService, OpenApplicationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-lobbies.component.html',
  styleUrls: ['./lobby-controls.css', './admin-lobbies.component.css'],
})
export class AdminLobbiesComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(LobbyBoardService);
  private readonly seasonsApi = inject(LeagueSeasonApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The team being dragged, and the moves made here that the live board doesn't have yet. */
  readonly moves = inject(LobbyMovesService);
  /** The application open in the review modal. */
  readonly review = inject(OpenApplicationService);

  /** Off until players' ELO is in the database: then nothing on the board shows or uses it. */
  readonly showElo = environment.features.lobbySeedByElo;
  /** Teams whose conflicts are shown in full, for phones, which can't hover. */
  readonly openConflicts = signal<ReadonlySet<string>>(new Set());
  readonly lobbySize = LOBBY_SIZE;
  readonly listLabels = LIST_LABELS;
  readonly describe = describeLogEntry;
  readonly divisionLabel = divisionLabel;
  readonly plural = plural;

  readonly authReady = signal(false);
  readonly seasons = signal<SeasonRecord[]>([]);
  readonly seasonId = signal<string | null>(null);
  readonly board = signal<LobbyBoardLive | null>(null);
  readonly season = signal<LobbyBoardSeasonTeams | null>(null);
  readonly live = signal<LiveState>({ state: 'connecting' });
  readonly loading = signal(false);
  /** Actions the server hasn't answered yet: they can overlap. */
  private readonly running = signal(0);
  readonly busy = computed(() => this.running() > 0);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly filter = signal('');
  readonly panel = signal<Panel | null>(null);
  readonly dropHint = signal<{ lobbyId: string | null; index: number } | null>(null);
  private readonly clock = signal(Date.now());
  /** Server time minus this browser's, from the last load, for judging claim expiry. */
  private clockOffset = 0;

  private readonly now = computed(() => this.clock() + this.clockOffset);
  readonly published = computed(() => this.board()?.status === 'published');
  /** Head of League: lobbies, publishing, reopening and starting rounds. Core checks it too. */
  readonly isHead = computed(() => this.auth.can('manage_seasons'));
  readonly canReview = computed(() => this.auth.can('league_application_reviewer'));
  /** The latest round, when the one on screen is an earlier one. By round order, not by which started first. */
  readonly laterRound = computed(() => {
    const board = this.board();
    const latest = board?.rounds.at(-1);
    return board && latest && latest.boardId !== board.boardId ? latest : null;
  });
  /**
   * The round Head of League can start from the one on screen: the one it
   * copies, once published. A placement day added late can also be started
   * from the latest round, which is what the page opens and may be a draft.
   */
  readonly nextRound = computed(() => {
    const board = this.board();
    const next = board?.nextRound;
    if (!next?.copies || !this.isHead()) return null;
    const onSource = next.copies.boardId === board!.boardId;
    return (onSource && this.published()) || (!onSource && next.late && !this.laterRound())
      ? { ...next, copies: next.copies }
      : null;
  });
  /** The same list until one is made, released or runs out, so the clock alone doesn't lay the board out again. */
  private readonly claims = computed(() => liveClaims(this.board()?.claims ?? [], this.now()), {
    equal: (a, b) => a.length === b.length && a.every((claim, i) => claim === b[i]),
  });
  readonly layout = linkedSignal<{ board: LobbyBoardLive; season: LobbyBoardSeasonTeams } | null, BoardLayout | null>({
    source: () => {
      const board = this.board();
      const season = this.season();
      return board && season && { board, season };
    },
    computation: (shown, previous) =>
      shown &&
      buildLayout(
        shown.season.teams,
        shown.board.lobbies,
        shown.board.placements,
        this.claims(),
        this.moves.sent(),
        this.auth.session()?.discordId ?? null,
        previous?.value,
      ),
  }).asReadonly();
  /** The lists beside the board. Without an application form there are only Unsorted and Dropped. */
  readonly lists = computed(() => {
    const layout = this.layout();
    if (!layout) return [];
    const keys = this.season()?.takesApplications
      ? (['unsorted', 'waitlist', 'pending', 'rejected', 'dropped'] as const)
      : (['unsorted', 'dropped'] as const);
    return keys.map((key) => ({
      key,
      total: layout.lists[key].length,
      cards: this.matching(layout.lists[key]),
      /** Teams that can't be placed are folded away. */
      folded: !isPlaceable(key),
    }));
  });
  /** The teams to show in each lobby. Counts, averages and drops go by all of its teams. */
  readonly lobbies = computed(() =>
    (this.layout()?.lobbies ?? []).map((column) => ({ column, cards: this.matching(column.cards) })),
  );
  readonly unsortedCount = computed(() => this.layout()?.lists.unsorted.length ?? 0);
  readonly placedCount = computed(
    () => this.layout()?.lobbies.reduce((sum, column) => sum + column.cards.length, 0) ?? 0,
  );
  readonly undoable = computed(() => {
    const board = this.board();
    return board?.status === 'draft' ? undoableIds(board.log, board.placements) : new Set<string>();
  });
  /** What the copy panel has open. Only a published round has a /role-assign list. */
  readonly copyPanel = computed(() => {
    const panel = this.panel();
    return panel === 'export' || (panel === 'roles' && this.published()) ? panel : null;
  });
  private readonly copier = viewChild(LobbyCopyComponent);
  readonly liveLabel = computed(() => {
    switch (this.live().state) {
      case 'live':
        return 'Live';
      case 'connecting':
        return 'Connecting…';
      case 'reconnecting':
        return 'Reconnecting…';
      case 'stopped':
        return 'Not live';
    }
  });
  /** Why the board may be out of date. */
  readonly liveProblem = computed(() => {
    const live = this.live();
    if (live.state === 'reconnecting') {
      return `${live.reason}. The board may be out of date; reconnecting…`;
    }
    return live.state === 'stopped' ? `${live.reason}. The board no longer updates by itself.` : null;
  });

  /** The review list's rows. As there, a team that dropped out has none. */
  private readonly reviewRows = computed(
    () =>
      this.season()?.teams.flatMap(({ teamStatus, review }) => (review && teamStatus !== 'dropped' ? [review] : [])) ?? null,
  );
  /** The teams shown in the open one's lobby or list, for Previous and Next: wherever it is by now. */
  private readonly reviewOrder = computed(() => {
    const layout = this.layout();
    const teamId = this.review.selectedTeamId();
    if (!layout || !teamId) return null;
    const groups = [...layout.lobbies.map(({ cards }) => cards), ...Object.values(layout.lists)];
    const cards = groups.find((group) => group.some(({ team }) => team.teamId === teamId));
    return cards ? this.matching(cards).flatMap(({ team }) => (team.reviewStatus ? [team] : [])) : null;
  });

  /**
   * Where the drop marker goes: before a team, or at the lobby's end for null.
   * A spot next to a team the search hides shows at the next team it doesn't.
   */
  readonly marker = computed(() => {
    const hint = this.dropHint();
    const teamId = this.moves.draggingTeamId();
    const column = hint && teamId && this.layout()?.lobbies.find(({ lobbyId }) => lobbyId === hint.lobbyId);
    if (!column) return null;
    const others = column.cards.filter(({ team }) => team.teamId !== teamId);
    return { lobbyId: column.lobbyId, before: this.matching(others.slice(hint.index))[0]?.team.teamId ?? null };
  });
  /** For teams on the waitlist: the lobby their ELO fits best, as a hint for filling a spot. */
  readonly nearLobby = computed(() => {
    const { lists, lobbies } = this.layout() ?? { lists: null, lobbies: [] };
    const waiting = this.showElo && lists ? lists.waitlist : [];
    return new Map(waiting.map(({ team }) => [team.teamId, closestLobby(team, lobbies)?.name ?? null]));
  });

  private readonly menu = viewChild(MoveMenuComponent);
  /** The team the move menu was last opened for, and the button that opened it. */
  readonly moving = signal<{ teamId: string; button: HTMLElement } | null>(null);
  private readonly movingCard = computed(() => {
    const layout = this.layout();
    const teamId = this.moving()?.teamId;
    if (!layout || !teamId) return null;
    const isIt = ({ team }: BoardCard) => team.teamId === teamId;
    const column = layout.lobbies.find(({ cards }) => cards.some(isIt)) ?? null;
    const card = (column ? column.cards : Object.values(layout.lists).flat()).find(isIt);
    return card && this.canMove(card) ? { card, column } : null;
  });
  /** What the move menu offers; null closes it. */
  readonly moveTarget = computed<MoveTarget | null>(() => {
    const at = this.movingCard();
    if (!at) return null;
    const { card, column } = at;
    return {
      teamName: card.team.teamName,
      place: column ? `${ordinal(column.cards.indexOf(card) + 1)} of ${column.cards.length} in ${column.name}` : this.listLabel(card),
      // A rejected or dropped team can only go back to its list.
      steps: column && isPlaceable(card.list) ? { up: !!this.neighbour(column, card, -1), down: !!this.neighbour(column, card, 1) } : null,
      spots: [
        ...this.moveOptions(card).map(({ lobbyId, name }) => ({ id: lobbyId, name, current: lobbyId === card.lobbyId })),
        { id: null, name: this.listLabel(card), current: card.lobbyId === null },
      ],
    };
  });

  private stopLive: (() => void) | null = null;
  /** Bumped on every load, so slow answers for an earlier one are dropped. */
  private loadId = 0;
  /** The Nhost user the page is loaded for. */
  private loadedFor: string | null = null;

  constructor() {
    const timer = setInterval(() => {
      this.clock.set(Date.now());
      this.moves.expire();
    }, CLOCK_TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.loadId++;
      this.stopLive?.();
    });
    this.moves.attach({ board: this.board, layout: this.layout, showError: (error) => this.error.set(error) });
    this.review.attach({
      live: this.live,
      rows: this.reviewRows,
      order: this.reviewOrder,
      outsideOrder: 'Not in the current search',
      address: () => ({
        season: this.seasonId(),
        // Without a round, the address means the latest.
        round: this.laterRound() ? this.board()!.round : null,
      }),
      teamName: (teamId) => this.teamOf(teamId)?.teamName,
      rowOf: (teamId) => this.teamOf(teamId)?.review ?? undefined,
      showRow: (row) => this.showReview(row.teamId, row),
      showCommentCount: (teamId, commentCount) => {
        const row = this.teamOf(teamId)?.review;
        if (row) this.showReview(teamId, { ...row, commentCount });
      },
      focusTeam: (teamId) =>
        this.host.nativeElement.querySelector<HTMLElement>(`[data-review="${teamId}"]`)?.focus({ preventScroll: true }),
    });
    // Back, Forward and links to a team; the page's own moves change it first.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.onAddress(params));
    void this.auth.ready.then(() => this.authReady.set(true));
    // An effect stops with the page, so leaving before the session is restored loads nothing.
    effect(() => {
      const userId = this.authReady() ? this.auth.userId() : null;
      untracked(() => this.onUserChange(userId));
    });
  }

  signIn(): void {
    this.auth.signIn(this.router.url);
  }

  // ---- Loading ----------------------------------------------------------

  /** Nothing anyone loaded stays on the page, or in memory, once they've signed out. */
  private onUserChange(userId: string | null): void {
    if (userId === this.loadedFor) return;
    this.loadedFor = userId;
    this.clearBoard();
    this.review.reset();
    this.seasons.set([]);
    this.seasonId.set(null);
    if (userId) void this.start();
  }

  private clearBoard(): void {
    this.loadId++;
    this.stopLive?.();
    this.stopLive = null;
    this.live.set({ state: 'connecting' });
    this.board.set(null);
    this.season.set(null);
    this.moves.reset();
    this.dropHint.set(null);
    this.filter.set('');
    this.error.set(null);
    this.notice.set(null);
    this.loading.set(false);
    this.openPanel(null);
  }

  private async start(): Promise<void> {
    const load = this.loadId;
    this.loading.set(true);
    const result = await this.seasonsApi.listSeasons();
    if (load !== this.loadId) return;
    this.loading.set(false);
    if (result.source !== 'live') {
      this.error.set(result.reason);
      return;
    }
    const seasons = [...result.seasons].sort((a, b) => b.startDate.localeCompare(a.startDate));
    this.seasons.set(seasons);
    const params = this.route.snapshot.queryParamMap;
    const wanted = seasons.find((season) => season.id === params.get('season'));
    const season = wanted ?? seasons[0];
    if (season) {
      await this.openBoard(season.id, wanted ? Number(params.get('round')) || null : null);
    } else {
      this.error.set('There are no league seasons yet');
    }
  }

  /** Asks first when it would lose a review or comment that isn't saved. */
  changeSeason(select: HTMLSelectElement): void {
    if (this.review.canLeave()) void this.openBoard(select.value);
    else select.value = this.seasonId() ?? '';
  }

  /** Opens a round, the latest when `round` is null. An open review stays, unless the season changes. */
  async openBoard(seasonId: string, round: number | null = null): Promise<void> {
    this.clearBoard();
    if (seasonId !== this.seasonId()) this.review.reset();
    const load = this.loadId;
    this.seasonId.set(seasonId);
    this.loading.set(true);
    const result = await this.api.load(seasonId, round);
    if (load !== this.loadId) return;
    this.loading.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    const view = result.value;
    this.showView(view);
    const team = this.canReview() ? this.route.snapshot.queryParamMap.get('team') : null;
    if (team && team !== this.review.selectedTeamId()) void this.review.openFromAddress(team);
    else void this.review.syncUrl(true);
    this.stopLive = this.api.live(seasonId, view.boardId, {
      board: (board) => this.onLiveBoard(board),
      teams: (season) => this.onLiveTeams(season),
      state: (state) => this.live.set(state),
    });
  }

  openRound(round: number): void {
    const seasonId = this.seasonId();
    if (seasonId) void this.openBoard(seasonId, round);
  }

  /** Loads the round on screen again. */
  reload(): void {
    const seasonId = this.seasonId();
    if (seasonId) void this.openBoard(seasonId, this.board()?.round ?? null);
  }

  private showView(view: LobbyBoardView): void {
    this.clockOffset = new Date(view.serverTime).getTime() - Date.now();
    this.board.set(view);
    this.season.set(view);
  }

  private onLiveBoard(board: LobbyBoardLive): void {
    this.board.set(board);
    this.moves.confirm(board);
  }

  private onLiveTeams(season: LobbyBoardSeasonTeams): void {
    this.season.set(season);
    this.review.dropDrafts(this.reviewRows() ?? []);
    this.review.refreshOpenApplication();
  }

  // ---- The review modal -------------------------------------------------

  private teamOf(teamId: string): LobbyBoardTeam | undefined {
    return this.season()?.teams.find((team) => team.teamId === teamId);
  }

  /** Shows a review saved here at once: the live board can be a moment behind, or off. */
  private showReview(teamId: string, review: ReviewBoardRow): void {
    this.season.update(
      (season) =>
        season && {
          ...season,
          teams: season.teams.map((team) =>
            team.teamId === teamId
              ? { ...team, review, reviewStatus: review.reviewStatus, affinityScore: review.vesaAffinityScore }
              : team,
          ),
        },
    );
  }

  /** Follows the address when something else changed it: Back, Forward or a link. */
  private onAddress(params: ParamMap): void {
    const team = params.get('team');
    const open = this.review.selectedTeamId();
    if (team === open) return;
    // Until the board has loaded there's nothing to open it over; loading it looks at the address again.
    if (team && (this.loading() || !this.board() || !this.canReview())) return;
    const season = params.get('season');
    const moved = !!team && !!season && season !== this.seasonId();
    if (moved ? !this.review.canLeave() : !this.review.canLeaveApplication()) {
      void this.review.syncUrl();
      return;
    }
    // Forward to a team that was opened in another season or round.
    if (team && (moved || (Number(params.get('round')) || null) !== (this.laterRound() ? this.board()!.round : null))) {
      void this.openBoard(season ?? this.seasonId()!, Number(params.get('round')) || null);
      return;
    }
    if (team) void this.review.openTeam(team);
    else if (open) this.review.closeModal(open);
  }

  /** Asks before throwing away a review or comment that isn't saved. */
  canLeave(): boolean {
    return this.review.canLeave();
  }

  // ---- Moving teams -----------------------------------------------------

  canMove(card: BoardCard): boolean {
    return !this.published() && !card.heldBy && (isPlaceable(card.list) || card.lobbyId !== null);
  }

  /** The lobbies a card's move menu offers: none for a rejected or dropped team but the one it's in. */
  moveOptions(card: BoardCard): LobbyColumn[] {
    const lobbies = this.layout()?.lobbies ?? [];
    return isPlaceable(card.list) ? lobbies : lobbies.filter((lobby) => lobby.lobbyId === card.lobbyId);
  }

  onDragStart(event: DragEvent, card: BoardCard): void {
    if (!this.canMove(card)) {
      event.preventDefault();
      return;
    }
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', card.team.teamId);
      event.dataTransfer.effectAllowed = 'move';
    }
    this.moves.pickUp(card.team);
  }

  onDragEnd(): void {
    this.dropHint.set(null);
    this.moves.putBack();
  }

  /** Over a card in a lobby: before it in the top half, after it in the bottom half. */
  onCardDragOver(event: DragEvent, column: LobbyColumn | null, target: BoardCard): void {
    // Over a card in a list, the list itself is the target.
    const dragged = this.moves.draggingTeamId();
    if (!dragged || !column) return;
    event.preventDefault();
    event.stopPropagation();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const topHalf = event.clientY - box.top < box.height / 2;
    this.setHint(column.lobbyId, dropIndex(column.cards, dragged, target.team.teamId, topHalf));
  }

  /** Over a lobby's empty space: the bottom of it. Over the lists: back to its own. */
  onColumnDragOver(event: DragEvent, column: LobbyColumn | null): void {
    const dragged = this.moves.draggingTeamId();
    if (!dragged) return;
    event.preventDefault();
    const others = column?.cards.filter((card) => card.team.teamId !== dragged) ?? [];
    this.setHint(column?.lobbyId ?? null, others.length);
  }

  private setHint(lobbyId: string | null, index: number): void {
    const hint = this.dropHint();
    if (!hint || hint.lobbyId !== lobbyId || hint.index !== index) this.dropHint.set({ lobbyId, index });
  }

  async onDrop(event: DragEvent, column: LobbyColumn | null): Promise<void> {
    event.preventDefault();
    const hint = this.dropHint();
    this.dropHint.set(null);
    const index = hint && column && hint.lobbyId === column.lobbyId ? hint.index : (column?.cards.length ?? 0);
    await this.moves.drop(column, index);
  }

  /**
   * Says which card the menu is for; the button's popovertarget then opens or
   * closes it. Another card's button doesn't count as a click outside the
   * open menu, so that one is closed here first, or it would only be shut.
   */
  openMenu(card: BoardCard, button: HTMLElement): void {
    const { teamId } = card.team;
    if (this.moving()?.teamId !== teamId) this.menu()?.close();
    this.moving.set({ teamId, button });
  }

  /** One place up or down its lobby, past the next team shown. */
  async stepTeam(by: 1 | -1): Promise<void> {
    const at = this.movingCard();
    if (!at?.column) return;
    const { column, card } = at;
    const next = this.neighbour(column, card, by);
    if (next) await this.moves.moveNext(card.team.teamId, column, dropIndex(column.cards, card.team.teamId, next.team.teamId, by < 0));
  }

  /** To the bottom of a lobby, or back to its list for null. */
  async moveTeam(lobbyId: string | null): Promise<void> {
    const at = this.movingCard();
    const column = this.layout()?.lobbies.find((lobby) => lobby.lobbyId === lobbyId) ?? null;
    if (!at || (column?.lobbyId ?? null) !== lobbyId) return;
    const { teamId } = at.card.team;
    const sent = this.moves.moveNext(teamId, column, column?.cards.length ?? 0);
    // The card is drawn again in its new place, without the focus its button had.
    afterNextRender(
      () => {
        if (document.activeElement === document.body) {
          this.host.nativeElement.querySelector<HTMLElement>(`[data-move="${teamId}"]`)?.focus({ preventScroll: true });
        }
      },
      { injector: this.injector },
    );
    await sent;
  }

  private neighbour(column: LobbyColumn, card: BoardCard, by: 1 | -1): BoardCard | undefined {
    const shown = this.matching(column.cards);
    const at = shown.indexOf(card);
    return at < 0 ? undefined : shown[at + by];
  }

  async undo(entry: LobbyBoardLogEntry): Promise<void> {
    await this.run((boardId) => this.api.undo(boardId, entry.id));
  }

  // ---- The round ----------------------------------------------------------

  openPanel(panel: Panel | null): void {
    this.panel.set(panel);
  }

  togglePanel(panel: Panel): void {
    this.openPanel(this.panel() === panel ? null : panel);
  }

  async seed(): Promise<void> {
    this.openPanel(null);
    const seeded = await this.run((boardId) => this.api.seed(boardId));
    if (seeded) this.showSeeded(seeded, 'ELO', seeded.noElo, 'no ELO');
  }

  async seedByDivision(): Promise<void> {
    this.openPanel(null);
    const seeded = await this.run((boardId) => this.api.seedByDivision(boardId));
    if (seeded) this.showSeeded(seeded, 'previous division', seeded.noReturning, 'no returning players');
  }

  private showSeeded(
    seeded: { placed: number; added: number; left: number; lobbyCount: number },
    by: string,
    leftOut: number,
    without: string,
  ): void {
    this.notice.set(
      `Sorted ${plural(seeded.placed, 'team', 'teams')} by ${by} into ${plural(seeded.lobbyCount, 'lobby', 'lobbies')}, ` +
        `${seeded.added} of them new to a lobby.` +
        (seeded.left > 0 ? ` ${plural(seeded.left, 'accepted or pending team', 'accepted or pending teams')} didn't fit.` : '') +
        (leftOut > 0 ? ` ${plural(leftOut, 'team', 'teams')} with ${without} left for you to place.` : ''),
    );
  }

  async publish(): Promise<void> {
    this.openPanel(null);
    const result = await this.run((boardId) => this.api.publish(boardId));
    if (!result) return;
    this.notice.set(
      `Published with ${plural(result.placed, 'team', 'teams')}.` +
        (result.unsorted > 0
          ? ` ${plural(result.unsorted, 'accepted team is', 'accepted teams are')} still unsorted.`
          : ''),
    );
  }

  async reopen(): Promise<void> {
    if (await this.run((boardId) => this.api.reopen(boardId))) this.notice.set('Reopened: this round is a draft again.');
  }

  /** Starts the next placement day, or the final divisions, as a copy of the round before it. */
  async startRound(): Promise<void> {
    const seasonId = this.seasonId();
    if (!seasonId) return;
    this.openPanel(null);
    const late = this.nextRound()?.late;
    const started = await this.run(() => this.api.startRound(seasonId));
    if (!started || this.seasonId() !== seasonId) return;
    await this.openBoard(seasonId, started.round);
    this.notice.set(
      `${started.label} started with ${plural(started.copied, 'team', 'teams')} where they were.` +
        (started.leftOut.length ? ` Dropped or rejected, so left out: ${started.leftOut.join(', ')}.` : '') +
        (late ? " Later rounds didn't change." : ''),
    );
  }

  /** Opens the /role-assign list for a lobby (null for all) and copies its first part. */
  copyRoles(lobbyId: string | null): void {
    this.openPanel('roles');
    void this.copier()?.copyRoles(lobbyId);
  }

  /** Runs an action on the board on screen and shows why it failed. Null then, or when another board opened meanwhile. */
  readonly run: RunBoardAction = async (action) => {
    const boardId = this.board()?.boardId;
    if (!boardId) return null;
    const load = this.loadId;
    this.running.update((n) => n + 1);
    this.error.set(null);
    this.notice.set(null);
    const result = await action(boardId).finally(() => this.running.update((n) => n - 1));
    // Another round or season is on screen now.
    if (load !== this.loadId) return null;
    if (result.ok) return result.value;
    this.error.set(result.error);
    return null;
  };

  private lastInOrder: Promise<unknown> = Promise.resolve();

  /** Waits for the ones before it, so the latest is the one that stays. Dropped once another board opens. */
  readonly runInOrder: RunBoardAction = (action) => {
    const boardId = this.board()?.boardId;
    const result = this.lastInOrder.then(() => (this.board()?.boardId === boardId ? this.run(action) : null));
    this.lastInOrder = result;
    return result;
  };

  // ---- Display --------------------------------------------------------------

  listLabel(card: BoardCard): string {
    return LIST_LABELS[card.list];
  }

  toggleConflicts({ team }: BoardCard): void {
    this.openConflicts.update((open) => {
      const next = new Set(open);
      if (!next.delete(team.teamId)) next.add(team.teamId);
      return next;
    });
  }

  ago(iso: string): string {
    return timeAgo(iso, this.now());
  }

  private matching(cards: BoardCard[]): BoardCard[] {
    const query = this.filter().trim().toLowerCase();
    if (!query) return cards;
    return cards.filter(({ team }) =>
      [team.teamName, ...team.players.map((player) => player.displayName)].some((name) =>
        name.toLowerCase().includes(query),
      ),
    );
  }
}
