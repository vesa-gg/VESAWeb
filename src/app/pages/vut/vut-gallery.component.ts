import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SectionHeaderComponent } from '../../components/ui';
import { VutCardComponent } from '../../components/vut/vut-card.component';
import { VutPackComponent } from '../../components/vut/vut-pack.component';
import { VutDataService } from '../../services/vut/vut-data.service';
import {
  VUT_AWARDS,
  VUT_STATS,
  VUT_STAT_KEYS,
  VUT_THRESHOLDS,
  VUT_TIERS,
  VutCard,
  VutIndexEntry,
  VutSeasonFile,
  VutTier,
  VutTrack,
} from '../../services/vut/vut-rating';

/**
 * /vut (dev only): every generated VUT card for a track and season, with
 * search, tier filter and a "try a pack" reveal on a random card. For
 * reviewing the card design and rating spread before it goes on profiles.
 */
@Component({
  selector: 'app-vut-gallery',
  standalone: true,
  imports: [FormsModule, SectionHeaderComponent, VutCardComponent, VutPackComponent],
  template: `
    <div class="page">
      <header class="hero">
        <span class="eyebrow">Mock-up · dev only</span>
        <h1>VESA Ultimate Team</h1>
        <p class="lead">
          Season cards built from VESA's real scrim and league stats. Every player who reached the threshold
          gets an Open card (scrims) or a League card each season. Cards are ranked against everyone on the same
          track that season.
        </p>
      </header>

      <div class="controls">
        <div class="tabs" role="tablist">
          <button role="tab" [attr.aria-selected]="track === 'open'" [class.active]="track === 'open'" (click)="setTrack('open')">Open</button>
          <button role="tab" [attr.aria-selected]="track === 'league'" [class.active]="track === 'league'" (click)="setTrack('league')">League</button>
        </div>
        <select [(ngModel)]="season" (ngModelChange)="loadSeason()" aria-label="Season">
          @for (s of seasons; track s.season) {
            <option [value]="s.season">{{ s.label }}{{ s.final ? '' : ' (in progress)' }}</option>
          }
        </select>
        <select [(ngModel)]="tierFilter" (ngModelChange)="shown = pageSize" aria-label="Tier">
          <option value="">All tiers</option>
          <option value="special">Specials</option>
          @for (t of tiers; track t.tier) {
            <option [value]="t.tier">{{ t.label }}</option>
          }
        </select>
        <input type="search" [(ngModel)]="query" (ngModelChange)="shown = pageSize" placeholder="Search players" aria-label="Search players" />
        <button class="btn primary small" (click)="tryPack()" [disabled]="!file?.cards?.length">Try a random pack</button>
      </div>

      @if (file; as f) {
        <div class="spread">
          <span>{{ f.cards.length }} cards</span>
          @for (t of tiers; track t.tier) {
            <span class="spread-item" [attr.data-tier]="t.tier">{{ t.label }} {{ count(t.tier) }}</span>
          }
          <span>{{ f.ineligible.length }} players under the threshold</span>
          @if (!f.final) {
            <span class="live">Season in progress: live preview</span>
          }
        </div>
      }

      @if (packCard) {
        <section class="pack-stage">
          <app-vut-pack [card]="packCard" [seasonLabel]="file?.label ?? ''" (opened)="packOpened = true" />
          <div class="pack-side">
            <p>
              Random card from {{ file?.label }}@if (packOpened) {: <strong>{{ packCard.name }}</strong>}
            </p>
            <button class="btn ghost small" (click)="tryPack()">Another pack</button>
            <button class="btn ghost small" (click)="packCard = null">Close</button>
          </div>
        </section>
      }

      @if (loading) {
        <p class="muted">Loading cards...</p>
      } @else if (!filtered.length) {
        <p class="muted">No cards match.</p>
      } @else {
        <ul class="grid">
          @for (c of filtered.slice(0, shown); track c.id) {
            <li><app-vut-card [card]="c" [seasonLabel]="file?.label ?? ''" /></li>
          }
        </ul>
        @if (filtered.length > shown) {
          <button class="btn ghost more" (click)="shown = shown + pageSize">Show more ({{ filtered.length - shown }} left)</button>
        }
      }

      <section class="explain">
        <app-section-header index="01" title="How cards are rated" />
        <p>
          Each face stat is the player's percentile on one measure among everyone with a card on that track that
          season, mapped onto 40 to 99. OVR is the weighted mean of the six, ranked within the pool and curved so
          that about 35% of cards are Bronze, 30% Silver, 25% Gold and 10% Elite. Awards add 1 to 3.
        </p>
        <table class="table">
          <thead><tr><th>Stat</th><th>Built from</th><th>Weight</th></tr></thead>
          <tbody>
            @for (k of statKeys; track k) {
              <tr><td>{{ stats[k].label }}</td><td>{{ stats[k].source }}</td><td>{{ stats[k].weight * 100 }}%</td></tr>
            }
          </tbody>
        </table>
        <p>
          Eligibility: {{ thresholds.open.minMatches }} scrim matches in an Apex season for an Open card,
          {{ thresholds.league.minSets }} league sets for a League card. Specials:
          @for (a of awards; track a.award; let last = $last) {
            {{ a.label }} (+{{ a.bonus }}){{ last ? '.' : ',' }}
          }
        </p>
      </section>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    .page { max-width: 1240px; margin: 0 auto; padding: 48px 24px 96px; }
    .eyebrow {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--vesa-red);
    }
    h1 {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: clamp(36px, 6vw, 60px);
      text-transform: uppercase;
      line-height: 1;
      margin: 8px 0 12px;
    }
    .lead { color: var(--vesa-dim); max-width: 720px; }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin: 32px 0 12px;
    }
    .tabs { display: inline-flex; border: 1px solid var(--vesa-line-strong); border-radius: 4px; overflow: hidden; }
    .tabs button {
      background: none;
      border: none;
      color: var(--vesa-dim);
      padding: 7px 16px;
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      cursor: pointer;
    }
    .tabs button.active { background: var(--vesa-blue-dim); color: var(--vesa-text); }
    select, input[type='search'] {
      background: var(--vesa-raised);
      color: var(--vesa-text);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 7px 10px;
      font: inherit;
      font-size: 13px;
    }
    input[type='search'] { min-width: 200px; }
    .spread {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 18px;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--vesa-faint);
      margin-bottom: 24px;
    }
    .spread-item[data-tier='bronze'] { color: #c07a4a; }
    .spread-item[data-tier='silver'] { color: #c9d0dc; }
    .spread-item[data-tier='gold'] { color: #f0c35a; }
    .spread-item[data-tier='elite'] { color: #00d4ff; }
    .live { color: #10b981; }
    .pack-stage {
      display: flex;
      gap: 28px;
      align-items: center;
      flex-wrap: wrap;
      padding: 24px;
      margin-bottom: 32px;
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      background: var(--vesa-panel);
    }
    .pack-stage app-vut-pack { width: 270px; }
    .pack-side { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; color: var(--vesa-dim); }
    .grid {
      list-style: none;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
      gap: 22px;
    }
    .muted { color: var(--vesa-dim); }
    .more { margin-top: 24px; }
    .explain { margin-top: 72px; display: grid; gap: 16px; color: var(--vesa-dim); max-width: 820px; }
  `],
})
export class VutGalleryComponent implements OnInit {
  track: VutTrack = 'open';
  season = '';
  seasons: VutIndexEntry[] = [];
  file: VutSeasonFile | null = null;
  loading = true;
  query = '';
  tierFilter: '' | 'special' | VutTier = '';
  readonly pageSize = 24;
  shown = this.pageSize;
  packCard: VutCard | null = null;
  packOpened = false;

