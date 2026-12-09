import { Component, OnInit } from '@angular/core';
import { ChipComponent, SectionHeaderComponent, StatStripComponent, type StatItem } from '../../components/ui';
import { CommonModule } from '@angular/common';
import {ActivatedRoute, RouterLink} from "@angular/router";

interface RosterPlayer {
    playerId: string;      // Nhost players UUID
    displayName: string;
  }

  interface TeamProfile {
    id: string;            // Nhost league_teams UUID
    name: string;
    currentDivision: string;
    seasonsActive: number[];
    roster: RosterPlayer[];
    seasonRecords: SeasonRecord[];
    matchHistory: MatchDay[];
    rosterHistory: RosterHistoryEntry[];
  }

  interface SeasonRecord {
    season: number;
    division: string;        
    wins: number;
    losses: number;
    totalPoints: number;
    finalPlacement: number;
  }

  interface PlayerGameStats {
    displayName: string;
    kills: number;
    damage: number;
    assists: number;
  }

  interface GameResult {
    game: number;            
    placement: number;
    points: number;
    playerStats: PlayerGameStats[];
  }

  interface MatchDay {
    season: number;
    week: number;
    date: string;           
    totalPoints: number;
    games: GameResult[];
  }

interface RosterHistoryEntry {
    playerId: string;
    displayName: string;
    seasons: number[];
    role: 'starter' | 'sub';
    appearances: number;     // match days played
}

  // Mock data 
  const MOCK_TEAM: TeamProfile = {
    id: 'mock-team-1',
    name: 'Mock Squad',
    currentDivision: 'Pinnacle',
    seasonsActive: [13, 14],
    seasonRecords: [
      { season: 14, division: 'Pinnacle', wins: 5, losses: 3, totalPoints: 412,
  finalPlacement: 2 },
      { season: 13, division: 'Vanguard', wins: 6, losses: 2, totalPoints: 455,
  finalPlacement: 1 },
    ],
    roster: [
      { playerId: '1fba1255-3ba1-4ad3-89a3-a662fc968fce', displayName:
  'Unknownkrc' },
      { playerId: 'fd61e0a9-93f0-4993-a469-10c22793f352', displayName:
  'SlaYdge' },
      { playerId: '15a1791a-8577-4829-a540-bdb2ef91cc2b', displayName:
  'Risinium' },
    ],
    matchHistory: [
      {
        season: 14, week: 6, date: '2026-11-24', totalPoints: 58,
        games: [
          { game: 1, placement: 2, points: 18, playerStats: [
            { displayName: 'Unknownkrc', kills: 4, damage: 1120, assists: 2 },
            { displayName: 'SlaYdge', kills: 3, damage: 940, assists: 1 },
            { displayName: 'Risinium', kills: 2, damage: 610, assists: 3 },
          ]},
          { game: 2, placement: 1, points: 40, playerStats: [
            { displayName: 'Unknownkrc', kills: 6, damage: 1780, assists: 1 },
            { displayName: 'SlaYdge', kills: 5, damage: 1450, assists: 2 },
            { displayName: 'Risinium', kills: 3, damage: 890, assists: 4 },
          ]},
        ],
      },
      {
        season: 14, week: 5, date: '2026-11-17', totalPoints: 22,
        games: [
          { game: 1, placement: 7, points: 9, playerStats: [] },
          { game: 2, placement: 4, points: 13, playerStats: [] },
        ],
      },
    ],
    rosterHistory: [
        { playerId: '1fba1255-3ba1-4ad3-89a3-a662fc968fce', displayName:
    'Unknownkrc', seasons: [13, 14], role: 'starter', appearances: 14 },
        { playerId: 'fd61e0a9-93f0-4993-a469-10c22793f352', displayName:
    'SlaYdge', seasons: [13, 14], role: 'starter', appearances: 13 },
        { playerId: '5987d79a-3cc8-4089-9125-84923997ee15', displayName:
    'Bugala', seasons: [13], role: 'starter', appearances: 7 },
        { playerId: '82710b76-a63f-401b-8d2e-a83e2c6b82d5', displayName:
    'HmItzJJ', seasons: [14], role: 'sub', appearances: 2 },
    ],
  };

