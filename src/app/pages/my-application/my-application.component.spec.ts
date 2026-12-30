import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { OwnLeagueApplication } from '@vesa-gg/core/web';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { AuthService } from '../../auth/auth.service';
import { LeagueApplicationService } from '../../services/league-application.service';
import { LeagueSeasonService } from '../../services/league-season.service';
import { LeagueSignupEditService, TeamSignup } from '../../services/league-signup-edit.service';
import { MyApplicationComponent } from './my-application.component';

const application = (teamId: string, signupPrioEndDate: string): OwnLeagueApplication =>
  ({
    application: {
      teamId,
      teamName: teamId,
      submittedAt: '2026-12-14T05:00:00Z',
      signupPrioEndDate,
      reviewStatus: 'pending',
      answers: {},
    },
    form: { id: 'form', questions: [] },
  }) as unknown as OwnLeagueApplication;

const team = (changes: Partial<TeamSignup>): TeamSignup =>
  ({ editMode: 'request', closedReason: null, pendingRequest: null, pastRequests: [], startDate: '2100-01-01T05:00:00Z', ...changes }) as TeamSignup;

const getTeam = vi.fn<(teamId: string) => Observable<TeamSignup>>();

/** The page, for a player with these applications. */
async function open(showSignupLinks: boolean, applications: OwnLeagueApplication[], late = of(team({}))) {
  getTeam.mockReset().mockReturnValue(late);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: AuthService,
        useValue: { ready: Promise.resolve(), userId: signal('user'), signedIn: signal(true), session: signal({ displayName: 'Player' }) },
      },
      { provide: LeagueApplicationService, useValue: { mine: () => of(applications) } },
      { provide: LeagueSignupEditService, useValue: { getTeam } },
      { provide: LeagueSeasonService, useValue: { showSignupLinks: signal(showSignupLinks) } },
    ],
  });
  const fixture = TestBed.createComponent(MyApplicationComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.changeDetectorRef.markForCheck();
  fixture.detectChanges();
  return fixture;
}

const textOf = (fixture: Awaited<ReturnType<typeof open>>) => (fixture.nativeElement as HTMLElement).textContent ?? '';

const render = async (...args: Parameters<typeof open>) => textOf(await open(...args));

describe('MyApplicationComponent', () => {
  const applications = [application('early', '2100-01-01T05:00:00Z'), application('late', '2020-01-01T05:00:00Z')];

  it('offers edits and change requests', async () => {
    const text = await render(true, applications);
    expect(text).toContain('Edit Application');
    expect(text).toContain('Request a Change');
    expect(text).toContain('The priority deadline has passed, so changes go to League admins as a request.');
    // Only the team past its deadline needs the check.
    expect(getTeam.mock.calls).toEqual([['late']]);
  });

  describe('past the priority deadline', () => {
    const late = [application('late', '2020-01-01T05:00:00Z')];
    const startDate = '2020-01-05T05:00:00Z';

    it('gives the reason, and no button, once changes are closed', async () => {
      const text = await render(true, late, of(team({ editMode: 'closed', closedReason: 'The season has started.', startDate })));
      expect(text).toContain('The season has started.');
      expect(text).not.toContain('Request a Change');
      expect(text).not.toContain('View Your Request');
      expect(text).not.toContain('View Past Requests');
    });

    it('still links to past requests once changes are closed', async () => {
      const pastRequests = [{ id: 'request', status: 'denied' }] as TeamSignup['pastRequests'];
      const text = await render(true, late, of(team({ editMode: 'closed', closedReason: 'The season has started.', startDate, pastRequests })));
      expect(text).toContain('View Past Requests');
      expect(text).not.toContain('Request a Change');
    });

    it('links to an open request after the season starts', async () => {
      const pendingRequest = { id: 'request' } as TeamSignup['pendingRequest'];
      const text = await render(true, late, of(team({ pendingRequest, startDate })));
      expect(text).toContain('View Your Request');
      expect(text).toContain('The season has started, but you can still update or withdraw your open change request.');
      expect(text).not.toContain('Request a Change');
      expect(text).not.toContain('priority deadline has passed');
    });

    it('offers nothing until it knows', async () => {
      const text = await render(true, late, NEVER);
      expect(text).toContain('Checking whether changes are open');
      expect(text).not.toContain('Request a Change');
    });

    describe('with the page left open', () => {
      afterEach(() => vi.useRealTimers());

      it('switches from editing to a request when the deadline passes', async () => {
        // Only the clock: rendering still needs real timers.
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T04:55:00Z') });
        const fixture = await open(true, [application('team', '2026-12-29T05:00:00Z')]);
        expect(textOf(fixture)).toContain('Edit Application');
        expect(textOf(fixture)).not.toContain('priority deadline has passed');

        vi.setSystemTime(new Date('2026-12-29T05:05:00Z'));
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        expect(textOf(fixture)).toContain('Request a Change');
        expect(textOf(fixture)).not.toContain('Edit Application');
        expect(textOf(fixture)).not.toContain('Checking whether changes are open');
      });
    });

    it('says changes are closed when the season starts with the page open, and there is no request', async () => {
      const text = await render(true, late, of(team({ editMode: 'request', startDate })));
      expect(text).toContain('The season has started, so changes to this signup are closed.');
      expect(text).not.toContain('Request a Change');
      expect(text).not.toContain('View Your Request');
    });

    it('still offers a request if the check fails', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await render(true, late, throwError(() => new Error('down')))).toContain('Request a Change');
    });
  });

  it('still shows applications, but no way to change them, where signups are disabled', async () => {
    const text = await render(false, applications);
    expect(text).toContain('early');
    expect(text).toContain('late');
    expect(text).toContain("applications can't be changed here");
    expect(text).not.toContain('Edit Application');
    expect(text).not.toContain('Request a Change');
    expect(getTeam).not.toHaveBeenCalled();
  });

  it('only links to the signup page where signups are on', async () => {
    expect(await render(true, [])).toContain('League Signup');
    TestBed.resetTestingModule();
    expect(await render(false, [])).not.toContain('League Signup');
  });
});
