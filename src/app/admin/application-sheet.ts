import {
  REVIEW_STATUS_LABELS,
  visibleQuestions,
  type ApplicationQuestion,
  type LeagueApplicationForm,
} from '../services/league-application.service';
import { playerDetails, type LeagueApplicationComment, type ReviewListItem } from './application-review';

/**
 * The review page's two sheets (docs/features/application-review-spreadsheet.md
 * in core): their columns, what each cell says, sorting, and the choices
 * remembered on this device.
 */

/** A team's row. */
export interface SheetRow extends ReviewListItem {
  /** Its place in signup order, from 1. */
  signup: number;
  /** Null until they've loaded. */
  comments: LeagueApplicationComment[] | null;
  form: LeagueApplicationForm | undefined;
}

export type SheetId = 'fit' | 'skill';

export interface Sort {
  /** A column's key, or 'name'. */
  key: string;
  direction: 1 | -1;
}

export interface Sheet {
  id: SheetId;
  label: string;
  about: string;
  columns: string[];
  sort: Sort;
}

const ANSWER = 'answer:';

export const SHEETS: Sheet[] = [
  {
    id: 'fit',
    label: 'Who gets in',
    about: 'Starts with the most returning players, then signup order.',
    columns: ['returning', 'signup', 'conflicts', 'note', 'comments', 'status', 'roster'],
    sort: { key: 'returning', direction: -1 },
  },
  {
    id: 'skill',
    label: 'Compare skill',
    about: "Starts with the strongest average previous division of each team's returning players.",
    columns: ['average', 'player1', 'player2', 'player3', 'note', 'comments', 'returning', `${ANSWER}expectedDivision`, 'status'],
    sort: { key: 'average', direction: 1 },
  },
];

export const sheetOf = (id: SheetId): Sheet => SHEETS.find((sheet) => sheet.id === id)!;

/** One line about a player. */
export interface PlayerLine {
  name: string;
  detail: string;
  overstatUrl: string | null;
}

export type Cell =
  /** Nothing to say: a question the team wasn't asked. */
  | { kind: 'blank' }
  | { kind: 'text'; text: string; sub?: string; tone?: 'muted' | 'strong'; long?: boolean }
  | { kind: 'players'; lines: PlayerLine[] }
  | { kind: 'status' }
  | { kind: 'comments' };

export interface Column {
  key: string;
  label: string;
  group: string;
  cell(row: SheetRow): Cell;
  /** What it sorts by, null last; none when it can't be sorted. */
  sort?(row: SheetRow): number | string | null;
  /** The direction its heading sorts in first. */
  first: 1 | -1;
  /** A whole question as the heading. */
  question?: boolean;
}

/** About what fits in three lines of a cell. */
const LONG_TEXT = 100;

export const isLongText = (text: string) => text.length > LONG_TEXT || text.split('\n').length > 3;

const written = (text: string | null | undefined, empty: Cell): Cell => {
  const trimmed = text?.trim();
  return trimmed ? { kind: 'text', text: trimmed, long: isLongText(trimmed) } : empty;
};
const muted = (text: string): Cell => ({ kind: 'text', text, tone: 'muted' });

const shortDivision = (division: string) => (division === 'None' ? 'New' : division.replace(/^Division/, 'Div '));

function playersCell(detail: (player: SheetRow['application']['players'][number]) => string, links = false) {
  return ({ application }: SheetRow): Cell => ({
    kind: 'players',
    lines: application.players.map((player) => ({
      name: playerDetails(player).name,
      detail: detail(player),
      overstatUrl: links ? playerDetails(player).overstatUrl : null,
    })),
  });
}

const playerCell = (index: number) => ({ application }: SheetRow): Cell => {
  const player = application.players[index];
  if (!player) return { kind: 'blank' };
  const { name, rank, overstatUrl } = playerDetails(player);
  return { kind: 'players', lines: [{ name, detail: `${shortDivision(player.previousSeasonDivision)} · ${rank}`, overstatUrl }] };
};

const TEAM = 'Team';
const PLAYERS = 'Players';

