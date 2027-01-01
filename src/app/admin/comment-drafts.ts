import { Injectable, inject, signal } from '@angular/core';
import { ApplicationReviewApiService } from './application-review-api.service';
import type { LeagueApplicationComment } from './application-review';

export interface CommentDraft {
  text: string;
  saving: boolean;
  error: string | null;
}

/**
 * The comments a reviewer is writing, one per team. They're kept apart from
 * the rows, so sorting and live updates never lose one. A sheet and the full
 * application share a team's comment. Leaving the application drops it (the
 * page asks first), unless it's being posted: then it stays until the answer.
 */
@Injectable()
export class CommentDrafts {
  private readonly api = inject(ApplicationReviewApiService);
  private readonly drafts = signal<Record<string, CommentDraft>>({});
  /** Bumped when the season or the user changes, so an answer from before it is dropped. */
  private cleared = 0;
  /** Called with each comment once it's saved, wherever the reviewer is by then. */
  onPosted: (comment: LeagueApplicationComment) => void = () => {};
  /** Called when a team's comment couldn't be saved, wherever the reviewer is by then. */
  onFailed: (teamId: string) => void = () => {};

  of(teamId: string): CommentDraft | undefined {
    return this.drafts()[teamId];
  }

  /** Whether anything is written: in one team's comment, or in any. */
  written(teamId?: string): boolean {
    return Object.entries(this.drafts()).some(([id, { text }]) => (!teamId || id === teamId) && !!text.trim());
  }

  /** Whether a team's comment would be lost by leaving it: one being posted wouldn't. */
  unposted(teamId: string): boolean {
    return this.written(teamId) && !this.of(teamId)?.saving;
  }

  write(teamId: string, text: string): void {
    this.set(teamId, { text, saving: false, error: null });
  }

  drop(teamId: string): void {
    this.drafts.update(({ [teamId]: _, ...others }) => others);
  }

  /** The teams with a comment that isn't posted or being posted. */
  teams(): string[] {
    return Object.keys(this.drafts()).filter((teamId) => this.unposted(teamId));
  }

  clear(): void {
    this.cleared++;
    this.drafts.set({});
  }

  /** Whether it was posted. A comment that couldn't be saved stays, with why. */
  async post(teamId: string): Promise<boolean> {
    const draft = this.of(teamId);
    if (draft?.saving) return false;
    const body = draft?.text.trim() ?? '';
    if (!body) {
      this.set(teamId, { text: draft?.text ?? '', saving: false, error: 'Write a comment first' });
      return false;
    }
    const { text } = draft!;
    this.set(teamId, { text, saving: true, error: null });
    const cleared = this.cleared;
    const result = await this.api.addComment(teamId, body);
    if (cleared !== this.cleared) return false;
    if (!result.ok) {
      this.set(teamId, { text, saving: false, error: [result.error, ...(result.problems ?? [])].join(' ') });
      this.onFailed(teamId);
      return false;
    }
    this.drop(teamId);
    this.onPosted(result.value);
    return true;
  }

  private set(teamId: string, draft: CommentDraft): void {
    this.drafts.update((drafts) => ({ ...drafts, [teamId]: draft }));
  }
}
