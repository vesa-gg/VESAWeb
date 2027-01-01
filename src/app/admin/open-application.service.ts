import { DestroyRef, ElementRef, Injectable, Injector, afterNextRender, computed, inject, linkedSignal, signal, type Signal } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, Scroll, type Params } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { REVIEW_STATUS_LABELS } from '../services/league-application.service';
import {
  ApplicationReviewApiService,
  type ReviewDetailResponse,
  type ReviewHistoryResponse,
} from './application-review-api.service';
import {
  buildTimeline,
  changedFields,
  changesSinceReview,
  draftChanges,
  draftOf,
  playerDetails,
  rebaseDraft,
  reviewerName,
  sameInstant,
  signupAnswers,
  staleReasons,
  type LeagueApplicationComment,
  type OpenedApplication,
  type PlayerOnOtherTeam,
  type ReviewBoardRow,
  type ReviewDraft,
  type ReviewerRef,
} from './application-review';
import { CommentDrafts, type CommentDraft } from './comment-drafts';
import type { LiveState } from './live-connection.service';
import { RETRY_MS } from './team-reloads';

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

/** What the page under the modal knows, and does with what happens in it. */
export interface ReviewPage {
  /** The live connection `rows` come over. */
  live: Signal<LiveState>;
  /** The season's live review rows; null until they arrive. A team without one has dropped out. */
  rows: Signal<ReviewBoardRow[] | null>;
  /** The teams Previous and Next go through; null for no Previous and Next. */
  order: Signal<{ teamId: string; teamName: string }[] | null>;
  /** Shown instead of "3 of 20" when the open team isn't in `order`. */
  outsideOrder: string;
  /** What the page itself has in its address. */
  address: () => Params;
  /** Also for a team that has just dropped out. */
  teamName: (teamId: string) => string | undefined;
  /** A team's row as the page shows it, live or not. */
  rowOf: (teamId: string) => ReviewBoardRow | undefined;
  /** Shows a newer row at once: the live connection can be a moment behind. */
  showRow: (row: ReviewBoardRow, opened: OpenedApplication) => void;
  showCommentCount: (teamId: string, count: number) => void;
  /** Puts the focus back on a team once its application closes. */
  focusTeam: (teamId: string) => void;
  /** For a page that shows the comments too. `commentChanged` says how many the team has now, if it knows. */
  commentsLoaded?: (teamId: string, comments: LeagueApplicationComment[]) => void;
  commentChanged?: (comment: LeagueApplicationComment) => number | undefined;
}

/**
 * The application open in the review modal: what it shows, the review and
 * comment being written, saving them, and its address. The review page and
 * the lobby board each provide their own, with CommentDrafts, and attach
 * themselves to it; ApplicationReviewComponent draws it.
 *
 * `?team=` is the open application's address, next to the page's own. There's
 * always an entry without it before it in the browser's history, so Back
 * closes the modal (docs/adr/0004).
 */
