import type { Content } from '../content/types';
import type { BudgetShares, GameState, Nation, NationId, Relation } from '../state/types';
import { BUDGET_CATEGORIES } from '../state/types';
import { Rng } from '../core/rng';
import { dealMaxTension } from '../systems/cultures';
import { MINISTRIES, replaceMinister } from '../systems/ministers';
import { BRANCH_IDS } from '../systems/research';
import { cannotStartProgramme, cannotStrike, launchStrike } from '../systems/nuclear';
import type { BranchId, TreatyKind } from '../content/types';
import { annexCost, annexPuppet, cannotAnnexByWar } from '../systems/annex';
import {
  relationOf,
  cannotDeclare,
  declarationCost,
  enemyOf,
  makePeace,
  objectiveCandidates,
  peaceAcceptable,
  warScore,
  startWar,
} from '../systems/war';
import {
  TREATY_KINDS,
  breakTreaty,
  evaluateTreaty,
  joinOptions,
  joinWar,
  ratifies,
  signTreaty,
  treatyDef,
} from '../systems/diplomacy';
import { cannotRun, runOperation, setIntel } from '../systems/intel';
import { cannotIssue, issueDecree } from '../systems/decrees';
import { issueBonds, optionBlocked, repayBonds } from '../systems/debt';
import {
  cannotDeclareEmergency,
  cannotSelfCoup,
  declareEmergency,
  emergencyCost,
  endEmergency,
  selfCoup,
} from '../systems/powers';
import {
  applyRevolutionCounter,
  cannotCounterRevolution,
  revolutionCost,
} from '../systems/revolution';
import { build, cancelBuild } from '../systems/construction';
import { setOwnership } from '../systems/ownership';
import { answerPactOffer } from '../systems/offers';
import { applyOppositionAction } from '../systems/opposition';
import {
  cancelContract,
  cancelPact,
  issueUltimatum,
  proposeContract,
  proposePact,
  releasePuppet,
  setSanction,
} from '../systems/pacts';
import { applyOption, eventTemplate } from '../systems/events';
import { evaluateLaw } from '../systems/parliament';
import { LAW_CATEGORY_IDS, lawCategory } from '../systems/laws';
import { yearsPerTick } from '../systems/economy';
import { applyCounter, cannotCounter, counterCost } from '../systems/coups';
import type { Action, ProposeLawAction } from './types';

export type ActionResult = { ok: true } | { ok: false; reason: string };

