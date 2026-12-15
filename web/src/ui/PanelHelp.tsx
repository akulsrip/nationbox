import { useState } from 'react';
import tips from '../help/tips.json';
import { seeTip, useHelp } from '../help/store';
import { updateSettings, useSettings } from '../settings';

/** A short first-time explanation at the top of a panel, shown once per panel. */
export function PanelTip({ panel }: { panel: string }) {
  const { state } = useHelp();
  const settings = useSettings();
  const tip = (tips.tips as Record<string, { title: string; body: string[] }>)[panel];
  if (!settings.helper || !tip || state.seenTips.includes(panel)) return null;
  return (
    <div className="panel-tip" data-testid="panel-tip">
      <h3>{tip.title}: first time here</h3>
      {tip.body.map((b) => (
        <p key={b}>{b}</p>
      ))}
      <div className="panel-tip-actions">
        <button onClick={() => seeTip(panel)} data-testid="tip-dismiss">
          Got it
        </button>
        <button onClick={() => updateSettings({ helper: false })} data-testid="tip-off">
          Don&apos;t show tips
        </button>
      </div>
    </div>
  );
}

/** A "?" in the panel header that lists what the terms mean. */
export function Glossary() {
  const [open, setOpen] = useState(false);
  return (
    <span className="glossary">
      <button
        className="glossary-btn"
        title="What do these terms mean?"
        onClick={() => setOpen(!open)}
        data-testid="glossary-btn"
      >
        ?
      </button>
      {open && (
        <div className="glossary-box" data-testid="glossary">
          <dl>
            {tips.glossary.map((g) => (
              <div key={g.term}>
                <dt>{g.term}</dt>
                <dd>{g.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </span>
  );
}
