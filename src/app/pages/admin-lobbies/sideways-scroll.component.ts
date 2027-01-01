import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, input, signal, viewChild } from '@angular/core';

/** How close to an edge a dragged card starts scrolling, and how fast right at the edge. */
const EDGE_PX = 70;
const EDGE_PX_PER_SECOND = 1100;
/** Browsers repeat dragover while the pointer rests, at most this far apart. */
const DRAG_STALE_MS = 400;
/** Controls that use the left and right arrow keys: text, dropdowns, radios, sliders, players and their ARIA versions. */
const ARROW_CONTROLS = [
  'input, textarea, select, audio, video, iframe, [contenteditable]',
  ...['textbox', 'combobox', 'listbox', 'radiogroup', 'radio', 'slider', 'spinbutton', 'tablist', 'menu', 'menubar', 'tree', 'grid', 'toolbar'].map(
    (role) => `[role=${role}]`,
  ),
].join(', ');
/** Longer than a smooth scroll takes. */
const STEP_MS = 600;

/**
 * A row wider than the screen. Its scrollbar stays at the bottom of the
 * screen, since the row can be much taller than it, and is drawn here because
 * a Mac hides its own. The buttons and arrow keys move one item at a time.
 *
 * What happens many times a second is listened to outside Angular's zone:
 * in a template or host listener, each event would check the whole page again.
 * The signals it sets still update this one.
 */
