import { CLASSES, provinceLiving } from '@nationbox/sim';
import type { ClassId, GameState } from '@nationbox/sim';
import type { PanelProps } from './types';

const LABEL: Record<ClassId, string> = {
  workers: 'Workers',
  farmers: 'Farmers',
  middle: 'Middle class',
  elite: 'Elite',
};

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** Social classes (share, living standard, opinion of the government) and how the regions live. */
export function PopulationPanel({ snap, map, nation }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const regions = nation.provinces
    .map((id) => ({
      id,
      name: map.provinces[id]?.name ?? String(id),
      living: provinceLiving(gs, nation, id),
    }))
    .sort((a, b) => a.living - b.living);
  return (
    <>
      <p className="muted">
        Class shares follow industrialisation. Living standard comes from food, goods, welfare,
        taxes and stability; opinion follows it slowly and feeds the matching faction (workers,
        business, ideological bloc, regional groups). Poverty in a minority province feeds
        separatism.
      </p>
      <table className="table" data-testid="class-table">
        <thead>
          <tr>
            <th>Class</th>
            <th>Share</th>
            <th>Living standard</th>
            <th>Opinion of the government</th>
          </tr>
        </thead>
        <tbody>
          {CLASSES.map((id) => {
            const c = nation.pop.classes[id];
            return (
              <tr key={id}>
                <td>{LABEL[id]}</td>
                <td>{pct(c.share)}</td>
                <td>{pct(c.living)}</td>
                <td>{pct(c.opinion)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Regions (poorest first)</h3>
      <table className="table" data-testid="region-table">
        <tbody>
          {regions.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{pct(r.living)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
