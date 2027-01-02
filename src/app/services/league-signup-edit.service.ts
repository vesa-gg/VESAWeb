import { Injectable, inject } from '@angular/core';
import { Observable, from } from 'rxjs';
import { NhostService } from './nhost.service';
import { signupFailure } from './league-application.service';
import { PLATFORMS, RANKS, SignupPlayer, VESA_DIVISIONS, overstatPlayerUrl } from './league-signup.service';
import type {
  LeagueApplicationAnswers,
  LeagueApplicationForm,
  PlayerOnOtherTeam,
  PlayerOnOtherTeamView,
  SignupEditRequestStatus,
  SignupSnapshot,
  SignupSnapshotPlayer,
} from '@vesa-gg/core/web';

export type { SignupEditRequestStatus, SignupSnapshot, SignupSnapshotPlayer } from '@vesa-gg/core/web';

/**
 * Changing a team's signup after it's in, through the Worker
 * (worker/src/league-signup-edit.ts, core's LeagueService). Until the
 * season's priority deadline a change is saved straight away; after it, the
 * change becomes a request a League admin approves or denies. Once the season
 * starts, only an open request can still be changed or withdrawn.
 */
const TEAM_API = '/api/league-signup/teams';
const REQUESTS_API = '/api/admin/league/signup-requests';

/** A player as the Worker sends them back (enum values as their names). */
export interface SignupPlayerWire {
  discordId: string;
  name: string;
  rank: string;
  vesaDivision: string;
  previousTeamName: string;
  overstatLink: string;
  platform: string;
}

export interface SignupWire {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: SignupPlayerWire[];
  answers: LeagueApplicationAnswers;
}

export interface TeamSignupRequest {
  id: string;
  requestedBy: { discordId: string; name: string | null };
  requestedAt: string;
  status: SignupEditRequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  proposed: SignupWire;
}

/** For a page left open while the season starts: core gives this reason itself once it's asked again. */
export const SEASON_STARTED_CLOSED =
  'The season has started, so changes to this signup are closed. Roster changes go through a sub request or roster change in Discord.';

export type SignupEditMode = 'edit' | 'request' | 'closed';

/** GET /api/league-signup/teams/{teamId}. */
export interface TeamSignup {
  teamId: string;
  seasonId: string;
  status: string;
  signupPrioEndDate: string;
  startDate: string;
  signup: SignupWire;
  application: { form: LeagueApplicationForm; updatedAt: string; reviewStatus: string } | null;
  editMode: SignupEditMode;
  closedReason: string | null;
  /** Saving now sends the reviewed application back to pending review. */
  editResetsReview: boolean;
  pendingRequest: TeamSignupRequest | null;
  pastRequests: TeamSignupRequest[];
  /**
   * Discord IDs of the team's players, or its open request's, who aren't in
   * the League Discord. A player on the saved team can stay; one the request
   * adds must rejoin before they can be added.
   */
  notInLeagueDiscord: string[];
  /** Players on the team who are on another active team too. */
  playersOnOtherTeams: PlayerOnOtherTeamView[];
}

export interface SignupEditPayload {
  teamName: string;
  compExperience: string;
  daysUnableToPlay: string;
  additionalComments: string;
  players: [SignupPlayer, SignupPlayer, SignupPlayer];
  answers?: LeagueApplicationAnswers;
  /** The application's updatedAt as loaded, passed back unchanged. */
  updatedAt: string;
  /** The team was told which players are on another team too, and is going ahead. */
  confirmPlayersOnOtherTeams?: boolean;
}

export type SignupEditResult = { status: 'saved'; updatedAt: string } | { status: 'requested'; requestId: string };

/** A request as League admins see it (GET /api/admin/league/signup-requests). */
export interface AdminSignupRequest {
  id: string;
  teamId: string;
  teamName: string;
  requestedBy: { discordId: string; name: string | null };
  requestedAt: string;
  status: SignupEditRequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Pending, but the signup changed since it was made: it can only be denied. */
  stale: boolean;
  changedFields: string[];
  previous: SignupSnapshot;
  proposed: SignupSnapshot;
  current: SignupSnapshot | null;
  questionLabels: Record<string, string>;
  /** Discord IDs of players a pending request adds who aren't in the League Discord now. */
  newPlayersNotInLeagueDiscord: string[];
  /** The team's own review status now; null without an application. */
  reviewStatus: string | null;
  /** A pending request's players who are on another active team now. */
  playersOnOtherTeams: PlayerOnOtherTeam[];
}

export type RequestStatusFilter = SignupEditRequestStatus | 'all';

export const REQUEST_STATUS_LABELS: Record<SignupEditRequestStatus, string> = {
  pending: 'Waiting on an admin',
  approved: 'Approved',
  denied: 'Denied',
  withdrawn: 'Withdrawn',
  replaced: 'Replaced',
};

const FIELD_LABELS: Record<string, string> = {
  teamName: 'Team name',
  teamNoDays: 'Scheduling conflicts',
  teamCompKnowledge: 'Competitive experience',
  additionalComments: 'Anything else',
};

/** A field name as core's history names it (teamName, player2, answers.goals) for people. */
export function fieldLabel(field: string, questionLabels: Record<string, string> = {}): string {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const player = /^player(\d)$/.exec(field);
  if (player) return `Player ${player[1]}`;
  if (field.startsWith('answers.')) {
    const key = field.slice('answers.'.length);
    return questionLabels[key] ?? key;
  }
  return field;
}

