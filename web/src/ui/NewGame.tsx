import { useState } from 'react';
import type { Nation } from '@nationbox/sim';
import { num } from './format';

interface Props {
  busy: boolean;
  hasWorld: boolean;
  /** The nation of the clicked province, if any. */
  candidate: Nation | null;
  onGenerate: (seed: number, nations: number) => void;
  onStart: () => void;
}

/** New-game flow: generate (and regenerate) a world, click a nation, take it over. */
export function NewGame({ busy, hasWorld, candidate, onGenerate, onStart }: Props) {
  const [seed, setSeed] = useState(42);
  const [nations, setNations] = useState(6);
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
      <div className="buttons">
        <button disabled={busy} onClick={() => onGenerate(seed, nations)} data-testid="generate">
          {busy ? 'Generating…' : hasWorld ? 'Regenerate' : 'Generate world'}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            const next = Math.floor(Math.random() * 100000);
            setSeed(next);
            onGenerate(next, nations);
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
          <button className="primary" onClick={onStart} data-testid="start">
            Take over {candidate.name}
          </button>
        </div>
      )}
    </div>
  );
}
