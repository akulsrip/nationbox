import { clamp01 } from '../core/math';
import type { Rng } from '../core/rng';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';

function militaryRatio(nation: Nation): number {
  const { civilian, military } = nation.resources.industry;
  return military / Math.max(1e-9, civilian + military);
}

/**
 * PLACEHOLDER nation-to-nation interactions (no map, no war, no real diplomacy):
 *  - rivalry tension per pair: mean-reverting random walk, pushed up by armament and aggressive leaders;
 *  - trade: a flat flow between every pair that shrinks with tension and enriches both sides.
 * Uses the world RNG in pair order, so results are deterministic.
 */
export function updateInteractions(state: GameState, rng: Rng, content: Content): void {
  const x = content.balance.interactions;
  const dt = yearsPerTick(state);
  const byId = new Map(state.nations.map((n) => [n.id, n]));

  for (const nation of state.nations) nation.lastTick.maxTension = 0;

  for (const rel of state.relations) {
    const a = byId.get(rel.a);
    const b = byId.get(rel.b);
    if (!a || !b) throw new Error(`Relation references unknown nation ${rel.a}/${rel.b}`);

    const noise = (rng.next() - 0.5) * 2 * x.tensionNoise * Math.sqrt(dt);
    const reversion = x.tensionReversion * (x.tensionMean - rel.tension) * dt;
    const arms = x.tensionPerMilitaryRatio * (militaryRatio(a) + militaryRatio(b)) * dt;
    const aggression =
      x.tensionPerAggression * (a.traits.aggressive + b.traits.aggressive - 1) * dt;
    rel.tension = clamp01(rel.tension + noise + reversion + arms + aggression);

    const volume =
      x.tradeIntensity * Math.min(a.lastTick.revenue, b.lastTick.revenue) * (1 - rel.tension) * dt;
    rel.trade = volume;
    a.resources.treasury += volume * x.tradeGain;
    b.resources.treasury += volume * x.tradeGain;

    a.lastTick.maxTension = Math.max(a.lastTick.maxTension, rel.tension);
    b.lastTick.maxTension = Math.max(b.lastTick.maxTension, rel.tension);
  }
}