/** An option's label, or the value itself when it isn't one of them. */
export const optionLabel = (options: { value: string; label: string }[], value: string) =>
  options.find(option => option.value === value)?.label ?? value;

/** A player whose Overstat profile can be linked to. */
export interface LinkedPlayer {
  /** The player on one line, up to the Overstat link. */
  text: string;
  name: string;
  overstatId: string;
  overstatUrl: string;
}

/** A field's value for people: text, or a player with their Overstat link. */
export type FieldValue = string | LinkedPlayer;

/** One player on one line: who, rank, platform, last season, Overstat. */
export function playerSummary(player: SignupSnapshotPlayer): FieldValue {
  const name = player.name || player.discordId;
  const { overstatId } = player;
  const parts = [
    name,
    optionLabel(RANKS, player.rank),
    optionLabel(PLATFORMS, player.platform),
    player.previousSeasonDivision === 'None'
      ? 'New to VESA'
      : [optionLabel(VESA_DIVISIONS, player.previousSeasonDivision), player.previousSeasonTeamName].filter(Boolean).join(', '),
  ];
  // Core stores a link it can't read an ID from as the team typed it: that's never linked to.
  if (overstatId && /^\d+$/.test(overstatId)) {
    return { text: parts.join(' · '), name, overstatId, overstatUrl: overstatPlayerUrl(encodeURIComponent(overstatId)) };
  }
  return [...parts, overstatId ? `Overstat ${overstatId}` : 'No Overstat'].join(' · ');
}

/** A field's value in a snapshot, for people. Null when the snapshot doesn't have it. */
export function fieldValue(snapshot: SignupSnapshot | null, field: string): FieldValue | null {
  if (!snapshot) return null;
  const player = /^player(\d)$/.exec(field);
  if (player) {
    const value = snapshot.players[Number(player[1]) - 1];
    return value ? playerSummary(value) : null;
  }
  if (field.startsWith('answers.')) {
    const value = snapshot.answers?.[field.slice('answers.'.length)];
    if (value === undefined) return null;
    return Array.isArray(value) ? value.join(', ') : value;
  }
  const value = (snapshot as unknown as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : null;
}

/**
 * Whether a field has the same value in two snapshots. Players are compared
 * without their display names, like core's change history: a player renaming
 * in Discord isn't a change to the signup.
 */
export function sameFieldValue(a: SignupSnapshot, b: SignupSnapshot, field: string): boolean {
  const player = /^player(\d)$/.exec(field);
  if (player) {
    const index = Number(player[1]) - 1;
    // A fixed list in a fixed order: "before" comes back from a jsonb column,
    // which keeps keys in its own order, so the objects can't be compared
    // as JSON text.
    const key = (snapshot: SignupSnapshot) => {
      const value = snapshot.players[index];
      return value
        ? JSON.stringify([
            value.discordId,
            value.rank,
            value.platform,
            value.previousSeasonDivision,
            value.previousSeasonTeamName ?? null,
            value.overstatId ?? null,
          ])
        : null;
    };
    return key(a) === key(b);
  }
  return fieldValue(a, field) === fieldValue(b, field);
}

@Injectable({ providedIn: 'root' })
export class LeagueSignupEditService {
  private readonly nhost = inject(NhostService);

  getTeam(teamId: string): Observable<TeamSignup> {
    return from(this.request<TeamSignup>(`${TEAM_API}/${encodeURIComponent(teamId)}`, { method: 'GET' }));
  }

  /** Saves the change, or sends it to League admins as a request, as the season's dates decide. */
  edit(teamId: string, payload: SignupEditPayload): Observable<SignupEditResult> {
    return from(
      this.request<SignupEditResult>(`${TEAM_API}/${encodeURIComponent(teamId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    );
  }

  withdrawRequest(teamId: string): Observable<void> {
    return from(this.request<void>(`${TEAM_API}/${encodeURIComponent(teamId)}/request`, { method: 'DELETE' }));
  }

  listRequests(seasonId: string, status: RequestStatusFilter): Observable<AdminSignupRequest[]> {
    const query = new URLSearchParams({ seasonId, status });
    return from(this.request<AdminSignupRequest[]>(`${REQUESTS_API}?${query}`, { method: 'GET' }));
  }

  approve(requestId: string, note: string): Observable<{ updatedAt: string }> {
    return from(this.decide<{ updatedAt: string }>(requestId, 'approve', note));
  }

  deny(requestId: string, note: string): Observable<void> {
    return from(this.decide<void>(requestId, 'deny', note));
  }

  private decide<T>(requestId: string, decision: 'approve' | 'deny', note: string): Promise<T> {
    return this.request<T>(`${REQUESTS_API}/${encodeURIComponent(requestId)}/${decision}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: note.trim() }),
    });
  }

  private async request<T>(url: string, init: RequestInit): Promise<T> {
    const token = this.nhost.auth.getAccessToken();
    if (!token) throw new Error('Your sign-in has expired. Sign in with Discord again.');
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    }).catch(() => {
      throw new Error('Could not reach the server. Check your connection and try again.');
    });
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw signupFailure(data, `Request failed (${res.status})`);
    }
    return data as T;
  }
}