/** Validate and apply one action to a (mutable, already cloned) state. */
export function applyAction(state: GameState, action: Action, content: Content): ActionResult {
  const nation = state.nations.find((n) => n.id === action.nationId);
  if (!nation) return { ok: false, reason: `unknown nation ${action.nationId}` };
  switch (action.type) {
    case 'setBudget':
      return setBudget(nation, action.budget, content);
    case 'setTaxRate':
      return setTaxRate(nation, action.taxRate, content);
    case 'proposeTradeDeal':
      return proposeTradeDeal(state, nation, action.target, content);
    case 'setTitlePreset': {
      if (!content.titles.some((p) => p.id === action.preset)) {
        return { ok: false, reason: `unknown title preset ${action.preset}` };
      }
      nation.titlePreset = action.preset;
      return { ok: true };
    }
    case 'setResearchPriorities': {
      const next = {} as Record<BranchId, number>;
      let total = 0;
      for (const b of BRANCH_IDS) {
        const v = action.priorities[b];
        if (!Number.isFinite(v) || v < 0)
          return { ok: false, reason: `invalid ${b} priority ${v}` };
        next[b] = v;
        total += v;
      }
      if (total <= 0) return { ok: false, reason: 'priorities sum to zero' };
      const paid = spendPoliticalCapital(nation, content.balance.research.priorityChangeCost);
      if (!paid.ok) return paid;
      for (const b of BRANCH_IDS) nation.research.priorities[b] = next[b] / total;
      return { ok: true };
    }
    case 'setMinister': {
      if (!MINISTRIES.includes(action.ministry)) {
        return { ok: false, reason: `unknown ministry ${String(action.ministry)}` };
      }
      const x = content.balance.ministers;
      const paid = spendPoliticalCapital(nation, x.changeCost);
      if (!paid.ok) return paid;
      const rng = Rng.fromSeed('minister', state.seed, state.tick, nation.id, action.ministry);
      const old = replaceMinister(state, nation, action.ministry, rng, content);
      const faction = nation.factions.find((f) => f.id === old.faction);
      if (faction) faction.approval = Math.max(0, faction.approval - x.dismissFactionAnger);
      return { ok: true };
    }
    case 'declareWar': {
      const target = state.nations.find((n) => n.id === action.target);
      if (!target) return { ok: false, reason: `unknown nation ${action.target}` };
      const why = cannotDeclare(state, nation, target, content);
      if (why) return { ok: false, reason: why };
      nation.resources.politicalCapital -= declarationCost(state, nation, target, content);
      const treatyRel = relationOf(state, nation.id, target.id);
      if (treatyRel?.treaty) breakTreaty(nation, treatyRel, content, true);
      startWar(state, nation, target, content);
      return { ok: true };
    }
    case 'setFrontOrders': {
      const war = state.wars.find((w) => w.id === action.warId);
      if (!war || (war.attacker !== nation.id && war.defender !== nation.id)) {
        return { ok: false, reason: `no such war ${action.warId}` };
      }
      if (!['hold', 'defend', 'advance'].includes(action.stance)) {
        return { ok: false, reason: `unknown stance ${String(action.stance)}` };
      }
      if (
        action.objective !== null &&
        !objectiveCandidates(state, war, nation.id, content).includes(action.objective)
      ) {
        return { ok: false, reason: `province ${action.objective} is not on the front` };
      }
      const side = war.attacker === nation.id ? 'attacker' : 'defender';
      war.orders[side] = {
        ...war.orders[side],
        stance: action.stance,
        objective: action.objective,
      };
      return { ok: true };
    }
    case 'proposePeace': {
      const war = state.wars.find((w) => w.id === action.warId);
      if (!war || (war.attacker !== nation.id && war.defender !== nation.id)) {
        return { ok: false, reason: `no such war ${action.warId}` };
      }
      const paid = spendPoliticalCapital(nation, content.balance.war.peaceCost);
      if (!paid.ok) return paid;
      if (!peaceAcceptable(state, war, nation.id, content)) {
        nation.resources.politicalCapital += content.balance.war.peaceCost;
        return { ok: false, reason: 'the enemy refuses peace' };
      }
      let terms = action.terms;
      if (terms) {
        const winnerId =
          warScore(state, war, nation.id) >= content.balance.war.peace.winScore ? nation.id : null;
        if (winnerId === null) {
          terms = undefined;
        } else if (terms === 'annex') {
          const why = cannotAnnexByWar(state, war, nation.id, content);
          const loser = state.nations.find((n) => n.id === enemyOf(war, nation.id)) as Nation;
          const cost = annexCost(nation, loser, content);
          if (why || nation.resources.politicalCapital < cost) {
            nation.resources.politicalCapital += content.balance.war.peaceCost;
            return { ok: false, reason: why ?? `annexing needs ${cost} political capital` };
          }
          nation.resources.politicalCapital -= cost;
        }
      }
      makePeace(state, war, content, terms);
      return { ok: true };
    }
    case 'proposeTreaty':
      return proposeTreaty(state, nation, action.target, action.kind, content);
    case 'breakTreaty': {
      const rel = relationOf(state, nation.id, action.target);
      if (!rel?.treaty) return { ok: false, reason: 'no treaty in force' };
      breakTreaty(nation, rel, content, false);
      return { ok: true };
    }
    case 'answerTreaty': {
      const offer = nation.diplomacy.offers.find((o) => o.uid === action.uid);
      if (!offer) return { ok: false, reason: `no treaty offer ${action.uid}` };
      nation.diplomacy.offers = nation.diplomacy.offers.filter((o) => o.uid !== offer.uid);
      const from = state.nations.find((n) => n.id === offer.from);
      if (!action.accept || !from) return { ok: true };
      const rel = relationOf(state, nation.id, offer.from);
      const def = treatyDef(content, offer.kind);
      if (!rel || (rel.treaty && treatyDef(content, rel.treaty.kind).rank >= def.rank)) {
        return { ok: false, reason: 'an equal or stronger treaty is already in force' };
      }
      if (!ratifies(nation, offer.kind, content).passes) {
        return { ok: false, reason: 'parliament would not ratify it' };
      }
      signTreaty(state, from, nation, offer.kind, content);
      return { ok: true };
    }
    case 'joinWar': {
      const enemy = state.nations.find((n) => n.id === action.enemy);
      if (!enemy) return { ok: false, reason: `unknown nation ${action.enemy}` };
      if (!joinOptions(state, nation, content).some((o) => o.enemy === enemy.id)) {
        return { ok: false, reason: 'no treaty obliges you to fight that nation' };
      }
      joinWar(state, nation, enemy, content);
      return { ok: true };
    }
    case 'resolveEvent': {
      const pending = nation.events.pending.find((e) => e.uid === action.uid);
      if (!pending) return { ok: false, reason: `no pending event ${action.uid}` };
      const option = eventTemplate(content, pending.template).options.find(
        (o) => o.id === action.option,
      );
      if (!option) return { ok: false, reason: `unknown option ${action.option}` };
      if (nation.resources.politicalCapital < option.cost) {
        return { ok: false, reason: `needs ${option.cost} political capital` };
      }
      const blocked = optionBlocked(state, nation, option, content);
      if (blocked) return { ok: false, reason: blocked };
      applyOption(state, nation, pending, option, content, false);
      return { ok: true };
    }
    case 'campaign':
    case 'exposeScandal':
    case 'opposeLaw':
    case 'strikeDeal':
    case 'callConfidenceVote':
      return applyOppositionAction(state, action, content);
    case 'issueDecree': {
      const why = cannotIssue(state, nation, action.decree, content);
      if (why) return { ok: false, reason: why };
      issueDecree(state, nation, action.decree, content);
      return { ok: true };
    }
    case 'proposeLaw':
      return proposeLaw(state, nation, action, content);
    case 'setIntel': {
      const err = setIntel(state, nation, action.share, action.focus, content);
      return err ? { ok: false, reason: err } : { ok: true };
    }
    case 'runOperation': {
      const why = cannotRun(state, nation, action.op, action.target, content);
      if (why) return { ok: false, reason: why };
      runOperation(state, nation, action.op, action.target, content);
      return { ok: true };
    }
    case 'setEmbargo':
      return setEmbargo(state, nation, action.target, action.on, content);
    case 'setAirMission': {
      const war = state.wars.find((w) => w.id === action.warId);
      if (!war || (war.attacker !== nation.id && war.defender !== nation.id)) {
        return { ok: false, reason: `no such war ${action.warId}` };
      }
      if (action.mission !== 'support' && action.mission !== 'bomb') {
        return { ok: false, reason: `unknown air mission ${String(action.mission)}` };
      }
      war.orders[war.attacker === nation.id ? 'attacker' : 'defender'].airMission = action.mission;
      return { ok: true };
    }
    case 'setOccupationPolicy': {
      if (!['lenient', 'standard', 'strict'].includes(action.policy)) {
        return { ok: false, reason: `unknown occupation policy ${String(action.policy)}` };
      }
      if (action.policy === nation.occupationPolicy) return { ok: true };
      const paid = spendPoliticalCapital(nation, content.balance.war.occupation.policyChangeCost);
      if (!paid.ok) return paid;
      nation.occupationPolicy = action.policy;
      return { ok: true };
    }
    case 'build':
      return build(state, nation, action.province, action.kind, content);
    case 'cancelBuild':
      return cancelBuild(nation, action.province, content);
    case 'answerOffer':
      return answerPactOffer(state, nation, action.uid, action.accept, content);
    case 'setOwnership':
      return setOwnership(state, nation, action.sector, action.level, content);
    case 'startNuclearProgramme': {
      const why = cannotStartProgramme(nation);
      if (why) return { ok: false, reason: why };
      const paid = spendPoliticalCapital(nation, content.balance.nuclear.programmeCost);
      if (!paid.ok) return paid;
      nation.nuclear.programme = true;
      return { ok: true };
    }
    case 'launchStrike': {
      const why = cannotStrike(state, nation, action.warId, action.province, content);
      if (why) return { ok: false, reason: why };
      launchStrike(state, nation, action.warId, action.province, content);
      return { ok: true };
    }
    case 'appointGeneral': {
      const war = state.wars.find((w) => w.id === action.warId);
      if (!war) return { ok: false, reason: `unknown war ${action.warId}` };
      const side =
        war.attacker === nation.id ? 'attacker' : war.defender === nation.id ? 'defender' : null;
      if (side === null) return { ok: false, reason: 'not in that war' };
      if (!nation.generals.some((g) => g.id === action.generalId)) {
        return { ok: false, reason: `unknown general ${action.generalId}` };
      }
      for (const w of state.wars) {
        if (w === war) continue;
        if (
          (w.attacker === nation.id && w.commanders.attacker === action.generalId) ||
          (w.defender === nation.id && w.commanders.defender === action.generalId)
        ) {
          return { ok: false, reason: 'that general already commands in another war' };
        }
      }
      war.commanders[side] = action.generalId;
      return { ok: true };
    }
    case 'fireGeneral': {
      if (!nation.generals.some((g) => g.id === action.generalId)) {
        return { ok: false, reason: `unknown general ${action.generalId}` };
      }
      const paid = spendPoliticalCapital(nation, content.balance.generals.fireCost);
      if (!paid.ok) return paid;
      nation.generals = nation.generals.filter((g) => g.id !== action.generalId);
      for (const w of state.wars) {
        if (w.attacker === nation.id && w.commanders.attacker === action.generalId)
          w.commanders.attacker = null;
        if (w.defender === nation.id && w.commanders.defender === action.generalId)
          w.commanders.defender = null;
      }
      const mil = nation.factions.find((f) => f.id === 'military');
      if (mil) mil.approval = Math.max(0, mil.approval - content.balance.generals.fireApproval);
      return { ok: true };
    }
    case 'counterCoup': {
      if (!['arrest', 'appease', 'sweep'].includes(action.measure)) {
        return { ok: false, reason: `unknown measure ${String(action.measure)}` };
      }
      const why = cannotCounter(state, nation, action.measure, content);
      if (why) return { ok: false, reason: why };
      const paid = spendPoliticalCapital(nation, counterCost(action.measure, content));
      if (!paid.ok) return paid;
      applyCounter(state, nation, action.measure, content);
      return { ok: true };
    }
    case 'declareEmergency': {
      const why = cannotDeclareEmergency(state, nation, content);
      if (why) return { ok: false, reason: why };
      const paid = spendPoliticalCapital(nation, emergencyCost(nation, content));
      if (!paid.ok) return paid;
      return declareEmergency(state, nation, content);
    }
    case 'endEmergency': {
      if (!nation.emergency) return { ok: false, reason: 'no emergency powers in force' };
      endEmergency(state, nation);
      return { ok: true };
    }
    case 'selfCoup': {
      const why = cannotSelfCoup(nation, content);
      if (why) return { ok: false, reason: why };
      const paid = spendPoliticalCapital(nation, content.balance.powers.selfCoupCost);
      if (!paid.ok) return paid;
      return selfCoup(state, nation, action.regime ?? 'personal', content);
    }
    case 'setRegime': {
      if (nation.government !== 'authoritarian') {
        return { ok: false, reason: 'only an authoritarian state has a regime' };
      }
      if (!['personal', 'oneParty'].includes(action.regime)) {
        return { ok: false, reason: `unknown regime ${String(action.regime)}` };
      }
      if (nation.regime === action.regime) return { ok: false, reason: 'already in force' };
      const b = content.balance.authoritarianism;
      const free = (state.tick - nation.regimeSince) * yearsPerTick(state) <= 1;
      if (!free) {
        const paid = spendPoliticalCapital(nation, b.setRegimeCost);
        if (!paid.ok) return paid;
        nation.regimeSince = state.tick;
      }
      nation.regime = action.regime;
      return { ok: true };
    }
    case 'counterRevolution': {
      if (!['concede', 'crackdown', 'reform'].includes(action.measure)) {
        return { ok: false, reason: `unknown measure ${String(action.measure)}` };
      }
      const why = cannotCounterRevolution(nation, action.measure, content);
      if (why) return { ok: false, reason: why };
      const paid = spendPoliticalCapital(nation, revolutionCost(action.measure, content));
      if (!paid.ok) return paid;
      applyRevolutionCounter(state, nation, action.measure, content);
      return { ok: true };
    }
    case 'setRebelPolicy': {
      if (!['tolerate', 'suppress', 'concede'].includes(action.policy)) {
        return { ok: false, reason: `unknown rebel policy ${String(action.policy)}` };
      }
      nation.rebelPolicy = action.policy;
      return { ok: true };
    }
    case 'proposePact':
      return proposePact(state, nation, action.target, action.pact, content);
    case 'cancelPact':
      return cancelPact(state, nation, action.target, action.pact, content);
    case 'proposeContract':
      return proposeContract(
        state,
        nation,
        action.target,
        {
          resource: action.resource,
          amount: action.amount,
          years: action.years,
          sells: action.sells,
        },
        content,
      );
    case 'cancelContract':
      return cancelContract(state, nation, action.id, content);
    case 'setSanction':
      return setSanction(state, nation, action.target, action.on, content);
    case 'issueUltimatum':
      return issueUltimatum(state, nation, action.target, action.demand, content);
    case 'annexPuppet':
      return annexPuppet(state, nation, action.target, content);
    case 'releasePuppet':
      return releasePuppet(state, nation, action.target, content);
    case 'issueBonds':
      return issueBonds(state, nation, action.amount, content);
    case 'repayBonds':
      return repayBonds(nation, action.amount);
    case 'setTariff': {
      const m = content.balance.market;
      if (!Number.isFinite(action.rate) || action.rate < 0 || action.rate > m.maxTariff) {
        return { ok: false, reason: `tariff must be between 0 and ${m.maxTariff}` };
      }
      if (action.rate > nation.tariff) {
        const paid = spendPoliticalCapital(nation, m.tariffCost);
        if (!paid.ok) return paid;
      }
      nation.tariff = action.rate;
      return { ok: true };
    }
  }
}

