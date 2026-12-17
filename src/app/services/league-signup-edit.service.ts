import { Injectable, inject } from '@angular/core';
import { Observable, from } from 'rxjs';
import { NhostService } from './nhost.service';
import { errorMessage } from './league-application.service';
import { PLATFORMS, RANKS, SignupPlayer, VESA_DIVISIONS } from './league-signup.service';
import type {
  LeagueApplicationAnswers,
  LeagueApplicationForm,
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
  /** Discord IDs of the team's players who have left the League Discord: they can stay, but a new player must be in it. */
  notInLeagueDiscord: string[];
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

const label = (options: { value: string; label: string }[], value: string) =>
  options.find(option => option.value === value)?.label ?? value;

/** One player on one line: who, rank, platform, last season, Overstat. */
export function playerSummary(player: SignupSnapshotPlayer): string {
  const parts = [
    player.name || player.discordId,
    label(RANKS, player.rank),
    label(PLATFORMS, player.platform),
    player.previousSeasonDivision === 'None'
      ? 'New to VESA'
      : [label(VESA_DIVISIONS, player.previousSeasonDivision), player.previousSeasonTeamName].filter(Boolean).join(', '),
    player.overstatId ? `Overstat ${player.overstatId}` : 'No Overstat',
  ];
  return parts.join(' · ');
}

/** A field's value in a snapshot, as text for people. Null when the snapshot doesn't have it. */
export function fieldValue(snapshot: SignupSnapshot | null, field: string): string | null {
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
    const withoutName = (snapshot: SignupSnapshot) => {
      const value = snapshot.players[index];
      if (!value) return null;
      const { name: _name, ...rest } = value;
      return JSON.stringify(rest);
    };
    return withoutName(a) === withoutName(b);
  }
  return fieldValue(a, field) === fieldValue(b, field);
}

/** A signup as the Worker sends it, in the snapshot shape, to compare a request with what's saved. */
export function wireSnapshot(signup: SignupWire): SignupSnapshot {
  return {
    teamName: signup.teamName,
    teamNoDays: signup.daysUnableToPlay,
    teamCompKnowledge: signup.compExperience,
    additionalComments: signup.additionalComments,
    players: signup.players.map(player => ({
      discordId: player.discordId,
      name: player.name,
      rank: player.rank,
      platform: player.platform,
      previousSeasonDivision: player.vesaDivision,
      previousSeasonTeamName: player.previousTeamName || null,
      overstatId: /[0-9]+/.exec(player.overstatLink)?.[0] ?? null,
    })) as SignupSnapshot['players'],
    answers: signup.answers,
  };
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
      throw new Error(errorMessage(data, `Request failed (${res.status})`));
    }
    return data as T;
  }
}
