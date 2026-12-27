import type { SignupSnapshot } from '@vesa-gg/core/web';
import type { AdminSignupRequest } from '../../services/league-signup-edit.service';
import type { SeasonRecord } from '../../admin/season-form';
import { newestFirst, requestRows } from './admin-signup-requests.component';

const players = [1, 2, 3].map(n => ({
  discordId: `${n}`,
  name: `p${n}`,
  rank: 'Gold',
  platform: 'pc',
  previousSeasonDivision: 'None',
  previousSeasonTeamName: null,
  overstatId: null,
})) as SignupSnapshot['players'];

const snapshot = (teamName: string, goals: string): SignupSnapshot => ({
  teamName,
  teamNoDays: '',
  teamCompKnowledge: '',
  additionalComments: '',
  players,
  answers: { goals },
});

const request = (current: SignupSnapshot | null): AdminSignupRequest => ({
  id: 'r1',
  teamId: 't1',
  teamName: 'Old',
  requestedBy: { discordId: '1', name: 'p1' },
  requestedAt: '2026-08-06T00:00:00.000Z',
  status: 'pending',
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  stale: false,
  changedFields: ['teamName', 'answers.goals'],
  previous: snapshot('Old', 'win'),
  proposed: snapshot('New', 'win more'),
  current,
  questionLabels: { goals: 'Main goals' },
  newPlayersNotInLeagueDiscord: [],
  reviewStatus: 'pending',
  playersOnOtherTeams: [],
});

describe('requestRows', () => {
  it('shows each changed field before, as requested, and now', () => {
    expect(requestRows(request(snapshot('Old', 'win')))).toEqual([
      { field: 'teamName', label: 'Team name', before: 'Old', requested: 'New', now: 'Old', changedSince: false },
      { field: 'answers.goals', label: 'Main goals', before: 'win', requested: 'win more', now: 'win', changedSince: false },
    ]);
  });

  it("doesn't mark a player who only renamed since", () => {
    const renamed: SignupSnapshot = {
      ...snapshot('Old', 'win'),
      players: players.map((p, i) => (i === 1 ? { ...p, name: 'renamed' } : p)) as SignupSnapshot['players'],
    };
    const moved = { ...request(renamed), changedFields: ['player2'] };
    expect(requestRows(moved)[0].changedSince).toBe(false);
    const swapped: SignupSnapshot = {
      ...renamed,
      players: players.map((p, i) => (i === 1 ? { ...p, discordId: '9' } : p)) as SignupSnapshot['players'],
    };
    expect(requestRows({ ...request(swapped), changedFields: ['player2'] })[0].changedSince).toBe(true);
  });

  it("doesn't depend on the order of a player's fields", () => {
    // "Before" comes back from a jsonb column with its keys reordered.
    const reordered = players.map(p => ({
      overstatId: p.overstatId,
      previousSeasonTeamName: p.previousSeasonTeamName,
      previousSeasonDivision: p.previousSeasonDivision,
      platform: p.platform,
      rank: p.rank,
      name: p.name,
      discordId: p.discordId,
    })) as SignupSnapshot['players'];
    const stored = { ...request(snapshot('Old', 'win')), previous: { ...snapshot('Old', 'win'), players: reordered } };
    expect(requestRows({ ...stored, changedFields: ['player2'] })[0].changedSince).toBe(false);
  });

  it('marks fields that changed since the request was made', () => {
    const rows = requestRows(request(snapshot('Other', 'win')));
    expect(rows.map(row => row.changedSince)).toEqual([true, false]);
  });

  it('has nothing to compare when the team is gone', () => {
    expect(requestRows(request(null)).every(row => row.now === null && !row.changedSince)).toBe(true);
  });
});

describe('newestFirst', () => {
  it('orders seasons by start date, newest first', () => {
    const seasons = [{ id: 'a', startDate: '2026-04-13' }, { id: 'b', startDate: '2026-08-10' }] as SeasonRecord[];
    expect(newestFirst(seasons).map(s => s.id)).toEqual(['b', 'a']);
  });
});
