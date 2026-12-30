import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { reviewerName, type LeagueApplicationComment } from '../../admin/application-review';
import { isLongText, type Column, type SheetRow } from '../../admin/application-sheet';
import { CommentDrafts } from '../../admin/comment-drafts';
import { ReviewStatusComponent } from './team-badges.component';

/** How many of a team's comments a closed row shows: the newest. */
const NEWEST = 2;

/** One team's cell, in a review sheet or the comparison. */
@Component({
  selector: 'app-sheet-cell',
  imports: [FormsModule, ReviewStatusComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = cell();
    @switch (c.kind) {
      @case ('status') { <app-review-status [status]="row().board.reviewStatus" /> }
      @case ('text') {
        <span class="text" [class.clamp]="c.long && !expanded()" [attr.data-tone]="c.tone">{{ c.text }}</span>
        @if (c.sub) { <span class="sub">{{ c.sub }}</span> }
        @if (c.long) { <button type="button" class="link" [attr.aria-expanded]="expanded()" [attr.aria-label]="toggleLabel()" (click)="toggle.emit()">{{ expanded() ? 'Show less' : 'Show all' }}</button> }
      }
      @case ('players') {
        @for (p of c.lines; track $index) {
          <span class="player">
            <span class="name">{{ p.name }}</span>
            <span class="detail">
              {{ p.detail }}
              @if (p.overstatUrl; as url) {
                <a [href]="url" target="_blank" rel="noopener noreferrer" [attr.aria-label]="p.name + ' on Overstat'">Overstat</a>
              }
            </span>
          </span>
        }
      }
      @case ('comments') {
        @if (comments(); as all) {
          @for (comment of shownComments(); track comment.id) {
            <p class="comment" [class.clamp]="!expanded() && isLong(comment)" [class.mine]="isMine(comment)"><b>{{ name(comment) }}:</b> {{ comment.body }}</p>
          }
          @if (moreComments()) {
            <button type="button" class="link" [attr.aria-expanded]="expanded()" [attr.aria-label]="toggleLabel()" (click)="toggle.emit()">
              {{ expanded() ? 'Show less' : all.length > 2 ? 'Show all ' + all.length : 'Show all' }}
            </button>
          }
        } @else if (row().board.commentCount > 0) {
          <span class="text" data-tone="muted">{{ row().board.commentCount }} {{ row().board.commentCount === 1 ? 'comment' : 'comments' }}</span>
        }
        @if (draft(); as d) {
          <form class="write" (ngSubmit)="post()">
            <textarea #box class="input" rows="2" maxlength="2000" name="comment" placeholder="Teams never see this"
              [attr.aria-label]="'Comment on ' + row().board.teamName" [ngModel]="d.text" (ngModelChange)="drafts.write(row().board.teamId, $event)"
              [readonly]="d.saving" [attr.aria-invalid]="!!d.error" [class.input-error]="d.error" (keydown)="onKey($event)"></textarea>
            @if (d.error) { <span class="error" role="alert" [attr.data-failed-comment]="row().board.teamId">{{ d.error }}</span> }
            <span class="actions">
              <button type="submit" class="post" [disabled]="d.saving">{{ d.saving ? 'Posting…' : 'Post' }}</button>
              <button type="button" class="link" (click)="cancel()" [disabled]="d.saving">Cancel</button>
            </span>
          </form>
        } @else {
          <button #add type="button" class="link add" [attr.aria-label]="'Add a comment on ' + row().board.teamName" (click)="write()">+ Add comment</button>
        }
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .text { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
    .clamp {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      overflow: hidden;
    }
    .text[data-tone='muted'] { color: var(--vesa-dim); }
    .text[data-tone='strong'] { font-family: var(--font-mono); font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .sub { display: block; color: var(--vesa-dim); font-size: 12px; }
    .player { display: block; }
    .player + .player { margin-top: 2px; }
    .player .name { margin-right: 6px; }
    .detail { color: var(--vesa-dim); font-size: 12px; }
    .detail a { color: var(--vesa-blue); margin-left: 4px; }
    .comment { margin: 0 0 5px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .comment b { color: var(--vesa-blue); font-weight: 600; }
    .comment.mine b { color: #f1c40f; }
    .link { background: none; border: none; padding: 2px 0; color: var(--vesa-blue); cursor: pointer; font: inherit; font-size: 12px; }
    .link.add { display: block; }
    .link:hover { text-decoration: underline; }
    .write { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
    .input {
      width: 100%;
      box-sizing: border-box;
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      color: var(--vesa-text);
      font: inherit;
      padding: 6px 8px;
      resize: vertical;
    }
    .input:focus { outline: none; border-color: var(--vesa-blue); }
    .input-error { border-color: var(--vesa-red); }
    .error { color: var(--vesa-red-bright); font-size: 12px; }
    .actions { display: flex; align-items: center; gap: 12px; }
    .post { background: transparent; color: var(--vesa-text); border: 1px solid var(--vesa-line-strong); border-radius: 4px; padding: 4px 12px; font: inherit; font-size: 12px; cursor: pointer; }
    .post:disabled { opacity: 0.4; cursor: not-allowed; }
    @media (max-width: 700px) { .input { font-size: 16px; } }
  `],
})
export class SheetCellComponent {
  readonly drafts = inject(CommentDrafts);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly row = input.required<SheetRow>();
  readonly column = input.required<Column>();
  /** Shows long text and every comment in full. */
  readonly expanded = input(false);
  readonly onlyMine = input(false);
  readonly myDiscordId = input<string | null>(null);
  readonly toggle = output<void>();

  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private readonly add = viewChild<ElementRef<HTMLButtonElement>>('add');

  readonly cell = computed(() => this.column().cell(this.row()));
  readonly toggleLabel = computed(
    () => `${this.expanded() ? 'Show less' : 'Show all'} for ${this.row().board.teamName}: ${this.column().label}`,
  );
  readonly comments = computed(() => {
    const comments = this.row().comments;
    return comments && (this.onlyMine() ? comments.filter((comment) => this.isMine(comment)) : comments);
  });
  readonly moreComments = computed(() => {
    const comments = this.comments() ?? [];
    return comments.length > NEWEST || comments.some((comment) => this.isLong(comment));
  });
  readonly shownComments = computed(() => {
    const comments = this.comments() ?? [];
    return this.expanded() ? comments : comments.slice(-NEWEST);
  });
  readonly draft = computed(() => this.drafts.of(this.row().board.teamId));

  isLong(comment: LeagueApplicationComment): boolean {
    return isLongText(comment.body ?? '');
  }

  isMine(comment: LeagueApplicationComment): boolean {
    return comment.author.discordId === this.myDiscordId();
  }

  name(comment: LeagueApplicationComment): string {
    return reviewerName(comment.author, this.myDiscordId());
  }

  write(): void {
    this.drafts.write(this.row().board.teamId, '');
    // Once it's drawn, which can be after a timeout.
    afterNextRender(() => this.box()?.nativeElement.focus(), { injector: this.injector });
  }

  cancel(): void {
    this.drafts.drop(this.row().board.teamId);
    this.focusAdd();
  }

  async post(): Promise<void> {
    const posted = await this.drafts.post(this.row().board.teamId);
    // The sheet can be gone by now.
    if (!this.host.nativeElement.isConnected) return;
    if (posted) this.focusAdd();
    else if (this.mayFocus()) this.box()?.nativeElement.focus();
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.post();
    } else if (event.key === 'Escape' && !this.draft()?.text.trim()) {
      this.cancel();
    }
  }

  private focusAdd(): void {
    afterNextRender(
      () => {
        if (this.mayFocus()) this.add()?.nativeElement.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  /** Not once the reviewer has gone on to something else: they may be typing there. */
  private mayFocus(): boolean {
    const active = document.activeElement;
    return !active || active === document.body || this.host.nativeElement.contains(active);
  }
}
