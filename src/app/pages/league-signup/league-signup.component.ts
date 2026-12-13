import { Component, OnInit, ChangeDetectionStrategy, inject } from '@angular/core';

import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NhostService, Player } from '../../services/nhost.service';
import { LeagueScheduleComponent } from '../../components/league/league-schedule.component';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import { CURRENT_SEASON, SEASON_SCHEDULE } from '../../config/season';
import {
  RANKS,
  VESA_DIVISIONS,
  PLATFORMS,
  SignupPlayer,
  SignupPayload,
  LeagueSignupService,
  overstatPlayerUrl,
  validateOverstatLink,
} from '../../services/league-signup.service';
import {
  ApplicationQuestion,
  ApplicationSection,
  LeagueApplicationAnswers,
  LeagueApplicationService,
  answersToSubmit,
  isSectionComplete,
} from '../../services/league-application.service';
import { LeagueMember, LeagueMembersService } from '../../services/league-members.service';
import { AuthService } from '../../auth/auth.service';
import { environment } from '../../../environments/environment';

interface RosterPlayer {
  rank: string;
  vesaDivision: string;
  previousTeamName: string;
  overstatLink: string;
  platform: string;
}

interface PlayerMeta {
  overstatLocked: boolean;
  overstatLoading: boolean;
}

interface SignupForm {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: RosterPlayer[];
}

const DISCORD_JOINED_KEY = 'vesa-league-discord-joined';

interface SignupStep {
  label: string;
  /** The application section this step shows; none for Team & Roster. */
  section?: ApplicationSection;
}

const APPLICATION_STEPS: SignupStep[] = [
  { label: 'About Your Team', section: 'team' },
  { label: 'League Rules', section: 'rules' },
];

function emptyRosterPlayer(): RosterPlayer {
  return { rank: '', vesaDivision: '', previousTeamName: '', overstatLink: '', platform: '' };
}

/**
 * League signup with the league application. Team and roster first, then,
 * when the season has an application form, About Your Team and League Rules.
 * A season without a form takes the signup alone. The application questions
 * come from the season's form in Nhost (core's LeagueApplicationService, via
 * the Worker). Players are picked from League Discord members, and the
 * signed-in user must be one of them; the Worker checks both again.
 */
