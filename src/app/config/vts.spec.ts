import { formatVtsDate, vtsEventStatus, type VtsEvent } from './vts';

describe('VTS config', () => {
  const event: VtsEvent = {
    name: 'Test Cup',
    date: new Date('2026-12-13T00:00:00-05:00'),
    prizePool: null,
    startTime: null,
  };

  it('is upcoming before the event day', () => {
    expect(vtsEventStatus(event, new Date('2026-12-12T23:59:00-05:00'))).toBe('upcoming');
  });

  it('is today for the whole event day (Eastern)', () => {
    expect(vtsEventStatus(event, new Date('2026-12-13T00:00:00-05:00'))).toBe('today');
    expect(vtsEventStatus(event, new Date('2026-12-13T23:59:00-05:00'))).toBe('today');
  });

  it('is complete from the next day', () => {
    expect(vtsEventStatus(event, new Date('2026-12-14T00:00:00-05:00'))).toBe('complete');
  });

  it('formats the date in Eastern time', () => {
    expect(formatVtsDate(event.date)).toBe('SUN · DEC 13');
  });
});
