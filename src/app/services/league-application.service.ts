import { Injectable, inject } from '@angular/core';
import { Observable, from } from 'rxjs';
import { NhostService } from './nhost.service';

import type {
  ApplicationQuestion,
  ApplicationReviewStatus,
  ApplicationSection,
  LeagueApplicationAnswers,
  LeagueApplicationForm,
  LeagueApplicationView,
  OpenLeagueSignup,
  OwnLeagueApplication,
  PlayerOnOtherTeamView,
} from '@vesa-gg/core/web';

/**
 * League applications. The questions live in Nhost and are served by the
 * Worker through core's LeagueApplicationService, which also checks every
 * answer on submit and edit. The types come from core (type-only, so nothing
 * from core is bundled); the small rule functions below repeat core's so the
 * page can check answers as they're typed.
 */
export type {
  ApplicationOption,
  ApplicationQuestion,
  ApplicationReviewStatus,
  ApplicationSection,
  LeagueApplicationAnswers,
  LeagueApplicationForm,
  LeagueApplicationView,
  OpenLeagueSignup,
  OwnLeagueApplication,
  PlayerOnOtherTeamView,
} from '@vesa-gg/core/web';

/** The open signup, with the season's ID (stable, unlike its dates, which admins can edit). */
export interface OpenSignup extends OpenLeagueSignup {
  seasonId: string | null;
}

const API = '/api/league-application';
const SIGNUP_API = '/api/league-signup';

export const REVIEW_STATUS_LABELS: Record<ApplicationReviewStatus, string> = {
  pending: 'Pending review',
  accepted: 'Accepted',
  waitlisted: 'Waitlisted',
  rejected: 'Not accepted',
};

/**
 * A saved answer as the question stands now: text as a string; a choice only
 * if it's still one of the options; a multi's picks that are still options.
 * Drafts can hold answers to options since removed (or a question whose type
 * changed), which must count as unanswered and never be sent.
 */
export function currentAnswer(question: ApplicationQuestion, answer: string | string[] | undefined): string | string[] {
  if (question.type === 'text') return typeof answer === 'string' ? answer : '';
  const options = new Set((question.options ?? []).map(option => option.value));
  if (question.type === 'choice') return typeof answer === 'string' && options.has(answer) ? answer : '';
  return Array.isArray(answer) ? [...new Set(answer.filter(value => options.has(value)))] : [];
}

/**
 * The questions shown for these answers, in form order. A follow-up is shown
 * only when its parent is shown and answered to match, so hiding a question
 * hides its follow-ups too, even while their stale answers stay in the draft.
 * Core's validateLeagueApplication works the same way: it checks each
 * condition against the answers it has already kept, and a follow-up always
 * comes after its parent.
 */
export function visibleQuestions(
  questions: ApplicationQuestion[],
  answers: LeagueApplicationAnswers,
): ApplicationQuestion[] {
  const shown = new Map<string, ApplicationQuestion>();
  return questions.filter(question => {
    const condition = question.showIf;
    if (condition) {
      const parent = shown.get(condition.questionKey);
      if (!parent) return false;
      const answer = currentAnswer(parent, answers[condition.questionKey]);
      const picked = Array.isArray(answer) ? answer : answer ? [answer] : [];
      if (!picked.some(value => condition.anyOf.includes(value))) return false;
    }
    shown.set(question.key, question);
    return true;
  });
}

/** Why a shown question's answer isn't valid yet, for the person filling it in; null when it is. */
export function answerProblem(question: ApplicationQuestion, answers: LeagueApplicationAnswers): string | null {
  const answer = currentAnswer(question, answers[question.key]);
  if (question.type === 'text') {
    const text = (answer as string).trim();
    if (question.maxLength && text.length > question.maxLength) {
      return `Keep it to ${question.maxLength} characters`;
    }
    return question.required && !text ? 'Answer this question' : null;
  }
  if (!question.required || answer.length > 0) return null;
  return question.type === 'multi' ? 'Pick at least one answer' : 'Pick an answer';
}

