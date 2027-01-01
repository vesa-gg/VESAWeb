import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, effect, inject, input, output } from '@angular/core';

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

  constructor() {
    // Published, or someone else started moving the team.
    effect(() => {
      if (!this.target()) this.close();
    });
  }

  choose(spot: MoveTarget['spots'][number]): void {
    this.close();
    if (!spot.current) this.move.emit(spot.id);
  }

  onToggle(event: Event): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    afterNextRender(
      () => {
        this.place();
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

  /** Below the button, or above it near the bottom of the screen. Scrolls with the page. */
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

  private close(): void {
    if (this.menu.matches(':popover-open')) this.menu.hidePopover();
  }
}
