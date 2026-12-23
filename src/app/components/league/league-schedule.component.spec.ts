import { TestBed } from '@angular/core/testing';
import { ScheduleEntry } from '../../config/season';
import { LeagueScheduleComponent } from './league-schedule.component';

const week = (label: string, day: string): ScheduleEntry => ({
  label,
  type: 'regular',
  slots: [{ date: new Date(`${day}T20:00:00-05:00`) }],
});

describe('LeagueScheduleComponent', () => {
  it('keeps the same row expanded when rows are added above it', () => {
    const weeks = [week('Week 1', '2027-01-18'), week('Week 2', '2027-01-25')];
    const fixture = TestBed.createComponent(LeagueScheduleComponent);
    const expanded = () =>
      [...fixture.nativeElement.querySelectorAll('.is-expanded .week-label')].map((el: Element) => el.textContent);

    fixture.componentRef.setInput('dates', weeks);
    fixture.detectChanges();
    fixture.nativeElement.querySelectorAll('.week-header')[0].click();
    fixture.detectChanges();
    expect(expanded()).toEqual(['Week 1']);

    const signups: ScheduleEntry = { label: 'Signups Open', type: 'signup', date: new Date('2026-12-13T00:00:00-05:00') };
    fixture.componentRef.setInput('dates', [signups, ...weeks]);
    fixture.detectChanges();
    expect(expanded()).toEqual(['Week 1']);
  });
});
