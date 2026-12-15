import { clamp } from '../core/math';
import { liveNations } from './annex';
import type { Content } from '../content/types';
import type {
  Contract,
  OfferBody,
  GameState,
  Nation,
  NationId,
  PactKind,
  Relation,
  TradedResource,
} from '../state/types';
import { TRADED } from '../state/types';
import { earned, paid } from './cash';
import { yearsPerTick } from './economy';
import { annualDemand, productionOf } from './resources';
import {
  armyStrength,
  refreshRelations,
  relationOf,
  startWar,
  transferProvince,
  warBetween,
} from './war';

/**
 * PLACEHOLDER diplomacy extras (see docs/diplomacy.md): free trade and intel-sharing pacts,
 * long-term supply contracts, sanctions, ultimatums and puppets (client states). Numbers live in
 * `balance.pacts`. Military access is not built: wars only form between nations that touch.
 */
export type PactResult = { ok: true } | { ok: false; reason: string };

const fail = (reason: string): PactResult => ({ ok: false, reason });

function spend(nation: Nation, cost: number): PactResult {
  if (nation.resources.politicalCapital < cost) return fail(`needs ${cost} political capital`);
  nation.resources.politicalCapital -= cost;
  return { ok: true };
}

function find(state: GameState, id: NationId): Nation | undefined {
  return state.nations.find((n) => n.id === id);
}

// --- Pacts: free trade and intel sharing ------------------------------------------------------

/** Whether `target` would sign the pact, and why not. Pure. */
export function evaluatePact(
  state: GameState,
  proposer: NationId,
  target: NationId,
  pact: PactKind,
  content: Content,
): { blocked: string | null; score: number; accepts: boolean } {
  const p = content.balance.pacts;
  const d = content.balance.diplomacy;
  const rel = relationOf(state, proposer, target);
  const none = (blocked: string) => ({ blocked, score: -1, accepts: false });
  if (proposer === target) return none('same nation');
  if (!rel) return none('no relation');
  if (warBetween(state, proposer, target)) return none('at war');
  if (rel.embargo !== null) return none('embargo in force');
  if (isSanctioned(state, proposer, target)) return none('sanctions in force');
  if (rel.pacts.includes(pact)) return none('already in force');
  const min = pact === 'freeTrade' ? p.freeTradeMinOpinion : p.intelSharingMinOpinion;
  if (rel.opinion < min) return none('opinion too low');
  const betrayal = find(state, proposer)?.diplomacy.betrayal ?? 0;
  const score =
    d.opinionWeight * (rel.opinion - 0.5) +
    d.trustWeight * (rel.trust - betrayal - 0.5) +
    (rel.treaty ? 0.15 : 0) +
    (pact === 'freeTrade' && rel.deal ? 0.1 : 0);
  const need = pact === 'freeTrade' ? p.freeTradeScore : p.intelSharingScore;
  return { blocked: null, score, accepts: score >= need };
}

export function proposePact(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  pact: PactKind,
  content: Content,
): PactResult {
  const p = content.balance.pacts;
  if (pact !== 'freeTrade' && pact !== 'intelSharing') return fail(`unknown pact ${String(pact)}`);
  const rel = relationOf(state, nation.id, targetId);
  const target = find(state, targetId);
  if (!rel || !target) return fail(`${targetId} is not a neighbour`);
  const ev = evaluatePact(state, nation.id, targetId, pact, content);
  if (ev.blocked) return fail(ev.blocked);
  const cost = pact === 'freeTrade' ? p.freeTradeCost : p.intelSharingCost;
  const paid = spend(nation, cost);
  if (!paid.ok) return paid;
  if (!target.aiControlled) return queueOffer(state, nation, target, { kind: 'pact', pact });
  if (!ev.accepts) {
    nation.resources.politicalCapital += cost / 2;
    return fail(`${targetId} refuses`);
  }
  enactPact(rel, pact);
  return { ok: true };
}

export function enactPact(rel: Relation, pact: PactKind): void {
  rel.pacts.push(pact);
  if (pact === 'freeTrade') rel.deal = true;
  rel.opinion = clamp(rel.opinion + 0.05, 0, 1);
}