/** Years since a law category last changed. */
export function yearsSinceLawChange(
  state: Pick<GameState, 'tick' | 'config'>,
  nation: Nation,
  category: ProposeLawAction['category'],
): number {
  return (state.tick - nation.laws[category].since) * yearsPerTick(state);
}

function proposeLaw(
  state: GameState,
  nation: Nation,
  a: ProposeLawAction,
  content: Content,
): ActionResult {
  if (!LAW_CATEGORY_IDS.includes(a.category)) {
    return { ok: false, reason: `unknown law category ${String(a.category)}` };
  }
  const def = lawCategory(content, a.category);
  const target = def.levels[a.level];
  if (!Number.isInteger(a.level) || !target)
    return { ok: false, reason: `unknown level ${a.level}` };
  const law = nation.laws[a.category];
  if (law.level === a.level) return { ok: false, reason: 'already in force' };
  const b = content.balance.laws;
  if (yearsSinceLawChange(state, nation, a.category) < b.minYearsBetweenChanges) {
    return { ok: false, reason: 'this law was changed too recently' };
  }
  const concession = a.concession ?? null;
  if (concession !== null && !nation.factions.some((f) => f.id === concession)) {
    return { ok: false, reason: `unknown faction ${String(concession)}` };
  }
  const cost = target.cost + (concession !== null ? b.concessionCost : 0);
  if (nation.resources.politicalCapital < cost) {
    return { ok: false, reason: `needs ${cost} political capital` };
  }
  const vote = evaluateLaw(nation, a.category, a.level, concession, content);
  if (!vote.passes) {
    nation.resources.politicalCapital -= cost * b.failedCostShare;
    return { ok: false, reason: vote.reason };
  }
  nation.resources.politicalCapital -= cost;
  for (const q of vote.parties) {
    const f = nation.factions.find((x) => x.id === q.faction);
    if (!f) continue;
    if (concession === q.faction) f.approval = Math.min(1, f.approval + b.concessionApproval);
    else if (vote.rule !== 'vote' && q.position === 'against') {
      f.approval = Math.max(0, f.approval - b.imposedApprovalHit);
    }
  }
  nation.laws[a.category] = { level: a.level, from: law.level, since: state.tick };
  return { ok: true };
}

