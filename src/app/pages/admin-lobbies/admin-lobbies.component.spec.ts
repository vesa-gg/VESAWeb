import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LobbyBoardLive, LobbyBoardTeam, LobbyBoardView } from '@vesa-gg/core/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import { LeagueSeasonApiService } from '../../admin/league-season-api.service';
import { ApplicationReviewApiService } from '../../admin/application-review-api.service';
import type { ReviewBoardRow } from '../../admin/application-review';
import { AuthService } from '../../auth/auth.service';
import type { Permission } from '../../auth/preview-accounts';
import { LobbyBoardService, type LobbyLiveHandlers } from '../../admin/lobby-board.service';
import { AdminLobbiesComponent } from './admin-lobbies.component';

const team = (teamId: string, overrides: Partial<LobbyBoardTeam> = {}): LobbyBoardTeam => ({
  teamId,
  teamName: `Team ${teamId}`,
  teamStatus: 'pending',
  reviewStatus: 'accepted',
  affinityScore: null,
  combinedElo: 5000,
  eloKnown: 3,
  averagePreviousDivision: null,
  returningPlayers: 0,
  players: [1, 2, 3].map((n) => ({
    playerId: `${teamId}${n}`,
    displayName: `${teamId}${n}`,
    discordId: teamId === 'a' && n === 3 ? '' : `10000000000000${teamId.charCodeAt(0)}${n}`,
    elo: 1,
    apexRank: null,
    platform: null,
    prevSeasonDivision: null,
    prevSeasonTeamName: null,
    overstatId: null,
  })),
  submittedAt: '2026-12-01T00:00:00Z',
  teamNoDays: 'Open schedule',
  teamCompKnowledge: '',
  additionalComments: '',
  review: null,
  publishedLobbies: [],
  ...overrides,
});

const round = (n: number, status: 'draft' | 'published') =>
  ({
    boardId: `b${n}`,
    round: n,
    kind: 'placement',
    matchDayId: `d${n}`,
    label: `Placement Day ${n}`,
    status,
  }) as const;

const board = (overrides: Partial<LobbyBoardLive> = {}): LobbyBoardLive => ({
  ...round(1, 'draft'),
  seasonId: 's',
  publishedAt: null,
  publishedByName: null,
  updatedAt: '2026-12-16T00:00:00Z',
  lobbies: [
    { lobbyId: 'l1', rank: 1, name: 'Lobby 1', division: 'Division1' },
    { lobbyId: 'l2', rank: 2, name: 'Lobby 2', division: 'Division2' },
  ],
  placements: [{ teamId: 'a', lobbyId: 'l1', rank: 1, placedByName: 'Alice', updatedAt: '2026-12-16T00:00:00Z' }],
  claims: [],
  rounds: [round(1, 'draft')],
  nextRound: {
    kind: 'placement',
    matchDayId: 'd2',
    label: 'Placement Day 2',
    copies: round(1, 'published'),
    late: false,
  },
  log: [],
  ...overrides,
});

const TEAMS = [team('a', { affinityScore: 8.5 }), team('b'), team('c', { reviewStatus: 'pending' })];