@Injectable()
export class OpenApplicationService {
  private readonly api = inject(ApplicationReviewApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly drafts = inject(CommentDrafts);

  private page!: ReviewPage;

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
      this.page.teamName(this.selectedTeamId() ?? '') ??
      'Application',
  );
  /** "3 of 20", or why it has no place in the page's order; null without an order. */
  readonly place = computed(() => {
    const order = this.page.order();
    const at = order?.findIndex((team) => team.teamId === this.selectedTeamId()) ?? -1;
    return order && (at < 0 ? this.page.outsideOrder : `${at + 1} of ${order.length}`);
  });
  /** The page's order when the open application was last in it, so its place stays once it's gone. */
  private readonly lastOrder = linkedSignal<{ teamId: string | null; ids: string[] }, { teamId: string; ids: string[] } | null>({
    source: () => ({ teamId: this.selectedTeamId(), ids: this.page.order()?.map((team) => team.teamId) ?? [] }),
    computation: ({ teamId, ids }, before) => {
      if (teamId && ids.includes(teamId)) return { teamId, ids };
      return before?.value?.teamId === teamId ? before.value : null;
    },
  });
  /** The nearest teams before and after it that are still in the order. */
  private readonly neighbours = computed(() => {
    const last = this.lastOrder();
    const order = this.page.order();
    if (!last || !order) return { previous: null, next: null };
    const teams = new Map(order.map((team) => [team.teamId, team]));
    const at = last.ids.indexOf(last.teamId);
    return {
      previous: last.ids.slice(0, at).flatMap((id) => teams.get(id) ?? []).at(-1) ?? null,
      next: last.ids.slice(at + 1).flatMap((id) => teams.get(id) ?? [])[0] ?? null,
    };
  });
  readonly previous = computed(() => this.neighbours().previous);
  readonly next = computed(() => this.neighbours().next);
  readonly myDiscordId = computed(() => this.auth.session()?.discordId ?? null);
  /** The open application's row on the page's live list; undefined until that arrives, or once the team drops. */
  private readonly liveRow = computed(() => this.page.rows()?.find((row) => row.teamId === this.selectedTeamId()));
  /** Its flags as they are now, or as loaded without the live list. */
  readonly row = computed(() => this.liveRow() ?? this.detail()?.application.board ?? null);
  /** The team dropped while its application was open. */
  readonly dropped = computed(() => !!this.detail() && !!this.page.rows() && !this.liveRow());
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
  private selection = 0;
  private activityLoad = 0;
  private requestLoad = 0;
  private detailLoad = 0;
  /** The live row the activity was last loaded for (activityKey). */
  private activitySeen = '';

  /** Bumped when the season or the user changes, so a save's answer from before it is dropped. */
  private visit = 0;
  /** Where to put the page once the router has scrolled it to the top. */
  returnTo: number | null = null;
  /** Where the page under the modal is: it stays there. */
  private pageBehind = 0;

