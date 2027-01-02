import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationReviewApiService, type LiveHandlers } from '../../admin/application-review-api.service';
import type { LeagueApplicationComment, OpenedApplication, ReviewBoardRow } from '../../admin/application-review';
import { AuthService } from '../../auth/auth.service';
import { AdminApplicationsComponent } from './admin-applications.component';

const boardRow = (teamId: string, changes: Partial<ReviewBoardRow> = {}): ReviewBoardRow =>
  ({
    teamId,
    teamName: teamId,
    submittedAt: '2026-12-14T05:00:00Z',
    updatedAt: '2026-12-14T05:00:00Z',
    timing: 'on_time',
    reviewStatus: 'pending',
    vesaAffinityScore: null,
    revisitAfterPlacements: false,
    reviewedAt: null,
    reviewedBy: null,
    changedSinceReview: false,
    openRequestId: null,
    playersOnOtherTeams: [],
    commentCount: 0,
    commentsChangedAt: null,
    lastChange: null,
    ...changes,
  }) as ReviewBoardRow;

const application = (teamId: string, changes: Partial<ReviewBoardRow> = {}): OpenedApplication => {
  const board = boardRow(teamId, changes);
  return {
    teamId,
    teamName: teamId,
    submittedAt: board.submittedAt,
    updatedAt: board.updatedAt,
    reviewStatus: board.reviewStatus,
    vesaAffinityScore: board.vesaAffinityScore,
    reviewNotes: null,
    reviewedAt: board.reviewedAt,
    revisitAfterPlacements: false,
    changesSinceReview: null,
    openRequest: null,
    teamCompKnowledge: 'Two years of EEC',
    teamNoDays: '',
    additionalComments: '',
    players: [
      { playerId: 'p1', name: 'Ace', rank: 'Masters', platform: 'pc', previousSeasonDivision: 'Division2', previousSeasonTeamName: 'Old Owls', overstatId: '7', elo: 1523.5 },
      { playerId: 'p2', name: 'Bo', rank: 'Pred', platform: 'pc', previousSeasonDivision: 'None', previousSeasonTeamName: null, overstatId: null, elo: null },
    ],
    returningPlayers: 1,
    averagePreviousDivision: 2,
    answers: {},
    formId: 'form',
    board,
  } as unknown as OpenedApplication;
};

const comment = (id: string, teamId = 'Hawks') =>
  ({
    id,
    teamId,
    body: id,
    author: { playerId: 'p', discordId: '1', name: 'Alex' },
    createdAt: '2026-12-20T05:00:00Z',
    deletedAt: null,
  }) as unknown as LeagueApplicationComment;

const ok = <T>(value: T) => ({ ok: true as const, value });
const failed = { ok: false as const, status: 502, error: 'Something went wrong' };
const list = (teams: string[], seasonId = 'one') =>
  ok({ seasons: [{ id: seasonId, name: 'S15', applicationCount: teams.length }], seasonId, applications: teams.map((team) => application(team)), forms: {} });

/** A promise the test answers when it wants to. */
function later<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (answer = resolve));
  return { promise, answer };
}

