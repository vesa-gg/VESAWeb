import { Injectable, inject } from '@angular/core';
import { Observable, from, throwError } from 'rxjs';
import { NhostService } from './nhost.service';
import { LeagueApplicationAnswers, signupFailure } from './league-application.service';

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
  /** The team was told which players are on another team too, and is going ahead. */
  confirmPlayersOnOtherTeams?: boolean;
}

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
            throw signupFailure(data, `Signup submission failed (${res.status})`);
          }
          return typeof data.teamId === 'string' ? data.teamId : null;
        }),
    );
  }
}
