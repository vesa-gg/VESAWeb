import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { LobbyBoardTeam } from '@vesa-gg/core/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LobbyColumn } from '../../admin/lobby-board-layout';
import { LobbyCopyComponent } from './lobby-copy.component';

const lobby = (n: number, teamName: string) =>
  ({
    lobbyId: `l${n}`,
    name: `Lobby ${n}`,
    rank: n,
    division: 'Division1',
    averageElo: null,
    cards: [{ team: { teamId: teamName, teamName, players: [] } as unknown as LobbyBoardTeam }],
  }) as unknown as LobbyColumn;

describe('LobbyCopyComponent', () => {
  let fixture: ComponentFixture<LobbyCopyComponent>;
  const copied = vi.fn();
  const failed = vi.fn();
  const writeText = vi.fn();
  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const click = (label: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!.click();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    fixture = TestBed.createComponent(LobbyCopyComponent);
    fixture.componentInstance.copied.subscribe(copied);
    fixture.componentInstance.failed.subscribe(failed);
    for (const [name, value] of [
      ['lobbies', [lobby(1, 'Hawks'), lobby(2, 'Owls')]],
      ['seasonName', 'S16'],
      ['roundLabel', 'Placement Day 1'],
      ['open', 'export'],
    ] as const) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exports one lobby or all of them, which it goes back to when reopened', async () => {
    const select = (fixture.nativeElement as HTMLElement).querySelector('select')!;
    select.value = 'l2';
    select.dispatchEvent(new Event('change'));
    click('Copy for Sheets');
    await vi.waitFor(() => expect(copied).toHaveBeenCalledWith('Copied 1 team (Lobby 2). Paste into the sheet.'));
    expect(writeText.mock.calls[0][0]).toContain('Owls');
    expect(writeText.mock.calls[0][0]).not.toContain('Hawks');
    set('open', null);
    set('open', 'export');
    click('Copy for Sheets');
    await vi.waitFor(() => expect(copied).toHaveBeenLastCalledWith('Copied 2 teams (all lobbies). Paste into the sheet.'));
  });

  it('says what to do when the browser blocks copying', async () => {
    writeText.mockRejectedValue(new Error('no'));
    click('Copy for Sheets');
    await vi.waitFor(() => expect(failed).toHaveBeenLastCalledWith('The browser blocked copying; use Download CSV instead'));
    expect(copied).not.toHaveBeenCalled();
  });

  it('names the file after what it knows', () => {
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    click('Download CSV');
    set('seasonName', undefined);
    click('Download CSV');
    expect(names).toEqual(['s16-placement-day-1-all-lobbies.csv', 'placement-day-1-all-lobbies.csv']);
  });
});