@Component({
    selector: 'app-league-signup',
    imports: [RouterModule, FormsModule, LeagueScheduleComponent, ApplicationQuestionsComponent],
    template: `
    <div class="signup-container">
      <div class="signup-header">
        <a routerLink="/league" class="back-link">← League Overview</a>
        <span class="badge">Season {{ season }}</span>
        <h1>League Signup & Application</h1>
        <p class="sub">
          Register your team for VESA League play and tell us why you're a good fit. Provide accurate
          rank and experience info — it directly affects division placement for all 60 players in a lobby.
          If spots are full or a season is underway, your team is added to the waitlist automatically.
        </p>
      </div>

      <div class="signup-body">

        <!-- Discord join gate -->
        @if (!discordJoined && !submitted) {
          <div class="discord-gate">
            <div class="auth-icon">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z"/>
              </svg>
            </div>
            <h2>Join the League Discord First</h2>
            <p>
              Admins coordinate placements, waitlist updates, and roster changes over Discord.
              Join the server before registering — your team can't be reached otherwise.
            </p>
            <a class="btn-discord-signin" [href]="discordInviteUrl" target="_blank" rel="noopener noreferrer">
              <svg class="discord-logo" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z"/>
              </svg>
              Join VESA League Discord
            </a>
            <button class="btn-continue" (click)="acknowledgeDiscordJoined()">I've joined — Continue to signup</button>
          </div>
        }

        <!-- Signups closed, or the signup failed to load: nothing to fill in -->
        @if (discordJoined && !submitted && formError) {
          <div class="discord-gate">
            <h2>{{ signupsClosed ? 'Signups Are Closed' : 'Signup Unavailable' }}</h2>
            <p>{{ formError }}</p>
          </div>
        }

        <!-- Sign-in gate: only signed-in users can apply -->
        @if (discordJoined && !submitted && !formError && authReady && !auth.signedIn()) {
          <div class="discord-gate">
            <h2>Sign In to Apply</h2>
            <p>
              Sign in with Discord so admins know who submitted your team's application.
              You'll come straight back to this page.
            </p>
            <button type="button" class="btn-submit centered" (click)="auth.signIn('/league/signup')">Sign in with Discord</button>
          </div>
        }

        <!-- Form -->
        @if (discordJoined && !submitted && !formError && auth.signedIn()) {
          <div class="form-card">
            @if (steps.length > 1) {
              <ol class="stepper" aria-label="Signup steps">
                @for (s of steps; track s.label; let i = $index) {
                  <li [class.active]="step === i + 1" [class.done]="step > i + 1"
                    [attr.aria-current]="step === i + 1 ? 'step' : null">
                    <span class="step-num">{{ i + 1 }}</span>{{ s.label }}
                  </li>
                }
              </ol>
            }

            <form (ngSubmit)="onSubmit()" #signupForm="ngForm">
              <!-- Step 1: team and roster. Hidden, not removed, so the form keeps validating it. -->
              <div [hidden]="step !== 1">
                <div class="form-section">
                  <h3>Team</h3>
                  <div class="field-group">
                    <label for="teamName">Team Name <span class="required">*</span></label>
                    <input id="teamName" type="text" [(ngModel)]="form.teamName" name="teamName"
                      required maxlength="100" placeholder="e.g. Night Owls" class="input" />
                  </div>
                  <div class="field-group">
                    <label for="compExperience">Competitive Experience <span class="required">*</span></label>
                    <input id="compExperience" type="text" [(ngModel)]="form.compExperience" name="compExperience"
                      required maxlength="500" placeholder="e.g. ~2 days/wk for 2 yrs, EEC" class="input" />
                    <span class="field-hint">Scrim frequency, how long you've been playing competitively, main servers (EEC, NAE, NAW, etc.)</span>
                  </div>
                  <div class="field-group">
                    <label for="daysUnableToPlay">Scheduling Conflicts</label>
                    <textarea id="daysUnableToPlay" rows="2" [(ngModel)]="form.daysUnableToPlay" name="daysUnableToPlay"
                      maxlength="1000" class="input"
                      placeholder="e.g. One player can't make Tuesdays until February; we'd sub for those weeks"></textarea>
                    <span class="field-hint">If you have a scheduling conflict, what is it, and how much does it affect your team's ability to play? Leave blank for an open schedule.</span>
                  </div>
                </div>

                @for (idx of playerIndices; track idx) {
                  <div class="form-section">
                    <h3>
                      Player {{ idx + 1 }}
                      @if (idx === 0) {
                        <span class="captain-tag">Captain</span>
                      }
                    </h3>
                    <div class="field-group">
                      <label [for]="'disc-' + idx">Discord Member <span class="required">*</span></label>
                      @if (memberSelections[idx]; as member) {
                        <div class="player-chip">
                          <img [src]="member.avatarUrl" class="chip-avatar" alt="" />
                          <span class="chip-name">{{ member.displayName }}</span>
                          <span class="chip-username">&#64;{{ member.username }}</span>
                          <button type="button" class="chip-clear" (click)="clearMember(idx)">Change</button>
                        </div>
                      } @else {
                        <div class="autocomplete-wrap">
                          <input [id]="'disc-' + idx" type="text" [ngModel]="memberQueries[idx]" [name]="'disc' + idx"
                            [ngModelOptions]="{ standalone: true }"
                            placeholder="Search the League Discord by name…" class="input" autocomplete="off"
                            (input)="onMemberInput(idx, $any($event.target).value)"
                            (blur)="scheduleHideSearch(idx)"
                            (focus)="memberSearchVisible[idx] = memberSearchResults[idx].length > 0" />
                          @if (memberSearchVisible[idx]) {
                            <div class="search-dropdown">
                              @for (m of memberSearchResults[idx]; track m.discordId) {
                                <div class="search-result" (mousedown)="selectMember(idx, m)">
                                  <img [src]="m.avatarUrl" class="result-avatar" alt="" />
                                  <span class="result-name">{{ m.displayName }}</span>
                                  <span class="result-username">&#64;{{ m.username }}</span>
                                </div>
                              } @empty {
                                <div class="search-empty">No League Discord members match. Every player must join the server first.</div>
                              }
                            </div>
                          }
                        </div>
                      }
                      @if (idx === 0) {
                        <span class="field-hint">Every player must be in the League Discord, and you must be one of the three players.</span>
                      }
                      @if (duplicateMember(idx)) {
                        <span class="field-error">This member is already on the roster.</span>
                      }
                    </div>
                    <div class="field-grid-2">
                      <div class="field-group">
                        <label [for]="'rank-' + idx">Rank <span class="required">*</span></label>
                        <select [id]="'rank-' + idx" [(ngModel)]="form.players[idx].rank" [name]="'rank' + idx" required class="input">
                          <option value="">Select…</option>
                          @for (r of ranks; track r) {
                            <option [value]="r.value">{{ r.label }}</option>
                          }
                        </select>
                        <span class="field-hint">Highest rank achieved in the most recent ranked split with a decent number of games played.</span>
                      </div>
                      <div class="field-group">
                        <label [for]="'div-' + idx">Previous VESA Division <span class="required">*</span></label>
                        <select [id]="'div-' + idx" [(ngModel)]="form.players[idx].vesaDivision" [name]="'div' + idx" required class="input">
                          <option value="">Select…</option>
                          @for (d of vesaDivisions; track d) {
                            <option [value]="d.value">{{ d.label }}</option>
                          }
                        </select>
                        <span class="field-hint">Select "None" if this player hasn't been on a VESA roster (subbing doesn't count).</span>
                      </div>
                    </div>
                    @if (form.players[idx].vesaDivision && form.players[idx].vesaDivision !== 'None') {
                      <div class="field-group">
                        <label [for]="'prevteam-' + idx">Previous Season Team Name</label>
                        <input [id]="'prevteam-' + idx" type="text" [(ngModel)]="form.players[idx].previousTeamName" [name]="'prevteam' + idx"
                          maxlength="100" placeholder="Team this player was on last VESA season" class="input" />
                      </div>
                    }
                    <div class="field-grid-2">
                      <div class="field-group">
                        <label [for]="'overstat-' + idx">
                          Overstat Link
                          @if (!playerMeta[idx].overstatLocked) {
                            <span class="required">*</span>
                          }
                        </label>
                        @if (!playerMeta[idx].overstatLocked) {
                          <div class="overstat-wrap">
                            <input
                              [id]="'overstat-' + idx"
                              type="text"
                              [(ngModel)]="form.players[idx].overstatLink"
                              [name]="'overstat' + idx"
                              required
                              placeholder="https://overstat.gg/… or None"
                              class="input"
                              [class.input-loading]="playerMeta[idx].overstatLoading"
                              [readonly]="playerMeta[idx].overstatLoading"
                              (blur)="onOverstatBlur(idx)"
                              />
                            @if (playerMeta[idx].overstatLoading) {
                              <span class="overstat-spinner" aria-label="Looking up…"></span>
                            }
                          </div>
                          @if (overstatErrors[idx]) {
                            <span class="field-error">{{ overstatErrors[idx] }}</span>
                          }
                        } @else {
                          <div class="linked-pill">
                            <span class="linked-badge">Linked</span>
                          </div>
                        }
                      </div>
                      <div class="field-group">
                        <label [for]="'platform-' + idx">Platform <span class="required">*</span></label>
                        <select [id]="'platform-' + idx" [(ngModel)]="form.players[idx].platform" [name]="'platform' + idx" required class="input">
                          <option value="">Select…</option>
                          @for (p of platforms; track p) {
                            <option [value]="p.value">{{ p.label }}</option>
                          }
                        </select>
                      </div>
                    </div>
                  </div>
                }

                <div class="form-section">
                  <h3>Anything Else? <span class="section-note">— optional</span></h3>
                  <div class="field-group">
                    <textarea [(ngModel)]="form.additionalComments" name="additionalComments" rows="3" class="input"
                      maxlength="1000" placeholder="Anything that could help admins sort or prioritize your team"></textarea>
                  </div>
                </div>
              </div>

              <!-- Step 2: why the team is a good fit -->
              @if (currentSection() === 'team') {
                <div class="form-section">
                  <h3>About Your Team</h3>
                  <p class="section-intro">
                    Help admins understand who you are and how you play. There are no wrong answers;
                    honest ones help us place you in the right division.
                  </p>
                  <app-application-questions [questions]="questions" section="team" [answers]="answers" />
                </div>
              }

              <!-- Step 3: league rules -->
              @if (currentSection() === 'rules') {
                <div class="form-section">
                  <h3>League Rules</h3>
                  <p class="section-intro">
                    Answer from the <a routerLink="/league">league rules and schedule</a>.
                  </p>
                  <app-application-questions [questions]="questions" section="rules" [answers]="answers" />
                </div>
              }

              <div class="form-footer">
                @if (step === 1) {
                  <p class="form-note">
                    Inaccurate rank or experience info affects division placement for every team in
                    your lobby. Admins will reach out via Discord once your {{ formId ? 'application' : 'signup' }} is reviewed.
                    Teams are waitlisted automatically if spots are full or the season is underway.
                  </p>
                }
                @if (submitError) {
                  <p class="error-banner">{{ submitError }}</p>
                }
                <div class="footer-buttons">
                  @if (step > 1) {
                    <button type="button" class="btn-outline" (click)="back()">Back</button>
                  }
                  @if (step < steps.length) {
                    <button type="button" class="btn-submit" [disabled]="!canContinue(signupForm.invalid ?? true)" (click)="next()">Next</button>
                  } @else {
                    <button type="submit" class="btn-submit" [disabled]="signupForm.invalid || !canContinue(false) || submitting">
                      {{ submitting ? 'Submitting…' : formId ? 'Submit Application' : 'Submit Signup' }}
                    </button>
                  }
                </div>
              </div>
            </form>
          </div>
        }

        <!-- Success -->
        @if (submitted) {
          <div class="success-card">
            <div class="success-icon">✓</div>
            <h2>{{ formId ? 'Application' : 'Signup' }} Received</h2>
            <p>
              We've received the {{ formId ? 'application' : 'signup' }} for <strong>{{ form.teamName }}</strong>.
              League admins will reach out via Discord once your team has been reviewed and placed.
            </p>
            @if (formId) {
              <p>
                Any of your three players can view or edit it on
                <a routerLink="/league/application" [queryParams]="teamId ? { team: teamId } : {}">My Application</a> until signups close or admins review it.
              </p>
            }
            <div class="success-actions">
              <a [href]="discordInviteUrl" target="_blank" rel="noopener noreferrer" class="btn-discord">
                Join League Discord
              </a>
              <a routerLink="/league" class="btn-outline">Back to League Overview</a>
            </div>
          </div>
        }

      </div>

      <app-league-schedule [dates]="scheduleEntries"></app-league-schedule>

    </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    .signup-container {
      min-height: 100vh;
      width: 100%;
      background: var(--vesa-void);
      color: var(--vesa-text);
      padding-bottom: 5rem;
    }

    .signup-header {
      text-align: center;
      padding: 48px 24px 8px;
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
      transition: color 0.15s;
    }
    .back-link:hover { color: var(--vesa-text); }

    .badge {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      background: var(--vesa-red-dim);
      color: var(--vesa-red);
      padding: 5px 12px;
      border-radius: 4px;
      margin-bottom: 14px;
      margin-left: 0.5rem;
    }

    .signup-header h1 {
      font-family: var(--font-display);
      font-size: clamp(32px, 5vw, 52px);
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      line-height: 1;
      margin: 0 0 14px;
      color: var(--vesa-text);
      text-wrap: balance;
    }

    .sub {
      color: var(--vesa-dim);
      font-size: 15px;
      max-width: 580px;
      margin: 0 auto;
      line-height: 1.7;
    }

    .signup-body {
      max-width: 760px;
      margin: 2.5rem auto 0;
      padding: 0 1.5rem;
    }

    /* Discord join gate */
    .discord-gate {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 3.5rem 2rem;
      text-align: center;
    }

    .auth-icon {
      color: #5865f2;
      margin-bottom: 1rem;
    }
    .auth-icon svg { width: 44px; height: 44px; }
    .discord-gate h2 {
      font-family: var(--font-display);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      margin: 0 0 0.6rem;
      color: var(--vesa-text);
    }
    .discord-gate p {
      color: var(--vesa-dim);
      margin: 0 auto 2rem;
      max-width: 380px;
      line-height: 1.6;
      font-size: 14px;
    }

    .btn-discord-signin {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      background: #5865f2;
      color: #fff;
      border: none;
      border-radius: 4px;
      padding: 12px 24px;
      font-family: var(--font-display);
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      text-decoration: none;
      cursor: pointer;
      transition: background 0.15s, opacity 0.15s;
    }
    .btn-discord-signin:hover { background: #4752c4; }

    .discord-logo { width: 1.2rem; height: 1.2rem; flex-shrink: 0; }

    .btn-continue {
      display: block;
      margin: 1.1rem auto 0;
      background: none;
      border: none;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-dim);
      text-decoration: underline;
      cursor: pointer;
      transition: color 0.15s;
    }
    .btn-continue:hover { color: var(--vesa-text); }

    /* Form card */
    .form-card {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 2rem;
    }

    .form-section {
      margin-bottom: 2rem;
      padding-bottom: 2rem;
      border-bottom: 1px solid var(--vesa-line);
    }
    .form-section:last-of-type { border-bottom: none; }

    .form-section h3 {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 400;
      text-transform: uppercase;
      letter-spacing: 0.2em;
      color: var(--vesa-faint);
      margin: 0 0 1rem;
      padding-bottom: 0.5rem;
      border-bottom: 1px solid var(--vesa-line);
    }

    .captain-tag {
      background: var(--vesa-red-dim);
      color: var(--vesa-red);
      font-family: var(--font-mono);
      font-size: 9px;
      padding: 3px 8px;
      border-radius: 3px;
      text-transform: uppercase;
      letter-spacing: 0.14em;
    }

    .section-note {
      font-family: var(--font-body);
      text-transform: none;
      letter-spacing: 0;
      color: rgba(235, 235, 245, 0.3);
    }

    /* Field layouts */
    .field-group {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      margin-bottom: 1rem;
    }

    .field-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
    }

    label {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-dim);
    }

    .required { color: var(--vesa-red); }

    .field-hint {
      font-size: 0.76rem;
      color: var(--vesa-faint);
      line-height: 1.5;
    }

    .field-error {
      font-size: 0.76rem;
      color: var(--vesa-red);
      line-height: 1.5;
    }

    .input {
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
      color: var(--vesa-text);
      font-size: 0.93rem;
      width: 100%;
      box-sizing: border-box;
      transition: border-color 0.15s, background 0.15s;
      font-family: inherit;
      resize: vertical;
    }
    .input:focus { outline: none; border-color: var(--vesa-blue); background: var(--vesa-blue-dim); }
    .input option { background: #12121e; color: var(--vesa-text); }
    .input::placeholder { color: var(--vesa-faint); }

    /* Autocomplete */
    .autocomplete-wrap { position: relative; }

    .search-dropdown {
      position: absolute;
      top: calc(100% + 4px);
      left: 0; right: 0;
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-blue);
      border-radius: 4px;
      overflow: hidden;
      z-index: 100;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    }

    .search-result {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      padding: 0.6rem 0.9rem;
      cursor: pointer;
      transition: background 0.12s;
      border-bottom: 1px solid var(--vesa-line);
    }
    .search-result:last-child { border-bottom: none; }
    .search-result:hover { background: var(--vesa-blue-dim); }

    .result-name { font-size: 0.92rem; color: var(--vesa-text); flex: 1; }

    .result-overstat-dot {
      width: 0.55rem; height: 0.55rem;
      border-radius: 50%;
      background: #10b981;
      flex-shrink: 0;
    }

    .player-chip {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      background: var(--vesa-blue-dim);
      border: 1px solid rgba(61, 155, 255, 0.35);
      border-radius: 4px;
      padding: 0.35rem 0.5rem;
      width: fit-content;
      max-width: 100%;
    }

    .chip-avatar {
      width: 2rem;
      height: 2rem;
      border-radius: 50%;
      object-fit: cover;
      flex-shrink: 0;
    }

    .chip-avatar-placeholder {
      width: 2rem;
      height: 2rem;
      border-radius: 50%;
      background: #5865f2;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
      font-weight: 700;
      color: #fff;
      flex-shrink: 0;
      text-transform: uppercase;
    }

    .chip-name {
      font-size: 0.95rem;
      font-weight: 600;
      color: var(--vesa-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .chip-clear {
      background: transparent;
      border: 1px solid var(--vesa-line-strong);
      border-radius: 3px;
      color: var(--vesa-dim);
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      padding: 0.25rem 0.65rem;
      cursor: pointer;
      transition: border-color 0.15s, color 0.15s;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .chip-clear:hover {
      border-color: var(--vesa-red);
      color: var(--vesa-red);
    }

    .input-loading {
      border-color: rgba(61, 155, 255, 0.35) !important;
      color: var(--vesa-faint);
      cursor: wait;
    }

    .overstat-wrap {
      position: relative;
    }

    .overstat-spinner {
      position: absolute;
      right: 0.75rem;
      top: 50%;
      transform: translateY(-50%);
      width: 0.9rem;
      height: 0.9rem;
      border: 2px solid rgba(61, 155, 255, 0.25);
      border-top-color: var(--vesa-blue);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
      pointer-events: none;
    }

    @keyframes spin { to { transform: translateY(-50%) rotate(360deg); } }

    .linked-pill {
      display: flex;
      align-items: center;
      height: 2.3rem;
      padding: 0 0.9rem;
      background: rgba(16, 185, 129, 0.06);
      border: 1px solid rgba(16, 185, 129, 0.3);
      border-radius: 4px;
    }

    .linked-badge {
      display: inline-block;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.4);
      color: #10b981;
      font-family: var(--font-mono);
      font-size: 9px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      padding: 2px 8px;
      border-radius: 3px;
    }

    /* Footer */
    .form-footer { display: flex; flex-direction: column; gap: 1rem; }

    .form-note {
      font-size: 0.81rem;
      color: var(--vesa-faint);
      line-height: 1.65;
      margin: 0;
    }

    .error-banner {
      font-size: 0.85rem;
      color: var(--vesa-red);
      background: var(--vesa-red-dim);
      border: 1px solid rgba(255, 44, 92, 0.35);
      border-radius: 4px;
      padding: 0.65rem 0.9rem;
      margin: 0;
    }

    .btn-submit {
      background: var(--vesa-red);
      color: #fff; border: none; border-radius: 4px;
      padding: 12px 26px;
      font-family: var(--font-display);
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      cursor: pointer;
      transition: background 0.15s, box-shadow 0.15s, opacity 0.15s;
      align-self: flex-end;
    }
    .btn-submit:hover:not(:disabled) {
      background: var(--vesa-red-bright);
      box-shadow: 0 0 24px rgba(255, 44, 92, 0.35);
    }
    .btn-submit:disabled { opacity: 0.4; cursor: not-allowed; }

    /* Success */
    .success-card {
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line);
      border-radius: 6px;
      padding: 3rem 2rem;
      text-align: center;
    }

    .success-icon {
      width: 3.5rem; height: 3.5rem; border-radius: 6px;
      background: var(--vesa-red-dim);
      border: 1px solid var(--vesa-red);
      display: flex; align-items: center; justify-content: center;
      font-size: 1.5rem; color: var(--vesa-red); margin: 0 auto 1.5rem;
    }

    .success-card h2 {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      margin: 0 0 1rem;
      color: var(--vesa-text);
    }
    .success-card p { color: var(--vesa-dim); line-height: 1.7; margin: 0 0 0.75rem; }

    .success-actions {
      display: flex; gap: 1rem; justify-content: center;
      flex-wrap: wrap; margin-top: 1.5rem;
    }

    .btn-discord {
      display: inline-block; background: #5865f2; color: #fff;
      padding: 10px 20px; border-radius: 4px; text-decoration: none;
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      transition: background 0.15s;
    }
    .btn-discord:hover { background: #4752c4; }

    .btn-outline {
      display: inline-block; background: transparent; color: var(--vesa-text);
      border: 1px solid var(--vesa-line-strong); padding: 10px 20px;
      border-radius: 4px; text-decoration: none;
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      transition: border-color 0.15s, color 0.15s;
    }
    .btn-outline:hover { border-color: var(--vesa-blue); color: var(--vesa-blue); }

    @media (max-width: 600px) {
      .field-grid-2 { grid-template-columns: 1fr; }
      .form-card { padding: 1.5rem 1rem; }
      .btn-submit { align-self: stretch; }
    }

    .footer-buttons { display: flex; justify-content: flex-end; gap: 0.75rem; }
    .footer-buttons .btn-outline { cursor: pointer; }
    .btn-submit.centered { align-self: center; margin-top: 0.5rem; }
    .section-intro { color: var(--vesa-dim); font-size: 14px; line-height: 1.6; margin: 0 0 1.25rem; }
    .section-intro a, .success-card a:not([class]) { color: var(--vesa-blue); }
    .chip-username, .result-username { color: var(--vesa-faint); font-family: var(--font-mono); font-size: 11px; }
    .result-avatar { width: 22px; height: 22px; border-radius: 50%; }
    .search-result { display: flex; align-items: center; gap: 8px; }
    .search-empty { padding: 10px 12px; font-size: 13px; color: var(--vesa-faint); }
    .stepper {
      display: flex;
      gap: 1.5rem;
      list-style: none;
      padding: 0;
      margin: 0 0 1.75rem;
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .stepper li { display: flex; align-items: center; gap: 8px; }
    .stepper .step-num {
      display: inline-flex; align-items: center; justify-content: center;
      width: 22px; height: 22px; border-radius: 50%;
      border: 1px solid var(--vesa-line-strong);
    }
    .stepper li.active { color: var(--vesa-text); }
    .stepper li.active .step-num { border-color: var(--vesa-red); background: var(--vesa-red-dim); }
    .stepper li.done .step-num { border-color: var(--vesa-blue); color: var(--vesa-blue); }

    @media (max-width: 600px) {
      .footer-buttons > * { flex: 1; }
      .stepper { gap: 0.75rem; flex-wrap: wrap; }
    }
  `]
})
export class LeagueSignupComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly nhostService = inject(NhostService);
  private readonly leagueSignupService = inject(LeagueSignupService);
  private readonly leagueApplicationService = inject(LeagueApplicationService);
  private readonly leagueMembersService = inject(LeagueMembersService);

  submitted = false;
  /** The new team's id, for the link to its application. */
  teamId: string | null = null;
  submitting = false;
  submitError: string | null = null;
  discordJoined = false;
  /** False until a stored session has been restored, so signed-in users don't see the sign-in gate flash. */
  authReady = false;

  readonly ranks = RANKS;
  readonly vesaDivisions = VESA_DIVISIONS;
  readonly platforms = PLATFORMS;
  readonly scheduleEntries = SEASON_SCHEDULE;
  readonly season = CURRENT_SEASON;
  readonly playerIndices = [0, 1, 2];
  readonly discordInviteUrl = environment.discord.inviteUrl;
  /** Team & Roster, then one step per application section that has questions. */
  steps: SignupStep[] = [{ label: 'Team & Roster' }];
  /** 1-based index into steps. */
  step = 1;
  formId = '';
  formUpdatedAt = '';
  questions: ApplicationQuestion[] = [];
  answers: LeagueApplicationAnswers = {};
  /** False until we know whether signups are open and whether the season has an application. */
  formLoaded = false;
  /** Set when the signup can't be filled in at all; replaces the form. */
  formError: string | null = null;
  /** No season has signups open (as opposed to the signup failing to load). */
  signupsClosed = false;

  form: SignupForm = {
    teamName: '',
    compExperience: '',
    daysUnableToPlay: '',
    additionalComments: '',
    players: [emptyRosterPlayer(), emptyRosterPlayer(), emptyRosterPlayer()]
  };

  playerMeta: PlayerMeta[] = [
    { overstatLocked: false, overstatLoading: false },
    { overstatLocked: false, overstatLoading: false },
    { overstatLocked: false, overstatLoading: false },
  ];

  overstatErrors: (string | null)[] = [null, null, null];

  memberQueries: string[] = ['', '', ''];
  memberSearchResults: LeagueMember[][] = [[], [], []];
  memberSearchVisible: boolean[] = [false, false, false];
  memberSelections: (LeagueMember | null)[] = [null, null, null];
  /** The players-table row for each picked member, if they have one. */
  playerRecords: (Player | null)[] = [null, null, null];

  private searchTimers: (ReturnType<typeof setTimeout> | null)[] = [null, null, null];
  private hideTimers:   (ReturnType<typeof setTimeout> | null)[] = [null, null, null];

  ngOnInit() {
    this.discordJoined = localStorage.getItem(DISCORD_JOINED_KEY) === 'true';
    void this.auth.ready.then(() => (this.authReady = true));
    this.leagueApplicationService.openSignup().subscribe({
      next: signup => {
        if (!signup) {
          this.signupsClosed = true;
          this.formError = 'League signups are not open right now. Check the League Discord for when they open.';
          return;
        }
        this.formLoaded = true;
        // A season without an application form takes plain signups: step 1 only.
        if (signup.form) {
          this.formId = signup.form.id;
          this.formUpdatedAt = signup.form.updatedAt;
          this.questions = signup.form.questions;
          this.steps = [
            { label: 'Team & Roster' },
            ...APPLICATION_STEPS.filter(s => this.questions.some(q => q.section === s.section)),
          ];
        }
      },
      error: err => {
        this.formError = 'The signup failed to load. Refresh the page, or reach out in Discord if it keeps failing.';
        console.error('League signup failed to load', err);
      },
    });
  }

  acknowledgeDiscordJoined() {
    this.discordJoined = true;
    localStorage.setItem(DISCORD_JOINED_KEY, 'true');
  }

  /** Whether the current step is filled in. Step 1 also relies on the form's own validation. */
  canContinue(step1Invalid: boolean): boolean {
    if (!this.formLoaded) return false;
    const section = this.currentSection();
    if (!section) return !step1Invalid && this.rosterComplete();
    return isSectionComplete(this.questions, section, this.answers);
  }

  /** The application section the current step shows, or null on Team & Roster. */
  currentSection(): ApplicationSection | null {
    return this.steps[this.step - 1]?.section ?? null;
  }

  next() {
    if (this.step === 1) {
      for (let i = 0; i < 3; i++) {
        this.onOverstatBlur(i);
        if (this.overstatErrors[i]) return;
      }
    }
    if (this.step < this.steps.length) {
      this.step += 1;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  back() {
    if (this.step > 1) {
      this.step -= 1;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /** Fills in the Overstat link and ELO the players table has for a member. */
  lookupPlayer(playerIdx: number, discordId: string) {
    this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: true };
    this.nhostService.getPlayerByDiscordId(discordId).subscribe({
      next: player => {
        // Ignore a lookup that finished after the member was changed.
        if (this.memberSelections[playerIdx]?.discordId !== discordId) return;
        this.playerRecords[playerIdx] = player;
        if (player?.overstat_id) {
          // The players table stores the bare ID; signup sends the full link.
          this.form.players[playerIdx].overstatLink = overstatPlayerUrl(player.overstat_id);
          this.playerMeta[playerIdx] = { overstatLocked: true, overstatLoading: false };
        } else {
          this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: false };
        }
      },
      error: () => {
        this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: false };
      },
    });
  }

  onOverstatBlur(playerIdx: number) {
    this.overstatErrors[playerIdx] = null;
    const link = this.form.players[playerIdx].overstatLink.trim();
    if (!link || link.toLowerCase() === 'none') return;
    try {
      validateOverstatLink(link);
    } catch (e) {
      this.overstatErrors[playerIdx] = (e as Error).message;
    }
  }

  onMemberInput(playerIdx: number, value: string) {
    if (this.searchTimers[playerIdx] !== null) clearTimeout(this.searchTimers[playerIdx]!);
    this.memberQueries[playerIdx] = value;
    if (value.trim().length < 2) {
      this.memberSearchResults[playerIdx] = [];
      this.memberSearchVisible[playerIdx] = false;
      return;
    }
    this.searchTimers[playerIdx] = setTimeout(() => {
      this.leagueMembersService.search(value).subscribe(members => {
        if (this.memberQueries[playerIdx] !== value) return;
        this.memberSearchResults[playerIdx] = members;
        this.memberSearchVisible[playerIdx] = true;
      });
    }, 250);
  }

  scheduleHideSearch(playerIdx: number) {
    this.hideTimers[playerIdx] = setTimeout(() => {
      this.memberSearchVisible[playerIdx] = false;
    }, 150);
  }

  selectMember(playerIdx: number, member: LeagueMember) {
    if (this.hideTimers[playerIdx] !== null) clearTimeout(this.hideTimers[playerIdx]!);
    this.memberSelections[playerIdx] = member;
    this.memberSearchVisible[playerIdx] = false;
    this.memberSearchResults[playerIdx] = [];
    this.form.players[playerIdx].overstatLink = '';
    this.playerRecords[playerIdx] = null;
    this.lookupPlayer(playerIdx, member.discordId);
  }

  clearMember(playerIdx: number) {
    this.memberSelections[playerIdx] = null;
    this.memberQueries[playerIdx] = '';
    this.playerRecords[playerIdx] = null;
    this.form.players[playerIdx].overstatLink = '';
    this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: false };
  }

  /** Whether this slot's member is also picked in an earlier slot. */
  duplicateMember(playerIdx: number): boolean {
    const id = this.memberSelections[playerIdx]?.discordId;
    return !!id && this.memberSelections.slice(0, playerIdx).some(m => m?.discordId === id);
  }

  /** All three players picked from the League Discord, with no repeats. */
  rosterComplete(): boolean {
    return this.memberSelections.every(m => m !== null) && ![1, 2].some(i => this.duplicateMember(i));
  }

  onSubmit() {
    if (this.submitting) return;
    // Enter in a step-1 field submits the form; treat it as Next.
    if (this.step < this.steps.length) {
      if (this.canContinue(false)) this.next();
      return;
    }
    if (!this.canContinue(false)) return;
    this.submitError = null;

    for (let i = 0; i < 3; i++) {
      this.onOverstatBlur(i);
      if (this.overstatErrors[i]) {
        this.step = 1;
        return;
      }
    }

    this.submitting = true;

    const players = this.playerIndices.map((idx): SignupPlayer => ({
      discordUsername: this.memberSelections[idx]!.displayName,
      discordId: this.memberSelections[idx]!.discordId,
      rank: this.form.players[idx].rank,
      vesaDivision: this.form.players[idx].vesaDivision,
      previousTeamName:
        this.form.players[idx].vesaDivision === 'None' ? '' : this.form.players[idx].previousTeamName.trim(),
      overstatLink: this.form.players[idx].overstatLink.trim(),
      platform: this.form.players[idx].platform,
      elo: this.playerRecords[idx]?.elo,
    })) as [SignupPlayer, SignupPlayer, SignupPlayer];

    const payload: SignupPayload = {
      teamName: this.form.teamName.trim(),
      compExperience: this.form.compExperience.trim(),
      daysUnableToPlay: this.form.daysUnableToPlay.trim(),
      additionalComments: this.form.additionalComments.trim(),
      players,
      ...(this.formId && {
        application: {
          formId: this.formId,
          formUpdatedAt: this.formUpdatedAt,
          answers: answersToSubmit(this.questions, this.answers),
        },
      }),
    };

    this.leagueSignupService.submit(payload).subscribe({
      next: teamId => {
        this.submitting = false;
        this.submitted = true;
        this.teamId = teamId;
      },
      error: (err: Error) => {
        this.submitting = false;
        // The Worker's messages are written for the user (e.g. "must be one of the team's players").
        this.submitError = err.message || 'Something went wrong submitting your signup. Please try again, or reach out in Discord if it keeps failing.';
        console.error('League signup submission failed', err);
      }
    });
  }
}