function proposeTreaty(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  kind: TreatyKind,
  content: Content,
): ActionResult {
  const target = state.nations.find((n) => n.id === targetId);
  if (!target) return { ok: false, reason: `unknown nation ${targetId}` };
  if (!TREATY_KINDS.includes(kind)) return { ok: false, reason: `unknown treaty ${String(kind)}` };
  const def = treatyDef(content, kind);
  const ev = evaluateTreaty(state, nation.id, target.id, kind, content);
  if (ev.blocked) return { ok: false, reason: ev.blocked };
  if (nation.resources.politicalCapital < def.cost) {
    return { ok: false, reason: `needs ${def.cost} political capital` };
  }
  const refuse = (reason: string): ActionResult => {
    nation.resources.politicalCapital -= def.cost * content.balance.diplomacy.failedCostShare;
    return { ok: false, reason };
  };
  if (!ratifies(nation, kind, content).passes) return refuse('your parliament would not ratify it');
  if (!target.aiControlled) {
    if (target.diplomacy.offers.some((o) => o.from === nation.id && o.kind === kind)) {
      return { ok: false, reason: 'an offer is already waiting' };
    }
    nation.resources.politicalCapital -= def.cost;
    target.diplomacy.offers.push({
      uid: target.diplomacy.nextOfferUid,
      from: nation.id,
      kind,
      since: state.tick,
    });
    target.diplomacy.nextOfferUid += 1;
    return { ok: true };
  }
  if (!ev.accepts) return refuse('they refuse');
  if (!ratifies(target, kind, content).passes)
    return refuse('their parliament would not ratify it');
  nation.resources.politicalCapital -= def.cost;
  signTreaty(state, nation, target, kind, content);
  return { ok: true };
}

