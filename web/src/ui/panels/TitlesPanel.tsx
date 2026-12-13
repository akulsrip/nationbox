import { useState } from 'react';
import { TITLE_ROLES, defaultContent, stateName, titleFor } from '@nationbox/sim';
import type { PanelProps } from './types';

export function TitlesPanel({ nation, act }: PanelProps) {
  const [preset, setPreset] = useState(nation.titlePreset);
  const shown = defaultContent.titles.find((p) => p.id === preset) ?? defaultContent.titles[0];
  const preview = shown ? { ...nation, titlePreset: shown.id } : nation;
  return (
    <>
      <p className="muted">
        What your country calls itself and its offices. Cosmetic and free to change.
      </p>
      <label className="slider">
        <span>Preset</span>
        <select value={preset} onChange={(e) => setPreset(e.target.value)} data-testid="preset">
          {defaultContent.titles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button
          disabled={preset === nation.titlePreset}
          onClick={() => act({ type: 'setTitlePreset', nationId: nation.id, preset })}
          data-testid="apply-title"
        >
          Apply
        </button>
      </label>
      <h3>{stateName(preview, defaultContent)}</h3>
      <dl>
        {TITLE_ROLES.map((r) => (
          <div className="row" key={r}>
            <dt>{r}</dt>
            <dd>{titleFor(preview, r, defaultContent)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
