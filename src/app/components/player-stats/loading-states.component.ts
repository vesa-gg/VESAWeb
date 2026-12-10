import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

/** Loading line for the leaderboard: a mono status label over a scanning hairline. */
@Component({
  selector: 'app-loading-states',
  standalone: true,
  template: `
    @if (isLoading) {
      <div class="loading" role="status">
        <span class="label">Loading ratings</span>
        <span class="track" aria-hidden="true"><span class="scan"></span></span>
      </div>
    }

    @if (hasMorePlayers && !isLoading) {
      <p class="more">Scroll down to load more players</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
    }
    .loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: 48px 0;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
    }
    .label,
    .more {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .more {
      text-align: center;
      padding: 24px 0;
    }
    .track {
      position: relative;
      width: 160px;
      height: 1px;
      background: var(--vesa-line);
      overflow: hidden;
    }
    .scan {
      position: absolute;
      inset: 0 auto 0 0;
      width: 40px;
      background: var(--vesa-blue);
      animation: scan 1.2s ease-in-out infinite alternate;
    }
    @keyframes scan {
      from { transform: translateX(0); }
      to { transform: translateX(120px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .scan {
        animation: none;
        width: 100%;
        opacity: 0.4;
      }
    }
  `]
})
export class LoadingStatesComponent {
  @Input() isLoading = false;
  @Input() hasMorePlayers = true;
}