  constructor() {
    this.drafts.onPosted = (comment) => this.onCommentChange(comment);
    this.drafts.onFailed = (teamId) => this.onCommentFailed(teamId);
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      const page = this.selectedTeamId() ? this.pageBehind : this.returnTo;
      if (event instanceof Scroll && page !== null) {
        this.returnTo = null;
        // The router scrolls once everyone has this event.
        queueMicrotask(() => window.scrollTo(0, page));
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.drafts.clear();
      this.visit++;
      this.selection++;
    });
  }

  live(): LiveState {
    return this.page.live();
  }

  /** Called once, by the page that provides it. */
  attach(page: ReviewPage): void {
    this.page = page;
  }

  /** Forgets everything, for another season or user. */
  reset(): void {
    this.visit++;
    this.closeDetail();
    this.drafts.clear();
    this.leftReviews.set({});
    this.draftNotice.set(null);
  }

  // --- Opening and closing --------------------------------------------------------

  /** Opens a team's application, or moves the modal to it: Back closes it either way. */
  async select(teamId: string): Promise<void> {
    if (teamId === this.selectedTeamId() || !this.canLeaveApplication()) return;
    const moving = !!this.selectedTeamId();
    const opened = this.openTeam(teamId);
    void this.syncUrl(moving);
    await opened;
  }

  /** Opens the team in the address, as the page loads. */
  async openFromAddress(teamId: string): Promise<void> {
    if (this.isOverPage()) {
      // A reload: the entry before it is there already.
      void this.openTeam(teamId);
      void this.syncUrl(true);
      return;
    }
    const visit = this.visit;
    await this.syncUrl(true);
    if (visit === this.visit) void this.select(teamId);
  }

  /** Closes the modal, leaving the page as it was. */
  close(): void {
    const teamId = this.selectedTeamId();
    if (!teamId || !this.canLeaveApplication()) return;
    this.closeModal(teamId);
    // Its own entry goes too, so Back doesn't open it again.
    if (this.isOverPage()) this.location.back();
    else void this.syncUrl(true);
  }

  closeModal(teamId: string): void {
    this.returnTo = window.scrollY;
    this.closeDetail();
    afterNextRender(() => this.page.focusTeam(teamId), { injector: this.injector });
  }

  /** Whether the entry before this one in the browser's history is this page without the application. */
  private isOverPage(): boolean {
    return !!(this.location.getState() as { overPage?: boolean } | null)?.overPage;
  }

  /** Puts what's open in the address. `replace` when Back shouldn't come back to it. */
  syncUrl(replace = false): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...this.page.address(), team: this.selectedTeamId() },
      replaceUrl: replace,
      // For isOverPage; an application's entry always follows one without it.
      state: this.selectedTeamId() ? { overPage: true } : undefined,
    });
  }

  private nameOf(teamId: string): string {
    return this.page.teamName(teamId) ?? 'a team';
  }

  /** The live list brings the count otherwise. */
  private setCommentCount(teamId: string, commentCount: number): void {
    this.page.showCommentCount(teamId, commentCount);
    this.detail.update((detail) =>
      detail?.application.teamId === teamId
        ? { ...detail, application: { ...detail.application, board: { ...detail.application.board, commentCount } } }
        : detail,
    );
  }

  /** Whether closing the tab would lose anything. */
  unsaved(): boolean {
    return this.unsavedApplication() || this.reviewsLeft() || this.drafts.written();
  }

  /** A comment or review for a team that has dropped out can't be saved, or reached. One being saved may still make it. */
  dropDrafts(rows: ReviewBoardRow[]): void {
    const active = new Set(rows.map((row) => row.teamId));
    const names = (ids: string[]) =>
      ids.map((id) => this.page.teamName(id) ?? 'A team').join(', ');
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

  async openTeam(teamId: string): Promise<void> {
    if (!this.selectedTeamId()) this.pageBehind = window.scrollY;
    this.closeDetail();
    this.selectedTeamId.set(teamId);
    const left = this.leftReviews()[teamId];
    if (left) await this.reopenReview(teamId, left);
    else await this.loadDetail();
    // Next is gone at the last team, and so on.
    if (this.selectedTeamId() === teamId) focusWhenLost(() => this.host.nativeElement.querySelector<HTMLElement>('#application-title'), this.injector);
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
    this.lastOrder();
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
    const board = this.page.rows();
    const [detail] = await Promise.all([this.api.detail(teamId), this.loadActivity()]);
    if (selection !== this.selection || load !== this.detailLoad) return;
    this.detailLoading.set(false);
    if (!detail.ok) {
      this.detailError.set(detail.error);
      return;
    }
    this.clearSaveProblems();
    this.requestError.set(null);
    // If the live list moved while this loaded, its row is the newer one.
    const row = this.page.rows() === board ? undefined : this.liveRow();
    this.showDetail(detail.value, row ?? detail.value.application.board);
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
    // The list shows it too, at once: the live list can be a moment behind.
    this.page.showRow(board, detail.application);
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
    this.activity.set({ history: history.value, comments: comments.value });
    this.page.commentsLoaded?.(teamId, comments.value);
    if (this.page.live().state !== 'live') {
      this.setCommentCount(teamId, comments.value.filter((comment) => !comment.deletedAt).length);
    }
  }

  /** After the live list changes: keeps the open application's timeline and change request current. */
  refreshOpenApplication(): void {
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
    const { openRequest } = latest.value.application;
    this.detail.update((detail) => detail && { ...detail, application: { ...detail.application, openRequest } });
  }

  retryOpenRequest(): void {
    const teamId = this.selectedTeamId();
    if (teamId) void this.refreshOpenRequest(teamId);
  }

  private unsavedApplication(): boolean {
    const teamId = this.selectedTeamId();
    // A review or comment being saved isn't lost by leaving.
    return (this.changes().length > 0 && !this.saving()) || (!!teamId && this.drafts.unposted(teamId));
  }

  /** Asks before throwing away the open application's unsaved review or comment. */
  canLeaveApplication(): boolean {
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
    const load = this.visit;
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
    if (load !== this.visit) return;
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
        const saved = this.withResult(application, result.value, flagOnly);
        this.page.showRow(this.savedRow(saved, flagOnly, this.page.rowOf(teamId)), saved);
      } else {
        this.leftReviews.update((left) => ({ ...left, [teamId]: { ...left[teamId], failure } }));
        const rows = this.page.rows();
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
    const saved = this.withResult(current.application, result.value, flagOnly);
    this.showDetail({ ...current, application: saved }, this.savedRow(saved, flagOnly, this.row()));
    // A reload under way may have read the application before this save.
    if (this.detailLoading()) void this.loadDetail();
    this.savedMessage.set(
      flagOnly
        ? `Saved: ${saved.revisitAfterPlacements ? 'marked to revisit after placements' : 'flag cleared'}`
        : `Saved: ${REVIEW_STATUS_LABELS[saved.reviewStatus]}`,
    );
    // The live list brings this about otherwise.
    if (this.page.live().state !== 'live') void this.loadActivity();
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
    // Without the live list, the list shows this row.
    return { ...saved, board: this.withSave(saved.board, saved, flagOnly) };
  }

  /** The list row after a save: `row` as it is now, with only what the save changed. */
  private savedRow(saved: OpenedApplication, flagOnly: boolean, row: ReviewBoardRow | null = saved.board): ReviewBoardRow {
    row ??= saved.board;
    // The live list already has this review, or a later one.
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

  /** Starts a comment with a question, to say what it's about. */
  commentOn(question: string): void {
    const text = this.commentDraft()?.text.trimEnd();
    if (this.commentDraft()?.saving) return;
    this.writeComment(`${text ? `${text}\n\n` : ''}${question}: `);
    const goToEnd = () => {
      const box = this.host.nativeElement.querySelector<HTMLTextAreaElement>('#application-comment');
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    };
    // Forms fill the box in just after it's drawn.
    afterNextRender(() => setTimeout(goToEnd), { injector: this.injector });
  }

  /** The team's row says so, but it can be filtered out, scrolled away or behind another application. */
  private onCommentFailed(teamId: string): void {
    const rows = this.page.rows();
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
    const loaded = this.page.commentChanged?.(comment);
    if (teamId === this.selectedTeamId()) {
      this.showComment(comment);
    } else if (this.page.live().state !== 'live') {
      const before = this.page.rowOf(teamId)?.commentCount ?? 0;
      const count = before + (comment.deletedAt ? -1 : 1);
      this.setCommentCount(teamId, loaded ?? Math.max(0, count));
    }
  }

  async deleteComment(commentId: string): Promise<void> {
    if (!confirm('Delete this comment? Other reviewers will see that you deleted one.')) return;
    const selection = this.selection;
    const load = this.visit;
    this.commentError.set(null);
    const result = await this.api.deleteComment(commentId);
    // Another season, or signed out.
    if (load !== this.visit) return;
    if (!result.ok && selection === this.selection) this.commentError.set(result.error);
    if (result.ok) this.onCommentChange(result.value);
  }

  /** Puts a new or just-deleted comment in the thread; the live list may have already. */
  private showComment(comment: LeagueApplicationComment): void {
    this.activity.update(
      (activity) =>
        activity && { ...activity, comments: [...activity.comments.filter(({ id }) => id !== comment.id), comment] },
    );
    // Takes over from any answer still on its way from before this comment changed.
    void this.loadActivity();
  }

  name(ref: ReviewerRef): string {
    return reviewerName(ref, this.myDiscordId());
  }

  isMe(ref: ReviewerRef): boolean {
    return ref.discordId === this.myDiscordId();
  }

  readonly liveLabel = computed(() => {
    switch (this.page.live().state) {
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
    const live = this.page.live();
    if (live.state === 'reconnecting') {
      return `Live updates stopped (${live.reason}). Reconnecting… You can keep working: every save is checked against the latest version.`;
    }
    return live.state === 'stopped'
      ? `Live updates are off (${live.reason}). Reload the page to see other reviewers' changes.`
      : null;
  });
}

/** Moves the focus, but not away from something already in use: only once what was pressed is gone. */
export function focusWhenLost(target: () => HTMLElement | null | undefined, injector: Injector): void {
  afterNextRender(
    () => {
      if (document.activeElement === document.body) target()?.focus({ preventScroll: true });
    },
    { injector },
  );
}
