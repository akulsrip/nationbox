import { useState } from 'react';
import {
  TRADED,
  cannotContract,
  cannotUltimatum,
  defaultContent,
  evaluatePact,
  isSanctioned,
  ultimatumAccepted,
} from '@nationbox/sim';
import type { Demand, GameState, TradedResource } from '@nationbox/sim';
import { money } from '../format';
import type { PanelProps } from './types';

const DEMANDS: { id: Demand; label: string }[] = [
  { id: 'tribute', label: 'Tribute' },
  { id: 'province', label: 'Province' },
  { id: 'puppet', label: 'Puppet' },
];

/** Free trade, intel sharing, supply contracts, sanctions, ultimatums and puppets. */
export function AgreementsPanel({ snap, map, nation, view, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const p = defaultContent.balance.pacts;
  const pc = nation.resources.politicalCapital;
  const nameOf = (id: string): string => snap.nations.find((n) => n.id === id)?.name ?? id;
  const [resource, setResource] = useState<TradedResource>('ore');
  const [amount, setAmount] = useState(5);
  const [years, setYears] = useState(5);
  const mine = snap.contracts.filter((c) => c.seller === nation.id || c.buyer === nation.id);
  const puppets = snap.nations.filter((n) => n.overlord === nation.id && !n.defunct);
  return (
    <>
      <p className="muted">
        Free trade ({p.freeTradeCost} political capital) removes tariffs and needs a trade deal.
        Intel sharing ({p.intelSharingCost}) pools what you each know. Sanctions ({p.sanctionCost})
        stop trade and cut the target's trade with your treaty partners. An ultimatum (
        {p.ultimatumCost}) demands something from a weaker neighbour; if it refuses, tension rises.
        You have {pc.toFixed(1)}.
      </p>
      {nation.diplomacy.pactOffers.length > 0 && (
        <>
          <h3>Offers waiting</h3>
          <ul data-testid="pact-offers">
            {nation.diplomacy.pactOffers.map((o) => {
              const b = o.body;
              const text =
                b.kind === 'pact'
                  ? `offers ${b.pact === 'freeTrade' ? 'free trade' : 'intel sharing'}.`
                  : b.kind === 'contract'
                    ? `offers a ${b.years}-year contract: they ${b.sells ? 'sell you' : 'buy from you'} ${b.amount.toFixed(1)} ${b.resource} a year.`
                    : `sends an ultimatum demanding ${b.demand === 'tribute' ? 'tribute' : b.demand === 'province' ? 'a province' : 'that you become their puppet'}. Refusing may mean war.`;
              return (
                <li key={o.uid} data-testid={`pact-offer-${o.uid}`}>
                  {nameOf(o.from)} {text}{' '}
                  <button
                    className="primary"
                    onClick={() =>
                      act({ type: 'answerOffer', nationId: nation.id, uid: o.uid, accept: true })
                    }
                  >
                    Accept
                  </button>{' '}
                  <button
                    onClick={() =>
                      act({ type: 'answerOffer', nationId: nation.id, uid: o.uid, accept: false })
                    }
                  >
                    Decline
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {nation.overlord && <p>You are a puppet of {nameOf(nation.overlord)}.</p>}
      {puppets.length > 0 && (
        <p data-testid="puppets">
          Your puppets:{' '}
          {puppets.map((n) => (
            <span key={n.id}>
              {n.name}{' '}
              <button
                onClick={() => act({ type: 'releasePuppet', nationId: nation.id, target: n.id })}
              >
                Release
              </button>{' '}
              <button
                disabled={pc < (view?.puppets.find((x) => x.id === n.id)?.cost ?? Infinity)}
                title={`Absorb ${n.name} into your nation (${view?.puppets.find((x) => x.id === n.id)?.cost ?? '?'} political capital). Its provinces start with rebels.`}
                onClick={() => act({ type: 'annexPuppet', nationId: nation.id, target: n.id })}
                data-testid={`annex-puppet-${n.id}`}
              >
                Annex ({view?.puppets.find((x) => x.id === n.id)?.cost ?? '?'} PC)
              </button>{' '}
            </span>
          ))}
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>Nation</th>
            <th>Free trade</th>
            <th>Intel sharing</th>
            <th>Sanctions</th>
            <th>Ultimatum</th>
          </tr>
        </thead>
        <tbody>
          {view.neighbours.map((n) => {
            const other = snap.nations.find((x) => x.id === n.id);
            const rel = snap.relations.find(
              (r) => (r.a === n.id && r.b === nation.id) || (r.b === n.id && r.a === nation.id),
            );
            if (!other || !rel) return null;
            const pact = (kind: 'freeTrade' | 'intelSharing') => {
              if (rel.pacts.includes(kind)) {
                return (
                  <button
                    onClick={() =>
                      act({ type: 'cancelPact', nationId: nation.id, target: n.id, pact: kind })
                    }
                  >
                    Cancel
                  </button>
                );
              }
              const ev = evaluatePact(gs, nation.id, n.id, kind, defaultContent);
              return (
                <button
                  disabled={ev.blocked !== null}
                  title={ev.blocked ?? (ev.accepts ? 'They would accept' : 'They may refuse')}
                  onClick={() =>
                    act({ type: 'proposePact', nationId: nation.id, target: n.id, pact: kind })
                  }
                  data-testid={`${kind}-${n.id}`}
                >
                  Propose
                </button>
              );
            };
            const sanctioned = nation.sanctions.includes(n.id);
            return (
              <tr key={n.id} data-testid={`agreement-row-${n.id}`}>
                <td>{other.name}</td>
                <td>{pact('freeTrade')}</td>
                <td>{pact('intelSharing')}</td>
                <td>
                  <button
                    disabled={!sanctioned && pc < p.sanctionCost}
                    onClick={() =>
                      act({
                        type: 'setSanction',
                        nationId: nation.id,
                        target: n.id,
                        on: !sanctioned,
                      })
                    }
                  >
                    {sanctioned
                      ? 'Lift'
                      : isSanctioned(gs, nation.id, n.id)
                        ? 'Sanctioned'
                        : 'Impose'}
                  </button>
                </td>
                <td>
                  {DEMANDS.map((d) => {
                    const why = cannotUltimatum(gs, nation, n.id, d.id, defaultContent);
                    const likely = ultimatumAccepted(nation, other, d.id, defaultContent);
                    return (
                      <button
                        key={d.id}
                        disabled={why !== null}
                        title={
                          why ?? (likely ? 'They would likely give in' : 'They would likely refuse')
                        }
                        onClick={() =>
                          act({
                            type: 'issueUltimatum',
                            nationId: nation.id,
                            target: n.id,
                            demand: d.id,
                          })
                        }
                        data-testid={`ultimatum-${d.id}-${n.id}`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h4>Supply contracts</h4>
      <p className="muted">
        Fixed amount a year at today's world price. Pick the resource, the amount and the length,
        then buy from or sell to a neighbour. Breaking one costs trust. A contract costs{' '}
        {p.contractCost} political capital.
      </p>
      <p>
        <select value={resource} onChange={(e) => setResource(e.target.value as TradedResource)}>
          {TRADED.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>{' '}
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          style={{ width: 60 }}
        />{' '}
        per year for{' '}
        <input
          type="number"
          min={p.contractMinYears}
          max={p.contractMaxYears}
          value={years}
          onChange={(e) => setYears(Number(e.target.value))}
          style={{ width: 50 }}
        />{' '}
        years
      </p>
      {view.neighbours.map((n) => {
        const terms = (sells: boolean) => ({ resource, amount, years, sells });
        const buyWhy = cannotContract(gs, nation, n.id, terms(false), defaultContent);
        const sellWhy = cannotContract(gs, nation, n.id, terms(true), defaultContent);
        return (
          <p key={n.id}>
            {nameOf(n.id)}{' '}
            <button
              disabled={buyWhy !== null}
              title={buyWhy ?? undefined}
              onClick={() =>
                act({
                  type: 'proposeContract',
                  nationId: nation.id,
                  target: n.id,
                  ...terms(false),
                })
              }
            >
              Buy
            </button>{' '}
            <button
              disabled={sellWhy !== null}
              title={sellWhy ?? undefined}
              onClick={() =>
                act({
                  type: 'proposeContract',
                  nationId: nation.id,
                  target: n.id,
                  ...terms(true),
                })
              }
            >
              Sell
            </button>
          </p>
        );
      })}
      <div data-testid="contracts">
        {mine.map((c) => (
          <p key={c.id}>
            {c.seller === nation.id
              ? `Selling to ${nameOf(c.buyer)}`
              : `Buying from ${nameOf(c.seller)}`}
            : {c.amount.toFixed(1)} {c.resource} a year at {money(c.price)}
            {c.missedYears > 0 ? ` (behind by ${c.missedYears.toFixed(2)} y)` : ''}{' '}
            <button onClick={() => act({ type: 'cancelContract', nationId: nation.id, id: c.id })}>
              Cancel
            </button>
          </p>
        ))}
      </div>
    </>
  );
}