const FIXED: Column[] = [
  {
    key: 'returning', label: 'Returning players', group: TEAM, first: -1,
    cell: ({ application }) => ({ kind: 'text', text: `${application.returningPlayers} of ${application.players.length}`, tone: 'strong' }),
    sort: ({ application }) => application.returningPlayers,
  },
  {
    key: 'signup', label: 'Signup order', group: TEAM, first: 1,
    cell: ({ signup, board }) => ({
      kind: 'text',
      text: String(signup),
      sub: new Date(board.submittedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    }),
    sort: ({ signup }) => signup,
  },
  {
    key: 'conflicts', label: 'Scheduling conflicts', group: TEAM, first: 1,
    cell: ({ application }) => written(application.teamNoDays, muted('None')),
    sort: ({ application }) => application.teamNoDays?.trim() || null,
  },
  {
    key: 'note', label: 'Notes', group: TEAM, first: 1,
    cell: ({ application }) => written(application.reviewNotes, { kind: 'blank' }),
    sort: ({ application }) => application.reviewNotes?.trim() || null,
  },
  {
    key: 'comments', label: 'Comments', group: TEAM, first: -1,
    cell: () => ({ kind: 'comments' }),
    sort: ({ board }) => board.commentCount || null,
  },
  {
    key: 'status', label: 'Status', group: TEAM, first: 1,
    cell: () => ({ kind: 'status' }),
    sort: ({ board }) => Object.keys(REVIEW_STATUS_LABELS).indexOf(board.reviewStatus),
  },
  {
    key: 'average', label: 'Average previous division', group: TEAM, first: 1,
    cell: ({ application: { averagePreviousDivision: average, returningPlayers } }) =>
      average === null
        ? muted('No returning players')
        : { kind: 'text', text: average.toFixed(1), sub: `from ${returningPlayers} returning`, tone: 'strong' },
    sort: ({ application }) => application.averagePreviousDivision,
  },
  {
    key: 'experience', label: 'Competitive Experience', group: TEAM, first: 1,
    cell: ({ application }) => written(application.teamCompKnowledge, muted('No answer')),
    sort: ({ application }) => application.teamCompKnowledge?.trim() || null,
  },
  {
    key: 'anythingElse', label: 'Anything Else?', group: TEAM, first: 1,
    cell: ({ application }) => written(application.additionalComments, muted('No answer')),
    sort: ({ application }) => application.additionalComments?.trim() || null,
  },
  {
    key: 'roster', label: 'Players and previous division', group: PLAYERS, first: 1,
    cell: playersCell((player) => shortDivision(player.previousSeasonDivision)),
  },
  { key: 'player1', label: 'Player 1', group: PLAYERS, first: 1, cell: playerCell(0) },
  { key: 'player2', label: 'Player 2', group: PLAYERS, first: 1, cell: playerCell(1) },
  { key: 'player3', label: 'Player 3', group: PLAYERS, first: 1, cell: playerCell(2) },
  { key: 'previousTeams', label: 'Previous teams', group: PLAYERS, first: 1, cell: playersCell((player) => playerDetails(player).previousTeam) },
  { key: 'ranks', label: 'Ranks', group: PLAYERS, first: 1, cell: playersCell((player) => playerDetails(player).rank) },
  { key: 'platforms', label: 'Platforms', group: PLAYERS, first: 1, cell: playersCell((player) => playerDetails(player).platform) },
  { key: 'overstat', label: 'Overstat links', group: PLAYERS, first: 1, cell: playersCell((player) => (player.overstatId ? '' : 'None'), true) },
];

/** The question on this team's own form, if the team was asked it. */
function asked({ application, form }: SheetRow, key: string): ApplicationQuestion | null {
  const question = form?.questions.find((q) => q.key === key);
  if (!form || !question) return null;
  // Only a follow-up can go unasked, and working that out goes through the whole form.
  if (!question.showIf) return question;
  return visibleQuestions(form.questions, application.answers).find((q) => q.key === key) ?? null;
}

function answerColumn({ key, label, section }: ApplicationQuestion): Column {
  const picked = (row: SheetRow) => {
    const question = asked(row, key);
    if (!question) return null;
    const answer = row.application.answers[key] ?? [];
    return { question, values: (Array.isArray(answer) ? answer : [answer]).filter((value) => value.trim()) };
  };
  return {
    key: ANSWER + key,
    label,
    group: section === 'rules' ? 'League Rules' : 'About the Team',
    first: 1,
    question: true,
    cell: (row) => {
      const answer = picked(row);
      if (!answer) return { kind: 'blank' };
      const options = answer.question.options ?? [];
      const text = answer.values.map((value) => options.find((option) => option.value === value)?.label ?? value).join('; ');
      return written(text, muted('No answer'));
    },
    sort: (row) => {
      const answer = picked(row);
      if (!answer?.values.length) return null;
      // In the options' own order: Division 1 before Division 2, "Rarely" last.
      const options = answer.question.options ?? [];
      return answer.question.type === 'text'
        ? answer.values[0].trim()
        : answer.values.map((value) => String(options.findIndex((option) => option.value === value)).padStart(3, '0')).join();
    },
  };
}

/** Every column there is: the signup's details, and each question on the season's forms. */
export function columnsFor(forms: Record<string, LeagueApplicationForm>): Column[] {
  const questions = new Map<string, ApplicationQuestion>();
  for (const question of Object.values(forms).flatMap((form) => form.questions)) {
    if (!questions.has(question.key)) questions.set(question.key, question);
  }
  const answers = [...questions.values()].map(answerColumn);
  // Grouped, whatever order the form's sections come in.
  const groups = [...new Set(answers.map(({ group }) => group))];
  return [...FIXED, ...groups.flatMap((group) => answers.filter((column) => column.group === group))];
}

/** A sheet's columns, in order: its default ones first, then any others as the menu lists them. */
export function shownColumns(sheet: Sheet, chosen: string[] | null, all: Column[]): Column[] {
  const defaults = sheet.columns.flatMap((key) => all.find((column) => column.key === key) ?? []);
  if (!chosen) return defaults;
  return [...defaults, ...all.filter((column) => !defaults.includes(column))].filter(({ key }) => chosen.includes(key));
}

/** Blank ones always last, then signup order. */
export function sortRows(rows: SheetRow[], { key, direction }: Sort, all: Column[]): SheetRow[] {
  const by = key === 'name' ? ({ board }: SheetRow) => board.teamName : all.find((column) => column.key === key)?.sort;
  const keyed = rows.map((row) => ({ row, value: by?.(row) ?? null }));
  keyed.sort((a, b) => {
    if (a.value === null || b.value === null) {
      if (a.value !== b.value) return a.value === null ? 1 : -1;
    } else {
      const order =
        typeof a.value === 'string' ? a.value.localeCompare(String(b.value), 'en', { numeric: true }) : a.value - Number(b.value);
      if (order !== 0) return order * direction;
    }
    return a.row.signup - b.row.signup;
  });
  return keyed.map(({ row }) => row);
}

/** Questions the comparison shows even when they aren't a column. */
const COMPARED = ['expectedDivision', 'timeTogether', 'vesaScrimFrequency'].map((key) => ANSWER + key);
const COMPARED_DETAILS = ['status', 'average', 'returning', 'player1', 'player2', 'player3', 'conflicts', 'note', 'comments'];
/** The player rows have these already: each player's name, previous division, rank and Overstat link. */
const IN_PLAYER_ROWS = ['roster', 'ranks', 'overstat'];

/**
 * The comparison's rows. A question no team in it was asked is left out, and
 * one only some were asked says so for the others.
 */
export function compareColumns(rows: SheetRow[], shown: Column[], all: Column[]): Column[] {
  const keys = new Set([...COMPARED_DETAILS, ...COMPARED, ...shown.map(({ key }) => key).filter((key) => !IN_PLAYER_ROWS.includes(key))]);
  const ordered = [...COMPARED_DETAILS.flatMap((key) => all.find((column) => column.key === key) ?? [])];
  ordered.push(...all.filter((column) => keys.has(column.key) && !ordered.includes(column)));
  return ordered.flatMap((column): Column[] => {
    if (!column.question) return [column];
    if (rows.every((row) => column.cell(row).kind === 'blank')) return [];
    return [{
      ...column,
      cell: (row) => {
        const cell = column.cell(row);
        return cell.kind === 'blank' ? muted('Not asked') : cell;
      },
    }];
  });
}

// --- Remembered on this device ------------------------------------------------

export interface SheetSettings {
  sheet: SheetId;
  /** Null for a sheet's default columns. */
  columns: Record<SheetId, string[] | null>;
  hideRejected: boolean;
}

export const DEFAULT_SETTINGS: SheetSettings = { sheet: 'fit', columns: { fit: null, skill: null }, hideRejected: false };

const STORAGE_KEY = 'vesa-application-review';

const savedColumns = (value: unknown) =>
  Array.isArray(value) && value.every((key) => typeof key === 'string') ? (value as string[]) : null;

/** The defaults when nothing was saved, or the browser won't say. */
export function loadSettings(): SheetSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SheetSettings> | null;
    return {
      sheet: saved?.sheet === 'skill' ? 'skill' : 'fit',
      columns: { fit: savedColumns(saved?.columns?.fit), skill: savedColumns(saved?.columns?.skill) },
      hideRejected: saved?.hideRejected === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: SheetSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or full storage: the choices last until the page closes.
  }
}
