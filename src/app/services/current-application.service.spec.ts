import type { OwnLeagueApplication } from '@vesa-gg/core/web';
import { hasApplicationForOpenSignup } from './current-application.service';
import type { OpenSignup } from './league-application.service';

const signup = (formId: string | null): OpenSignup =>
  ({ seasonId: 's16', signupEndDate: '2027-01-10T00:00:00Z', form: formId ? { id: formId } : null }) as OpenSignup;

const applied = (formId: string): OwnLeagueApplication =>
  ({ application: { formId }, form: { id: formId } }) as OwnLeagueApplication;

describe('hasApplicationForOpenSignup', () => {
  it('is true when one of the applications answered the open form', () => {
    expect(hasApplicationForOpenSignup(signup('s16-form'), [applied('s15-form'), applied('s16-form')])).toBe(true);
  });

  it('ignores applications to other seasons', () => {
    expect(hasApplicationForOpenSignup(signup('s16-form'), [applied('s15-form')])).toBe(false);
  });

  it('is false with no applications', () => {
    expect(hasApplicationForOpenSignup(signup('s16-form'), [])).toBe(false);
  });

  it('is false when no season is open, or the open one has no form', () => {
    expect(hasApplicationForOpenSignup(null, [applied('s16-form')])).toBe(false);
    expect(hasApplicationForOpenSignup(signup(null), [applied('s16-form')])).toBe(false);
  });
});
