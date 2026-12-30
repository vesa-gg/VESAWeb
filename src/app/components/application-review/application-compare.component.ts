import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import type { Column, SheetRow } from '../../admin/application-sheet';
import { SheetCellComponent } from './sheet-cell.component';
import { TeamFlagsComponent } from './team-badges.component';

/** The ticked teams side by side: a column per team. */
@Component({
  selector: 'app-application-compare',
  imports: [RouterModule, SheetCellComponent, TeamFlagsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scroller" tabindex="0" role="region" aria-label="Teams side by side">
      <table [style.min-width.px]="190 + rows().length * 230">
        <thead>
          <tr>
            <td class="team"></td>
            @for (row of rows(); track row.board.teamId) {
              <th scope="col">
                <a class="open" [attr.data-team]="row.board.teamId" [routerLink]="[]" [state]="{ overPage: true }"
                  [queryParams]="{ season: seasonId(), team: row.board.teamId, compare: 1 }">{{ row.board.teamName }}</a>
                <app-team-flags [board]="row.board" />
                <button type="button" class="remove" [attr.aria-label]="'Remove ' + row.board.teamName + ' from the comparison'" (click)="remove.emit(row.board.teamId)">Remove</button>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (column of columns(); track column.key) {
            <tr>
              <th scope="row" class="team">{{ column.label }}</th>
              @for (row of rows(); track row.board.teamId) {
                <td>
                  <app-sheet-cell [row]="row" [column]="column" [expanded]="expanded().has(row.board.teamId)" [onlyMine]="onlyMine()"
                    [myDiscordId]="myDiscordId()" (toggle)="toggle(row.board.teamId)" />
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
    .scroller { max-height: calc(100vh - 176px); min-height: 340px; }
    thead th, thead td { padding: 11px; vertical-align: top; white-space: normal; position: sticky; top: 0; background: #171726; }
    /* Every team the same width. */
    table { table-layout: fixed; }
    tbody .team { color: var(--vesa-dim); font-weight: 600; background: #171726; }
    .open { color: var(--vesa-blue); font-size: 16px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
    app-team-flags { margin-top: 5px; }
    .remove { display: block; background: none; border: none; padding: 4px 0 0; color: var(--vesa-dim); font: inherit; font-size: 12px; cursor: pointer; }
    .remove:hover { color: var(--vesa-text); text-decoration: underline; }
    .team, thead .team { width: 190px; box-sizing: border-box; overflow-wrap: anywhere; }
    @media (max-width: 700px) { .team, thead .team { width: 118px; } }
  `],
})
export class ApplicationCompareComponent {
  readonly rows = input.required<SheetRow[]>();
  readonly columns = input.required<Column[]>();
  readonly onlyMine = input(false);
  readonly myDiscordId = input<string | null>(null);
  readonly seasonId = input<string | null>(null);
  readonly remove = output<string>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly expanded = signal<ReadonlySet<string>>(new Set());

  focusTeam(teamId: string): void {
    const links = this.host.nativeElement.querySelectorAll<HTMLElement>('a.open');
    // A link in the application can have led to a team that isn't here.
    const target = [...links].find((link) => link.dataset['team'] === teamId) ?? this.host.nativeElement.querySelector<HTMLElement>('.scroller');
    target?.focus({ preventScroll: true });
  }

  toggle(teamId: string): void {
    this.expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(teamId)) next.add(teamId);
      return next;
    });
  }
}
