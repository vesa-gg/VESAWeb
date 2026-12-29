import { TestBed } from '@angular/core/testing';
import { usualSchedule, validateSchedule } from '../../admin/season-schedule';
import { SeasonScheduleEditorComponent } from './season-schedule-editor.component';

describe('SeasonScheduleEditorComponent', () => {
  it('still shows the match days when a year is mistyped, and the schedule is refused', () => {
    const days = usualSchedule('2026-01-05');
    const week = days.findIndex((day) => day.type === 'regular');
    days[week].times.Division3 = '20266-01-19T20:00';

    const fixture = TestBed.createComponent(SeasonScheduleEditorComponent);
    fixture.componentRef.setInput('days', days);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Check the dates');
    expect(text).toContain('Jan 26');

    expect(validateSchedule(days)).toEqual(['Week 1 needs a start time for Division 3.']);
  });

  it('checks every division, not just the first and last night', () => {
    const [day] = usualSchedule('2026-01-05').filter(({ type }) => type === 'regular');
    day.times.Division1 = '2027-01-22T20:00';
    day.times.Division2 = '20266-01-21T20:00';
    expect(TestBed.createComponent(SeasonScheduleEditorComponent).componentInstance.summary(day)).toBe('Check the dates');
  });
});
