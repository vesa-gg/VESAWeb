import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import {
  ApplicationReviewApiService,
  type LiveState,
  type ReviewDetailResponse,
  type ReviewHistoryResponse,
} from '../../admin/application-review-api.service';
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
  filterableQuestions,
  mergeBoard,
  playerDetails,
  rebaseDraft,
  reviewerName,
  sameInstant,
  scoreOf,
  scoreProblem,
  signupAnswers,
  sortItems,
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
  type SortKey,
  type StatusFilter,
} from '../../admin/application-review';
import {
  REVIEW_STATUS_LABELS,
  type ApplicationReviewStatus,
  type LeagueApplicationForm,
} from '../../services/league-application.service';

/** Waits before loading the list or a change request again after it fails. */
const REFRESH_RETRY_MS = [3_000, 10_000, 30_000];

const REVIEW_STATUSES = Object.keys(REVIEW_STATUS_LABELS) as ApplicationReviewStatus[];

/** What was said and done about the open application. */
interface Activity {
  history: ReviewHistoryResponse;
  comments: LeagueApplicationComment[];
}

/**
 * Reviewing a season's league applications together
 * (league_application_reviewer; docs/specs/application-review.md in core).
 *
 * - The list is live: the Worker relays a Hasura subscription, so everyone's
 *   reviews, comments and edits show up without a reload.
 * - The answers and review on screen don't change while a reviewer reads. If
 *   someone else changes them, the page says what changed and offers a
 *   reload, which keeps the reviewer's unsaved changes. Core refuses a save
 *   against anything out of date.
 * - `?season=&team=` opens a team's review, for links from elsewhere.
 */