function spendPoliticalCapital(nation: Nation, cost: number): ActionResult {
  if (nation.resources.politicalCapital < cost) {
    return { ok: false, reason: `needs ${cost} political capital` };
  }
  nation.resources.politicalCapital -= cost;
  return { ok: true };
}

function setBudget(nation: Nation, budget: BudgetShares, content: Content): ActionResult {
  let total = 0;
  for (const c of BUDGET_CATEGORIES) {
    const v = budget[c];
    if (!Number.isFinite(v) || v < 0) return { ok: false, reason: `invalid ${c} share ${v}` };
    total += v;
  }
  const max = content.balance.economy.maxBudgetTotal;
  if (total > max + 0.01) {
    return { ok: false, reason: `budget lines add up to ${total}, more than ${max} of revenue` };
  }
  const paid = spendPoliticalCapital(nation, content.balance.politics.budgetChangeCost);
  if (!paid.ok) return paid;
  nation.policy.budget = {
    military: budget.military,
    welfare: budget.welfare,
    infrastructure: budget.infrastructure,
    research: budget.research,
  };
  return { ok: true };
}

function setTaxRate(nation: Nation, taxRate: number, content: Content): ActionResult {
  const { minTaxRate, maxTaxRate } = content.balance.economy;
  if (!Number.isFinite(taxRate) || taxRate < minTaxRate || taxRate > maxTaxRate) {
    return { ok: false, reason: `tax rate ${taxRate} outside ${minTaxRate}..${maxTaxRate}` };
  }
  const paid = spendPoliticalCapital(nation, content.balance.politics.taxChangeCost);
  if (!paid.ok) return paid;
  nation.policy.taxRate = taxRate;
  return { ok: true };
}

