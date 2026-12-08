/**
 * Sample data for the /admin preview. Nothing here is real: names are
 * placeholders, and nothing is read from or written to Nhost. Replace each
 * list with a Worker endpoint as the admin features are built (#30, #31,
 * #78, scrim admin tools).
 */

export interface AdminDivision {
  id: string;
  numeral: string;
  name: string;
  color: string;
  twitchChannel: string;
}

export type SignupStatus = 'pending' | 'approved' | 'waitlist';

export interface AdminTeamSignup {
  id: string;
  teamName: string;
  captain: string;
  players: string[];
  requestedDivision: string;
  submittedAt: Date;
  status: SignupStatus;
}

export interface AdminScrim {
  id: string;
  startsAt: Date;
  lobby: string;
  host: string;
  /** Discord ID of the lobby host, so a lobby host sees their own lobbies. */
  hostDiscordId: string;
  capacity: number;
  signups: AdminScrimSignup[];
}

export interface AdminScrimSignup {
  teamName: string;
  players: string[];
  combinedElo: number;
  prio: boolean;
}

export interface AdminModerationEntry {
  id: string;
  player: string;
  kind: 'ban' | 'prio';
  reason: string;
  until: Date | null;
}

export const ADMIN_DIVISIONS: AdminDivision[] = [
  { id: 'pinnacle', numeral: 'I', name: 'Pinnacle', color: '#ff2c5c', twitchChannel: '' },
  { id: 'vanguard', numeral: 'II', name: 'Vanguard', color: '#2c9cff', twitchChannel: '' },
  { id: 'ascendant', numeral: 'III', name: 'Ascendant', color: '#00d4ff', twitchChannel: '' },
  { id: 'emergent', numeral: 'IV', name: 'Emergent', color: '#7c3aed', twitchChannel: '' },
  { id: 'challenger', numeral: 'V', name: 'Challenger', color: '#f59e0b', twitchChannel: '' },
  { id: 'prospect', numeral: 'VI', name: 'Prospect', color: '#ec4899', twitchChannel: '' },
  { id: 'aspirant', numeral: 'VII', name: 'Aspirant', color: '#14b8a6', twitchChannel: '' },
  { id: 'contenders', numeral: 'VIII', name: 'Contenders', color: '#10b981', twitchChannel: '' },
];

export const ADMIN_TEAM_SIGNUPS: AdminTeamSignup[] = [
  {
    id: 's1',
    teamName: 'Sample Team Alpha',
    captain: 'captain_alpha',
    players: ['captain_alpha', 'player_two', 'player_three'],
    requestedDivision: 'Pinnacle',
    submittedAt: new Date('2026-12-13T18:04:00-05:00'),
    status: 'pending',
  },
  {
    id: 's2',
    teamName: 'Sample Team Bravo',
    captain: 'captain_bravo',
    players: ['captain_bravo', 'player_four', 'player_five'],
    requestedDivision: 'Ascendant',
    submittedAt: new Date('2026-12-14T09:30:00-05:00'),
    status: 'pending',
  },
  {
    id: 's3',
    teamName: 'Sample Team Charlie',
    captain: 'captain_charlie',
    players: ['captain_charlie', 'player_six', 'player_seven'],
    requestedDivision: 'Contenders',
    submittedAt: new Date('2026-12-15T21:12:00-05:00'),
    status: 'approved',
  },
  {
    id: 's4',
    teamName: 'Sample Team Delta',
    captain: 'captain_delta',
    players: ['captain_delta', 'player_eight', 'player_nine'],
    requestedDivision: 'Emergent',
    submittedAt: new Date('2026-12-16T12:45:00-05:00'),
    status: 'waitlist',
  },
];

export const ADMIN_MATCH_DAYS = ['Placements 1', 'Placements 2', 'Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6', 'Match Point'];

const LOBBY_HOST_ID = '100000000000000003';

export const ADMIN_SCRIMS: AdminScrim[] = [
  {
    id: 'scrim-1',
    startsAt: new Date('2026-12-14T20:00:00-05:00'),
    lobby: 'Lobby A · Open',
    host: 'Preview Lobby Host',
    hostDiscordId: LOBBY_HOST_ID,
    capacity: 20,
    signups: [
      { teamName: 'Sample Team Alpha', players: ['captain_alpha', 'player_two', 'player_three'], combinedElo: 4820, prio: true },
      { teamName: 'Sample Team Bravo', players: ['captain_bravo', 'player_four', 'player_five'], combinedElo: 4410, prio: false },
      { teamName: 'Sample Team Echo', players: ['echo_one', 'echo_two', 'echo_three'], combinedElo: 3975, prio: false },
    ],
  },
  {
    id: 'scrim-2',
    startsAt: new Date('2026-12-15T20:00:00-05:00'),
    lobby: 'Lobby B · High ELO',
    host: 'Another Host',
    hostDiscordId: '100000000000000099',
    capacity: 20,
    signups: [
      { teamName: 'Sample Team Foxtrot', players: ['fox_one', 'fox_two', 'fox_three'], combinedElo: 5210, prio: false },
    ],
  },
  {
    id: 'scrim-3',
    startsAt: new Date('2026-12-17T20:00:00-05:00'),
    lobby: 'Lobby A · Open',
    host: 'Preview Lobby Host',
    hostDiscordId: LOBBY_HOST_ID,
    capacity: 20,
    signups: [],
  },
];

export const ADMIN_MODERATION: AdminModerationEntry[] = [
  { id: 'm1', player: 'sample_banned_player', kind: 'ban', reason: 'Sample: repeated no-shows', until: new Date('2027-01-01T00:00:00-05:00') },
  { id: 'm2', player: 'sample_prio_player', kind: 'prio', reason: 'Sample: hosted lobby last week', until: null },
];
