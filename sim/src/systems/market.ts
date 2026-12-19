import { clamp } from '../core/math';
import { liveNations } from './annex';
import { earned, paid } from './cash';
import type { Content } from '../content/types';
import type {
  GameState,
  Loan,
  Nation,
  NationId,
  NationTickStats,
  Relation,
  TradedResource,
} from '../state/types';
import { TRADED } from '../state/types';
import { annualDemand } from './resources';
import { atWar } from './war';
import { yearsPerTick } from './economy';
import { isSanctioned, runContracts, sanctionFactor } from './pacts';

const zeroTraded = (): Record<TradedResource, number> => ({
  food: 0,
  timber: 0,
  ore: 0,
  fuel: 0,
  goods: 0,
  uranium: 0,
  rareMetals: 0,
});

export const emptyTrade = (): NationTickStats['trade'] => ({
  imports: zeroTraded(),
  exports: zeroTraded(),
  dependence: zeroTraded(),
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

/** What `borrower` owes in total, to every lender. */
export function debtOf(state: Pick<GameState, 'loans'>, borrower: NationId): number {
  let sum = 0;
  for (const l of state.loans) if (l.borrower === borrower) sum += l.balance;
  return sum;
}

/** What `lender` is owed in total, by every borrower. */
export function creditOf(state: Pick<GameState, 'loans'>, lender: NationId): number {
  let sum = 0;
  for (const l of state.loans) if (l.lender === lender) sum += l.balance;
  return sum;
}

function pairRelation(state: GameState, a: NationId, b: NationId): Relation | undefined {
  return state.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

/**
 * PLACEHOLDER trade credit: interest accrues, the borrower repays a share of the balance each
 * year from its treasury, and a borrower that keeps missing payments defaults: the loan is
 * written off and the pair (and the world, a little) lose trust.
 */
export function updateLoans(state: GameState, content: Content): void {
  const m = content.balance.market;
  const dt = yearsPerTick(state);
  const keep: Loan[] = [];
  for (const loan of state.loans) {
    const borrower = state.nations.find((n) => n.id === loan.borrower);
    const lender = state.nations.find((n) => n.id === loan.lender);
    if (!borrower || !lender) continue;
    loan.balance *= 1 + m.interestPerYear * dt;
    const due = Math.min(loan.balance, loan.balance * m.repayPerYear * dt + 1e-9);
    const paid = Math.min(due, Math.max(0, borrower.resources.treasury));
    borrower.resources.treasury -= paid;
    lender.resources.treasury += paid;
    loan.balance -= paid;
    if (paid < due * 0.5) loan.missedYears += dt;
    else loan.missedYears = Math.max(0, loan.missedYears - dt);
    if (loan.balance < 0.01) continue;
    if (loan.missedYears >= m.defaultMissedYears) {
      const rel = pairRelation(state, loan.lender, loan.borrower);
      if (rel) {
        rel.trust = clamp(rel.trust - m.defaultTrustLoss, 0, 1);
        rel.opinion = clamp(rel.opinion - m.defaultOpinionLoss, 0, 1);
      }
      borrower.diplomacy.betrayal = clamp(borrower.diplomacy.betrayal + m.defaultBetrayal, 0, 1);
      continue;
    }
    keep.push(loan);
  }
  state.loans = keep;
}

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
 * Richer market: a buyer short of cash may buy on credit from a trusting seller (see `updateLoans`),
 * a nation's import tariff cuts the traded volume and pays the buyer's treasury, and two nations
 * that do not touch may trade through a third (transit), which keeps a cut.
 */
export function updateMarket(state: GameState, content: Content): void {
  const nations = liveNations(state);
  const m = content.balance.market;
  const dt = yearsPerTick(state);
  const speed = Math.min(1, m.tradeSpeedPerYear * dt);
  const index = new Map(nations.map((n, i) => [n.id, i]));
  const n = nations.length;
  updateLoans(state, content);

  for (const nation of nations) {
    nation.lastTick.trade = {
      imports: zeroTraded(),
      exports: zeroTraded(),
      dependence: nation.lastTick.trade.dependence,
      balance: 0,
    };
  }
  for (const rel of state.relations) rel.trade = 0;
  const demand = nations.map((nation) => annualDemand(nation, content));
  // A buyer may also spend part of this tick's income, which arrives right after (updateEconomy).
  const spendLeft = nations.map(
    (nation) =>
      Math.max(0, nation.resources.treasury - m.cashFloorYears * nation.lastTick.revenue) +
      m.incomeAdvance * nation.lastTick.revenue * dt,
  );
  const importedNow = nations.map(() => zeroTraded());
  const moneyNet = nations.map(() => 0);
  // Net import spending is capped at a share of revenue plus what the nation earns by selling
  // (this tick), so importers cannot be drained by buying more than they can pay for.
  const importCap = nations.map((nation) => m.importBudgetShare * nation.lastTick.revenue * dt);

  // Long-term supply contracts are filled before the open market.
  for (const d of runContracts(state, content)) {
    const si = index.get(d.seller);
    const bi = index.get(d.buyer);
    if (si === undefined || bi === undefined) continue;
    (nations[si] as Nation).lastTick.trade.exports[d.resource] += d.qty / dt;
    (nations[bi] as Nation).lastTick.trade.imports[d.resource] += d.qty / dt;
    (importedNow[bi] as Record<TradedResource, number>)[d.resource] += d.qty;
    moneyNet[si] = (moneyNet[si] as number) + d.value;
    moneyNet[bi] = (moneyNet[bi] as number) - d.value;
    spendLeft[bi] = Math.max(0, (spendLeft[bi] as number) - d.value);
    importCap[si] = (importCap[si] as number) + d.value;
    importCap[bi] = (importCap[bi] as number) - d.value;
  }

  for (const r of TRADED) {
    const base = m.basePrice[r];
    const price = state.market.price[r];
    const priceRatio = price / base;
    const want: number[] = [];
    const offer: number[] = [];
    nations.forEach((nation, i) => {
      const target = (demand[i] as Record<TradedResource, number>)[r] * m.bufferYears;
      const stock = nation.stockpile[r];
      want.push(Math.max(0, target - stock) * speed * clamp(1 / priceRatio, 0.25, 2));
      offer.push(
        Math.max(0, stock - target * m.sellAboveBuffers) * speed * clamp(priceRatio, 0.25, 2),
      );
    });

    const exchange = (
      s: number,
      b: number,
      rel: Relation,
      share: number,
      shipping: number,
      via: number | null,
    ): void => {
      const buyer = nations[b] as Nation;
      const seller = nations[s] as Nation;
      const tariff = rel.pacts.includes('freeTrade') ? 0 : buyer.tariff;
      const eff =
        share *
        (1 - tariff * m.tariffVolumeLoss) *
        sanctionFactor(state, seller.id, buyer.id, content);
      let qty = Math.min(offer[s] as number, want[b] as number) * eff;
      const cut = via === null ? 0 : m.transitCut;
      const unitCost = price * (1 + shipping + cut);
      // Cash is capped by the import budget; credit (limited by its own ceiling) is not.
      const cash = Math.min(spendLeft[b] as number, Math.max(0, importCap[b] as number));
      let creditRoom = 0;
      if (via === null && rel.trust >= m.creditMinTrust && rel.opinion >= m.creditMinOpinion) {
        const limit = m.creditLimitYears * buyer.lastTick.revenue;
        creditRoom = Math.max(0, limit - debtOf(state, buyer.id));
      }
      qty = Math.min(qty, (cash + creditRoom) / unitCost);
      if (!(qty > 0)) return;
      const cost = qty * unitCost;
      const cashPaid = Math.min(cash, cost);
      const onCredit = cost - cashPaid;
      // The seller is paid its share of the cash outlay now; the rest is a claim on the buyer.
      const sellerCash = qty * price * (cashPaid / cost);
      seller.stockpile[r] -= qty;
      buyer.stockpile[r] += qty;
      seller.resources.treasury += sellerCash;
      buyer.resources.treasury -= cashPaid;
      buyer.resources.treasury += qty * price * tariff;
      earned(seller, 'exports', sellerCash);
      paid(buyer, 'imports', cashPaid);
      earned(buyer, 'tariffs', qty * price * tariff);
      if (via !== null) {
        (nations[via] as Nation).resources.treasury += qty * price * cut;
      }
      if (onCredit > 1e-9) {
        const existing = state.loans.find((l) => l.lender === seller.id && l.borrower === buyer.id);
        if (existing) existing.balance += onCredit;
        else
          state.loans.push({
            lender: seller.id,
            borrower: buyer.id,
            balance: onCredit,
            missedYears: 0,
          });
      }
      spendLeft[b] = (spendLeft[b] as number) - cashPaid;
      importCap[b] = (importCap[b] as number) - cashPaid;
      importCap[s] = (importCap[s] as number) + sellerCash;
      offer[s] = (offer[s] as number) - qty;
      want[b] = (want[b] as number) - qty;
      rel.trade += qty * price;
      seller.lastTick.trade.exports[r] += qty / dt;
      buyer.lastTick.trade.imports[r] += qty / dt;
      (importedNow[b] as Record<TradedResource, number>)[r] += qty;
      moneyNet[s] = (moneyNet[s] as number) + sellerCash;
      moneyNet[b] = (moneyNet[b] as number) - cashPaid + qty * price * tariff;
      if (tariff > 0) {
        rel.opinion = clamp(rel.opinion - m.tariffOpinionPerYear * tariff * dt, 0, 1);
      }
    };

    const shareOf = (rel: Relation): number => {
      const reach =
        rel.border > 0 || rel.seaLinks > 0
          ? 1
          : Math.max(m.minSeaShare, proximity(rel.distance, m.farDistance));
      const blocked =
        rel.border > 0
          ? 0
          : Math.max(
              nations[index.get(rel.a) as number]?.blockade ?? 0,
              nations[index.get(rel.b) as number]?.blockade ?? 0,
            );
      return clamp(
        (rel.deal || rel.pacts.includes('freeTrade') ? 1 : m.noDealShare) *
          (1 - rel.tension * m.tensionPenalty) *
          reach *
          (1 - blocked),
        0,
        1,
      );
    };
    const open = (rel: Relation): boolean =>
      rel.embargo === null && !atWar(state, rel.a, rel.b) && !isSanctioned(state, rel.a, rel.b);

    for (const rel of state.relations) {
      if (!open(rel)) continue;
      const ai = index.get(rel.a);
      const bi = index.get(rel.b);
      if (ai === undefined || bi === undefined) continue;
      const share = shareOf(rel);
      const shipping = shippingRate(rel, m);
      exchange(ai, bi, rel, share, shipping, null);
      exchange(bi, ai, rel, share, shipping, null);
    }

    // Transit: pairs with no relation of their own trade through the best third nation.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = nations[i] as Nation;
        const b = nations[j] as Nation;
        if (pairRelation(state, a.id, b.id)) continue;
        if (atWar(state, a.id, b.id)) continue;
        let best: { via: number; legA: Relation; legB: Relation; share: number } | null = null;
        for (let k = 0; k < n; k++) {
          if (k === i || k === j) continue;
          const c = nations[k] as Nation;
          const legA = pairRelation(state, a.id, c.id);
          const legB = pairRelation(state, c.id, b.id);
          if (!legA || !legB || !open(legA) || !open(legB)) continue;
          const sh = Math.min(shareOf(legA), shareOf(legB)) * m.transitShare;
          if (!best || sh > best.share) best = { via: k, legA, legB, share: sh };
        }
        if (!best) continue;
        const shipping = shippingRate(best.legA, m) + shippingRate(best.legB, m);
        exchange(i, j, best.legB, best.share, shipping, best.via);
        exchange(j, i, best.legB, best.share, shipping, best.via);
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
  nations.forEach((nation, i) => {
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
