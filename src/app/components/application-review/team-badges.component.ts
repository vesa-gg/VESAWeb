import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { flagsOf, type ReviewBoardRow } from '../../admin/application-review';
import { REVIEW_STATUS_LABELS, type ApplicationReviewStatus } from '../../services/league-application.service';

/** A team's review status. */
@Component({
  selector: 'app-review-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="status" [attr.data-status]="status()">{{ labels[status()] }}</span>`,
  styles: [`
    .status {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      padding: 4px 8px;
      border-radius: 4px;
      white-space: nowrap;
      background: var(--vesa-line);
    }
    .status[data-status='accepted'] { background: rgba(46, 204, 113, 0.15); color: #2ecc71; }
    .status[data-status='waitlisted'] { background: rgba(241, 196, 15, 0.15); color: #f1c40f; }
    .status[data-status='rejected'] { background: var(--vesa-red-dim); color: var(--vesa-red-bright); }
  `],
})
export class ReviewStatusComponent {
  readonly status = input.required<ApplicationReviewStatus>();
  readonly labels = REVIEW_STATUS_LABELS;
}

/** What reviewers should know about a team before deciding: always shown with its name. */
@Component({
  selector: 'app-team-flags',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (flag of flags(); track flag.kind) { <span class="flag" [attr.data-flag]="flag.kind">{{ flag.label }}</span> }`,
  styles: [`
    :host { display: flex; flex-wrap: wrap; gap: 4px; }
    :host:empty { display: none; }
    .flag {
      font-size: 11px;
      line-height: 1.5;
      padding: 0 6px;
      border-radius: 3px;
      border: 1px solid var(--vesa-line-strong);
      color: var(--vesa-dim);
    }
    .flag[data-flag='late'], .flag[data-flag='changed'] { color: #f1c40f; border-color: rgba(241, 196, 15, 0.45); }
    .flag[data-flag='request'], .flag[data-flag='two-teams'] { color: var(--vesa-blue); border-color: rgba(61, 155, 255, 0.45); }
    .flag[data-flag='revisit'] { color: var(--vesa-cyan); }
  `],
})
export class TeamFlagsComponent {
  readonly board = input.required<ReviewBoardRow>();
  readonly flags = computed(() => flagsOf(this.board()));
}
