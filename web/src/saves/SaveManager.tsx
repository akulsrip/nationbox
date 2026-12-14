import { useCallback, useEffect, useState } from 'react';
import { unpackSave } from './format';
import type { SaveMeta } from './format';
import type { SaveStorage } from './storage';

interface Props {
  storage: SaveStorage;
  /** Bumped whenever a save was written, so the list refreshes. */
  version: number;
  /** In a running game: the label to suggest and the callback that writes a new manual save. */
  game?: { suggestion: string; onSave: (id: string, label: string) => void };
  onLoad: (text: string) => void;
  status: string | null;
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const kb = (bytes: number): string => `${Math.round(bytes / 1024)} KB`;

/** The list of saves with Load, Overwrite, Export and Delete; Save as new and Import file. */
export function SaveManager({ storage, version, game, onLoad, status }: Props) {
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [label, setLabel] = useState(game?.suggestion ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    storage
      .list()
      .then((list) => {
        if (live) setSaves(list);
      })
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [storage, version, tick]);

  const run = useCallback((job: Promise<unknown>, done?: () => void) => {
    job
      .then(() => done?.())
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <div data-testid="save-manager">
      {game && (
        <div className="row">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            data-testid="save-label"
            aria-label="Save name"
          />{' '}
          <button
            className="primary"
            disabled={label.trim() === ''}
            onClick={() => game.onSave(`manual-${Date.now()}`, label.trim())}
            data-testid="save-new"
          >
            Save as new
          </button>
        </div>
      )}
      {(status ?? message) && (
        <p className="muted" data-testid="save-status">
          {status ?? message}
        </p>
      )}
      {saves.length === 0 && <p className="muted">No saved games yet.</p>}
      <table>
        <tbody>
          {saves.map((s) => (
            <tr key={s.id} data-testid={`save-${s.id}`}>
              <td>
                <b>{s.label}</b>
                {s.mode === 'permanent' && ' (permanent)'}
                {s.kind === 'autosave' && s.mode !== 'permanent' && ' (autosave)'}
                <br />
                <span className="muted">
                  {s.nation}, {s.date} · {new Date(s.savedAt).toLocaleString()} · {kb(s.bytes)}
                </span>
              </td>
              <td>
                <button
                  className="primary"
                  onClick={() => run(storage.load(s.id).then(onLoad))}
                  data-testid={`load-${s.id}`}
                >
                  {s.mode === 'permanent' ? 'Continue' : 'Load'}
                </button>
                {game && s.kind === 'manual' && (
                  <button
                    onClick={() => game.onSave(s.id, s.label)}
                    data-testid={`overwrite-${s.id}`}
                  >
                    Overwrite
                  </button>
                )}
                {s.mode !== 'permanent' && (
                  <button
                    onClick={() =>
                      run(storage.load(s.id).then((t) => download(`${s.label}.nationbox.json`, t)))
                    }
                  >
                    Export
                  </button>
                )}
                {confirmDelete === s.id ? (
                  <button
                    onClick={() =>
                      run(storage.remove(s.id), () => {
                        setConfirmDelete(null);
                        setTick((t) => t + 1);
                      })
                    }
                    data-testid={`confirm-delete-${s.id}`}
                  >
                    Really delete
                  </button>
                ) : (
                  <button onClick={() => setConfirmDelete(s.id)}>Delete</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <label className="muted">
          Import a save file{' '}
          <input
            type="file"
            accept=".json,application/json"
            data-testid="import-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              run(
                file.text().then((text) => {
                  const { header } = unpackSave(text);
                  if (header.mode === 'permanent') {
                    throw new Error('Permanent saves cannot be imported.');
                  }
                  return storage.save(`import-${Date.now()}`, text);
                }),
                () => {
                  setMessage('Imported.');
                  setTick((t) => t + 1);
                },
              );
            }}
          />
        </label>
      </p>
    </div>
  );
}
