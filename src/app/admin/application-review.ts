import type {
  ApplicationForReview,
  ApplicationReviewStatus,
  LeagueApplicationAnswers,
  LeagueApplicationComment,
  LeagueApplicationForm,
  LeagueSignupTiming,
  PartialSignupSnapshot,
  PlayerOnOtherTeam,
  ReviewBoardRow,
  ReviewerRef,
  ReviewLogEntry,
  SignupHistoryEntry,
  SignupSnapshot,
} from '@vesa-gg/core/web';
import { REVIEW_STATUS_LABELS, type ApplicationQuestion } from '../services/league-application.service';
import { fieldLabel, fieldValue, optionLabel, type FieldValue } from '../services/league-signup-edit.service';
import { PLATFORMS, RANKS, VESA_DIVISIONS, overstatPlayerUrl } from '../services/league-signup.service';

/**
 * What the application review page (/admin/applications) shows, kept apart
 * from the component so it can be tested. The rules are core's
 * (docs/specs/application-review.md there); types come from it, type-only.
 */
export type {
  ApplicationForReview,
  LeagueApplicationComment,
  LeagueApplicationSeason,
  OpenedApplication,
  PlayerOnOtherTeam,
  ReviewBoardRow,
  ReviewerRef,
  ReviewLogEntry,
  SignupHistoryEntry,
} from '@vesa-gg/core/web';

/** One row of the review list: the loaded application, updated by the live board. */
export interface ReviewListItem {
  application: ApplicationForReview;
  /** From the live board when it's here; otherwise as the application loaded. */
  board: ReviewBoardRow;
}

export type StatusFilter = ApplicationReviewStatus | 'all';

export interface ReviewFilters {
  status: StatusFilter;
  timing: LeagueSignupTiming | 'all';
  revisit: boolean;
  changed: boolean;
  openRequest: boolean;
  twoTeams: boolean;
  /** How many returning players the team has; null for any. */
  returning: number | null;
  hideRejected: boolean;
  /** Matched against team and player names, previous teams, everything the team wrote, the note and comments. */
  search: string;
  /** A choice or multi question's key and an option value; empty for none. */
  questionKey: string;
  optionValue: string;
}

export const EMPTY_FILTERS: ReviewFilters = {
  status: 'all',
  timing: 'all',
  revisit: false,
  changed: false,
  openRequest: false,
  twoTeams: false,
  returning: null,
  hideRejected: false,
  search: '',
  questionKey: '',
  optionValue: '',
};

export const TIMING_LABELS: Record<LeagueSignupTiming, string> = {
  on_time: 'On time',
  after_prio_window: 'After the priority deadline',
  season_started: 'After the season started',
};

/** The same moment, however each side writes it ("Z" or "+00:00"). */
export function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a === b || new Date(a).getTime() === new Date(b).getTime();
}

/**
 * The list rows: each loaded application with its live board row. Teams that
 * have left the board (dropped) aren't shown. `newTeams` says a team has
 * signed up since, so the page should load the list again. `behind` are the
 * teams whose answers or review (and so its note) changed since they loaded.
 */
export function mergeBoard(
  applications: ApplicationForReview[],
  board: ReviewBoardRow[] | null,
): { items: ReviewListItem[]; newTeams: boolean; behind: ReviewBoardRow[] } {
  if (!board) {
    return { items: applications.map((application) => ({ application, board: application.board })), newTeams: false, behind: [] };
  }
  const loaded = new Map(applications.map((application) => [application.teamId, application]));
  let newTeams = false;
  const behind: ReviewBoardRow[] = [];
  const items = board.flatMap((row) => {
    const application = loaded.get(row.teamId);
    if (!application) {
      newTeams = true;
      return [];
    }
    if (isAfter(row.lastChange?.at, application.board.lastChange?.at) || isAfter(row.reviewedAt, application.reviewedAt)) {
      behind.push(row);
    }
    return [{ application, board: row }];
  });
  return { items, newTeams, behind };
}

