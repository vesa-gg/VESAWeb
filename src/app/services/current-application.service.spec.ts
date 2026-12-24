import type { OwnLeagueApplication } from '@vesa-gg/core/web';
import { hasApplicationForSeason } from './current-application.service';
import type { LeagueSeasonDates } from './league-season.service';

const season = (applicationFormId: string | null): LeagueSeasonDates => ({
  name: 'Season 16',
  signupStartDate: '2026-12-13T05:00:00Z',
  signupPrioEndDate: '2026-12-29T05:00:00Z',
  // Closed long ago: the link doesn't depend on signups still being open.
  signupEndDate: '2020-01-01T00:00:00Z',
  startDate: '2027-01-04T05:00:00Z',
  applicationFormId,
});

const applied = (formId: string): OwnLeagueApplication =>
  ({ application: { formId }, form: { id: formId } }) as OwnLeagueApplication;

describe('hasApplicationForSeason', () => {
  it("is true when one of the applications answered the season's form, even after signups close", () => {
    expect(hasApplicationForSeason(season('s16-form'), [applied('s15-form'), applied('s16-form')])).toBe(true);
  });

  it('ignores applications to other seasons', () => {
    expect(hasApplicationForSeason(season('s16-form'), [applied('s15-form')])).toBe(false);
  });

  it('is false with no applications', () => {
    expect(hasApplicationForSeason(season('s16-form'), [])).toBe(false);
  });

  it('is false when there is no season, or it has no form', () => {
    expect(hasApplicationForSeason(null, [applied('s16-form')])).toBe(false);
    expect(hasApplicationForSeason(season(null), [applied('s16-form')])).toBe(false);
  });
});
