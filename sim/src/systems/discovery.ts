import type { Rng } from '../core/rng';
import { liveNations } from './annex';
import type { Content } from '../content/types';
import type { GameState } from '../state/types';
import { yearsPerTick } from './economy';
import { techMultiplier } from './research';

const FINITE = ['ore', 'fuel', 'uranium', 'rareMetals'] as const;

/**
 * PLACEHOLDER deposit discovery. Each tick every nation has a small chance of finding a new
 * deposit in one of its provinces: a random finite resource (weighted), sized as a share of
 * the world's initial total of it. The chance rises with extraction techs and with the
 * infrastructure share of the budget. A find adds to the province's reserves and to the yearly
 * flow it can yield (ProvinceState.found), so a province with no deposit can gain one.
 * Uses the world RNG stream, in nation order, so results are deterministic.
 */
export function updateDiscovery(state: GameState, rng: Rng, content: Content): void {
  const d = content.balance.resources.discovery;
  const dt = yearsPerTick(state);
  let totals: Record<(typeof FINITE)[number], number> | undefined;
  for (const nation of liveNations(state)) {
    const spend = Math.min(
      d.maxSpendFactor,
      nation.policy.budget.infrastructure / d.referenceInfrastructure,
    );
    const perYear =
      d.chancePerYear * spend * techMultiplier(nation, 'extractionEfficiency', content);
    const p = Math.min(1, perYear * dt);
    // Always draw the same numbers per nation and tick, whether or not a find happens.
    const roll = rng.next();
    const which = rng.next();
    const where = rng.next();
    const size = rng.next();
    if (roll >= p || nation.provinces.length === 0) continue;
    const weightSum = FINITE.reduce((a, r) => a + d.weights[r], 0);
    let pick = which * weightSum;
    let resource: (typeof FINITE)[number] = FINITE[0];
    for (const r of FINITE) {
      resource = r;
      pick -= d.weights[r];
      if (pick < 0) break;
    }
    if (!totals) {
      totals = { ore: 0, fuel: 0, uranium: 0, rareMetals: 0 };
      for (const p of state.map.provinces) for (const r of FINITE) totals[r] += p.resources[r];
    }
    const id = nation.provinces[Math.floor(where * nation.provinces.length)] as number;
    const ps = state.provinceState[id];
    if (!ps) continue;
    const amount =
      totals[resource] * d.sizeShare[resource] * (1 - d.sizeSpread + 2 * d.sizeSpread * size);
    ps.reserves[resource] += amount;
    ps.found[resource] += amount;
  }
}