function findRelation(state: GameState, a: NationId, b: NationId): Relation | undefined {
  return state.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

function proposeTradeDeal(
  state: GameState,
  nation: Nation,
  target: NationId,
  content: Content,
): ActionResult {
  const rel = findRelation(state, nation.id, target);
  if (!rel) return { ok: false, reason: `${target} is not a neighbour` };
  if (rel.embargo !== null) return { ok: false, reason: 'embargo in force' };
  if (rel.deal) return { ok: false, reason: 'deal already in force' };
  const m = content.balance.market;
  const other = state.nations.find((n) => n.id === target);
  const maxTension = other ? dealMaxTension(nation, other, content, rel.grudge) : m.dealMaxTension;
  if (rel.tension > maxTension) {
    return { ok: false, reason: `tension ${rel.tension.toFixed(2)} too high for a deal` };
  }
  const paid = spendPoliticalCapital(nation, m.dealCost);
  if (!paid.ok) return paid;
  rel.deal = true;
  return { ok: true };
}

function setEmbargo(
  state: GameState,
  nation: Nation,
  target: NationId,
  on: boolean,
  content: Content,
): ActionResult {
  const rel = findRelation(state, nation.id, target);
  if (!rel) return { ok: false, reason: `${target} is not a neighbour` };
  if (!on) {
    if (rel.embargo !== nation.id) return { ok: false, reason: 'no embargo of yours to lift' };
    rel.embargo = null;
    return { ok: true };
  }
  if (rel.embargo !== null) return { ok: false, reason: 'embargo already in force' };
  const paid = spendPoliticalCapital(nation, content.balance.market.embargoCost);
  if (!paid.ok) return paid;
  rel.embargo = nation.id;
  rel.deal = false;
  return { ok: true };
}
