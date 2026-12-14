import { filterTeams, matchingPlayers, sortTeams, SignedUpTeam } from './league-teams-filter';

const teams: SignedUpTeam[] = [
  { teamName: 'scooby Gang', players: ['#LetBozohSub', 'Meadzy', 'Koryu'] },
  { teamName: 'Älpha Squad', players: ['Zboy5z5', 'mysteryz'] },
  { teamName: 'Team 10', players: ['b'] },
  { teamName: 'Team 2', players: ['Killua'] },
  { teamName: 'MRM Strike', players: ['awfulyoguys'] },
];

describe('sortTeams', () => {
  it('orders alphabetically, ignoring case and accents, with numbers in numeric order', () => {
    expect(sortTeams(teams).map((t) => t.teamName)).toEqual([
      'Älpha Squad',
      'MRM Strike',
      'scooby Gang',
      'Team 2',
      'Team 10',
    ]);
  });

  it('does not change the input array', () => {
    const copy = [...teams];
    sortTeams(teams);
    expect(teams).toEqual(copy);
  });
});

describe('filterTeams', () => {
  it('keeps every team for an empty or blank query', () => {
    expect(filterTeams(teams, '')).toHaveLength(teams.length);
    expect(filterTeams(teams, '   ')).toHaveLength(teams.length);
  });

  it('matches team names and player names, case- and accent-insensitively', () => {
    expect(filterTeams(teams, 'SCOOBY').map((t) => t.teamName)).toEqual(['scooby Gang']);
    expect(filterTeams(teams, 'meadz').map((t) => t.teamName)).toEqual(['scooby Gang']);
    expect(filterTeams(teams, 'alpha').map((t) => t.teamName)).toEqual(['Älpha Squad']);
  });

  it('needs every word to match somewhere in the team', () => {
    expect(filterTeams(teams, 'scooby koryu').map((t) => t.teamName)).toEqual(['scooby Gang']);
    expect(filterTeams(teams, 'scooby killua')).toEqual([]);
  });
});

describe('matchingPlayers', () => {
  it('returns the players whose names match', () => {
    expect([...matchingPlayers(teams[0], 'bozoh')]).toEqual(['#LetBozohSub']);
    expect(matchingPlayers(teams[0], '').size).toBe(0);
  });
});
