import { Component, DoCheck, ElementRef, OnInit, ChangeDetectionStrategy, computed, ViewChild, effect, inject, untracked } from '@angular/core';

import { ActivatedRoute, RouterModule } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NhostService, Player } from '../../services/nhost.service';
import { LeagueScheduleComponent } from '../../components/league/league-schedule.component';
import { ApplicationQuestionsComponent } from '../../components/league/application-questions.component';
import { LeagueMemberPickerComponent } from '../../components/league/league-member-picker.component';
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
  PlayerOnOtherTeamView,
  PlayersOnOtherTeamsWarning,
  answersToSubmit,
  isSectionComplete,
  sectionProblems,
} from '../../services/league-application.service';
import { LeagueSeasonService, formatDeadline, signupScheduleEntries } from '../../services/league-season.service';
import { CurrentApplicationService } from '../../services/current-application.service';
import {
  LeagueSignupEditService,
  REQUEST_STATUS_LABELS,
  SEASON_STARTED_CLOSED,
  SignupEditResult,
  SignupWire,
  TeamSignup,
} from '../../services/league-signup-edit.service';
import { LeagueMember } from '../../services/league-members.service';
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
/** The signup in progress, kept for this tab so a reload doesn't lose it. */
const DRAFT_KEY = 'vesa-league-signup-draft';

interface SignupDraft {
  /** The season's ID: a draft only comes back for the same season. */
  season: string;
  /** The Nhost user who wrote it: a draft only comes back for them. */
  user: string;
  step: number;
  form: SignupForm;
  members: (LeagueMember | null)[];
  answers: LeagueApplicationAnswers;
}

/** Something on the current step that needs fixing before it can go on. */
export interface FormProblem {
  /** The id of the field to focus, as the error summary links to it; null when there's no field. */
  target: string | null;
  message: string;
}

interface SignupStep {
  label: string;
  /** The application section this step shows; none for Team & Roster. */
  section?: ApplicationSection;
}

const APPLICATION_STEPS: SignupStep[] = [
  { label: 'About Your Team', section: 'team' },
  { label: 'League Rules', section: 'rules' },
];

/** Discord's default avatar, for players loaded from a saved signup (it doesn't store theirs). */
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png';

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
 *
 * At /league/signup/edit/:teamId the same form changes a team's signup
 * instead (docs/features/signup-change-requests.md in core): saved straight
 * away until the season's priority deadline, sent to League admins as a
 * request after it. No draft is kept while editing.
 */
