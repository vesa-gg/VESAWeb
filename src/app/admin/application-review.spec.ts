import type { LeagueApplicationComment, ReviewLogEntry, SignupHistoryEntry } from '@vesa-gg/core/web';
import type { LeagueApplicationForm } from '../services/league-application.service';
import {
  EMPTY_FILTERS,
  buildTimeline,
  changesSinceReview,
  describeOtherTeam,
  describeReview,
  draftChanges,
  draftOf,
  filterItems,
  flagsOf,
  mergeBoard,
  playerDetails,
  rebaseDraft,
  signupAnswers,
  staleReasons,
  type ApplicationForReview,
  type ReviewBoardRow,
} from './application-review';

const alex = { playerId: 'pa', discordId: 'alex', name: 'Alex' };
const FORM = {
  id: 'form',
  questions: [
    { key: 'why', section: 'team', type: 'text', label: 'Why VESA?' },
    { key: 'region', section: 'team', type: 'choice', label: 'Region', options: [{ value: 'na', label: 'North America' }] },
  ],
} as unknown as LeagueApplicationForm;
const FORMS = { form: FORM };

const boardRow = (teamId: string, overrides: Partial<ReviewBoardRow> = {}): ReviewBoardRow => ({
  teamId,
  teamName: `Team ${teamId}`,
  submittedAt: `2026-12-0${teamId}T00:00:00Z`,
  updatedAt: `2026-12-0${teamId}T00:00:00Z`,
  timing: 'on_time',
  reviewStatus: 'pending',
  vesaAffinityScore: null,
  revisitAfterPlacements: false,
  reviewedAt: null,
  reviewedBy: null,
  changedSinceReview: false,
  lastChange: null,
  commentCount: 0,
  commentsChangedAt: null,
  openRequestId: null,
  playersOnOtherTeams: [],
  ...overrides,
});

function application(
  teamId: string,
  board: Partial<ReviewBoardRow> = {},
  overrides: Partial<ApplicationForReview> = {},
): ApplicationForReview {
  const row = boardRow(teamId, board);
  return {
    teamId,
    teamName: row.teamName,
    formId: 'form',
    answers: { why: 'We love scrims', region: 'na' },
    submittedAt: row.submittedAt,
    updatedAt: row.updatedAt,
    reviewStatus: row.reviewStatus,
    vesaAffinityScore: row.vesaAffinityScore,
    revisitAfterPlacements: row.revisitAfterPlacements,
    reviewedAt: row.reviewedAt,
    reviewNotes: null,
    submittedByPlayerId: 'p1',
    teamCompKnowledge: 'Two years of EEC',
    teamNoDays: '',
    additionalComments: 'We have a coach',
    players: [
      {
        playerId: 'p1',
        discordId: 'd1',
        name: 'Wraith Main',
        rank: 'LowDiamond',
        platform: 'playstation',
        previousSeasonDivision: 'Division2',
        previousSeasonTeamName: 'Old Owls',
        overstatId: '123',
        elo: 1523.5,
      },
    ],
    returningPlayers: 1,
    changesSinceReview: null,
    board: row,
    ...overrides,
  } as ApplicationForReview;
}

const onHawks = {
  player: { discordId: 'd1', name: 'Ace' },
  team: { teamId: 'h', teamName: 'Hawks', reviewStatus: 'accepted' as const },
};