  readonly tiers = [...VUT_TIERS].reverse();
  readonly statKeys = VUT_STAT_KEYS;
  readonly stats = VUT_STATS;
  readonly thresholds = VUT_THRESHOLDS;
  readonly awards = VUT_AWARDS;

  constructor(private vut: VutDataService) {}

  ngOnInit(): void {
    this.setTrack('open');
  }

  setTrack(track: VutTrack): void {
    this.track = track;
    this.packCard = null;
    this.vut.seasonsFor(track).subscribe(seasons => {
      this.seasons = seasons;
      // Latest finished season first; the live one is still selectable.
      this.season = (seasons.find(s => s.final) ?? seasons[0])?.season ?? '';
      this.loadSeason();
    });
  }

  loadSeason(): void {
    this.loading = true;
    this.shown = this.pageSize;
    this.packCard = null;
    if (!this.season) {
      this.file = null;
      this.loading = false;
      return;
    }
    this.vut.getSeason(this.track, this.season).subscribe(file => {
      this.file = file;
      this.loading = false;
    });
  }

  get filtered(): VutCard[] {
    const q = this.query.trim().toLowerCase();
    return (this.file?.cards ?? []).filter(c => {
      if (q && !c.name.toLowerCase().includes(q) && !(c.team ?? '').toLowerCase().includes(q)) return false;
      if (this.tierFilter === 'special') return c.awards.length > 0;
      if (this.tierFilter) return c.tier === this.tierFilter;
      return true;
    });
  }

  count(tier: VutTier): number {
    return (this.file?.cards ?? []).filter(c => c.tier === tier).length;
  }

  tryPack(): void {
    const cards = this.file?.cards ?? [];
    if (!cards.length) return;
    // Re-mount the pack so it starts sealed.
    this.packCard = null;
    this.packOpened = false;
    setTimeout(() => (this.packCard = cards[Math.floor(Math.random() * cards.length)]));
  }
}
