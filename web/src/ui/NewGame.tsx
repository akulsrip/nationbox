import { useState } from 'react';
import type { Nation } from '@nationbox/sim';
import { SaveManager } from '../saves/SaveManager';
import type { SaveStorage } from '../saves/storage';
import { num } from './format';
import { SettingsFields } from './SettingsFields';

interface Props {
  busy: boolean;
  hasWorld: boolean;
  /** The nation of the clicked province, if any. */
  candidate: Nation | null;
  onGenerate: (seed: number, nations: number, startYear: number) => void;
  onStart: (permanent: boolean) => void;
  storage: SaveStorage;
  savesVersion: number;
  saveStatus: string | null;
  onLoad: (text: string) => void;
}

/** New-game flow: generate (and regenerate) a world, click a nation, take it over. */
export function NewGame({
  busy,
  hasWorld,
  candidate,
  onGenerate,
  onStart,
  storage,
  savesVersion,
  saveStatus,
  onLoad,
}: Props) {
  const [permanent, setPermanent] = useState(false);
  const [seed, setSeed] = useState(42);
  const [nations, setNations] = useState(6);
  const [year, setYear] = useState(1946);
  return (
    <div className="newgame" data-testid="newgame">
      <h1>NationBox</h1>
      <label>
        Seed
        <input
          type="number"
          value={seed}
          onChange={(e) => setSeed(Number(e.target.value) || 0)}
          data-testid="seed"
        />
      </label>
      <label>
        Nations
        <select value={nations} onChange={(e) => setNations(Number(e.target.value))}>
          {[4, 5, 6, 7, 8].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label title="Technology, governments and ideologies follow the era. Earliest 1930.">
        Start year
        <input
          type="number"
          min={1930}
          max={2020}
          step={1}
          value={year}
          onChange={(e) => setYear(Math.min(2020, Math.max(1930, Number(e.target.value) || 1946)))}
          data-testid="start-year"
        />
      </label>
      <SettingsFields />
      <div className="buttons">
        <button
          disabled={busy}
          onClick={() => onGenerate(seed, nations, year)}
          data-testid="generate"
        >
          {busy ? 'Generating…' : hasWorld ? 'Regenerate' : 'Generate world'}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            const next = Math.floor(Math.random() * 100000);
            setSeed(next);
            onGenerate(next, nations, year);
          }}
          data-testid="random"
        >
          Random seed
        </button>
      </div>
      {hasWorld && !candidate && (
        <p className="muted">Click a nation on the map to pick your country.</p>
      )}
      {candidate && (
        <div className="candidate" data-testid="candidate">
          <h2>{candidate.name}</h2>
          <p>
            {candidate.provinces.length} provinces, {num(candidate.population)} M people,{' '}
            {candidate.government}.
          </p>
          <label
            className="muted"
            title="One save slot, autosaved, never loaded back to an earlier point. Replaces an existing permanent save."
          >
            <input
              type="checkbox"
              checked={permanent}
              onChange={(e) => setPermanent(e.target.checked)}
              data-testid="permanent"
            />{' '}
            Permanent mode (no loading earlier saves)
          </label>
          <br />
          <button className="primary" onClick={() => onStart(permanent)} data-testid="start">
            Take over {candidate.name}
          </button>
        </div>
      )}
      <details data-testid="saved-games">
        <summary>Saved games</summary>
        <SaveManager storage={storage} version={savesVersion} onLoad={onLoad} status={saveStatus} />
      </details>
    </div>
  );
}
