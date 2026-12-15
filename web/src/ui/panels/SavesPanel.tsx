import { useState } from 'react';
import type { Nation } from '@nationbox/sim';
import { SaveManager } from '../../saves/SaveManager';
import type { SaveStorage } from '../../saves/storage';

interface Props {
  nation: Nation;
  date: string;
  permanent: boolean;
  /** Multiplayer: saves are files on the host, not in this browser. */
  multiplayer?: boolean;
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
  multiplayer = false,
  storage,
  savesVersion,
  saveStatus,
  onSave,
  onLoad,
}: Props) {
  const [label, setLabel] = useState(`${nation.name} ${date}`);
  if (multiplayer) {
    return (
      <div data-testid="host-saves">
        <p className="muted">
          In a multiplayer game the host keeps the saves: an autosave every in-game year and on
          every pause, plus any you make here, in the host's <code>saves/</code> folder with every
          player's seat. To continue later the host starts with{' '}
          <code>pnpm host --load saves/FILE.json</code>.
        </p>
        <label>
          Name <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} />
        </label>{' '}
        <button
          onClick={() => onSave(label.replace(/[^\w-]+/g, '-').slice(0, 40) || 'save', label)}
          data-testid="host-save"
        >
          Save on the host
        </button>
        {saveStatus && <p>{saveStatus}</p>}
      </div>
    );
  }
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
