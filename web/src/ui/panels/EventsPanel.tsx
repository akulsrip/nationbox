import { defaultContent, eventTemplate, formatDate, optionBlocked } from '@nationbox/sim';
import type { EventEffects } from '@nationbox/sim';
import { memoKind } from '../format';
import type { PanelProps } from './types';

function effectText(e: EventEffects): string {
  const parts: string[] = [];
  const signed = (v: number, label: string): string =>
    `${v > 0 ? '+' : ''}${Math.round(v * 100)}% ${label}`;
  if (e.stability) parts.push(signed(e.stability, 'stability'));
  if (e.treasuryYears) {
    parts.push(
      `${e.treasuryYears > 0 ? '+' : '-'}${Math.abs(Math.round(e.treasuryYears * 100))}% of a year's revenue`,
    );
  }
  if (e.population) parts.push(signed(e.population, 'population'));
  if (e.civilianIndustry) parts.push(signed(e.civilianIndustry, 'industry'));
  for (const [k, v] of Object.entries(e.approval ?? {})) {
    parts.push(signed(v ?? 0, `${k === 'minister' ? "the minister's faction" : k} approval`));
  }
  if (e.fireMinister) parts.push('dismisses the minister');
  if (e.debt === 'austerity') parts.push('resets the default clock, taxes up slightly');
  if (e.debt === 'bailout') parts.push('a friendly nation takes over half the debt as a loan');
  if (e.debt === 'repudiate') parts.push('half the debt written off, bond market closed 8 years');
  if (e.debt === 'default') parts.push('the creditors declare a default');
  if (e.modifier) parts.push(`${e.modifier.label} for ${e.modifier.years} years`);
  if (e.schedule?.length) parts.push('may come back to haunt you');
  return parts.join(', ') || 'no direct effect';
}

export function EventsPanel({ snap, nation, act }: PanelProps) {
  const pc = nation.resources.politicalCapital;
  const ev = nation.events;
  const blocked = (o: Parameters<typeof optionBlocked>[2]): string | null =>
    optionBlocked(snap, nation, o, defaultContent);
  return (
    <>
      <p className="muted">
        Major events pause the game. An event nobody decides on within a year takes its default
        option. You have {pc.toFixed(1)} political capital.
      </p>
      {ev.pending.length === 0 && <p>Nothing needs your decision.</p>}
      {ev.pending.map((p) => {
        const tpl = eventTemplate(defaultContent, p.template);
        return (
          <section
            className={`memo-card ${memoKind(formatDate(snap.date))}`}
            key={p.uid}
            data-testid={`event-${p.template}`}
          >
            <h3>{tpl.title}</h3>
            <p>
              {tpl.text}
              {p.ministerName ? ` (Concerns minister ${p.ministerName}.)` : ''}
            </p>
            <div className="law-levels">
              {tpl.options.map((o) => (
                <article key={o.id} className="law-level">
                  <h4>
                    {o.label}
                    {o.default ? ' (default)' : ''}
                  </h4>
                  <p>{o.text}</p>
                  <p className="muted">{effectText(o.effects)}</p>
                  <button
                    className="primary"
                    disabled={pc < o.cost || blocked(o) !== null}
                    title={blocked(o) ?? (pc < o.cost ? `Needs ${o.cost} political capital` : '')}
                    onClick={() =>
                      act({ type: 'resolveEvent', nationId: nation.id, uid: p.uid, option: o.id })
                    }
                    data-testid={`choose-${p.template}-${o.id}`}
                  >
                    Choose ({o.cost} PC)
                  </button>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {ev.modifiers.length > 0 && (
        <p>
          <strong>Active effects:</strong> {ev.modifiers.map((m) => m.label).join(', ')}.
        </p>
      )}
      <h3>Recent history</h3>
      {ev.history.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul>
          {[...ev.history].reverse().map((h, i) => {
            const tpl = eventTemplate(defaultContent, h.template);
            const opt = tpl.options.find((o) => o.id === h.option);
            return (
              <li key={`${h.tick}-${i}`}>
                {tpl.title}: {opt?.label ?? h.option}
                {h.auto ? ' (taken by default)' : ''}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