@Component({
  selector: 'app-sideways-scroll',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #view class="view">
      <div #row class="row"><ng-content /></div>
    </div>
    @if (scrolls()) {
      <div class="bar" role="group" aria-label="Scroll the lobbies">
        <!-- Not disabled at an end: that would drop the keyboard's focus. -->
        <button type="button" aria-label="Previous lobby" [attr.aria-disabled]="atStart()" (click)="step(-1)">‹</button>
        <div #track class="track" aria-hidden="true" (pointerdown)="onPress($event)">
          <div #thumb class="thumb" [style.width.%]="size()" [style.left.%]="place()"></div>
        </div>
        <button type="button" aria-label="Next lobby" [attr.aria-disabled]="atEnd()" (click)="step(1)">›</button>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .view { overflow-x: auto; scrollbar-width: none; }
    .view::-webkit-scrollbar { display: none; }
    .row { display: flex; gap: 14px; align-items: flex-start; width: max-content; min-width: 100%; }
    .bar {
      position: sticky;
      bottom: 0;
      z-index: 4;
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 8px;
      padding: 6px 0;
      background: var(--vesa-void);
    }
    .track { position: relative; flex: 1; height: 14px; border-radius: 7px; background: var(--vesa-raised); border: 1px solid var(--vesa-line-strong); cursor: pointer; touch-action: none; }
    .thumb { position: absolute; top: 0; bottom: 0; border-radius: 7px; background: var(--vesa-dim); cursor: grab; }
    .track:hover .thumb { background: var(--vesa-text); }
    .thumb:active { cursor: grabbing; }
    /* High contrast drops background colors, which is all the thumb is. */
    @media (forced-colors: active) { .thumb, .track:hover .thumb { forced-color-adjust: none; background: ButtonText; } }
    button { flex: none; width: 36px; height: 28px; padding: 0 0 3px; font-size: 20px; line-height: 1; color: var(--vesa-text); background: var(--vesa-raised); border: 1px solid var(--vesa-line-strong); border-radius: 4px; cursor: pointer; }
    button:hover { border-color: var(--vesa-dim); }
    button[aria-disabled='true'] { opacity: 0.35; border-color: var(--vesa-line-strong); cursor: default; }
  `],
})
export class SidewaysScrollComponent {
  private readonly zone = inject(NgZone);

  /** While something is dragged, holding it near an edge scrolls that way. */
  readonly dragging = input(false);

  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  private readonly track = viewChild<ElementRef<HTMLElement>>('track');
  private readonly thumb = viewChild<ElementRef<HTMLElement>>('thumb');

  private readonly at = signal({ left: 0, shown: 0, total: 0 });
  private readonly most = computed(() => this.at().total - this.at().shown);
  readonly scrolls = computed(() => this.most() > 1);
  readonly atStart = computed(() => this.at().left <= 1);
  readonly atEnd = computed(() => this.at().left >= this.most() - 1);
  /** The thumb's width and place, in percent of the track. */
  readonly size = computed(() => Math.max(8, (this.at().shown / this.at().total) * 100));
  readonly place = computed(() => Math.min(1, Math.max(0, this.at().left / this.most())) * (100 - this.size()));

  /** Where the last step is going, so quick presses add up. */
  private goal: { left: number; until: number } | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.measure();
      this.zone.runOutsideAngular(() => {
        const onKey = (event: KeyboardEvent) => this.onKey(event);
        document.addEventListener('keydown', onKey);
        destroyRef.onDestroy(() => document.removeEventListener('keydown', onKey));
        this.view().nativeElement.addEventListener('scroll', () => this.measure());
        if (typeof ResizeObserver === 'undefined') return;
        const sizes = new ResizeObserver(() => this.measure());
        sizes.observe(this.view().nativeElement);
        sizes.observe(this.row().nativeElement);
        destroyRef.onDestroy(() => sizes.disconnect());
      });
    });
    effect((onCleanup) => {
      if (this.dragging()) onCleanup(this.zone.runOutsideAngular(() => this.scrollAtEdges()));
    });
  }

  private measure(): void {
    const { scrollLeft: left, clientWidth: shown, scrollWidth: total } = this.view().nativeElement;
    const now = this.at();
    if (now.left !== left || now.shown !== shown || now.total !== total) this.at.set({ left, shown, total });
  }

  /** To the next or previous item that starts past the left edge. */
  step(direction: 1 | -1): void {
    const from = this.goal && this.goal.until > Date.now() ? this.goal.left : this.at().left;
    const items = [...this.row().nativeElement.children] as HTMLElement[];
    const starts = items.map((item) => item.offsetLeft - items[0].offsetLeft);
    const next = direction > 0 ? starts.find((start) => start > from + 1) : starts.filter((start) => start < from - 1).at(-1);
    if (next === undefined) return;
    const left = Math.min(next, this.most());
    this.goal = { left, until: Date.now() + STEP_MS };
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.view().nativeElement.scrollTo({ left, behavior: still ? 'instant' : 'smooth' });
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (!this.scrolls() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (this.usesArrows(event.target) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    this.step(event.key === 'ArrowRight' ? 1 : -1);
  }

  /** Whether the arrows already do something there: a control that uses them, or something else that scrolls sideways. */
  private usesArrows(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target.closest(ARROW_CONTROLS)) return true;
    for (let el: Element | null = target; el && el !== document.body && el !== this.view().nativeElement; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
  }

  onPress(event: PointerEvent): void {
    const thumb = this.thumb()?.nativeElement.getBoundingClientRect();
    const track = this.track()?.nativeElement;
    if (!thumb || !track || event.button !== 0) return;
    event.preventDefault();
    track.setPointerCapture(event.pointerId);
    const onThumb = event.clientX >= thumb.left && event.clientX <= thumb.right;
    const grab = onThumb ? event.clientX - thumb.left : thumb.width / 2;
    this.slide(event, grab);
    const held = new AbortController();
    this.zone.runOutsideAngular(() => {
      track.addEventListener('pointermove', (move) => this.slide(move, grab), { signal: held.signal });
      for (const type of ['pointerup', 'pointercancel']) track.addEventListener(type, () => held.abort(), { signal: held.signal });
    });
  }

  /** Puts the thumb under the pointer, `grab` pixels from its own left edge. */
  private slide(event: PointerEvent, grab: number): void {
    const track = this.track()?.nativeElement.getBoundingClientRect();
    const thumb = this.thumb()?.nativeElement.getBoundingClientRect();
    if (!track || !thumb) return;
    this.goal = null;
    const room = track.width - thumb.width;
    if (room > 0) this.view().nativeElement.scrollTo({ left: ((event.clientX - grab - track.left) / room) * this.most(), behavior: 'instant' });
  }

  /** Returns what stops it. */
  private scrollAtEdges(): () => void {
    let pointer: { x: number; y: number; at: number } | null = null;
    let last = performance.now();
    let frame = 0;
    const onOver = (event: DragEvent) => (pointer = { x: event.clientX, y: event.clientY, at: performance.now() });
    // Without a next element, the pointer has left the window.
    const onLeave = (event: DragEvent) => {
      if (!event.relatedTarget) pointer = null;
    };
    const tick = (now: number) => {
      const view = this.view().nativeElement;
      if (pointer && now - pointer.at < DRAG_STALE_MS) {
        const box = view.getBoundingClientRect();
        const speed = edgeSpeed(pointer.x, pointer.y, box);
        if (speed) view.scrollLeft += speed * Math.min(0.05, (now - last) / 1000);
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    // Captured: the cards stop dragover from going further.
    document.addEventListener('dragover', onOver, true);
    document.addEventListener('dragleave', onLeave, true);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('dragover', onOver, true);
      document.removeEventListener('dragleave', onLeave, true);
    };
  }
}

/** Pixels a second to scroll for a pointer there: faster nearer the edge, negative to the left, 0 away from both. */
export function edgeSpeed(x: number, y: number, box: { left: number; right: number; top: number; bottom: number }): number {
  if (y < box.top || y > box.bottom || x < box.left) return 0;
  const left = EDGE_PX - (x - box.left);
  const right = EDGE_PX - (box.right - x);
  if (right > 0) return Math.min(1, right / EDGE_PX) * EDGE_PX_PER_SECOND;
  return left > 0 ? -(left / EDGE_PX) * EDGE_PX_PER_SECOND : 0;
}
