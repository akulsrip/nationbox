import {
  BUILDINGS,
  buildCost,
  buildQuote,
  buildingUpkeep,
  cannotBuild,
  defaultContent,
  productionOf,
  annualDemand,
} from '@nationbox/sim';
import type { BuildingKind, GameState, Nation } from '@nationbox/sim';
import { money, num } from '../format';
import type { PanelProps } from './types';

const LABEL: Record<BuildingKind, string> = {
  farm: 'Farms (food, timber)',
  mine: 'Mines (ore, fuel, uranium, rare metals)',
  factory: 'Factories (goods)',
};

export function ConstructionPanel({ snap, map, nation, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const demand = annualDemand(nation, defaultContent);
  const goods = productionOf(nation, 'goods');
  const max = defaultContent.balance.resources.construction.maxLevel;
  return (
    <>
      <p className="muted">
        Order a level of a building in a province: it is paid from the treasury now, takes some
        months to build (one project per province, a few at once), then costs yearly upkeep (
        {money(buildingUpkeep(gs, nation, defaultContent))} a year now). Farms lift food and timber,
        mines lift finite output, factories lift goods (more in populous provinces). Treasury{' '}
        {money(nation.resources.treasury)}.
      </p>
      {nation.construction.length > 0 && (
        <ul className="plain" data-testid="panel-queue">
          {nation.construction.map((p) => (
            <li key={p.province}>
              {map.provinces[p.province]?.name}: {p.kind} {Math.round((p.progress / p.total) * 100)}
              %{' '}
              <button
                type="button"
                onClick={() =>
                  act({ type: 'cancelBuild', nationId: nation.id, province: p.province })
                }
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
      <p data-testid="goods-line">
        Goods: making {num(goods)} a year, people want {num(demand.goods)}.
      </p>
      <table className="table" data-testid="construction-table">
        <thead>
          <tr>
            <th>Province</th>
            {BUILDINGS.map((k) => (
              <th key={k}>{LABEL[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {nation.provinces.map((id) => {
            const ps = snap.provinceState[id];
            const p = map.provinces[id];
            if (!ps || !p) return null;
            return (
              <tr key={id}>
                <td>{p.name}</td>
                {BUILDINGS.map((k) => {
                  const why = cannotBuild(gs, nation, id, k, defaultContent);
                  return (
                    <td key={k}>
                      {ps.build[k]}/{max}{' '}
                      <button
                        type="button"
                        disabled={why !== null}
                        title={why ?? quoteText(gs, nation, id, k)}
                        onClick={() =>
                          act({ type: 'build', nationId: nation.id, province: id, kind: k })
                        }
                        data-testid={`build-${id}-${k}`}
                      >
                        +
                        {why === null
                          ? ` ${money(buildCost(gs, nation, id, k, defaultContent))}`
                          : ''}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function quoteText(gs: GameState, nation: Nation, id: number, k: BuildingKind): string {
  const q = buildQuote(gs, nation, id, k, defaultContent);
  if (!q) return 'Cannot be built';
  const back = q.payback === null ? 'no payback' : `pays back in ${q.payback.toFixed(1)} years`;
  return `Cost ${money(q.cost)}, ${Math.ceil(q.days)} days, upkeep ${money(q.upkeep)} a year, return ${money(q.gain)} a year, ${back}`;
}
