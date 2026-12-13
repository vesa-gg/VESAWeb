import { Injectable, inject } from '@angular/core';
import { Observable, from } from 'rxjs';
import { NhostService } from './nhost.service';

/**
 * League applications. The questions live in Nhost and are served by the
 * Worker through core's LeagueApplicationService, which also checks every
 * answer on submit and edit. These types mirror core's
 * (src/models/league-application.ts); keep them in step.
 */
const API = '/api/league-application';
const SIGNUP_API = '/api/league-signup';

export type ApplicationSection = 'team' | 'rules';
export type ApplicationReviewStatus = 'pending' | 'accepted' | 'waitlisted' | 'rejected';

export interface ApplicationOption {
  value: string;
  label: string;
}

export interface ApplicationCondition {
  questionKey: string;
  anyOf: string[];
}

export interface ApplicationQuestion {
  id: string;
  position: number;
  key: string;
  section: ApplicationSection;
  type: 'text' | 'choice' | 'multi';
  label: string;
  help?: string | null;
  required: boolean;
  maxLength?: number | null;
  options?: ApplicationOption[] | null;
  showIf?: ApplicationCondition | null;
}

export interface LeagueApplicationForm {
  id: string;
  name: string;
  lockedAt: string | null;
  questions: ApplicationQuestion[];
}

export type LeagueApplicationAnswers = Record<string, string | string[]>;

export interface LeagueApplicationView {
  teamId: string;
  teamName: string;
  formId: string;
  answers: LeagueApplicationAnswers;
  submittedAt: string;
  updatedAt: string;
  reviewStatus: ApplicationReviewStatus;
  signupEndDate: string;
}

export interface OpenLeagueSignup {
  signupEndDate: string;
  /** Null when the season takes signups without an application. */
  form: LeagueApplicationForm | null;
}

export interface OwnLeagueApplication {
  application: LeagueApplicationView;
  form: LeagueApplicationForm;
}

export const REVIEW_STATUS_LABELS: Record<ApplicationReviewStatus, string> = {
  pending: 'Pending review',
  accepted: 'Accepted',
  waitlisted: 'Waitlisted',
  rejected: 'Not accepted',
};

/** Same rule as core's isQuestionVisible. */
export function isQuestionVisible(question: ApplicationQuestion, answers: LeagueApplicationAnswers): boolean {
  const condition = question.showIf;
  if (!condition) return true;
  const answer = answers[condition.questionKey];
  const picked = Array.isArray(answer) ? answer : answer ? [answer] : [];
  return picked.some(value => condition.anyOf.includes(value));
}

/** Whether every shown, required question in a section has a valid answer. */
export function isSectionComplete(
  questions: ApplicationQuestion[],
  section: ApplicationSection,
  answers: LeagueApplicationAnswers,
): boolean {
  return questions
    .filter(q => q.section === section && isQuestionVisible(q, answers))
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
  for (const q of questions) {
    if (!isQuestionVisible(q, answers)) continue;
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

  update(teamId: string, answers: LeagueApplicationAnswers): Observable<LeagueApplicationView> {
    return from(
      this.request<LeagueApplicationView>(`${API}/teams/${encodeURIComponent(teamId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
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
      throw new Error(data.error ?? `Request failed (${res.status})`);
    }
    return data as T;
  }
}
