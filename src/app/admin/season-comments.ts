import { computed, signal } from '@angular/core';
import type { ApplicationReviewApiService } from './application-review-api.service';
import { sameInstant, type LeagueApplicationComment, type ReviewBoardRow } from './application-review';
import { RETRY_MS, TeamReloads } from './team-reloads';

/** With more teams than this to load again, one read of the season is cheaper. */
const MANY_TEAMS = 10;

type Comments = ReadonlyMap<string, LeagueApplicationComment[]>;

/**
 * The comments in the review sheets: the whole season's at first, then only
 * a team's own when the live list says they moved (`commentsChangedAt`). The
 * live list itself has no text, because it sends every team on each change.
 */
export class SeasonComments {
  private readonly teams = signal<Comments | null>(null);
  private readonly loadError = signal<string | null>(null);
  readonly loaded = computed(() => this.teams() !== null);
  /** Called when a season's comments first show, however many tries that took. */
  onLoaded: () => void = () => {};
  readonly error = computed(() => this.loadError() ?? this.reloads.error());

  private seasonId: string | null = null;
  /** The live list's latest rows. */
  private latest: ReviewBoardRow[] | null = null;
  /** What `commentsChangedAt` said when a team's comments were last asked for. */
  private seen = new Map<string, string | null>();
  /** Bumped on every season load, so only the latest answer is used. */
  private seasonLoad = 0;
  private loading = false;
  /** Comments that arrived for one team while the season's were loading: newer than those. */
  private newer = new Map<string, LeagueApplicationComment[]>();
  private readonly reloads: TeamReloads<LeagueApplicationComment[]>;

  constructor(private readonly api: Pick<ApplicationReviewApiService, 'seasonComments' | 'comments'>) {
    this.reloads = new TeamReloads(
      (teamId) => this.api.comments(teamId),
      (teamId, comments) => this.set(teamId, comments),
    );
  }

  /** A team's comments, oldest first, without deleted ones; null until they've loaded. */
  of(teamId: string): LeagueApplicationComment[] | null {
    const teams = this.teams();
    return teams && (teams.get(teamId) ?? []);
  }

  /** `rows` are the list's rows as loaded before this, so the answer is at least as new. */
  async load(seasonId: string, rows: ReviewBoardRow[], failures = 0): Promise<void> {
    const load = ++this.seasonLoad;
    this.seasonId = seasonId;
    this.loading = true;
    this.newer.clear();
    this.reloads.clear();
    this.loadError.set(null);
    this.seen = new Map(rows.map((row) => [row.teamId, row.commentsChangedAt]));
    const result = await this.api.seasonComments(seasonId);
    if (load !== this.seasonLoad) return;
    if (!result.ok) {
      const wait = RETRY_MS[failures];
      if (wait) {
        setTimeout(() => {
          if (load === this.seasonLoad) void this.load(seasonId, this.latest ?? rows, failures + 1);
        }, wait);
      } else {
        this.loading = false;
        this.loadError.set(result.error);
      }
      return;
    }
    this.loading = false;
    const teams = new Map<string, LeagueApplicationComment[]>();
    for (const comment of result.value) {
      const comments = teams.get(comment.teamId);
      if (comments) comments.push(comment);
      else teams.set(comment.teamId, [comment]);
    }
    for (const [teamId, comments] of this.newer) teams.set(teamId, comments);
    const first = !this.loaded();
    this.teams.set(teams);
    if (first) this.onLoaded();
  }

  /** Loads the comments the live list says have changed. */
  follow(rows: ReviewBoardRow[]): void {
    this.latest = rows;
    this.reloads.keepOnly(new Set(rows.map((row) => row.teamId)));
    if (!this.seasonId || this.loadError()) return;
    const moved = rows.filter((row) => !sameInstant(row.commentsChangedAt, this.seen.get(row.teamId)));
    if (moved.length > MANY_TEAMS) {
      void this.load(this.seasonId, rows);
      return;
    }
    for (const row of moved) {
      this.seen.set(row.teamId, row.commentsChangedAt);
      this.reloads.ask(row.teamId, String(row.commentsChangedAt));
    }
  }

  /** Shows a comment just posted or deleted here, without waiting for the live list. */
  put(comment: LeagueApplicationComment): void {
    const { teamId } = comment;
    const others = (this.of(teamId) ?? this.newer.get(teamId) ?? []).filter(({ id }) => id !== comment.id);
    this.set(teamId, [...others, comment]);
    // An answer on its way may be from before this one, and before the season's
    // arrive there may be more than this one to show.
    if (this.loading || this.reloads.waiting(teamId)) this.reloads.ask(teamId, `${comment.id} ${comment.deletedAt}`);
  }

  /** A team's comments as something else on the page just loaded them. */
  set(teamId: string, comments: LeagueApplicationComment[]): void {
    const shown = comments.filter((comment) => !comment.deletedAt);
    if (this.loading) this.newer.set(teamId, shown);
    this.teams.update((teams) => teams && new Map(teams).set(teamId, shown));
  }

  retry(): void {
    if (this.loadError() && this.seasonId) void this.load(this.seasonId, this.latest ?? []);
    else this.reloads.retry();
  }

  clear(): void {
    this.seasonLoad++;
    this.seasonId = null;
    this.latest = null;
    this.loading = false;
    this.seen.clear();
    this.newer.clear();
    this.reloads.clear();
    this.loadError.set(null);
    this.teams.set(null);
  }
}
