import type { Nation } from '@nationbox/sim';
import { SaveManager } from '../../saves/SaveManager';
import type { SaveStorage } from '../../saves/storage';

interface Props {
  nation: Nation;
  date: string;
  permanent: boolean;
  storage: SaveStorage;
  savesVersion: number;
  saveStatus: string | null;
  onSave: (id: string, label: string) => void;
  onLoad: (text: string) => void;
}

export function SavesPanel({
  nation,
  date,
  permanent,
  storage,
  savesVersion,
  saveStatus,
  onSave,
  onLoad,
}: Props) {
  if (permanent) {
    return (
      <p data-testid="permanent-note">
        This is a permanent game. It saves itself every in-game year and whenever you pause, in a
        single slot, and cannot be loaded back to an earlier point. Close the game any time and pick
        Continue on the start screen.
      </p>
    );
  }
  return (
    <>
      <p className="muted">
        Saves are kept in this browser. Export a save to keep a copy as a file; the same file loads
        anywhere. The game also writes an autosave every in-game year and whenever you pause.
      </p>
      <SaveManager
        storage={storage}
        version={savesVersion}
        status={saveStatus}
        onLoad={onLoad}
        game={{ suggestion: `${nation.name} ${date}`, onSave }}
      />
    </>
  );
}
