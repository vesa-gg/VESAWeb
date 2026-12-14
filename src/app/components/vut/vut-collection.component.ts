import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { legendDisplayName } from '../../models/legend-bans';
import { VutCard } from '../../services/vut/vut-rating';
import { VutCollection, sampleCollection } from '../../services/vut/vut-sample-collection';

/**
 * Season Card Collection: one medallion per opponent the player eliminated,
 * stamped with the count. Until VESA records eliminations (killer and
 * victim), this shows a clearly labelled SAMPLE built from the card id.
 */
@Component({
  selector: 'app-vut-collection',
  standalone: true,
  template: `
    @if (collection; as c) {
      <div class="sample-banner" role="note">
        <span class="sample-tag">Sample data</span>
        VESA's match files don't record who eliminated whom yet, so these medallions,
        names and counts are made up to preview the design.
      </div>

      <div class="summary">
        <div><span class="num">{{ c.uniqueEliminated }}</span><span class="lbl">Players eliminated</span></div>
        <div><span class="num">{{ c.totalEliminations }}</span><span class="lbl">Total eliminations</span></div>
        <div><span class="num">{{ c.eliteCount }}</span><span class="lbl">Elite medallions</span></div>
        @if (c.mostHunted; as m) {
          <div><span class="num">×{{ m.count }}</span><span class="lbl">Most hunted · {{ m.victimName }}</span></div>
        }
        @if (c.nemesis; as n) {
          <div><span class="num">×{{ n.count }}</span><span class="lbl">Nemesis · {{ n.name }}</span></div>
        }
      </div>

      <ul class="grid">
        @for (m of c.medallions; track m.victimName) {
          <li class="medallion" [attr.data-tier]="m.victimTier ?? 'unrated'">
            <div class="coin">
              <span class="coin-initials">{{ initials(m.victimName) }}</span>
              <span class="coin-ovr">{{ m.victimOvr ?? '—' }}</span>
              <span class="count">×{{ m.count }}</span>
            </div>
            <span class="victim">{{ m.victimName }}</span>
            <span class="meta">{{ m.victimTier ? legend(m.legend) : 'Unrated' }}</span>
          </li>
        }
      </ul>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host { display: block; }
    .sample-banner {
      border: 1px dashed var(--vesa-line-strong);
      border-radius: 6px;
      padding: 10px 14px;
      font-size: 13px;
      color: var(--vesa-dim);
      margin-bottom: 16px;
    }
    .sample-tag {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-red);
      margin-right: 8px;
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 28px;
      margin-bottom: 20px;
    }
    .summary div { display: flex; flex-direction: column; }
    .num {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 20px;
      color: var(--vesa-text);
    }
    .lbl {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .grid {
      list-style: none;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
      gap: 18px 12px;
    }
    .medallion {
      --rim: #62627a;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      text-align: center;
      min-width: 0;
    }
    .medallion[data-tier='bronze'] { --rim: #c07a4a; }
    .medallion[data-tier='silver'] { --rim: #c9d0dc; }
    .medallion[data-tier='gold'] { --rim: #f0c35a; }
    .medallion[data-tier='elite'] { --rim: #00d4ff; }
    .coin {
      position: relative;
      width: 76px;
      height: 76px;
      border-radius: 50%;
      border: 3px solid var(--rim);
      background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--rim) 30%, transparent), var(--vesa-panel) 72%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1;
    }
    .medallion[data-tier='elite'] .coin { box-shadow: 0 0 14px color-mix(in srgb, var(--rim) 45%, transparent); }
    .coin-initials {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 22px;
      color: var(--vesa-text);
    }
    .coin-ovr {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--rim);
      margin-top: 3px;
    }
    .count {
      position: absolute;
      right: -8px;
      bottom: -4px;
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: 12px;
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--vesa-red);
      color: #fff;
    }
    .victim {
      font-size: 13px;
      color: var(--vesa-text);
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .meta {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--vesa-faint);
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
  `],
})
export class VutCollectionComponent implements OnChanges {
  @Input({ required: true }) card!: VutCard;
  collection: VutCollection | null = null;

  ngOnChanges(): void {
    this.collection = this.card ? sampleCollection(this.card) : null;
  }

  initials(name: string): string {
    return name.replace(/^Sample\s+/, '').slice(0, 2).toUpperCase();
  }

  legend(id: string): string {
    return legendDisplayName(id);
  }
}
