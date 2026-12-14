import { isSamePlayer } from './league.service';

describe('isSamePlayer', () => {
  it('matches by Overstat ID across in-game renames', () => {
    expect(isSamePlayer({ playerId: 6004, name: 'Prayers MnK' }, { overstatId: '6004', name: 'Prayers' })).toBe(true);
  });

  it('does not match a different ID that shares the name', () => {
    expect(isSamePlayer({ playerId: 7, name: 'Prayers' }, { overstatId: '6004', name: 'Prayers' })).toBe(false);
  });

  it('falls back to the name when the row has no ID', () => {
    expect(isSamePlayer({ name: 'PRAYERS' }, { overstatId: '6004', name: 'Prayers' })).toBe(true);
  });

  it('falls back to the name when the player has no Overstat ID', () => {
    expect(isSamePlayer({ playerId: 6004, playerName: 'prayers' }, { overstatId: null, name: 'Prayers' })).toBe(true);
    expect(isSamePlayer({ playerId: 6004, name: 'Prayers' }, { overstatId: null, name: '' })).toBe(false);
  });
});
