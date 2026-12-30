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
import { DatePipe, Location, NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule, Scroll, type ParamMap } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { ApplicationCompareComponent } from '../../components/application-review/application-compare.component';
import { ApplicationModalComponent } from '../../components/application-review/application-modal.component';
import { ApplicationSheetComponent, type SheetScroll } from '../../components/application-review/application-sheet.component';
import { ReviewStatusComponent, TeamFlagsComponent } from '../../components/application-review/team-badges.component';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import {
  ApplicationReviewApiService,
  type ReviewDetailResponse,
  type ReviewHistoryResponse,
} from '../../admin/application-review-api.service';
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
import { CommentDrafts, type CommentDraft } from '../../admin/comment-drafts';
import { SeasonComments } from '../../admin/season-comments';
import { RETRY_MS, TeamReloads } from '../../admin/team-reloads';
import {
  EMPTY_FILTERS,
  SIGNUP_QUESTIONS,
  TIMING_LABELS,
  buildTimeline,
  changedFields,
  changesSinceReview,
  describeOtherTeam,
  draftChanges,
  draftOf,
  filterItems,
  isAfter,
  filterableQuestions,
  mergeBoard,
  playerDetails,
  rebaseDraft,
  reviewerName,
  sameInstant,
  signupAnswers,
  staleReasons,
  type ApplicationForReview,
  type LeagueApplicationComment,
  type LeagueApplicationSeason,
  type OpenedApplication,
  type PlayerOnOtherTeam,
  type ReviewBoardRow,
  type ReviewDraft,
  type ReviewFilters,
  type ReviewerRef,
  type StatusFilter,
} from '../../admin/application-review';
import {
  REVIEW_STATUS_LABELS,
  type ApplicationReviewStatus,
  type LeagueApplicationForm,
} from '../../services/league-application.service';

/** With more teams than this to load again, one read of the season is cheaper. */
const MANY_TEAMS = 10;

const REVIEW_STATUSES = Object.keys(REVIEW_STATUS_LABELS) as ApplicationReviewStatus[];

/** What was said and done about the open application. */
interface Activity {
  history: ReviewHistoryResponse;
  comments: LeagueApplicationComment[];
}

/** Why a review wasn't saved, and what the form shows for it. */
interface SaveFailure {
  error: string;
  conflict: boolean;
  confirmPlayers: PlayerOnOtherTeam[] | null;
}

