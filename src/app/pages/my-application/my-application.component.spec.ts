import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { OwnLeagueApplication } from '@vesa-gg/core/web';
import { of } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { LeagueApplicationService } from '../../services/league-application.service';
import { LeagueSeasonService } from '../../services/league-season.service';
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

/** The page's text, for a player with these applications. */
async function render(showSignupLinks: boolean, applications: OwnLeagueApplication[]) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: AuthService,
        useValue: { ready: Promise.resolve(), userId: signal('user'), signedIn: signal(true), session: signal({ displayName: 'Player' }) },
      },
      { provide: LeagueApplicationService, useValue: { mine: () => of(applications) } },
      { provide: LeagueSeasonService, useValue: { showSignupLinks: signal(showSignupLinks) } },
    ],
  });
  const fixture = TestBed.createComponent(MyApplicationComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.changeDetectorRef.markForCheck();
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

describe('MyApplicationComponent', () => {
  const applications = [application('early', '2100-01-01T05:00:00Z'), application('late', '2020-01-01T05:00:00Z')];

  it('offers edits and change requests', async () => {
    const text = await render(true, applications);
    expect(text).toContain('Edit Application');
    expect(text).toContain('Request a Change');
  });

  it('still shows applications, but no way to change them, where signups are disabled', async () => {
    const text = await render(false, applications);
    expect(text).toContain('early');
    expect(text).toContain('late');
    expect(text).toContain("applications can't be changed here");
    expect(text).not.toContain('Edit Application');
    expect(text).not.toContain('Request a Change');
  });

  it('only links to the signup page where signups are on', async () => {
    expect(await render(true, [])).toContain('League Signup');
    TestBed.resetTestingModule();
    expect(await render(false, [])).not.toContain('League Signup');
  });
});
