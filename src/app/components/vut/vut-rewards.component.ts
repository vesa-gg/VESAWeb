import { ChangeDetectionStrategy, Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { VutDataService, VutPlayerSeason } from '../../services/vut/vut-data.service';
import { VutTrack } from '../../services/vut/vut-rating';
import { VutCardComponent } from './vut-card.component';
import { VutPackComponent } from './vut-pack.component';
import { VutCollectionComponent } from './vut-collection.component';

interface TrackView {
  track: VutTrack;
  title: string;
  seasons: VutPlayerSeason[];
  selected: string;
}

/**
 * "Season rewards" on a player profile: one VUT card per track (Open for
 * scrims, League) for the chosen season, plus that season's Card
 * Collection. The profile's owner opens sealed packs; visitors see opened
 * cards. On dev builds anyone can preview the unbox, so the flow can be
 * tested without the right account.
 */
@Component({
  selector: 'app-vut-rewards',
  standalone: true,
  imports: [FormsModule, VutCardComponent, VutPackComponent, VutCollectionComponent],
  template: `
    @if (loading) {
      <p class="muted">Loading cards...</p>
    } @else if (!tracks.length) {
      <p class="muted">
        @if (isOwner) {
          No VUT cards yet. Play {{ minScrim }} scrim matches in an Apex season, or {{ minSets }} league sets,
          to earn one.
        } @else {
          No VUT cards yet.
        }
      </p>
    } @else {
      <div class="tracks">
        @for (t of tracks; track t.track) {
          @if (current(t); as s) {
            <section class="track-panel">
              <header class="track-head">
                <div>
                  <span class="eyebrow">{{ t.title }}</span>
                  <h3>{{ s.entry.label }}</h3>
                  @if (!s.entry.final) {
                    <span class="live">Live preview · season in progress</span>
                  }
                </div>
                @if (t.seasons.length > 1) {
                  <label class="season-pick">
                    <span class="sr-only">Season</span>
                    <select [(ngModel)]="t.selected" (ngModelChange)="previewing.delete(t.track)">
                      @for (o of t.seasons; track o.entry.season) {
                        <option [value]="o.entry.season">{{ o.entry.label }}{{ o.card ? '' : ' (no card)' }}</option>
                      }
                    </select>
                  </label>
                }
              </header>

              @if (s.card; as card) {
                <div class="card-row">
                  <div class="card-slot">
                    @if (showPack(card.id, t.track)) {
                      <app-vut-pack
                        [card]="card"
                        [avatarUrl]="avatarUrl"
                        [seasonLabel]="s.entry.label"
                        (opened)="onOpened($event, t.track)"
                      />
                    } @else {
                      <app-vut-card [card]="card" [avatarUrl]="avatarUrl" [seasonLabel]="s.entry.label" />
                    }
                  </div>
                  <div class="card-actions">
                    @if (!showPack(card.id, t.track)) {
                      <p class="hint">Click the card to flip it for the season numbers behind each rating.</p>
                      <button class="btn ghost small" (click)="copyLink()">{{ copied ? 'Link copied' : 'Copy profile link' }}</button>
                    } @else if (isOwner) {
                      <p class="hint">Your {{ t.title.toLowerCase() }} for {{ s.entry.label }} is ready to open.</p>
                    }
                    @if (devTools && ((isOwner && opened(card.id)) || (!isOwner && !previewing.has(t.track)))) {
                      <div class="dev">
                        <span class="dev-tag">Dev</span>
                        @if (isOwner && opened(card.id)) {
                          <button class="btn ghost small" (click)="reseal(card.id)">Re-seal pack</button>
                        }
                        @if (!isOwner && !previewing.has(t.track)) {
                          <button class="btn ghost small" (click)="previewing.add(t.track)">Preview the unbox</button>
                        }
                      </div>
                    }
                  </div>
                </div>

                @if (!showPack(card.id, t.track)) {
                  <div class="collection">
                    <h4>Card Collection · {{ s.entry.label }}</h4>
                    <app-vut-collection [card]="card" />
                  </div>
                }
              } @else if (s.shortfall; as sf) {
                <p class="muted">
                  @if (isOwner) {
                    No card this season: you played {{ sf.matches }} matches over {{ sf.sets }}
                    {{ t.track === 'open' ? 'scrim nights' : 'sets' }}.
                    @if (sf.needMatches) { {{ sf.needMatches }} more matches would have earned one. }
                    @if (sf.needSets) { {{ sf.needSets }} more sets would have earned one. }
                  } @else {
                    No card this season.
                  }
                </p>
              }
            </section>
          }
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host { display: block; }
    .muted { color: var(--vesa-dim); font-size: 14px; }
    .tracks { display: grid; gap: 28px; }
    .track-panel {
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      background: var(--vesa-panel);
      padding: 20px;
    }
    .track-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 18px;
    }
    .eyebrow {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--vesa-blue);
    }
    h3 {
      font-family: var(--font-display);
      font-weight: 600;
      font-size: 22px;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    h4 {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-dim);
      font-weight: 500;
      margin-bottom: 12px;
    }
    .live {
      display: inline-block;
      margin-top: 4px;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #10b981;
    }
    select {
      background: var(--vesa-raised);
      color: var(--vesa-text);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 6px 10px;
      font: inherit;
      font-size: 13px;
    }
    .card-row {
      display: flex;
      gap: 28px;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .card-slot { width: 270px; max-width: 100%; }
    .card-actions {
      flex: 1;
      min-width: 200px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
    }
    .hint { color: var(--vesa-dim); font-size: 14px; }
    .dev {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 8px;
      border-top: 1px dashed var(--vesa-line-strong);
    }
    .dev-tag {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .collection {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid var(--vesa-line);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `],
})
export class VutRewardsComponent implements OnChanges {
  @Input() overstatId: string | null | undefined = null;
  @Input() playerName: string | null | undefined = null;
  @Input() avatarUrl: string | null = null;
  @Input() isOwner = false;

