import { clamp01 } from '../core/math';
import { liveNations } from './annex';
import type { Rng } from '../core/rng';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { claimPressure, dealMaxTension } from './cultures';
import { proximity } from './market';

function militaryRatio(nation: Nation): number {
  const { civilian, military } = nation.resources.industry;
  return military / Math.max(1e-9, civilian + military);
}

/**
 * PLACEHOLDER nation-to-nation interactions (no map, no war, no real diplomacy):
 *  - rivalry tension per pair: mean-reverting random walk, pushed up by armament and aggressive leaders;
 *  - an embargo adds tension; a trade deal eases it and breaks if tension gets too high.
 * (Trade itself is in systems/market.ts.) Uses the world RNG in pair order, so results are deterministic.
 */
export function updateInteractions(state: GameState, rng: Rng, content: Content): void {
  const x = content.balance.interactions;
  const dt = yearsPerTick(state);
  const byId = new Map(liveNations(state).map((n) => [n.id, n]));

  for (const nation of liveNations(state)) nation.lastTick.maxTension = 0;

  for (const rel of state.relations) {
    const a = byId.get(rel.a);
    const b = byId.get(rel.b);
    if (!a || !b) throw new Error(`Relation references unknown nation ${rel.a}/${rel.b}`);

    const noise = (rng.next() - 0.5) * 2 * x.tensionNoise * Math.sqrt(dt);
    const b0 = content.balance.backstory;
    const mean = x.tensionMean + b0.tensionMeanPerGrudge * (rel.grudge.a + rel.grudge.b);
    const reversion = x.tensionReversion * (mean - rel.tension) * dt;
    // Distant sea-route pairs feel less rivalry from arms and aggressive leaders.
    const near =
      rel.border > 0 || rel.seaLinks > 0
        ? 1
        : proximity(rel.distance, content.balance.market.farDistance);
    const arms = x.tensionPerMilitaryRatio * (militaryRatio(a) + militaryRatio(b)) * near * dt;
    const aggression =
      x.tensionPerAggression * (a.traits.aggressive + b.traits.aggressive - 1) * near * dt;
    const embargo = rel.embargo !== null ? x.embargoTensionPerYear * dt : 0;
    const claims = content.balance.cultures.claimTensionPerYear * claimPressure(state, a, b) * dt;
    const relief = rel.deal ? -x.dealTensionReliefPerYear * dt : 0;
    rel.tension = clamp01(
      rel.tension + noise + reversion + arms + aggression + embargo + relief + claims,
    );
    rel.grudge.a *= 1 - b0.grudgeFadePerYear * dt;
    rel.grudge.b *= 1 - b0.grudgeFadePerYear * dt;
    const limitShift =
      dealMaxTension(a, b, content, rel.grudge) - content.balance.market.dealMaxTension;
    if (rel.deal && rel.tension > x.dealBreakTension + limitShift) rel.deal = false;

    a.lastTick.maxTension = Math.max(a.lastTick.maxTension, rel.tension);
    b.lastTick.maxTension = Math.max(b.lastTick.maxTension, rel.tension);
  }
}