@Component({
  selector: 'app-team-profile',
  standalone: true,
  imports: [CommonModule, ChipComponent, RouterLink, SectionHeaderComponent, StatStripComponent],
 template: ` <ng-container *ngIf="!team">
    <div class="state-msg error">Team not found.</div>
  </ng-container>

  <section class="wrap block" *ngIf="team">
    <p class="eyebrow"><span class="tick">▸</span> VESA // LEAGUE TEAM</p>
    <div class="name-row">
      <h1>{{ team.name }}</h1>
      <app-chip variant="blue">{{ team.currentDivision }}</app-chip>
    </div>

    <p class="mono seasons">Seasons {{ team.seasonsActive.join(' · ') }}</p>

    <div class="roster">
      <a *ngFor="let p of team.roster" [routerLink]="['/players', p.playerId]">
        <app-chip variant="neutral">{{ p.displayName }}</app-chip>
      </a>
    </div>
    <div class="block-sm">
    <app-stat-strip [stats]="summaryStats" />
  </div>
    <div class="block-sm">
    <app-section-header index="01" title="Season Record" />
    <div class="table-scroll">
      <table class="table">
        <thead>
          <tr>
            <th>Season</th>
            <th>Division</th>
            <th>W / L</th>
            <th>Points</th>
            <th>Placement</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let r of team.seasonRecords">
            <td>S{{ r.season }}</td>
            <td>{{ r.division }}</td>
            <td class="mono">{{ r.wins }} / {{ r.losses }}</td>
            <td class="mono">{{ r.totalPoints }}</td>
            <td><app-chip [variant]="placementVariant(r.finalPlacement)">
              #{{ r.finalPlacement }}</app-chip>
            </td>
            <td>
              <a class="div-link" [routerLink]="['/league', r.division.toLowerCase()]">View division ↗</a>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
   <div class="block-sm">
    <app-section-header index="02" title="Match History" />
    <div class="table-scroll">
      <table class="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Week</th>
            <th>Points</th>
            <th>Games</th>
          </tr>
        </thead>
        <tbody>
          <ng-container *ngFor="let d of team.matchHistory">
            <tr class="clickable" (click)="toggleDay(d.season + '_' + d.week)">
              <td>
                <span class="chev">{{ expandedDays.has(d.season + '_' + d.week) ? '▾' : '▸' }}</span>
                {{ d.date | date: 'MMM d, y' }}
              </td>
              <td>S{{ d.season }} · W{{ d.week }}</td>
              <td class="mono">{{ d.totalPoints }}</td>
              <td class="mono">{{ d.games.length }}</td>
            </tr>

            <tr *ngIf="expandedDays.has(d.season + '_' + d.week)" class="expanded-row">
              <td colspan="4">
                <div class="games">
                  <div *ngFor="let g of d.games" class="game">
                    <div class="game-head">
                      <span class="game-label">Game {{ g.game }}</span>
                      <app-chip [variant]="placementVariant(g.placement)">#{{ g.placement }}</app-chip>
                      <span class="game-pts mono">{{ g.points }} pts</span>
                    </div>

                    <div *ngIf="g.playerStats.length > 0; else noStats" class="player-cards">
                      <div *ngFor="let p of g.playerStats" class="player-card">
                        <span class="pc-name">{{ p.displayName }}</span>
                        <div class="pc-stats mono">
                          <span><b>{{ p.kills }}</b> K</span>
                          <span><b>{{ p.assists }}</b> A</span>
                          <span><b>{{ p.damage }}</b> DMG</span>
                        </div>
                      </div>
                    </div>
                    <ng-template #noStats>
                      <span class="no-data">No player stats for this game.</span>
                    </ng-template>
                  </div>
                </div>
              </td>
            </tr>
          </ng-container>
        </tbody>
      </table>
    </div>
  </div>
  <div class="block-sm">
    <app-section-header index="03" title="Roster History" />
    <div class="table-scroll">
      <table class="table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Seasons</th>
            <th>Role</th>
            <th>Appearances</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let m of team.rosterHistory">
            <td>
              <a [routerLink]="['/players', m.playerId]">{{ m.displayName
  }}</a>
            </td>
            <td class="mono">{{ m.seasons.join(', ') }}</td>
            <td>
              <app-chip [variant]="m.role === 'sub' ? 'neutral' : 'blue'">{{
  m.role }}</app-chip>
            </td>
            <td class="mono">{{ m.appearances }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  </section>
    `,
     styleUrl: './team-profile.css',
})

export class TeamProfileComponent implements OnInit {
    teamId = '';
    team: TeamProfile  | null = null;
    expandedDays = new Set<string>();

    constructor(private route: ActivatedRoute) {}

    get summaryStats(): StatItem[] {
      if (!this.team) return [];
      const records = this.team.seasonRecords;
      const wins = records.reduce((sum, r) => sum + r.wins, 0);
      const losses = records.reduce((sum, r) => sum + r.losses, 0);
      const best = Math.min(...records.map((r) => r.finalPlacement));

      return [
        { label: 'Seasons', value: this.team.seasonsActive.length },
        { label: 'Record', value: `${wins}–${losses}` },
        { label: 'Best finish', value: `#${best}` },
        { label: 'Match days', value: this.team.matchHistory.length },
      ];
    }

    placementVariant(place: number): 'red' | 'blue' | 'neutral' {
      if (place === 1) return 'red';
      if (place <= 3) return 'blue';
      return 'neutral';
    }

    ngOnInit() {
        this.teamId = this.route.snapshot.paramMap.get('id') ?? '';
        this.team = MOCK_TEAM; 
    }
    toggleDay(key: string) {
      if (this.expandedDays.has(key)) {
        this.expandedDays.delete(key);
      } else {
        this.expandedDays.add(key);
      }
    }
 }
 