describe('AdminLobbiesComponent', () => {
  const userId = signal<string | null>('user');
  let permissions: Permission[];
  let loaded: LobbyBoardLive;
  let seasonTeams: LobbyBoardTeam[];
  let live: LobbyLiveHandlers;
  let fixture: ComponentFixture<AdminLobbiesComponent>;
  const stopLive = vi.fn();
  const api = {
    load: vi.fn(),
    live: vi.fn(),
    claim: vi.fn(),
    release: vi.fn(),
    move: vi.fn(),
    startRound: vi.fn(),
    editLobby: vi.fn(),
    seed: vi.fn(),
    seedByDivision: vi.fn(),
  };

  const reviewApi = { detail: vi.fn(), history: vi.fn(), comments: vi.fn(), review: vi.fn() };

  const settle = async () => {
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
  };
  const open = async () => {
    fixture = TestBed.createComponent(AdminLobbiesComponent);
    fixture.detectChanges();
    // (Not whenStable: the page's clock keeps a timer running.) Restoring the session runs the page's effect on the next pass.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(api.live).toHaveBeenCalled();
    });
    await settle();
  };
  const page = () => fixture.nativeElement as HTMLElement;
  const text = () => page().textContent!.replace(/\s+/g, ' ');
  const buttons = () => [...page().querySelectorAll('button')].map((button) => button.textContent!.trim());
  const click = (label: string) => {
    const button = [...page().querySelectorAll('button')].find((b) => b.textContent!.trim() === label);
    if (!button) throw new Error(`No "${label}" button in ${buttons().join(', ')}`);
    button.click();
    fixture.detectChanges();
  };
  const card = (name: string) => page().querySelector<HTMLElement>(`article[aria-label="Team ${name}"]`)!;

  beforeEach(() => {
    userId.set('user');
    permissions = ['league_admin', 'manage_seasons'];
    loaded = board();
    seasonTeams = TEAMS;
    vi.clearAllMocks();
    api.load.mockImplementation(async () => {
      const view: LobbyBoardView = {
        ...loaded,
        seasonName: 'Season 16',
        takesApplications: true,
        teams: seasonTeams,
        serverTime: new Date().toISOString(),
      };
      return { ok: true, value: view };
    });
    api.live.mockImplementation((_season: string, _board: string, handlers: LobbyLiveHandlers) => {
      live = handlers;
      return stopLive;
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: LobbyBoardService, useValue: api },
        { provide: ApplicationReviewApiService, useValue: reviewApi },
        {
          provide: LeagueSeasonApiService,
          useValue: {
            listSeasons: async () => ({
              source: 'live',
              seasons: [{ id: 's', name: 'Season 16', startDate: '2027-01-04' }],
            }),
          },
        },
        {
          provide: AuthService,
          useValue: {
            ready: Promise.resolve(),
            userId,
            signedIn: () => userId() !== null,
            session: () => ({ discordId: 'me' }),
            can: (permission: Permission) => permissions.includes(permission),
          },
        },
      ],
    });
  });
  afterEach(() => fixture?.destroy());

  it('gives lobby, publish and round controls to Head of League only', async () => {
    await open();
    expect(buttons()).toEqual(expect.arrayContaining(['2 lobbies ▾', 'Publish lobbies']));
    fixture.destroy();
    vi.clearAllMocks();
    permissions = ['league_admin'];
    await open();
    expect(buttons()).not.toContain('2 lobbies ▾');
    expect(buttons()).not.toContain('Publish lobbies');

    loaded = board({ status: 'published', rounds: [round(1, 'published')] });
    fixture.destroy();
    vi.clearAllMocks();
    await open();
    expect(buttons()).not.toContain('Reopen for changes');
    expect(buttons()).not.toContain('Start Placement Day 2');
  });

  it('shows no ELO, nor Seed by ELO, until its flag is on', async () => {
    // A team on the waitlist is the one that gets a hint for a lobby.
    seasonTeams = [...TEAMS, team('w', { reviewStatus: 'waitlisted' })];
    await open();
    expect(buttons()).not.toContain('Seed by ELO');
    expect(page().querySelector('.elo')).toBeNull();
    expect(text()).not.toMatch(/5,000|\bavg\b|Near Lobby|ELO/);
    fixture.destroy();
    vi.clearAllMocks();

    environment.features.lobbySeedByElo = true;
    try {
      await open();
    } finally {
      environment.features.lobbySeedByElo = false;
    }
    expect(card('a').querySelector('.elo')!.textContent).toBe('5,000');
    expect(text()).toContain('avg 5,000');
    expect(card('w').textContent).toContain('Near Lobby 1');
    api.seed.mockResolvedValue({ ok: true, value: { placed: 3, added: 2, left: 1, noElo: 5, lobbyCount: 2 } });
    click('Seed by ELO');
    expect(text()).toContain('Accepted and pending teams with an ELO fill the spots left.');
    click('Seed');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain("2 of them new to a lobby. 1 accepted or pending team didn't fit. 5 teams with no ELO left for you to place.");
    });
  });

  it('seeds by previous division, asking first', async () => {
    permissions = ['league_admin'];
    await open();
    api.seedByDivision.mockResolvedValue({
      ok: true,
      value: { by: 'previousDivision', placed: 3, added: 2, left: 0, noReturning: 1, lobbyCount: 2 },
    });
    click('Seed by previous division');
    expect(text()).toContain("Teams with no returning players aren't added, so place them by hand.");
    expect(api.seedByDivision).not.toHaveBeenCalled();
    click('Seed');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain(
        'Sorted 3 teams by previous division into 2 lobbies, 2 of them new to a lobby. 1 team with no returning players left for you to place.',
      );
    });
    expect(api.seed).not.toHaveBeenCalled();
  });

  it("shows a team's review status and a button for its review, but not the reviewers' score", async () => {
    permissions = ['league_admin', 'league_application_reviewer'];
    await open();
    expect(card('a').querySelector('[data-status="accepted"]')).not.toBeNull();
    expect(card('a').querySelector('button.review')).not.toBeNull();
    expect(card('a').textContent).not.toMatch(/Fit|8\.5/);
  });

  it('shortens statuses and divisions, and counts returning players, none included', async () => {
    const [player] = team('a').players;
    seasonTeams = [
      team('a', {
        reviewStatus: 'pending',
        returningPlayers: 1,
        players: [
          { ...player, prevSeasonDivision: 'Division5' },
          { ...player, prevSeasonDivision: 'None' },
        ],
      }),
      team('b'),
    ];
    await open();
    const badges = (name: string) =>
      [...card(name).querySelectorAll('.badge')].map((badge) => badge.textContent!.trim());
    expect(badges('a')).toEqual(['Pending', '1', 'Div 5']);
    expect(badges('b')).toEqual(['Accepted', '0']);
    expect(card('a').querySelector('.returning')!.getAttribute('aria-label')).toBe('1 returning player');
    expect(card('b').querySelector('.returning')!.getAttribute('aria-label')).toBe('0 returning players');
  });

  it("links players' names to Overstat, cut after 8 characters, and still searches the full name", async () => {
    const [player] = team('a').players;
    seasonTeams = [
      team('a', {
        players: [
          { ...player, displayName: 'northpaw_99', overstatId: '123' },
          { ...player, displayName: 'Exactly8', overstatId: '4/5' },
          { ...player, displayName: 'no_overstat_link', overstatId: null },
        ],
      }),
      team('b'),
    ];
    await open();
    const names = [...card('a').querySelectorAll<HTMLElement>('.player')];
    // Cut on screen; a screen reader gets the full name of the one without a link.
    expect(names.map((name) => name.textContent!.trim())).toEqual(['northpaw…', 'Exactly8', 'no_overs…no_overstat_link']);
    expect(names[2].tabIndex).toBe(0);
    expect(names.map((name) => name.getAttribute('href'))).toEqual([
      'https://overstat.gg/player/123/overview',
      'https://overstat.gg/player/4%2F5/overview',
      null,
    ]);
    expect(names.map((name) => name.dataset['full'])).toEqual(['northpaw_99', undefined, 'no_overstat_link']);
    expect(names[0].getAttribute('aria-label')).toContain('northpaw_99');
    fixture.componentInstance.filter.set('paw_99');
    fixture.detectChanges();
    expect(card('a')).not.toBeNull();
    expect(card('b')).toBeNull();
  });

  it("shows a team's scheduling conflicts in its own words, but not an open schedule", async () => {
    const open_ = ['Open schedule', 'open', ' None. ', 'N/A', ''];
    seasonTeams = [team('a', { teamNoDays: 'No Tuesdays' }), ...open_.map((teamNoDays, i) => team(`o${i}`, { teamNoDays }))];
    await open();
    const line = () => card('a').querySelector<HTMLElement>('.conflicts')!;
    expect(line().textContent!.trim()).toBe('No Tuesdays');
    expect(line().title).toContain('No Tuesdays');
    line().click();
    await settle();
    expect(line().classList).toContain('open');
    line().click();
    await settle();
    expect(line().classList).not.toContain('open');
    open_.forEach((_, i) => expect(card(`o${i}`).querySelector('.conflicts')).toBeNull());
  });

  it('searches the lobbies as well as the lists, and still counts every team in a lobby', async () => {
    loaded = board({ placements: [...board().placements, { ...board().placements[0], teamId: 'b', rank: 2 }] });
    await open();
    const search = (value: string) => {
      const box = page().querySelector<HTMLInputElement>('.search input')!;
      box.value = value;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const lobby = (name: string) => page().querySelector(`section[aria-label="${name}"]`)!;
    search('team B');
    expect(card('a')).toBeNull();
    expect(card('c')).toBeNull();
    expect(card('b')).not.toBeNull();
    expect(lobby('Lobby 1').textContent).toContain('2/20');
    search('nobody');
    expect(lobby('Lobby 1').textContent).toContain('No match');
    expect(lobby('Lobby 2').textContent).toContain('Drop teams here');
    search('');
    expect(card('a')).not.toBeNull();
  });

  describe('reviewing from the board', () => {
    const row = (teamId: string, changes: Partial<ReviewBoardRow> = {}) =>
      ({
        teamId,
        teamName: `Team ${teamId}`,
        submittedAt: '2026-12-13T05:00:00Z',
        updatedAt: '2026-12-13T05:00:00Z',
        timing: 'on_time',
        reviewStatus: 'accepted',
        vesaAffinityScore: null,
        revisitAfterPlacements: false,
        reviewedAt: null,
        reviewedBy: null,
        changedSinceReview: false,
        openRequestId: null,
        playersOnOtherTeams: [],
        commentCount: 0,
        commentsChangedAt: null,
        lastChange: null,
        ...changes,
      }) as ReviewBoardRow;
    const reviewed = (teamId: string, overrides: Partial<LobbyBoardTeam> = {}) => team(teamId, { review: row(teamId), ...overrides });
    const place = (teamId: string, lobbyId: string, rank: number) => ({ ...board().placements[0], teamId, lobbyId, rank });
    const teamsUpdate = (teams: LobbyBoardTeam[]) => live.teams({ seasonName: 'Season 16', takesApplications: true, teams });
    const dialog = () => page().querySelector('dialog');
    const title = () => page().querySelector('#application-title')?.textContent;
    const steps = () => page().querySelector('dialog .steps')?.textContent!.replace(/\s+/g, ' ').trim();
    const shows = (check: () => void) =>
      vi.waitFor(() => {
        fixture.detectChanges();
        check();
      });
    const openReview = async (name: string) => {
      card(name).querySelector<HTMLButtonElement>('button.review')!.click();
      await shows(() => expect(page().querySelector('dialog form')).not.toBeNull());
    };

    beforeEach(() => {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      permissions = ['league_admin', 'league_application_reviewer'];
      seasonTeams = ['a', 'b', 'c', 'd'].map((id) => reviewed(id));
      loaded = board({ placements: [place('a', 'l1', 1), place('b', 'l1', 2), place('c', 'l2', 1)] });
      const ok = (value: unknown) => ({ ok: true, value });
      reviewApi.detail.mockImplementation(async (teamId: string) =>
        ok({
          application: { ...row(teamId), reviewNotes: null, changesSinceReview: null, openRequest: null, players: [], returningPlayers: 0, answers: {}, board: row(teamId) },
          form: { questions: [] },
        }),
      );
      reviewApi.history.mockResolvedValue(ok({ signupHistory: [], reviewLog: [] }));
      reviewApi.comments.mockResolvedValue(ok([]));
      reviewApi.review.mockResolvedValue(
        ok({ reviewStatus: 'waitlisted', vesaAffinityScore: null, reviewNotes: null, revisitAfterPlacements: false, reviewedAt: '2026-12-20T05:00:00Z', updatedAt: '2026-12-20T05:00:00Z' }),
      );
    });

    it('opens the modal over the board, with the other teams in that lobby', async () => {
      await open();
      await openReview('a');
      expect(title()).toBe('Team a');
      expect(steps()).toBe('Next1 of 2');
      click('Next');
      await shows(() => expect(title()).toBe('Team b'));
      expect(steps()).toBe('Previous2 of 2');
      expect(card('a')).not.toBeNull();
    });

    it('goes through only the teams the search shows', async () => {
      seasonTeams = [reviewed('a'), reviewed('b'), reviewed('a2'), reviewed('d')];
      loaded = board({ placements: [place('a', 'l1', 1), place('b', 'l1', 2), place('a2', 'l1', 3)] });
      await open();
      fixture.componentInstance.filter.set('team a');
      fixture.detectChanges();
      await openReview('a');
      expect(steps()).toBe('Next1 of 2');
      click('Next');
      await shows(() => expect(title()).toBe('Team a2'));
    });

    it('stays open when the team moves, and goes through its new lobby', async () => {
      await open();
      await openReview('b');
      fixture.componentInstance.review.updateDraft('notes', 'Half written');
      live.board(board({ placements: [place('a', 'l1', 1), place('c', 'l2', 1), place('b', 'l2', 2)] }));
      fixture.detectChanges();
      expect(title()).toBe('Team b');
      expect(steps()).toBe('Previous2 of 2');
      expect(fixture.componentInstance.review.draft()?.notes).toBe('Half written');
    });

    it('shows a saved review on the card at once', async () => {
      await open();
      await openReview('d');
      fixture.componentInstance.review.updateDraft('reviewStatus', 'waitlisted');
      await fixture.componentInstance.review.save();
      fixture.detectChanges();
      expect(card('d').textContent).toContain('Waitlisted');
      expect(card('d').closest('[data-list]')?.getAttribute('data-list')).toBe('waitlist');
    });

    it('says when the open team drops out', async () => {
      await open();
      await openReview('a');
      teamsUpdate([reviewed('a', { teamStatus: 'dropped' }), ...seasonTeams.slice(1)]);
      await shows(() => expect(dialog()!.textContent).toContain('This team has dropped out of the season'));
      expect(page().querySelector('dialog form')).toBeNull();
    });

    it('asks before losing what was written, and keeps it when another round opens', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await open();
      await openReview('a');
      const { review } = fixture.componentInstance;
      review.updateDraft('notes', 'Half written');
      review.close();
      expect(fixture.componentInstance.canLeave()).toBe(false);
      expect(confirm).toHaveBeenCalledTimes(2);
      await fixture.componentInstance.openBoard('s', 1);
      fixture.detectChanges();
      expect(title()).toBe('Team a');
      expect(review.draft()?.notes).toBe('Half written');
      confirm.mockReturnValue(true);
      review.close();
      fixture.detectChanges();
      expect(dialog()).toBeNull();
      confirm.mockRestore();
    });

    it('has no Review button without the reviewer permission or an application', async () => {
      seasonTeams = [reviewed('a'), team('b', { reviewStatus: null })];
      await open();
      expect(card('a').querySelector('button.review')).not.toBeNull();
      expect(card('b').querySelector('button.review')).toBeNull();
      fixture.destroy();
      vi.clearAllMocks();
      permissions = ['league_admin'];
      await open();
      expect(card('a').querySelector('button.review')).toBeNull();
    });
  });

  it('shows changes as they arrive, and flags a placed team that was rejected', async () => {
    await open();
    expect(card('b').closest('[data-list]')?.getAttribute('data-list')).toBe('unsorted');
    expect(card('c').closest('[data-list]')?.getAttribute('data-list')).toBe('pending');
    live.board(board({ placements: [...board().placements, { ...board().placements[0], teamId: 'b', lobbyId: 'l2' }] }));
    live.teams({
      seasonName: 'Season 16',
      takesApplications: true,
      teams: [team('a', { reviewStatus: 'rejected' }), ...TEAMS.slice(1)],
    });
    fixture.detectChanges();
    expect(card('b').closest('section')?.getAttribute('aria-label')).toBe('Lobby 2');
    expect(card('a').classList).toContain('flagged');
    expect(card('a').textContent).toContain('Rejected');
    // It can only go back to its list.
    card('a').querySelector<HTMLElement>('.move')!.click();
    fixture.detectChanges();
    expect(entries().map((entry) => entry.textContent!.trim())).toEqual(['Lobby 1', 'Rejected']);
  });

  /** Opens a card's move menu and presses one of its entries. */
  const menu = (team: string, entry: string) => {
    card(team).querySelector<HTMLElement>('.move')!.click();
    fixture.detectChanges();
    press(entry);
  };
  const entries = () => [...page().querySelectorAll<HTMLElement>('app-move-menu [role=menu] button')];
  const press = (entry: string) => {
    entries().find((button) => button.textContent!.trim() === entry)!.click();
    fixture.detectChanges();
  };
  const order = (lobby: string) =>
    [...page().querySelectorAll(`section[aria-label="${lobby}"] article`)].map((el) => el.getAttribute('aria-label')!.slice(-1)).join('');

  it('ranks a team with Move up and Move down, in the order they were pressed', async () => {
    const at = (teamId: string, rank: number) => ({ teamId, lobbyId: 'l1', rank, placedByName: 'x' });
    loaded = board({ placements: [at('a', 1), at('b', 2), at('c', 3)] as never });
    await open();
    const replies: (() => void)[] = [];
    api.move.mockImplementation(
      () => new Promise((resolve) => replies.push(() => resolve({ ok: true, value: { moved: true, lobbyId: 'l1', rank: 1, logId: 'x' } }))),
    );
    menu('c', 'Move up');
    expect(order('Lobby 1')).toBe('acb');
    expect(text()).toContain('2nd of 3 in Lobby 1');
    press('Move up');
    expect(order('Lobby 1')).toBe('cab');
    // At the top, and the second move waits for the first.
    expect(entries()[0].getAttribute('aria-disabled')).toBe('true');
    press('Move up');
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    expect(api.move.mock.calls).toEqual([['b1', 'c', 'l1', 'a', 'b']]);
    replies[0]();
    await vi.waitFor(() => expect(api.move).toHaveBeenCalledTimes(2));
    expect(api.move).toHaveBeenLastCalledWith('b1', 'c', 'l1', null, 'a');
    replies[1]();
  });

  it('lets a claim run out on the clock, which alone redraws no cards', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      loaded = board({
        claims: [{ teamId: 'b', claimedByDiscordId: '2', claimedByName: 'Bob', expiresAt: new Date(Date.now() + 12_000).toISOString() }],
      });
      await open();
      const { layout } = fixture.componentInstance;
      const first = layout()!;
      expect(card('b').textContent).toContain('Bob is moving this');
      vi.advanceTimersByTime(5_000);
      fixture.detectChanges();
      expect(layout()).toBe(first);
      vi.advanceTimersByTime(10_000);
      fixture.detectChanges();
      expect(card('b').textContent).not.toContain('Bob is moving this');
      expect(layout()!.lobbies[0].cards[0]).toBe(first.lobbies[0].cards[0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("switches to another card's menu in one click", async () => {
    await open();
    // jsdom has no popovers: this one acts like the browser's, for these buttons.
    const popover = page().querySelector<HTMLElement>('app-move-menu')!;
    let shown = false;
    vi.spyOn(popover, 'matches').mockImplementation(() => shown);
    popover.hidePopover = () => (shown = false);
    const click = (name: string) => {
      card(name).querySelector<HTMLElement>('.move')!.click();
      shown = !shown;
      fixture.detectChanges();
      return shown && popover.querySelector('strong')!.textContent;
    };
    expect(click('a')).toBe('Team a');
    expect(click('b')).toBe('Team b');
    expect(click('b')).toBe(false);
    expect(click('b')).toBe('Team b');
  });

  it('keeps the menu at its button while things scroll, and closes it once the button is out of sight', async () => {
    await open();
    const popover = page().querySelector<HTMLElement>('app-move-menu')!;
    const button = card('a').querySelector<HTMLElement>('.move')!;
    let [shown, left, onTop] = [false, 300, button as Element];
    vi.spyOn(popover, 'matches').mockImplementation(() => shown);
    popover.hidePopover = () => void (shown = false);
    button.getBoundingClientRect = () => new DOMRect(left, 100, 60, 20);
    document.elementsFromPoint = () => [onTop];
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
    button.click();
    shown = true;
    popover.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'open' }));
    fixture.detectChanges();
    await vi.waitFor(() => expect(popover.style.left).toBe('300px'));
    left = 200;
    page().querySelector('app-sideways-scroll .view')!.dispatchEvent(new Event('scroll'));
    expect(popover.style.left).toBe('200px');
    left = 180;
    window.dispatchEvent(new Event('resize'));
    expect(popover.style.left).toBe('180px');
    const scroll = () => page().querySelector('app-sideways-scroll .view')!.dispatchEvent(new Event('scroll'));
    // The card changed places: that isn't scrolling away from it.
    onTop = document.body;
    live.board(board({ placements: [...board().placements, { ...board().placements[0], teamId: 'b', rank: 0 }] }));
    fixture.detectChanges();
    TestBed.tick();
    scroll();
    expect(shown).toBe(true);
    onTop = button;
    scroll();
    onTop = document.body;
    scroll();
    expect(shown).toBe(false);
    vi.restoreAllMocks();
  });

  it('steps past teams the search hides, and offers no steps outside a lobby', async () => {
    const at = (teamId: string, rank: number) => ({ teamId, lobbyId: 'l1', rank, placedByName: 'x' });
    loaded = board({ placements: [at('a', 1), at('b', 2), at('c', 3)] as never });
    const hawks = [{ ...team('a').players[0], displayName: 'hawk' }];
    seasonTeams = [team('a', { players: hawks }), team('b'), team('c', { players: hawks }), team('d')];
    await open();
    api.move.mockResolvedValue({ ok: true, value: { moved: true, lobbyId: 'l1', rank: 0, logId: 'x' } });
    fixture.componentInstance.filter.set('hawk');
    fixture.detectChanges();
    expect(order('Lobby 1')).toBe('ac');
    menu('c', 'Move up');
    await vi.waitFor(() => expect(api.move).toHaveBeenCalledWith('b1', 'c', 'l1', null, 'a'));
    fixture.componentInstance.filter.set('');
    fixture.detectChanges();
    expect(order('Lobby 1')).toBe('cab');
    card('d').querySelector<HTMLElement>('.move')!.click();
    fixture.detectChanges();
    expect(entries().map((entry) => entry.textContent!.trim())).toEqual(['Lobby 1', 'Lobby 2', 'Unsorted']);
  });

  it('puts a team back and says why when a move is refused', async () => {
    await open();
    api.move.mockResolvedValue({ ok: false, status: 409, error: 'Bob is moving Team b' });
    menu('b', 'Lobby 2');
    expect(card('b').closest('section')?.getAttribute('aria-label')).toBe('Lobby 2');
    await vi.waitFor(() => expect(fixture.componentInstance.error()).toBe('Bob is moving Team b'));
    fixture.detectChanges();
    expect(api.move).toHaveBeenCalledWith('b1', 'b', 'l2', null, null);
    expect(card('b').closest('[data-list]')?.getAttribute('data-list')).toBe('unsorted');
  });

  const drag = (type: string, target: HTMLElement) => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };

  it('leaves a team dropped on its own card where it is', async () => {
    loaded = board({
      placements: ['a', 'b', 'c'].map((teamId, i) => ({ ...board().placements[0], teamId, rank: i + 1 })),
    });
    api.claim.mockResolvedValue({ ok: true, value: { held: true } });
    await open();
    for (const type of ['dragstart', 'dragover', 'drop', 'dragend']) drag(type, card('a'));
    await vi.waitFor(() => expect(api.release).toHaveBeenCalledWith('b1', 'a'));
    expect(api.move).not.toHaveBeenCalled();
    const cards = [...card('a').closest('section')!.querySelectorAll('article')];
    expect(cards.map((el) => el.getAttribute('aria-label'))).toEqual(['Team a', 'Team b', 'Team c']);
  });

  it('keeps a move that is answered late off the board opened since', async () => {
    await open();
    const page = fixture.componentInstance;
    for (const answer of [
      { ok: false, status: 409, error: 'Bob is moving Team b' },
      { ok: true, value: { moved: true, lobbyId: 'l2', rank: 5 } },
    ]) {
      let reply!: (result: unknown) => void;
      api.move.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
      card('b').querySelector<HTMLElement>('.move')!.click();
      const moving = page.moveTeam('l2');
      await vi.waitFor(() => expect(reply).toBeDefined());
      page.reload();
      await settle();
      reply(answer);
      await moving;
      fixture.detectChanges();
      expect(page.error()).toBeNull();
      expect(card('b').closest('[data-list]')?.getAttribute('data-list')).toBe('unsorted');
    }
  });

  it('calls a drop off when another board opens before the hold is answered', async () => {
    await open();
    const page = fixture.componentInstance;
    for (const answer of [
      { ok: true, value: { held: true } },
      { ok: true, value: { held: false, claim: { claimedByName: 'Bob' } } },
    ]) {
      let reply!: (result: unknown) => void;
      api.claim.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
      drag('dragstart', card('b'));
      drag('drop', card('a'));
      page.reload();
      await settle();
      reply(answer);
      await new Promise((resolve) => setTimeout(resolve));
      expect(page.error()).toBeNull();
    }
    expect(api.move).not.toHaveBeenCalled();
    // Only the hold it got is let go of.
    expect(api.release.mock.calls).toEqual([['b1', 'b']]);
  });

  it('starts the next round and names the teams left out', async () => {
    loaded = board({ status: 'published', rounds: [round(1, 'published')] });
    await open();
    click('Start Placement Day 2');
    api.startRound.mockResolvedValue({
      ok: true,
      value: { ...round(2, 'draft'), copied: 1, leftOut: ['Team b'] },
    });
    loaded = board({ ...round(2, 'draft'), rounds: [round(1, 'published'), round(2, 'draft')] });
    page().querySelector<HTMLButtonElement>('.confirm .primary')!.click();
    await vi.waitFor(() => expect(fixture.componentInstance.notice()).toContain('left out: Team b'));
    expect(api.load).toHaveBeenLastCalledWith('s', 2);
  });

  it('warns on an earlier round, which can still be reopened', async () => {
    loaded = board({
      status: 'published',
      rounds: [round(1, 'published'), round(2, 'draft')],
      nextRound: { ...board().nextRound!, matchDayId: 'd3', label: 'Placement Day 3', copies: round(2, 'draft') },
    });
    await open();
    expect(text()).toContain('This is an earlier round: Placement Day 2 has started');
    expect(buttons()).toContain('Reopen for changes');
    expect(buttons()).not.toContain('Start Placement Day 3');
  });

  it('stays busy until every action is answered', async () => {
    await open();
    const page = fixture.componentInstance;
    const answers: ((result: unknown) => void)[] = [];
    api.seed.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const [first, second] = [page.seed(), page.seed()];
    answers[0]({ ok: false, error: 'No' });
    await first;
    expect(page.busy()).toBe(true);
    answers[1]({ ok: false, error: 'No' });
    await second;
    expect(page.busy()).toBe(false);
  });

  it('sends edits of a lobby one at a time, and keeps a newer value when an older one fails', async () => {
    await open();
    click('2 lobbies ▾');
    const answers: ((result: unknown) => void)[] = [];
    api.editLobby.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const name = page().querySelector<HTMLInputElement>('[aria-label="Name of Lobby 1"]')!;
    const rename = (value: string) => {
      name.value = value;
      name.dispatchEvent(new Event('change'));
    };
    rename(' First ');
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    rename('Second');
    expect(api.editLobby).toHaveBeenCalledTimes(1);
    answers[0]({ ok: false, error: 'No' });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(name.value).toBe('Second');
    // Closing the panel doesn't lose an edit, and a new one still waits for it.
    click('Close');
    click('2 lobbies ▾');
    page().querySelector('[aria-label="Name of Lobby 2"]')!.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(answers).toHaveLength(2);
    answers[1]({ ok: false, error: 'No' });
    await vi.waitFor(() => expect(name.value).toBe('Lobby 1'));
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    expect(api.editLobby.mock.calls.map((call) => call[2])).toEqual([{ name: 'First' }, { name: 'Second' }, { name: 'Lobby 2' }]);
  });

  describe('with a placement day added after Final divisions started', () => {
    const final = { boardId: 'b2', round: 2, kind: 'divisions', matchDayId: null, label: 'Final divisions' } as const;
    const onFinal = (copied: 'draft' | 'published') =>
      board({
        ...final,
        status: 'draft',
        rounds: [round(1, copied), { ...final, status: 'draft' }],
        nextRound: { ...board().nextRound!, copies: round(1, copied), late: true },
      });

    it('starts it from the draft Final divisions, saying what it copies', async () => {
      loaded = onFinal('published');
      await open();
      click('Start Placement Day 2');
      expect(text()).toContain('as a copy of Placement Day 1?');
      expect(text()).toContain("Later rounds don't change");
      // Started third, but it comes before Final divisions.
      const added = { ...round(2, 'draft'), boardId: 'b3', round: 3 };
      api.startRound.mockResolvedValue({ ok: true, value: { ...added, copied: 1, leftOut: [] } });
      loaded = board({
        ...added,
        rounds: [round(1, 'published'), added, { ...final, status: 'draft' }],
        nextRound: null,
      });
      page().querySelector<HTMLButtonElement>('.confirm .primary')!.click();
      await vi.waitFor(() => expect(fixture.componentInstance.notice()).toContain("Later rounds didn't change"));
      fixture.detectChanges();
      expect(text()).toContain('This is an earlier round: Final divisions has started');
    });

    it('asks to publish the round it copies first', async () => {
      loaded = onFinal('draft');
      await open();
      click('Start Placement Day 2');
      expect(text()).toContain('Placement Day 1, which has to be published first');
      click('Open Placement Day 1');
      await vi.waitFor(() => expect(api.load).toHaveBeenLastCalledWith('s', 1));
    });
  });

  it('copies Discord IDs for /role-assign from a published round and lists players without one', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    loaded = board({ status: 'published', rounds: [round(1, 'published')] });
    await open();
    page().querySelector<HTMLButtonElement>('[aria-label="Copy Lobby 1 for /role-assign"]')!.click();
    // In the click itself, or the browser may refuse.
    expect(writeText).toHaveBeenCalledWith('10000000000000971 10000000000000972');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('Copied');
    });
    expect(text()).toContain('/role-assign list for Lobby 1');
    expect(text()).toContain('Left out, with no Discord ID: a3');
    vi.unstubAllGlobals();
  });

  it('keeps nothing on the page after signing out', async () => {
    await open();
    userId.set(null);
    fixture.detectChanges();
    fixture.detectChanges();
    expect(stopLive).toHaveBeenCalled();
    expect(fixture.componentInstance.board()).toBeNull();
    expect(text()).not.toContain('Team a');
  });
});
