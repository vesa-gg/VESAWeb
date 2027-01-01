import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterModule, type ParamMap } from '@angular/router';
import type { BoardLobby, LobbyBoardLive, LobbyBoardLogEntry, LobbyBoardSeasonTeams, LobbyBoardTeam, LobbyBoardView } from '@vesa-gg/core/web';
import { environment } from '../../../environments/environment';
import type { ReviewBoardRow } from '../../admin/application-review';
import { CommentDrafts } from '../../admin/comment-drafts';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import type { LiveState } from '../../admin/live-connection.service';
import {
  LIST_LABELS,
  LOBBY_SIZE,
  MAX_LOBBIES,
  buildLayout,
  closestLobby,
  describeLogEntry,
  divisionLabel,
  dropIndex,
  dropSpot,
  exportTable,
  isPlaceable,
  lobbyCountOptions,
  ordinal,
  plural,
  roleAssignList,
  suggestedLobbyCount,
  teamList,
  timeAgo,
  toCsv,
  toTsv,
  undoableIds,
  type BoardCard,
  type LobbyColumn,
  type PendingMove,
  type RoleAssignList,
} from '../../admin/lobby-board-layout';
import { OpenApplicationService } from '../../admin/open-application.service';
import type { SeasonRecord } from '../../admin/season-form';
import { DIVISIONS, type Division } from '../../admin/season-schedule';
import { AuthService } from '../../auth/auth.service';
import { ApplicationReviewComponent } from '../../components/application-review/application-review.component';
import { REVIEW_STATUS_LABELS } from '../../services/league-application.service';
import { overstatPlayerUrl } from '../../services/league-signup.service';
import { LobbyBoardService, type ApiResult } from '../../services/lobby-board.service';
import { MoveMenuComponent, type MoveTarget } from './move-menu.component';
import { SidewaysScrollComponent } from './sideways-scroll.component';

/** A move sent to the server, shown until the live board has it. */
interface SentMove extends PendingMove {
  /** Where the server put it, once it answered. */
  confirmed: { lobbyId: string | null; rank: number | null } | null;
  sentAt: number;
}

/** The panel open under the toolbar. */
type Panel = 'seed' | 'seed-division' | 'publish' | 'export' | 'lobbies' | 'round' | 'roles';

const CLOCK_TICK_MS = 5000;

/** A player's name on a card is cut after this many characters. */
const NAME_LENGTH = 8;

