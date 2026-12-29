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
 * the rows, so sorting, live updates and moving between a sheet and the full
 * application never lose one.
 */
@Injectable()
export class CommentDrafts {
  private readonly api = inject(ApplicationReviewApiService);
  private readonly drafts = signal<Record<string, CommentDraft>>({});
  /** Called with each comment once it's saved. */
  onPosted: (comment: LeagueApplicationComment) => void = () => {};

  of(teamId: string): CommentDraft | undefined {
    return this.drafts()[teamId];
  }

  /** Whether anything is written: in one team's comment, or in any. */
  written(teamId?: string): boolean {
    return Object.entries(this.drafts()).some(([id, { text }]) => (!teamId || id === teamId) && !!text.trim());
  }

  write(teamId: string, text: string): void {
    this.set(teamId, { text, saving: false, error: null });
  }

  drop(teamId: string): void {
    this.drafts.update(({ [teamId]: _, ...others }) => others);
  }

  clear(): void {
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
    const saving = { text: draft!.text, saving: true, error: null };
    this.set(teamId, saving);
    const result = await this.api.addComment(teamId, body);
    // Signed out, or the reviewer left it behind.
    const left = this.of(teamId) !== saving;
    if (!result.ok) {
      if (!left) this.set(teamId, { ...saving, saving: false, error: [result.error, ...(result.problems ?? [])].join(' ') });
      return false;
    }
    if (left) return false;
    this.drop(teamId);
    this.onPosted(result.data);
    return true;
  }

  private set(teamId: string, draft: CommentDraft): void {
    this.drafts.update((drafts) => ({ ...drafts, [teamId]: draft }));
  }
}
