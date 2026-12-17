import type { SignupSnapshot } from '@vesa-gg/core/web';
import { fieldLabel, fieldValue, playerSummary, wireSnapshot } from './league-signup-edit.service';
import { isEditable } from './league-application.service';
import type { LeagueApplicationView } from './league-application.service';

const player = (discordId: string, extra: Partial<SignupSnapshot['players'][number]> = {}) => ({
  discordId,
  name: `name-${discordId}`,
  rank: 'LowDiamond',
  platform: 'pc',
  previousSeasonDivision: 'Division3',
  previousSeasonTeamName: 'Night Owls',
  overstatId: '123',
  ...extra,
});

const SNAPSHOT: SignupSnapshot = {
  teamName: 'Night Owls',
  teamNoDays: 'Open schedule',
  teamCompKnowledge: '2 yrs',
  additionalComments: '',
  players: [player('1'), player('2', { previousSeasonDivision: 'None', previousSeasonTeamName: null, overstatId: null }), player('3')],
  answers: { goals: 'win', days: ['mon', 'tue'] },
};

describe('fieldLabel', () => {
  it('names team fields, players and questions', () => {
    expect(fieldLabel('teamName')).toBe('Team name');
    expect(fieldLabel('player2')).toBe('Player 2');
    expect(fieldLabel('answers.goals', { goals: 'Main goals' })).toBe('Main goals');
    expect(fieldLabel('answers.gone')).toBe('gone');
  });
});

describe('fieldValue', () => {
  it('reads team fields, answers and players as text', () => {
    expect(fieldValue(SNAPSHOT, 'teamName')).toBe('Night Owls');
    expect(fieldValue(SNAPSHOT, 'answers.days')).toBe('mon, tue');
    expect(fieldValue(SNAPSHOT, 'answers.missing')).toBeNull();
    expect(fieldValue(SNAPSHOT, 'player1')).toBe('name-1 · Low Diamond · PC · Division 3 — Ascendant, Night Owls · Overstat 123');
    expect(fieldValue(null, 'teamName')).toBeNull();
  });

  it('says when a player is new to VESA or has no Overstat', () => {
    expect(playerSummary(SNAPSHOT.players[1])).toBe('name-2 · Low Diamond · PC · New to VESA · No Overstat');
  });
});

describe('wireSnapshot', () => {
  it('turns the signup page shape into the snapshot shape', () => {
    const snapshot = wireSnapshot({
      teamName: 'A',
      compExperience: 'exp',
      daysUnableToPlay: 'Wed',
      additionalComments: 'hi',
      players: [
        {
          discordId: '1',
          name: 'one',
          rank: 'Gold',
          vesaDivision: 'None',
          previousTeamName: '',
          overstatLink: 'https://overstat.gg/player/42/overview',
          platform: 'xbox',
        },
      ],
      answers: { goals: 'win' },
    });
    expect(snapshot.teamNoDays).toBe('Wed');
    expect(snapshot.teamCompKnowledge).toBe('exp');
    expect(snapshot.players[0]).toEqual({
      discordId: '1',
      name: 'one',
      rank: 'Gold',
      platform: 'xbox',
      previousSeasonDivision: 'None',
      previousSeasonTeamName: null,
      overstatId: '42',
    });
  });
});

describe('isEditable', () => {
  const view = (reviewStatus: string) =>
    ({ reviewStatus, signupPrioEndDate: '2026-08-05T04:00:00.000Z', signupEndDate: '2026-08-06T04:00:00.000Z' }) as unknown as LeagueApplicationView;

  it('allows changes until the priority deadline, reviewed or not', () => {
    expect(isEditable(view('pending'), new Date('2026-08-05T04:00:00.000Z'))).toBe(true);
    expect(isEditable(view('accepted'), new Date('2026-08-01T00:00:00.000Z'))).toBe(true);
  });

  it('sends changes to admins after it', () => {
    expect(isEditable(view('pending'), new Date('2026-08-05T04:00:01.000Z'))).toBe(false);
  });
});
