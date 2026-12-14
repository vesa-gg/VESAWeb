import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { MatchDayResults } from '../../models/match-day-results.model';
import { MatchDayTableComponent } from '../match/match-day-table.component';
import { scrimPlayedDate } from '../../models/scrim-file-date';

@Component({
    selector: 'app-scrim-collapsible',
    imports: [MatchDayTableComponent],
    templateUrl: './scrim-collapsible.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './scrim-collapsible.component.css'
})
export class ScrimCollapsibleComponent {
  @Input() file!: string;
  @Input() matchResults!: MatchDayResults;
  expanded = false;

  /** The day the scrims were played, from the filename (see scrimPlayedDate). */
  getScrimDate(file: string): string {
    return scrimPlayedDate(file) ?? file;
  }

  toggleExpand() {
    this.expanded = !this.expanded;
  }
}