@Component({
  selector: 'app-admin-applications',
  imports: [DatePipe, DecimalPipe, FormsModule, RouterModule, ApplicationQuestionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-applications.component.html',
  styleUrl: './admin-applications.component.css',
})
export class AdminApplicationsComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApplicationReviewApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly statusLabels = REVIEW_STATUS_LABELS;
  readonly timingLabels = TIMING_LABELS;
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
  /** The list is missing a new team or changed answers, and loading it again kept failing. */
  readonly refreshError = signal<string | null>(null);

  // --- The list ---
  readonly seasons = signal<LeagueApplicationSeason[]>([]);
  readonly seasonId = signal<string | null>(null);
  private readonly applications = signal<ApplicationForReview[]>([]);
  private readonly forms = signal<Record<string, LeagueApplicationForm>>({});
  private readonly board = signal<ReviewBoardRow[] | null>(null);
  readonly live = signal<LiveState>({ state: 'connecting' });
  readonly filters = signal<ReviewFilters>(EMPTY_FILTERS);
  readonly sort = signal<SortKey>('submitted');

  private readonly merged = computed(() => mergeBoard(this.applications(), this.board()));
  private readonly filtered = computed(() => filterItems(this.merged().items, this.filters(), this.forms()));
  readonly counts = computed(() => this.filtered().counts);
  readonly items = computed(() => sortItems(this.filtered().shown, this.sort()));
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
  /** Shown once Save was pressed with a bad score (docs/adr/0002). */
  readonly showScoreProblem = signal(false);
  /** Set when taking back a rejection puts these players on two teams: the reviewer confirms first. */
  readonly confirmPlayers = signal<PlayerOnOtherTeam[] | null>(null);
  private readonly scoreInput = viewChild<ElementRef<HTMLInputElement>>('scoreInput');

  readonly commentText = signal('');
  readonly commentSaving = signal(false);
  readonly commentError = signal<string | null>(null);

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
  readonly scoreProblem = computed(() => {
    const draft = this.draft();
    return draft && this.showScoreProblem() ? scoreProblem(draft) : null;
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
  private selection = 0;
  /** Bumped on every request of its kind, so only the latest answer is used. */
  private refreshLoad = 0;
  private activityLoad = 0;
  private requestLoad = 0;
  private detailLoad = 0;
  private refreshFailures = 0;
  /** The Nhost user the page is loaded for. */
  private loadedFor: string | null = null;
  /** The live row the activity was last loaded for (activityKey). */
  private activitySeen = '';

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopLive?.();
      this.resetRefresh();
      this.listLoad++;
      this.selection++;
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
  }

  signIn(): void {
    // Comes back to the same season and team.
    this.auth.signIn(this.router.url);
  }

  // --- List ---------------------------------------------------------------------

  private async loadList(seasonId: string | null, openTeamId: string | null = null): Promise<void> {
    const load = ++this.listLoad;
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
    this.startLive();
    if (openTeamId) {
      void this.select(openTeamId);
    } else {
      this.syncUrl();
    }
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
    this.clearSeason();
    this.seasonId.set(select.value);
    // So trying again after a failed load doesn't reopen the last season's team.
    this.syncUrl();
    void this.loadList(select.value);
  }

  setFilter<K extends keyof ReviewFilters>(key: K, value: ReviewFilters[K]): void {
    this.filters.update((filters) => ({
      ...filters,
      [key]: value,
      // A new question means its old option no longer applies.
      ...(key === 'questionKey' && { optionValue: '' }),
    }));
  }

  clearFilters(): void {
    this.filters.set(EMPTY_FILTERS);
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
    this.board.set(rows);
    // Wait a moment: several teams can change at once near a deadline.
    if (this.merged().outOfDate) this.scheduleRefresh(1500);
    this.refreshOpenApplication();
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
    this.refreshError.set(null);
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
      const wait = REFRESH_RETRY_MS[this.refreshFailures++];
      if (wait) this.scheduleRefresh(wait);
      else this.refreshError.set(result.error);
      return;
    }
    this.refreshFailures = 0;
    this.refreshError.set(null);
    // A reload already waiting stays: it's for a change this answer may have missed.
    this.applications.set(result.data.applications);
    this.forms.set(result.data.forms);
    this.seasons.set(result.data.seasons);
  }

  // --- Opening an application ---------------------------------------------------

  async select(teamId: string): Promise<void> {
    if (teamId === this.selectedTeamId() || !this.canLeave()) return;
    this.closeDetail();
    this.selectedTeamId.set(teamId);
    this.syncUrl();
    await this.loadDetail();
  }

  close(): void {
    if (!this.canLeave()) return;
    this.closeDetail();
    this.syncUrl();
  }

  private closeDetail(): void {
    this.selection++;
    this.selectedTeamId.set(null);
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
    this.commentText.set('');
    this.commentSaving.set(false);
    this.commentError.set(null);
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
    this.board.update((rows) => rows && rows.map((row) => (row.teamId === board.teamId ? board : row)));
    this.applications.update((applications) =>
      applications.map((application) =>
        application.teamId === detail.application.teamId ? detail.application : application,
      ),
    );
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
      const wait = REFRESH_RETRY_MS[failures];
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

  private unsaved(): boolean {
    return this.changes().length > 0 || !!this.commentText().trim();
  }

  /** Asks before throwing away an unsaved review or comment. */
  canLeave(): boolean {
    return !this.unsaved() || confirm("You haven't saved your changes to this application. Leave them?");
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved()) event.preventDefault();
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
    this.showScoreProblem.set(false);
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
    if (scoreProblem(draft)) {
      this.showScoreProblem.set(true);
      this.scoreInput()?.nativeElement.focus();
      return;
    }
    const { application } = detail;
    const changes = this.changes();
    if (changes.length === 0 && !application.changesSinceReview) {
      this.saveError.set({
        message: "There's nothing to save yet. Change the status, score, notes or flag first.",
        conflict: false,
      });
      return;
    }

    const selection = this.selection;
    const flagOnly = changes.length === 1 && changes[0] === 'revisit';
    this.saving.set(true);
    const result = flagOnly
      ? await this.api.setRevisit(application.teamId, draft.revisit)
      : await this.api.review(
          application.teamId,
          {
            reviewStatus: draft.reviewStatus,
            vesaAffinityScore: scoreOf(draft),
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
    if (selection !== this.selection) return;
    this.saving.set(false);
    if (!result.ok) {
      if (result.playersOnOtherTeams) {
        this.confirmPlayers.set(result.playersOnOtherTeams);
      } else {
        this.saveError.set({
          message: [result.error, ...(result.problems ?? [])].join(' '),
          conflict: result.status === 409,
        });
      }
      return;
    }
    // The change request may have moved while this saved.
    const current = this.detail() ?? detail;
    const saved: OpenedApplication = {
      ...current.application,
      ...result.data,
      // A review covers everything the team had changed.
      changesSinceReview: flagOnly ? current.application.changesSinceReview : null,
    };
    // Without the live board, the list shows this row.
    saved.board = this.withSave(saved.board, saved, flagOnly);
    this.showDetail({ ...current, application: saved }, this.savedRow(saved, flagOnly));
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

  /** Who made the review the form shows: only a name that goes with its time. */
  readonly lastReviewer = computed(() => {
    const application = this.detail()?.application;
    if (!application) return null;
    return [application.board, this.row()].find((row) => sameInstant(row?.reviewedAt, application.reviewedAt))?.reviewedBy ?? null;
  });

  /** The list row after a save: the row as it is now, with only what the save changed. */
  private savedRow(saved: OpenedApplication, flagOnly: boolean): ReviewBoardRow {
    const row = this.row() ?? saved.board;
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

  async addComment(): Promise<void> {
    const teamId = this.selectedTeamId();
    if (!teamId || this.commentSaving()) return;
    const body = this.commentText().trim();
    if (!body) {
      this.commentError.set('Write a comment first');
      return;
    }
    this.commentSaving.set(true);
    this.commentError.set(null);
    const selection = this.selection;
    const result = await this.api.addComment(teamId, body);
    if (selection !== this.selection) return;
    this.commentSaving.set(false);
    if (!result.ok) {
      this.commentError.set([result.error, ...(result.problems ?? [])].join(' '));
      return;
    }
    this.commentText.set('');
    this.showComment(result.data);
  }

  onCommentKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.addComment();
    }
  }

  async deleteComment(commentId: string): Promise<void> {
    if (!confirm('Delete this comment? Other reviewers will see that you deleted one.')) return;
    const selection = this.selection;
    const result = await this.api.deleteComment(commentId);
    if (selection !== this.selection) return;
    if (!result.ok) {
      this.commentError.set(result.error);
      return;
    }
    this.commentError.set(null);
    this.showComment(result.data);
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

  private syncUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { season: this.seasonId(), team: this.selectedTeamId() },
      replaceUrl: true,
    });
  }
}