@Component({
    selector: 'app-league-signup',
    imports: [RouterModule, FormsModule, DatePipe, LeagueScheduleComponent, ApplicationQuestionsComponent, LeagueMemberPickerComponent],
    templateUrl: './league-signup.component.html',
    styleUrl: './league-signup.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class LeagueSignupComponent implements OnInit, DoCheck {
  readonly auth = inject(AuthService);
  private readonly nhostService = inject(NhostService);
  private readonly leagueSignupService = inject(LeagueSignupService);
  private readonly leagueApplicationService = inject(LeagueApplicationService);
  private readonly signupEditService = inject(LeagueSignupEditService);

  /** Set at /league/signup/edit/:teamId: the form changes this team's signup. */
  readonly editTeamId = inject(ActivatedRoute).snapshot.paramMap.get('teamId');
  /** The team's signup as loaded, with how it can be changed now. */
  team: TeamSignup | null = null;
  /** The team ticked "I understand" for a change that sends their reviewed application back to review. */
  resetConfirmed = false;
  editResult: SignupEditResult | null = null;
  withdrawing = false;
  readonly requestStatusLabels = REQUEST_STATUS_LABELS;
  readonly seasonStartedClosed = SEASON_STARTED_CLOSED;
  /**
   * Set when Next or Submit was pressed with something missing: the step then
   * lists its problems at the top and beside each field until they're fixed.
   * The buttons are never disabled (docs/adr/0002 in VESAWeb).
   */
  showErrors = false;
  @ViewChild('errorSummary') private errorSummary?: ElementRef<HTMLElement>;

  submitted = false;
  /** The new team's id, for the link to its application. */
  teamId: string | null = null;
  submitting = false;
  submitError: string | null = null;
  /** Players who are on another team too: the team confirms before it's saved. */
  playersOnOtherTeams: PlayerOnOtherTeamView[] = [];
  discordJoined = false;
  /** False until a stored session has been restored, so signed-in users don't see the sign-in gate flash. */
  authReady = false;

  readonly ranks = RANKS;
  readonly vesaDivisions = VESA_DIVISIONS;
  readonly platforms = PLATFORMS;
  private readonly leagueSeasons = inject(LeagueSeasonService);
  /** Signup dates from Nhost, then the match schedule. */
  readonly scheduleEntries = computed(() => [
    ...signupScheduleEntries(this.leagueSeasons.scheduled()),
    ...SEASON_SCHEDULE,
  ]);
  readonly season = CURRENT_SEASON;
  readonly formatDeadline = formatDeadline;
  readonly playerIndices = [0, 1, 2];
  readonly discordInviteUrl = environment.discord.inviteUrl;
  private readonly currentApplication = inject(CurrentApplicationService);
  /** The success message links to My Application only where that page is on. */
  readonly showApplicationLink = environment.features.leagueApplicationPage;
  /** Links to the public list of signed-up teams where that page is on. */
  readonly showTeamsLink = environment.features.leagueTeamsPage;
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

  memberSelections: (LeagueMember | null)[] = [null, null, null];
  /** The players-table row for each picked member, if they have one. */
  playerRecords: (Player | null)[] = [null, null, null];

  /** Set once the open season is known, so drafts are saved and restored for it. */
  private draftSeason: string | null = null;
  /** The signed-in user the form on screen belongs to; null while signed out. */
  private draftUser: string | null = null;
  private savedDraft = '';

  /**
   * On a shared computer, the next person mustn't see the last one's roster
   * and answers: signing out clears the form and this tab's draft, and a
   * draft only comes back for the user who wrote it.
   */
  private readonly watchUser = effect(() => {
    const userId = this.auth.userId();
    untracked(() => this.onUserChange(userId));
  });

  /** Where signing in comes back to. */
  get signInReturn(): string {
    return this.editTeamId ? `/league/signup/edit/${this.editTeamId}` : '/league/signup';
  }

  ngOnInit() {
    // A team changing its signup is already in the League Discord.
    this.discordJoined = !!this.editTeamId || localStorage.getItem(DISCORD_JOINED_KEY) === 'true';
    void this.auth.ready.then(() => (this.authReady = true));
    // Editing loads the team once someone is signed in (onUserChange).
    if (this.editTeamId) return;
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
        // The season's ID, not its signup deadline, which admins can edit.
        this.draftSeason = signup.seasonId;
        if (this.draftUser) this.restoreDraft();
      },
      error: err => {
        this.formError = 'The signup failed to load. Refresh the page, or reach out in Discord if it keeps failing.';
        console.error('League signup failed to load', err);
      },
    });
  }

  /** Saves the signup in progress whenever it changes (cheap: one small JSON string). */
  ngDoCheck() {
    if (!this.draftSeason || !this.draftUser || this.submitted) return;
    const draft: SignupDraft = {
      season: this.draftSeason,
      user: this.draftUser,
      step: this.step,
      form: this.form,
      members: this.memberSelections,
      answers: this.answers,
    };
    const json = JSON.stringify(draft);
    if (json === this.savedDraft) return;
    this.savedDraft = json;
    try {
      sessionStorage.setItem(DRAFT_KEY, json);
    } catch {
      // Storage full or blocked: the signup still works, it just won't survive a reload.
    }
  }

  /**
   * Brings back this tab's draft for the same season, e.g. after reloading on
   * "the questions changed". Answers to questions that no longer exist are
   * kept but never shown or sent (answersToSubmit).
   */
  private restoreDraft() {
    let draft: SignupDraft | null = null;
    try {
      draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as SignupDraft | null;
    } catch {
      draft = null;
    }
    if (
      !draft ||
      draft.season !== this.draftSeason ||
      draft.user !== this.draftUser ||
      !Array.isArray(draft.form?.players)
    ) {
      return;
    }
    this.form = {
      ...this.form,
      ...draft.form,
      players: this.playerIndices.map(i => ({ ...emptyRosterPlayer(), ...draft!.form.players[i] })),
    };
    this.answers = draft.answers ?? {};
    this.step = this.firstIncompleteStep(Math.min(Math.max(1, draft.step || 1), this.steps.length));
    this.playerIndices.forEach(i => {
      const member = draft!.members?.[i] ?? null;
      this.memberSelections[i] = member;
      // Locks the Overstat link again if the player already has one on record.
      if (member) this.lookupPlayer(i, member.discordId);
    });
  }

  /**
   * The step a restored draft reopens on: the one it was left on, or an
   * earlier application step that's no longer complete (a required question
   * added since). Team & Roster can't be checked here (its fields are
   * validated by the form), but the captain got past it before, and its
   * fields don't change with the application form.
   */
  private firstIncompleteStep(savedStep: number): number {
    for (let step = 2; step < savedStep; step++) {
      const section = this.steps[step - 1]?.section;
      if (section && !isSectionComplete(this.questions, section, this.answers)) return step;
    }
    return savedStep;
  }

  private onUserChange(userId: string | null) {
    if (userId === this.draftUser) return;
    if (this.editTeamId) {
      // Another player's view of the team mustn't stay on screen after they sign out.
      if (this.draftUser !== null) this.resetSignup();
      this.draftUser = userId;
      if (userId) this.loadTeam();
      return;
    }
    if (this.draftUser !== null) {
      // Signed out, or another account: drop what the last user entered. (A
      // null before the session is restored isn't a sign-out, so it keeps the
      // stored draft.)
      this.resetSignup();
      if (userId === null) sessionStorage.removeItem(DRAFT_KEY);
    }
    this.draftUser = userId;
    if (userId && this.draftSeason) this.restoreDraft();
  }

  /** Back to a blank signup on the first step. */
  private resetSignup() {
    this.form = {
      teamName: '',
      compExperience: '',
      daysUnableToPlay: '',
      additionalComments: '',
      players: [emptyRosterPlayer(), emptyRosterPlayer(), emptyRosterPlayer()],
    };
    this.answers = {};
    this.step = 1;
    this.memberSelections = [null, null, null];
    this.playerRecords = [null, null, null];
    this.playerMeta = this.playerIndices.map(() => ({ overstatLocked: false, overstatLoading: false }));
    this.overstatErrors = [null, null, null];
    this.submitError = null;
    this.playersOnOtherTeams = [];
    this.savedDraft = '';
    this.team = null;
    this.formLoaded = false;
    this.formError = null;
    this.resetConfirmed = false;
    this.showErrors = false;
    this.editResult = null;
    this.submitted = false;
  }

  /** Loads the team's signup to change it: the open request's version if there is one. */
  private loadTeam() {
    const teamId = this.editTeamId!;
    this.signupEditService.getTeam(teamId).subscribe({
      next: team => {
        if (this.editTeamId !== teamId || !this.draftUser) return;
        this.team = team;
        if (team.application) {
          this.formId = team.application.form.id;
          this.formUpdatedAt = team.application.form.updatedAt;
          this.questions = team.application.form.questions;
          this.steps = [
            { label: 'Team & Roster' },
            ...APPLICATION_STEPS.filter(s => this.questions.some(q => q.section === s.section)),
          ];
        }
        this.prefill(team.pendingRequest?.proposed ?? team.signup);
        this.formLoaded = true;
      },
      error: (err: Error) => {
        this.formError = err.message || 'Your application failed to load. Refresh the page, or reach out in Discord if it keeps failing.';
        console.error('Loading the team signup failed', err);
      },
    });
  }

  private prefill(signup: SignupWire) {
    this.form = {
      teamName: signup.teamName,
      compExperience: signup.compExperience,
      // The Worker saves a blank as "Open schedule"; show it as blank again.
      daysUnableToPlay: signup.daysUnableToPlay === 'Open schedule' ? '' : signup.daysUnableToPlay,
      additionalComments: signup.additionalComments,
      players: this.playerIndices.map(i => {
        const player = signup.players[i];
        return player
          ? {
              rank: player.rank,
              vesaDivision: player.vesaDivision,
              previousTeamName: player.previousTeamName,
              // Saved without a link means the team said "None" when it signed
              // up; say it again so an unrelated change doesn't need it retyped.
              overstatLink: player.overstatLink || 'None',
              platform: player.platform,
            }
          : emptyRosterPlayer();
      }),
    };
    this.answers = JSON.parse(JSON.stringify(signup.answers ?? {}));
    this.step = 1;
    this.playerIndices.forEach(i => {
      const player = signup.players[i];
      this.memberSelections[i] = player
        ? { discordId: player.discordId, displayName: player.name, username: '', avatarUrl: DEFAULT_AVATAR }
        : null;
      // Locks the Overstat link if the player has one on record, and finds their ELO.
      if (player) this.lookupPlayer(i, player.discordId);
    });
  }

  /** The Submit button: what happens to the change. */
  submitLabel(): string {
    if (this.submitting) return this.editTeamId ? 'Saving…' : 'Submitting…';
    if (!this.team) return this.formId ? 'Submit Application' : 'Submit Signup';
    if (this.team.editMode === 'request') return this.team.pendingRequest ? 'Update Request' : 'Send Request';
    return 'Save Changes';
  }

  /**
   * Whether the player in this slot isn't in the League Discord: "on-team"
   * when they're on the saved team (they can stay), "new" when the open
   * request adds them (they must rejoin first), null when they're in it.
   */
  leftLeagueDiscord(idx: number): 'on-team' | 'new' | null {
    const discordId = this.memberSelections[idx]?.discordId;
    if (!discordId || !this.team?.notInLeagueDiscord?.includes(discordId)) return null;
    return this.team.signup.players.some(player => player.discordId === discordId) ? 'on-team' : 'new';
  }

  /** From then on, a team can only change a request it already has. */
  seasonStarted(): boolean {
    return !!this.team && new Date() >= new Date(this.team.startDate);
  }

  /** Whether the change can be sent: a reviewed application needs "I understand" first. */
  confirmMissing(): boolean {
    return !!this.team?.editResetsReview && !this.resetConfirmed;
  }

  withdrawRequest() {
    if (!this.team || this.withdrawing) return;
    this.withdrawing = true;
    this.submitError = null;
    this.signupEditService.withdrawRequest(this.team.teamId).subscribe({
      next: () => {
        this.withdrawing = false;
        this.resetSignup();
        this.loadTeam();
      },
      error: (err: Error) => {
        this.withdrawing = false;
        this.submitError = err.message || 'Withdrawing the request failed. Please try again.';
      },
    });
  }

  acknowledgeDiscordJoined() {
    this.discordJoined = true;
    localStorage.setItem(DISCORD_JOINED_KEY, 'true');
  }

  /** The application section the current step shows, or null on Team & Roster. */
  currentSection(): ApplicationSection | null {
    return this.steps[this.step - 1]?.section ?? null;
  }

  /** What still needs fixing on the current step, in the order it appears. */
  problems(): FormProblem[] {
    // Nothing can be checked, or sent, until the form (and, when editing, the
    // team) has loaded: without it a signup would go without its application.
    if (!this.formLoaded) return [{ target: null, message: 'The form is still loading. Try again in a moment' }];
    const section = this.currentSection();
    const problems: FormProblem[] = section
      ? sectionProblems(this.questions, section, this.answers).map(({ question, message }) => ({
          target: `q-${question.key}`,
          message: `${message}: ${question.label}`,
        }))
      : this.rosterProblems();
    if (this.step === this.steps.length && this.confirmMissing()) {
      problems.push({
        target: 'resetConfirmed',
        message: 'Confirm that saving sends your application back to pending review',
      });
    }
    return problems;
  }

  /** Team & Roster's problems: required fields, the three players, their Overstat links. */
  private rosterProblems(): FormProblem[] {
    const problems: FormProblem[] = [];
    if (!this.form.teamName.trim()) problems.push({ target: 'teamName', message: 'Enter a team name' });
    if (!this.form.compExperience.trim()) {
      problems.push({ target: 'compExperience', message: "Describe your team's competitive experience" });
    }
    for (const idx of this.playerIndices) {
      const n = idx + 1;
      const player = this.form.players[idx];
      if (!this.memberSelections[idx]) {
        problems.push({ target: `disc-${idx}`, message: `Pick player ${n} from the League Discord` });
      } else if (this.duplicateMember(idx)) {
        problems.push({ target: `player-${idx}`, message: `Player ${n} is already on the roster` });
      }
      if (!player.rank) problems.push({ target: `rank-${idx}`, message: `Pick player ${n}'s rank` });
      if (!player.vesaDivision) {
        problems.push({ target: `div-${idx}`, message: `Pick player ${n}'s previous VESA division` });
      }
      if (this.overstatErrors[idx]) {
        // A linked (locked) link has no field to focus, only the Linked pill.
        const target = this.playerMeta[idx].overstatLocked ? `player-${idx}` : `overstat-${idx}`;
        problems.push({ target, message: `Player ${n}'s Overstat link: ${this.overstatErrors[idx]}` });
      } else if (!this.playerMeta[idx].overstatLocked && !player.overstatLink.trim()) {
        problems.push({ target: `overstat-${idx}`, message: `Enter player ${n}'s Overstat link, or None` });
      }
      if (!player.platform) problems.push({ target: `platform-${idx}`, message: `Pick player ${n}'s platform` });
    }
    return problems;
  }

  /** The message beside one field, once the person has tried to go on. */
  fieldProblem(target: string): string | null {
    if (!this.showErrors) return null;
    return this.problems().find(problem => problem.target === target)?.message ?? null;
  }

  /**
   * Whether the current step can go on. If not, shows its problems and moves
   * focus to the summary, so keyboard and screen reader users hear them too.
   */
  private checkStep(): boolean {
    if (this.step === 1) this.playerIndices.forEach(i => this.onOverstatBlur(i));
    if (this.problems().length === 0) {
      this.showErrors = false;
      return true;
    }
    this.showErrors = true;
    setTimeout(() => {
      const summary = this.errorSummary?.nativeElement;
      summary?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      summary?.focus({ preventScroll: true });
    });
    return false;
  }

  /** A link in the error summary: focus its field. */
  focusField(event: Event, target: string) {
    event.preventDefault();
    const field = document.getElementById(target);
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field?.focus({ preventScroll: true });
  }

  next() {
    if (!this.checkStep()) return;
    if (this.step < this.steps.length) {
      this.step += 1;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  back() {
    if (this.step > 1) {
      this.step -= 1;
      this.showErrors = false;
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
          // A malformed stored ID would block Next; say so now, on the Linked pill.
          this.onOverstatBlur(playerIdx);
        } else {
          this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: false };
        }
      },
      error: () => {
        // Same as next: a failed lookup for a member who's since been
        // changed mustn't unlock the new member's field.
        if (this.memberSelections[playerIdx]?.discordId !== discordId) return;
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
      this.overstatErrors[playerIdx] = this.playerMeta[playerIdx].overstatLocked
        ? `The Overstat link saved for this player isn't valid (${(e as Error).message}). Ask a League admin in Discord to fix it before signing up.`
        : (e as Error).message;
    }
  }

  /** A member picked for a slot (or cleared, with null): look up what we know about them. */
  onMemberChange(playerIdx: number, member: LeagueMember | null) {
    // The warning was about the players as they were.
    this.playersOnOtherTeams = [];
    this.memberSelections[playerIdx] = member;
    this.playerRecords[playerIdx] = null;
    this.form.players[playerIdx].overstatLink = '';
    this.overstatErrors[playerIdx] = null;
    this.playerMeta[playerIdx] = { overstatLocked: false, overstatLoading: false };
    if (member) this.lookupPlayer(playerIdx, member.discordId);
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

  /** `confirmed` when the team was warned about players on two teams and goes ahead. */
  onSubmit(confirmed = false) {
    if (this.submitting) return;
    // Enter in a step-1 field submits the form; treat it as Next.
    if (this.step < this.steps.length) {
      this.next();
      return;
    }
    if (!this.checkStep()) return;
    this.submitError = null;
    this.playersOnOtherTeams = [];
    this.submitting = true;

    const players = this.playerIndices.map((idx): SignupPlayer => ({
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
      ...(confirmed && { confirmPlayersOnOtherTeams: true }),
    };

    if (this.team) {
      this.submitEdit(this.team, payload);
      return;
    }

    this.leagueSignupService.submit(payload).subscribe({
      next: teamId => {
        this.submitting = false;
        this.submitted = true;
        this.teamId = teamId;
        sessionStorage.removeItem(DRAFT_KEY);
        // Puts "My application" in the account menu.
        this.currentApplication.refresh();
      },
      error: (err: Error) => {
        this.submitting = false;
        if (this.askToConfirm(err)) return;
        // The Worker's messages are written for the user (e.g. "must be one of the team's players").
        this.submitError = err.message || 'Something went wrong submitting your signup. Please try again, or reach out in Discord if it keeps failing.';
        console.error('League signup submission failed', err);
      }
    });
  }

  /** Shows the players-on-two-teams warning, if that's why saving failed. */
  private askToConfirm(err: Error): boolean {
    if (!(err instanceof PlayersOnOtherTeamsWarning)) return false;
    this.playersOnOtherTeams = err.players;
    return true;
  }

  private submitEdit(team: TeamSignup, payload: SignupPayload) {
    this.signupEditService
      .edit(team.teamId, {
        teamName: payload.teamName,
        compExperience: payload.compExperience,
        daysUnableToPlay: payload.daysUnableToPlay,
        additionalComments: payload.additionalComments,
        players: payload.players,
        ...(payload.application && { answers: payload.application.answers }),
        updatedAt: team.application!.updatedAt,
        ...(payload.confirmPlayersOnOtherTeams && { confirmPlayersOnOtherTeams: true }),
      })
      .subscribe({
        next: result => {
          this.submitting = false;
          this.submitted = true;
          this.editResult = result;
          this.currentApplication.refresh();
        },
        error: (err: Error) => {
          this.submitting = false;
          if (this.askToConfirm(err)) return;
          this.submitError = err.message || 'Saving your changes failed. Please try again, or reach out in Discord if it keeps failing.';
          console.error('League signup edit failed', err);
        },
      });
  }
}