/** Whether time `a` is later than `b`, however each is written; any time is later than none. */
export function isAfter(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && (!b || new Date(a) > new Date(b));
}

/** An answer as people read it: option labels instead of their values. */
function answerText(form: LeagueApplicationForm | undefined, key: string, answer: string | string[]): string {
  const options = form?.questions.find((question) => question.key === key)?.options ?? [];
  const label = (value: string) => options.find((option) => option.value === value)?.label ?? value;
  return Array.isArray(answer) ? answer.map(label).join(', ') : label(answer);
}

function answersText(form: LeagueApplicationForm | undefined, answers: LeagueApplicationAnswers): string {
  return Object.entries(answers)
    .map(([key, answer]) => answerText(form, key, answer))
    .join('\n');
}

/** Every filter but the status, so the status chips can count what's left. */
function matches(
  { application, board }: ReviewListItem,
  filters: ReviewFilters,
  forms: Record<string, LeagueApplicationForm>,
  comments: LeagueApplicationComment[],
): boolean {
  if (filters.timing !== 'all' && board.timing !== filters.timing) return false;
  if (filters.revisit && !board.revisitAfterPlacements) return false;
  if (filters.changed && !board.changedSinceReview) return false;
  if (filters.openRequest && !board.openRequestId) return false;
  if (filters.twoTeams && board.playersOnOtherTeams.length === 0) return false;
  if (filters.returning !== null && application.returningPlayers !== filters.returning) return false;
  if (filters.questionKey && filters.optionValue) {
    const answer = application.answers[filters.questionKey] ?? [];
    if (!(Array.isArray(answer) ? answer : [answer]).includes(filters.optionValue)) return false;
  }
  const search = filters.search.trim().toLowerCase();
  if (!search) return true;
  return [
    board.teamName,
    ...application.players.flatMap((player) => [player.name ?? '', player.previousSeasonTeamName ?? '']),
    application.teamCompKnowledge,
    application.teamNoDays,
    application.additionalComments,
    answersText(forms[application.formId], application.answers),
    application.reviewNotes ?? '',
    ...comments.map((comment) => comment.body ?? ''),
  ]
    .join('\n')
    .toLowerCase()
    .includes(search);
}

/**
 * The rows to show, and how many each status would show with the other
 * filters as they are. Hiding rejected teams doesn't hide them from someone
 * who asks for exactly those.
 */
export function filterItems(
  items: ReviewListItem[],
  filters: ReviewFilters,
  forms: Record<string, LeagueApplicationForm>,
  commentsOf: (teamId: string) => LeagueApplicationComment[] = () => [],
): { shown: ReviewListItem[]; counts: Record<StatusFilter, number> } {
  const matching = items.filter((item) => matches(item, filters, forms, commentsOf(item.board.teamId)));
  const hidden = (item: ReviewListItem) => filters.hideRejected && item.board.reviewStatus === 'rejected';
  const counts: Record<StatusFilter, number> = {
    all: matching.filter((item) => !hidden(item)).length,
    pending: 0,
    accepted: 0,
    waitlisted: 0,
    rejected: 0,
  };
  for (const { board } of matching) counts[board.reviewStatus]++;
  return {
    shown: matching.filter((item) => (filters.status === 'all' ? !hidden(item) : item.board.reviewStatus === filters.status)),
    counts,
  };
}

export type FlagKind = 'late' | 'changed' | 'request' | 'revisit' | 'two-teams';

/** The warnings and marks shown with a team's name. */
export function flagsOf(board: ReviewBoardRow): { kind: FlagKind; label: string }[] {
  return [
    ...(board.timing === 'on_time' ? [] : [{ kind: 'late' as const, label: `Signed up ${TIMING_LABELS[board.timing].toLowerCase()}` }]),
    ...(board.changedSinceReview ? [{ kind: 'changed' as const, label: 'Changed since review' }] : []),
    ...(board.openRequestId ? [{ kind: 'request' as const, label: 'Open change request' }] : []),
    ...(board.playersOnOtherTeams.length > 0 ? [{ kind: 'two-teams' as const, label: 'Player on two teams' }] : []),
    ...(board.revisitAfterPlacements ? [{ kind: 'revisit' as const, label: 'Revisit after placements' }] : []),
  ];
}

