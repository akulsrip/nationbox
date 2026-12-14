import { defaultContent, titleFor, yearsPerTick } from '@nationbox/sim';
import type { FactionId } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

export const FACTION_COLOURS: Record<FactionId, string> = {
  military: '#b9694f',
  business: '#d9a940',
  workers: '#d9574a',
  ideological: '#8a74c9',
  regional: '#55a577',
};

const RULES = {
  vote: 'Laws need a majority of seats. The parties vote by how each faction likes the change.',
  veto: 'A rubber-stamp parliament. Laws pass unless a powerful, unhappy military or business elite blocks them, or you buy them off.',
  advisory:
    'An advisory body. A law goes through unless one of the two strongest factions objects.',
} as const;

export function ParliamentPanel({ snap, nation }: PanelProps) {
  const p = nation.parliament;
  const gov = defaultContent.governments[nation.government];
  const name = titleFor(nation, 'parliament', defaultContent);
  const dt = yearsPerTick(snap);
  const left = p.nextElection === null ? null : Math.max(0, (p.nextElection - snap.tick) * dt);
  const parties = [...nation.factions].sort((a, b) => (p.seats[b.id] ?? 0) - (p.seats[a.id] ?? 0));
  return (
    <>
      <p className="muted">
        {RULES[gov.parliament]} The {name.toLowerCase()} has one party per faction.
      </p>
      <div className="seatbar" data-testid="seatbar" aria-label="Seats">
        {parties.map((f) => (
          <div
            key={f.id}
            style={{ width: `${(p.seats[f.id] ?? 0) * 100}%`, background: FACTION_COLOURS[f.id] }}
            title={`${f.id}: ${pct(p.seats[f.id] ?? 0)} of seats`}
          />
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>Party</th>
            <th>Seats</th>
            <th>Power</th>
            <th>Approval of you</th>
            <th>Mood</th>
          </tr>
        </thead>
        <tbody>
          {parties.map((f) => (
            <tr key={f.id} data-testid={`party-${f.id}`}>
              <td>
                <span className="swatch" style={{ background: FACTION_COLOURS[f.id] }} /> {f.id}
              </td>
              <td>{pct(p.seats[f.id] ?? 0)}</td>
              <td>{pct(f.power)}</td>
              <td>{pct(f.approval)}</td>
              <td>{f.approval >= 0.6 ? 'supportive' : f.approval >= 0.4 ? 'wary' : 'hostile'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <strong>Mandate:</strong> {pct(p.mandate)}
        {gov.politicalCapitalPerYear.perMandate > 0
          ? ` (adds up to ${gov.politicalCapitalPerYear.perMandate} political capital a year).`
          : '.'}{' '}
        <strong>Next election:</strong>{' '}
        {left === null ? 'none (no elections here)' : `in ${left.toFixed(1)} years`}.
      </p>
    </>
  );
}
