import {
  BUILDINGS,
  buildCost,
  buildingUpkeep,
  cannotBuild,
  defaultContent,
  productionOf,
  annualDemand,
} from '@nationbox/sim';
import type { BuildingKind, GameState } from '@nationbox/sim';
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
        Buy a level of a building in a province: it is paid from the treasury at once and costs
        yearly upkeep ({money(buildingUpkeep(gs, nation, defaultContent))} a year now). Farms lift
        food and timber, mines lift finite output, factories lift goods (more in populous
        provinces). Treasury {money(nation.resources.treasury)}.
      </p>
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
                        title={why ?? `Cost ${money(buildCost(gs, nation, id, k, defaultContent))}`}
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
