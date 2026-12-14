import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterModule } from '@angular/router';

/** Worker route (worker/src/league-teams.ts). Public; never carries a team's status. */
const LEAGUE_TEAMS_API = '/api/league/teams';

export interface SignedUpTeam {
  teamName: string;
  submittedAt: string;
  players: string[];
}

interface LeagueTeamsResponse {
  season: { name: string } | null;
  teams: SignedUpTeam[];
}

/**
 * Every team that signed up for the current league season, in the order they
 * submitted. Dropped and rejected teams stay on the list, and the page never
 * says which teams those are.
 */
@Component({
  selector: 'app-league-teams',
  imports: [DatePipe, RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <h1>Signed-Up Teams</h1>
        @if (seasonName()) {
          <p class="subtitle">{{ seasonName() }} · in order of signup</p>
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
            <p class="muted">No team has signed up for this season yet. New signups can take a minute to appear.</p>
            <a routerLink="/league/signup" class="btn-primary">League Signup</a>
          </div>
        } @else {
          <p class="muted count">{{ teams().length }} {{ teams().length === 1 ? 'team' : 'teams' }}</p>
          <p class="muted note">New signups can take a minute to appear.</p>
          <ol class="teams">
            @for (team of teams(); track $index; let i = $index) {
              <li class="team">
                <span class="num">{{ i + 1 }}</span>
                <div class="team-main">
                  <h2>{{ team.teamName }}</h2>
                  <ul class="players">
                    @for (player of team.players; track $index) {
                      <li>{{ player }}</li>
                    }
                  </ul>
                </div>
                <time class="submitted" [attr.datetime]="team.submittedAt">
                  {{ team.submittedAt | date: 'MMM d, h:mm a' }}
                </time>
              </li>
            }
          </ol>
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
    .note { margin-top: -0.5rem; }
    .count { font-family: var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase; font-size: 11px; }
    .teams { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
    .team {
      display: grid;
      grid-template-columns: 2.5rem 1fr auto;
      align-items: start;
      gap: 1rem;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 1.1rem 1.25rem;
    }
    .num { font-family: var(--font-mono); font-size: 13px; color: var(--vesa-faint); padding-top: 3px; }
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
    .submitted { font-family: var(--font-mono); font-size: 11px; color: var(--vesa-faint); white-space: nowrap; padding-top: 4px; }
    @media (max-width: 560px) {
      .team { grid-template-columns: 2rem 1fr; }
      .submitted { grid-column: 2; padding-top: 0; }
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
  readonly teams = signal<SignedUpTeam[]>([]);
  readonly seasonName = signal<string | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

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
      this.teams.set(body.teams ?? []);
    } catch (err) {
      console.error('Could not load signed-up teams', err);
      this.error.set('Could not load the signed-up teams. Try again shortly.');
    } finally {
      this.loading.set(false);
    }
  }
}
