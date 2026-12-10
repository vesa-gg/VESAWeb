import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';

export interface SortOption {
  value: string;
  label: string;
}

/**
 * Leaderboard toolbar: name search plus a segmented "order by" control.
 * Emits the raw values; the page owns filtering and ordering.
 */
@Component({
  selector: 'app-player-filters',
  standalone: true,
  template: `
    <div class="toolbar">
      <label class="search">
        <span class="sr-only">Search players by name</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="16.5" y1="16.5" x2="21" y2="21" />
        </svg>
        <input
          type="search"
          placeholder="Search players"
          autocomplete="off"
          spellcheck="false"
          [value]="searchTerm"
          (input)="onSearchChange($event)"
        >
      </label>

      <div class="sort" role="group" aria-label="Order by">
        <span class="sort-label" aria-hidden="true">Order by</span>
        @for (opt of options; track opt.value) {
          <button
            type="button"
            [class.active]="opt.value === sortBy"
            [attr.aria-pressed]="opt.value === sortBy"
            (click)="select(opt.value)"
          >{{ opt.label }}</button>
        }
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host {
      display: block;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
    }
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }

    .search {
      position: relative;
      display: flex;
      align-items: center;
      flex: 0 1 300px;
      min-width: 220px;
      color: var(--vesa-faint);
    }
    .search svg {
      position: absolute;
      left: 12px;
      pointer-events: none;
    }
    .search input {
      width: 100%;
      padding: 10px 12px 10px 34px;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      color: var(--vesa-text);
      font-family: var(--font-mono);
      font-size: 13px;
      letter-spacing: 0.02em;
      transition: border-color 0.15s;
    }
    .search input::placeholder {
      color: var(--vesa-dim);
    }
    .search input:focus {
      outline: none;
      border-color: var(--vesa-blue);
    }
    .search:focus-within {
      color: var(--vesa-blue);
    }

    .sort {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
    }
    .sort-label {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--vesa-dim);
      margin-right: 8px;
    }
    .sort button {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      padding: 7px 12px;
      background: transparent;
      color: var(--vesa-dim);
      border: 1px solid var(--vesa-line);
      border-radius: 3px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
    }
    .sort button:hover {
      color: var(--vesa-text);
      border-color: var(--vesa-line-strong);
    }
    .sort button.active {
      color: var(--vesa-blue);
      border-color: var(--vesa-blue);
      background: var(--vesa-blue-dim);
    }

    @media (max-width: 640px) {
      .search {
        flex: 1 1 100%;
      }
      .sort-label {
        flex-basis: 100%;
        margin-bottom: 4px;
      }
    }
  `]
})
export class PlayerFiltersComponent {
  @Input() searchTerm = '';
  @Input() sortBy = 'elo';
  @Output() sortChange = new EventEmitter<string>();
  @Output() searchChange = new EventEmitter<string>();

  readonly options: SortOption[] = [
    { value: 'elo', label: 'Rating' },
    { value: 'kills', label: 'Kills' },
    { value: 'averageKills', label: 'K/G' },
    { value: 'winRate', label: 'Win %' },
    { value: 'gamesPlayed', label: 'Games' },
  ];

  select(value: string): void {
    if (value !== this.sortBy) {
      this.sortChange.emit(value);
    }
  }

  onSearchChange(event: Event): void {
    this.searchChange.emit((event.target as HTMLInputElement).value);
  }
}
