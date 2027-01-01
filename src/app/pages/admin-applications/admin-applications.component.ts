import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule, type ParamMap } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { ApplicationCompareComponent } from '../../components/application-review/application-compare.component';
import { ApplicationReviewComponent } from '../../components/application-review/application-review.component';
import { ApplicationSheetComponent, type SheetScroll } from '../../components/application-review/application-sheet.component';
import { ApplicationReviewApiService, type ReviewDetailResponse } from '../../admin/application-review-api.service';
import type { LiveState } from '../../admin/live-connection.service';
import {
  SHEETS,
  columnsFor,
  compareColumns,
  loadSettings,
  saveSettings,
  sheetOf,
  shownColumns,
  sortRows,
  type Column,
  type SheetId,
  type SheetRow,
  type SheetSettings,
  type Sort,
} from '../../admin/application-sheet';
import { CommentDrafts } from '../../admin/comment-drafts';
import { OpenApplicationService, focusWhenLost } from '../../admin/open-application.service';
import { SeasonComments } from '../../admin/season-comments';
import { RETRY_MS, TeamReloads } from '../../admin/team-reloads';
import {
  EMPTY_FILTERS,
  TIMING_LABELS,
  filterItems,
  isAfter,
  filterableQuestions,
  mergeBoard,
  type ApplicationForReview,
  type LeagueApplicationSeason,
  type OpenedApplication,
  type ReviewBoardRow,
  type ReviewFilters,
  type StatusFilter,
} from '../../admin/application-review';
import { REVIEW_STATUS_LABELS, type ApplicationReviewStatus, type LeagueApplicationForm } from '../../services/league-application.service';

/** With more teams than this to load again, one read of the season is cheaper. */
const MANY_TEAMS = 10;

const REVIEW_STATUSES = Object.keys(REVIEW_STATUS_LABELS) as ApplicationReviewStatus[];

/**
 * Reviewing a season's league applications together
 * (league_application_reviewer; docs/specs/application-review.md in core).
 *
 * - Two sheets, a row per team, for looking across all of them; ticked teams
 *   can be compared side by side, and a team's name opens its full
 *   application in a modal, the only place to set its status
 *   (docs/features/application-review-spreadsheet.md).
 * - Rows move only when the reviewer opens a sheet, sorts or filters. Anyone
 *   else's change shows in the row where it is.
 * - The list is live: the Worker relays a Hasura subscription, so everyone's
 *   reviews, comments and edits show up without a reload.
 * - The answers and review on screen don't change while a reviewer reads. If
 *   someone else changes them, the page says what changed and offers a
 *   reload, which keeps the reviewer's unsaved changes. Core refuses a save
 *   against anything out of date.
 * - `?season=&team=` is an application's own address. There's always an entry
 *   without the team before it in the browser's history, so Back closes the
 *   modal (docs/adr/0004).
 */