describe('the list', () => {
  const ids = (items: { board: ReviewBoardRow }[]) => items.map(({ board }) => board.teamId);

  it('shows the live rows, without teams that dropped, and notices new teams and edits', () => {
    const loaded = [application('1'), application('2')];
    expect(ids(mergeBoard(loaded, null).items)).toEqual(['1', '2']);

    const dropped = mergeBoard(loaded, [boardRow('1', { reviewStatus: 'accepted' })]);
    expect(dropped.items.map(({ board }) => board.reviewStatus)).toEqual(['accepted']);
    expect(dropped).toMatchObject({ newTeams: false, behind: [] });

    expect(mergeBoard(loaded, [boardRow('1'), boardRow('2'), boardRow('3')]).newTeams).toBe(true);
    const edit = { at: '2026-12-09T00:00:00Z', source: 'team_edit' as const };
    const edited = boardRow('1', { lastChange: edit });
    const reviewed = boardRow('2', { reviewedAt: '2026-12-09T00:00:00Z' });
    expect(mergeBoard(loaded, [edited, reviewed])).toMatchObject({ newTeams: false, behind: [edited, reviewed] });
    // The application can be newer than the row, as after saving a review here.
    const saved = application('2', {}, { reviewedAt: '2026-12-09T00:00:00Z' });
    expect(mergeBoard([saved], [boardRow('2')]).behind).toEqual([]);
  });

  it('filters by each flag, timing, answers and search, and counts statuses among what matches', () => {
    const { items } = mergeBoard(
      [
        application('1', { changedSinceReview: true, reviewStatus: 'accepted' }),
        application('2', { openRequestId: 'r', timing: 'after_prio_window' }),
        application('3', { revisitAfterPlacements: true }, { answers: { why: 'Fun' } }),
        application('4', { playersOnOtherTeams: [onHawks], timing: 'season_started' }),
      ],
      null,
    );
    const shown = (filters: object) => ids(filterItems(items, { ...EMPTY_FILTERS, ...filters }, FORMS).shown);
    expect(shown({})).toEqual(['1', '2', '3', '4']);
    expect(shown({ changed: true })).toEqual(['1']);
    expect(shown({ openRequest: true })).toEqual(['2']);
    expect(shown({ revisit: true })).toEqual(['3']);
    expect(shown({ twoTeams: true })).toEqual(['4']);
    expect(shown({ timing: 'after_prio_window' })).toEqual(['2']);
    expect(shown({ questionKey: 'region', optionValue: 'na' })).toEqual(['1', '2', '4']);
    expect(shown({ search: 'north AMERICA' })).toEqual(['1', '2', '4']);
    for (const search of ['wraith', 'old owls', 'eec', 'coach']) expect(shown({ search })).toHaveLength(4);
    expect(shown({ status: 'accepted' })).toEqual(['1']);

    const { counts } = filterItems(items, { ...EMPTY_FILTERS, status: 'accepted', search: 'north' }, FORMS);
    expect(counts).toEqual({ all: 3, pending: 2, accepted: 1, waitlisted: 0, rejected: 0 });
  });

  it('searches notes and comments, counts returning players, and hides rejected teams unless they are asked for', () => {
    const { items } = mergeBoard(
      [
        application('1', {}, { reviewNotes: 'Late to scrims' }),
        application('2', { reviewStatus: 'rejected' }, { returningPlayers: 0 }),
        application('3'),
      ],
      null,
    );
    const comments = (teamId: string) => (teamId === '3' ? [{ body: 'Toxic in chat' }] : []) as LeagueApplicationComment[];
    const filter = (filters: object) => filterItems(items, { ...EMPTY_FILTERS, ...filters }, FORMS, comments);
    const shown = (filters: object) => ids(filter(filters).shown);
    expect(shown({ search: 'late to' })).toEqual(['1']);
    expect(shown({ search: 'toxic' })).toEqual(['3']);
    expect(shown({ returning: 0 })).toEqual(['2']);
    expect(shown({ hideRejected: true })).toEqual(['1', '3']);
    expect(shown({ hideRejected: true, status: 'rejected' })).toEqual(['2']);
    expect(filter({ hideRejected: true }).counts).toMatchObject({ all: 2, rejected: 1 });
  });

  it("marks what reviewers should know with the team's name", () => {
    expect(flagsOf(boardRow('1'))).toEqual([]);
    const all = boardRow('1', { timing: 'season_started', changedSinceReview: true, openRequestId: 'r', playersOnOtherTeams: [onHawks], revisitAfterPlacements: true });
    expect(flagsOf(all).map(({ kind }) => kind)).toEqual(['late', 'changed', 'request', 'two-teams', 'revisit']);
  });
});

describe('the signup details', () => {
  const [player] = application('1').players;

  it('shows a player as the signup form words it', () => {
    expect(playerDetails(player)).toEqual({
      playerId: 'p1',
      name: 'Wraith Main',
      rank: 'Low Diamond',
      division: 'Division 2 — Vanguard',
      previousTeam: 'Old Owls',
      platform: 'PlayStation',
      overstatUrl: 'https://overstat.gg/player/123/overview',
    });
  });

  it('says so when something was left out', () => {
    expect(playerDetails({ ...player, previousSeasonTeamName: null, overstatId: null })).toMatchObject({
      previousTeam: 'Not entered',
      overstatUrl: null,
    });
    expect(playerDetails({ ...player, previousSeasonDivision: 'None', previousSeasonTeamName: null })).toMatchObject({
      division: 'None (new to VESA)',
      previousTeam: '—',
    });
    expect(signupAnswers(application('1'))['teamNoDays']).toBe('None (open schedule)');
  });
});

describe('staleReasons', () => {
  const loaded = application('1', { reviewedAt: '2026-12-05T00:00:00Z' });
  const reasons = (live: Partial<ReviewBoardRow>, me: string | null = null) =>
    staleReasons(loaded, { ...loaded.board, ...live }, me);

  it('is empty when nothing changed, however the times are written', () => {
    expect(reasons({ reviewedAt: '2026-12-05T00:00:00+00:00', commentCount: 3 })).toEqual([]);
    expect(staleReasons(loaded, undefined, null)).toEqual([]);
  });

  it('says what changed', () => {
    const at = '2026-12-06T00:00:00Z';
    expect(reasons({ lastChange: { at, source: 'team_edit' }, updatedAt: at })).toEqual([
      'The team edited their application.',
    ]);
    expect(reasons({ lastChange: { at, source: 'approved_request' }, updatedAt: at })).toEqual([
      "A League admin approved the team's change request.",
    ]);
    // The flag that changed with a review isn't said twice.
    expect(reasons({ reviewedAt: at, reviewedBy: alex, revisitAfterPlacements: true })).toEqual(['Alex saved a review.']);
    expect(reasons({ revisitAfterPlacements: true })).toEqual(['The "revisit after placements" flag was set.']);
  });
});

