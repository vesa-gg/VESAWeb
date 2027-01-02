import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SIGNUP_QUESTIONS, describeOtherTeam } from '../../admin/application-review';
import { OpenApplicationService } from '../../admin/open-application.service';
import { REVIEW_STATUS_LABELS, type ApplicationReviewStatus } from '../../services/league-application.service';
import { ApplicationQuestionsComponent } from '../league/application-questions.component';
import { ApplicationModalComponent } from './application-modal.component';
import { ChangedValueComponent } from './changed-value.component';
import { ReviewStatusComponent, TeamFlagsComponent } from './team-badges.component';

/**
 * The review modal: a team's full application, its review and its discussion
 * (docs/specs/application-review.md). It shows what the page's
 * OpenApplicationService has open, and always stays on the page, since a save
 * can fail after its application closed.
 */
@Component({
  selector: 'app-application-review',
  imports: [
    NgTemplateOutlet,
    DatePipe,
    FormsModule,
    ApplicationModalComponent,
    ApplicationQuestionsComponent,
    ChangedValueComponent,
    ReviewStatusComponent,
    TeamFlagsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
  templateUrl: './application-review.component.html',
  styleUrls: ['./review-shared.css', './application-review.component.css'],
})
export class ApplicationReviewComponent {
  readonly review = inject(OpenApplicationService);

  readonly statusLabels = REVIEW_STATUS_LABELS;
  readonly reviewStatuses = Object.keys(REVIEW_STATUS_LABELS) as ApplicationReviewStatus[];
  readonly signupQuestions = SIGNUP_QUESTIONS;
  readonly describeOtherTeam = describeOtherTeam;

  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.review.unsaved()) event.preventDefault();
  }

  onCommentKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.review.addComment();
    }
  }
}
