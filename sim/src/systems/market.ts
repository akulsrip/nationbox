import { clamp } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation, NationTickStats, TradedResource } from '../state/types';
import { TRADED } from '../state/types';
import { annualDemand } from './resources';
import { atWar } from './war';
import { yearsPerTick } from './economy';

export const emptyTrade = (): NationTickStats['trade'] => ({
  imports: { food: 0, timber: 0, ore: 0, fuel: 0 },
  exports: { food: 0, timber: 0, ore: 0, fuel: 0 },
  dependence: { food: 0, timber: 0, ore: 0, fuel: 0 },
  balance: 0,
});

/** 1 for close pairs, falling to 0 at `far` map widths (or more). Touching nations are always 1. */
export function proximity(distance: number, far: number): number {
  return clamp(1 - distance / far, 0, 1);
}

export function shippingRate(
  rel: { border: number; distance: number },
  m: Content['balance']['market'],
): number {
  if (rel.border > 0) return m.landShipping;
  return Math.min(m.seaMaxShipping, m.seaBaseShipping + m.seaShippingPerWidth * rel.distance);
}

export const initialMarket = (content: Content): GameState['market'] => ({
  price: { ...content.balance.market.basePrice },
});

/**
 * PLACEHOLDER international market (Milestone 3b), run between production and consumption.
 *
 * Per traded resource: every nation wants to refill a buffer of bufferYears of demand and offers
 * what it holds above sellAboveBuffers buffers, each at tradeSpeedPerYear of the gap per year and
 * scaled by price (dear goods are offered more, bought less). Relations are then walked in fixed
 * order and buyers are matched to sellers, limited by embargoes, deals, tension, shipping cost
 * and the buyer's treasury. Unmet buying versus unsold supply moves the world price, which also
 * drifts back to its base. Neighbours and coastal nations (by sea, at a shipping cost and trade share that depend on distance) trade; inland nations only by land.
 * Uranium and rare metals are not traded: nothing consumes them yet.
 */
export function updateMarket(state: GameState, content: Content): void {
  const m = content.balance.market;
  const dt = yearsPerTick(state);
  const speed = Math.min(1, m.tradeSpeedPerYear * dt);
  const index = new Map(state.nations.map((n, i) => [n.id, i]));
  const n = state.nations.length;

  for (const nation of state.nations) {
    nation.lastTick.trade = {
      imports: { food: 0, timber: 0, ore: 0, fuel: 0 },
      exports: { food: 0, timber: 0, ore: 0, fuel: 0 },
      dependence: nation.lastTick.trade.dependence,
      balance: 0,
    };
  }
  for (const rel of state.relations) rel.trade = 0;
  const demand = state.nations.map((nation) => annualDemand(nation, content));
  const spendLeft = state.nations.map((nation) => nation.resources.treasury);
  const importedNow = state.nations.map(() => ({ food: 0, timber: 0, ore: 0, fuel: 0 }));
  const moneyNet = state.nations.map(() => 0);

  for (const r of TRADED) {
    const base = m.basePrice[r];
    const price = state.market.price[r];
    const priceRatio = price / base;
    const want: number[] = [];
    const offer: number[] = [];
    state.nations.forEach((nation, i) => {
      const target = (demand[i] as Record<TradedResource, number>)[r] * m.bufferYears;
      const stock = nation.stockpile[r];
      want.push(Math.max(0, target - stock) * speed * clamp(1 / priceRatio, 0.25, 2));
      offer.push(
        Math.max(0, stock - target * m.sellAboveBuffers) * speed * clamp(priceRatio, 0.25, 2),
      );
    });

    for (const rel of state.relations) {
      if (rel.embargo !== null || atWar(state, rel.a, rel.b)) continue;
      const ai = index.get(rel.a);
      const bi = index.get(rel.b);
      if (ai === undefined || bi === undefined) continue;
      const reach =
        rel.border > 0 || rel.seaLinks > 0
          ? 1
          : Math.max(m.minSeaShare, proximity(rel.distance, m.farDistance));
      const share = clamp(
        (rel.deal ? 1 : m.noDealShare) * (1 - rel.tension * m.tensionPenalty) * reach,
        0,
        1,
      );
      const shipping = shippingRate(rel, m);
      const pairs: [number, number][] = [
        [ai, bi],
        [bi, ai],
      ];
      for (const [s, b] of pairs) {
        let qty = Math.min(offer[s] as number, want[b] as number) * share;
        const unitCost = price * (1 + shipping);
        qty = Math.min(qty, (spendLeft[b] as number) / unitCost);
        if (!(qty > 0)) continue;
        const seller = state.nations[s] as Nation;
        const buyer = state.nations[b] as Nation;
        seller.stockpile[r] -= qty;
        buyer.stockpile[r] += qty;
        seller.resources.treasury += qty * price;
        buyer.resources.treasury -= qty * unitCost;
        spendLeft[b] = (spendLeft[b] as number) - qty * unitCost;
        offer[s] = (offer[s] as number) - qty;
        want[b] = (want[b] as number) - qty;
        rel.trade += qty * price;
        seller.lastTick.trade.exports[r] += qty / dt;
        buyer.lastTick.trade.imports[r] += qty / dt;
        (importedNow[b] as Record<TradedResource, number>)[r] += qty;
        moneyNet[s] = (moneyNet[s] as number) + qty * price;
        moneyNet[b] = (moneyNet[b] as number) - qty * unitCost;
      }
    }

    // Unmet buying pushes the price up, unsold supply pushes it down.
    let unmet = 0;
    let unsold = 0;
    for (let i = 0; i < n; i++) {
      unmet += want[i] as number;
      unsold += offer[i] as number;
    }
    const pressure = unmet + unsold > 1e-9 ? (unmet - unsold) / (unmet + unsold) : 0;
    const moved = price * (1 + m.priceSpeedPerYear * dt * pressure);
    const pulled = moved + (base - moved) * Math.min(1, m.priceReversionPerYear * dt);
    state.market.price[r] = clamp(pulled, base * m.minPriceFactor, base * m.maxPriceFactor);
  }

  const smooth = Math.min(1, m.dependenceSmoothingPerYear * dt);
  state.nations.forEach((nation, i) => {
    const t = nation.lastTick.trade;
    t.balance = (moneyNet[i] as number) / dt;
    for (const r of TRADED) {
      const wanted = (demand[i] as Record<TradedResource, number>)[r] * dt;
      const instant =
        wanted > 0
          ? clamp((importedNow[i] as Record<TradedResource, number>)[r] / wanted, 0, 1)
          : 0;
      t.dependence[r] += (instant - t.dependence[r]) * smooth;
    }
  });
}
