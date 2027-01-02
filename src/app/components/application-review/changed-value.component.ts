import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { FieldValue } from '../../services/league-signup-edit.service';

/** One side of a changed signup field. A player's has a link to their Overstat profile, with its ID: that can be all that changed. */
@Component({
  selector: 'app-changed-value',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // On one line: the tables' cells keep whitespace as it's written.
  template: `@if (player(); as p) {{{ p.text }} · <a [href]="p.overstatUrl" target="_blank" rel="noopener noreferrer" [attr.aria-label]="p.name + ' on Overstat ' + p.overstatId">Overstat {{ p.overstatId }}</a>} @else {{{ value() ?? '—' }}}`,
  styles: `a { color: var(--vesa-blue); }`,
})
export class ChangedValueComponent {
  /** Null when there's no value. */
  readonly value = input.required<FieldValue | null>();
  readonly player = computed(() => {
    const value = this.value();
    return value && typeof value === 'object' ? value : null;
  });
}
