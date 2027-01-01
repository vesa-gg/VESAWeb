import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { environment } from '../../../environments/environment';
import { isPlaceable, plural, type BoardCard } from '../../admin/lobby-board-layout';
import { REVIEW_STATUS_LABELS } from '../../services/league-application.service';
import { overstatPlayerUrl } from '../../services/league-signup.service';

/** A player's name is cut after this many characters. */
const NAME_LENGTH = 8;
/** What teams write for an open schedule. Signup saves "Open schedule" when they leave it blank. */
const OPEN_SCHEDULE = /^(open( schedule)?|none|n\/?a|no( conflicts)?|-)[.!]?$/i;

/**
 * A team on the lobby board. Apart from the page so that only the cards that
 * changed are drawn again. The page does the dragging, by the events that
 * bubble up from here.
 */
@Component({
  selector: 'app-lobby-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lobby-card.component.html',
  styleUrl: './lobby-card.component.css',
})
export class LobbyCardComponent {
  readonly card = input.required<BoardCard>();
  /** The name of the lobby or list it's in. */
  readonly place = input.required<string>();
  readonly movable = input(false);
  readonly dragging = input(false);
  /** The lobby a waitlisted team's ELO fits best. */
  readonly near = input<string | null>(null);
  readonly canReview = input(false);
  readonly takesApplications = input(false);
  /** Shows the conflicts in full. */
  readonly conflictsOpen = input(false);

  readonly toggleConflicts = output();
  readonly review = output();
  /** With the button to open the move menu at. */
  readonly openMenu = output<HTMLElement>();

  readonly showElo = environment.features.lobbySeedByElo;
  private readonly team = computed(() => this.card().team);

  /** A team in a lobby that dropped or was rejected since: an admin should move it. */
  readonly flagged = computed(() => this.card().lobbyId !== null && !isPlaceable(this.card().list));

  readonly statusLabel = computed(() => {
    const status = this.team().reviewStatus;
    // One word, since cards are narrow. Only this status is longer elsewhere.
    return status === 'pending' ? 'Pending' : status && REVIEW_STATUS_LABELS[status];
  });

  readonly elo = computed(() => {
    const { combinedElo, eloKnown } = this.team();
    return combinedElo === null ? '—' : (eloKnown < 3 ? '~' : '') + combinedElo.toLocaleString();
  });

  readonly eloTitle = computed(() => {
    const { eloKnown } = this.team();
    if (eloKnown === 0) return 'No player on this team has an ELO yet';
    return eloKnown < 3 ? `Only ${eloKnown} of 3 players have an ELO; scaled up to three` : 'Combined ELO of the three players';
  });

  /** The players' names, cut to fit, with their Overstat pages. */
  readonly players = computed(() =>
    this.team().players.map(({ displayName: name, overstatId }) => {
      const letters = [...name];
      return {
        name,
        short: letters.length > NAME_LENGTH ? `${letters.slice(0, NAME_LENGTH).join('').trimEnd()}…` : name,
        url: overstatId ? overstatPlayerUrl(encodeURIComponent(overstatId)) : null,
      };
    }),
  );

  readonly prevDivisions = computed(() => {
    const divisions = this.team()
      .players.map((player) => player.prevSeasonDivision?.trim())
      .filter((division): division is string => !!division && !/^(n\/?a|none|-)$/i.test(division));
    return [...new Set(divisions)].map((division) => division.replace(/^Division\s*/i, 'Div '));
  });

  readonly returningLabel = computed(() => plural(this.team().returningPlayers, 'returning player', 'returning players'));

  /** The team's scheduling conflicts in its own words, or null when it has an open schedule. */
  readonly conflicts = computed(() => {
    const text = this.team().teamNoDays?.trim();
    return text && !OPEN_SCHEDULE.test(text) ? text : null;
  });
}
