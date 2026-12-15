import {
  STAGE_LABEL,
  attemptChance,
  cannotCounter,
  counterCost,
  coupRiskTerms,
  defaultContent,
} from '@nationbox/sim';
import type { CounterMeasure, GameState } from '@nationbox/sim';
import { pct } from './format';
import { Tip } from './Tip';
import type { PanelProps } from './panels/types';

const MEASURES: { id: CounterMeasure; label: string; hint: string }[] = [
  {
    id: 'arrest',
    label: 'Arrest the plotters',
    hint: 'Ends the plot and removes a plotting general, but angers the military. Needs a revealed plot.',
  },
  {
    id: 'appease',
    label: 'Pay and promote the officers',
    hint: 'Costs money, lifts military approval and loyalty, and may defuse the plot.',
  },
  {
    id: 'sweep',
    label: 'Counter-intelligence sweep',
    hint: 'Weakens the plot and may reveal who is behind it.',
  },
];

/** Coup risk meter with a hover breakdown, the stage of any plot, and the counter-measures. */
export function CoupRisk({ snap, map, nation, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const b = defaultContent.balance.coups;
  const terms = coupRiskTerms(gs, nation, defaultContent);
  const risk = terms.reduce((a, t) => a + t.value, 0);
  const c = nation.conspiracy;
  const pc = nation.resources.politicalCapital;
  return (
    <section data-testid="coup-risk">
      <h3>Coup risk</h3>
      <p>
        <Tip
          lines={[
            ...terms.map((t): [string, string] => [
              t.label,
              `${(t.value * 100).toFixed(2)}% a year`,
            ]),
            ['Total', `${(risk * 100).toFixed(2)}% a year`],
          ]}
        >
          <span className="stat-hover" data-testid="coup-risk-value">
            {(risk * 100).toFixed(1)}% a year
          </span>
        </Tip>{' '}
        · <strong data-testid="coup-stage">{STAGE_LABEL[c.stage]}</strong>
        {c.stage > 0 && c.revealed && c.plotter ? <> · behind it: {c.plotter.name}</> : null}
        {c.stage > 0 && !c.revealed ? <> · nobody knows who is behind it</> : null}
      </p>
      <p className="muted">
        A coup is not a surprise: risk starts a conspiracy that grumbles, then plots, and only
        attempts to seize power after months of warnings. A failed attempt costs the plotters dearly
        and you {pct(b.failStability)} stability.
        {c.stage === 2
          ? ` If it moves now it would succeed about ${pct(attemptChance(gs, nation, defaultContent))} of the time.`
          : ''}
      </p>
      <div className="row">
        {MEASURES.map((m) => {
          const why = cannotCounter(gs, nation, m.id, defaultContent);
          const cost = counterCost(m.id, defaultContent);
          const short = pc < cost;
          return (
            <button
              key={m.id}
              disabled={why !== null || short}
              title={why ?? (short ? `needs ${cost} political capital` : m.hint)}
              onClick={() => act({ type: 'counterCoup', nationId: nation.id, measure: m.id })}
              data-testid={`coup-${m.id}`}
            >
              {m.label}
              {cost > 0 ? ` (${cost} PC)` : ''}
            </button>
          );
        })}
      </div>
    </section>
  );
}
