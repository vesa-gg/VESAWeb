import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { LeagueSeasonService } from '../../services/league-season.service';
import { filterTeams, matchingPlayers, SignedUpTeam, sortTeams } from './league-teams-filter';

/** Worker route (worker/src/league-teams.ts). Public; never carries a team's status. */
const LEAGUE_TEAMS_API = '/api/league/teams';

interface LeagueTeamsResponse {
  season: { name: string } | null;
  teams: SignedUpTeam[];
}

/**
 * Every team that signed up for the current league season, alphabetical by
 * team name, with a search over team and player names. Signup order and times
 * are never shown (the API doesn't send them). Dropped and rejected teams stay
 * on the list, and the page never says which teams those are.
 */
@Component({
  selector: 'app-league-teams',
  imports: [RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <h1>Signed-Up Teams</h1>
        @if (seasonName()) {
          <p class="subtitle">{{ seasonName() }}</p>
        }
      </div>

      <div class="page-body">
        @if (error()) {
          <p class="error-banner">{{ error() }}</p>
        } @else if (loading()) {
          <p class="muted center">Loading…</p>
        } @else if (teams().length === 0) {
          <div class="card center">
            <h2>No Teams Yet</h2>
            <p class="muted">No team has signed up for this season yet.</p>
            @if (leagueSeasons.showSignupLinks()) {
              <a routerLink="/league/signup" class="btn-primary">League Signup</a>
            }
          </div>
        } @else {
          <div class="toolbar">
            <label class="search">
              <span class="sr-only">Search teams and players</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <line x1="16.5" y1="16.5" x2="21" y2="21" />
              </svg>
              <input
                type="search"
                placeholder="Search teams or players"
                autocomplete="off"
                spellcheck="false"
                [value]="query()"
                (input)="onSearch($event)"
              >
            </label>
            <p class="muted count" aria-live="polite">
              @if (query().trim()) {
                {{ shown().length }} of {{ teams().length }} {{ teams().length === 1 ? 'team' : 'teams' }}
              } @else {
                {{ teams().length }} {{ teams().length === 1 ? 'team' : 'teams' }} · A–Z
              }
            </p>
          </div>

          @if (shown().length === 0) {
            <div class="card center">
              <p class="muted">No team or player matches “{{ query().trim() }}”.</p>
              <button type="button" class="btn-outline" (click)="query.set('')">Clear search</button>
            </div>
          } @else {
            <ul class="teams">
              @for (team of shown(); track team.teamName + '|' + team.players.join('|')) {
                <li class="team">
                  <h2>{{ team.teamName }}</h2>
                  <ul class="players">
                    @for (player of team.players; track $index) {
                      <li [class.match]="highlighted(team).has(player)">{{ player }}</li>
                    }
                  </ul>
                </li>
              }
            </ul>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .page { min-height: 100vh; background: var(--vesa-void); color: var(--vesa-text); padding-bottom: 5rem; }
    .page-header { text-align: center; padding: 48px 24px 8px; }
    .page-header h1 {
      font-family: var(--font-display);
      font-size: clamp(32px, 5vw, 52px);
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      margin: 0;
    }
    .subtitle {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      margin: 12px 0 0;
    }
    .back-link {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
      text-decoration: none;
      margin-bottom: 20px;
    }
    .page-body { max-width: 760px; margin: 2.5rem auto 0; padding: 0 1.5rem; display: flex; flex-direction: column; gap: 1rem; }
    .card { background: var(--vesa-panel); border: 1px solid var(--vesa-line); border-radius: 6px; padding: 2rem; }
    .center { text-align: center; }
    .card h2 { font-family: var(--font-display); text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 4px; }
    .card .muted { margin-bottom: 1.25rem; }
    .muted { color: var(--vesa-faint); font-size: 13px; margin: 0; }
    .count { font-family: var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase; font-size: 11px; }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
    }
    .toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem 1rem; }
    .search { position: relative; display: flex; align-items: center; flex: 1 1 280px; max-width: 380px; color: var(--vesa-faint); }
    .search svg { position: absolute; left: 12px; pointer-events: none; }
    .search input {
      width: 100%;
      padding: 10px 12px 10px 34px;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      color: var(--vesa-text);
      font-family: var(--font-mono);
      font-size: 13px;
      letter-spacing: 0.02em;
      transition: border-color 0.15s;
    }
    .search input::placeholder { color: var(--vesa-dim); }
    .search input:focus { outline: none; border-color: var(--vesa-blue); }
    .search:focus-within { color: var(--vesa-blue); }
    .teams { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
    .team {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 1.1rem 1.25rem;
    }
    .team h2 {
      font-family: var(--font-display);
      font-size: 18px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin: 0 0 6px;
      overflow-wrap: anywhere;
    }
    .players { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 14px; }
    .players li { overflow-wrap: anywhere; }
    .players li.match { color: var(--vesa-blue); }
    .btn-outline {
      margin-top: 1rem;
      background: none;
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 8px 16px;
      color: var(--vesa-text);
      font-family: var(--font-display);
      font-size: 12px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
    }
    .error-banner {
      font-size: 0.85rem;
      color: var(--vesa-red);
      background: var(--vesa-red-dim);
      border: 1px solid rgba(255, 44, 92, 0.35);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
    }
    .btn-primary {
      display: inline-block;
      border-radius: 4px;
      padding: 10px 20px;
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      text-decoration: none;
      background: var(--vesa-red);
      color: #fff;
    }
  `],
})
export class LeagueTeamsComponent implements OnInit {
  protected readonly leagueSeasons = inject(LeagueSeasonService);
  readonly teams = signal<SignedUpTeam[]>([]);
  readonly seasonName = signal<string | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly query = signal('');
  readonly shown = computed(() => filterTeams(this.teams(), this.query()));

  onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  /** Players to highlight in a team because they match the search. */
  highlighted(team: SignedUpTeam): Set<string> {
    return matchingPlayers(team, this.query());
  }

  async ngOnInit(): Promise<void> {
    try {
      const res = await fetch(LEAGUE_TEAMS_API);
      if (res.status === 404) {
        // LEAGUE_TEAMS_ENABLED is off on this environment.
        this.error.set("The signed-up teams list isn't open yet.");
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const body = (await res.json()) as LeagueTeamsResponse;
      this.seasonName.set(body.season?.name ?? null);
      // The API already sends teams A–Z with no times; sort again so the page
      // never shows signup order, whatever the API returns.
      this.teams.set(sortTeams((body.teams ?? []).map(({ teamName, players }) => ({ teamName, players }))));
    } catch (err) {
      console.error('Could not load signed-up teams', err);
      this.error.set('Could not load the signed-up teams. Try again shortly.');
    } finally {
      this.loading.set(false);
    }
  }
}
