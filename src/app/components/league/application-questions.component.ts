import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ApplicationQuestion,
  ApplicationSection,
  LeagueApplicationAnswers,
  answerProblem,
  visibleQuestions,
} from '../../services/league-application.service';

/**
 * Renders one section of a league application from its questions (stored in
 * Nhost). Follow-up questions appear only when their condition is met. In
 * edit mode answers are changed in place on `answers` and `changed` fires
 * after every edit; with `readonly` it shows the answers as text. With
 * `showErrors` (after the person tried to continue) each question that still
 * needs an answer says so.
 */
@Component({
  selector: 'app-application-questions',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @for (q of visibleQuestions(); track q.key) {
      <div class="field-group" [class.follow-up]="q.showIf" [class.readonly]="readonly" [id]="'q-' + q.key" tabindex="-1">
        <label class="question" [attr.for]="!readonly && q.type === 'text' ? 'app-' + q.key : null" [id]="'label-' + q.key">
          {{ q.label }}
          @if (!readonly) {
            @if (q.required) {
              <span class="required">*</span>
            } @else {
              <span class="optional">optional</span>
            }
          }
        </label>
        @if (q.help && !readonly) {
          <span class="field-hint">{{ q.help }}</span>
        }

        @if (readonly) {
          <p class="answer">{{ answerText(q) || 'No answer' }}</p>
          @if (canComment) {
            <button type="button" class="comment-on" [attr.aria-label]="'Comment on: ' + q.label" (click)="commentOn.emit(q.label)">Comment on this</button>
          }
        } @else {
          @switch (q.type) {
            @case ('text') {
              <textarea
                [id]="'app-' + q.key"
                class="input"
                [rows]="(q.maxLength ?? 0) > 200 ? 4 : 1"
                [attr.maxlength]="q.maxLength"
                [ngModel]="textAnswer(q.key)"
                (ngModelChange)="set(q.key, $event)"
                [name]="'app-' + q.key"
              ></textarea>
              @if (q.maxLength) {
                <span class="char-count">{{ textAnswer(q.key).length }} / {{ q.maxLength }}</span>
              }
            }
            @case ('choice') {
              <div class="options" role="radiogroup" [attr.aria-labelledby]="'label-' + q.key">
                @for (o of q.options ?? []; track o.value) {
                  <label class="option">
                    <input
                      type="radio"
                      [name]="'app-' + q.key"
                      [value]="o.value"
                      [checked]="answers[q.key] === o.value"
                      (change)="set(q.key, o.value)"
                    />
                    <span>{{ o.label }}</span>
                  </label>
                }
              </div>
            }
            @case ('multi') {
              <div class="options" role="group" [attr.aria-labelledby]="'label-' + q.key">
                @for (o of q.options ?? []; track o.value) {
                  <label class="option">
                    <input
                      type="checkbox"
                      [checked]="isPicked(q.key, o.value)"
                      (change)="toggle(q, o.value, $any($event.target).checked)"
                    />
                    <span>{{ o.label }}</span>
                  </label>
                }
              </div>
            }
          }
          @if (showErrors && problem(q); as message) {
            <span class="field-error" [id]="'err-' + q.key">{{ message }}</span>
          }
        }
      </div>
    }
  `,
  // Styles are scoped to this component, so the field styles the signup page
  // defines for its own inputs don't reach these; they're repeated here.
  styles: [`
    .field-group { display: flex; flex-direction: column; gap: 0.4rem; margin-bottom: 1.25rem; }
    .field-group:focus { outline: none; }
    .field-error { font-size: 0.76rem; color: var(--vesa-red); line-height: 1.5; }
    .question { font-size: 0.95rem; line-height: 1.5; color: var(--vesa-text); }
    .required { color: var(--vesa-red); margin-left: 2px; }
    .field-hint { font-size: 0.76rem; color: var(--vesa-faint); line-height: 1.5; }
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
    .follow-up { border-left: 2px solid var(--vesa-line); padding-left: 14px; }
    .optional {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      margin-left: 6px;
    }
    textarea.input { resize: vertical; min-height: 2.6em; }
    .char-count {
      display: block;
      text-align: right;
      font-family: var(--font-mono);
      font-size: 10px;
      color: var(--vesa-faint);
      margin-top: 4px;
    }
    .readonly .question { font-size: 0.85rem; color: var(--vesa-dim); }
    .answer {
      margin: 0;
      padding: 0.6rem 0.9rem;
      background: var(--vesa-raised);
      border-left: 3px solid var(--vesa-blue);
      border-radius: 0 4px 4px 0;
      font-size: 1.05rem;
      line-height: 1.55;
      color: var(--vesa-text);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .comment-on { align-self: flex-start; background: none; border: none; padding: 0; color: var(--vesa-blue); font: inherit; font-size: 12px; cursor: pointer; }
    .comment-on:hover { text-decoration: underline; }
    .options { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
    .option {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--vesa-line);
      border-radius: 4px;
      cursor: pointer;
      font-size: 14px;
      line-height: 1.4;
      color: var(--vesa-text);
      text-transform: none;
      letter-spacing: normal;
      font-family: inherit;
    }
    .option:hover { border-color: var(--vesa-dim); }
    .option input { margin-top: 3px; accent-color: var(--vesa-red); }
  `],
})
export class ApplicationQuestionsComponent {
  @Input({ required: true }) questions: ApplicationQuestion[] = [];
  @Input({ required: true }) section!: ApplicationSection;
  @Input({ required: true }) answers: LeagueApplicationAnswers = {};
  @Input() readonly = false;
  /** Shows what each question still needs; set once the person tried to continue. */
  @Input() showErrors = false;
  /** With `readonly`: offers to comment on each answer. */
  @Input() canComment = false;
  @Output() commentOn = new EventEmitter<string>();
  @Output() changed = new EventEmitter<void>();

  visibleQuestions(): ApplicationQuestion[] {
    // All sections: a follow-up's parent can be in another section.
    return visibleQuestions(this.questions, this.answers).filter(q => q.section === this.section);
  }

  problem(q: ApplicationQuestion): string | null {
    return answerProblem(q, this.answers);
  }

  textAnswer(key: string): string {
    const answer = this.answers[key];
    return typeof answer === 'string' ? answer : '';
  }

  /** An answer as text: option labels for choice questions. */
  answerText(q: ApplicationQuestion): string {
    const answer = this.answers[q.key];
    if (q.type === 'text') return typeof answer === 'string' ? answer : '';
    const values = Array.isArray(answer) ? answer : answer ? [answer] : [];
    return values.map(v => q.options?.find(o => o.value === v)?.label ?? v).join(', ');
  }

  set(key: string, value: string) {
    this.answers[key] = value;
    this.changed.emit();
  }

  isPicked(key: string, value: string): boolean {
    const answer = this.answers[key];
    return Array.isArray(answer) && answer.includes(value);
  }

  toggle(q: ApplicationQuestion, value: string, checked: boolean) {
    const current = Array.isArray(this.answers[q.key]) ? (this.answers[q.key] as string[]) : [];
    const next = checked ? [...current, value] : current.filter(v => v !== value);
    // Keep the options' own order.
    this.answers[q.key] = (q.options ?? []).map(o => o.value).filter(v => next.includes(v));
    this.changed.emit();
  }
}
