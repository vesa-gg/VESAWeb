import { ChangeDetectionStrategy, Component, NgZone, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidewaysScrollComponent, edgeSpeed } from './sideways-scroll.component';

@Component({
  imports: [SidewaysScrollComponent],
  template: `
    <input /><select></select><div role="slider" tabindex="0"></div><button></button>
    <div class="wide" style="overflow-x: auto"><p tabindex="0"></p></div>
    <app-sideways-scroll>@for (n of items(); track n) {<section></section>}</app-sideways-scroll>
    @if (modal()) {<dialog open></dialog>}
  `,
})
class HostComponent {
  readonly items = signal([0, 1, 2, 3, 4]);
  readonly modal = signal(false);
}

/** Redraws only when something in it says it changed, like the board. */
@Component({
  imports: [SidewaysScrollComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ drawn() }}<app-sideways-scroll [dragging]="dragging()" />`,
})
class QuietHostComponent {
  readonly dragging = signal(false);
  count = 0;
  drawn(): number {
    return ++this.count;
  }
}

/** Five 260px items, 274px apart, in a 600px view. */
describe('SidewaysScrollComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let view: HTMLElement;
  const query = (selector: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;
  const press = (key: string, target: EventTarget = document.body, more: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event.defaultPrevented;
  };
  const size = (shown: number) => {
    Object.defineProperties(view, { clientWidth: { value: shown, configurable: true }, scrollWidth: { value: 1356, configurable: true } });
    view.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    view = query('.view');
    [...query('.row').children].forEach((item, i) => Object.defineProperty(item, 'offsetLeft', { value: 20 + i * 274 }));
    view.scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      view.scrollLeft = left!;
      view.dispatchEvent(new Event('scroll'));
    }) as unknown as typeof view.scrollTo;
    size(600);
  });
  afterEach(() => fixture.destroy());

  it('moves one item at a time and greys a button out at its end', () => {
    const previous = query('[aria-label="Previous lobby"]');
    const next = query('[aria-label="Next lobby"]');
    expect(previous.getAttribute('aria-disabled')).toBe('true');
    next.click();
    expect(view.scrollLeft).toBe(274);
    next.click();
    next.click();
    fixture.detectChanges();
    // The last stop is the end, not the fourth item's start.
    expect(view.scrollLeft).toBe(756);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    previous.click();
    expect(view.scrollLeft).toBe(548);
  });

  it('follows the arrow keys, except where they already do something', () => {
    expect(press('ArrowRight')).toBe(true);
    expect(view.scrollLeft).toBe(274);
    expect(press('ArrowLeft')).toBe(true);
    expect(view.scrollLeft).toBe(0);
    expect(press('ArrowRight', query('input'))).toBe(false);
    expect(press('ArrowRight', query('select'))).toBe(false);
    expect(press('ArrowRight', document.body, { altKey: true })).toBe(false);
    expect(press('ArrowRight', query('[role=slider]'))).toBe(false);
    Object.defineProperty(query('.wide'), 'scrollWidth', { value: 900 });
    expect(press('ArrowRight', query('.wide p'))).toBe(false);
    // A button has no use for them, and the lobbies' own cards scroll the lobbies.
    expect(press('ArrowRight', query('button'))).toBe(true);
    expect(press('ArrowLeft', query('section'))).toBe(true);
    fixture.componentInstance.modal.set(true);
    fixture.detectChanges();
    expect(press('ArrowRight')).toBe(false);
    expect(view.scrollLeft).toBe(0);
  });

  it('shows nothing, and leaves the keys alone, when everything fits', () => {
    size(1356);
    expect(query('.bar')).toBeNull();
    expect(press('ArrowRight')).toBe(false);
  });

  it("doesn't redraw the page it's on for scrolling, keys or a drag", async () => {
    const quiet = TestBed.createComponent(QuietHostComponent);
    document.body.append(quiet.nativeElement);
    quiet.detectChanges();
    await quiet.whenStable();
    const frames: boolean[] = [];
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => frames.push(NgZone.isInAngularZone()));
    quiet.componentInstance.dragging.set(true);
    quiet.detectChanges();
    expect(frames.length).toBeGreaterThan(0);
    expect(frames).not.toContain(true);
    frame.mockRestore();

    const before = quiet.componentInstance.count;
    (quiet.nativeElement as HTMLElement).querySelector('.view')!.dispatchEvent(new Event('scroll'));
    press('a');
    quiet.detectChanges();
    expect(quiet.componentInstance.count).toBe(before);
    quiet.destroy();
  });

  it('scrolls faster the nearer a drag is to an edge', () => {
    const box = { left: 100, right: 700, top: 0, bottom: 500 };
    expect(edgeSpeed(400, 50, box)).toBe(0);
    expect(edgeSpeed(690, 50, box)).toBeGreaterThan(edgeSpeed(650, 50, box));
    expect(edgeSpeed(110, 50, box)).toBeLessThan(0);
    // Over the team lists, or above the lobbies.
    expect(edgeSpeed(90, 50, box)).toBe(0);
    expect(edgeSpeed(690, -5, box)).toBe(0);
  });
});
