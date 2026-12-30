import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { RouterModule } from '@angular/router';
import type { Column, SheetRow, Sort } from '../../admin/application-sheet';
import { SheetCellComponent } from './sheet-cell.component';
import { TeamFlagsComponent } from './team-badges.component';

export interface SheetScroll {
  left: number;
  top: number;
}

/** One of the review sheets: a row per team. The page decides which rows, in what order. */
@Component({
  selector: 'app-application-sheet',
  imports: [RouterModule, SheetCellComponent, TeamFlagsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #scroller class="scroller" tabindex="0" role="region" aria-label="Applications">
      <table>
        <thead>
          <tr>
            <th scope="col" class="team" [attr.aria-sort]="ariaSort('name')">
              <button type="button" (click)="sortBy.emit('name')">Team{{ arrow('name') }}</button>
            </th>
            <th scope="col" class="pick"><span>Compare</span></th>
            @for (column of columns(); track column.key) {
              <th scope="col" [class.question]="column.question" [attr.data-column]="column.key" [attr.aria-sort]="ariaSort(column.key)">
                @if (column.sort) {
                  <button type="button" (click)="sortBy.emit(column.key)"><span class="heading" [attr.title]="column.question ? column.label : null">{{ column.label }}</span>{{ arrow(column.key) }}</button>
                } @else {
                  <span>{{ column.label }}</span>
                }
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.board.teamId) {
            @let id = row.board.teamId;
            <tr [class.picked]="picks().includes(id)" [class.last-ticked]="lastTicked() === id" [class.expanded]="expanded().has(id)">
              <th scope="row" class="team">
                <a class="open" [attr.data-team]="id" [routerLink]="[]" [queryParams]="{ season: seasonId(), team: id }" [state]="{ overPage: true }">{{ row.board.teamName }}</a>
                <app-team-flags [board]="row.board" />
              </th>
              <td class="pick">
                <label>
                  <input type="checkbox" [checked]="picks().includes(id)" (change)="pick.emit({ teamId: id, on: $any($event.target).checked })"
                    [attr.aria-label]="'Compare ' + row.board.teamName" />
                </label>
              </td>
              @for (column of columns(); track column.key) {
                <td [attr.data-column]="column.key">
                  <app-sheet-cell [row]="row" [column]="column" [expanded]="expanded().has(id)" [onlyMine]="onlyMine()"
                    [myDiscordId]="myDiscordId()" (toggle)="toggleRow.emit(id)" />
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styleUrl: './application-sheet.css',
  styles: [`
    /* What's left under the site header and the Compare bar, so the headings and the bar both stay in view. */
    .scroller { max-height: calc(100vh - 176px); min-height: 340px; }
    thead button { background: none; border: none; width: 100%; padding: 9px 11px; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    thead button:hover { color: var(--vesa-text); }
    /* Some questions are long: two lines here, all of it on hover and to a screen reader. */
    .question .heading { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
    thead th[aria-sort] { color: var(--vesa-text); }
    .open { color: var(--vesa-blue); font-weight: 600; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
    .open:hover { color: var(--vesa-text); }
    app-team-flags { margin-top: 5px; }
    .pick { width: 64px; text-align: center; }
    .pick label { display: block; padding: 6px; cursor: pointer; }
    .pick input { width: 17px; height: 17px; accent-color: var(--vesa-blue); cursor: pointer; }
    tr.picked > * { background: #101a2c; }
    tr.last-ticked > * { border-bottom: 2px solid var(--vesa-blue); }
    tbody tr:hover > * { background: #14141f; }
    td[data-column='comments'] { min-width: 260px; max-width: 340px; }
    td[data-column='note'], td[data-column='conflicts'], td[data-column='experience'], td[data-column='anythingElse'], td[data-column^='answer:'] { min-width: 180px; max-width: 260px; }
    td[data-column='roster'], td[data-column^='player'], td[data-column='previousTeams'], td[data-column='ranks'], td[data-column='platforms'], td[data-column='overstat'] { min-width: 170px; }
  `],
})
export class ApplicationSheetComponent {
  readonly rows = input.required<SheetRow[]>();
  readonly columns = input.required<Column[]>();
  readonly sort = input.required<Sort>();
  readonly picks = input.required<string[]>();
  /** The last of the ticked teams moved to the top, to draw a line under. */
  readonly lastTicked = input<string | null>(null);
  readonly expanded = input.required<ReadonlySet<string>>();
  readonly onlyMine = input(false);
  readonly myDiscordId = input<string | null>(null);
  readonly seasonId = input<string | null>(null);

  readonly sortBy = output<string>();
  readonly pick = output<{ teamId: string; on: boolean }>();
  readonly toggleRow = output<string>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  ariaSort(key: string): 'ascending' | 'descending' | null {
    if (this.sort().key !== key) return null;
    return this.sort().direction === 1 ? 'ascending' : 'descending';
  }

  arrow(key: string): string {
    if (this.sort().key !== key) return '';
    return this.sort().direction === 1 ? ' ↑' : ' ↓';
  }

  scrollPosition(): SheetScroll {
    const { scrollLeft, scrollTop } = this.scroller().nativeElement;
    return { left: scrollLeft, top: scrollTop };
  }

  scrollTo({ left, top }: SheetScroll): void {
    this.scroller().nativeElement.scrollLeft = left;
    this.scroller().nativeElement.scrollTop = top;
  }

  focusTeam(teamId: string): void {
    const links = this.host.nativeElement.querySelectorAll<HTMLElement>('a.open');
    // A filter can have left the team out since.
    ([...links].find((link) => link.dataset['team'] === teamId) ?? this.scroller().nativeElement).focus({ preventScroll: true });
  }
}
