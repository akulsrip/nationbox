import { useState } from 'react';
import {
  REVOLUTION_STAGE_LABEL,
  cannotCounterRevolution,
  cannotDeclareEmergency,
  cannotSelfCoup,
  defaultContent,
  emergencyCost,
  emergencyReason,
  revolutionChancePerYear,
  revolutionCost,
  revolutionRiskTerms,
  selfCoupChance,
  selfCoupTerms,
  yearsPerTick,
} from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

const REGIME_NAME = {
  oneParty: 'One-party state',
  personal: 'Personal rule',
  junta: 'Military junta',
};

/** Emergency powers, the self-coup, the regime's shape and the revolution movement. */
export function RegimeCard({ snap, nation, act }: Pick<PanelProps, 'snap' | 'nation' | 'act'>) {
  const [confirm, setConfirm] = useState(false);
  const c = defaultContent;
  const free = nation.government === 'democracy' || nation.government === 'monarchy';
  const emergency = nation.emergency;
  const why = cannotDeclareEmergency(snap, nation, c);
  const cost = emergencyCost(nation, c);
  const crisis = emergencyReason(snap, nation, c);
  const left = emergency ? ((emergency.until - snap.tick) * yearsPerTick(snap)).toFixed(1) : null;
  const sc = cannotSelfCoup(nation, c);
  const chance = selfCoupChance(nation, c);
  const dt = yearsPerTick(snap);
  const regimeFree = (snap.tick - nation.regimeSince) * dt <= 1;
  const rev = nation.revolution;
  return (
    <section className="law-doc" data-testid="regime-card">
      <h3>Emergency powers and the regime</h3>
      {free && (
        <>
          <p>
            {emergency
              ? `Emergency powers are in force for ${left} more years. The constitution can be changed without a vote.`
              : crisis
                ? `A crisis (${crisis}) lets you declare emergency powers: rule by decree for a year, constitution changes without a vote. It angers the ideological bloc and a democracy may impeach you.`
                : 'Emergency powers need a crisis: a war, unrest, a rebellion or a coup plot.'}
          </p>
          <div className="row">
            <button
              disabled={why !== null || nation.resources.politicalCapital < cost}
              title={why ?? ''}
              onClick={() => act({ type: 'declareEmergency', nationId: nation.id })}
              data-testid="declare-emergency"
            >
              {emergency ? 'Extend' : 'Declare emergency powers'} ({cost} PC)
            </button>
            {emergency && (
              <button onClick={() => act({ type: 'endEmergency', nationId: nation.id })}>
                Give them up
              </button>
            )}
          </div>
          <h4>Seize absolute power</h4>
          <p
            className="muted"
            title={selfCoupTerms(nation, c)
              .map((t) => `${t.label}: ${pct(t.value)}`)
              .join('\n')}
          >
            Chance of success {pct(chance)}.{' '}
            {sc ??
              'Failure means impeachment in a democracy and a plot by the officers in a monarchy.'}
          </p>
          {!confirm ? (
            <button disabled={sc !== null} onClick={() => setConfirm(true)} data-testid="self-coup">
              Seize power ({c.balance.powers.selfCoupCost} PC)
            </button>
          ) : (
            <div className="row">
              <button
                className="primary"
                onClick={() => {
                  act({ type: 'selfCoup', nationId: nation.id, regime: 'personal' });
                  setConfirm(false);
                }}
                data-testid="self-coup-personal"
              >
                Confirm: personal rule
              </button>
              <button
                className="primary"
                onClick={() => {
                  act({ type: 'selfCoup', nationId: nation.id, regime: 'oneParty' });
                  setConfirm(false);
                }}
              >
                Confirm: one-party state
              </button>
              <button onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          )}
        </>
      )}
      {nation.government === 'authoritarian' && nation.regime && (
        <>
          <p>
            <strong>{REGIME_NAME[nation.regime]}.</strong>{' '}
            {nation.regime === 'junta'
              ? 'The officers rule: plenty of capital, but other officers watch for their chance.'
              : nation.regime === 'oneParty'
                ? 'A ruling party holds the state: steady and hard to topple.'
                : 'Power rests on one person: capital flows, but the succession is a gamble.'}
          </p>
          <div className="row">
            {(['personal', 'oneParty'] as const)
              .filter((r) => r !== nation.regime)
              .map((r) => (
                <button
                  key={r}
                  onClick={() => act({ type: 'setRegime', nationId: nation.id, regime: r })}
                  disabled={
                    !regimeFree &&
                    nation.resources.politicalCapital < c.balance.authoritarianism.setRegimeCost
                  }
                >
                  {r === 'oneParty' ? 'Found a ruling party' : 'Take personal control'} (
                  {regimeFree ? 'free this year' : `${c.balance.authoritarianism.setRegimeCost} PC`}
                  )
                </button>
              ))}
          </div>
          <h4>Revolution risk</h4>
          <p
            className="muted"
            title={revolutionRiskTerms(snap, nation, c)
              .map((t) => `${t.label}: ${(t.value * 100).toFixed(1)}%`)
              .join('\n')}
            data-testid="revolution-risk"
          >
            {REVOLUTION_STAGE_LABEL[rev.stage]}. Chance a movement starts this year:{' '}
            {pct(revolutionChancePerYear(snap, nation, c))} (hover for the causes).
          </p>
          <div className="row">
            {(['reform', 'crackdown', 'concede'] as const).map((m) => {
              const blocked = cannotCounterRevolution(nation, m, c);
              const price = revolutionCost(m, c);
              return (
                <button
                  key={m}
                  disabled={blocked !== null || nation.resources.politicalCapital < price}
                  title={blocked ?? ''}
                  onClick={() =>
                    act({ type: 'counterRevolution', nationId: nation.id, measure: m })
                  }
                >
                  {m === 'concede'
                    ? 'Concede: free elections'
                    : m === 'crackdown'
                      ? 'Crack down'
                      : 'Reform'}{' '}
                  ({price} PC)
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
