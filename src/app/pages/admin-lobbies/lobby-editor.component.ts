import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { LobbyBoardLive, LobbyBoardTeam } from '@vesa-gg/core/web';
import {
  LOBBY_SIZE,
  MAX_LOBBIES,
  divisionLabel,
  isPlaceable,
  lobbyCountOptions,
  plural,
  suggestedLobbyCount,
  teamList,
  type LobbyColumn,
} from '../../admin/lobby-board-layout';
import { LobbyBoardService } from '../../admin/lobby-board.service';
import { DIVISIONS, type Division } from '../../admin/season-schedule';
import type { ApiResult } from '../../services/worker-api.service';

/** Runs an action on the board on screen and shows why it failed. Null when it did, or was dropped. */
export type RunBoardAction = <T>(action: (boardId: string) => Promise<ApiResult<T>>) => Promise<T | null>;

/** Head of League's panel for a draft's lobbies: how many, their names, divisions and order. */
@Component({
  selector: 'app-lobby-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lobby-editor.component.html',
  styleUrls: ['./lobby-controls.css', './lobby-editor.component.css'],
})
export class LobbyEditorComponent {
  private readonly api = inject(LobbyBoardService);

  readonly board = input.required<LobbyBoardLive>();
  /** The same lobbies, with the teams in them. */
  readonly lobbies = input.required<LobbyColumn[]>();
  /** Everyone who signed up for the season. */
  readonly teams = input.required<LobbyBoardTeam[]>();
  readonly busy = input(false);
  readonly run = input.required<RunBoardAction>();
  /** Like `run`, one after another. */
  readonly runInOrder = input.required<RunBoardAction>();
  /** Close was pressed. */
  readonly done = output();

  readonly lobbySize = LOBBY_SIZE;
  readonly maxLobbies = MAX_LOBBIES;
  readonly divisions = DIVISIONS;
  readonly divisionLabel = divisionLabel;
  readonly plural = plural;

  /** Without the teams that were dropped or rejected. */
  readonly signedUp = computed(() => this.teams().filter((team) => isPlaceable(teamList(team))).length);
  readonly suggestedCount = computed(() => suggestedLobbyCount(this.teams()));
  readonly countOptions = computed(() => lobbyCountOptions(this.signedUp(), this.board().lobbies.length));

  async setLobbyCount(count: number): Promise<void> {
    await this.run()((boardId) => this.api.setLobbyCount(boardId, count));
  }

  async addLobby(afterLobbyId: string | null): Promise<void> {
    await this.run()((boardId) => this.api.addLobby(boardId, afterLobbyId));
  }

  async moveLobby(lobby: LobbyColumn, direction: 'up' | 'down'): Promise<void> {
    await this.run()((boardId) => this.api.moveLobby(boardId, lobby.lobbyId, direction));
  }

  async removeLobby(lobby: LobbyColumn): Promise<void> {
    await this.run()((boardId) => this.api.removeLobby(boardId, lobby.lobbyId));
  }

  renameLobby(lobby: LobbyColumn, input: HTMLInputElement): Promise<void> {
    input.value = input.value.trim();
    return this.edit(lobby, input, { name: input.value }, 'name');
  }

  setDivision(lobby: LobbyColumn, select: HTMLSelectElement): Promise<void> {
    return this.edit(lobby, select, { division: select.value as Division }, 'division');
  }

  private async edit(
    { lobbyId }: LobbyColumn,
    field: HTMLInputElement | HTMLSelectElement,
    changes: { name?: string; division?: Division },
    shown: 'name' | 'division',
  ): Promise<void> {
    const sent = field.value;
    const result = await this.runInOrder()((boardId) => this.api.editLobby(boardId, lobbyId, changes));
    // Unless it has been changed again since.
    if (result || field.value !== sent) return;
    const saved = this.board().lobbies.find((lobby) => lobby.lobbyId === lobbyId);
    if (saved) field.value = saved[shown];
  }
}
