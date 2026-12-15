import { useState } from 'react';
import {
  LAW_CATEGORY_IDS,
  defaultContent,
  evaluateLaw,
  lawCategory,
  lawPhase,
  authoritarianism,
  authoritarianismTerms,
  yearsSinceLawChange,
} from '@nationbox/sim';
import type { FactionId, LawCategoryId, LawEffectsDef } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';
import { RegimeCard } from './RegimeCard';

const EFFECT_LABELS: Record<keyof LawEffectsDef, string> = {
  output: 'output',
  revenue: 'tax revenue',
  manpower: 'manpower',
  welfare: 'welfare effect',
  research: 'research speed',
  stability: 'stability',
  unrestSuppression: 'hidden unrest',
  politicalCapital: 'political capital a year',
  coupRisk: 'coup risk',
};

function effectText(e: LawEffectsDef): string {
  const parts = (Object.keys(e) as (keyof LawEffectsDef)[]).map((k) => {
    const v = e[k] ?? 0;
    if (k === 'politicalCapital') return `${v > 0 ? '+' : ''}${v} ${EFFECT_LABELS[k]}`;
    return `${v > 0 ? '+' : ''}${Math.round(v * 100)}% ${EFFECT_LABELS[k]}`;
  });
  return parts.length > 0 ? parts.join(', ') : 'no direct effect';
}

const CONSTITUTION = new Set<LawCategoryId>(['elections', 'executive', 'courts', 'security']);

export function LawsPanel({ snap, nation, act }: PanelProps) {
  const b = defaultContent.balance.laws;
  const pc = nation.resources.politicalCapital;
  const [concession, setConcession] = useState<Partial<Record<LawCategoryId, FactionId | ''>>>({});
  const parliament = defaultContent.governments[nation.government].parliament;
  const meter = authoritarianism(nation, defaultContent);
  const terms = authoritarianismTerms(nation, defaultContent);
  const meterTitle = `Elections, executive power, courts, security services, civil rights and press freedom add up to ${Math.round(meter)} of 100. Nations with very different meters like each other less, and the more closed a state is, the more dissent it hides.`;
  return (
    <>
      <p className="muted">
        Reforms hurt before they help: stability dips at once and the benefits phase in over{' '}
        {b.phaseInYears} years. A law can change once a year. A failed vote still costs{' '}
        {Math.round(b.failedCostShare * 100)}% of the political capital. A concession (+
        {b.concessionCost} PC) buys one faction&apos;s vote and pleases it. You have {pc.toFixed(1)}{' '}
        political capital.
      </p>
      {LAW_CATEGORY_IDS.filter((id) => !CONSTITUTION.has(id)).map(renderLaw)}
      <h2 className="law-group">Constitution</h2>
      <p className="muted">
        The constitution decides who can change the rules. A democracy needs{' '}
        {pct(b.constitutionMajority)} of the votes cast to change it. Suspending elections in a
        democracy ends it; free elections in an authoritarian state end that.
      </p>
      <div className="meter" data-testid="authoritarianism" title={meterTitle}>
        <strong>Authoritarianism {Math.round(meter)} / 100</strong>
        <progress value={meter} max={100} />
        <span className="muted">
          {terms.map((t) => `${t.label} ${Math.round(t.value)}`).join(' · ')}
        </span>
      </div>
      {LAW_CATEGORY_IDS.filter((id) => CONSTITUTION.has(id)).map(renderLaw)}
      <RegimeCard snap={snap} nation={nation} act={act} />
    </>
  );

  function renderLaw(id: LawCategoryId) {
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
              : evaluateLaw(nation, id, level, (conc as FactionId | null) ?? null, defaultContent);
            const cost = lvl.cost + (conc ? b.concessionCost : 0);
            const blocked = wait > 0 ? 'changed too recently' : pc < cost ? 'not enough PC' : '';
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
  }
}