/** Choice and multi questions, for the "answered" filter. */
export function filterableQuestions(
  forms: Record<string, LeagueApplicationForm>,
): { key: string; label: string; options: { value: string; label: string }[] }[] {
  const seen = new Map<string, { key: string; label: string; options: { value: string; label: string }[] }>();
  for (const question of Object.values(forms).flatMap((form) => form.questions)) {
    if (question.type !== 'text' && !seen.has(question.key)) {
      seen.set(question.key, { key: question.key, label: question.label, options: question.options ?? [] });
    }
  }
  return [...seen.values()];
}

export function reviewerName(ref: ReviewerRef | null, myDiscordId: string | null): string {
  if (!ref) return 'A reviewer';
  if (myDiscordId && ref.discordId === myDiscordId) return 'You';
  return ref.name ?? 'A reviewer';
}

/** What changed since the reviewer opened an application, from the live board; empty when nothing did. */
export function staleReasons(
  loaded: ApplicationForReview,
  live: ReviewBoardRow | undefined,
  myDiscordId: string | null,
): string[] {
  if (!live) return [];
  const reasons: string[] = [];
  if (live.lastChange && !sameInstant(live.lastChange.at, loaded.board.lastChange?.at)) {
    reasons.push(
      live.lastChange.source === 'team_edit'
        ? 'The team edited their application.'
        : "A League admin approved the team's change request.",
    );
  }
  if (!sameInstant(live.reviewedAt, loaded.reviewedAt)) {
    reasons.push(`${reviewerName(live.reviewedBy, myDiscordId)} saved a review.`);
  } else if (live.revisitAfterPlacements !== loaded.revisitAfterPlacements) {
    reasons.push(`The "revisit after placements" flag was ${live.revisitAfterPlacements ? 'set' : 'cleared'}.`);
  }
  if (reasons.length === 0 && !sameInstant(live.updatedAt, loaded.updatedAt)) {
    reasons.push('This application changed.');
  }
  return reasons;
}

// --- The review form --------------------------------------------------------

export interface ReviewDraft {
  reviewStatus: ApplicationReviewStatus;
  notes: string;
  revisit: boolean;
}

export function draftOf(application: ApplicationForReview): ReviewDraft {
  return {
    reviewStatus: application.reviewStatus,
    notes: application.reviewNotes ?? '',
    revisit: application.revisitAfterPlacements,
  };
}

/** The fields a reviewer has changed from the review as loaded. */
export function draftChanges(draft: ReviewDraft, loaded: ReviewDraft): (keyof ReviewDraft)[] {
  const changed: (keyof ReviewDraft)[] = [];
  if (draft.reviewStatus !== loaded.reviewStatus) changed.push('reviewStatus');
  if (draft.notes.trim() !== loaded.notes.trim()) changed.push('notes');
  // Deciding an application clears the flag, so it's only the reviewer's to change while pending.
  if (draft.reviewStatus === 'pending' && draft.revisit !== loaded.revisit) changed.push('revisit');
  return changed;
}

/**
 * A draft after a reload: what the reviewer changed stays, and every other
 * field takes the review as it is now, so saving doesn't undo someone else's.
 */
export function rebaseDraft(draft: ReviewDraft, before: ReviewDraft, now: ReviewDraft): ReviewDraft {
  const kept = Object.fromEntries(draftChanges(draft, before).map((field) => [field, draft[field]]));
  return { ...now, ...kept };
}

/** "Ace is also on Hawks (Accepted)": both teams' statuses, since this one's is on the page. */
export function describeOtherTeam({ player, team }: PlayerOnOtherTeam): string {
  const status = team.reviewStatus ? ` (${REVIEW_STATUS_LABELS[team.reviewStatus]})` : ' (no application)';
  return `${player.name ?? 'A player'} is also on ${team.teamName}${status}`;
}

