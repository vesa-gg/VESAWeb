import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { GameBanState, legendBansEnforced, legendDisplayName } from '../../models/legend-bans';

/**
 * Legend bans for a match day: for one game, what was banned going in, any
 * unbans, and the legend banned after it; for the overall view, the ban
 * order across the set. Renders nothing unless the set enforced bans.
 */
@Component({
  selector: 'app-legend-bans',
  template: `
    @if (hasBans) {
      @if (current; as s) {
        <div class="bans" role="group" [attr.aria-label]="'Legend bans, game ' + s.gameNumber">
          <div class="group">
            <span class="label">Banned this game</span>
            @if (s.banned.length) {
              <ul class="chips">
                @for (l of s.banned; track l) {
                  <li class="chip banned">
                    <svg class="mark" viewBox="0 0 12 12" aria-hidden="true">
                      <circle cx="6" cy="6" r="4.5" /><line x1="2.8" y1="9.2" x2="9.2" y2="2.8" />
                    </svg>
                    {{ name(l) }}
                  </li>
                }
              </ul>
            } @else {
              <span class="none">None yet</span>
            }
          </div>
          @if (s.unbanned.length) {
            <div class="group">
              <span class="label" title="Banned earlier in the set but picked again, e.g. unbanned so a whole class isn't banned">Unbanned</span>
              <ul class="chips">
                @for (l of s.unbanned; track l) {
                  <li class="chip unbanned">{{ name(l) }}</li>
                }
              </ul>
            </div>
          }
          @if (s.banAfter) {
            <div class="group">
              <span class="label">Banned after game {{ s.gameNumber }}</span>
              <ul class="chips">
                <li class="chip next">
                  {{ name(s.banAfter) }}
                  @if (s.banAfterPicks) { <span class="picks">{{ s.banAfterPicks }} picks</span> }
                </li>
              </ul>
            </div>
          }
        </div>
      } @else {
        <div class="bans" role="group" aria-label="Legend ban order">
          <div class="group">
            <span class="label">Ban order</span>
            <ol class="order">
              @for (s of states; track s.gameNumber) {
                @if (s.banAfter) {
                  <li>
                    <span class="game">G{{ s.gameNumber }}</span>
                    {{ name(s.banAfter) }}
                    @if (s.banAfterPicks) { <span class="picks">{{ s.banAfterPicks }}</span> }
                  </li>
                }
              }
            </ol>
          </div>
        </div>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .bans {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 28px;
      padding: 12px 16px;
      margin: 0 0 12px;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
    }
    .group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .label {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--vesa-dim);
    }
    .chips, .order {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border: 1px solid var(--vesa-line);
      border-radius: 3px;
      font-size: 12px;
      color: var(--vesa-text);
      white-space: nowrap;
    }
    .chip.banned { color: var(--vesa-dim); }
    .chip.unbanned { border-color: var(--vesa-blue); }
    .chip.next { border-color: var(--vesa-red); }
    .mark {
      width: 11px;
      height: 11px;
      fill: none;
      stroke: var(--vesa-red);
      stroke-width: 1.4;
    }
    .picks {
      font-family: var(--font-mono);
      font-size: 10px;
      color: var(--vesa-dim);
    }
    .none {
      font-size: 12px;
      color: var(--vesa-dim);
    }
    .order li {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      font-size: 12px;
      color: var(--vesa-text);
      white-space: nowrap;
    }
    .order li + li::before {
      content: '→';
      color: var(--vesa-faint);
      margin-right: 4px;
    }
    .game {
      font-family: var(--font-mono);
      font-size: 10px;
      color: var(--vesa-dim);
    }
  `],
})
export class LegendBansComponent {
  @Input() set states(value: GameBanState[]) {
    this._states = value;
    this.hasBans = legendBansEnforced(value);
  }
  get states(): GameBanState[] {
    return this._states;
  }
  private _states: GameBanState[] = [];
  hasBans = false;
  /** 0 = overall view (ban order); otherwise the game shown. */
  @Input() selectedGame = 0;

  get current(): GameBanState | null {
    return this.selectedGame > 0 ? this.states.find(s => s.gameNumber === this.selectedGame) ?? null : null;
  }

  name(id: string): string {
    return legendDisplayName(id);
  }
}
