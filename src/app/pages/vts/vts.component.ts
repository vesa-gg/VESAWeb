import { Component, ChangeDetectionStrategy, OnInit, computed, signal } from '@angular/core';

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
  VTS_RESULTS,
  easternIsoDate,
  formatUsd,
  formatVtsDate,
  ordinal,
  prizePoolUsd,
  seriesTotals,
  vtsEventStatus,
  type VtsEvent,
  type VtsEventStatus,
  type VtsResult,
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
        <app-stat-strip [stats]="stats()" />
      </section>

      <section class="wrap block">
        <app-section-header index="01" [title]="status === 'complete' ? event.name : 'Event day'" />
        <div class="event-panel">
          <app-icon [name]="status === 'complete' ? 'trophy' : 'calendar'" [size]="30" />
          <div class="event-body">
            @switch (status) {
              @case ('upcoming') {
                <h3>{{ event.name }} · {{ eventDate }}</h3>
                <p>Follow the VESA Discord for event-day announcements and pings.</p>
              }
              @case ('today') {
                <h3>{{ event.name }} is today</h3>
                <p>Event-day updates and pings are posted in the VESA Discord.</p>
              }
              @case ('complete') {
                @if (eventHasResults) {
                  <h3>{{ event.name }} is in the books</h3>
                  <p>Final standings and payouts are below.</p>
                } @else {
                  <h3>{{ event.name }} · results coming soon</h3>
                  <p>Final standings will be posted here. Until then, check the VESA Discord.</p>
                }
              }
            }
          </div>
          <a [href]="discordUrl" target="_blank" rel="noopener noreferrer" class="btn ghost small">
            VESA Discord
          </a>
        </div>

        @if (event.payouts.length) {
          <div class="payouts" role="list" aria-label="Prize payouts">
            @for (p of event.payouts; track p.place) {
              <div class="payout" role="listitem" [class.first]="p.place === 1">
                <span class="place">{{ ordinal(p.place) }}</span>
                <span class="amount">{{ formatUsd(p.amountUsd) }}</span>
              </div>
            }
          </div>
        }

        @if (event.format.length && status !== 'complete') {
          <ol class="format">
            @for (step of event.format; track $index) {
              <li>{{ step }}</li>
            }
          </ol>
        }
      </section>

      @if (results.length) {
        <section class="wrap block">
          <app-section-header index="02" title="Series so far" />
          <p class="section-sub">Prize money and giveaways paid out across every VTS event.</p>
          <app-stat-strip [stats]="seriesStats" />

          @for (result of results; track result.name) {
            <div class="result">
              <div class="result-head">
                <h3>{{ result.name }}</h3>
                <span class="result-date">{{ formatVtsDate(result.date) }}</span>
              </div>
              <div class="podium" role="list">
                @for (p of result.placements; track p.place) {
                  <div class="podium-row" role="listitem" [class.first]="p.place === 1">
                    <span class="place">{{ ordinal(p.place) }}</span>
                    <div class="team">
                      @if (p.team) {
                        <span class="team-name">{{ p.team }}</span>
                      }
                      <span class="players">
                        @for (player of p.players; track player) {
                          <span class="player">&#64;{{ player }}</span>
                        }
                      </span>
                    </div>
                    <span class="amount">{{ formatUsd(p.prizeUsd) }}</span>
                  </div>
                }
              </div>
              @if (result.giveaways.length) {
                <ul class="giveaways">
                  @for (g of result.giveaways; track g.label) {
                    <li>
                      <span>{{ g.label }}</span>
                      <span class="amount">{{ giveawayValue(g) }}</span>
                    </li>
                  }
                </ul>
              }
            </div>
          }
        </section>
      }

      <section class="wrap block">
        <app-section-header index="03" title="How it works" />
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
        <app-section-header index="04" title="Entry priority" />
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

    .payouts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 1px;
      margin-top: 16px;
      background: var(--vesa-line);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
    }
    .payout {
      background: var(--vesa-panel);
      padding: 18px 24px;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    .place {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .amount {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      color: var(--vesa-text);
    }
    .payout .amount { font-size: 26px; }
    .first .place { color: var(--vesa-red); }

    .format {
      margin: 20px 0 0;
      padding-left: 20px;
      color: var(--vesa-dim);
      font-size: 14px;
      line-height: 1.7;
      max-width: 720px;
    }
    .format li + li { margin-top: 6px; }

    .result {
      margin-top: 24px;
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      overflow: hidden;
      background: var(--vesa-panel);
    }
    .result-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 18px 24px;
      border-bottom: 1px solid var(--vesa-line);
    }
    .result-head h3 {
      font-family: var(--font-display);
      font-size: 19px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin: 0;
    }
    .result-date {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.16em;
      color: var(--vesa-faint);
    }
    .podium-row {
      display: grid;
      grid-template-columns: 64px 1fr auto;
      align-items: center;
      gap: 20px;
      padding: 16px 24px;
    }
    .podium-row + .podium-row { border-top: 1px solid var(--vesa-line); }
    .team-name {
      display: block;
      color: var(--vesa-text);
      font-weight: 600;
      margin-bottom: 4px;
    }
    .players {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      color: var(--vesa-dim);
      font-size: 13px;
    }
    .podium-row .amount { font-size: 20px; }
    .giveaways {
      list-style: none;
      margin: 0;
      padding: 14px 24px;
      border-top: 1px solid var(--vesa-line);
      background: var(--vesa-void);
      font-size: 13px;
      color: var(--vesa-dim);
    }
    .giveaways li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .giveaways li + li { margin-top: 6px; }

    @media (max-width: 860px) {
      .podium-row { grid-template-columns: 48px 1fr; }
      .podium-row .amount { grid-column: 2; }
      .modules { grid-template-columns: 1fr; }
      .rung { grid-template-columns: 72px 1fr; }
      .bar { grid-column: 1 / -1; }
      .event-panel { flex-direction: column; align-items: flex-start; }
      .block { padding-top: 56px; }
      .hero { padding-top: 48px; }
    }
  `]
})
export class VtsComponent implements OnInit {
  readonly event: VtsEvent = VTS_EVENTS[0];
  readonly status: VtsEventStatus = vtsEventStatus(this.event);
  readonly eventDate = formatVtsDate(this.event.date);
  readonly discordUrl = VTS_DISCORD_URL;

  readonly results: VtsResult[] = VTS_RESULTS;
  readonly totals = seriesTotals(VTS_RESULTS);
  readonly eventHasResults = VTS_RESULTS.some((r) => r.name === this.event.name);

  readonly formatUsd = formatUsd;
  readonly formatVtsDate = formatVtsDate;
  readonly ordinal = ordinal;

  /** Live count from NEWT's signups; null until loaded or if unavailable. */
  private readonly liveTeams = signal<number | null>(null);

  readonly stats = computed<StatItem[]>(() => {
    const teams = this.liveTeams() ?? this.event.teamsRegistered;
    return [
      { label: 'Event date', value: this.eventDate },
      { label: 'Prize pool', value: this.event.payouts.length ? formatUsd(prizePoolUsd(this.event)) : 'TBA' },
      { label: 'Start time', value: this.event.startTime ?? 'TBA' },
      teams !== null
        ? { label: 'Teams signed up', value: this.event.teamCap ? `${teams} / ${this.event.teamCap}` : teams }
        : { label: 'Entry', value: 'VTS pass' },
    ];
  });

  ngOnInit(): void {
    if (this.status !== 'complete') {
      void this.loadLiveTeams();
    }
  }

  private async loadLiveTeams(): Promise<void> {
    try {
      const response = await fetch(`/api/vts/signups?date=${easternIsoDate(this.event.date)}`);
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as { teams: number | null };
      if (typeof body.teams === 'number') {
        this.liveTeams.set(body.teams);
      }
    } catch {
      // Keep the fallback count from the config.
    }
  }

  readonly seriesStats: StatItem[] = [
    { label: 'Total paid out', value: formatUsd(this.totals.cashUsd) },
    { label: 'Prize money', value: formatUsd(this.totals.placementUsd) },
    { label: 'Giveaways', value: formatUsd(this.totals.giveawayUsd) },
    ...(this.totals.apexCoins
      ? [{ label: 'Apex Coins', value: this.totals.apexCoins.toLocaleString('en-US') }]
      : []),
    { label: 'Events', value: this.totals.events },
  ];

  giveawayValue(g: { cashUsd?: number; apexCoins?: number }): string {
    const parts: string[] = [];
    if (g.cashUsd) {
      parts.push(formatUsd(g.cashUsd));
    }
    if (g.apexCoins) {
      parts.push(`${g.apexCoins.toLocaleString('en-US')} Apex Coins`);
    }
    return parts.join(' + ');
  }

  readonly tiers: PriorityTier[] = [
    { passes: 0, label: 'Not eligible', detail: 'At least one pass holder is required to enter.', weight: 0 },
    { passes: 1, label: 'Eligible', detail: 'Minimum to enter. Lowest priority for a spot.', weight: 34 },
    { passes: 2, label: 'Higher priority', detail: 'Placed ahead of single-pass teams.', weight: 67 },
    { passes: 3, label: 'Top priority', detail: 'Full roster of pass holders. First claim on a spot.', weight: 100 },
  ];
}