/** Park an offer from an AI nation for the player to answer. False if the same one waits already. */
export function queueOffer(
  state: GameState,
  from: Nation,
  target: Nation,
  body: OfferBody,
): PactResult {
  const same = (o: OfferBody): boolean =>
    o.kind === body.kind &&
    (o.kind !== 'pact' || (body.kind === 'pact' && o.pact === body.pact)) &&
    (o.kind !== 'contract' || (body.kind === 'contract' && o.resource === body.resource)) &&
    (o.kind !== 'ultimatum' || (body.kind === 'ultimatum' && o.demand === body.demand));
  if (target.diplomacy.pactOffers.some((o) => o.from === from.id && same(o.body))) {
    return fail('an offer is already waiting');
  }
  target.diplomacy.pactOffers.push({
    uid: target.diplomacy.nextOfferUid,
    from: from.id,
    body,
    since: state.tick,
  });
  target.diplomacy.nextOfferUid += 1;
  return { ok: true };
}

export function cancelPact(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  pact: PactKind,
  content: Content,
): PactResult {
  const rel = relationOf(state, nation.id, targetId);
  if (!rel || !rel.pacts.includes(pact)) return fail('no such pact');
  rel.pacts = rel.pacts.filter((x) => x !== pact);
  rel.trust = clamp(rel.trust - content.balance.pacts.cancelTrustLoss, 0, 1);
  return { ok: true };
}

// --- Sanctions ----------------------------------------------------------------------------------

/** Either nation sanctions the other. */
export function isSanctioned(state: GameState, a: NationId, b: NationId): boolean {
  const na = find(state, a);
  const nb = find(state, b);
  return !!(na?.sanctions.includes(b) || nb?.sanctions.includes(a));
}

/**
 * Share multiplier on trade between `a` and `b`: halved (by default) for each nation that
 * sanctions one of them and has a treaty with the other.
 */
export function sanctionFactor(
  state: GameState,
  a: NationId,
  b: NationId,
  content: Content,
): number {
  let factor = 1;
  const cut = 1 - content.balance.pacts.sanctionPartnerShare;
  for (const x of liveNations(state)) {
    if (x.sanctions.length === 0) continue;
    for (const [target, other] of [
      [a, b],
      [b, a],
    ] as const) {
      if (x.id === target || x.id === other || !x.sanctions.includes(target)) continue;
      if (relationOf(state, x.id, other)?.treaty) factor *= cut;
    }
  }
  return factor;
}

export function setSanction(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  on: boolean,
  content: Content,
): PactResult {
  if (!find(state, targetId) || targetId === nation.id) return fail(`unknown nation ${targetId}`);
  if (!on) {
    if (!nation.sanctions.includes(targetId)) return fail('no sanction of yours to lift');
    nation.sanctions = nation.sanctions.filter((x) => x !== targetId);
    return { ok: true };
  }
  if (nation.sanctions.includes(targetId)) return fail('already sanctioned');
  const paid = spend(nation, content.balance.pacts.sanctionCost);
  if (!paid.ok) return paid;
  nation.sanctions.push(targetId);
  const rel = relationOf(state, nation.id, targetId);
  if (rel) {
    rel.deal = false;
    rel.pacts = rel.pacts.filter((x) => x !== 'freeTrade');
  }
  return { ok: true };
}

// --- Supply contracts -----------------------------------------------------------------------------

/** What a nation could spare per year of a resource: its surplus above its own demand. */
export function contractableAmount(nation: Nation, r: TradedResource, content: Content): number {
  const demand = annualDemand(nation, content)[r];
  return Math.max(0, productionOf(nation, r) - demand);
}

export interface ContractTerms {
  resource: TradedResource;
  amount: number;
  years: number;
  /** The proposer sells (true) or buys (false). */
  sells: boolean;
}

