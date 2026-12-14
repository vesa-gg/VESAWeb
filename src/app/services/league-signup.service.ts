import { Injectable, inject } from '@angular/core';
import { Observable, from, map, throwError } from 'rxjs';
import { NhostService } from './nhost.service';
import { LeagueApplicationAnswers, LeagueApplicationForm, errorMessage } from './league-application.service';
import { LeagueMember } from './league-members.service';

/**
 * Same-origin Cloudflare Worker route (worker/src/league-signup.ts). It checks
 * the signed-in user's Nhost token, validates the application with core, and
 * writes the signup through core's league repository: Nhost first, with a copy
 * on the signup sheet. The Worker builds the sheet row, so its column order
 * lives in core (LeagueSheetRepository), not here.
 */
const LEAGUE_SIGNUP_ENDPOINT = '/api/league-signup';

/**
 * Choice lists mirror the Discord bot's PlayerRank / VesaDivision / Platform enums
 * (theheuman/scrim-bot src/models/league-models.ts) exactly. The `value` of each
 * option is written to the "Discord Submittals" sheet tab and must match the
 * enum key string the bot writes (e.g. "LowDiamond", "Division3", "pc") so both
 * signup paths produce identical rows.
 */
export const RANKS = [
  { value: 'Bronze', label: 'Bronze' },
  { value: 'Silver', label: 'Silver' },
  { value: 'Gold', label: 'Gold' },
  { value: 'Plat', label: 'Platinum' },
  { value: 'LowDiamond', label: 'Low Diamond' },
  { value: 'HighDiamond', label: 'High Diamond' },
  { value: 'Masters', label: 'Masters' },
  { value: 'Pred', label: 'Predator' },
];

export const VESA_DIVISIONS = [
  { value: 'None', label: 'None' },
  { value: 'Division1', label: 'Division 1 — Pinnacle' },
  { value: 'Division2', label: 'Division 2 — Vanguard' },
  { value: 'Division3', label: 'Division 3 — Ascendant' },
  { value: 'Division4', label: 'Division 4 — Emergent' },
  { value: 'Division5', label: 'Division 5 — Challenger' },
  { value: 'Division6', label: 'Division 6 — Prospect' },
  { value: 'Division7', label: 'Division 7 — Aspirant' },
  { value: 'Division8', label: 'Division 8 — Contenders' },
];

export const PLATFORMS = [
  { value: 'pc', label: 'PC' },
  { value: 'playstation', label: 'PlayStation' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'switch', label: 'Switch' },
];

export interface SignupPlayer {
  discordId: string;
  rank: string;
  vesaDivision: string;
  /** Team the player was on last VESA season; empty for new players. */
  previousTeamName: string;
  overstatLink: string;
  platform: string;
  elo?: number;
}

export interface SignupPayload {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: [SignupPlayer, SignupPlayer, SignupPlayer];
  /** Only when the season has an application form. */
  application?: {
    formId: string;
    /** The form's updatedAt as loaded, passed back unchanged. */
    formUpdatedAt: string;
    answers: LeagueApplicationAnswers;
  };
}

/** A team's signup as saved, for one of its players to edit (GET /api/league-signup/teams/{id}). */
export interface TeamSignup {
  teamId: string;
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: (Omit<SignupPlayer, 'elo'> & {
    /** Null when the player has left the League Discord. */
    member: LeagueMember | null;
    name: string;
  })[];
  /** The form the team answered; null for a season without one. */
  form: LeagueApplicationForm | null;
  answers: LeagueApplicationAnswers;
  /** Passed back with an edit; the edit is refused if someone saved since. */
  updatedAt: string | null;
  /** Pending review and before the priority deadline. */
  editable: boolean;
}

/** An edit: the signup's fields, the answers, and updatedAt as loaded. */
export type TeamSignupEdit = Omit<SignupPayload, 'application'> & {
  answers: LeagueApplicationAnswers;
  updatedAt: string;
};

/**
 * The Overstat player link for a stored overstat ID, the same link as core's
 * getPlayerOverstatUrl (core accepts only full links, not bare IDs).
 */
export function overstatPlayerUrl(overstatId: string): string {
  return `https://overstat.gg/player/${overstatId}/overview`;
}

/** Same validation as scrim-bot's OverstatService.validateLinkUrl. */
export function validateOverstatLink(link: string): string {
  const url = new URL(link);
  if (url.hostname !== 'overstat.gg') {
    throw new Error('Not an overstat.gg link');
  }
  const pathParts = url.pathname.slice(1).split('/');
  if (pathParts[0] !== 'player') {
    throw new Error('Not a link to a player overview');
  }
  const match = /[0-9]+/.exec(pathParts[1] ?? '');
  if (!match) {
    throw new Error('No player ID found in link');
  }
  return match[0];
}

@Injectable({ providedIn: 'root' })
export class LeagueSignupService {
  private readonly nhost = inject(NhostService);

  /** Signs the team up. Emits the new team's id (null if the Worker didn't return one). */
  submit(payload: SignupPayload): Observable<string | null> {
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      // An Observable error, not a throw: the caller's error handler resets "Submitting…".
      return throwError(() => new Error('Your sign-in has expired. Sign in with Discord again, then submit.'));
    }

    return from(
      fetch(LEAGUE_SIGNUP_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })
        .catch(() => {
          throw new Error('Could not reach the server. Check your connection and try again.');
        })
        .then(async res => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            throw new Error(errorMessage(data, `Signup submission failed (${res.status})`));
          }
          return typeof data.teamId === 'string' ? data.teamId : null;
        }),
    );
  }

  /** A team's signup, for one of its three players. */
  getTeam(teamId: string): Observable<TeamSignup> {
    return this.teamRequest<TeamSignup>(teamId, { method: 'GET' }, 'Your signup failed to load');
  }

  /** Saves an edited signup. Emits the new updatedAt. */
  updateTeam(teamId: string, edit: TeamSignupEdit): Observable<string> {
    return this.teamRequest<{ updatedAt: string }>(
      teamId,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edit) },
      'Saving your changes failed',
    ).pipe(map(data => data.updatedAt));
  }

  private teamRequest<T>(teamId: string, init: RequestInit, failure: string): Observable<T> {
    const token = this.nhost.auth.getAccessToken();
    if (!token) {
      return throwError(() => new Error('Your sign-in has expired. Sign in with Discord again.'));
    }
    return from(
      fetch(`${LEAGUE_SIGNUP_ENDPOINT}/teams/${encodeURIComponent(teamId)}`, {
        ...init,
        headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
      })
        .catch(() => {
          throw new Error('Could not reach the server. Check your connection and try again.');
        })
        .then(async res => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.success === false) {
            throw new Error(errorMessage(data, `${failure} (${res.status})`));
          }
          return data as T;
        }),
    );
  }
}
