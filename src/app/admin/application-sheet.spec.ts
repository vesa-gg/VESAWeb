import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeagueApplicationForm } from '../services/league-application.service';
import type { ApplicationForReview, ReviewBoardRow } from './application-review';
import {
  DEFAULT_SETTINGS,
  columnsFor,
  compareColumns,
  loadSettings,
  saveSettings,
  sheetOf,
  shownColumns,
  sortRows,
  type SheetRow,
} from './application-sheet';

const FORM = {
  id: 'form',
  questions: [
    { key: 'why', section: 'team', type: 'text', label: 'Why VESA?' },
    { key: 'agree', section: 'rules', type: 'choice', label: 'Agree?', options: [{ value: 'yes', label: 'Yes' }] },
    {
      key: 'expectedDivision', section: 'team', type: 'choice', label: 'Where do you belong?',
      options: [{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }],
    },
    { key: 'whyTop', section: 'team', type: 'text', label: 'Why the top?', showIf: { questionKey: 'expectedDivision', anyOf: ['top'] } },
  ],
} as unknown as LeagueApplicationForm;

const COLUMNS = columnsFor({ form: FORM });
const column = (key: string) => COLUMNS.find((c) => c.key === key)!;

const row = (signup: number, application: Partial<ApplicationForReview> = {}, board: Partial<ReviewBoardRow> = {}): SheetRow => ({
  signup,
  form: FORM,
  comments: [],
  board: { teamId: String(signup), teamName: `Team ${signup}`, submittedAt: '2026-12-14T17:00:00Z', reviewStatus: 'pending', commentCount: 0, ...board } as ReviewBoardRow,
  application: { answers: {}, players: [], returningPlayers: 0, averagePreviousDivision: null, reviewNotes: null, teamNoDays: '', ...application } as ApplicationForReview,
});
const sorted = (rows: SheetRow[], key: string, direction: 1 | -1) => sortRows(rows, { key, direction }, COLUMNS).map((r) => r.signup);

describe('the review sheets', () => {
  it('offer every question on the form, grouped', () => {
    expect(COLUMNS.slice(-4).map(({ key, group }) => [key, group])).toEqual([
      ['answer:why', 'About the Team'],
      ['answer:expectedDivision', 'About the Team'],
      ['answer:whyTop', 'About the Team'],
      ['answer:agree', 'League Rules'],
    ]);
  });

  it('show their own columns first, then others as the menu lists them, whatever order they were ticked in', () => {
    const fit = sheetOf('fit');
    const keys = (chosen: string[] | null) => shownColumns(fit, chosen, COLUMNS).map(({ key }) => key);
    expect(keys(null)).toEqual(fit.columns);
    expect(keys(['answer:why', 'platforms', 'status', 'returning', 'gone'])).toEqual(['returning', 'status', 'platforms', 'answer:why']);
  });

  it('sort with blanks always last and ties in signup order', () => {
    const rows = [
      row(1, { averagePreviousDivision: null }),
      row(2, { averagePreviousDivision: 3 }),
      row(3, { averagePreviousDivision: 1.5 }),
      row(4, { averagePreviousDivision: 3 }),
    ];
    expect(sorted(rows, 'average', 1)).toEqual([3, 2, 4, 1]);
    expect(sorted(rows, 'average', -1)).toEqual([2, 4, 3, 1]);
    expect(sorted([row(1, {}, { teamName: 'Team 10' }), row(2, {}, { teamName: 'Team 9' })], 'name', 1)).toEqual([2, 1]);
  });

  it("sort a choice by its options' order, not their names", () => {
    const rows = ['bottom', 'top', '', 'middle'].map((expectedDivision, i) => row(i + 1, { answers: { expectedDivision } }));
    expect(sorted(rows, 'answer:expectedDivision', 1)).toEqual([2, 4, 1, 3]);
  });

  it("leave a question blank when the team wasn't asked it, and say so only for a skipped one", () => {
    const cell = (answers: ApplicationForReview['answers']) => column('answer:whyTop').cell(row(1, { answers }));
    expect(cell({ expectedDivision: 'middle', whyTop: 'old' })).toEqual({ kind: 'blank' });
    expect(cell({ expectedDivision: 'top' })).toMatchObject({ text: 'No answer' });
    expect(cell({ expectedDivision: 'top', whyTop: 'We won' })).toMatchObject({ text: 'We won', long: false });
  });

  it('say how many players the average is from, and show no note as nothing', () => {
    const cell = (application: Partial<ApplicationForReview>, key: string) => column(key).cell(row(1, application));
    expect(cell({ averagePreviousDivision: 5 / 3, returningPlayers: 3 }, 'average')).toMatchObject({ text: '1.7', sub: 'from 3 returning' });
    expect(cell({}, 'average')).toMatchObject({ text: 'No returning players' });
    expect(cell({ reviewNotes: ' ' }, 'note')).toEqual({ kind: 'blank' });
    expect(cell({ reviewNotes: 'x'.repeat(200) }, 'note')).toMatchObject({ long: true });
  });
});

describe('the comparison', () => {
  it('says "Not asked" only when another team in it was asked, and adds the columns in use', () => {
    const top = row(1, { answers: { expectedDivision: 'top', whyTop: 'We won' } });
    const middle = row(2, { answers: { expectedDivision: 'middle' } });
    const shown = [column('answer:whyTop'), column('roster')];
    const keys = (rows: SheetRow[]) => compareColumns(rows, shown, COLUMNS).map(({ key }) => key);
    expect(keys([top, middle])).toEqual([
      'status', 'average', 'returning', 'player1', 'player2', 'player3', 'conflicts', 'note', 'comments',
      'answer:expectedDivision', 'answer:whyTop',
    ]);
    expect(keys([middle, row(3, { answers: { expectedDivision: 'bottom' } })])).not.toContain('answer:whyTop');
    const details = ['signup', 'previousTeams', 'platforms', 'ranks', 'overstat'].map(column);
    const chosen = compareColumns([top, middle], details, COLUMNS).map(({ key }) => key);
    // The player rows have ranks and Overstat links already, but not these.
    expect(chosen).toEqual(expect.arrayContaining(['signup', 'previousTeams', 'platforms']));
    expect(chosen).not.toContain('ranks');
    expect(chosen).not.toContain('overstat');
    const cell = compareColumns([top, middle], shown, COLUMNS).at(-1)!.cell(middle);
    expect(cell).toMatchObject({ text: 'Not asked' });
  });
});

describe('what this device remembers', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('comes back, and falls back to the defaults for anything unreadable', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    const settings = { sheet: 'skill' as const, columns: { fit: ['status'], skill: null }, hideRejected: true };
    saveSettings(settings);
    expect(loadSettings()).toEqual(settings);
    localStorage.setItem('vesa-application-review', '{"sheet":"x","columns":{"fit":[1]}}');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    localStorage.setItem('vesa-application-review', 'nope');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("doesn't fail when the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
  });
});