/** Why the contract cannot be agreed, or null. Pure. */
export function cannotContract(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  t: ContractTerms,
  content: Content,
): string | null {
  const p = content.balance.pacts;
  const target = find(state, targetId);
  const rel = relationOf(state, nation.id, targetId);
  if (!target || !rel) return `${targetId} is not a partner`;
  if (!TRADED.includes(t.resource)) return `${t.resource} is not traded`;
  if (!(t.amount > 0)) return 'amount must be positive';
  if (t.years < p.contractMinYears || t.years > p.contractMaxYears) {
    return `duration must be ${p.contractMinYears} to ${p.contractMaxYears} years`;
  }
  if (warBetween(state, nation.id, targetId)) return 'at war';
  if (rel.embargo !== null) return 'embargo in force';
  if (isSanctioned(state, nation.id, targetId)) return 'sanctions in force';
  if (rel.opinion < p.contractMinOpinion) return 'opinion too low';
  if (rel.trust < p.contractMinTrust) return 'trust too low';
  const seller = t.sells ? nation : target;
  const spare = contractableAmount(seller, t.resource, content);
  const committed = state.contracts
    .filter((c) => c.seller === seller.id && c.resource === t.resource)
    .reduce((a, c) => a + c.amount, 0);
  if (t.amount > spare * p.contractMaxShare - committed) {
    return `${seller.id} cannot spare that much ${t.resource}`;
  }
  return null;
}

export function proposeContract(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  t: ContractTerms,
  content: Content,
): PactResult {
  const why = cannotContract(state, nation, targetId, t, content);
  if (why) return fail(why);
  const paid = spend(nation, content.balance.pacts.contractCost);
  if (!paid.ok) return paid;
  const target = find(state, targetId);
  if (target && !target.aiControlled) {
    return queueOffer(state, nation, target, { kind: 'contract', ...t });
  }
  enactContract(state, nation, targetId, t);
  return { ok: true };
}

export function enactContract(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  t: ContractTerms,
): void {
  const price = state.market.price[t.resource];
  const c: Contract = {
    id: state.nextContractId,
    seller: t.sells ? nation.id : targetId,
    buyer: t.sells ? targetId : nation.id,
    resource: t.resource,
    amount: t.amount,
    price,
    since: state.tick,
    until: state.tick + Math.ceil(t.years / yearsPerTick(state)),
    missedYears: 0,
    fault: null,
  };
  state.nextContractId += 1;
  state.contracts.push(c);
  const rel = relationOf(state, nation.id, targetId);
  if (rel) rel.opinion = clamp(rel.opinion + 0.03, 0, 1);
}

function breakContract(state: GameState, c: Contract, breaker: NationId, content: Content): void {
  const p = content.balance.pacts;
  const other = breaker === c.seller ? c.buyer : c.seller;
  const rel = relationOf(state, breaker, other);
  if (rel) rel.trust = clamp(rel.trust - p.contractBreachTrustLoss, 0, 1);
  const b = find(state, breaker);
  if (b) b.diplomacy.betrayal = clamp(b.diplomacy.betrayal + p.contractBreachBetrayal, 0, 1);
  state.contracts = state.contracts.filter((x) => x.id !== c.id);
}

export function cancelContract(
  state: GameState,
  nation: Nation,
  id: number,
  content: Content,
): PactResult {
  const c = state.contracts.find((x) => x.id === id);
  if (!c || (c.seller !== nation.id && c.buyer !== nation.id)) return fail(`no contract ${id}`);
  breakContract(state, c, nation.id, content);
  return { ok: true };
}

export interface Delivery {
  seller: NationId;
  buyer: NationId;
  resource: TradedResource;
  qty: number;
  value: number;
}

/**
 * One tick of every contract, before the open market: the seller delivers from its stockpile and
 * the buyer pays from its treasury. Short deliveries count as missed time; at the limit the party
 * at fault breaks the contract. Returns what moved, for the trade statistics.
 */
export function runContracts(state: GameState, content: Content): Delivery[] {
  const p = content.balance.pacts;
  const dt = yearsPerTick(state);
  const out: Delivery[] = [];
  for (const c of [...state.contracts]) {
    if (state.tick >= c.until) {
      state.contracts = state.contracts.filter((x) => x.id !== c.id);
      continue;
    }
    const seller = find(state, c.seller);
    const buyer = find(state, c.buyer);
    const rel = relationOf(state, c.seller, c.buyer);
    if (!seller || !buyer || !rel) {
      state.contracts = state.contracts.filter((x) => x.id !== c.id);
      continue;
    }
    const wanted = c.amount * dt;
    let qty = 0;
    let fault: NationId | null = null;
    if (rel.embargo !== null || warBetween(state, c.seller, c.buyer)) {
      fault = rel.embargo ?? c.seller;
    } else {
      qty = Math.min(wanted, seller.stockpile[c.resource]);
      if (qty < wanted * 0.8) fault = c.seller;
      const affordable = buyer.resources.treasury / c.price;
      if (affordable < qty) {
        qty = Math.max(0, affordable);
        fault = c.buyer;
      }
    }
    if (qty > 0) {
      const value = qty * c.price;
      seller.stockpile[c.resource] -= qty;
      buyer.stockpile[c.resource] += qty;
      seller.resources.treasury += value;
      buyer.resources.treasury -= value;
      earned(seller, 'exports', value);
      paid(buyer, 'imports', value);
      rel.trade += value;
      out.push({ seller: c.seller, buyer: c.buyer, resource: c.resource, qty, value });
    }
    if (fault !== null) {
      c.missedYears += dt;
      c.fault = fault;
      if (c.missedYears >= p.contractMissedLimitYears) breakContract(state, c, fault, content);
    } else {
      c.missedYears = Math.max(0, c.missedYears - dt);
    }
  }
  return out;
}

