import { Component, DoCheck, OnInit, ChangeDetectionStrategy, effect, inject, untracked } from '@angular/core';

import { ActivatedRoute, RouterModule } from '@angular/router';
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
  TeamSignup,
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
import { CurrentApplicationService } from '../../services/current-application.service';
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
    imports: [RouterModule, FormsModule, LeagueScheduleComponent, ApplicationQuestionsComponent, LeagueMemberPickerComponent],
    templateUrl: './league-signup.component.html',
    styleUrl: './league-signup.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class LeagueSignupComponent implements OnInit, DoCheck {
  readonly auth = inject(AuthService);
  private readonly nhostService = inject(NhostService);
  private readonly leagueSignupService = inject(LeagueSignupService);
  private readonly leagueApplicationService = inject(LeagueApplicationService);

  /**
   * ?edit=<teamId> from My Application: the page edits that team's saved
   * signup instead of making a new one. No drafts are kept while editing.
   */
  readonly editTeamId = environment.features.leagueSignupEdit
    ? inject(ActivatedRoute).snapshot.queryParamMap.get('edit')
    : null;
  /** The loaded signup's updatedAt, passed back with the edit. */
  private loadedUpdatedAt = '';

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

  ngOnInit() {
    this.discordJoined = localStorage.getItem(DISCORD_JOINED_KEY) === 'true';
    void this.auth.ready.then(() => (this.authReady = true));
    if (this.editTeamId) {
      // The team signed up already, so it's in the League Discord.
      this.discordJoined = true;
      // Loaded on sign-in, by onUserChange.
      return;
    }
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
    if (this.draftUser !== null) {
      // Signed out, or another account: drop what the last user entered. (A
      // null before the session is restored isn't a sign-out, so it keeps the
      // stored draft.)
      this.resetSignup();
      if (userId === null) sessionStorage.removeItem(DRAFT_KEY);
    }
    this.draftUser = userId;
    if (userId && this.editTeamId) this.loadTeam(this.editTeamId);
    if (userId && this.draftSeason) this.restoreDraft();
  }

  /** Fills the form with the team's saved signup, to edit it. */
  private loadTeam(teamId: string) {
    this.formLoaded = false;
    this.formError = null;
    this.leagueSignupService.getTeam(teamId).subscribe({
      next: team => {
        if (this.auth.userId() !== this.draftUser) return;
        if (!team.editable || !team.updatedAt) {
          this.formError =
            'This signup can no longer be changed here: the priority deadline has passed, or admins have reviewed it. Reach out to a League admin in Discord to request a change.';
          return;
        }
        this.fillFromTeam(team);
      },
      error: (err: Error) => {
        this.formError = err.message || 'Your signup failed to load. Refresh the page, or reach out in Discord.';
        console.error('Loading the signup to edit failed', err);
      },
    });
  }

  private fillFromTeam(team: TeamSignup) {
    this.loadedUpdatedAt = team.updatedAt!;
    this.form = {
      teamName: team.teamName,
      compExperience: team.compExperience,
      // Saved as "Open schedule" when left blank.
      daysUnableToPlay: team.daysUnableToPlay === 'Open schedule' ? '' : team.daysUnableToPlay,
      additionalComments: team.additionalComments,
      players: team.players.map(p => ({
        rank: p.rank,
        vesaDivision: p.vesaDivision,
        previousTeamName: p.previousTeamName,
        overstatLink: p.overstatLink,
        platform: p.platform,
      })),
    };
    if (team.form) {
      this.formId = team.form.id;
      this.formUpdatedAt = team.form.updatedAt;
      this.questions = team.form.questions;
      this.steps = [
        { label: 'Team & Roster' },
        ...APPLICATION_STEPS.filter(s => this.questions.some(q => q.section === s.section)),
      ];
    }
    this.answers = team.answers;
    this.step = 1;
    this.playerIndices.forEach(i => {
      const p = team.players[i];
      // A player who has left the League Discord shows by name; the save
      // will say they need to rejoin, or be replaced.
      this.memberSelections[i] = p.member ?? { discordId: p.discordId, displayName: p.name, username: '', avatarUrl: '' };
      // Locks the Overstat link if the player has one on record.
      this.lookupPlayer(i, p.discordId);
    });
    this.formLoaded = true;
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
    this.savedDraft = '';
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
    if (this.editTeamId) {
      this.saveEdit(this.editTeamId);
      return;
    }

    const payload: SignupPayload = {
      ...this.signupFields(),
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
        sessionStorage.removeItem(DRAFT_KEY);
        // Puts "My application" in the account menu.
        this.currentApplication.refresh();
      },
      error: (err: Error) => {
        this.submitting = false;
        // The Worker's messages are written for the user (e.g. "must be one of the team's players").
        this.submitError = err.message || 'Something went wrong submitting your signup. Please try again, or reach out in Discord if it keeps failing.';
        console.error('League signup submission failed', err);
      }
    });
  }

  /** Team & Roster as the Worker takes it, for a signup or an edit. */
  private signupFields(): Omit<SignupPayload, 'application'> {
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
    return {
      teamName: this.form.teamName.trim(),
      compExperience: this.form.compExperience.trim(),
      daysUnableToPlay: this.form.daysUnableToPlay.trim(),
      additionalComments: this.form.additionalComments.trim(),
      players,
    };
  }

  private saveEdit(teamId: string) {
    this.leagueSignupService
      .updateTeam(teamId, {
        ...this.signupFields(),
        answers: answersToSubmit(this.questions, this.answers),
        updatedAt: this.loadedUpdatedAt,
      })
      .subscribe({
        next: updatedAt => {
          this.loadedUpdatedAt = updatedAt;
          this.submitting = false;
          this.submitted = true;
          this.teamId = teamId;
        },
        error: (err: Error) => {
          this.submitting = false;
          this.submitError = err.message || 'Saving your changes failed. Please try again, or reach out in Discord if it keeps failing.';
          console.error('League signup edit failed', err);
        },
      });
  }
}