describe('the review form', () => {
  const before = { reviewStatus: 'pending' as const, notes: 'Maybe', revisit: false };

  it("keeps what the reviewer changed on a reload, and takes everyone else's changes", () => {
    const draft = { ...before, notes: 'Strong comms' };
    const now = { reviewStatus: 'accepted' as const, notes: 'Yes', revisit: false };
    expect(rebaseDraft(draft, before, now)).toEqual({ ...now, notes: 'Strong comms' });
  });

  it("doesn't count spaces or the flag on a decided application as changes", () => {
    const loaded = draftOf(application('1', {}, { reviewNotes: 'Good' }));
    expect(draftChanges({ ...loaded, notes: ' Good ' }, loaded)).toEqual([]);
    expect(draftChanges({ ...loaded, revisit: true }, loaded)).toEqual(['revisit']);
    expect(draftChanges({ ...loaded, reviewStatus: 'accepted', revisit: true }, loaded)).toEqual(['reviewStatus']);
  });

  it("names the other team and its status", () => {
    expect(describeOtherTeam(onHawks)).toBe('Ace is also on Hawks (Accepted)');
  });
});

describe('the timeline', () => {
  const edit = (id: string, at: string, before: string, after: string): SignupHistoryEntry => ({
    id,
    teamId: '1',
    changedAt: at,
    changedBy: { discordId: 'd1', name: 'Ace' },
    source: 'team_edit',
    requestId: null,
    approvedBy: null,
    before: { answers: { why: before } },
    after: { answers: { why: after } },
    changedFields: ['answers.why'],
    reviewStatusBefore: 'accepted',
    reviewStatusAfter: 'pending',
  });
  const review = (overrides: object = {}): ReviewLogEntry => ({
    id: 'l1',
    teamId: '1',
    reviewer: alex,
    createdAt: '2026-12-03T00:00:00Z',
    action: 'review',
    before: { reviewStatus: 'pending', vesaAffinityScore: null, reviewNotes: null, revisitAfterPlacements: true },
    after: { reviewStatus: 'accepted', vesaAffinityScore: 8, reviewNotes: 'Good', revisitAfterPlacements: false },
    ...overrides,
  }) as ReviewLogEntry;

  it('merges the submission, edits, reviews and comments, oldest first', () => {
    const comment = {
      id: 'c1',
      teamId: '1',
      author: alex,
      body: null,
      createdAt: '2026-12-02T00:00:00Z',
      deletedAt: '2026-12-09T00:00:00Z',
    };
    const timeline = buildTimeline(
      application('1'),
      FORM,
      { signupHistory: [edit('h1', '2026-12-04T00:00:00Z', 'Fun', 'Winning')], reviewLog: [review()] },
      [comment],
      'someone else',
    );
    expect(timeline.map((entry) => (entry.kind === 'comment' ? 'comment' : entry.text))).toEqual([
      'Wraith Main submitted the application',
      'comment',
      'Alex changed it from Pending review to Accepted, added notes, cleared "revisit after placements"',
      'Ace edited the application, which sent it from Accepted back to Pending review',
    ]);
    expect(timeline[2]).toMatchObject({ notes: { before: null, after: 'Good' } });
    expect(timeline[3]).toMatchObject({
      fields: [{ field: 'answers.why', label: 'Why VESA?', before: 'Fun', after: 'Winning' }],
    });
  });

  it('describes a first, confirmed and flag-only entry', () => {
    const { after } = review() as Extract<ReviewLogEntry, { action: 'review' }>;
    expect(describeReview(review({ before: null }), 'alex')).toBe('You reviewed it: Accepted');
    expect(describeReview(review({ before: after }), null)).toBe('Alex confirmed the review: Accepted');
    // The page doesn't show scores.
    expect(describeReview(review({ before: { ...after, vesaAffinityScore: 5 } }), null)).toBe('Alex saved a review: Accepted');
    expect(describeReview({ ...review(), action: 'flag', revisitAfterPlacements: true } as ReviewLogEntry, null)).toBe(
      'Alex marked it to revisit after placements',
    );
  });

  it('compares the reviewed answers with the current ones over several edits', () => {
    const reviewed = application(
      '1',
      { reviewedAt: '2026-12-03T00:00:00Z' },
      {
        changesSinceReview: {
          previousReviewStatus: 'accepted',
          since: '2026-12-04T00:00:00Z',
          changeCount: 2,
          fields: [{ field: 'answers.why', reviewed: 'Fun', current: 'Scrims' }],
        },
      },
    );
    const history = [
      edit('h0', '2026-12-02T00:00:00Z', 'First', 'Fun'),
      edit('h1', '2026-12-04T00:00:00Z', 'Fun', 'Winning'),
      edit('h2', '2026-12-05T00:00:00Z', 'Winning', 'Scrims'),
    ];
    expect(changesSinceReview(reviewed, history, FORM)).toEqual([
      { field: 'answers.why', label: 'Why VESA?', before: 'Fun', after: 'Scrims' },
    ]);
  });
});