/** An application closed while its review was saving. */
interface LeftReview {
  detail: ReviewDetailResponse;
  draft: ReviewDraft;
  /** Null until the save is refused. */
  failure: SaveFailure | null;
}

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
    NgTemplateOutlet,
    DatePipe,
    FormsModule,
    RouterModule,
    ApplicationCompareComponent,
    ApplicationModalComponent,
    ApplicationQuestionsComponent,
    ApplicationSheetComponent,
    ReviewStatusComponent,
    TeamFlagsComponent,
  ],
  providers: [CommentDrafts],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-applications.component.html',
  styleUrl: './admin-applications.component.css',
})
export class AdminApplicationsComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApplicationReviewApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly drafts = inject(CommentDrafts);
  readonly comments = new SeasonComments(this.api);

  readonly statusLabels = REVIEW_STATUS_LABELS;
  readonly timingLabels = TIMING_LABELS;
  readonly sheets = SHEETS;
  readonly returningFilters: { value: number | null; label: string }[] = [
    { value: null, label: 'Returning players: any' },
    ...[0, 1, 2, 3].map((value) => ({ value, label: `Returning players: ${value}` })),
  ];
  readonly describeOtherTeam = describeOtherTeam;
  readonly signupQuestions = SIGNUP_QUESTIONS;
  readonly reviewStatuses = REVIEW_STATUSES;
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
  /** Says whose unposted comment went with its team. */
  readonly draftNotice = signal<string | null>(null);
  /** Comments that failed to post where the reviewer couldn't see it. */
  private readonly unseenFailures = signal<{ teamId: string; draft: CommentDraft }[]>([]);
  /** Those still as they failed, and not in the open application, which shows its own. */
  readonly failedComments = computed(() =>
    this.unseenFailures()
      .filter(({ teamId, draft }) => this.drafts.of(teamId) === draft && teamId !== this.selectedTeamId())
      .map(({ teamId, draft }) => ({ teamId, teamName: this.nameOf(teamId), error: draft.error })),
  );
  /**
   * Reviews that were saving when their application closed, by team. Opening
   * one again puts it back in the form as it was, for the same version of the
   * application, so core still refuses it if someone else saved since.
   */
  private readonly leftReviews = signal<Record<string, LeftReview>>({});
  readonly failedReviews = computed(() =>
    Object.entries(this.leftReviews()).flatMap(([teamId, { failure }]) =>
      failure ? [{ teamId, teamName: this.nameOf(teamId), error: failure.error }] : [],
    ),
  );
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

  // --- The open application ---
  readonly selectedTeamId = signal<string | null>(null);
  readonly detail = signal<ReviewDetailResponse | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal<string | null>(null);
  private readonly activity = signal<Activity | null>(null);
  readonly activityError = signal<string | null>(null);
  /** The change request shown is out of date, and loading the new one failed. */
  readonly requestError = signal<string | null>(null);

  readonly draft = signal<ReviewDraft | null>(null);
  readonly saving = signal(false);
  /** `conflict` when a reload is the way forward. */
  readonly saveError = signal<{ message: string; conflict: boolean } | null>(null);
  readonly savedMessage = signal<string | null>(null);
  /** Set when taking back a rejection puts these players on two teams: the reviewer confirms first. */
  readonly confirmPlayers = signal<PlayerOnOtherTeam[] | null>(null);

  /** The comment being written on the open application. */
  readonly commentDraft = computed(() => this.drafts.of(this.selectedTeamId() ?? ''));
  /** Deleting a comment failed. */
  readonly commentError = signal<string | null>(null);
  readonly openTeamName = computed(
    () =>
      this.detail()?.application.teamName ??
      this.applications().find((application) => application.teamId === this.selectedTeamId())?.teamName ??
      'Application',
  );
  /** Where the open application is in the sheet's order; -1 when a filter leaves it out. */
  readonly position = computed(() => this.items().findIndex((row) => row.board.teamId === this.selectedTeamId()));
  /** The sheet's order when the open application was last in it, so its place stays once it's gone. */
  private readonly place = linkedSignal<{ teamId: string | null; ids: string[] }, { teamId: string; ids: string[] } | null>({
    source: () => ({ teamId: this.selectedTeamId(), ids: this.items().map((row) => row.board.teamId) }),
    computation: ({ teamId, ids }, before) => {
      if (teamId && ids.includes(teamId)) return { teamId, ids };
      return before?.value?.teamId === teamId ? before.value : null;
    },
  });
  /** The nearest teams before and after it that are still in the sheet. */
  private readonly neighbours = computed(() => {
    const place = this.place();
    if (!place) return { previous: null, next: null };
    const rows = new Map(this.items().map((row) => [row.board.teamId, row.board]));
    const at = place.ids.indexOf(place.teamId);
    return {
      previous: place.ids.slice(0, at).flatMap((id) => rows.get(id) ?? []).at(-1) ?? null,
      next: place.ids.slice(at + 1).flatMap((id) => rows.get(id) ?? [])[0] ?? null,
    };
  });
  readonly previous = computed(() => this.neighbours().previous);
  readonly next = computed(() => this.neighbours().next);

  private readonly sheetView = viewChild(ApplicationSheetComponent);
  private readonly commentBox = viewChild<ElementRef<HTMLTextAreaElement>>('commentBox');
  private readonly columnMenu = viewChild<ElementRef<HTMLDetailsElement>>('columnMenu');
  private readonly compareView = viewChild(ApplicationCompareComponent);
  private readonly compareTitle = viewChild<ElementRef<HTMLElement>>('compareTitle');
  private readonly applicationTitle = viewChild<ElementRef<HTMLElement>>('applicationTitle');

  readonly myDiscordId = computed(() => this.auth.session()?.discordId ?? null);

  /** The open application's row on the live board; undefined until the board arrives, or once the team drops. */
  private readonly liveRow = computed(() => this.board()?.find((row) => row.teamId === this.selectedTeamId()));
  /** Its flags as they are now, or as loaded without the live board. */
  readonly row = computed(() => this.liveRow() ?? this.detail()?.application.board ?? null);
  /** The team dropped while its application was open. */
  readonly dropped = computed(() => !!this.detail() && !!this.board() && !this.liveRow());
  readonly stale = computed(() => {
    const detail = this.detail();
    return detail ? staleReasons(detail.application, this.liveRow(), this.myDiscordId()) : [];
  });
  readonly changes = computed(() => {
    const draft = this.draft();
    const detail = this.detail();
    return draft && detail ? draftChanges(draft, draftOf(detail.application)) : [];
  });
  readonly sinceReview = computed(() => {
    const detail = this.detail();
    const activity = this.activity();
    return detail && activity ? changesSinceReview(detail.application, activity.history.signupHistory, detail.form) : [];
  });
  readonly players = computed(() => this.detail()?.application.players.map(playerDetails) ?? []);
  readonly teamAnswers = computed(() => {
    const detail = this.detail();
    return detail ? signupAnswers(detail.application) : {};
  });
  readonly requestChanges = computed(() => {
    const detail = this.detail();
    const request = detail?.application.openRequest;
    return request ? changedFields(request.changedFields, request.previous, request.proposed, detail.form) : [];
  });
  readonly timeline = computed(() => {
    const detail = this.detail();
    const activity = this.activity();
    return detail && activity
      ? buildTimeline(detail.application, detail.form, activity.history, activity.comments, this.myDiscordId())
      : null;
  });

  private stopLive: (() => void) | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every list load and selection, so slow answers for an earlier one are dropped. */
  private listLoad = 0;
  /** What the list is loading for. The address can change it before the list arrives. */
  private loadingFor: { season: string | null; team: string | null } = { season: null, team: null };
  private selection = 0;
  /** Bumped on every request of its kind, so only the latest answer is used. */
  private refreshLoad = 0;
  private activityLoad = 0;
  private requestLoad = 0;
  private detailLoad = 0;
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
  /** Where to put the page once the router has scrolled it to the top. */
  private returnTo: number | null = null;
  /** Where the page under the modal is: it stays there. */
  private pageBehind = 0;
  /** The Nhost user the page is loaded for. */
  private loadedFor: string | null = null;
  /** The live row the activity was last loaded for (activityKey). */
  private activitySeen = '';

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopLive?.();
      this.resetRefresh();
      this.comments.clear();
      this.drafts.clear();
      this.listLoad++;
      this.selection++;
    });
    this.drafts.onPosted = (comment) => this.onCommentChange(comment);
    this.drafts.onFailed = (teamId) => this.onCommentFailed(teamId);
    // A search covers comments, so it can match more teams now.
    this.comments.onLoaded = () => {
      if (this.filters().search.trim()) this.arrange();
    };
    // Back, Forward and links to a team; the page's own moves change it first.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.onAddress(params));
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      const page = this.selectedTeamId() ? this.pageBehind : this.returnTo;
      if (event instanceof Scroll && page !== null) {
        this.returnTo = null;
        // The router scrolls once everyone has this event.
        queueMicrotask(() => window.scrollTo(0, page));
      }
    });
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
    this.closeDetail();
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
    this.drafts.clear();
    this.leftReviews.set({});
    this.comparing.set(false);
    this.picks.set([]);
    this.pickNotice.set(null);
    this.draftNotice.set(null);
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
    this.seasons.set(result.data.seasons);
    this.seasonId.set(result.data.seasonId);
    this.applications.set(result.data.applications);
    this.forms.set(result.data.forms);
    this.arrange();
    this.startLive();
    if (this.seasonId()) {
      void this.comments.load(this.seasonId()!, this.applications().map((application) => application.board));
    }
    // Back can have changed it since this started.
    const { team } = this.loadingFor;
    if (team && this.isOverPage()) {
      // A reload: the entry before it is there already.
      void this.openTeam(team);
      void this.syncUrl(true);
      return;
    }
    await this.syncUrl(true);
    if (team && load === this.listLoad) void this.select(team);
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
    if (!teamId) void this.syncUrl(true);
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
    void this.syncUrl();
    this.focusCompareTitle();
  }

  /** From the comparison to the sheet. */
  closeCompare(): void {
    this.comparing.set(false);
    void this.syncUrl();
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
      void this.syncUrl(true);
      this.showSheetAgain();
    }
  }

  /** A comment or review for a team that has dropped out can't be saved, or reached. One being saved may still make it. */
  private dropDrafts(rows: ReviewBoardRow[]): void {
    const active = new Set(rows.map((row) => row.teamId));
    const names = (ids: string[]) =>
      ids.map((id) => this.applications().find((application) => application.teamId === id)?.teamName ?? 'A team').join(', ');
    const notices: string[] = [];
    const comments = this.drafts.teams().filter((id) => !active.has(id));
    if (comments.length > 0) {
      for (const id of comments) this.drafts.drop(id);
      notices.push(
        `${names(comments)} dropped out of the season, so the comment${comments.length === 1 ? '' : 's'} you were writing there couldn't be posted.`,
      );
    }
    const reviews = this.failedReviews().map(({ teamId }) => teamId).filter((id) => !active.has(id));
    if (reviews.length > 0) {
      for (const id of reviews) this.forgetReview(id);
      notices.push(`${names(reviews)} dropped out of the season, so your review${reviews.length === 1 ? '' : 's'} there couldn't be saved.`);
    }
    if (notices.length > 0) this.draftNotice.set(notices.join(' '));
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
    this.returnTo = left.page;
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
    this.focusWhenLost(() => this.compareTitle()?.nativeElement);
  }

  /** Not away from something already in use: only once what was pressed is gone. */
  private focusWhenLost(target: () => HTMLElement | undefined): void {
    afterNextRender(
      () => {
        if (document.activeElement === document.body) target()?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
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
    this.dropDrafts(rows);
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
    this.refreshOpenApplication();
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
    this.applications.set(result.data.applications);
    this.forms.set(result.data.forms);
    this.seasons.set(result.data.seasons);
    // A team can have changed again since this was read.
    this.loadBehind();
  }

  // --- Opening an application ---------------------------------------------------

  /** Opens a team's application, or moves the modal to it: Back closes it either way. */
  async select(teamId: string): Promise<void> {
    if (teamId === this.selectedTeamId() || !this.canLeaveApplication()) return;
    const moving = !!this.selectedTeamId();
    const opened = this.openTeam(teamId);
    void this.syncUrl(moving);
    await opened;
  }

  private async openTeam(teamId: string): Promise<void> {
    if (!this.selectedTeamId()) this.pageBehind = window.scrollY;
    this.closeDetail();
    this.selectedTeamId.set(teamId);
    const left = this.leftReviews()[teamId];
    if (left) await this.reopenReview(teamId, left);
    else await this.loadDetail();
    // Next is gone at the last team, and so on.
    if (this.selectedTeamId() === teamId) this.focusWhenLost(() => this.applicationTitle()?.nativeElement);
  }

  /** As if the application had stayed open: Reload brings in anything newer. */
  private async reopenReview(teamId: string, { detail, draft, failure }: LeftReview): Promise<void> {
    this.forgetReview(teamId);
    this.detail.set(detail);
    this.draft.set(draft);
    if (failure) this.showSaveFailure(failure);
    else this.saving.set(true);
    const activity = this.loadActivity();
    this.refreshOpenApplication();
    await activity;
  }

  private forgetReview(teamId: string): void {
    this.leftReviews.update(({ [teamId]: _, ...others }) => others);
  }

  /** The notice is the only way back to a refused review, so it goes with it. */
  discardReview(teamId: string): void {
    if (confirm(`Discard the review of ${this.nameOf(teamId)} that wasn't saved?`)) this.forgetReview(teamId);
  }

  private nameOf(teamId: string): string {
    return this.allRows().get(teamId)?.board.teamName ?? 'a team';
  }

  /** Closes the modal, leaving the sheet or comparison as it was. */
  close(): void {
    const teamId = this.selectedTeamId();
    if (!teamId || !this.canLeaveApplication()) return;
    this.closeModal(teamId);
    // Its own entry goes too, so Back doesn't open it again.
    if (this.isOverPage()) this.location.back();
    else void this.syncUrl(true);
  }

  private closeModal(teamId: string): void {
    this.returnTo = window.scrollY;
    this.closeDetail();
    afterNextRender(() => (this.sheetView() ?? this.compareView())?.focusTeam(teamId), { injector: this.injector });
  }

  /** Whether the entry before this one in the browser's history is this page without the application. */
  private isOverPage(): boolean {
    return !!(this.location.getState() as { overPage?: boolean } | null)?.overPage;
  }

  private closeDetail(): void {
    this.selection++;
    const teamId = this.selectedTeamId();
    if (teamId && !this.drafts.of(teamId)?.saving) this.drafts.drop(teamId);
    const [detail, draft] = [this.detail(), this.draft()];
    if (teamId && detail && draft && this.saving()) {
      this.leftReviews.update((left) => ({ ...left, [teamId]: { detail, draft, failure: null } }));
    }
    this.selectedTeamId.set(null);
    // Forgets it now, so the same team opened again starts afresh.
    this.place();
    this.detail.set(null);
    this.detailLoading.set(false);
    this.detailError.set(null);
    this.activity.set(null);
    this.activityError.set(null);
    this.requestError.set(null);
    this.activitySeen = '';
    this.draft.set(null);
    this.saving.set(false);
    this.clearSaveState();
    this.commentError.set(null);
  }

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
      if (params.has('compare') && !comparing) void this.syncUrl(true);
    };
    if (season === current && team === this.selectedTeamId() && comparing === this.comparing()) {
      clearCompare();
      return;
    }
    if (season !== current ? !this.canLeave() : !this.canLeaveApplication()) {
      void this.syncUrl();
      return;
    }
    if (season !== current) {
      this.openSeason(season, team);
      return;
    }
    const before = this.selectedTeamId();
    if (team && team !== before) {
      const opened = this.openTeam(team);
      this.comparing.set(comparing);
      void opened;
      clearCompare();
      return;
    }
    if (before && !team) this.closeModal(before);
    clearCompare();
    if (comparing === this.comparing()) return;
    if (comparing) this.leaveSheet();
    this.comparing.set(comparing);
    if (comparing) this.focusCompareTitle();
    else this.showSheetAgain();
  }

  /** Loads the open application as it is now. What the reviewer has changed in the form stays. */
  async loadDetail(): Promise<void> {
    const teamId = this.selectedTeamId();
    if (!teamId) return;
    const selection = this.selection;
    const load = ++this.detailLoad;
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.savedMessage.set(null);
    this.requestLoad++;
    const board = this.board();
    const [detail] = await Promise.all([this.api.detail(teamId), this.loadActivity()]);
    if (selection !== this.selection || load !== this.detailLoad) return;
    this.detailLoading.set(false);
    if (!detail.ok) {
      this.detailError.set(detail.error);
      return;
    }
    this.clearSaveProblems();
    this.requestError.set(null);
    // If the live board moved while this loaded, its row is the newer one.
    const row = this.board() === board ? undefined : this.liveRow();
    this.showDetail(detail.data, row ?? detail.data.application.board);
    // Anything that came in while it loaded.
    this.refreshOpenApplication();
  }

  /** `board` is the application's list row: the newest there is, which `detail` may not have. */
  private showDetail(detail: ReviewDetailResponse, board: ReviewBoardRow): void {
    const before = this.detail();
    const draft = this.draft();
    const now = draftOf(detail.application);
    this.draft.set(before && draft ? rebaseDraft(draft, draftOf(before.application), now) : now);
    this.detail.set(detail);
    // The list shows it too, at once: the live board can be a moment behind.
    this.showInList(detail.application, board);
  }

  private showInList(opened: OpenedApplication, board: ReviewBoardRow): void {
    this.board.update((rows) => rows && rows.map((row) => (row.teamId === board.teamId ? board : row)));
    this.applications.update((applications) =>
      applications.map((application) => (application.teamId === opened.teamId ? opened : application)),
    );
    // What's open can be older than what the list had.
    this.loadBehind();
  }

  /** The history and comments are always current: they never change what a reviewer is deciding on. */
  async loadActivity(): Promise<void> {
    const teamId = this.selectedTeamId();
    if (!teamId) return;
    const selection = this.selection;
    const load = ++this.activityLoad;
    this.activitySeen = this.activityKey();
    const [history, comments] = await Promise.all([this.api.history(teamId), this.api.comments(teamId)]);
    if (selection !== this.selection || load !== this.activityLoad) return;
    if (!history.ok || !comments.ok) {
      this.activityError.set(!history.ok ? history.error : !comments.ok ? comments.error : null);
      return;
    }
    this.activityError.set(null);
    this.activity.set({ history: history.data, comments: comments.data });
    this.comments.set(teamId, comments.data);
    if (this.live().state !== 'live') {
      this.setCommentCount(teamId, comments.data.filter((comment) => !comment.deletedAt).length);
    }
  }

  /** The live board brings the count otherwise. */
  private setCommentCount(teamId: string, commentCount: number): void {
    const counted = <T extends ApplicationForReview>(application: T): T =>
      application.teamId === teamId ? { ...application, board: { ...application.board, commentCount } } : application;
    this.board.update((rows) => rows && rows.map((row) => (row.teamId === teamId ? { ...row, commentCount } : row)));
    this.applications.update((applications) => applications.map(counted));
    this.detail.update((detail) => detail && { ...detail, application: counted(detail.application) });
  }

  /** After the live board changes: keeps the open application's timeline and change request current. */
  private refreshOpenApplication(): void {
    const row = this.liveRow();
    const detail = this.detail();
    if (!row || !detail) return;
    if (this.activityKey() !== this.activitySeen) void this.loadActivity();
    // A reload under way brings the request too, and comes back here after.
    if (!this.detailLoading() && row.openRequestId !== (detail.application.openRequest?.id ?? null)) {
      void this.refreshOpenRequest(detail.application.teamId);
    }
  }

  /** Moves whenever the timeline would. */
  private activityKey(): string {
    const row = this.liveRow();
    return row
      ? JSON.stringify([row.reviewedAt, row.revisitAfterPlacements, row.lastChange?.at, row.commentsChangedAt])
      : '';
  }

  private async refreshOpenRequest(teamId: string, failures = 0): Promise<void> {
    const selection = this.selection;
    const load = ++this.requestLoad;
    const latest = await this.api.detail(teamId);
    const current = () => selection === this.selection && load === this.requestLoad;
    if (!current()) return;
    if (!latest.ok) {
      this.requestError.set(latest.error);
      const wait = RETRY_MS[failures];
      if (wait) setTimeout(() => current() && void this.refreshOpenRequest(teamId, failures + 1), wait);
      return;
    }
    this.requestError.set(null);
    const { openRequest } = latest.data.application;
    this.detail.update((detail) => detail && { ...detail, application: { ...detail.application, openRequest } });
  }

  retryOpenRequest(): void {
    const teamId = this.selectedTeamId();
    if (teamId) void this.refreshOpenRequest(teamId);
  }

  // --- Leaving with unsaved changes ----------------------------------------------

  private unsavedApplication(): boolean {
    const teamId = this.selectedTeamId();
    // A review or comment being saved isn't lost by leaving.
    return (this.changes().length > 0 && !this.saving()) || (!!teamId && this.drafts.unposted(teamId));
  }

  /** Asks before throwing away the open application's unsaved review or comment. */
  private canLeaveApplication(): boolean {
    return !this.unsavedApplication() || confirm("You haven't saved your changes to this application. Leave them?");
  }

  /** Whether a review is being saved, or was refused after its application closed. */
  private reviewsLeft(): boolean {
    return this.saving() || Object.keys(this.leftReviews()).length > 0;
  }

  /** Asks before throwing away anything unsaved on the page, comments in the sheet included. */
  canLeave(): boolean {
    if (this.unsavedApplication()) return this.canLeaveApplication();
    if (this.reviewsLeft()) return confirm("A review you made isn't saved yet. Leave it?");
    return !this.drafts.written() || confirm("You haven't posted a comment you wrote. Leave it?");
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsavedApplication() || this.reviewsLeft() || this.drafts.written()) event.preventDefault();
  }

  // --- Review ------------------------------------------------------------------------

  updateDraft<K extends keyof ReviewDraft>(key: K, value: ReviewDraft[K]): void {
    this.draft.update((draft) => draft && { ...draft, [key]: value });
    this.savedMessage.set(null);
    this.confirmPlayers.set(null);
  }

  private clearSaveState(): void {
    this.savedMessage.set(null);
    this.clearSaveProblems();
  }

  private clearSaveProblems(): void {
    this.saveError.set(null);
    this.confirmPlayers.set(null);
  }

  /** What Save does now: a review, just the flag, or confirming the review after the team changed something. */
  readonly saveLabel = computed(() => {
    if (this.saving()) return 'Saving…';
    const changes = this.changes();
    if (changes.length === 0 && this.detail()?.application.changesSinceReview) return 'Confirm Review';
    return changes.length === 1 && changes[0] === 'revisit' ? 'Save Flag' : 'Save Review';
  });

  async save(confirmPlayersOnOtherTeams = false): Promise<void> {
    const detail = this.detail();
    const draft = this.draft();
    if (!detail || !draft || this.saving()) return;
    this.clearSaveState();
    const { application } = detail;
    const changes = this.changes();
    if (changes.length === 0 && !application.changesSinceReview) {
      this.saveError.set({
        message: "There's nothing to save yet. Change the status, notes or flag first.",
        conflict: false,
      });
      return;
    }

    const { teamId } = application;
    const load = this.listLoad;
    const flagOnly = changes.length === 1 && changes[0] === 'revisit';
    this.saving.set(true);
    const result = flagOnly
      ? await this.api.setRevisit(application.teamId, draft.revisit)
      : await this.api.review(
          application.teamId,
          {
            reviewStatus: draft.reviewStatus,
            // The page doesn't show the score, and a review must not lose it.
            vesaAffinityScore: application.vesaAffinityScore,
            reviewNotes: draft.notes.trim() || null,
            revisitAfterPlacements: draft.reviewStatus === 'pending' && draft.revisit,
          },
          {
            updatedAt: application.updatedAt,
            reviewedAt: application.reviewedAt,
            revisitAfterPlacements: application.revisitAfterPlacements,
          },
          confirmPlayersOnOtherTeams,
        );
    // Another season, or signed out.
    if (load !== this.listLoad) return;
    const failure: SaveFailure | null = result.ok
      ? null
      : {
          error: [result.error, ...(result.problems ?? [])].join(' '),
          conflict: result.status === 409,
          confirmPlayers: result.playersOnOtherTeams ?? null,
        };
    if (teamId !== this.selectedTeamId()) {
      // Closed while it saved: the sheet still shows it.
      if (result.ok) {
        this.forgetReview(teamId);
        const saved = this.withResult(application, result.data, flagOnly);
        this.showInList(saved, this.savedRow(saved, flagOnly, this.allRows().get(teamId)?.board));
      } else {
        this.leftReviews.update((left) => ({ ...left, [teamId]: { ...left[teamId], failure } }));
        const rows = this.board();
        if (rows) this.dropDrafts(rows);
      }
      return;
    }
    this.saving.set(false);
    if (!result.ok) {
      this.showSaveFailure(failure!);
      return;
    }
    // The change request may have moved while this saved.
    const current = this.detail() ?? detail;
    const saved = this.withResult(current.application, result.data, flagOnly);
    this.showDetail({ ...current, application: saved }, this.savedRow(saved, flagOnly, this.row()));
    // A reload under way may have read the application before this save.
    if (this.detailLoading()) void this.loadDetail();
    this.savedMessage.set(
      flagOnly
        ? `Saved: ${saved.revisitAfterPlacements ? 'marked to revisit after placements' : 'flag cleared'}`
        : `Saved: ${REVIEW_STATUS_LABELS[saved.reviewStatus]}`,
    );
    // The live board brings this about otherwise.
    if (this.live().state !== 'live') void this.loadActivity();
  }

  private showSaveFailure({ error, conflict, confirmPlayers }: SaveFailure): void {
    if (confirmPlayers) this.confirmPlayers.set(confirmPlayers);
    else this.saveError.set({ message: error, conflict });
  }

  /** Who made the review the form shows: only a name that goes with its time. */
  readonly lastReviewer = computed(() => {
    const application = this.detail()?.application;
    if (!application) return null;
    return [application.board, this.row()].find((row) => sameInstant(row?.reviewedAt, application.reviewedAt))?.reviewedBy ?? null;
  });

  /** The application with what a save answered. */
  private withResult(application: OpenedApplication, result: Partial<OpenedApplication>, flagOnly: boolean): OpenedApplication {
    const saved: OpenedApplication = {
      ...application,
      ...result,
      // A review covers everything the team had changed.
      changesSinceReview: flagOnly ? application.changesSinceReview : null,
    };
    // Without the live board, the list shows this row.
    return { ...saved, board: this.withSave(saved.board, saved, flagOnly) };
  }

  /** The list row after a save: `row` as it is now, with only what the save changed. */
  private savedRow(saved: OpenedApplication, flagOnly: boolean, row: ReviewBoardRow | null = saved.board): ReviewBoardRow {
    row ??= saved.board;
    // The live board already has this review, or a later one.
    if (!flagOnly && row.reviewedAt && saved.reviewedAt && Date.parse(row.reviewedAt) >= Date.parse(saved.reviewedAt)) {
      return row;
    }
    return this.withSave(row, saved, flagOnly);
  }

  private withSave(row: ReviewBoardRow, saved: OpenedApplication, flagOnly: boolean): ReviewBoardRow {
    if (flagOnly) return { ...row, revisitAfterPlacements: saved.revisitAfterPlacements };
    return {
      ...row,
      updatedAt: saved.updatedAt,
      reviewStatus: saved.reviewStatus,
      vesaAffinityScore: saved.vesaAffinityScore,
      revisitAfterPlacements: saved.revisitAfterPlacements,
      reviewedAt: saved.reviewedAt,
      reviewedBy: this.me(),
      changedSinceReview: false,
    };
  }

  private me(): ReviewerRef | null {
    const session = this.auth.session();
    return session?.discordId
      ? { playerId: session.playerId ?? '', discordId: session.discordId, name: session.displayName }
      : null;
  }

  // --- Comments --------------------------------------------------------------------------

  writeComment(text: string): void {
    const teamId = this.selectedTeamId();
    if (teamId) this.drafts.write(teamId, text);
  }

  async addComment(): Promise<void> {
    const teamId = this.selectedTeamId();
    // An earlier delete's error would look like this comment's.
    this.commentError.set(null);
    if (teamId) await this.drafts.post(teamId);
  }

  onCommentKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.addComment();
    }
  }

  /** Starts a comment with a question, to say what it's about. */
  commentOn(question: string): void {
    const text = this.commentDraft()?.text.trimEnd();
    if (this.commentDraft()?.saving) return;
    this.writeComment(`${text ? `${text}\n\n` : ''}${question}: `);
    const goToEnd = () => {
      const box = this.commentBox()?.nativeElement;
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    };
    // Forms fill the box in just after it's drawn.
    afterNextRender(() => setTimeout(goToEnd), { injector: this.injector });
  }

  /** The team's row says so, but it can be filtered out, scrolled away or behind another application. */
  private onCommentFailed(teamId: string): void {
    const rows = this.board();
    if (rows && !rows.some((row) => row.teamId === teamId)) {
      this.dropDrafts(rows);
      return;
    }
    const draft = this.drafts.of(teamId);
    if (!draft || teamId === this.selectedTeamId()) return;
    afterNextRender(
      () => {
        const errors = this.host.nativeElement.querySelectorAll<HTMLElement>('[data-failed-comment]');
        if (this.inSight([...errors].find((error) => error.dataset['failedComment'] === teamId))) return;
        this.unseenFailures.update((failures) => [...failures.filter((failure) => failure.teamId !== teamId), { teamId, draft }]);
      },
      { injector: this.injector },
    );
  }

  private inSight(element?: Element): boolean {
    if (!element) return false;
    const { left, top, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }

  dismissFailedComments(): void {
    this.unseenFailures.set([]);
  }

  /** Shows a comment just posted or deleted, whatever is open by now. */
  private onCommentChange(comment: LeagueApplicationComment): void {
    const { teamId } = comment;
    this.comments.put(comment);
    if (teamId === this.selectedTeamId()) {
      this.showComment(comment);
    } else if (this.live().state !== 'live') {
      const before = this.allRows().get(teamId)?.board.commentCount ?? 0;
      const count = before + (comment.deletedAt ? -1 : 1);
      this.setCommentCount(teamId, this.comments.of(teamId)?.length ?? Math.max(0, count));
    }
  }

  async deleteComment(commentId: string): Promise<void> {
    if (!confirm('Delete this comment? Other reviewers will see that you deleted one.')) return;
    const selection = this.selection;
    const load = this.listLoad;
    this.commentError.set(null);
    const result = await this.api.deleteComment(commentId);
    // Another season, or signed out.
    if (load !== this.listLoad) return;
    if (!result.ok && selection === this.selection) this.commentError.set(result.error);
    if (result.ok) this.onCommentChange(result.data);
  }

  /** Puts a new or just-deleted comment in the thread; the live board may have already. */
  private showComment(comment: LeagueApplicationComment): void {
    this.activity.update(
      (activity) =>
        activity && { ...activity, comments: [...activity.comments.filter(({ id }) => id !== comment.id), comment] },
    );
    // Takes over from any answer still on its way from before this comment changed.
    void this.loadActivity();
  }

  // --- Template helpers --------------------------------------------------------------------

  name(ref: ReviewerRef): string {
    return reviewerName(ref, this.myDiscordId());
  }

  isMe(ref: ReviewerRef): boolean {
    return ref.discordId === this.myDiscordId();
  }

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

  /** What to tell the reviewer while the list isn't live. */
  readonly liveProblem = computed(() => {
    const live = this.live();
    if (live.state === 'reconnecting') {
      return `Live updates stopped (${live.reason}). Reconnecting… You can keep working: every save is checked against the latest version.`;
    }
    return live.state === 'stopped'
      ? `Live updates are off (${live.reason}). Reload the page to see other reviewers' changes.`
      : null;
  });

  /** Puts what's open in the address. `replace` when Back shouldn't come back to it. */
  private syncUrl(replace = false): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { season: this.seasonId(), team: this.selectedTeamId(), compare: this.comparing() ? 1 : null },
      replaceUrl: replace,
      // For isOverPage; an application's entry always follows one without it.
      state: this.selectedTeamId() ? { overPage: true } : undefined,
    });
  }
}

function sameRow(a: SheetRow, b: SheetRow): boolean {
  return a.application === b.application && a.board === b.board && a.signup === b.signup && a.comments === b.comments && a.form === b.form;
}
