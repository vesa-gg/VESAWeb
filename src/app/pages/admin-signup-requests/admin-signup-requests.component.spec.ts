import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { SignupSnapshot } from '@vesa-gg/core/web';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import { AuthService } from '../../auth/auth.service';
import { LeagueSignupEditService, type AdminSignupRequest } from '../../services/league-signup-edit.service';
import type { SeasonRecord } from '../../admin/season-form';
import { AdminSignupRequestsComponent, newestFirst, requestRows } from './admin-signup-requests.component';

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

describe('the changes table', () => {
  const withPlayer = (changes: Partial<SignupSnapshot['players'][number]>): SignupSnapshot => ({
    ...snapshot('Old', 'win'),
    players: [{ ...players[0], ...changes }, players[1], players[2]],
  });

  /** The cells of player 1's row, or the row of another field. */
  async function cells(changes: Partial<AdminSignupRequest>) {
    const shown = { ...request(snapshot('Old', 'win')), stale: true, changedFields: ['player1'], ...changes };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ready: Promise.resolve(), signedIn: () => true } },
        { provide: LeagueSeasonApiService, useValue: { listSeasons: async () => ({ source: 'live', seasons: [{ id: 's', name: 'S15', startDate: '2027-01-10' }] }) } },
        { provide: LeagueSignupEditService, useValue: { listRequests: () => of([shown]) } },
      ],
    });
    const fixture = TestBed.createComponent(AdminSignupRequestsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('.diff td')];
  }

  it('links to the Overstat of the old, the new and the current player', async () => {
    const [before, requested, now] = await cells({
      previous: withPlayer({ name: 'Ace', overstatId: '7' }),
      proposed: withPlayer({ name: 'Bo', discordId: '9', overstatId: '8' }),
      current: withPlayer({ name: 'Cy', discordId: '10', overstatId: '9' }),
    });
    expect(before.textContent).toBe('Ace · Gold · PC · New to VESA · Overstat 7');
    for (const [cell, name, id] of [[before, 'Ace', 7], [requested, 'Bo', 8], [now, 'Cy', 9]] as const) {
      const link = cell.querySelector('a')!;
      expect(link.textContent).toBe(`Overstat ${id}`);
      expect(link.getAttribute('href')).toBe(`https://overstat.gg/player/${id}/overview`);
      expect(link.getAttribute('aria-label')).toBe(`${name} on Overstat ${id}`);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }
  });

  it('shows the difference when only the Overstat ID changed', async () => {
    const [before, requested] = await cells({ previous: withPlayer({ overstatId: '111' }), proposed: withPlayer({ overstatId: '222' }) });
    expect(before.textContent).toBe('p1 · Gold · PC · New to VESA · Overstat 111');
    expect(requested.textContent).toBe('p1 · Gold · PC · New to VESA · Overstat 222');
  });

  it('shows no Overstat, or one that is not an ID, as text', async () => {
    const [before, requested] = await cells({
      previous: withPlayer({}),
      proposed: withPlayer({ overstatId: 'https://evil.example/1' }),
    });
    expect(before.textContent).toBe('p1 · Gold · PC · New to VESA · No Overstat');
    expect(requested.textContent).toBe('p1 · Gold · PC · New to VESA · Overstat https://evil.example/1');
    expect(before.querySelector('a') ?? requested.querySelector('a')).toBeNull();
  });

  it('shows other fields as text, and a dash for a missing one', async () => {
    const [before, requested] = await cells({ changedFields: ['answers.goals'], previous: { ...snapshot('Old', ''), answers: {} } });
    expect(before.textContent).toBe('—');
    expect(requested.textContent).toBe('win more');
  });
});

describe('newestFirst', () => {
  it('orders seasons by start date, newest first', () => {
    const seasons = [{ id: 'a', startDate: '2026-04-13' }, { id: 'b', startDate: '2026-08-10' }] as SeasonRecord[];
    expect(newestFirst(seasons).map(s => s.id)).toEqual(['b', 'a']);
  });
});
