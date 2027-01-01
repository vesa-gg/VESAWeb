import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, NgZone, afterNextRender, effect, inject, input, output } from '@angular/core';

/** What the menu offers for the team it's open for. */
export interface MoveTarget {
  teamName: string;
  /** e.g. "3rd of 18 in Lobby 1", or the list it's on. */
  place: string;
  /** Null for a team that can't be ranked: it isn't in a lobby, or was rejected or dropped. */
  steps: { up: boolean; down: boolean } | null;
  /** The lobbies and the team's list (id null), the one it's in marked. */
  spots: { id: string | null; name: string; current: boolean }[];
}

const GAP = 4;
const MARGIN = 8;

/**
 * The board's one move menu, opened by each card's button with
 * `popovertarget`. It's a popover so no column can clip it, and isn't part of
 * the card, so it keeps its place and the focus while Move up and Move down
 * move the card.
 */
@Component({
  selector: 'app-move-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { popover: 'auto', '(toggle)': 'onToggle($event)', '(keydown)': 'onKey($event)' },
  template: `
    @if (target(); as team) {
      <p><strong>{{ team.teamName }}</strong><span aria-live="polite">{{ team.place }}</span></p>
      <div role="menu" [attr.aria-label]="'Move ' + team.teamName">
        @if (team.steps; as steps) {
          <!-- Not disabled at an end: that would drop the keyboard's focus. -->
          <button type="button" role="menuitem" tabindex="-1" [attr.aria-disabled]="!steps.up" (click)="steps.up && step.emit(-1)">Move up</button>
          <button type="button" role="menuitem" tabindex="-1" [attr.aria-disabled]="!steps.down" (click)="steps.down && step.emit(1)">Move down</button>
          <hr />
        }
        @for (spot of team.spots; track spot.id) {
          <button type="button" role="menuitemradio" tabindex="-1" [attr.aria-checked]="spot.current" (click)="choose(spot)">{{ spot.name }}</button>
        }
      </div>
    }
  `,
  styles: [`
    :host {
      position: absolute;
      inset: auto;
      margin: 0;
      padding: 4px;
      box-sizing: border-box;
      min-width: 150px;
      max-width: 240px;
      max-height: min(380px, 70vh);
      overflow-y: auto;
      color: var(--vesa-text);
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    }
    p { display: flex; flex-direction: column; margin: 0 0 4px; padding: 6px 10px; font-size: 12px; border-bottom: 1px solid var(--vesa-line); overflow-wrap: anywhere; }
    p span { color: var(--vesa-dim); }
    hr { margin: 4px 0; border: 0; border-top: 1px solid var(--vesa-line); }
    button { display: block; width: 100%; padding: 7px 10px; font: inherit; font-size: 13px; text-align: left; color: inherit; background: none; border: 0; border-radius: 4px; cursor: pointer; }
    button:hover, button:focus-visible { background: var(--vesa-line-strong); }
    button[aria-disabled='true'] { opacity: 0.4; cursor: default; }
    button[aria-checked='true']::after { content: '✓' / ''; float: right; }
  `],
})
export class MoveMenuComponent {
  readonly target = input<MoveTarget | null>(null);
  /** The button it opens next to. */
  readonly anchor = input<HTMLElement | null>(null);
  /** One place up or down. The menu stays open. */
  readonly step = output<1 | -1>();
  /** To a lobby, or back to the list for null. The menu has closed. */
  readonly move = output<string | null>();

  private readonly menu = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  private readonly zone = inject(NgZone);
  /** Stops following the button. */
  private unfollow: (() => void) | null = null;
  /** Whether the button could be seen since the last move. */
  private seen = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.unfollow?.());
    // Published, or someone else started moving the team.
    effect(() => {
      if (!this.target()) this.close();
      // Move up and Move down can take the button out of sight, but leave the menu under the pointer.
      else if (this.unfollow) afterNextRender(() => (this.seen = this.buttonShows()), { injector: this.injector });
    });
  }

  choose(spot: MoveTarget['spots'][number]): void {
    this.close();
    if (!spot.current) this.move.emit(spot.id);
  }

  onToggle(event: Event): void {
    this.unfollow?.();
    this.unfollow = null;
    if ((event as ToggleEvent).newState !== 'open') return;
    afterNextRender(
      () => {
        this.place();
        this.unfollow = this.follow();
        this.items().find((item) => item.getAttribute('aria-disabled') !== 'true')?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  onKey(event: KeyboardEvent): void {
    // The focus goes back to the button, and Tab carries on from there.
    if (event.key === 'Tab') return this.close();
    const items = this.items();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items.at(to % items.length)?.focus();
  }

  private items(): HTMLElement[] {
    return [...this.menu.querySelectorAll<HTMLElement>('[role=menu] button')];
  }

  /**
   * Stays next to the button while the page, the lobbies or the lists scroll,
   * and closes once they take the button out of sight: it would float over
   * other cards. Returns what stops it.
   */
  private follow(): () => void {
    const moved = (event: Event) => {
      if (event.target === this.menu) return;
      if (this.buttonShows()) {
        this.seen = true;
        this.place();
      } else if (this.seen) {
        this.close();
      }
    };
    this.seen = true;
    // Or the browser scrolls the page itself when Move up or Move down moves the card.
    const page = document.documentElement.style;
    page.overflowAnchor = 'none';
    // Captured, since scrolling inside the page doesn't bubble.
    const scrolling = { capture: true, passive: true };
    this.zone.runOutsideAngular(() => {
      document.addEventListener('scroll', moved, scrolling);
      window.addEventListener('resize', moved);
    });
    return () => {
      page.overflowAnchor = '';
      document.removeEventListener('scroll', moved, scrolling);
      window.removeEventListener('resize', moved);
    };
  }

  /** Whether its middle can be seen: not scrolled away, or under the header or the scrollbar. */
  private buttonShows(): boolean {
    const button = this.anchor();
    if (!button) return false;
    const { left, top, width, height } = button.getBoundingClientRect();
    const onTop = document.elementsFromPoint(left + width / 2, top + height / 2).find((el) => !this.menu.contains(el));
    return !!onTop && button.contains(onTop);
  }

  /** Below the button, or above it near the bottom of the screen. */
  private place(): void {
    const button = this.anchor()?.getBoundingClientRect();
    if (!button) return;
    const { offsetWidth: width, offsetHeight: height } = this.menu;
    const { clientWidth, clientHeight } = document.documentElement;
    const below = button.bottom + GAP;
    const top = below + height + MARGIN <= clientHeight ? below : Math.max(MARGIN, button.top - GAP - height);
    const left = Math.max(MARGIN, Math.min(button.left, clientWidth - width - MARGIN));
    this.menu.style.top = `${top + window.scrollY}px`;
    this.menu.style.left = `${left + window.scrollX}px`;
  }

  close(): void {
    if (this.menu.matches(':popover-open')) this.menu.hidePopover();
  }
}
