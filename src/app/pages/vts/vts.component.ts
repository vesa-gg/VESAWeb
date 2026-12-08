import { Component, ChangeDetectionStrategy } from '@angular/core';

import {
  ChipComponent,
  IconComponent,
  SectionHeaderComponent,
  StatStripComponent,
  type StatItem,
} from '../../components/ui';
import {
  VTS_DISCORD_URL,
  VTS_EVENTS,
  formatVtsDate,
  vtsEventStatus,
  type VtsEvent,
  type VtsEventStatus,
} from '../../config/vts';

interface PriorityTier {
  passes: number;
  label: string;
  detail: string;
  /** 0–100, width of the priority bar. */
  weight: number;
}

/**
 * /vts: VESA Tournament Series info page. Info only (no signup call to
 * action); event facts come from src/app/config/vts.ts.
 */
@Component({
    selector: 'app-vts',
    imports: [ChipComponent, IconComponent, SectionHeaderComponent, StatStripComponent],
    template: `
    <div class="vts">

      <section class="hero">
        <div class="wrap">
          <p class="eyebrow"><span class="tick">▸</span> VESA // TOURNAMENT SERIES</p>
          <h1>VESA Tournament Series<span class="dot">.</span></h1>
          <p class="lede">
            A cash-prize tournament series for Apex Legends teams. Every team needs at least one
            player holding a VTS pass to compete, and the more passes on your roster, the higher
            your priority for a spot.
          </p>
          <div class="status">
            @switch (status) {
              @case ('upcoming') { <app-chip variant="red">Next event · {{ eventDate }}</app-chip> }
              @case ('today') { <app-chip variant="red">Live today · {{ eventDate }}</app-chip> }
              @case ('complete') { <app-chip variant="neutral">Completed · {{ eventDate }}</app-chip> }
            }
          </div>
        </div>
      </section>

      <section class="wrap strip-block">
        <app-stat-strip [stats]="stats" />
      </section>

      <section class="wrap block">
        <app-section-header index="01" title="How it works" />
        <div class="modules">
          <div class="module">
            <app-icon name="trophy" [size]="30" />
            <h3>Cash prizes</h3>
            <p>
              VTS events pay out real prize money. Prize pool and payout split are announced
              for each event.
            </p>
          </div>
          <div class="module">
            <app-icon name="target" [size]="30" />
            <h3>The VTS pass</h3>
            <p>
              To enter, at least one player on your team must hold a VTS pass. Teams without a
              pass holder can't participate.
            </p>
          </div>
          <div class="module">
            <app-icon name="chart" [size]="30" />
            <h3>Priority by passes</h3>
            <p>
              Spots are filled by priority. Every extra pass holder on your roster moves your team
              up the list, so a full roster of pass holders gets first claim on a spot.
            </p>
          </div>
        </div>
      </section>

      <section class="wrap block">
        <app-section-header index="02" title="Entry priority" />
        <p class="section-sub">More passes on your team means higher priority for the tournament.</p>
        <div class="ladder" role="list">
          @for (tier of tiers; track tier.passes) {
            <div class="rung" role="listitem" [class.ineligible]="tier.passes === 0">
              <span class="passes">{{ tier.passes }}<small>{{ tier.passes === 1 ? 'pass' : 'passes' }}</small></span>
              <div class="rung-body">
                <span class="rung-label">{{ tier.label }}</span>
                <span class="rung-detail">{{ tier.detail }}</span>
              </div>
              <div class="bar" aria-hidden="true"><span [style.width.%]="tier.weight"></span></div>
            </div>
          }
        </div>
      </section>

      <section class="wrap block">
        <app-section-header index="03" [title]="status === 'complete' ? 'Results' : 'Event day'" />
        <div class="event-panel">
          <app-icon [name]="status === 'complete' ? 'trophy' : 'calendar'" [size]="30" />
          <div class="event-body">
            @switch (status) {
              @case ('upcoming') {
                <h3>{{ event.name }} · {{ eventDate }}</h3>
                <p>
                  Teams, lobbies and results will be posted here once the event is played.
                  Follow the VESA Discord for event-day announcements.
                </p>
              }
              @case ('today') {
                <h3>{{ event.name }} is today</h3>
                <p>
                  Event-day updates are posted in the VESA Discord. Results will be posted here
                  after the final game.
                </p>
              }
              @case ('complete') {
                <h3>{{ event.name }} · results coming soon</h3>
                <p>
                  Final standings and prize winners will be posted here. Until then, check the
                  VESA Discord for results.
                </p>
              }
            }
          </div>
          <a [href]="discordUrl" target="_blank" rel="noopener noreferrer" class="btn ghost small">
            VESA Discord
          </a>
        </div>
      </section>

    </div>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    .vts {
      min-height: 100vh;
      width: 100%;
      background: var(--vesa-void);
      color: var(--vesa-text);
      padding-bottom: 24px;
    }

    .hero {
      padding: 72px 0 8px;
      text-align: center;
    }
    .hero h1 {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: clamp(40px, 6vw, 68px);
      line-height: 1;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin: 18px 0 20px;
      color: var(--vesa-text);
      text-wrap: balance;
    }
    .hero h1 .dot { color: var(--vesa-red); }
    .lede {
      max-width: 640px;
      margin: 0 auto 24px;
      color: var(--vesa-dim);
      font-size: 16px;
    }
    .status app-chip { font-size: 11px; padding: 5px 12px; }

    .strip-block { padding-top: 40px; }
    .block { padding-top: 80px; }

    .modules {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 1px;
      background: var(--vesa-line);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
    }
    .module {
      background: var(--vesa-panel);
      padding: 28px;
      transition: background 0.15s;
    }
    .module:hover { background: var(--vesa-raised); }
    .module app-icon {
      color: var(--vesa-blue);
      display: inline-flex;
      margin-bottom: 18px;
    }
    .module h3, .event-body h3 {
      font-family: var(--font-display);
      font-size: 19px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--vesa-text);
      margin: 0 0 8px;
    }
    .module p, .event-body p {
      color: var(--vesa-dim);
      font-size: 14px;
      line-height: 1.7;
      margin: 0;
    }

    .section-sub {
      color: var(--vesa-dim);
      font-size: 14px;
      margin: -12px 0 24px;
      max-width: 520px;
    }

    .ladder {
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
    }
    .rung {
      display: grid;
      grid-template-columns: 96px 1fr minmax(120px, 34%);
      align-items: center;
      gap: 24px;
      padding: 18px 24px;
      background: var(--vesa-panel);
    }
    .rung + .rung { border-top: 1px solid var(--vesa-line); }
    .passes {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 30px;
      line-height: 1;
      color: var(--vesa-text);
    }
    .passes small {
      font-size: 10px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      margin-left: 6px;
    }
    .rung-label {
      display: block;
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-text);
      margin-bottom: 4px;
    }
    .rung-detail {
      color: var(--vesa-dim);
      font-size: 13px;
    }
    .bar {
      height: 6px;
      background: rgba(235, 235, 245, 0.06);
      border-radius: 3px;
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      background: var(--vesa-red);
    }
    .rung.ineligible .passes,
    .rung.ineligible .rung-label { color: var(--vesa-faint); }

    .event-panel {
      display: flex;
      align-items: center;
      gap: 20px;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 24px 28px;
    }
    .event-panel > app-icon { color: var(--vesa-blue); flex-shrink: 0; }
    .event-body { flex: 1; }
    .event-panel .btn { flex-shrink: 0; white-space: nowrap; }

    @media (max-width: 860px) {
      .modules { grid-template-columns: 1fr; }
      .rung { grid-template-columns: 72px 1fr; }
      .bar { grid-column: 1 / -1; }
      .event-panel { flex-direction: column; align-items: flex-start; }
      .block { padding-top: 56px; }
      .hero { padding-top: 48px; }
    }
  `]
})
export class VtsComponent {
  readonly event: VtsEvent = VTS_EVENTS[0];
  readonly status: VtsEventStatus = vtsEventStatus(this.event);
  readonly eventDate = formatVtsDate(this.event.date);
  readonly discordUrl = VTS_DISCORD_URL;

  readonly stats: StatItem[] = [
    { label: 'Event date', value: this.eventDate },
    { label: 'Prize pool', value: this.event.prizePool ?? 'TBA' },
    { label: 'Start time', value: this.event.startTime ?? 'TBA' },
    { label: 'Entry', value: 'VTS pass' },
  ];

  readonly tiers: PriorityTier[] = [
    { passes: 0, label: 'Not eligible', detail: 'At least one pass holder is required to enter.', weight: 0 },
    { passes: 1, label: 'Eligible', detail: 'Minimum to enter. Lowest priority for a spot.', weight: 34 },
    { passes: 2, label: 'Higher priority', detail: 'Placed ahead of single-pass teams.', weight: 67 },
    { passes: 3, label: 'Top priority', detail: 'Full roster of pass holders. First claim on a spot.', weight: 100 },
  ];
}