@Component({
  selector: 'app-admin-applications',
  imports: [
    FormsModule,
    RouterModule,
    ApplicationCompareComponent,
    ApplicationReviewComponent,
    ApplicationSheetComponent,
  ],
  providers: [CommentDrafts, OpenApplicationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-applications.component.html',
  styleUrls: ['../../components/application-review/review-shared.css', './admin-applications.component.css'],
})
export class AdminApplicationsComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApplicationReviewApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  /** The open application, in the modal. */
  readonly review = inject(OpenApplicationService);
  readonly comments = new SeasonComments(this.api);

  readonly timingLabels = TIMING_LABELS;
  readonly sheets = SHEETS;
  readonly returningFilters: { value: number | null; label: string }[] = [
    { value: null, label: 'Returning players: any' },
    ...[0, 1, 2, 3].map((value) => ({ value, label: `Returning players: ${value}` })),
  ];
  readonly statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    ...REVIEW_STATUSES.map((value) => ({ value, label: REVIEW_STATUS_LABELS[value] })),
  ];
  readonly flagFilters: { key: 'revisit' | 'changed' | 'openRequest' | 'twoTeams'; label: string }[] = [
    { key: 'changed', label: 'Changed since review' },
    { key: 'openRequest', label: 'Open change request' },
    { key: 'revisit', label: 'Revisit after placements' },
    { key: 'twoTeams', label: 'Player on two teams' },
  ];

  readonly authReady = signal(false);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  /** The list is missing a new team or changed answers, and loading them again kept failing. */
  private readonly listError = signal<string | null>(null);
  readonly refreshError = computed(() => this.listError() ?? this.applicationReloads.error());

  // --- The list ---
  readonly seasons = signal<LeagueApplicationSeason[]>([]);
  readonly seasonId = signal<string | null>(null);
  private readonly applications = signal<ApplicationForReview[]>([]);
  private readonly forms = signal<Record<string, LeagueApplicationForm>>({});
  private readonly board = signal<ReviewBoardRow[] | null>(null);
  readonly live = signal<LiveState>({ state: 'connecting' });
  readonly filters = signal<ReviewFilters>(EMPTY_FILTERS);
  /** The sheet in use, its columns and hidden teams: remembered on this device. */
  readonly settings = signal<SheetSettings>(loadSettings());
  readonly sheet = computed(() => sheetOf(this.settings().sheet));
  readonly onlyMine = signal(false);
  /** Puts ticked teams at the top of Compare skill. */
  readonly tickedFirst = signal(true);
  /** Teams ticked to compare, in the order they were ticked. */
  readonly picks = signal<string[]>([]);
  /** Why Compare can't open yet, once it was pressed. */
  readonly compareProblem = signal<string | null>(null);
  /** Says which ticked teams have left. */
  readonly pickNotice = signal<string | null>(null);
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Whether the ticked teams are side by side, instead of the sheet. */
  readonly comparing = signal(false);

  private readonly merged = computed(() => mergeBoard(this.applications(), this.board()));
  private readonly filtered = computed(() =>
    filterItems(
      this.merged().items,
      { ...this.filters(), hideRejected: this.settings().hideRejected },
      this.forms(),
      (teamId) => this.comments.of(teamId) ?? [],
    ),
  );
  /** On a phone, whether the filters beyond status and search show. */
  readonly filtersOpen = signal(false);
  /** How many of those are in use, so none works out of sight. */
  readonly extraFilters = computed(() => {
    const f = this.filters();
    return [f.returning !== null, f.timing !== 'all', f.optionValue, f.changed, f.openRequest, f.revisit, f.twoTeams].filter(Boolean).length;
  });
  readonly counts = computed(() => this.filtered().counts);
  /** Rejected teams that match, but are hidden. */
  readonly hiddenRejected = computed(() =>
    this.settings().hideRejected && this.filters().status === 'all' ? this.counts().rejected : 0,
  );
  readonly teamCount = computed(() => this.merged().items.length);

  /** The rows last drawn, by team: an unchanged team keeps its row, so its cells aren't drawn again. */
  private rowCache = new Map<string, SheetRow>();
  private readonly allRows = computed(() => {
    const forms = this.forms();
    const bySignup = [...this.merged().items].sort((a, b) => Date.parse(a.board.submittedAt) - Date.parse(b.board.submittedAt));
    const rows = new Map(
      bySignup.map(({ application, board }, i): [string, SheetRow] => {
        const row: SheetRow = {
          application,
          board,
          signup: i + 1,
          comments: this.comments.of(board.teamId),
          form: forms[application.formId],
        };
        const before = this.rowCache.get(board.teamId);
        return [board.teamId, before && sameRow(before, row) ? before : row];
      }),
    );
    this.rowCache = rows;
    return rows;
  });

  /** The order the reviewer last asked for, and the teams there were then. */
  private readonly arranged = signal<{ ids: string[]; known: ReadonlySet<string>; ticked: string[] }>({ ids: [], known: new Set(), ticked: [] });
  /** Teams that signed up since and matched the filter then. Like the others, they stay until the reviewer sorts or filters. */
  private readonly signedUpSince = linkedSignal<{ known: ReadonlySet<string>; matching: string[] }, string[]>({
    source: () => ({ known: this.arranged().known, matching: this.filtered().shown.map(({ board }) => board.teamId) }),
    computation: ({ known, matching }, before) => {
      const kept = before?.source.known === known ? before.value : [];
      return [...kept, ...matching.filter((id) => !known.has(id) && !kept.includes(id))];
    },
  });
  readonly items = computed(() => {
    const rows = this.allRows();
    return [...this.arranged().ids, ...this.signedUpSince()].flatMap((id) => rows.get(id) ?? []);
  });
  /** The last of the ticked teams at the top, while they're there. */
  readonly lastTicked = computed(() => this.arranged().ticked.at(-1) ?? null);

  readonly allColumns = computed(() => columnsFor(this.forms()));
  readonly columns = computed(() => shownColumns(this.sheet(), this.settings().columns[this.sheet().id], this.allColumns()));
  readonly sort = signal<Sort>(this.defaultSort());
  readonly columnGroups = computed(() => {
    const groups = new Map<string, Column[]>();
    for (const column of this.allColumns()) groups.set(column.group, [...(groups.get(column.group) ?? []), column]);
    return [...groups].map(([label, columns]) => ({ label, columns }));
  });
  readonly pickedRows = computed(() => this.picks().flatMap((id) => this.allRows().get(id) ?? []));
  readonly pickedNames = computed(() => this.pickedRows().map((row) => row.board.teamName).join(', '));
  readonly comparedColumns = computed(() => compareColumns(this.pickedRows(), this.columns(), this.allColumns()));
  readonly questionFilters = computed(() => filterableQuestions(this.forms()));
  readonly selectedQuestionFilter = computed(
    () => this.questionFilters().find((question) => question.key === this.filters().questionKey) ?? null,
  );


  private readonly sheetView = viewChild(ApplicationSheetComponent);
  private readonly columnMenu = viewChild<ElementRef<HTMLDetailsElement>>('columnMenu');
  private readonly compareView = viewChild(ApplicationCompareComponent);
  private readonly compareTitle = viewChild<ElementRef<HTMLElement>>('compareTitle');

  private stopLive: (() => void) | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every list load and selection, so slow answers for an earlier one are dropped. */
  private listLoad = 0;
  /** What the list is loading for. The address can change it before the list arrives. */
  private loadingFor: { season: string | null; team: string | null } = { season: null, team: null };
  /** Bumped on every request of its kind, so only the latest answer is used. */
  private refreshLoad = 0;
  private refreshFailures = 0;
  /** Loads one team's application again after someone's review or the team's edit. */
  private readonly applicationReloads = new TeamReloads<ReviewDetailResponse>(
    (teamId) => this.api.detail(teamId),
    (teamId, { application, form }) => {
      this.forms.update((forms) => ({ ...forms, [form.id]: form }));
      this.applications.update((applications) =>
        applications.map((a) => {
          if (a.teamId !== teamId) return a;
          if (!isAfter(a.reviewedAt, application.reviewedAt)) return application;
          // Read before a review that has been saved here since: take the rest, and keep that.
          const { reviewStatus, vesaAffinityScore, reviewNotes, revisitAfterPlacements, reviewedAt } = a;
          return { ...application, reviewStatus, vesaAffinityScore, reviewNotes, revisitAfterPlacements, reviewedAt };
        }),
      );
    },
  );
  /** Where the reviewer was in the sheet, to come back to from the comparison. */
  private leftSheet: { scroll: SheetScroll; page: number } | null = null;
  /** The Nhost user the page is loaded for. */
  private loadedFor: string | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopLive?.();
      this.resetRefresh();
      this.comments.clear();
      this.listLoad++;
    });
    this.review.attach({
      live: this.live,
      rows: this.board,
      order: computed(() => (this.comparing() || this.loading() ? null : this.items().map((row) => row.board))),
      outsideOrder: 'Not in the current filter',
      address: () => ({ season: this.seasonId(), compare: this.comparing() ? 1 : null }),
      teamName: (teamId) =>
        this.allRows().get(teamId)?.board.teamName ??
        this.applications().find((application) => application.teamId === teamId)?.teamName,
      rowOf: (teamId) => this.allRows().get(teamId)?.board,
      showRow: (row, opened) => this.showInList(opened, row),
      showCommentCount: (teamId, count) => this.setCommentCount(teamId, count),
      focusTeam: (teamId) => (this.sheetView() ?? this.compareView())?.focusTeam(teamId),
      commentsLoaded: (teamId, comments) => this.comments.set(teamId, comments),
      commentChanged: (comment) => {
        this.comments.put(comment);
        return this.comments.of(comment.teamId)?.length;
      },
    });
    // A search covers comments, so it can match more teams now.
    this.comments.onLoaded = () => {
      if (this.filters().search.trim()) this.arrange();
    };
    // Back, Forward and links to a team; the page's own moves change it first.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.onAddress(params));
    void this.auth.ready.then(() => this.authReady.set(true));
    // An effect stops with the page, so leaving before the session is restored loads nothing.
    effect(() => {
      const userId = this.authReady() ? this.auth.userId() : null;
      untracked(() => this.onUserChange(userId));
    });
  }

  /** Nothing anyone loaded stays on the page, or in memory, once they've signed out. */
  private onUserChange(userId: string | null): void {
    if (userId === this.loadedFor) return;
    this.loadedFor = userId;
    this.clearSeason();
    this.seasons.set([]);
    this.seasonId.set(null);
    if (!userId) return;
    const params = this.route.snapshot.queryParamMap;
    void this.loadList(params.get('season'), params.get('team'));
  }

  private clearSeason(): void {
    this.listLoad++;
    this.resetRefresh();
    this.review.reset();
    this.stopLive?.();
    this.stopLive = null;
    this.live.set({ state: 'connecting' });
    this.loading.set(false);
    this.loadError.set(null);
    this.board.set(null);
    this.applications.set([]);
    this.forms.set({});
    this.filters.set(EMPTY_FILTERS);
    this.comments.clear();
    this.comparing.set(false);
    this.picks.set([]);
    this.pickNotice.set(null);
    this.expanded.set(new Set());
    this.sort.set(this.defaultSort());
    this.leftSheet = null;
    this.rowCache = new Map();
    this.arrange();
  }

  signIn(): void {
    // Comes back to the same season and team.
    this.auth.signIn(this.router.url);
  }

  // --- List ---------------------------------------------------------------------

  private async loadList(seasonId: string | null, openTeamId: string | null = null): Promise<void> {
    const load = ++this.listLoad;
    this.loadingFor = { season: seasonId, team: openTeamId };
    this.resetRefresh();
    this.loading.set(true);
    this.loadError.set(null);
    const result = await this.api.list(seasonId);
    if (load !== this.listLoad) return;
    this.loading.set(false);
    if (!result.ok) {
      this.loadError.set(result.error);
      return;
    }
    this.seasons.set(result.value.seasons);
    this.seasonId.set(result.value.seasonId);
    this.applications.set(result.value.applications);
    this.forms.set(result.value.forms);
    this.arrange();
    this.startLive();
    if (this.seasonId()) {
      void this.comments.load(this.seasonId()!, this.applications().map((application) => application.board));
    }
    // Back can have changed it since this started.
    const { team } = this.loadingFor;
    if (team) await this.review.openFromAddress(team);
    else await this.review.syncUrl(true);
  }

  retryLoad(): void {
    const params = this.route.snapshot.queryParamMap;
    void this.loadList(this.seasonId() ?? params.get('season'), params.get('team'));
  }

  changeSeason(select: HTMLSelectElement): void {
    if (!this.canLeave()) {
      select.value = this.seasonId() ?? '';
      return;
    }
    this.openSeason(select.value);
  }

  private openSeason(seasonId: string, teamId: string | null = null): void {
    this.clearSeason();
    this.seasonId.set(seasonId);
    // So trying again after a failed load doesn't reopen the last season's team.
    if (!teamId) void this.review.syncUrl(true);
    void this.loadList(seasonId, teamId);
  }

  setFilter<K extends keyof ReviewFilters>(key: K, value: ReviewFilters[K]): void {
    this.filters.update((filters) => ({
      ...filters,
      [key]: value,
      // A new question means its old option no longer applies.
      ...(key === 'questionKey' && { optionValue: '' }),
    }));
    this.arrange();
  }

  clearFilters(): void {
    this.filters.set(EMPTY_FILTERS);
    this.arrange();
  }

  // --- The sheets ---------------------------------------------------------------

  /** Puts the rows in order. Only what the reviewer does calls this, so rows never jump away. */
  private arrange(): void {
    const rows = this.allRows();
    const shown = this.filtered().shown.flatMap(({ board }) => rows.get(board.teamId) ?? []);
    const sorted = sortRows(shown, this.sort(), this.allColumns()).map((row) => row.board.teamId);
    const picks = this.sheet().id === 'skill' && this.tickedFirst() ? this.picks() : [];
    const ticked = sorted.filter((id) => picks.includes(id));
    this.arranged.set({
      ids: [...ticked, ...sorted.filter((id) => !picks.includes(id))],
      known: new Set(rows.keys()),
      ticked,
    });
  }

  private change(settings: Partial<SheetSettings>): void {
    this.settings.update((before) => ({ ...before, ...settings }));
    saveSettings(this.settings());
  }

  openSheet(sheet: SheetId): void {
    this.change({ sheet });
    this.sort.set(this.defaultSort());
    this.arrange();
    this.sheetView()?.scrollTo({ left: 0, top: 0 });
  }

  /** The sheet's own order, or the team's name if that column is hidden. */
  private defaultSort(): Sort {
    const { sort } = this.sheet();
    return this.columns().some((column) => column.key === sort.key) ? sort : { key: 'name', direction: 1 };
  }

  sortBy(key: string): void {
    const { key: current, direction } = this.sort();
    const first = this.allColumns().find((column) => column.key === key)?.first ?? 1;
    this.sort.set({ key, direction: key !== current ? first : direction === 1 ? -1 : 1 });
    this.arrange();
  }

  setHideRejected(hideRejected: boolean): void {
    this.change({ hideRejected });
    this.arrange();
  }

  setTickedFirst(on: boolean): void {
    this.tickedFirst.set(on);
    this.arrange();
    this.sheetView()?.scrollTo({ left: 0, top: 0 });
  }

  isShown(column: Column): boolean {
    return this.columns().includes(column);
  }

  showColumn(column: Column, on: boolean): void {
    const sheet = this.sheet();
    // From what was saved, not what's shown: another season's questions stay chosen.
    const chosen = this.settings().columns[sheet.id] ?? sheet.columns;
    this.setColumns(on ? [...chosen, column.key] : chosen.filter((key) => key !== column.key));
  }

  resetColumns(): void {
    this.setColumns(null);
  }

  private setColumns(columns: string[] | null): void {
    this.change({ columns: { ...this.settings().columns, [this.sheet().id]: columns } });
    const { key } = this.sort();
    if (key !== 'name' && !this.columns().some((column) => column.key === key)) {
      this.sort.set(this.defaultSort());
      this.arrange();
    }
  }

  /** Closes the column menu on a click elsewhere or Escape. */
  @HostListener('document:click', ['$event'])
  @HostListener('document:keydown.escape', ['$event'])
  closeColumnMenu(event: Event): void {
    const menu = this.columnMenu()?.nativeElement;
    if (!menu?.open) return;
    if (event.type === 'click' && menu.contains(event.target as Node)) return;
    menu.open = false;
    if (event.type !== 'click') menu.querySelector('summary')?.focus();
  }

  toggleRow(teamId: string): void {
    this.expanded.update((expanded) => {
      const next = new Set(expanded);
      if (!next.delete(teamId)) next.add(teamId);
      return next;
    });
  }

  // --- Comparing -----------------------------------------------------------------

  pick(teamId: string, on: boolean): void {
    this.picks.update((picks) => (on ? [...picks.filter((id) => id !== teamId), teamId] : picks.filter((id) => id !== teamId)));
    this.pickNotice.set(null);
    this.compareProblem.set(null);
  }

  clearPicks(): void {
    this.picks.set([]);
    this.compareProblem.set(null);
    this.pickNotice.set(null);
    this.arranged.update((arranged) => ({ ...arranged, ticked: [] }));
  }

  compare(): void {
    // The button stays usable and says what's missing (docs/adr/0002).
    if (this.picks().length < 2) {
      this.compareProblem.set('Tick at least one more team to compare.');
      return;
    }
    this.leaveSheet();
    this.comparing.set(true);
    void this.review.syncUrl();
    this.focusCompareTitle();
  }

  /** From the comparison to the sheet. */
  closeCompare(): void {
    this.comparing.set(false);
    void this.review.syncUrl();
    this.showSheetAgain();
  }

  removeFromComparison(teamId: string): void {
    this.pick(teamId, false);
    if (this.picks().length < 2) this.closeCompare();
  }

  /** Unticks teams that have dropped out, and says so. */
  private unpickDropped(rows: ReviewBoardRow[]): void {
    const active = new Set(rows.map((row) => row.teamId));
    const gone = this.picks().filter((id) => !active.has(id));
    if (gone.length === 0) return;
    const names = gone.map((id) => this.applications().find((application) => application.teamId === id)?.teamName ?? 'A team');
    this.picks.update((picks) => picks.filter((id) => active.has(id)));
    this.pickNotice.set(
      `${names.join(', ')} dropped out of the season, so ${gone.length === 1 ? "it's" : "they're"} no longer ticked to compare.`,
    );
    if (this.comparing() && this.picks().length < 2) {
      this.comparing.set(false);
      void this.review.syncUrl(true);
      this.showSheetAgain();
    }
  }

  /** Remembers the place in the sheet, on the way to something else. */
  private leaveSheet(): void {
    const sheet = this.sheetView();
    if (sheet) this.leftSheet = { scroll: sheet.scrollPosition(), page: window.scrollY };
  }

  /** From the comparison, back to the same place in the sheet. */
  private showSheetAgain(): void {
    const left = this.leftSheet;
    if (!left) return;
    this.review.returnTo = left.page;
    afterNextRender(
      () => {
        this.sheetView()?.scrollTo(left.scroll);
        window.scrollTo(0, left.page);
      },
      { injector: this.injector },
    );
  }

  /** So keyboard and screen reader users start at the top of what just opened. */
  private focusCompareTitle(): void {
    focusWhenLost(() => this.compareTitle()?.nativeElement, this.injector);
  }

  private startLive(): void {
    this.stopLive?.();
    this.stopLive = null;
    const seasonId = this.seasonId();
    if (!seasonId) return;
    this.stopLive = this.api.live(seasonId, {
      state: (state) => this.live.set(state),
      board: (rows) => this.onBoard(rows),
    });
  }

  private onBoard(rows: ReviewBoardRow[]): void {
    const before = new Map(this.board()?.map((row) => [row.teamId, row]));
    this.unpickDropped(rows);
    this.review.dropDrafts(rows);
    // Every team comes again on each change: the ones that didn't change keep their row.
    this.board.set(
      rows.map((row) => {
        const old = before.get(row.teamId);
        return old && JSON.stringify(old) === JSON.stringify(row) ? old : row;
      }),
    );
    const active = new Set(rows.map((row) => row.teamId));
    this.applicationReloads.keepOnly(active);
    const { newTeams, behind } = this.merged();
    // Wait a moment: several teams can change at once near a deadline.
    if (newTeams || behind.length > MANY_TEAMS) this.scheduleRefresh(1500);
    else this.loadBehind();
    this.comments.follow(rows);
    this.review.refreshOpenApplication();
  }

  /** Loads only the applications that changed since the page got them. */
  private loadBehind(): void {
    for (const row of this.merged().behind) {
      this.applicationReloads.ask(row.teamId, `${row.reviewedAt} ${row.lastChange?.at}`);
    }
  }

  private scheduleRefresh(wait: number): void {
    this.refreshTimer ??= setTimeout(() => {
      this.refreshTimer = null;
      void this.refreshList();
    }, wait);
  }

  private resetRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.refreshFailures = 0;
    this.listError.set(null);
    this.applicationReloads.clear();
  }

  retryRefresh(): void {
    this.resetRefresh();
    void this.refreshList();
  }

  /** Loads the season's applications again, leaving the open one as it is. */
  private async refreshList(): Promise<void> {
    const load = this.listLoad;
    const refresh = ++this.refreshLoad;
    const result = await this.api.list(this.seasonId());
    if (load !== this.listLoad || refresh !== this.refreshLoad) return;
    if (!result.ok) {
      const wait = RETRY_MS[this.refreshFailures++];
      if (wait) this.scheduleRefresh(wait);
      else this.listError.set(result.error);
      return;
    }
    this.refreshFailures = 0;
    this.listError.set(null);
    // A reload already waiting stays: it's for a change this answer may have missed.
    this.applications.set(result.value.applications);
    this.forms.set(result.value.forms);
    this.seasons.set(result.value.seasons);
    // A team can have changed again since this was read.
    this.loadBehind();
  }

  // --- The address --------------------------------------------------------------

  /** Follows the address when something else changed it: Back, Forward or a link. */
  private onAddress(params: ParamMap): void {
    if (this.loading()) {
      const { season: loadingSeason } = this.loadingFor;
      const season = params.get('season') ?? loadingSeason;
      const team = params.get('team');
      if (season && season !== loadingSeason) this.openSeason(season, team);
      else this.loadingFor.team = team;
      return;
    }
    const current = this.seasonId();
    if (!current) return;
    const season = params.get('season') ?? current;
    const team = params.get('team');
    const comparing = params.has('compare') && this.picks().length > 1;
    // Its ticks are gone. Left in the address, it would open the comparison once other teams are ticked.
    const clearCompare = () => {
      if (params.has('compare') && !comparing) void this.review.syncUrl(true);
    };
    if (season === current && team === this.review.selectedTeamId() && comparing === this.comparing()) {
      clearCompare();
      return;
    }
    if (season !== current ? !this.canLeave() : !this.review.canLeaveApplication()) {
      void this.review.syncUrl();
      return;
    }
    if (season !== current) {
      this.openSeason(season, team);
      return;
    }
    const before = this.review.selectedTeamId();
    if (team && team !== before) {
      const opened = this.review.openTeam(team);
      this.comparing.set(comparing);
      void opened;
      clearCompare();
      return;
    }
    if (before && !team) this.review.closeModal(before);
    clearCompare();
    if (comparing === this.comparing()) return;
    if (comparing) this.leaveSheet();
    this.comparing.set(comparing);
    if (comparing) this.focusCompareTitle();
    else this.showSheetAgain();
  }

  private showInList(opened: OpenedApplication, board: ReviewBoardRow): void {
    this.board.update((rows) => rows && rows.map((row) => (row.teamId === board.teamId ? board : row)));
    this.applications.update((applications) =>
      applications.map((application) => (application.teamId === opened.teamId ? opened : application)),
    );
    // What's open can be older than what the list had.
    this.loadBehind();
  }

  /** The live board brings the count otherwise. */
  private setCommentCount(teamId: string, commentCount: number): void {
    this.board.update((rows) => rows && rows.map((row) => (row.teamId === teamId ? { ...row, commentCount } : row)));
    this.applications.update((applications) =>
      applications.map((application) =>
        application.teamId === teamId ? { ...application, board: { ...application.board, commentCount } } : application,
      ),
    );
  }

  /** Asks before throwing away anything unsaved on the page, comments in the sheet included. */
  canLeave(): boolean {
    return this.review.canLeave();
  }
}

function sameRow(a: SheetRow, b: SheetRow): boolean {
  return a.application === b.application && a.board === b.board && a.signup === b.signup && a.comments === b.comments && a.form === b.form;
}
