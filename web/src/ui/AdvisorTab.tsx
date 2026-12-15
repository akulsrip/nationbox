import tips from '../help/tips.json';
import { CHECKLIST, dismissChecklist, useHelp } from '../help/store';
import { memoKind } from './format';

/** The Advisor tab: first steps, then memos from the chief of staff. */
export function AdvisorTab({ chief, onOpen }: { chief: string; onOpen: (panel: string) => void }) {
  const { state, log } = useHelp();
  const left = CHECKLIST.filter((c) => !state.done.includes(c.id));
  const showList = !state.checklistDismissed && left.length > 0;
  return (
    <div className="card" data-testid="advisor">
      <h2>Advisor</h2>
      <p className="muted">Chief of Staff {chief}</p>
      {showList && (
        <div className="checklist" data-testid="checklist">
          <h3>First steps</h3>
          <ul>
            {CHECKLIST.map((c) => (
              <li key={c.id} className={state.done.includes(c.id) ? 'done' : ''}>
                <span className="box">{state.done.includes(c.id) ? '✓' : ''}</span> {c.text}
              </li>
            ))}
          </ul>
          <button onClick={dismissChecklist} data-testid="checklist-dismiss">
            Hide this list
          </button>
        </div>
      )}
      {log.length === 0 && (
        <p className="muted">Nothing to report. I will write if something needs you.</p>
      )}
      {log.map((n, i) => (
        <p
          key={`${n.date}-${n.id}-${i}`}
          className={`memo ${memoKind(n.date)}${n.read ? '' : ' major'}`}
          data-testid="advisor-note"
        >
          <span className="muted">
            {n.date} · from {chief}
          </span>
          <br />
          {n.text}{' '}
          <button className="linklike" onClick={() => onOpen(n.panel)}>
            Open {(tips.tips as Record<string, { title: string }>)[n.panel]?.title ?? n.panel}
          </button>
        </p>
      ))}
    </div>
  );
}