// --- Ultimatums --------------------------------------------------------------------------------

export type Demand = 'tribute' | 'province' | 'puppet';

function requiredRatio(demand: Demand, content: Content): number {
  const p = content.balance.pacts;
  return demand === 'tribute'
    ? p.ultimatumTributeRatio
    : demand === 'province'
      ? p.ultimatumProvinceRatio
      : p.ultimatumPuppetRatio;
}

/** The target's province next to `nation`'s land that a province demand would take. */
export function demandedProvince(state: GameState, nation: Nation, target: Nation): number | null {
  const mine = new Set(nation.provinces);
  const options = target.provinces
    .filter((id) => id !== target.capital)
    .filter((id) => state.map.provinces[id]?.neighbours.some((n) => mine.has(n.id)))
    .sort((a, b) => a - b);
  return options[0] ?? null;
}

export function cannotUltimatum(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  demand: Demand,
  content: Content,
  alreadyPaid = false,
): string | null {
  const p = content.balance.pacts;
  const target = find(state, targetId);
  const rel = relationOf(state, nation.id, targetId);
  if (!target || !rel) return `${targetId} is not a neighbour`;
  if (rel.border <= 0) return 'no land border';
  if (warBetween(state, nation.id, targetId)) return 'at war';
  if (rel.treaty) return 'a treaty is in force';
  if (state.tick < rel.truceUntil) return 'truce in force';
  if (target.overlord || nation.overlord) return 'a puppet or overlord is involved';
  if (demand === 'province' && demandedProvince(state, nation, target) === null) {
    return 'no province to demand';
  }
  if (demand === 'province' && target.provinces.length <= 3) return 'too small to lose land';
  if (!alreadyPaid && nation.resources.politicalCapital < p.ultimatumCost) {
    return `needs ${p.ultimatumCost} political capital`;
  }
  return null;
}

/** Would the target give in? Compares army strengths (true values) against the demand's ratio. */
export function ultimatumAccepted(
  nation: Nation,
  target: Nation,
  demand: Demand,
  content: Content,
): boolean {
  const mine = armyStrength(nation, content);
  const theirs = Math.max(1e-6, armyStrength(target, content));
  const cautious = 0.8 + 0.4 * target.traits.cautious;
  return mine / theirs >= requiredRatio(demand, content) * (2 - cautious);
}

export function issueUltimatum(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  demand: Demand,
  content: Content,
): PactResult {
  const p = content.balance.pacts;
  const why = cannotUltimatum(state, nation, targetId, demand, content);
  if (why) return fail(why);
  nation.resources.politicalCapital -= p.ultimatumCost;
  const target = find(state, targetId) as Nation;
  const rel = relationOf(state, nation.id, targetId) as Relation;
  if (!target.aiControlled) return queueOffer(state, nation, target, { kind: 'ultimatum', demand });
  if (!ultimatumAccepted(nation, target, demand, content)) {
    rel.tension = clamp(rel.tension + p.ultimatumRefuseTension, 0, 1);
    rel.opinion = clamp(rel.opinion - p.ultimatumRefuseOpinion, 0, 1);
    return fail(`${targetId} refuses the ultimatum`);
  }
  applyDemand(state, nation, target, demand, content);
  return { ok: true };
}

