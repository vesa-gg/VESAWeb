import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeagueApplicationComment, ReviewBoardRow } from './application-review';
import { SeasonComments } from './season-comments';

const comment = (id: string, teamId = 'hawks', deletedAt: string | null = null) => ({ id, teamId, deletedAt, body: id }) as LeagueApplicationComment;
const row = (teamId: string, commentsChangedAt: string | null = null) => ({ teamId, commentsChangedAt }) as ReviewBoardRow;
const ok = <T>(value: T) => ({ ok: true as const, value });
const failed = { ok: false as const, status: 502, error: 'Down' };
const AT = ['2026-12-20T05:00:00Z', '2026-12-20T05:01:00Z'];

function later<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (answer = resolve));
  return { promise, answer };
}

describe('SeasonComments', () => {
  const api = { seasonComments: vi.fn(), comments: vi.fn() };
  let comments: SeasonComments;
  const ids = (teamId = 'hawks') => comments.of(teamId)?.map(({ id }) => id) ?? null;
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    api.seasonComments.mockReset().mockResolvedValue(ok([comment('a'), comment('o', 'owls')]));
    api.comments.mockReset();
    comments = new SeasonComments(api);
  });
  afterEach(() => vi.useRealTimers());

  it("groups the season's by team, and uses only the latest answer for a team", async () => {
    await comments.load('s', [row('hawks'), row('owls')]);
    expect([ids(), ids('owls'), ids('foxes')]).toEqual([['a'], ['o'], []]);

    const slow = later<unknown>();
    api.comments.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(ok([comment('a'), comment('b'), comment('x', 'hawks', AT[1])]));
    comments.follow([row('hawks', AT[0]), row('owls')]);
    comments.follow([row('hawks', AT[1]), row('owls')]);
    await settle();
    slow.answer(ok([comment('a')]));
    await settle();
    expect(ids()).toEqual(['a', 'b']);
    // The same time written differently isn't a change.
    comments.follow([row('hawks', AT[1].replace('Z', '+00:00')), row('owls')]);
    expect(api.comments).toHaveBeenCalledTimes(2);
  });

  it("keeps a team's newer comments when the season's arrive after, and doesn't show one team as all of them", async () => {
    const slow = later<unknown>();
    api.seasonComments.mockReturnValueOnce(slow.promise);
    void comments.load('s', [row('hawks'), row('owls')]);
    api.comments.mockResolvedValue(ok([comment('a'), comment('b')]));
    comments.follow([row('hawks', AT[0]), row('owls')]);
    await settle();
    expect(comments.loaded()).toBe(false);
    slow.answer(ok([comment('a'), comment('o', 'owls')]));
    await settle();
    expect([ids(), ids('owls')]).toEqual([['a', 'b'], ['o']]);
  });

  it('shows a posted comment at once, over an answer from before it', async () => {
    await comments.load('s', [row('hawks')]);
    const slow = later<unknown>();
    api.comments.mockReturnValueOnce(slow.promise).mockResolvedValue(ok([comment('a'), comment('mine')]));
    comments.follow([row('hawks', AT[0])]);
    comments.put(comment('mine'));
    expect(ids()).toEqual(['a', 'mine']);
    slow.answer(ok([comment('a')]));
    await settle();
    expect(ids()).toEqual(['a', 'mine']);
    comments.put(comment('mine', 'hawks', AT[1]));
    expect(ids()).toEqual(['a']);
  });

  it('retries a failure, then says so until tried again', async () => {
    await comments.load('s', [row('hawks')]);
    api.comments.mockResolvedValue(failed);
    comments.follow([row('hawks', AT[0])]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.comments).toHaveBeenCalledTimes(4);
    expect(comments.error()).toBe('Down');
    api.comments.mockResolvedValue(ok([comment('b')]));
    comments.retry();
    await settle();
    expect([ids(), comments.error()]).toEqual([['b'], null]);

    api.seasonComments.mockReset().mockResolvedValue(failed);
    void comments.load('s', [row('hawks', AT[0])]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(comments.error()).toBe('Down');
    api.seasonComments.mockResolvedValue(ok([comment('c')]));
    comments.retry();
    await settle();
    expect([ids(), comments.error()]).toEqual([['c'], null]);
  });

  it('reads the season once when many teams moved, and drops answers once cleared', async () => {
    const teams = Array.from({ length: 11 }, (_, i) => String(i));
    await comments.load('s', teams.map((id) => row(id)));
    comments.follow(teams.map((id) => row(id, AT[0])));
    expect(api.comments).not.toHaveBeenCalled();
    expect(api.seasonComments).toHaveBeenCalledTimes(2);
    comments.clear();
    await settle();
    expect(ids()).toBeNull();
  });
});