/** What teams write for an open schedule. Signup saves "Open schedule" when they leave it blank. */
const OPEN_SCHEDULE = /^(open( schedule)?|none|n\/?a|no( conflicts)?|-)[.!]?$/i;
/** Stop showing a sent move after this long even if the live board never confirms it. */
const PENDING_TIMEOUT_MS = 8000;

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
  imports: [RouterModule, NgTemplateOutlet, ApplicationReviewComponent, MoveMenuComponent, SidewaysScrollComponent],
  providers: [CommentDrafts, OpenApplicationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-lobbies.component.html',
  styleUrl: './admin-lobbies.component.css',
})
export class AdminLobbiesComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(LobbyBoardService);
  private readonly seasonsApi = inject(LeagueSeasonApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The application open in the review modal. */
  readonly review = inject(OpenApplicationService);

  /** Off until players' ELO is in the database: then nothing on the board shows or uses it. */
  readonly showElo = environment.features.lobbySeedByElo;
  /** Teams whose conflicts are shown in full, for phones, which can't hover. */
  readonly openConflicts = signal<ReadonlySet<string>>(new Set());
  readonly lobbySize = LOBBY_SIZE;
  readonly maxLobbies = MAX_LOBBIES;
  readonly divisions = DIVISIONS;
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
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly filter = signal('');
  readonly panel = signal<Panel | null>(null);
  /** Which lobby the export or the /role-assign list covers; null for all of them. */
  readonly copyLobbyId = signal<string | null>(null);
  /** The last part of the /role-assign list that was copied, from 0. */
  readonly copiedPart = signal<number | null>(null);
  readonly draggingTeamId = signal<string | null>(null);
  readonly dropHint = signal<{ lobbyId: string | null; index: number } | null>(null);
  private readonly sent = signal<SentMove[]>([]);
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
  readonly layout = computed(() => {
    const board = this.board();
    const season = this.season();
    if (!board || !season) return null;
    return buildLayout(
      season.teams,
      board.lobbies,
      board.placements,
      board.claims,
      this.sent(),
      this.now(),
      this.auth.session()?.discordId ?? null,
    );
  });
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
  /** Teams that signed up and weren't dropped or rejected, for the lobby count table. */
  readonly signedUp = computed(() => this.season()?.teams.filter((team) => isPlaceable(teamList(team))).length ?? 0);
  readonly suggestedCount = computed(() => suggestedLobbyCount(this.season()?.teams ?? []));
  readonly countOptions = computed(() => lobbyCountOptions(this.signedUp(), this.board()?.lobbies.length ?? 1));
  readonly undoable = computed(() => {
    const board = this.board();
    return board?.status === 'draft' ? undoableIds(board.log, board.placements) : new Set<string>();
  });
  private readonly copyLobbies = computed(() => {
    const lobbies = this.layout()?.lobbies ?? [];
    const id = this.copyLobbyId();
    return id === null ? lobbies : lobbies.filter((lobby) => lobby.lobbyId === id);
  });
  readonly copyName = computed(() => (this.copyLobbyId() && this.copyLobbies()[0]?.name) || 'all lobbies');
  readonly roleList = computed<RoleAssignList>(() => roleAssignList(this.copyLobbies()));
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
  /** The menu's last move, for the next to wait for. */
  private menuMoves: Promise<unknown> = Promise.resolve();

  private stopLive: (() => void) | null = null;
  /** Bumped on every load, so slow answers for an earlier one are dropped. */
  private loadId = 0;
  /** The Nhost user the page is loaded for. */
  private loadedFor: string | null = null;
  private drag: { teamId: string; claim: Promise<boolean>; dropped: boolean } | null = null;

  constructor() {
    const timer = setInterval(() => {
      this.clock.set(Date.now());
      this.expireSent();
    }, CLOCK_TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.releaseDrag();
      this.loadId++;
      this.stopLive?.();
    });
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
    this.sent.set([]);
    this.drag = null;
    this.draggingTeamId.set(null);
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
    // Drop sent moves the board now shows where the server put them.
    const placed = new Map(board.placements.map((placement) => [placement.teamId, placement]));
    this.sent.update((moves) =>
      moves.filter(({ teamId, confirmed }) => {
        const now = placed.get(teamId);
        return !confirmed || (now?.lobbyId ?? null) !== confirmed.lobbyId || (now?.rank ?? null) !== confirmed.rank;
      }),
    );
  }

  private onLiveTeams(season: LobbyBoardSeasonTeams): void {
    this.season.set(season);
    this.review.dropDrafts(this.reviewRows() ?? []);
    this.review.refreshOpenApplication();
  }

  private expireSent(): void {
    const cutoff = Date.now() - PENDING_TIMEOUT_MS;
    if (this.sent().some((move) => move.sentAt < cutoff)) {
      this.sent.update((moves) => moves.filter((move) => move.sentAt >= cutoff));
    }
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
    const boardId = this.board()?.boardId;
    if (!boardId || !this.canMove(card)) {
      event.preventDefault();
      return;
    }
    const { teamId, teamName } = card.team;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', teamId);
      event.dataTransfer.effectAllowed = 'move';
    }
    this.draggingTeamId.set(teamId);
    const load = this.loadId;
    const claim = this.api.claim(boardId, teamId).then((result) => {
      if (result.ok && result.value.held) return true;
      // Another round or season is on screen now.
      if (load !== this.loadId) return false;
      this.error.set(result.ok ? `${result.value.claim.claimedByName} is moving ${teamName}` : result.error);
      return false;
    });
    this.drag = { teamId, claim, dropped: false };
  }

  onDragEnd(): void {
    this.draggingTeamId.set(null);
    this.dropHint.set(null);
    if (this.drag && !this.drag.dropped) this.releaseDrag();
    this.drag = null;
  }

  /** Over a card in a lobby: before it in the top half, after it in the bottom half. */
  onCardDragOver(event: DragEvent, column: LobbyColumn | null, target: BoardCard): void {
    // Over a card in a list, the list itself is the target.
    if (!this.drag || !column) return;
    event.preventDefault();
    event.stopPropagation();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const topHalf = event.clientY - box.top < box.height / 2;
    this.setHint(column.lobbyId, dropIndex(column.cards, this.drag.teamId, target.team.teamId, topHalf));
  }

  /** Over a lobby's empty space: the bottom of it. Over the lists: back to its own. */
  onColumnDragOver(event: DragEvent, column: LobbyColumn | null): void {
    const drag = this.drag;
    if (!drag) return;
    event.preventDefault();
    const others = column?.cards.filter((card) => card.team.teamId !== drag.teamId) ?? [];
    this.setHint(column?.lobbyId ?? null, others.length);
  }

  private setHint(lobbyId: string | null, index: number): void {
    const hint = this.dropHint();
    if (!hint || hint.lobbyId !== lobbyId || hint.index !== index) this.dropHint.set({ lobbyId, index });
  }

  /**
   * Whether the drop marker goes before this card, or at the end for null. A
   * spot next to a team the search hides shows at the next team it doesn't.
   */
  hintAt(column: LobbyColumn, card: BoardCard | null): boolean {
    const hint = this.dropHint();
    if (!this.drag || !hint || hint.lobbyId !== column.lobbyId) return false;
    const others = column.cards.filter(({ team }) => team.teamId !== this.drag!.teamId);
    const shown = new Set(this.matching(column.cards));
    return (others.slice(hint.index).find((other) => shown.has(other)) ?? null) === card;
  }

  async onDrop(event: DragEvent, column: LobbyColumn | null): Promise<void> {
    event.preventDefault();
    const drag = this.drag;
    const hint = this.dropHint();
    this.dropHint.set(null);
    this.draggingTeamId.set(null);
    if (!drag) return;
    drag.dropped = true;
    const index = hint && column && hint.lobbyId === column.lobbyId ? hint.index : (column?.cards.length ?? 0);
    await this.sendMove(drag.teamId, column, index, drag.claim);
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
    if (next) await this.sendFromMenu(card, column, dropIndex(column.cards, card.team.teamId, next.team.teamId, by < 0));
  }

  /** To the bottom of a lobby, or back to its list for null. */
  async moveTeam(lobbyId: string | null): Promise<void> {
    const at = this.movingCard();
    const column = this.layout()?.lobbies.find((lobby) => lobby.lobbyId === lobbyId) ?? null;
    if (!at || (column?.lobbyId ?? null) !== lobbyId) return;
    const { teamId } = at.card.team;
    const sent = this.sendFromMenu(at.card, column, column?.cards.length ?? 0);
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

  /** In the order they were made: a quick second press mustn't reach the server before the first. */
  private sendFromMenu(card: BoardCard, column: LobbyColumn | null, index: number): Promise<boolean> {
    const sent = this.sendMove(card.team.teamId, column, index, this.menuMoves.then(() => true));
    this.menuMoves = sent.catch(() => false);
    return sent;
  }

  private neighbour(column: LobbyColumn, card: BoardCard, by: 1 | -1): BoardCard | undefined {
    const shown = this.matching(column.cards);
    const at = shown.indexOf(card);
    return at < 0 ? undefined : shown[at + by];
  }

  private async sendMove(
    teamId: string,
    column: LobbyColumn | null,
    index: number,
    claim: Promise<boolean>,
  ): Promise<boolean> {
    const boardId = this.board()?.boardId;
    if (!boardId) return false;
    if (!column && !this.layout()?.lobbies.some((lobby) => lobby.cards.some((card) => card.team.teamId === teamId))) {
      // Dropped back on the lists without having left them.
      this.releaseDrag();
      return false;
    }
    if (column && column.cards.findIndex((card) => card.team.teamId === teamId) === index) {
      // Dropped where it already is.
      this.releaseDrag();
      return false;
    }
    const load = this.loadId;
    const spot = column
      ? dropSpot(column.cards, teamId, index)
      : { afterTeamId: null, beforeTeamId: null, rank: 0 };
    const lobbyId = column?.lobbyId ?? null;
    const move: SentMove = { teamId, lobbyId, rank: spot.rank, confirmed: null, sentAt: Date.now() };
    const forget = () => this.sent.update((moves) => moves.filter((other) => other !== move));
    this.sent.update((moves) => [...moves.filter((other) => other.teamId !== teamId), move]);
    this.error.set(null);

    const held = await claim;
    // Another round or season is on screen now, so this move is off.
    if (load !== this.loadId) {
      if (held) void this.api.release(boardId, teamId);
      return false;
    }
    if (!held) {
      forget();
      return false;
    }
    const result = await this.api.move(boardId, teamId, lobbyId, spot.afterTeamId, spot.beforeTeamId);
    if (load !== this.loadId) return false;
    if (!result.ok || !result.value.moved) {
      forget();
      if (!result.ok) this.error.set(result.error);
      return false;
    }
    const { rank, lobbyId: confirmedLobby } = result.value;
    const now = this.board()?.placements.find((placement) => placement.teamId === teamId);
    if ((now?.lobbyId ?? null) === confirmedLobby && (now?.rank ?? null) === rank) {
      // The live board was faster than the answer.
      forget();
      return true;
    }
    // Keep showing it until the live board has it where the server put it.
    this.sent.update((moves) =>
      moves.map((other) =>
        other === move ? { ...move, rank: rank ?? move.rank, confirmed: { lobbyId: confirmedLobby, rank } } : other,
      ),
    );
    return true;
  }

  private releaseDrag(): void {
    const boardId = this.board()?.boardId;
    const drag = this.drag;
    if (!boardId || !drag) return;
    void drag.claim.then((held) => {
      if (held) void this.api.release(boardId, drag.teamId);
    });
  }

  async undo(entry: LobbyBoardLogEntry): Promise<void> {
    await this.run((boardId) => this.api.undo(boardId, entry.id));
  }

  // ---- The round ----------------------------------------------------------

  openPanel(panel: Panel | null, lobbyId: string | null = null): void {
    this.panel.set(panel);
    this.copyLobbyId.set(lobbyId);
    this.copiedPart.set(null);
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

  // ---- Lobbies (Head of League) --------------------------------------------

  async setLobbyCount(count: number): Promise<void> {
    await this.run((boardId) => this.api.setLobbyCount(boardId, count));
  }

  async addLobby(afterLobbyId: string | null): Promise<void> {
    await this.run((boardId) => this.api.addLobby(boardId, afterLobbyId));
  }

  renameLobby(lobby: LobbyColumn, input: HTMLInputElement): Promise<void> {
    input.value = input.value.trim();
    return this.editLobby(lobby, input, { name: input.value }, () => this.lobby(lobby).name);
  }

  setDivision(lobby: LobbyColumn, select: HTMLSelectElement): Promise<void> {
    const division = select.value as Division;
    return this.editLobby(lobby, select, { division }, () => this.lobby(lobby).division);
  }

  private lobby(lobby: LobbyColumn): BoardLobby {
    return this.board()?.lobbies.find((other) => other.lobbyId === lobby.lobbyId) ?? lobby;
  }

  /** The last edit of a lobby. Each waits for the one before it, so the latest value is the one that stays. */
  private lastEdit: Promise<void> = Promise.resolve();

  private editLobby(
    lobby: LobbyColumn,
    field: HTMLInputElement | HTMLSelectElement,
    changes: { name?: string; division?: Division },
    saved: () => string,
  ): Promise<void> {
    const boardId = this.board()?.boardId;
    const sent = field.value;
    this.lastEdit = this.lastEdit.then(async () => {
      if (this.board()?.boardId !== boardId) return;
      const result = await this.run((id) => this.api.editLobby(id, lobby.lobbyId, changes));
      // Unless it has been changed again since.
      if (!result && field.value === sent) field.value = saved();
    });
    return this.lastEdit;
  }

  async moveLobby(lobby: LobbyColumn, direction: 'up' | 'down'): Promise<void> {
    await this.run((boardId) => this.api.moveLobby(boardId, lobby.lobbyId, direction));
  }

  async removeLobby(lobby: LobbyColumn): Promise<void> {
    await this.run((boardId) => this.api.removeLobby(boardId, lobby.lobbyId));
  }

  // ---- Copying ------------------------------------------------------------

  private exportTable(): { rows: string[][]; summary: string } {
    const rows = exportTable(this.copyLobbies(), this.showElo);
    return { rows, summary: `${plural(rows.length - 1, 'team', 'teams')} (${this.copyName()})` };
  }

  /** Copies the lobbies as tab-separated rows, which paste into Google Sheets as cells. */
  async copyExport(): Promise<void> {
    const { rows, summary } = this.exportTable();
    if (await this.copy(toTsv(rows), 'use Download CSV instead')) {
      this.notice.set(`Copied ${summary}. Paste into the sheet.`);
    }
  }

  downloadExport(): void {
    const { rows, summary } = this.exportTable();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    link.download =
      `${this.season()?.seasonName} ${this.board()?.label} ${this.copyName()}`
        .replace(/[^\w.]+/g, '-')
        .toLowerCase() + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.notice.set(`Downloaded ${summary}.`);
  }

  /** Opens the /role-assign list for a lobby (null for all) and copies its first part. */
  async copyRoles(lobbyId: string | null): Promise<void> {
    this.openPanel('roles', lobbyId);
    if (this.roleList().parts.length > 0) await this.copyRolePart(0);
  }

  async copyRolePart(index: number): Promise<void> {
    if (await this.copy(this.roleList().parts[index], 'copy the list by hand')) this.copiedPart.set(index);
  }

  private async copy(text: string, instead: string): Promise<boolean> {
    this.error.set(null);
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      this.error.set(`The browser blocked copying; ${instead}`);
      return false;
    }
  }

  private async run<T>(action: (boardId: string) => Promise<ApiResult<T>>): Promise<T | null> {
    const boardId = this.board()?.boardId;
    if (!boardId) return null;
    const load = this.loadId;
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    const result = await action(boardId);
    this.busy.set(false);
    // Another round or season is on screen now.
    if (load !== this.loadId) return null;
    if (result.ok) return result.value;
    this.error.set(result.error);
    return null;
  }

  // ---- Display --------------------------------------------------------------

  statusLabel({ team }: BoardCard): string | null {
    // One word, since cards are narrow. Only this status is longer elsewhere.
    return team.reviewStatus === 'pending' ? 'Pending' : team.reviewStatus && REVIEW_STATUS_LABELS[team.reviewStatus];
  }

  listLabel(card: BoardCard): string {
    return LIST_LABELS[card.list];
  }

  elo({ team }: BoardCard): string {
    if (team.combinedElo === null) return '—';
    return (team.eloKnown < 3 ? '~' : '') + team.combinedElo.toLocaleString();
  }

  eloTitle({ team }: BoardCard): string {
    if (team.eloKnown === 0) return 'No player on this team has an ELO yet';
    return team.eloKnown < 3
      ? `Only ${team.eloKnown} of 3 players have an ELO; scaled up to three`
      : 'Combined ELO of the three players';
  }

  /** The players' names, cut to fit a card, with their Overstat pages. */
  players({ team }: BoardCard): { id: string; name: string; short: string; url: string | null }[] {
    return team.players.map(({ playerId, displayName: name, overstatId }) => {
      const letters = [...name];
      return {
        id: playerId,
        name,
        short: letters.length > NAME_LENGTH ? `${letters.slice(0, NAME_LENGTH).join('').trimEnd()}…` : name,
        url: overstatId ? overstatPlayerUrl(encodeURIComponent(overstatId)) : null,
      };
    });
  }

  prevDivisions({ team }: BoardCard): string[] {
    const divisions = team.players
      .map((player) => player.prevSeasonDivision?.trim())
      .filter((division): division is string => !!division && !/^(n\/?a|none|-)$/i.test(division));
    return [...new Set(divisions)].map((division) => division.replace(/^Division\s*/i, 'Div '));
  }

  returningLabel({ team }: BoardCard): string {
    return plural(team.returningPlayers, 'returning player', 'returning players');
  }

  /** The team's scheduling conflicts in its own words, or null when it has an open schedule. */
  conflicts({ team }: BoardCard): string | null {
    const text = team.teamNoDays?.trim();
    return text && !OPEN_SCHEDULE.test(text) ? text : null;
  }

  toggleConflicts({ team }: BoardCard): void {
    this.openConflicts.update((open) => {
      const next = new Set(open);
      if (!next.delete(team.teamId)) next.add(team.teamId);
      return next;
    });
  }

  /** A team in a lobby that dropped or was rejected since: an admin should move it. */
  flagged(card: BoardCard): boolean {
    return card.lobbyId !== null && !isPlaceable(card.list);
  }

  /** For a team on the waitlist: the lobby its ELO fits best, as a hint for filling a spot. */
  nearLobby(card: BoardCard): string | null {
    if (!this.showElo || card.lobbyId !== null || card.list !== 'waitlist') return null;
    return closestLobby(card.team, this.layout()?.lobbies ?? [])?.name ?? null;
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