/** The shown questions in a section whose answers aren't valid yet, in form order. */
export function sectionProblems(
  questions: ApplicationQuestion[],
  section: ApplicationSection,
  answers: LeagueApplicationAnswers,
): { question: ApplicationQuestion; message: string }[] {
  return visibleQuestions(questions, answers)
    .filter(q => q.section === section)
    .flatMap(question => {
      const message = answerProblem(question, answers);
      return message ? [{ question, message }] : [];
    });
}

/** Whether every shown, required question in a section has a valid answer. */
export function isSectionComplete(
  questions: ApplicationQuestion[],
  section: ApplicationSection,
  answers: LeagueApplicationAnswers,
): boolean {
  return sectionProblems(questions, section, answers).length === 0;
}

/**
 * Answers to send: shown questions only, text trimmed, choices no longer on
 * the form dropped, empty answers left out.
 */
export function answersToSubmit(
  questions: ApplicationQuestion[],
  answers: LeagueApplicationAnswers,
): LeagueApplicationAnswers {
  const result: LeagueApplicationAnswers = {};
  for (const q of visibleQuestions(questions, answers)) {
    const answer = currentAnswer(q, answers[q.key]);
    if (Array.isArray(answer)) {
      if (answer.length > 0) result[q.key] = answer;
    } else if (answer.trim()) {
      result[q.key] = answer.trim();
    }
  }
  return result;
}

/**
 * Whether the team can still change its signup itself: until the season's
 * priority deadline, whatever the review status (a reviewed application goes
 * back to pending). After it, changes are requests League admins decide.
 */
export function isEditable(application: LeagueApplicationView, now = new Date()): boolean {
  return now <= new Date(application.signupPrioEndDate);
}

@Injectable({ providedIn: 'root' })
export class LeagueApplicationService {
  private readonly nhost = inject(NhostService);

  /**
   * The season whose signups are open, with its application form (null when
   * the season takes signups without one). Null when no season is open.
   */
  openSignup(): Observable<OpenSignup | null> {
    return from(
      fetch(SIGNUP_API).then(async res => {
        if (!res.ok) throw new Error(`Could not load the signup (${res.status})`);
        const data = (await res.json()) as {
          open: boolean;
          seasonId?: string | null;
          signupEndDate?: string;
          form?: LeagueApplicationForm | null;
        };
        return data.open
          ? { seasonId: data.seasonId ?? null, signupEndDate: data.signupEndDate!, form: data.form ?? null }
          : null;
      }),
    );
  }

  /** Applications the signed-in player is on, newest first. */
  mine(): Observable<OwnLeagueApplication[]> {
    return from(this.request<OwnLeagueApplication[]>(`${API}/mine`, { method: 'GET' }));
  }

  private async request<T>(url: string, init: RequestInit): Promise<T> {
    const token = this.nhost.auth.getAccessToken();
    if (!token) throw new Error('Sign in with Discord first');
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(errorMessage(data, `Request failed (${res.status})`));
    }
    return data as T;
  }
}

/**
 * The Worker's error, with core's list of answer problems when there is one
 * (e.g. "Some answers need fixing: "Main goals" needs an answer").
 */
export function errorMessage(data: { error?: unknown; problems?: unknown }, fallback: string): string {
  const error = typeof data.error === 'string' ? data.error : fallback;
  const problems = Array.isArray(data.problems) ? data.problems.filter(p => typeof p === 'string') : [];
  return problems.length > 0 ? `${error}: ${problems.join('; ')}` : error;
}

/**
 * Saving would leave some of the team's players on another active team too
 * (docs/specs/players-on-two-teams.md in core). Tell the team, and save again
 * with confirmPlayersOnOtherTeams if they want to go ahead.
 */
export class PlayersOnOtherTeamsWarning extends Error {
  constructor(readonly players: PlayerOnOtherTeamView[]) {
    super('Some of these players are already on another team this season.');
  }
}

/** A failed signup or edit, as an error to show or, for players on two teams, to confirm. */
export function signupFailure(
  data: { error?: unknown; problems?: unknown; playersOnOtherTeams?: unknown },
  fallback: string,
): Error {
  return Array.isArray(data.playersOnOtherTeams)
    ? new PlayersOnOtherTeamsWarning(data.playersOnOtherTeams)
    : new Error(errorMessage(data, fallback));
}
