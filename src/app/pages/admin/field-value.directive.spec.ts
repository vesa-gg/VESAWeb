import { TestBed } from '@angular/core/testing';
import { usualSchedule, type MatchDayForm } from '../../admin/season-schedule';
import { SeasonScheduleEditorComponent } from './season-schedule-editor.component';

describe('FieldValueDirective', () => {
  /** The first placement's date box, and every value written to it by the page. */
  function placement() {
    const fixture = TestBed.createComponent(SeasonScheduleEditorComponent);
    const set = (days: MatchDayForm[]) => {
      fixture.componentRef.setInput('days', days);
      fixture.detectChanges();
    };
    set(usualSchedule('2027-01-04'));
    fixture.componentInstance.daysChange.subscribe(set);
    const box = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    // Stands in for the browser's date box, which reads as '' while half-filled.
    const written: string[] = [];
    let value = box.value;
    Object.defineProperty(box, 'value', { get: () => value, set: (next: string) => written.push((value = next)) });
    const type = (next: string) => {
      value = next;
      box.dispatchEvent(new Event('input'));
    };
    return { fixture, box, written, type };
  }

  it("doesn't write over a half-filled date, and keeps it incomplete", () => {
    const { fixture, written, type } = placement();
    type('');
    expect(fixture.componentInstance.days()[0].times.Division1).toBe('');
    expect(written).toEqual([]);
    type('2027-01-04T19:00');
    expect(fixture.componentInstance.days()[0].times.Division8).toBe('2027-01-04T19:00');
    expect(written).toEqual([]);
  });

  it('shows a value changed from elsewhere', () => {
    const { fixture, box } = placement();
    fixture.componentInstance.shift(0, 7);
    expect(box.value).toBe('2027-01-11T20:00');
  });
});
