import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { exportTable, plural, roleAssignList, toCsv, toTsv, type LobbyColumn } from '../../admin/lobby-board-layout';

/** The lobby board's two panels for taking the lobbies elsewhere: the export, and Discord IDs for /role-assign. */
@Component({
  selector: 'app-lobby-copy',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lobby-copy.component.html',
  styleUrls: ['./lobby-controls.css', './lobby-copy.component.css'],
})
export class LobbyCopyComponent {
  readonly open = input<'export' | 'roles' | null>(null);
  readonly lobbies = input.required<LobbyColumn[]>();
  readonly seasonName = input<string>();
  readonly roundLabel = input<string>();
  /** Why copying failed; null when it's tried again. */
  readonly failed = output<string | null>();
  /** What was copied or downloaded, to tell the admin. */
  readonly copied = output<string>();
  /** Close was pressed. */
  readonly done = output();

  readonly plural = plural;

  // ---- Export -------------------------------------------------------------

  /** The lobby to export; null for all of them, as whenever the panel opens. */
  readonly exportId = linkedSignal<unknown, string | null>({ source: this.open, computation: () => null });

  private exportTable(): { rows: string[][]; name: string; summary: string } {
    const rows = exportTable(this.pick(this.exportId()), environment.features.lobbySeedByElo);
    const name = this.nameOf(this.exportId());
    return { rows, name, summary: `${plural(rows.length - 1, 'team', 'teams')} (${name})` };
  }

  /** Copies the lobbies as tab-separated rows, which paste into Google Sheets as cells. */
  async copyExport(): Promise<void> {
    const { rows, summary } = this.exportTable();
    if (await this.copy(toTsv(rows), 'use Download CSV instead')) {
      this.copied.emit(`Copied ${summary}. Paste into the sheet.`);
    }
  }

  downloadExport(): void {
    const { rows, name, summary } = this.exportTable();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    // Whatever isn't known is left out of the file's name.
    const fileName = [this.seasonName(), this.roundLabel(), name].filter((part) => part?.trim()).join(' ');
    link.download = `${fileName.replace(/[^\w.]+/g, '-').toLowerCase()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.copied.emit(`Downloaded ${summary}.`);
  }

  // ---- /role-assign -------------------------------------------------------

  /** The lobby the list is for; null for all of them. */
  private readonly rolesId = signal<string | null>(null);
  /** The last part of the list that was copied, from 0. */
  readonly copiedPart = signal<number | null>(null);
  readonly rolesName = computed(() => this.nameOf(this.rolesId()));
  readonly roleList = computed(() => roleAssignList(this.pick(this.rolesId())));

  /** Makes a lobby's list (all of them for null) and copies its first part. The page opens the panel. */
  async copyRoles(lobbyId: string | null): Promise<void> {
    this.rolesId.set(lobbyId);
    this.copiedPart.set(null);
    if (this.roleList().parts.length > 0) await this.copyRolePart(0);
  }

  async copyRolePart(index: number): Promise<void> {
    if (await this.copy(this.roleList().parts[index], 'copy the list by hand')) this.copiedPart.set(index);
  }

  // ---------------------------------------------------------------------------

  private pick(lobbyId: string | null): LobbyColumn[] {
    return lobbyId === null ? this.lobbies() : this.lobbies().filter((lobby) => lobby.lobbyId === lobbyId);
  }

  private nameOf(lobbyId: string | null): string {
    return (lobbyId !== null && this.pick(lobbyId)[0]?.name) || 'all lobbies';
  }

  private async copy(text: string, instead: string): Promise<boolean> {
    this.failed.emit(null);
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      this.failed.emit(`The browser blocked copying; ${instead}`);
      return false;
    }
  }
}
