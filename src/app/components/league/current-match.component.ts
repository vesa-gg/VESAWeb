import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { RouterModule } from '@angular/router';
import { Match } from '../../pages/league/division/division.component';
import { TwitchEmbedComponent } from './twitch-embed.component';
import { environment } from '../../../environments/environment';

@Component({
    selector: 'app-current-match',
    imports: [RouterModule, TwitchEmbedComponent],
    template: `
    @if (currentMatch || streamChannel) {
      <section class="current-match-section">
        <div class="current-match-content">
          <!-- Live match layout -->
          @if (currentMatch?.status === 'live' || (!currentMatch && streamChannel)) {
            <div class="current-match-header">
              <h2>Current Match</h2>
              <span class="live-indicator"><span class="live-dot"></span> LIVE</span>
            </div>
            @if (streamChannel && showTwitchEmbeds) {
              <app-twitch-embed [channel]="streamChannel" height="400px"></app-twitch-embed>
            }
            @if (currentMatch) {
              <div class="current-match-card">
                <div class="match-info">
                  <h3>{{ currentMatch.matchDay }}</h3>
                  <div class="match-details">
                    <span class="teams-count">{{ currentMatch.teamsCount }} Teams</span>
                  </div>
                  @if (currentMatch.gamesPlayed && currentMatch.totalGames) {
                    <div class="match-progress">
                      <span>Game {{ currentMatch.gamesPlayed }} of {{ currentMatch.totalGames }}</span>
                      <div class="progress-bar">
                        <div class="progress-fill" [style.width.%]="(currentMatch.gamesPlayed / currentMatch.totalGames) * 100"></div>
                      </div>
                    </div>
                  }
                </div>
                <div class="match-actions">
                  <a [routerLink]="['/match', currentMatch.id]" class="details-btn">View Details</a>
                </div>
              </div>
            }
          }
          <!-- Last played layout -->
          @if (currentMatch?.status === 'completed') {
            <div class="current-match-header">
              <h2>Last Played</h2>
            </div>
            @if (streamChannel && showTwitchEmbeds) {
              <app-twitch-embed [channel]="streamChannel" height="400px"></app-twitch-embed>
            }
            <a [routerLink]="['/match', currentMatch!.id]" class="last-played-card">
              <div class="last-played-info">
                <span class="last-played-label">{{ currentMatch!.matchDay }}</span>
                <span class="last-played-teams">{{ currentMatch!.teamsCount }} Teams</span>
              </div>
              <span class="last-played-cta">View Results →</span>
            </a>
          }
        </div>
      </section>
    }
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './current-match.component.css'
})
export class CurrentMatchComponent {
  @Input() currentMatch?: Match;
  @Input() streamChannel: string = '';

  readonly showTwitchEmbeds = environment.features.leagueTwitchEmbeds;
}
