import {
  defaultContent,
  oppositionOf,
  oppositionWinChanceFor,
  realScandal,
  ticksPerYear,
  yearsPerTick,
} from '@nationbox/sim';
import type { FactionId, LawCategoryId } from '@nationbox/sim';
import { pct } from '../format';
import { Tip } from '../Tip';
import type { PanelProps } from './types';

const b = defaultContent.balance.opposition;

/** Opposition play: the player was voted out and works to win the next election. */
export function OppositionPanel({ snap, nation, act }: PanelProps) {
  const o = oppositionOf(snap, nation.id);
  if (!o) return <p className="muted">You are not in opposition.</p>;
  const id = nation.id;
  const dt = yearsPerTick(snap);
  const tpy = ticksPerYear(snap);
  const mandate = nation.parliament.mandate;
  const win = oppositionWinChanceFor(o.support, mandate, o.deals.length, defaultContent);
  const left =
    nation.parliament.nextElection === null
      ? null
      : Math.max(0, (nation.parliament.nextElection - snap.tick) * dt);
  const real = realScandal(nation, defaultContent);
  const recent = (Object.keys(nation.laws) as LawCategoryId[]).filter((c) => {
    const l = nation.laws[c];
    return l.since > 0 && (snap.tick - l.since) / tpy <= b.opposeWindowYears;
  });
  const factions = [...nation.factions].sort((x, y) => y.power - x.power);
  const can = (cost: number): boolean => o.politicalCapital >= cost;
  return (
    <div data-testid="opposition-panel">
      <p className="muted">
        You lost office in {nation.name}. Its government is now run by the AI under{' '}
        {nation.leader.name}. Win the next election to take your place back.
      </p>
      {nation.government !== 'democracy' && (
        <p className="vote fail" data-testid="underground">
          {nation.name} is no longer a democracy, so there are no elections to win. You are
          underground and your support wears away. Only a revolution could bring you back.
        </p>
      )}
      <div className="grid2">
        <div>
          <dl>
            <dt>Your support</dt>
            <dd data-testid="opp-support">{pct(o.support)}</dd>
            <dt>Government mandate</dt>
            <dd>{pct(mandate)}</dd>
            <dt>Chance to win the next election</dt>
            <dd>
              <Tip
                lines={[
                  ['Base', pct(b.baseChance)],
                  [
                    'Support above what the government lacks',
                    `${(b.winSlope * (o.support - (1 - mandate)) * 100).toFixed(0)} pts`,
                  ],
                  [
                    'Incumbency edge',
                    `-${(b.incumbentEdge * Math.max(0, mandate - 0.5) * 100).toFixed(0)} pts`,
                  ],
                  ['Deals', `+${(b.dealBonus * o.deals.length * 100).toFixed(0)} pts`],
                ]}
              >
                <span className="stat-hover" data-testid="opp-win">
                  {pct(win)}
                </span>
              </Tip>
            </dd>
            <dt>Next election in</dt>
            <dd>{left === null ? 'none (not a democracy)' : `${left.toFixed(1)} years`}</dd>
            <dt>Political capital</dt>
            <dd data-testid="opp-capital">{o.politicalCapital.toFixed(1)}</dd>
            <dt>Elections lost</dt>
            <dd>{o.lost}</dd>
          </dl>
          <p className="muted">
            Support drifts toward how much people disapprove of the government. Capital regrows{' '}
            {b.capitalPerYear} a year (cap {b.capitalCap}).
          </p>
        </div>
        <div>
          <h3>Actions</h3>
          <p>
            <button
              disabled={!can(b.campaignCost)}
              onClick={() => act({ type: 'campaign', nationId: id })}
              data-testid="opp-campaign"
            >
              Campaign ({b.campaignCost} PC)
            </button>{' '}
            <span className="muted">Raises your support.</span>
          </p>
          <p>
            <button
              disabled={!can(real ? b.exposeCostReal : b.exposeCostFalse)}
              onClick={() => act({ type: 'exposeScandal', nationId: id })}
              data-testid="opp-expose"
            >
              Expose a scandal ({real ? b.exposeCostReal : b.exposeCostFalse} PC)
            </button>{' '}
            <span className="muted">
              {real
                ? 'There is a real scandal in the government right now.'
                : 'Nothing real to expose: a false accusation may backfire.'}
            </span>
          </p>
          <p>
            <button
              disabled={!can(b.confidenceCost) || nation.government !== 'democracy'}
              onClick={() => act({ type: 'callConfidenceVote', nationId: id })}
              data-testid="opp-confidence"
            >
              Call a no-confidence vote ({b.confidenceCost} PC)
            </button>{' '}
            <span className="muted">
              Forces an early election if it succeeds; a failed vote costs support.
            </span>
          </p>
        </div>
      </div>
      <h3>Oppose a recent law</h3>
      {recent.length === 0 && <p className="muted">The government has not changed a law lately.</p>}
      {recent.map((c) => {
        const done = (o.opposed[c] ?? -1) >= nation.laws[c].since;
        return (
          <p key={c}>
            <button
              disabled={done || !can(b.opposeCost)}
              onClick={() => act({ type: 'opposeLaw', nationId: id, category: c })}
              data-testid={`opp-oppose-${c}`}
            >
              Oppose the {c} change ({b.opposeCost} PC)
            </button>{' '}
            {done && <span className="muted">Already opposed.</span>}
          </p>
        );
      })}
      <h3>Coalition deals for the next election</h3>
      <table>
        <thead>
          <tr>
            <th>Faction</th>
            <th>Seats</th>
            <th>Approval of the government</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {factions.map((f) => {
            const struck = o.deals.includes(f.id);
            return (
              <tr key={f.id}>
                <td>{f.id}</td>
                <td>{pct(nation.parliament.seats[f.id] ?? 0)}</td>
                <td>{pct(f.approval)}</td>
                <td>
                  <button
                    disabled={struck || o.deals.length >= b.maxDeals || !can(b.dealCost)}
                    onClick={() =>
                      act({ type: 'strikeDeal', nationId: id, faction: f.id as FactionId })
                    }
                    data-testid={`opp-deal-${f.id}`}
                  >
                    {struck ? 'Deal struck' : `Strike a deal (${b.dealCost} PC)`}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted">
        Each deal adds {(b.dealBonus * 100).toFixed(0)} points to your election chance (up to{' '}
        {b.maxDeals}); deals are used up at the next election.
      </p>
    </div>
  );
}