// --- Changes and the timeline -------------------------------------------------

/** One changed field, before and after. */
export interface ChangedField {
  field: string;
  label: string;
  before: FieldValue | null;
  after: FieldValue | null;
}

function snapshotValue(
  snapshot: PartialSignupSnapshot,
  field: string,
  form: LeagueApplicationForm | undefined,
): FieldValue | null {
  if (field.startsWith('answers.')) {
    const key = field.slice('answers.'.length);
    const answer = snapshot.answers?.[key];
    return answer === undefined ? null : answerText(form, key, answer);
  }
  if (field.startsWith('player') && !snapshot.players) return null;
  return fieldValue(snapshot as SignupSnapshot, field);
}

export function changedFields(
  fields: string[],
  before: PartialSignupSnapshot,
  after: PartialSignupSnapshot,
  form: LeagueApplicationForm | undefined,
): ChangedField[] {
  const labels = Object.fromEntries((form?.questions ?? []).map((question) => [question.key, question.label]));
  return fields.map((field) => ({
    field,
    label: fieldLabel(field, labels),
    before: snapshotValue(before, field, form),
    after: snapshotValue(after, field, form),
  }));
}

/**
 * What changed since the last review, compared with the version that was
 * reviewed. Core says which fields (`changesSinceReview`); the first change
 * after the review to touch a field has its reviewed value, the last its
 * current one.
 */
export function changesSinceReview(
  application: ApplicationForReview,
  history: SignupHistoryEntry[],
  form: LeagueApplicationForm | undefined,
): ChangedField[] {
  const { changesSinceReview: changes, reviewedAt } = application;
  if (!changes || !reviewedAt) return [];
  const since = history.filter((entry) => new Date(entry.changedAt) > new Date(reviewedAt));
  return changes.fields.flatMap(({ field }) => {
    const entries = since.filter((entry) => entry.changedFields.includes(field));
    const last = entries[entries.length - 1];
    return last ? changedFields([field], entries[0].before, last.after, form) : [];
  });
}

const signupQuestion = (key: string, label: string) => ({ key, label, section: 'team', type: 'text', required: false }) as ApplicationQuestion;

/** The signup form's own questions about the team, worded as there, to show like the application's. */
export const SIGNUP_QUESTIONS: ApplicationQuestion[] = [
  signupQuestion('teamCompKnowledge', 'Competitive Experience'),
  signupQuestion('teamNoDays', 'Scheduling Conflicts'),
  signupQuestion('additionalComments', 'Anything Else?'),
];

export function signupAnswers(application: ApplicationForReview): LeagueApplicationAnswers {
  return {
    teamCompKnowledge: application.teamCompKnowledge,
    // The form says to leave it blank for an open schedule.
    teamNoDays: application.teamNoDays?.trim() || 'None (open schedule)',
    additionalComments: application.additionalComments,
  };
}

/** A player's signup details as the review page shows them. */
export function playerDetails(player: ApplicationForReview['players'][number]) {
  const isNew = player.previousSeasonDivision === 'None';
  return {
    playerId: player.playerId,
    name: player.name ?? 'Unknown player',
    rank: optionLabel(RANKS, player.rank),
    division: isNew ? 'None (new to VESA)' : optionLabel(VESA_DIVISIONS, player.previousSeasonDivision),
    previousTeam: player.previousSeasonTeamName?.trim() || (isNew ? '—' : 'Not entered'),
    platform: optionLabel(PLATFORMS, player.platform),
    // Built from the stored ID, which core checked: never a link the team typed.
    overstatUrl: player.overstatId ? overstatPlayerUrl(encodeURIComponent(player.overstatId)) : null,
  };
}

/** One line of the timeline, oldest first. */
export type TimelineEntry = { id: string; at: string } & (
  | { kind: 'event'; text: string; fields: ChangedField[]; notes: { before: string | null; after: string | null } | null }
  | { kind: 'comment'; comment: LeagueApplicationComment }
);

