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
} from '@vesa-gg/core/web';

const API = '/api/league-application';
const SIGNUP_API = '/api/league-signup';

export const REVIEW_STATUS_LABELS: Record<ApplicationReviewStatus, string> = {
  pending: 'Pending review',
  accepted: 'Accepted',
  waitlisted: 'Waitlisted',
  rejected: 'Not accepted',
};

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
  const shown = new Set<string>();
  return questions.filter(question => {
    const condition = question.showIf;
    if (condition) {
      if (!shown.has(condition.questionKey)) return false;
      const answer = answers[condition.questionKey];
      const picked = Array.isArray(answer) ? answer : answer ? [answer] : [];
      if (!picked.some(value => condition.anyOf.includes(value))) return false;
    }
    shown.add(question.key);
    return true;
  });
}

/** Whether every shown, required question in a section has a valid answer. */
export function isSectionComplete(
  questions: ApplicationQuestion[],
  section: ApplicationSection,
  answers: LeagueApplicationAnswers,
): boolean {
  return visibleQuestions(questions, answers)
    .filter(q => q.section === section)
    .every(q => {
      const answer = answers[q.key];
      if (q.type === 'text') {
        const text = typeof answer === 'string' ? answer.trim() : '';
        if (q.maxLength && text.length > q.maxLength) return false;
        return !q.required || text.length > 0;
      }
      const picked = Array.isArray(answer) ? answer : answer ? [answer] : [];
      return !q.required || picked.length > 0;
    });
}

/** Answers to send: shown questions only, text trimmed, empty answers left out. */
export function answersToSubmit(
  questions: ApplicationQuestion[],
  answers: LeagueApplicationAnswers,
): LeagueApplicationAnswers {
  const result: LeagueApplicationAnswers = {};
  for (const q of visibleQuestions(questions, answers)) {
    const answer = answers[q.key];
    if (Array.isArray(answer)) {
      if (answer.length > 0) result[q.key] = [...answer];
    } else if (typeof answer === 'string' && answer.trim()) {
      result[q.key] = answer.trim();
    }
  }
  return result;
}

/** Whether the team can still change its application. */
export function isEditable(application: LeagueApplicationView, now = new Date()): boolean {
  return application.reviewStatus === 'pending' && now <= new Date(application.signupEndDate);
}

@Injectable({ providedIn: 'root' })
export class LeagueApplicationService {
  private readonly nhost = inject(NhostService);

  /**
   * The season whose signups are open, with its application form (null when
   * the season takes signups without one). Null when no season is open.
   */
  openSignup(): Observable<OpenLeagueSignup | null> {
    return from(
      fetch(SIGNUP_API).then(async res => {
        if (!res.ok) throw new Error(`Could not load the signup (${res.status})`);
        const data = (await res.json()) as { open: boolean; signupEndDate?: string; form?: LeagueApplicationForm | null };
        return data.open ? { signupEndDate: data.signupEndDate!, form: data.form ?? null } : null;
      }),
    );
  }

  /** Applications the signed-in player is on, newest first. */
  mine(): Observable<OwnLeagueApplication[]> {
    return from(this.request<OwnLeagueApplication[]>(`${API}/mine`, { method: 'GET' }));
  }

  /**
   * Saves new answers. `loadedUpdatedAt` is the application's updatedAt as
   * loaded, passed back unchanged; the save is refused if a teammate saved since.
   */
  update(teamId: string, answers: LeagueApplicationAnswers, loadedUpdatedAt: string): Observable<LeagueApplicationView> {
    return from(
      this.request<LeagueApplicationView>(`${API}/teams/${encodeURIComponent(teamId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers, updatedAt: loadedUpdatedAt }),
      }),
    );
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
