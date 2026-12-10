import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { badgeByName, type PlayerBadgeDef } from '../../services/elo/player-badges';

/**
 * Player badge emblem: a small stroke-drawn crest, one silhouette per badge
 * so they stay tellable apart at table-row size even without color.
 *
 *   High Killer  diamond with a reticle        (red: combat)
 *   Champion     hexagon with a crown          (gold: wins)
 *   Veteran      shield with three chevrons    (blue: experience)
 *   Rising Star  roundel, star over a chevron  (cyan: the climb)
 *
 * The badge name and its rule are the accessible label and the tooltip.
 * Set `labelled` to print the name next to the emblem, or `decorative`
 * when the surrounding text already says what it is.
 *
 *   <app-player-badge badge="High Killer" />
 */
@Component({
  selector: 'app-player-badge',
  standalone: true,
  template: `
    @if (def; as d) {
      <span
        class="emblem"
        [attr.role]="decorative ? null : 'img'"
        [attr.aria-label]="decorative ? null : d.name + ': ' + d.rule"
        [attr.aria-hidden]="decorative ? 'true' : null"
        [attr.title]="decorative ? null : d.name + ' · ' + d.meaning + ' ' + d.rule"
      >
        <svg
          [attr.width]="size"
          [attr.height]="size"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          @switch (d.key) {
            @case ('high-killer') {
              <path class="frame" d="M12 1.75 22.25 12 12 22.25 1.75 12Z" />
              <circle cx="12" cy="12" r="3.25" />
              <path d="M12 5.5V8M12 16v2.5M5.5 12H8M16 12h2.5" />
              <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
            }
            @case ('champion') {
              <path class="frame" d="M12 1.75 20.9 6.88v10.24L12 22.25 3.1 17.12V6.88Z" />
              <path d="M7.4 15 6.6 9.25l3.15 2.4L12 7.6l2.25 4.05 3.15-2.4L16.6 15Z" />
              <path d="M7.6 17.25h8.8" />
            }
            @case ('veteran') {
              <path class="frame" d="M12 1.75 20 4.75v6.5c0 5-3.4 8.9-8 11-4.6-2.1-8-6-8-11v-6.5Z" />
              <path d="m8.25 9.75 3.75-2.5 3.75 2.5M8.25 13.25 12 10.75l3.75 2.5M8.25 16.75 12 14.25l3.75 2.5" />
            }
            @case ('rising-star') {
              <circle class="frame" cx="12" cy="12" r="10.25" />
              <path
                d="M12 5.1 13.15 8.6 16.65 9.75 13.15 10.9 12 14.4 10.85 10.9 7.35 9.75 10.85 8.6Z"
                fill="currentColor"
                stroke-width="1"
              />
              <path d="m8.5 18.25 3.5-2.3 3.5 2.3" />
            }
          }
        </svg>
        @if (labelled) {
          <span class="name">{{ d.name }}</span>
        }
      </span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: inline-flex;
      line-height: 0;
      color: var(--vesa-dim);
    }
    :host(.high-killer) { color: var(--vesa-red); }
    :host(.champion) { color: #ffd77a; }
    :host(.veteran) { color: var(--vesa-blue); }
    :host(.rising-star) { color: var(--vesa-cyan); }
    .emblem {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: default;
    }
    .frame {
      fill: currentColor;
      fill-opacity: 0.12;
    }
    .name {
      font-family: var(--font-mono);
      font-size: 11px;
      line-height: 1.2;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-text);
      white-space: nowrap;
    }
  `],
  host: {
    '[class.high-killer]': `def?.key === 'high-killer'`,
    '[class.champion]': `def?.key === 'champion'`,
    '[class.veteran]': `def?.key === 'veteran'`,
    '[class.rising-star]': `def?.key === 'rising-star'`,
  },
})
export class PlayerBadgeComponent {
  /** Badge name as stored on ScrimPlayer.badges, e.g. "High Killer". */
  @Input({ required: true }) badge!: string;
  @Input() size = 20;
  @Input() labelled = false;
  /** Hide from assistive tech when the name and rule are already printed beside it. */
  @Input() decorative = false;

  get def(): PlayerBadgeDef | undefined {
    return badgeByName(this.badge);
  }
}