describe('AdminApplicationsComponent', () => {
  let live: LiveHandlers;
  const stopLive = vi.fn();
  const userId = signal<string | null>('alex');
  const api = {
    list: vi.fn(),
    detail: vi.fn(),
    history: vi.fn(),
    comments: vi.fn(),
    seasonComments: vi.fn(),
    review: vi.fn(),
    setRevisit: vi.fn(),
    addComment: vi.fn(),
    deleteComment: vi.fn(),
    live: vi.fn((_season: string, handlers: LiveHandlers) => {
      live = handlers;
      return stopLive;
    }),
  };

  beforeEach(() => {
    // jsdom has no showModal; the browser's own is tried in Chrome.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    vi.useFakeTimers();
    localStorage.clear();
    userId.set('alex');
    stopLive.mockClear();
    for (const mock of Object.values(api)) mock.mockClear();
    api.list.mockReset().mockResolvedValue(list(['Hawks', 'Owls']));
    api.detail.mockReset().mockImplementation(async (team: string) => ok({ application: application(team), form: { questions: [] } }));
    api.history.mockReset().mockResolvedValue(ok({ signupHistory: [], reviewLog: [] }));
    api.seasonComments.mockReset().mockResolvedValue(ok([]));
    api.review.mockReset();
    api.comments.mockReset().mockResolvedValue(ok([]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { ready: Promise.resolve(), userId, signedIn: () => userId() !== null, session: signal({ discordId: '1', displayName: 'Alex' }) },
        },
        { provide: ApplicationReviewApiService, useValue: api },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  // jsdom draws nothing, so it can't say what's on top.
  beforeEach(() => Object.assign(document, { elementFromPoint: () => null }));
  afterEach(() => Reflect.deleteProperty(document, 'elementFromPoint'));

  const settle = () => vi.advanceTimersByTimeAsync(0);

  /** The page with its session restored and its list asked for. */
  async function create() {
    const fixture = TestBed.createComponent(AdminApplicationsComponent);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    return fixture;
  }

  /** The page with its list loaded and live, and Hawks open if asked. */
  async function open(team?: string) {
    const fixture = await create();
    live.state({ state: 'live' });
    live.board([boardRow('Hawks'), boardRow('Owls')]);
    const page = fixture.componentInstance;
    if (team) await page.review.select(team);
    fixture.detectChanges();
    const text = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent ?? '';
    };
    return { fixture, page, text };
  }
  const rowOf = (page: AdminApplicationsComponent, team: string) =>
    page.items().find((item) => item.board.teamId === team)?.board;

  describe('after a save', () => {
    const saved = { reviewStatus: 'accepted', vesaAffinityScore: null, reviewNotes: null, revisitAfterPlacements: false };

    it("keeps what the live list learned since the application was opened", async () => {
      const { page } = await open('Hawks');
      live.board([boardRow('Hawks', { commentCount: 2, openRequestId: 'request' }), boardRow('Owls')]);
      api.review.mockResolvedValue(ok({ ...saved, reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-14T05:00:00Z' }));
      page.review.updateDraft('reviewStatus', 'accepted');
      await page.review.save();
      expect(rowOf(page, 'Hawks')).toMatchObject({ reviewStatus: 'accepted', commentCount: 2, openRequestId: 'request' });
    });

    it("doesn't cover a later review that is already on the live list", async () => {
      const { page } = await open('Hawks');
      const answer = later<unknown>();
      api.review.mockReturnValue(answer.promise);
      page.review.updateDraft('reviewStatus', 'accepted');
      const saving = page.review.save();
      live.board([boardRow('Hawks', { reviewStatus: 'waitlisted', reviewedAt: '2026-12-20T05:01:00Z' }), boardRow('Owls')]);
      answer.answer(ok({ ...saved, reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-14T05:00:00Z' }));
      await saving;
      expect(rowOf(page, 'Hawks')?.reviewStatus).toBe('waitlisted');
    });
  });

  describe('who reviewed last', () => {
    const sam = { playerId: 's', discordId: '2', name: 'Sam' };
    const alex = { playerId: 'a', discordId: '1', name: 'Alex' };
    const bySam = { reviewedAt: '2026-12-19T05:00:00Z', reviewedBy: sam };

    /** The "Last reviewed" line, with the draft as loaded. */
    const lastReviewed = (fixture: Awaited<ReturnType<typeof open>>['fixture']) => {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').match(/Last reviewed .{0,40}/)?.[0];
    };

    it("is you after you save over someone else's review", async () => {
      api.detail.mockResolvedValue(ok({ application: application('Hawks', bySam), form: { questions: [] } }));
      const { fixture, page } = await open('Hawks');
      expect(lastReviewed(fixture)).toContain('by Sam');

      const reviewedAt = '2026-12-20T05:00:00Z';
      api.review.mockResolvedValue(
        ok({ reviewStatus: 'accepted', vesaAffinityScore: null, reviewNotes: null, revisitAfterPlacements: false, reviewedAt, updatedAt: reviewedAt }),
      );
      page.review.updateDraft('reviewStatus', 'accepted');
      await page.review.save();
      page.review.savedMessage.set(null);
      expect(lastReviewed(fixture)).toContain('by you');
      expect(page.review.detail()?.application.board).toMatchObject({ reviewedAt, reviewedBy: { discordId: '1' } });
    });

    it('never puts one review\'s time with another\'s name', async () => {
      // Alex's review landed after the board was read, before the application was.
      const opened = { ...application('Hawks', bySam), reviewedAt: '2026-12-20T05:00:00Z' };
      api.detail.mockResolvedValue(ok({ application: opened, form: { questions: [] } }));
      const { fixture } = await open('Hawks');
      expect(lastReviewed(fixture)).not.toContain('Sam');
      live.board([boardRow('Hawks', { reviewedAt: '2026-12-20T05:00:00+00:00', reviewedBy: alex }), boardRow('Owls')]);
      expect(lastReviewed(fixture)).toContain('by you');
    });
  });

  it("doesn't put an older row back when an application loads slowly", async () => {
    const { page } = await open();
    const answer = later<unknown>();
    api.detail.mockReturnValueOnce(answer.promise);
    const opening = page.review.select('Hawks');
    live.board([boardRow('Hawks', { commentCount: 3 }), boardRow('Owls')]);
    answer.answer(ok({ application: application('Hawks'), form: { questions: [] } }));
    await opening;
    expect(rowOf(page, 'Hawks')?.commentCount).toBe(3);
  });

  describe('when a new team signs up', () => {
    const withNew = () => [boardRow('Hawks'), boardRow('Owls'), boardRow('Foxes')];

    it('tries again by itself when loading it fails', async () => {
      const { page } = await open();
      api.list.mockResolvedValueOnce(failed).mockResolvedValue(list(['Hawks', 'Owls', 'Foxes']));
      live.board(withNew());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(rowOf(page, 'Foxes')).toBeDefined();
    });

    it('says so after a few failures, and trying again keeps the open application and its draft', async () => {
      const { page, text } = await open('Hawks');
      page.review.updateDraft('notes', 'Half written');
      const before = api.list.mock.calls.length;
      api.list.mockResolvedValue(failed);
      live.board(withNew());
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.list.mock.calls.length - before).toBe(4);
      expect(text()).toContain('Something went wrong');

      api.list.mockResolvedValue(list(['Hawks', 'Owls', 'Foxes']));
      page.retryRefresh();
      await settle();
      expect(rowOf(page, 'Foxes')).toBeDefined();
      expect(text()).not.toContain('Something went wrong');
      expect(page.review.selectedTeamId()).toBe('Hawks');
      expect(page.review.draft()?.notes).toBe('Half written');
    });

    it('loads again for a change that arrives while the list is loading', async () => {
      const { page } = await open();
      const slow = later<unknown>();
      api.list.mockReturnValueOnce(slow.promise).mockResolvedValue(list(['Hawks', 'Owls', 'Foxes', 'Wolves']));
      live.board(withNew());
      await vi.advanceTimersByTimeAsync(1600);
      live.board([...withNew(), boardRow('Wolves')]);
      slow.answer(list(['Hawks', 'Owls', 'Foxes']));
      await vi.advanceTimersByTimeAsync(2000);
      expect(rowOf(page, 'Wolves')).toBeDefined();
    });

    it('stops trying when the page closes', async () => {
      const { fixture } = await open();
      api.list.mockResolvedValue(failed);
      live.board(withNew());
      await vi.advanceTimersByTimeAsync(1600);
      const calls = api.list.mock.calls.length;
      fixture.destroy();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.list.mock.calls.length).toBe(calls);
    });
  });

  describe('the discussion', () => {
    const shown = (page: AdminApplicationsComponent) =>
      (page.review.timeline() ?? []).flatMap((entry) => (entry.kind === 'comment' ? [entry.comment.id] : []));

    it('ignores a slow answer older than the latest', async () => {
      const { page } = await open('Hawks');
      const slow = later<unknown>();
      api.comments.mockReturnValueOnce(slow.promise).mockResolvedValue(ok([comment('first'), comment('second')]));
      live.board([boardRow('Hawks', { commentsChangedAt: '2026-12-20T05:00:00Z' }), boardRow('Owls')]);
      live.board([boardRow('Hawks', { commentsChangedAt: '2026-12-20T05:01:00Z' }), boardRow('Owls')]);
      await settle();
      slow.answer(ok([comment('first')]));
      await settle();
      expect(shown(page)).toEqual(['first', 'second']);
    });

    it("keeps a comment just posted when an answer from before it arrives", async () => {
      const { page } = await open('Hawks');
      const slow = later<unknown>();
      api.comments.mockReturnValueOnce(slow.promise).mockResolvedValue(ok([comment('mine')]));
      void page.review.loadActivity();
      api.addComment.mockResolvedValue(ok(comment('mine')));
      page.review.writeComment('mine');
      await page.review.addComment();
      slow.answer(ok([]));
      await settle();
      expect(shown(page)).toEqual(['mine']);
    });
  });

  describe('without the live list', () => {
    const reviewed = { reviewStatus: 'accepted', vesaAffinityScore: 7, reviewNotes: null, revisitAfterPlacements: false, reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-14T05:00:00Z' };

    /** Hawks open on a page the live list never reached. */
    async function openOffline() {
      const fixture = await create();
      live.state({ state: 'reconnecting', reason: 'offline' });
      const page = fixture.componentInstance;
      await page.review.select('Hawks');
      return page;
    }

    it('shows a saved review in the list, its counts and its filters', async () => {
      const page = await openOffline();
      api.review.mockResolvedValue(ok(reviewed));
      page.review.updateDraft('reviewStatus', 'accepted');
      await page.review.save();
      expect(rowOf(page, 'Hawks')).toMatchObject({ reviewStatus: 'accepted', vesaAffinityScore: 7, reviewedBy: { discordId: '1' } });
      expect(page.counts()).toMatchObject({ accepted: 1, pending: 1 });
      page.setFilter('status', 'accepted');
      expect(page.items().map((item) => item.board.teamId)).toEqual(['Hawks']);
    });

    it('shows a saved flag in the list', async () => {
      const page = await openOffline();
      api.setRevisit.mockResolvedValue(ok({ ...reviewed, reviewStatus: 'pending', vesaAffinityScore: null, reviewedAt: null, revisitAfterPlacements: true }));
      page.review.updateDraft('revisit', true);
      await page.review.save();
      expect(rowOf(page, 'Hawks')).toMatchObject({ revisitAfterPlacements: true, reviewStatus: 'pending', reviewedBy: null });
    });

    it('counts a comment just posted, and not a deleted one', async () => {
      const page = await openOffline();
      api.addComment.mockResolvedValue(ok(comment('mine')));
      api.comments.mockResolvedValue(ok([comment('mine'), { ...comment('gone'), deletedAt: '2026-12-20T05:00:00Z' }]));
      page.review.writeComment('mine');
      await page.review.addComment();
      await settle();
      expect(rowOf(page, 'Hawks')?.commentCount).toBe(1);

      api.review.mockResolvedValue(ok(reviewed));
      page.review.updateDraft('reviewStatus', 'accepted');
      await page.review.save();
      expect(rowOf(page, 'Hawks')).toMatchObject({ reviewStatus: 'accepted', commentCount: 1 });
    });

    it('shows a review and a comment that finish saving after the application was closed', async () => {
      const page = await openOffline();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const [review, posted] = [later<unknown>(), later<unknown>()];
      api.review.mockReturnValue(review.promise);
      api.addComment.mockReturnValue(posted.promise);
      page.review.updateDraft('reviewStatus', 'accepted');
      void page.review.save();
      page.review.writeComment('mine');
      void page.review.addComment();
      page.review.close();
      expect(page.review.selectedTeamId()).toBeNull();
      review.answer(ok(reviewed));
      posted.answer(ok(comment('mine')));
      await settle();
      expect(rowOf(page, 'Hawks')).toMatchObject({ reviewStatus: 'accepted', commentCount: 1 });
      expect(page.comments.of('Hawks')?.map(({ id }) => id)).toEqual(['mine']);
      confirm.mockRestore();
    });

    it('drops a comment that finishes posting after signing out', async () => {
      const page = await openOffline();
      const posted = later<unknown>();
      api.addComment.mockReturnValue(posted.promise);
      page.review.writeComment('mine');
      void page.review.addComment();
      userId.set(null);
      TestBed.tick();
      const put = vi.spyOn(page.comments, 'put');
      posted.answer(ok(comment('mine')));
      await settle();
      expect(put).not.toHaveBeenCalled();
    });

    it('takes a deleted comment out of the sheet after moving to another team', async () => {
      api.seasonComments.mockResolvedValue(ok([comment('mine'), comment('other')]));
      api.comments.mockResolvedValue(ok([comment('mine'), comment('other')]));
      const page = await openOffline();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const deleted = later<unknown>();
      api.deleteComment.mockReturnValue(deleted.promise);
      void page.review.deleteComment('mine');
      api.comments.mockResolvedValue(ok([]));
      await page.review.select('Owls');
      deleted.answer(ok({ ...comment('mine'), deletedAt: '2026-12-20T05:00:00Z' }));
      await settle();
      expect(page.comments.of('Hawks')?.map(({ id }) => id)).toEqual(['other']);
      expect(rowOf(page, 'Hawks')?.commentCount).toBe(1);
      confirm.mockRestore();
    });

    it("adds to a team's count when the season's comments haven't loaded", async () => {
      api.list.mockResolvedValue(ok({ ...list([]).value, applications: [application('Hawks', { commentCount: 4 })] }));
      api.seasonComments.mockResolvedValue(failed);
      const page = (await create()).componentInstance;
      live.state({ state: 'reconnecting', reason: 'offline' });
      api.addComment.mockResolvedValue(ok(comment('mine')));
      page.review.drafts.write('Hawks', 'mine');
      await page.review.drafts.post('Hawks');
      expect(rowOf(page, 'Hawks')?.commentCount).toBe(5);
    });
  });

  describe('a reload that a save overtakes', () => {
    const before = application('Hawks');
    const savedReview = { reviewStatus: 'accepted', vesaAffinityScore: 7, reviewNotes: 'Good', revisitAfterPlacements: false, reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-14T05:00:00Z' };
    const savedFlag = { ...savedReview, reviewStatus: 'pending', vesaAffinityScore: null, reviewNotes: null, reviewedAt: null, revisitAfterPlacements: true };

    for (const [what, saved, edit] of [
      ['review', savedReview, ['reviewStatus', 'accepted']],
      ['flag', savedFlag, ['revisit', true]],
    ] as const) {
      it(`doesn't put the old ${what} back, and loads again`, async () => {
        const { page } = await open('Hawks');
        const slow = later<unknown>();
        api.detail
          .mockReturnValueOnce(slow.promise)
          .mockResolvedValue(ok({ application: { ...before, ...saved, teamName: 'Hawks II' }, form: { questions: [] } }));
        const reloading = page.review.loadDetail();
        api.review.mockResolvedValue(ok(saved));
        api.setRevisit.mockResolvedValue(ok(saved));
        page.review.updateDraft(edit[0], edit[1]);
        await page.review.save();
        slow.answer(ok({ application: before, form: { questions: [] } }));
        await reloading;
        await settle();
        expect(page.review.draft()).toMatchObject({ reviewStatus: saved.reviewStatus, notes: saved.reviewNotes ?? '', revisit: saved.revisitAfterPlacements });
        expect(page.review.detail()?.application).toMatchObject({ teamName: 'Hawks II', reviewStatus: saved.reviewStatus });
        expect(page.review.savedMessage()).toContain('Saved');
        expect(page.review.detailLoading()).toBe(false);
      });
    }
  });

  it("can't be typed in while a comment posts, and still warns before leaving", async () => {
    const { fixture, page } = await open('Hawks');
    const commentBox = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('textarea')].at(-1)!;
    const answer = later<unknown>();
    api.addComment.mockReturnValue(answer.promise);
    page.review.writeComment('Mine');
    const posting = page.review.addComment();
    fixture.detectChanges();
    expect(commentBox().readOnly).toBe(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(page.canLeave()).toBe(false);
    confirm.mockRestore();

    answer.answer(failed);
    await posting;
    fixture.detectChanges();
    expect(commentBox().readOnly).toBe(false);
    expect(page.review.commentDraft()?.text).toBe('Mine');
  });

  describe('leaving while the page starts', () => {
    it('loads nothing if the session is restored after', async () => {
      const ready = later<void>();
      (TestBed.inject(AuthService) as unknown as { ready: Promise<void> }).ready = ready.promise;
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      const fixture = await create();
      fixture.destroy();
      ready.answer();
      await settle();
      TestBed.tick();
      expect(api.list).not.toHaveBeenCalled();
      expect(api.live).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it("doesn't go live or change the address if the list arrives after", async () => {
      const slow = later<unknown>();
      api.list.mockReturnValueOnce(slow.promise);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      const fixture = await create();
      expect(api.list).toHaveBeenCalledOnce();
      fixture.destroy();
      slow.answer(list(['Hawks']));
      await settle();
      expect(api.live).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it('shows the team and player details from the signup', async () => {
    const { fixture, text } = await open('Hawks');
    expect(text()).toContain('1 returning player');
    for (const shown of ['Competitive Experience', 'Two years of EEC', 'None (open schedule)', 'Old Owls']) {
      expect(text()).toContain(shown);
    }
    // Not shown for now.
    expect(text()).not.toMatch(/ELO|1,?52[34]|score/i);
    const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('.roster a')];
    expect(links.map((link) => link.href)).toEqual(['https://overstat.gg/player/7/overview']);
  });

  describe('signing out', () => {
    it('stops the live list and clears everything, and signing in again loads it fresh', async () => {
      const { page, text } = await open('Hawks');
      page.review.updateDraft('notes', 'Half written');
      page.review.writeComment('Half a comment');
      page.setFilter('search', 'haw');
      page.pick('Owls', true);
      userId.set(null);
      expect(text()).not.toContain('Hawks');
      expect(stopLive).toHaveBeenCalledOnce();
      expect(page.items()).toEqual([]);
      expect(page.seasons()).toEqual([]);
      expect([page.review.detail(), page.review.draft(), page.review.timeline(), page.review.selectedTeamId(), page.review.row()]).toEqual([null, null, null, null, null]);
      expect(page.review.commentDraft()).toBeUndefined();
      expect(page.filters().search).toBe('');
      expect(page.picks()).toEqual([]);
      expect(page.comments.of('Hawks')).toBeNull();

      const [lists, lives] = [api.list.mock.calls.length, api.live.mock.calls.length];
      userId.set('sam');
      text();
      await settle();
      expect(api.list.mock.calls.length).toBe(lists + 1);
      expect(api.live.mock.calls.length).toBe(lives + 1);
      expect(page.items()).toHaveLength(2);
      expect(page.review.draft()?.notes ?? '').toBe('');
    });

    it('drops answers still on their way', async () => {
      const { page, text } = await open();
      const [slowDetail, slowList] = [later<unknown>(), later<unknown>()];
      api.detail.mockReturnValueOnce(slowDetail.promise);
      api.list.mockReturnValueOnce(slowList.promise);
      void page.review.select('Hawks');
      page.retryRefresh();
      userId.set(null);
      text();
      slowDetail.answer(ok({ application: application('Hawks'), form: { questions: [] } }));
      slowList.answer(list(['Hawks']));
      await settle();
      expect(page.review.detail()).toBeNull();
      expect(page.items()).toEqual([]);
    });

    it('starts over for someone else signed in from another tab', async () => {
      const { page, text } = await open('Hawks');
      page.review.updateDraft('notes', "Alex's");
      userId.set('sam');
      text();
      expect(page.review.draft()).toBeNull();
      await settle();
      expect(page.items()).toHaveLength(2);
    });
  });

  describe('a changed player', () => {
    const snapshot = (name: string, overstatId: string | null) => ({
      players: [{ discordId: name, name, rank: 'Gold', platform: 'pc', previousSeasonDivision: 'None', previousSeasonTeamName: null, overstatId }],
    });

    /** The value cells of the three tables: the open request, since the last review, and the timeline. */
    async function tables(before: object, after: object) {
      const reviewed = application('Hawks', { reviewedAt: '2026-12-15T05:00:00Z' });
      api.detail.mockResolvedValue(
        ok({
          application: {
            ...reviewed,
            openRequest: { id: 'r', changedFields: ['player1'], requestedBy: {}, previous: before, proposed: after },
            changesSinceReview: { previousReviewStatus: 'accepted', fields: [{ field: 'player1' }] },
          },
          form: { questions: [] },
        }),
      );
      const edit = { id: 'h', changedAt: '2026-12-16T05:00:00Z', changedBy: { name: 'Ace' }, source: 'team_edit', changedFields: ['player1'], before, after };
      api.history.mockResolvedValue(ok({ signupHistory: [edit], reviewLog: [] }));
      const { fixture, text } = await open('Hawks');
      await settle();
      text();
      const found = [...(fixture.nativeElement as HTMLElement).querySelectorAll('table.diff')];
      expect(found).toHaveLength(3);
      return found.map((table) => [...table.querySelectorAll('td')]);
    }

    it('links to the Overstat of both the old and the new player', async () => {
      for (const cells of await tables(snapshot('Cy', '11'), snapshot('Di', '12'))) {
        expect(cells.map((cell) => cell.textContent)).toEqual(['Cy · Gold · PC · New to VESA · Overstat 11', 'Di · Gold · PC · New to VESA · Overstat 12']);
        const links = cells.map((cell) => cell.querySelector('a')!);
        expect(links.map((link) => link.getAttribute('href'))).toEqual([11, 12].map((id) => `https://overstat.gg/player/${id}/overview`));
        expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Cy on Overstat 11', 'Di on Overstat 12']);
      }
    });

    it('shows no Overstat, or one that is not an ID, as text', async () => {
      for (const cells of await tables(snapshot('Cy', null), snapshot('Di', 'https://evil.example/1'))) {
        expect(cells.map((cell) => cell.textContent)).toEqual([
          'Cy · Gold · PC · New to VESA · No Overstat',
          'Di · Gold · PC · New to VESA · Overstat https://evil.example/1',
        ]);
        expect(cells.some((cell) => cell.querySelector('a'))).toBe(false);
      }
    });
  });

  describe('when loading a new change request fails', () => {
    const withRequest = () =>
      ok({ application: { ...application('Hawks'), openRequest: { id: 'new', changedFields: [], requestedBy: {} } }, form: { questions: [] } });
    const requested = () => live.board([boardRow('Hawks', { openRequestId: 'new' }), boardRow('Owls')]);
    const warning = "This team's change request just changed, and loading it failed";

    it('says so at once, and tries again by itself', async () => {
      const { page, text } = await open('Hawks');
      api.detail.mockResolvedValueOnce(failed).mockResolvedValue(withRequest());
      requested();
      await settle();
      expect(text()).toContain(warning);
      await vi.advanceTimersByTimeAsync(3000);
      expect(page.review.detail()?.application.openRequest?.id).toBe('new');
      expect(text()).not.toContain(warning);
    });

    it('stops after a few tries, and Try again works', async () => {
      const { page, text } = await open('Hawks');
      api.detail.mockClear().mockResolvedValue(failed);
      requested();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.detail).toHaveBeenCalledTimes(4);
      expect(text()).toContain(warning);
      api.detail.mockResolvedValue(withRequest());
      page.review.retryOpenRequest();
      await settle();
      expect(page.review.detail()?.application.openRequest?.id).toBe('new');
      expect(text()).not.toContain(warning);
    });

    it('stops when the application is closed', async () => {
      const { page } = await open('Hawks');
      api.detail.mockClear().mockResolvedValue(failed);
      requested();
      await settle();
      page.review.close();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.detail).toHaveBeenCalledOnce();
      expect(page.review.requestError()).toBeNull();
    });
  });

  it('ignores a slow answer about the change request older than the latest', async () => {
    const { page } = await open('Hawks');
    const slow = later<unknown>();
    const withRequest = { ...application('Hawks'), openRequest: { id: 'new', changedFields: [], requestedBy: {} } };
    api.detail
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ok({ application: withRequest, form: { questions: [] } }));
    live.board([boardRow('Hawks', { openRequestId: 'old' }), boardRow('Owls')]);
    live.board([boardRow('Hawks', { openRequestId: 'new' }), boardRow('Owls')]);
    await settle();
    slow.answer(ok({ application: { ...withRequest, openRequest: { ...withRequest.openRequest, id: 'old' } }, form: { questions: [] } }));
    await settle();
    expect(page.review.detail()?.application.openRequest?.id).toBe('new');
  });

  it("doesn't reopen the last season's team when a new season fails to load and is tried again", async () => {
    const { page } = await open('Hawks');
    await settle();
    expect(TestBed.inject(Router).url).toContain('team=Hawks');
    api.list.mockResolvedValue(failed);
    const select = document.createElement('select');
    select.add(new Option('two', 'two'));
    page.changeSeason(select);
    await settle();
    expect(page.loadError()).toBe('Something went wrong');
    expect(TestBed.inject(Router).url).toBe('/?season=two');
  });

  const order = (page: AdminApplicationsComponent) => page.items().map((item) => item.board.teamId);
  const at = (minute: number) => `2026-12-20T05:0${minute}:00Z`;

  describe('the sheets', () => {
    const teams = (returning: Record<string, number>) =>
      ok({
        ...list([]).value,
        applications: Object.entries(returning).map(([team, returningPlayers]) => ({
          ...application(team),
          returningPlayers,
          averagePreviousDivision: 4 - returningPlayers,
        })),
      });

    it("keep the rows where they are when someone else changes something, until the reviewer sorts", async () => {
      api.list.mockResolvedValue(teams({ Hawks: 1, Owls: 3, Foxes: 2 }));
      const page = (await create()).componentInstance;
      expect(order(page)).toEqual(['Owls', 'Foxes', 'Hawks']);

      api.detail.mockResolvedValue(ok({ application: { ...application('Hawks', { lastChange: { at: at(1), source: 'team_edit' } }), returningPlayers: 3 }, form: { questions: [] } }));
      live.board([boardRow('Hawks', { lastChange: { at: at(1), source: 'team_edit' } }), boardRow('Owls'), boardRow('Foxes', { reviewStatus: 'accepted' })]);
      await settle();
      expect(order(page)).toEqual(['Owls', 'Foxes', 'Hawks']);
      expect(page.items()[2].application.returningPlayers).toBe(3);
      expect(page.items()[1].board.reviewStatus).toBe('accepted');
      // Only the edited team was loaded again.
      expect(api.list).toHaveBeenCalledOnce();
      expect(api.detail.mock.calls).toEqual([['Hawks']]);

      page.sortBy('name');
      expect(order(page)).toEqual(['Foxes', 'Hawks', 'Owls']);
      page.sortBy('name');
      expect(order(page)).toEqual(['Owls', 'Hawks', 'Foxes']);
    });

    it("don't put an older note back when a reload crosses a save", async () => {
      const { page } = await open('Hawks');
      const slow = later<unknown>();
      const edited = { lastChange: { at: at(1), source: 'team_edit' as const } };
      const saved = { reviewStatus: 'accepted', vesaAffinityScore: null, reviewNotes: 'New note', revisitAfterPlacements: false, reviewedAt: at(2), updatedAt: at(1) };
      const beforeSave = ok({ application: application('Hawks', edited), form: { questions: [] } });
      api.detail.mockReturnValueOnce(slow.promise).mockResolvedValue(beforeSave);
      live.board([boardRow('Hawks', edited), boardRow('Owls')]);
      api.review.mockResolvedValue(ok(saved));
      page.review.updateDraft('notes', 'New note');
      await page.review.save();
      slow.answer(beforeSave);
      await settle();
      const hawks = page.items().find((item) => item.board.teamId === 'Hawks')!.application;
      expect(hawks).toMatchObject({ reviewNotes: 'New note', board: { lastChange: { at: at(1) } } });
    });

    it('add a new team at the bottom and take a dropped one out', async () => {
      const { page } = await open();
      api.list.mockResolvedValue(list(['Hawks', 'Owls', 'Aces']));
      live.board([boardRow('Owls'), boardRow('Aces')]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(order(page)).toEqual(['Owls', 'Aces']);
    });

    it('keep a team that no longer matches the filter until the reviewer filters again', async () => {
      const { page } = await open();
      page.setFilter('status', 'pending');
      live.board([boardRow('Hawks', { reviewStatus: 'accepted' }), boardRow('Owls')]);
      expect(order(page)).toEqual(['Hawks', 'Owls']);
      page.setFilter('status', 'pending');
      expect(order(page)).toEqual(['Owls']);
    });

    it('remember the sheet, its columns and hidden rejected teams on this device', async () => {
      const { page, fixture } = await open();
      page.openSheet('skill');
      page.showColumn(page.allColumns().find(({ key }) => key === 'platforms')!, true);
      // Hiding the sorted column goes back to a column that's there.
      page.showColumn(page.allColumns().find(({ key }) => key === 'average')!, false);
      expect(page.sort().key).toBe('name');
      page.setHideRejected(true);
      fixture.destroy();
      const again = (await create()).componentInstance;
      expect(again.sheet().id).toBe('skill');
      expect(again.settings().hideRejected).toBe(true);
      const shown = again.columns().map(({ key }) => key);
      expect(shown).toContain('platforms');
      expect(shown).not.toContain('average');
      again.resetColumns();
      expect(again.columns()[0].key).toBe('average');
    });

    it("show each team's comments, and load only the ones that moved", async () => {
      api.seasonComments.mockResolvedValue(ok([comment('old')]));
      const { page, text } = await open();
      expect(text()).toContain('old');
      api.comments.mockResolvedValue(ok([comment('old'), comment('new')]));
      live.board([boardRow('Hawks', { commentCount: 2, commentsChangedAt: at(1) }), boardRow('Owls')]);
      await settle();
      expect(api.comments.mock.calls).toEqual([['Hawks']]);
      expect(api.seasonComments).toHaveBeenCalledOnce();
      expect(page.comments.of('Hawks')?.map(({ id }) => id)).toEqual(['old', 'new']);
    });

    it("start in an order that shows when the usual column is hidden", async () => {
      const { page, fixture } = await open();
      page.openSheet('skill');
      page.showColumn(page.allColumns().find(({ key }) => key === 'average')!, false);
      fixture.destroy();
      const again = (await create()).componentInstance;
      expect(again.sort().key).toBe('name');
      again.sortBy('platforms');
      api.list.mockResolvedValue(list(['Foxes'], 'two'));
      const select = document.createElement('select');
      select.add(new Option('two', 'two'));
      again.changeSeason(select);
      await settle();
      expect(again.sort().key).toBe('name');
    });

    it("drop a comment being written for a team that drops out, and say so, but not for one a filter hides", async () => {
      const { page, text } = await open();
      page.review.drafts.write('Hawks', 'Half written');
      live.board([boardRow('Hawks', { reviewStatus: 'accepted' }), boardRow('Owls')]);
      page.setFilter('status', 'pending');
      expect(order(page)).toEqual(['Owls']);
      expect(page.review.drafts.of('Hawks')?.text).toBe('Half written');
      live.board([boardRow('Owls')]);
      expect(page.canLeave()).toBe(true);
      expect(text()).toContain("Hawks dropped out of the season, so the comment you were writing there couldn't be posted.");
    });

    it("don't take the focus from what the reviewer went on to when a comment finishes posting", async () => {
      const { fixture } = await open();
      const root = fixture.nativeElement as HTMLElement;
      const search = root.querySelector<HTMLInputElement>('input[type=search]')!;
      const draw = async () => {
        await settle();
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        await settle();
      };
      for (const answer of [ok(comment('mine')), failed]) {
        for (const goesOn of [true, false]) {
          root.querySelector<HTMLButtonElement>('[aria-label="Add a comment on Hawks"]')!.click();
          await draw();
          const box = root.querySelector<HTMLTextAreaElement>('[aria-label="Comment on Hawks"]')!;
          expect(document.activeElement).toBe(box);
          box.value = 'Good comms';
          box.dispatchEvent(new Event('input'));
          const posted = later<unknown>();
          api.addComment.mockReturnValue(posted.promise);
          box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
          await draw();
          if (goesOn) search.focus();
          posted.answer(answer);
          await draw();
          const cell = root.querySelector('[aria-label$="omment on Hawks"]');
          expect(document.activeElement).toBe(goesOn ? search : cell);
          fixture.componentInstance.review.drafts.clear();
          await draw();
        }
      }
    });

    it('keep a new team in its place when it stops matching the filter, until the reviewer filters again', async () => {
      const { page } = await open();
      page.setFilter('status', 'pending');
      api.list.mockResolvedValue(list(['Hawks', 'Owls', 'Aces']));
      live.board([boardRow('Hawks'), boardRow('Owls'), boardRow('Aces')]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(order(page)).toEqual(['Hawks', 'Owls', 'Aces']);
      live.board([boardRow('Hawks'), boardRow('Owls'), boardRow('Aces', { reviewStatus: 'accepted' })]);
      expect(order(page)).toEqual(['Hawks', 'Owls', 'Aces']);
      page.clearPicks();
      expect(order(page)).toEqual(['Hawks', 'Owls', 'Aces']);
      page.setFilter('status', 'pending');
      expect(order(page)).toEqual(['Hawks', 'Owls']);
    });

    it('find teams by comments that only load on a second try, and stay put on later loads', async () => {
      api.seasonComments.mockResolvedValueOnce(failed).mockResolvedValue(ok([comment('scrims', 'Owls')]));
      const { page } = await open();
      page.setFilter('search', 'scrims');
      expect(order(page)).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(order(page)).toEqual(['Owls']);
      api.seasonComments.mockResolvedValue(ok([comment('scrims', 'Hawks')]));
      await page.comments.load('one', []);
      expect(order(page)).toEqual(['Owls']);
    });

    it('take a comment in the row, and keep it when saving fails', async () => {
      const { page, fixture, text } = await open();
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLButtonElement>('[aria-label="Add a comment on Hawks"]')!.click();
      fixture.detectChanges();
      await settle();
      const box = root.querySelector<HTMLTextAreaElement>('[aria-label="Comment on Hawks"]')!;
      box.value = 'Good comms';
      box.dispatchEvent(new Event('input'));
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      expect(page.canLeave()).toBe(false);
      confirm.mockRestore();
      page.sortBy('name');

      api.addComment.mockResolvedValue(failed);
      await page.review.drafts.post('Hawks');
      expect(text()).toContain('Something went wrong');
      expect(page.review.drafts.of('Hawks')?.text).toBe('Good comms');

      api.addComment.mockResolvedValue(ok({ ...comment('mine'), body: 'Good comms' }));
      await page.review.drafts.post('Hawks');
      expect(page.review.drafts.of('Hawks')).toBeUndefined();
      expect(page.canLeave()).toBe(true);
      expect(text()).toContain('Good comms');
    });
  });

  describe('comparing', () => {
    it('needs two teams, says so, and shows them side by side', async () => {
      const { page, text } = await open();
      page.pick('Hawks', true);
      page.compare();
      expect(text()).toContain('Tick at least one more team to compare.');
      page.pick('Owls', true);
      page.compare();
      await settle();
      expect(text()).toContain('Comparing 2 teams');
      expect(TestBed.inject(Router).url).toContain('compare=1');
      page.removeFromComparison('Owls');
      expect(page.comparing()).toBe(false);
      expect(page.picks()).toEqual(['Hawks']);
    });

    it('puts ticked teams first in Compare skill, and unticks one that drops out', async () => {
      const { page, text } = await open();
      page.pick('Owls', true);
      expect(order(page)).toEqual(['Hawks', 'Owls']);
      page.openSheet('skill');
      expect(order(page)).toEqual(['Owls', 'Hawks']);
      page.setTickedFirst(false);
      expect(order(page)).toEqual(['Hawks', 'Owls']);
      live.board([boardRow('Hawks')]);
      expect(page.picks()).toEqual([]);
      expect(text()).toContain('Owls dropped out of the season');
    });
  });

  describe('the full application', () => {
    // So the router follows Back, as on the site.
    beforeEach(() => TestBed.inject(Router).initialNavigation());

    const url = () => TestBed.inject(Router).url;
    const back = async () => {
      TestBed.inject(Location).back();
      await settle();
    };
    /** Clicks the team's name, in the sheet or the comparison. */
    async function click(fixture: Awaited<ReturnType<typeof open>>['fixture'], team: string) {
      fixture.detectChanges();
      const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('a.open')];
      links.find((link) => link.textContent === team)!.click();
      await settle();
      fixture.detectChanges();
    }
    const dialog = (fixture: Awaited<ReturnType<typeof open>>['fixture']) => {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('dialog');
    };

    it('opens over the sheet from the team name, with its own address, and closes to the sheet', async () => {
      const { fixture, page } = await open();
      await settle();
      const sheet = url();
      page.pick('Owls', true);
      await click(fixture, 'Hawks');
      expect(dialog(fixture)?.open).toBe(true);
      expect(dialog(fixture)?.textContent).toContain('Hawks');
      expect(url()).toContain('team=Hawks');
      expect(fixture.nativeElement.querySelector('app-application-sheet')).not.toBeNull();
      page.review.close();
      await settle();
      expect(dialog(fixture)).toBeNull();
      expect(url()).toBe(sheet);
      expect(page.picks()).toEqual(['Owls']);
      expect(document.body.style.overflow).toBe('');
    });

    it('moves with Next, and one Back still closes it', async () => {
      const { fixture, page, text } = await open();
      await click(fixture, 'Hawks');
      expect(text()).toContain('1 of 2');
      expect(page.review.previous()).toBeNull();
      await page.review.select(page.review.next()!.teamId);
      await settle();
      expect(url()).toContain('team=Owls');
      await back();
      expect(page.review.selectedTeamId()).toBeNull();
      expect(url()).not.toContain('team=');
      expect(order(page)).toEqual(['Hawks', 'Owls']);
    });

    it('opened by its own address, shows over the sheet, and Back closes it', async () => {
      await TestBed.inject(Router).navigate([], { queryParams: { season: 'one', team: 'Owls' } });
      const fixture = await create();
      const page = fixture.componentInstance;
      await settle();
      expect(page.review.selectedTeamId()).toBe('Owls');
      expect(url()).toContain('team=Owls');
      expect(dialog(fixture)).not.toBeNull();
      expect(fixture.nativeElement.querySelector('app-application-sheet')).not.toBeNull();
      await back();
      expect(page.review.selectedTeamId()).toBeNull();
      expect(url()).toBe('/?season=one');
    });

    it('opens over the comparison, without Previous and Next, and closes to it', async () => {
      const { fixture, page } = await open();
      page.pick('Hawks', true);
      page.pick('Owls', true);
      page.compare();
      await settle();
      await click(fixture, 'Owls');
      expect(dialog(fixture)?.textContent).toContain('Owls');
      expect(dialog(fixture)?.querySelector('[aria-label^="Previous"], [aria-label^="Next"]')).toBeNull();
      page.review.close();
      await settle();
      expect(dialog(fixture)).toBeNull();
      expect(page.comparing()).toBe(true);
      expect(url()).toContain('compare=1');
    });

    it("stays closed when Back is pressed before the list arrives", async () => {
      const { fixture } = await open();
      await click(fixture, 'Owls');
      fixture.destroy();
      const slow = later<unknown>();
      api.list.mockReturnValueOnce(slow.promise);
      const page = (await create()).componentInstance;
      await back();
      slow.answer(list(['Hawks', 'Owls']));
      await settle();
      expect(page.review.selectedTeamId()).toBeNull();
      expect(url()).toBe('/?season=one');
    });

    it('opens the season Back went to while another was loading', async () => {
      const router = TestBed.inject(Router);
      await router.navigate([], { queryParams: { season: 'one' } });
      await router.navigate([], { queryParams: { season: 'two' } });
      const slow = later<unknown>();
      api.list.mockReturnValueOnce(slow.promise);
      const page = (await create()).componentInstance;
      await back();
      slow.answer(list(['Foxes'], 'two'));
      await settle();
      expect(page.seasonId()).toBe('one');
      expect(order(page)).toEqual(['Hawks', 'Owls']);
    });

    it("keeps its place when the open team drops out or a filter hides it", async () => {
      api.list.mockResolvedValue(list(['Aces', 'Bears', 'Crows', 'Doves']));
      const page = (await create()).componentInstance;
      const board = (...teams: string[]) => live.board(teams.map((team) => boardRow(team)));
      const around = () => [page.review.previous()?.teamId, page.review.next()?.teamId];
      board('Aces', 'Bears', 'Crows', 'Doves');
      await page.review.select('Crows');
      expect(around()).toEqual(['Bears', 'Doves']);
      board('Aces', 'Bears', 'Doves');
      expect(around()).toEqual(['Bears', 'Doves']);
      // Its neighbour leaves as well.
      board('Aces', 'Bears');
      expect(around()).toEqual(['Bears', undefined]);
      await page.review.select('Bears');
      expect(around()).toEqual(['Aces', undefined]);
      page.setFilter('search', 'Aces');
      expect(around()).toEqual(['Aces', undefined]);
      page.clearFilters();
      // Opened from elsewhere, it never had a place.
      page.setFilter('search', 'Aces');
      page.review.close();
      await settle();
      await page.review.select('Bears');
      expect(around()).toEqual([undefined, undefined]);
    });

    for (const reload of [true, false]) {
      it(`doesn't close into a comparison ${reload ? 'from before a reload' : 'that was cleared'}`, async () => {
        const opened = await open();
        opened.page.pick('Hawks', true);
        opened.page.pick('Owls', true);
        opened.page.compare();
        await settle();
        let { page, fixture } = opened;
        if (reload) {
          await click(fixture, 'Owls');
          fixture.destroy();
          fixture = await create();
          page = fixture.componentInstance;
          expect(page.review.selectedTeamId()).toBe('Owls');
          page.review.close();
          await settle();
        } else {
          page.closeCompare();
          await settle();
          page.clearPicks();
          await back();
        }
        expect(page.comparing()).toBe(false);
        expect(url()).toBe('/?season=one');

        page.pick('Hawks', true);
        page.pick('Owls', true);
        await click(fixture, 'Hawks');
        page.review.close();
        await settle();
        expect(page.review.selectedTeamId()).toBeNull();
        expect(page.comparing()).toBe(false);
      });
    }

    describe('with something unsaved', () => {
      let confirm: ReturnType<typeof vi.spyOn>;
      beforeEach(() => (confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)));
      afterEach(() => confirm.mockRestore());

      const ways: [string, (page: AdminApplicationsComponent, dialog: HTMLDialogElement) => unknown][] = [
        ['the X', (_, dialog) => dialog.querySelector<HTMLElement>('.close')!.click()],
        ['Escape', (_, dialog) => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
        [
          'a click outside',
          (_, dialog) => {
            dialog.dispatchEvent(new Event('pointerdown'));
            dialog.dispatchEvent(new Event('click'));
          },
        ],
        ['Back', () => TestBed.inject(Location).back()],
        ['Next', (page) => page.review.select('Owls')],
      ];
      for (const [name, leave] of ways) {
        it(`asks before ${name} leaves it, and only leaves if told to`, async () => {
          const { fixture, page } = await open();
          await click(fixture, 'Hawks');
          page.review.updateDraft('notes', 'Half written');
          await leave(page, dialog(fixture)!);
          await settle();
          expect(confirm).toHaveBeenCalledOnce();
          expect(page.review.draft()?.notes).toBe('Half written');
          expect(url()).toContain('team=Hawks');

          confirm.mockReturnValue(true);
          await leave(page, dialog(fixture)!);
          await settle();
          expect(page.review.selectedTeamId()).toBe(name === 'Next' ? 'Owls' : null);
          expect(url().includes('team=')).toBe(name === 'Next');
        });
      }

      for (const [name, leave] of ways.filter(([way]) => ['the X', 'Next', 'Back'].includes(way))) {
        for (const works of [true, false]) {
          it(`keeps a comment that's still posting after ${name}, and ${works ? 'shows it once posted' : 'says when it fails'}`, async () => {
            const { fixture, page, text } = await open();
            await click(fixture, 'Hawks');
            const posted = later<unknown>();
            api.addComment.mockReturnValue(posted.promise);
            page.review.writeComment('Good comms');
            void page.review.addComment();
            await leave(page, dialog(fixture)!);
            await settle();
            // It isn't lost by leaving, so there's nothing to ask.
            expect(confirm).not.toHaveBeenCalled();
            expect(page.review.selectedTeamId()).toBe(name === 'Next' ? 'Owls' : null);
            expect(page.review.drafts.of('Hawks')?.saving).toBe(true);
            // It would still be lost with the page.
            expect(page.canLeave()).toBe(false);

            posted.answer(works ? ok({ ...comment('mine'), body: 'Good comms' }) : failed);
            await settle();
            if (works) {
              expect(page.review.drafts.of('Hawks')).toBeUndefined();
              expect(page.comments.of('Hawks')?.map(({ body }) => body)).toContain('Good comms');
              expect(text()).not.toContain("couldn't be posted");
            } else {
              expect(page.review.drafts.of('Hawks')).toMatchObject({ text: 'Good comms', saving: false, error: 'Something went wrong' });
              text();
              const box = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Comment on Hawks"]');
              expect(box?.closest('form')?.textContent).toContain('Something went wrong');
            }
          });
        }
      }

      it('asks for an unsaved note, and leaving keeps a comment that is still posting', async () => {
        confirm.mockReturnValue(true);
        const { page } = await open('Hawks');
        const posted = later<unknown>();
        api.addComment.mockReturnValue(posted.promise);
        page.review.writeComment('Good comms');
        void page.review.addComment();
        page.review.updateDraft('notes', 'Half written');
        page.review.close();
        expect(confirm).toHaveBeenCalledOnce();
        posted.answer(failed);
        await settle();
        expect(page.review.drafts.of('Hawks')).toMatchObject({ text: 'Good comms', error: 'Something went wrong' });
      });

      it("doesn't leave an empty comment box behind in the sheet", async () => {
        const { page } = await open('Hawks');
        await page.review.addComment();
        expect(page.review.drafts.of('Hawks')?.error).toBe('Write a comment first');
        page.review.close();
        expect(confirm).not.toHaveBeenCalled();
        expect(page.review.drafts.of('Hawks')).toBeUndefined();
      });

      it('drops an unposted comment when told to leave', async () => {
        confirm.mockReturnValue(true);
        const { page } = await open('Hawks');
        page.review.writeComment('Half written');
        page.review.close();
        expect(page.review.drafts.of('Hawks')).toBeUndefined();
      });

      describe('and a review still saving', () => {
        const saved = {
          reviewStatus: 'accepted', vesaAffinityScore: null, reviewNotes: 'Strong', revisitAfterPlacements: false,
          reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-20T05:00:00Z',
        };
        const conflict = { ok: false as const, status: 409, error: 'Sam saved a review first' };
        const notice = (error: string) => `Your review of Hawks couldn't be saved: ${error}`;
        /** Presses Save on Hawks, which waits for the answer. */
        async function saving() {
          const opened = await open();
          await click(opened.fixture, 'Hawks');
          const { page } = opened;
          const review = later<unknown>();
          api.review.mockReturnValue(review.promise);
          page.review.updateDraft('reviewStatus', 'accepted');
          page.review.updateDraft('notes', 'Strong');
          void page.review.save();
          return { ...opened, review };
        }

        for (const [name, leave] of ways.filter(([way]) => ['the X', 'Next', 'Back'].includes(way))) {
          it(`doesn't ask on ${name}, and brings the review back if it's refused`, async () => {
            const { fixture, page, text, review } = await saving();
            await leave(page, dialog(fixture)!);
            await settle();
            expect(confirm).not.toHaveBeenCalled();
            expect(page.review.selectedTeamId()).toBe(name === 'Next' ? 'Owls' : null);
            // It would still be lost with the page.
            expect(page.canLeave()).toBe(false);
            const unload = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(unload);
            expect(unload.defaultPrevented).toBe(true);

            review.answer(failed);
            await settle();
            expect(text()).toContain(notice('Something went wrong'));
            await page.review.select('Hawks');
            expect(text()).not.toContain(notice('Something went wrong'));
            expect(page.review.draft()).toMatchObject({ reviewStatus: 'accepted', notes: 'Strong' });
            expect(page.review.saveError()).toMatchObject({ message: 'Something went wrong' });
            expect(page.review.saving()).toBe(false);
          });
        }

        it('shows only the row changing once it saves', async () => {
          const { page, text, review } = await saving();
          page.review.close();
          review.answer(ok(saved));
          await settle();
          expect(rowOf(page, 'Hawks')?.reviewStatus).toBe('accepted');
          expect(text()).not.toContain('Your review of');
          expect(page.canLeave()).toBe(true);
        });

        it('is still saving when opened again, and ends up as if it had stayed open', async () => {
          const { page, review } = await saving();
          page.review.close();
          await settle();
          await page.review.select('Hawks');
          expect(page.review.saving()).toBe(true);
          expect(page.review.draft()?.notes).toBe('Strong');
          await page.review.save();
          expect(api.review).toHaveBeenCalledOnce();
          review.answer(ok(saved));
          await settle();
          expect(page.review.saving()).toBe(false);
          expect(page.review.savedMessage()).toBe('Saved: Accepted');
          expect(page.review.changes()).toEqual([]);
        });

        it("doesn't save over the other review after a conflict", async () => {
          const { page, text, review } = await saving();
          page.review.close();
          review.answer(conflict);
          await settle();
          expect(text()).toContain(notice(conflict.error));
          const newer = { ...application('Hawks'), reviewNotes: 'From Sam', reviewedAt: '2026-12-20T06:00:00Z', updatedAt: '2026-12-20T06:00:00Z' };
          api.detail.mockResolvedValue(ok({ application: newer, form: { questions: [] } }));
          await page.review.select('Hawks');
          expect(page.review.saveError()?.conflict).toBe(true);
          // Saving again is still for the version they read, which is refused again.
          await page.review.save();
          expect(api.review.mock.calls[1][2]).toEqual(api.review.mock.calls[0][2]);
          await page.review.loadDetail();
          expect(page.review.draft()?.notes).toContain('Strong');
          expect(page.review.saveError()).toBeNull();
        });

        it('lists each failure, and a discarded review is gone', async () => {
          const { page, text, review } = await saving();
          page.review.close();
          review.answer(failed);
          api.addComment.mockResolvedValue(failed);
          page.review.drafts.write('Owls', 'Good comms');
          await page.review.drafts.post('Owls');
          await settle();
          TestBed.tick();
          expect(text()).toContain(notice('Something went wrong'));
          expect(text()).toContain("Your comment on Owls couldn't be posted");

          page.review.discardReview('Hawks');
          expect(text()).toContain(notice('Something went wrong'));
          confirm.mockReturnValue(true);
          page.review.discardReview('Hawks');
          expect(text()).not.toContain('Your review of');
          expect(text()).toContain("Your comment on Owls couldn't be posted");
          await page.review.select('Hawks');
          expect(page.review.changes()).toEqual([]);
        });

        it('says so when the team drops out, once the save is refused', async () => {
          const { page, text, review } = await saving();
          page.review.close();
          live.board([boardRow('Owls')]);
          expect(text()).not.toContain('dropped out');
          review.answer(failed);
          await settle();
          expect(text()).toContain("Hawks dropped out of the season, so your review there couldn't be saved.");
          expect(text()).not.toContain('Your review of');
          expect(page.canLeave()).toBe(true);
        });
      });

      it('asks for an unposted comment too', async () => {
        const { page } = await open('Hawks');
        page.review.writeComment('Half written');
        page.review.close();
        expect(confirm).toHaveBeenCalledOnce();
        expect(page.review.selectedTeamId()).toBe('Hawks');
      });
    });

    it("doesn't close when text selected inside it is let go outside", async () => {
      const { fixture, page } = await open('Hawks');
      const modal = dialog(fixture)!;
      const press = new Event('pointerdown', { bubbles: true, cancelable: true });
      modal.querySelector('h2')!.dispatchEvent(press);
      // Cancelled, a press doesn't move the focus or select text.
      expect(press.defaultPrevented).toBe(false);
      modal.dispatchEvent(new Event('click'));
      expect(page.review.selectedTeamId()).toBe('Hawks');
    });

    it("sends the stored score back, though it isn't shown", async () => {
      api.detail.mockResolvedValue(ok({ application: application('Hawks', { vesaAffinityScore: 7.5 }), form: { questions: [] } }));
      const { page } = await open('Hawks');
      api.review.mockResolvedValue(failed);
      page.review.updateDraft('reviewStatus', 'accepted');
      await page.review.save();
      expect(api.review.mock.calls[0][1]).toMatchObject({ reviewStatus: 'accepted', vesaAffinityScore: 7.5 });
    });

    describe('when a comment fails to post', () => {
      const notice = "Your comment on Hawks couldn't be posted: Something went wrong";
      const fail = async (page: AdminApplicationsComponent) => {
        api.addComment.mockResolvedValue(failed);
        page.review.drafts.write('Hawks', 'Good comms');
        await page.review.drafts.post('Hawks');
        TestBed.tick();
      };
      /** What's on top at the error's place in the row. */
      const onTop = (find: () => Element | null) => {
        Object.assign(document, { elementFromPoint: find });
      };

      it("says so when its row is out of sight, until it's dealt with", async () => {
        const { page, text } = await open();
        onTop(() => null);
        page.setFilter('search', 'Owls');
        await fail(page);
        expect(text()).toContain(notice);
        page.review.drafts.write('Hawks', 'Good comms!');
        expect(text()).not.toContain(notice);
        await fail(page);
        expect(text()).toContain(notice);
        await page.review.select('Hawks');
        // The application shows it.
        expect(text()).not.toContain(notice);
        expect(text()).toContain('Something went wrong');
      });

      it('says so over another application', async () => {
        const { fixture, page } = await open('Owls');
        onTop(() => dialog(fixture)!);
        await fail(page);
        fixture.detectChanges();
        expect(dialog(fixture)!.textContent).toContain(notice);
      });

      it("doesn't repeat it when the row is in sight", async () => {
        const { fixture, page, text } = await open();
        onTop(() => (fixture.nativeElement as HTMLElement).querySelector('.write .error'));
        await fail(page);
        expect(text()).toContain('Something went wrong');
        expect(text()).not.toContain(notice);
      });

      it('waits for the answer before saying anything about a team that dropped out', async () => {
        const { page, text } = await open();
        for (const works of [true, false]) {
          live.board([boardRow('Hawks'), boardRow('Owls')]);
          const posted = later<unknown>();
          api.addComment.mockReturnValue(posted.promise);
          page.review.drafts.write('Hawks', 'Good comms');
          void page.review.drafts.post('Hawks');
          live.board([boardRow('Owls')]);
          expect(text()).not.toContain('dropped out');
          posted.answer(works ? ok(comment('mine')) : failed);
          await settle();
          expect(text().includes('Hawks dropped out of the season')).toBe(!works);
          expect(text()).not.toContain(notice);
          expect(page.review.drafts.of('Hawks')).toBeUndefined();
        }
      });
    });

    it("clears a failed delete's error once the reviewer posts or deletes again", async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { page, text } = await open('Hawks');
      api.deleteComment.mockResolvedValue(failed);
      await page.review.deleteComment('old');
      expect(text()).toContain('Something went wrong');
      api.addComment.mockResolvedValue(ok(comment('mine')));
      page.review.writeComment('mine');
      await page.review.addComment();
      expect(text()).not.toContain('Something went wrong');

      await page.review.deleteComment('old');
      expect(page.review.commentError()).toBe('Something went wrong');
      api.deleteComment.mockReturnValue(new Promise(() => {}));
      void page.review.deleteComment('old');
      expect(page.review.commentError()).toBeNull();
      confirm.mockRestore();
    });

    it("puts the focus on the comparison after closing a team that isn't in it", async () => {
      api.list.mockResolvedValue(list(['Hawks', 'Owls', 'Aces']));
      const fixture = await create();
      const page = fixture.componentInstance;
      page.pick('Hawks', true);
      page.pick('Owls', true);
      page.compare();
      await settle();
      await click(fixture, 'Owls');
      await page.review.select('Aces');
      await settle();
      page.review.close();
      await settle();
      dialog(fixture);
      await settle();
      expect(page.comparing()).toBe(true);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Teams side by side');
    });

    it('starts a comment with the question it is about', async () => {
      const { page } = await open('Hawks');
      page.review.commentOn('Region');
      expect(page.review.commentDraft()?.text).toBe('Region: ');
      page.review.writeComment('Region: far');
      page.review.commentOn('Goals');
      expect(page.review.commentDraft()?.text).toBe('Region: far\n\nGoals: ');
    });
  });
});
