import { signal } from '@angular/core';
import type { ApiResult } from './application-review-api.service';

/** Waits before loading something again after it fails. */
export const RETRY_MS = [3_000, 10_000, 30_000];

/**
 * Loads single teams' data again as the live list says it moved, so one
 * change doesn't load the whole season. Only the latest answer for a team is
 * used. A failure is tried again a few times, then `error` says so until
 * `retry`.
 */
export class TeamReloads<T> {
  readonly error = signal<string | null>(null);
  private readonly asked = new Map<string, { version: string; failed: boolean }>();

  constructor(
    private readonly fetch: (teamId: string) => Promise<ApiResult<T>>,
    private readonly apply: (teamId: string, data: T) => void,
  ) {}

  /** Loads the team's data, unless that version was asked for already. */
  ask(teamId: string, version: string): void {
    if (this.asked.get(teamId)?.version !== version) void this.load(teamId, version);
  }

  /** Whether an answer is still on its way, or failed. */
  waiting(teamId: string): boolean {
    return this.asked.has(teamId);
  }

  /** Drops teams that have left, and any answers on their way. */
  keepOnly(teamIds: ReadonlySet<string>): void {
    for (const teamId of [...this.asked.keys()]) if (!teamIds.has(teamId)) this.asked.delete(teamId);
    this.showError();
  }

  retry(): void {
    for (const [teamId, { version, failed }] of [...this.asked]) {
      if (failed) void this.load(teamId, version);
    }
    this.showError();
  }

  /** Drops everything, answers on their way included. */
  clear(): void {
    this.asked.clear();
    this.error.set(null);
  }

  private async load(teamId: string, version: string, failures = 0, request = { version, failed: false }): Promise<void> {
    this.asked.set(teamId, request);
    const result = await this.fetch(teamId);
    if (this.asked.get(teamId) !== request) return;
    if (result.ok) {
      this.asked.delete(teamId);
      this.showError();
      this.apply(teamId, result.data);
      return;
    }
    const wait = RETRY_MS[failures];
    if (wait) {
      setTimeout(() => {
        if (this.asked.get(teamId) === request) void this.load(teamId, version, failures + 1, request);
      }, wait);
      return;
    }
    request.failed = true;
    this.error.set(result.error);
  }

  private showError(): void {
    if (![...this.asked.values()].some(({ failed }) => failed)) this.error.set(null);
  }
}
