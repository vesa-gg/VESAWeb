import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { LeagueMember, LeagueMembersService } from '../../services/league-members.service';

/**
 * Picks one League Discord member: a search box with a dropdown of matches,
 * then the picked member as a chip with a Change button. Emits the picked
 * member, or null when it's cleared.
 *
 * The search box is an ARIA combobox: arrow keys move through the matches,
 * Enter picks the highlighted one and Escape closes the list.
 */
@Component({
  selector: 'app-league-member-picker',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (member; as picked) {
      <div class="player-chip">
        <img [src]="picked.avatarUrl" class="chip-avatar" alt="" />
        <span class="chip-name">{{ picked.displayName }}</span>
        @if (picked.username) {
          <span class="chip-username">&#64;{{ picked.username }}</span>
        }
        <button #changeButton type="button" class="chip-clear" (click)="clear()"
          [attr.aria-label]="'Change ' + picked.displayName">Change</button>
      </div>
    } @else {
      <div class="autocomplete-wrap">
        <input #searchInput [id]="inputId" type="text" [value]="query"
          placeholder="Discord username, League server nickname, or user ID" class="input" autocomplete="off"
          role="combobox" aria-autocomplete="list"
          [attr.aria-expanded]="dropdownVisible && results.length > 0"
          [attr.aria-controls]="listboxId"
          [attr.aria-activedescendant]="dropdownVisible && activeIndex >= 0 ? optionId(activeIndex) : null"
          (input)="onInput($any($event.target).value)"
          (keydown)="onKeydown($event)"
          (blur)="focused = false; scheduleHide()"
          (focus)="onFocus()" />
        @if (dropdownVisible) {
          <div class="search-dropdown" [id]="listboxId" role="listbox" aria-label="League Discord members">
            @for (m of results; track m.discordId; let i = $index) {
              <div class="search-result" role="option" [id]="optionId(i)"
                [class.active]="i === activeIndex" [attr.aria-selected]="i === activeIndex"
                (mousedown)="$event.preventDefault(); pick(m)" (mouseenter)="activeIndex = i">
                <img [src]="m.avatarUrl" class="result-avatar" alt="" />
                <span class="result-name">{{ m.displayName }}</span>
                <span class="result-username">&#64;{{ m.username }}</span>
              </div>
            } @empty {
              @if (searchError) {
                <div class="search-empty search-error" role="alert">{{ searchError }}</div>
              } @else {
                <div class="search-empty" role="status">
                  No League Discord member matches. Search finds Discord usernames (the &#64;name) and League server
                  nicknames, not display names, so try one of those or paste their Discord user ID. Every player must
                  have joined the League Discord.
                </div>
              }
            }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .input {
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
      color: var(--vesa-text);
      font-size: 0.93rem;
      width: 100%;
      box-sizing: border-box;
      transition: border-color 0.15s, background 0.15s;
      font-family: inherit;
    }
    .input:focus { outline: none; border-color: var(--vesa-blue); background: var(--vesa-blue-dim); }
    .input::placeholder { color: var(--vesa-faint); }

    .autocomplete-wrap { position: relative; }
    .search-dropdown {
      position: absolute;
      top: calc(100% + 4px);
      left: 0; right: 0;
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-blue);
      border-radius: 4px;
      overflow: hidden;
      z-index: 100;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    }
    .search-result {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0.6rem 0.9rem;
      cursor: pointer;
      transition: background 0.12s;
      border-bottom: 1px solid var(--vesa-line);
    }
    .search-result:last-child { border-bottom: none; }
    .search-result:hover, .search-result.active { background: var(--vesa-blue-dim); }
    .result-avatar { width: 22px; height: 22px; border-radius: 50%; }
    .result-name { font-size: 0.92rem; color: var(--vesa-text); flex: 1; }
    .search-empty { padding: 10px 12px; font-size: 13px; color: var(--vesa-faint); }
    .search-error { color: var(--vesa-red); }

    .player-chip {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      background: var(--vesa-blue-dim);
      border: 1px solid rgba(61, 155, 255, 0.35);
      border-radius: 4px;
      padding: 0.35rem 0.5rem;
      width: fit-content;
      max-width: 100%;
    }
    .chip-avatar {
      width: 2rem;
      height: 2rem;
      border-radius: 50%;
      object-fit: cover;
      flex-shrink: 0;
    }
    .chip-name {
      font-size: 0.95rem;
      font-weight: 600;
      color: var(--vesa-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chip-username, .result-username { color: var(--vesa-faint); font-family: var(--font-mono); font-size: 11px; }
    .chip-clear {
      background: transparent;
      border: 1px solid var(--vesa-line-strong);
      border-radius: 3px;
      color: var(--vesa-dim);
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      padding: 0.25rem 0.65rem;
      cursor: pointer;
      transition: border-color 0.15s, color 0.15s;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .chip-clear:hover { border-color: var(--vesa-red); color: var(--vesa-red); }
  `],
})
export class LeagueMemberPickerComponent implements OnDestroy {
  private readonly leagueMembersService = inject(LeagueMembersService);

  /** The picked member, or null to show the search box. */
  @Input() member: LeagueMember | null = null;
  /** id for the search box, so a label can point at it. */
  @Input() inputId = '';
  @Output() memberChange = new EventEmitter<LeagueMember | null>();

  query = '';
  results: LeagueMember[] = [];
  /** Why the last search failed; null when it worked, even with no matches. */
  searchError: string | null = null;
  dropdownVisible = false;
  /** Whether the search box has focus; a search that returns after blur stays closed. */
  focused = false;
  /** The highlighted match for keyboard picking; -1 when none is. */
  activeIndex = -1;

  private static nextId = 0;
  readonly listboxId = `league-member-results-${LeagueMemberPickerComponent.nextId++}`;

  @ViewChild('searchInput') private searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('changeButton') private changeButton?: ElementRef<HTMLButtonElement>;

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchSub: Subscription | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  onInput(value: string) {
    this.cancelSearch();
    this.query = value;
    // Drop the last query's matches at once, so Enter can't pick one of them
    // while this query's search is still on its way.
    this.results = [];
    this.activeIndex = -1;
    this.searchError = null;
    this.dropdownVisible = false;
    if (value.trim().length < 2) return;
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.searchSub = this.leagueMembersService.search(value).subscribe({
        next: members => {
          // Drop results for a query that has since changed.
          if (this.query !== value) return;
          this.results = members;
          this.activeIndex = members.length > 0 ? 0 : -1;
          this.searchError = null;
          // Only open over the form while the box has focus; focusing it
          // again shows these results without searching again.
          this.dropdownVisible = this.focused;
        },
        error: (err: Error) => {
          if (this.query !== value) return;
          this.results = [];
          this.activeIndex = -1;
          this.searchError = err.message;
          this.dropdownVisible = this.focused;
        },
      });
    }, 250);
  }

  optionId(index: number): string {
    return `${this.listboxId}-${index}`;
  }

  onKeydown(event: KeyboardEvent) {
    const count = this.results.length;
    switch (event.key) {
      case 'ArrowDown':
        if (count === 0) return;
        event.preventDefault();
        this.dropdownVisible = true;
        this.activeIndex = (this.activeIndex + 1) % count;
        this.scrollActiveIntoView();
        break;
      case 'ArrowUp':
        if (count === 0) return;
        event.preventDefault();
        this.dropdownVisible = true;
        this.activeIndex = this.activeIndex <= 0 ? count - 1 : this.activeIndex - 1;
        this.scrollActiveIntoView();
        break;
      case 'Enter': {
        const member = this.dropdownVisible ? this.results[this.activeIndex] : undefined;
        // Enter with no match highlighted must not submit the signup form.
        event.preventDefault();
        if (member) this.pick(member);
        break;
      }
      case 'Escape':
        if (this.dropdownVisible) {
          event.preventDefault();
          this.dropdownVisible = false;
        }
        break;
    }
  }

  private scrollActiveIntoView() {
    setTimeout(() => document.getElementById(this.optionId(this.activeIndex))?.scrollIntoView({ block: 'nearest' }));
  }

  onFocus() {
    this.focused = true;
    // Back within the blur delay: keep the list instead of letting it close.
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    this.dropdownVisible = this.results.length > 0 || !!this.searchError;
  }

  /** Hide on blur, a moment later so a click on a result still lands. */
  scheduleHide() {
    this.hideTimer = setTimeout(() => (this.dropdownVisible = false), 150);
  }

  pick(member: LeagueMember) {
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
    // A search still running mustn't bring its matches back after Change.
    this.cancelSearch();
    this.query = '';
    this.dropdownVisible = false;
    this.results = [];
    this.activeIndex = -1;
    this.memberChange.emit(member);
    // Keep focus in the picker: the chip's Change button replaces the input.
    setTimeout(() => this.changeButton?.nativeElement.focus());
  }

  clear() {
    this.query = '';
    this.memberChange.emit(null);
    setTimeout(() => this.searchInput?.nativeElement.focus());
  }

  private cancelSearch() {
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.searchSub?.unsubscribe();
    this.searchSub = null;
  }

  ngOnDestroy() {
    this.cancelSearch();
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
  }
}