/** The submission, the signup's changes, reviews and comments as one timeline. */
export function buildTimeline(
  application: ApplicationForReview,
  form: LeagueApplicationForm | undefined,
  history: { signupHistory: SignupHistoryEntry[]; reviewLog: ReviewLogEntry[] },
  comments: LeagueApplicationComment[],
  myDiscordId: string | null,
): TimelineEntry[] {
  const submitter = application.players.find((player) => player.playerId === application.submittedByPlayerId);
  const entries: TimelineEntry[] = [
    {
      id: 'submitted',
      at: application.submittedAt,
      kind: 'event',
      text: `${submitter?.name ?? 'The team'} submitted the application`,
      fields: [],
      notes: null,
    },
    ...history.signupHistory.map(
      (entry): TimelineEntry => ({
        id: `change-${entry.id}`,
        at: entry.changedAt,
        kind: 'event',
        text: describeSignupChange(entry),
        fields: changedFields(entry.changedFields, entry.before, entry.after, form),
        notes: null,
      }),
    ),
    ...history.reviewLog.map((entry): TimelineEntry => {
      const notesChanged = entry.action === 'review' && (entry.before?.reviewNotes ?? null) !== entry.after.reviewNotes;
      return {
        id: `review-${entry.id}`,
        at: entry.createdAt,
        kind: 'event',
        text: describeReview(entry, myDiscordId),
        fields: [],
        notes: notesChanged ? { before: entry.before?.reviewNotes ?? null, after: entry.after.reviewNotes } : null,
      };
    }),
    ...comments.map((comment): TimelineEntry => ({ id: `comment-${comment.id}`, at: comment.createdAt, kind: 'comment', comment })),
  ];
  // Sorting is stable, so entries of the same moment keep the order above.
  return entries.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

export function describeSignupChange(entry: SignupHistoryEntry): string {
  const who = entry.changedBy.name ?? 'A player';
  const moved =
    entry.reviewStatusBefore !== entry.reviewStatusAfter
      ? `, which sent it from ${statusLabel(entry.reviewStatusBefore)} back to ${statusLabel(entry.reviewStatusAfter)}`
      : '';
  return entry.source === 'team_edit'
    ? `${who} edited the application${moved}`
    : `${entry.approvedBy ?? 'A League admin'} approved ${who}'s change request${moved}`;
}

/** One review log entry as a sentence. */
export function describeReview(entry: ReviewLogEntry, myDiscordId: string | null): string {
  const who = reviewerName(entry.reviewer, myDiscordId);
  if (entry.action === 'flag') {
    return `${who} ${flagText(entry.revisitAfterPlacements)}`;
  }
  const { before, after } = entry;
  const status = statusLabel(after.reviewStatus);
  if (!before) {
    return `${who} reviewed it: ${status}`;
  }
  const changes: string[] = [];
  if (before.reviewStatus !== after.reviewStatus) {
    changes.push(`changed it from ${statusLabel(before.reviewStatus)} to ${status}`);
  }
  if (before.reviewNotes !== after.reviewNotes) {
    changes.push(!before.reviewNotes ? 'added notes' : after.reviewNotes ? 'changed the notes' : 'removed the notes');
  }
  if (before.revisitAfterPlacements !== after.revisitAfterPlacements) {
    changes.push(flagText(after.revisitAfterPlacements));
  }
  if (changes.length > 0) return `${who} ${changes.join(', ')}`;
  // The page doesn't show scores, so a review that only changed one can't say so.
  return before.vesaAffinityScore === after.vesaAffinityScore
    ? `${who} confirmed the review: ${status}`
    : `${who} saved a review: ${status}`;
}

const flagText = (set: boolean) =>
  set ? 'marked it to revisit after placements' : 'cleared "revisit after placements"';

const statusLabel = (status: string) => REVIEW_STATUS_LABELS[status as ApplicationReviewStatus] ?? status;