/** The target gives in: opinion and stability fall, and the demand is carried out. */
export function applyDemand(
  state: GameState,
  nation: Nation,
  target: Nation,
  demand: Demand,
  content: Content,
): void {
  const p = content.balance.pacts;
  const rel = relationOf(state, nation.id, target.id) as Relation;
  rel.opinion = clamp(rel.opinion - p.ultimatumAcceptOpinion, 0, 1);
  target.resources.stability = clamp(target.resources.stability - 0.04, 0, 1);
  if (demand === 'tribute') {
    const sum = Math.min(
      Math.max(0, target.resources.treasury),
      target.lastTick.revenue * p.ultimatumTributeYears,
    );
    target.resources.treasury -= sum;
    nation.resources.treasury += sum;
  } else if (demand === 'province') {
    const id = demandedProvince(state, nation, target);
    if (id !== null) {
      transferProvince(state, id, target, nation);
      refreshRelations(state, content);
    }
  } else {
    makePuppet(state, nation, target);
  }
}

// --- Puppets --------------------------------------------------------------------------------------

/** `loser` becomes a client state of `winner`: its treaties end and it pays tribute. */
export function makePuppet(state: GameState, winner: Nation, loser: Nation): void {
  loser.overlord = winner.id;
  loser.sanctions = [];
  for (const rel of state.relations) {
    if (rel.a !== loser.id && rel.b !== loser.id) continue;
    rel.treaty = null;
  }
}

export function releasePuppet(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  content: Content,
): PactResult {
  const target = find(state, targetId);
  if (!target || target.overlord !== nation.id) return fail(`${targetId} is not your puppet`);
  target.overlord = null;
  const rel = relationOf(state, nation.id, targetId);
  if (rel) rel.opinion = clamp(rel.opinion + content.balance.pacts.releaseOpinion, 0, 1);
  return { ok: true };
}

// --- Per tick ----------------------------------------------------------------------------------------

/** Intel sharing, sanction pressure, puppet tribute, puppet wars and puppets breaking free. */
export function updatePacts(state: GameState, content: Content, roll: () => number): void {
  const p = content.balance.pacts;
  const dt = yearsPerTick(state);
  for (const rel of state.relations) {
    if (rel.pacts.includes('intelSharing')) {
      const a = find(state, rel.a);
      const b = find(state, rel.b);
      if (a && b) {
        for (const [x, y] of [
          [a, b],
          [b, a],
        ] as const) {
          for (const [id, fresh] of Object.entries(y.intel.fresh)) {
            if (id === x.id) continue;
            const shared = fresh * p.intelShareFactor;
            if (shared > (x.intel.fresh[id] ?? 0)) x.intel.fresh[id] = shared;
          }
        }
      }
    }
    if (isSanctioned(state, rel.a, rel.b)) {
      rel.tension = clamp(rel.tension + p.sanctionTensionPerYear * dt, 0, 1);
    }
  }
  for (const nation of liveNations(state)) {
    if (!nation.overlord) continue;
    const lord = find(state, nation.overlord);
    if (!lord) {
      nation.overlord = null;
      continue;
    }
    const tribute = Math.min(
      Math.max(0, nation.resources.treasury),
      nation.lastTick.revenue * p.puppetTributeShare * dt,
    );
    nation.resources.treasury -= tribute;
    lord.resources.treasury += tribute;
    // A weak overlord, or an unhappy puppet, may be left behind.
    const weak = Math.max(0, 0.5 - lord.resources.stability);
    const unhappy = Math.max(0, 0.4 - nation.resources.stability);
    if (roll() < p.puppetBreakPerYear * dt * (1 + 4 * (weak + unhappy))) nation.overlord = null;
  }
  // A puppet fights its overlord's wars, where it can reach the enemy.
  for (const nation of liveNations(state)) {
    if (!nation.overlord) continue;
    const lord = find(state, nation.overlord);
    if (!lord) continue;
    for (const war of state.wars) {
      if (war.attacker !== lord.id && war.defender !== lord.id) continue;
      const enemyId = war.attacker === lord.id ? war.defender : war.attacker;
      if (enemyId === nation.id || warBetween(state, nation.id, enemyId)) continue;
      const enemy = find(state, enemyId);
      const link = relationOf(state, nation.id, enemyId);
      if (!enemy || !link || (link.border <= 0 && link.seaLinks <= 0)) continue;
      if (state.tick < link.truceUntil || link.treaty || enemy.overlord === lord.id) continue;
      startWar(state, nation, enemy, content, 'ally');
    }
  }
}
