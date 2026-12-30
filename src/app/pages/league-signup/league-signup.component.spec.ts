import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../auth/auth.service';
import { CurrentApplicationService } from '../../services/current-application.service';
import { LeagueApplicationService } from '../../services/league-application.service';
import { LeagueSeasonService } from '../../services/league-season.service';
import { LeagueSignupEditService, TeamSignup } from '../../services/league-signup-edit.service';
import { LeagueSignupService } from '../../services/league-signup.service';
import { NhostService } from '../../services/nhost.service';
import { LeagueSignupComponent } from './league-signup.component';

const PRIO_END = '2026-12-29T05:00:00Z';
const START = '2027-01-05T05:00:00Z';
const pendingRequest = { id: 'request', requestedBy: { discordId: '1', name: 'Ace' }, requestedAt: '2026-12-30T05:00:00Z' };

/** The edit page's notice at the top, once it's `now`, for a team as core answers it then. */
async function noticeAt(now: string, changes: Partial<TeamSignup>, openedAt = now) {
  vi.setSystemTime(new Date(openedAt));
  const signup = { teamName: 'Hawks', compExperience: '', daysUnableToPlay: '', additionalComments: '', players: [], answers: {} };
  const team = {
    teamId: 'hawks',
    signupPrioEndDate: PRIO_END,
    startDate: START,
    signup,
    application: null,
    closedReason: null,
    editResetsReview: false,
    pendingRequest: null,
    pastRequests: [],
    notInLeagueDiscord: [],
    playersOnOtherTeams: [],
    ...changes,
  } as unknown as TeamSignup;
  if (team.pendingRequest) team.pendingRequest = { ...team.pendingRequest, proposed: signup } as TeamSignup['pendingRequest'];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ teamId: 'hawks' }) } } },
      { provide: AuthService, useValue: { ready: Promise.resolve(), userId: signal('user'), signedIn: signal(true), session: signal({ displayName: 'Player' }) } },
      { provide: LeagueSignupEditService, useValue: { getTeam: () => of(team) } },
      { provide: LeagueSeasonService, useValue: { scheduled: signal(null) } },
      ...[NhostService, LeagueSignupService, LeagueApplicationService, CurrentApplicationService].map((provide) => ({ provide, useValue: {} })),
    ],
  });
  const fixture = TestBed.createComponent(LeagueSignupComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  vi.setSystemTime(new Date(now));
  fixture.changeDetectorRef.markForCheck();
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('.edit-notice')?.textContent?.replace(/\s+/g, ' ') ?? '';
}

describe('LeagueSignupComponent, changing a signup', () => {
  // Only the clock: rendering still needs real timers.
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('saves straight away before the priority deadline', async () => {
    const notice = await noticeAt('2026-12-28T05:00:00Z', { editMode: 'edit' });
    expect(notice).toContain('Changes are saved straight away until the priority deadline');
    expect(notice).not.toContain('has passed');
  });

  it("says the priority deadline has passed until the season starts, not that anything has started", async () => {
    const notice = await noticeAt('2026-12-30T05:00:00Z', { editMode: 'request' });
    expect(notice).toContain('The priority deadline has passed, so a change goes to League admins as a request.');
    expect(notice).toContain('stays as it is until an admin approves it');
    expect(notice).not.toContain('started');
  });

  it('says the season has started when an open request can still be changed', async () => {
    const notice = await noticeAt('2027-01-06T05:00:00Z', { editMode: 'request', pendingRequest: pendingRequest as TeamSignup['pendingRequest'] });
    expect(notice).toContain('The season has started, but you can still update or withdraw your open request.');
    expect(notice).toContain('Changing it again replaces your open request.');
    expect(notice).not.toContain('priority deadline');
  });

  it('says changes are closed when the season starts with the page open, and there is no request', async () => {
    const notice = await noticeAt('2027-01-06T05:00:00Z', { editMode: 'request' }, '2027-01-04T05:00:00Z');
    expect(notice).toContain('The season has started, so changes to this signup are closed.');
    expect(notice).not.toContain('your open request');
    expect(notice).not.toContain('until an admin approves it');
  });
});