  loading = true;
  tracks: TrackView[] = [];
  /** Tracks where a non-owner asked to preview the unbox (dev builds). */
  previewing = new Set<VutTrack>();
  copied = false;
  readonly devTools = !environment.production;
  readonly minScrim = 12;
  readonly minSets = 3;

  constructor(private vut: VutDataService) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['overstatId'] || changes['playerName']) this.load();
  }

  private load(): void {
    if (!this.overstatId && !this.playerName) {
      this.loading = false;
      this.tracks = [];
      return;
    }
    this.loading = true;
    this.vut.playerSeasons({ overstatId: this.overstatId, name: this.playerName }).subscribe(seasons => {
      const build = (track: VutTrack, title: string): TrackView | null => {
        const list = seasons.filter(s => s.entry.track === track);
        if (!list.length) return null;
        // Default to the latest finished season with a card, else the latest one.
        const pick = list.find(s => s.entry.final && s.card) ?? list.find(s => s.card) ?? list[0];
        return { track, title, seasons: list, selected: pick.entry.season };
      };
      this.tracks = [build('open', 'Open card'), build('league', 'League card')].filter(
        (t): t is TrackView => t !== null,
      );
      this.loading = false;
    });
  }

  current(t: TrackView): VutPlayerSeason | null {
    return t.seasons.find(s => s.entry.season === t.selected) ?? null;
  }

  opened(cardId: string): boolean {
    return this.vut.isOpened(cardId);
  }

  showPack(cardId: string, track: VutTrack): boolean {
    if (this.isOwner) return !this.vut.isOpened(cardId);
    return this.previewing.has(track);
  }

  onOpened(cardId: string, track: VutTrack): void {
    if (this.isOwner) this.vut.markOpened(cardId);
    this.previewing.delete(track);
  }

  reseal(cardId: string): void {
    this.vut.reseal(cardId);
  }

  copyLink(): void {
    navigator.clipboard?.writeText(globalThis.location?.href ?? '').then(() => {
      this.copied = true;
      setTimeout(() => (this.copied = false), 2000);
    });
  }
}
