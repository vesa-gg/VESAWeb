import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';

/**
 * A large modal over the page, open for as long as it's on the page
 * (docs/adr/0004). The browser keeps the focus inside and the page behind out
 * of reach. It never closes itself: it asks, since there can be unsaved work.
 */
@Component({
  selector: 'app-application-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="labelledBy()" (keydown.escape)="onEscape($event)" (cancel)="onCancel($event)"
      (close)="onClosed()" (pointerdown)="onPress($event)" (click)="onClick($event)">
      <div class="window"><ng-content /></div>
    </dialog>
  `,
  styles: [`
    dialog {
      box-sizing: border-box;
      width: min(1500px, 100vw - 48px);
      max-width: none;
      height: calc(100dvh - 48px);
      max-height: none;
      margin: auto;
      padding: 0;
      overflow: hidden;
      background: var(--vesa-void);
      color: var(--vesa-text);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 8px;
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
    .window { height: 100%; display: flex; flex-direction: column; }
    @media (max-width: 700px) {
      dialog { width: 100vw; height: 100dvh; border: none; border-radius: 0; }
    }
  `],
})
export class ApplicationModalComponent {
  /** The id of its title. */
  readonly labelledBy = input.required<string>();
  /** The X is the page's; this is Escape, the backdrop or a phone's back gesture. */
  readonly leave = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  /** So selecting text and letting go outside doesn't count as a click there. */
  private pressedOutside = false;
  private open = true;

  constructor() {
    const { body, documentElement } = document;
    afterNextRender(() => {
      // The page behind stays put, without shifting where its scrollbar was.
      const scrollbar = window.innerWidth - documentElement.clientWidth;
      body.style.overflow = 'hidden';
      body.style.paddingRight = `${scrollbar}px`;
      this.dialog().nativeElement.showModal();
    });
    inject(DestroyRef).onDestroy(() => {
      this.open = false;
      body.style.overflow = '';
      body.style.paddingRight = '';
    });
  }

  onPress(event: Event): void {
    this.pressedOutside = this.isOutside(event);
  }

  onClick(event: Event): void {
    if (this.pressedOutside && this.isOutside(event)) this.leave.emit();
  }

  /** The backdrop counts as the dialog itself; its contents fill the rest. */
  private isOutside(event: Event): boolean {
    return event.target === this.dialog().nativeElement;
  }

  onEscape(event: Event): void {
    event.preventDefault();
    if (!(event as KeyboardEvent).isComposing) this.leave.emit();
  }

  onCancel(event: Event): void {
    // A file picker or the like inside it sends its own.
    if (event.target !== this.dialog().nativeElement) return;
    event.preventDefault();
    this.leave.emit();
  }

  /** The browser can close it without asking, after a second back gesture. */
  onClosed(): void {
    if (!this.open) return;
    this.dialog().nativeElement.showModal();
    this.leave.emit();
  }
}
