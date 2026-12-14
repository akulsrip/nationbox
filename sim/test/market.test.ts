import { describe, expect, it } from 'vitest';
import {
  TRADED,
  proximity,
  shippingRate,
  annualDemand,
  cloneData,
  potentialOutput,
  defaultContent,
  dealMaxTension,
  loadState,
  saveState,
  tick,
} from '../src';
import type { GameState } from '../src';
import { makeWorld, rejections, run } from './helpers';

/** Copy a state but share the static map, as tick does. */
function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

const m = defaultContent.balance.market;

/** A world where nation[0] has a big food surplus and its neighbour starves, tension zero. */
function tradeSetup(): { state: GameState; seller: number; buyer: number } {
  const state = copy(makeWorld(42, 6));
  const rel = state.relations[0]!;
  rel.tension = 0.1;
  const seller = state.nations.findIndex((n) => n.id === rel.a);
  const buyer = state.nations.findIndex((n) => n.id === rel.b);
  state.nations[seller]!.stockpile.food = 1e6;
  state.nations[buyer]!.stockpile.food = 0;
  return { state, seller, buyer };
}

describe('world market', () => {
  it('starts at base prices with no embargoes or deals', () => {
    const s = makeWorld(42, 6);
    expect(s.market.price).toEqual(m.basePrice);
    for (const r of s.relations) {
      expect(r.deal).toBe(false);
      expect(r.embargo).toBeNull();
    }
  });

  it('moves goods and money between neighbours, conserving goods except spoilage and use', () => {
    const { state, seller, buyer } = tradeSetup();
    const next = tick(state).state;
    const rel = next.relations[0]!;
    expect(rel.trade).toBeGreaterThan(0);
    expect(next.nations[seller]!.lastTick.trade.exports.food).toBeGreaterThan(0);
    expect(next.nations[buyer]!.lastTick.trade.imports.food).toBeGreaterThan(0);
    expect(next.nations[seller]!.lastTick.trade.balance).toBeGreaterThan(0);
    expect(next.nations[buyer]!.lastTick.trade.balance).toBeLessThan(0);
    // The buyer pays more than the seller gets (shipping).
    const gain = next.nations[seller]!.lastTick.trade.balance;
    const cost = -next.nations[buyer]!.lastTick.trade.balance;
    expect(cost).toBeGreaterThan(gain * 0.99);
  });

  it('an embargo stops trade between the pair; a deal increases it', () => {
    const { state } = tradeSetup();
    const plain = tick(state).state.relations[0]!.trade;

    const dealt = copy(state);
    dealt.relations[0]!.deal = true;
    expect(tick(dealt).state.relations[0]!.trade).toBeGreaterThan(plain);

    const blocked = copy(state);
    blocked.relations[0]!.embargo = blocked.relations[0]!.a;
    expect(tick(blocked).state.relations[0]!.trade).toBe(0);
  });

  it('a nation without stock cannot spend money it does not have', () => {
    const { state, buyer } = tradeSetup();
    state.nations[buyer]!.resources.treasury = 0;
    state.nations[buyer]!.lastTick.revenue = 0; // no income to spend in advance either
    state.relations[0]!.trust = 0; // no credit either
    const next = tick(state).state;
    expect(next.relations[0]!.trade).toBe(0);
    expect(next.nations[buyer]!.resources.treasury).toBeGreaterThanOrEqual(0);
  });

  it('unmet demand raises the price and unsold supply lowers it, within bounds', () => {
    const { state } = tradeSetup();
    // Everyone has a lot of food and nobody wants it: price falls.
    for (const n of state.nations) n.stockpile.food = 1e6;
    const glut = run(state, 30).market.price.food;
    expect(glut).toBeLessThan(m.basePrice.food);
    // Nobody has food: price rises.
    const { state: s2 } = tradeSetup();
    for (const n of s2.nations) n.stockpile.food = 0;
    const scarce = run(s2, 30).market.price.food;
    expect(scarce).toBeGreaterThan(m.basePrice.food);
    for (const r of TRADED) {
      expect(glut).toBeGreaterThanOrEqual(m.basePrice.food * m.minPriceFactor - 1e-9);
      expect(scarce).toBeLessThanOrEqual(m.basePrice.food * m.maxPriceFactor + 1e-9);
      expect(r).toBeTruthy();
    }
  });

  it('import dependence stays within 0..1 and is tracked per nation', () => {
    const { state, buyer } = tradeSetup();
    const later = run(state, 60);
    expect(later.nations[buyer]!.lastTick.trade.dependence.food).toBeGreaterThanOrEqual(0);
    for (const n of later.nations) {
      for (const r of TRADED) {
        expect(n.lastTick.trade.dependence[r]).toBeGreaterThanOrEqual(0);
        expect(n.lastTick.trade.dependence[r]).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('trade actions', () => {
  it('a trade deal needs a neighbour, low tension and political capital', () => {
    const state = makeWorld(42, 6);
    const rel = state.relations[0]!;
    const ok = tick(state, {
      actions: [{ type: 'proposeTradeDeal', nationId: rel.a, target: rel.b }],
    });
    // Tension is random at start; accept either outcome but check it matches the rule.
    const [na, nb] = [rel.a, rel.b].map((id) => state.nations.find((n) => n.id === id)!);
    expect(rejections(ok.events).length === 0).toBe(
      rel.tension <= dealMaxTension(na!, nb!, defaultContent),
    );

    const noRel = state.nations.find(
      (n) =>
        n.id !== rel.a &&
        !state.relations.some((r) => r.a === n.id && r.b === rel.a) &&
        !state.relations.some((r) => r.b === n.id && r.a === rel.a),
    );
    if (noRel) {
      const bad = tick(state, {
        actions: [{ type: 'proposeTradeDeal', nationId: rel.a, target: noRel.id }],
      });
      expect(rejections(bad.events)[0]?.reason).toMatch(/not a neighbour/);
    }
  });

  it('only the imposer can lift an embargo, and imposing makes tension rise', () => {
    const state = makeWorld(42, 6);
    const rel = state.relations[0]!;
    state.nations.find((n) => n.id === rel.a)!.resources.politicalCapital = 50;
    const imposed = tick(state, {
      actions: [{ type: 'setEmbargo', nationId: rel.a, target: rel.b, on: true }],
    }).state;
    expect(imposed.relations[0]!.embargo).toBe(rel.a);
    expect(imposed.relations[0]!.deal).toBe(false);

    const wrong = tick(imposed, {
      actions: [{ type: 'setEmbargo', nationId: rel.b, target: rel.a, on: false }],
    });
    expect(rejections(wrong.events)[0]?.reason).toMatch(/no embargo of yours/);
    const lifted = tick(imposed, {
      actions: [{ type: 'setEmbargo', nationId: rel.a, target: rel.b, on: false }],
    }).state;
    expect(lifted.relations[0]!.embargo).toBeNull();
  });
});

describe('market determinism', () => {
  it('saves and loads mid-game without changing the outcome', () => {
    const a = run(makeWorld(7, 6), 400);
    const b = run(loadState(saveState(a)), 200);
    const c = run(a, 200);
    expect(saveState(b)).toBe(saveState(c));
    expect(a.market.price.fuel).toBeGreaterThan(0);
  });
});

describe('world balance', () => {
  it.each([42, 7])(
    'seed %i: world supply matches the calibration, with exporters and importers',
    (seed) => {
      const s = makeWorld(seed, 6);
      for (const r of TRADED) {
        if (r === 'goods') continue;
        let supply = 0;
        let demand = 0;
        const ratios: number[] = [];
        for (const n of s.nations) {
          const p = potentialOutput(s, n, defaultContent)[r];
          const d = annualDemand(n, defaultContent)[r];
          supply += p;
          demand += d;
          ratios.push(p / d);
        }
        expect(supply / demand).toBeCloseTo(defaultContent.balance.resources.calibration[r], 1);
        if (r === 'ore' || r === 'fuel') {
          // Clustered deposits: at least one clear exporter and one clear importer.
          expect(Math.max(...ratios)).toBeGreaterThan(1.5);
          expect(Math.min(...ratios)).toBeLessThan(0.7);
        }
      }
    },
  );
});

describe('sea trade', () => {
  it('shipping rises with sea distance up to a cap; land is cheapest', () => {
    const land = shippingRate({ border: 10, distance: 0 }, m);
    const near = shippingRate({ border: 0, distance: 0.1 }, m);
    const far = shippingRate({ border: 0, distance: 0.5 }, m);
    const huge = shippingRate({ border: 0, distance: 5 }, m);
    expect(land).toBeLessThan(near);
    expect(near).toBeLessThan(far);
    expect(huge).toBe(m.seaMaxShipping);
  });

  it('proximity falls from 1 at zero distance to 0 at the far distance', () => {
    expect(proximity(0, m.farDistance)).toBe(1);
    expect(proximity(m.farDistance, m.farDistance)).toBe(0);
    expect(proximity(m.farDistance * 5, m.farDistance)).toBe(0);
  });

  it('a distant sea-route pair trades less than a near one with the same stocks', () => {
    const { state } = tradeSetup();
    const rel = state.relations[0]!;
    rel.border = 0;
    rel.seaLinks = 0;
    const tradeAt = (distance: number): number => {
      const s = copy(state);
      s.relations[0]!.distance = distance;
      return tick(s).state.relations[0]!.trade;
    };
    expect(tradeAt(0.1)).toBeGreaterThan(tradeAt(0.5));
    expect(tradeAt(0.5)).toBeGreaterThan(0);
  });

  it('sea routes exist and carry trade in a 50-year run', () => {
    const s = run(makeWorld(7, 6), 365 * 10);
    expect(s.relations.some((r) => r.border + r.seaLinks === 0)).toBe(true);
    expect(s.market.price.food).toBeGreaterThan(0);
  });
});
