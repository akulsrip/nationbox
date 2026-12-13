import { useState } from 'react';
import {
  LAW_CATEGORY_IDS,
  defaultContent,
  evaluateLaw,
  lawCategory,
  lawPhase,
  yearsSinceLawChange,
} from '@nationbox/sim';
import type { FactionId, LawCategoryId, LawEffectsDef } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

const EFFECT_LABELS: Record<keyof LawEffectsDef, string> = {
  output: 'output',
  revenue: 'tax revenue',
  manpower: 'manpower',
  welfare: 'welfare effect',
  research: 'research speed',
  stability: 'stability',
  unrestSuppression: 'hidden unrest',
};

function effectText(e: LawEffectsDef): string {
  const parts = (Object.keys(e) as (keyof LawEffectsDef)[]).map((k) => {
    const v = e[k] ?? 0;
    return `${v > 0 ? '+' : ''}${Math.round(v * 100)}% ${EFFECT_LABELS[k]}`;
  });
  return parts.length > 0 ? parts.join(', ') : 'no direct effect';
}

export function LawsPanel({ snap, nation, act }: PanelProps) {
  const b = defaultContent.balance.laws;
  const pc = nation.resources.politicalCapital;
  const [concession, setConcession] = useState<Partial<Record<LawCategoryId, FactionId | ''>>>({});
  const parliament = defaultContent.governments[nation.government].parliament;
  return (
    <>
      <p className="muted">
        Reforms hurt before they help: stability dips at once and the benefits phase in over{' '}
        {b.phaseInYears} years. A law can change once a year. A failed vote still costs{' '}
        {Math.round(b.failedCostShare * 100)}% of the political capital. A concession (+
        {b.concessionCost} PC) buys one faction&apos;s vote and pleases it. You have {pc.toFixed(1)}{' '}
        political capital.
      </p>
      {LAW_CATEGORY_IDS.map((id) => {
        const def = lawCategory(defaultContent, id);
        const law = nation.laws[id];
        const wait = b.minYearsBetweenChanges - yearsSinceLawChange(snap, nation, id);
        const phase = lawPhase(snap, law, defaultContent);
        const conc = concession[id] || null;
        return (
          <section className="law-doc" key={id} data-testid={`law-${id}`}>
            <h3>{def.label}</h3>
            {phase < 1 && (
              <p className="muted">
                Last change {pct(phase)} phased in ({def.levels[law.from]?.label} to{' '}
                {def.levels[law.level]?.label}).
              </p>
            )}
            <div className="law-levels">
              {def.levels.map((lvl, level) => {
                const current = level === law.level;
                const vote = current
                  ? null
                  : evaluateLaw(
                      nation,
                      id,
                      level,
                      (conc as FactionId | null) ?? null,
                      defaultContent,
                    );
                const cost = lvl.cost + (conc ? b.concessionCost : 0);
                const blocked =
                  wait > 0 ? 'changed too recently' : pc < cost ? 'not enough PC' : '';
                return (
                  <article key={level} className={current ? 'law-level current' : 'law-level'}>
                    <h4>
                      {lvl.label}
                      {current ? ' (in force)' : ''}
                    </h4>
                    <p>{lvl.text}</p>
                    <p className="muted">{effectText(lvl.effects)}</p>
                    {vote && (
                      <>
                        <p className={vote.passes ? 'vote pass' : 'vote fail'}>
                          {vote.passes ? 'Would pass.' : 'Would fail.'} {vote.reason}
                        </p>
                        <p className="muted">
                          {vote.parties
                            .filter((q) => q.position !== 'abstain')
                            .map((q) => `${q.faction}: ${q.position}`)
                            .join(', ') || 'No party has a strong view.'}
                        </p>
                        <button
                          className={vote.passes ? 'primary' : ''}
                          disabled={blocked !== ''}
                          title={blocked}
                          onClick={() =>
                            act({
                              type: 'proposeLaw',
                              nationId: nation.id,
                              category: id,
                              level,
                              ...(conc ? { concession: conc as FactionId } : {}),
                            })
                          }
                          data-testid={`propose-${id}-${level}`}
                        >
                          Propose ({cost} PC)
                        </button>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            <label className="muted">
              Concession to{' '}
              <select
                value={concession[id] ?? ''}
                onChange={(e) =>
                  setConcession({ ...concession, [id]: e.target.value as FactionId | '' })
                }
              >
                <option value="">nobody</option>
                {nation.factions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.id}
                  </option>
                ))}
              </select>
              {parliament === 'vote' ? '' : ' (also lifts a veto)'}
            </label>
          </section>
        );
      })}
    </>
  );
}
