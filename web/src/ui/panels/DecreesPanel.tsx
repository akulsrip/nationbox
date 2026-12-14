import {
  cannotIssue,
  decreeCooldownLeft,
  decreeCost,
  decreeMoney,
  defaultContent,
  yearsPerTick,
} from '@nationbox/sim';
import type { DecreeDef, EventEffects, GameState } from '@nationbox/sim';
import { money, pct } from '../format';
import type { PanelProps } from './types';

function signed(v: number, digits = 0): string {
  const n = Math.round(Math.abs(v) * 100 * 10 ** digits) / 10 ** digits;
  return `${v >= 0 ? '+' : '-'}${n}%`;
}

/** The effects of a decree as short phrases. */
function describe(e: EventEffects): string[] {
  const out: string[] = [];
  if (e.stability) out.push(`stability ${signed(e.stability)}`);
  if (e.warSupport) out.push(`war support ${signed(e.warSupport)}`);
  if (e.mandate) out.push(`mandate ${signed(e.mandate)}`);
  if (e.treasuryYears) out.push(`treasury ${signed(e.treasuryYears)} of a year's revenue`);
  if (e.civilianIndustry) out.push(`civilian industry ${signed(e.civilianIndustry)}`);
  for (const [k, v] of Object.entries(e.approval ?? {})) {
    out.push(`${k === 'all' ? 'everyone' : k} approval ${signed(v ?? 0)}`);
  }
  if (e.modifier) {
    const m = e.modifier;
    out.push(
      `for ${m.years} years${m.stability ? `: stability ${signed(m.stability)}` : ''}${
        m.output ? `, output ${signed(m.output)}` : ''
      }`,
    );
  }
  if (e.schedule?.length) out.push('may backfire later');
  return out;
}

export function DecreesPanel({ snap, map, nation, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const dt = yearsPerTick(gs);
  const campaigns = nation.events.modifiers;
  return (
    <>
      <p className="muted">
        Spend political capital on the nation itself. Each decree has a cooldown. Political capital:{' '}
        {nation.resources.politicalCapital.toFixed(1)}.
      </p>
      {campaigns.length > 0 && (
        <p data-testid="campaigns">
          Running:{' '}
          {campaigns
            .map((m) => `${m.label} (${((m.until - snap.tick) * dt).toFixed(1)} y)`)
            .join(', ')}
        </p>
      )}
      {defaultContent.decrees.decrees.map((d: DecreeDef) => {
        const why = cannotIssue(gs, nation, d.id, defaultContent);
        const left = decreeCooldownLeft(gs, nation, d);
        return (
          <div className="card" key={d.id} data-testid={`decree-${d.id}`}>
            <h4>{d.name}</h4>
            <p>{d.text}</p>
            <p className="muted">{describe(d.effects).join('; ')}</p>
            <p className="muted">
              Cost: {decreeCost(nation, d)} political capital
              {d.money || d.effects.treasuryYears
                ? `, ${money(decreeMoney(nation, d))} up front`
                : ''}
              . Cooldown {d.cooldownYears} years
              {left > 0 ? ` (${(left * dt).toFixed(1)} left)` : ''}.
              {d.governments ? ` Only for: ${d.governments.join(', ')}.` : ''}
            </p>
            <button
              disabled={why !== null}
              title={why ?? undefined}
              onClick={() => act({ type: 'issueDecree', nationId: nation.id, decree: d.id })}
              data-testid={`issue-${d.id}`}
            >
              Issue
            </button>
            {why && <span className="muted"> {why}</span>}
          </div>
        );
      })}
      <p className="muted">Mandate: {pct(nation.parliament.mandate)}</p>
    </>
  );
}
