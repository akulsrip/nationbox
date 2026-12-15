import type { Content, OperationDef, OperationId } from '../content/types';
import { liveNations } from './annex';
import { clamp01 } from '../core/math';
import { Rng } from '../core/rng';
import type { GameState, IntelRecord, NewsEntry, Nation, NationId } from '../state/types';
import { yearsPerTick } from './economy';
import { skillBalance } from './ministers';
import { BRANCH_IDS, nextTech, techCost } from './research';
import { assassinate } from './leaders';
import { pushNews } from './news';
import { armyStrength, relationOf } from './war';

export const OPERATION_IDS: readonly OperationId[] = [
  'gatherIntel',
  'stealTech',
  'sabotage',
  'fundRebels',
  'propaganda',
  'counterIntel',
];

export function operationDef(content: Content, id: OperationId): OperationDef {
  const def = content.intel.operations.find((o) => o.id === id);
  if (!def) throw new Error(`unknown operation ${id}`);
  return def;
}

/** Agent network (0..1) the nation has in a target nation. */
export function networkIn(nation: Nation, target: NationId): number {
  return nation.intel.network[target] ?? 0;
}

/** Counter-intelligence strength (0..0.9): funding plus recent counter operations. */
export function counterLevel(nation: Nation, content: Content): number {
  const b = content.balance.intel;
  return Math.min(0.9, nation.intel.counter + nation.intel.share * b.counterPerShare);
}

/**
 * How much `observer` knows about `target`, 0..1. Your own nation is fully known. Neighbours show a
 * little, treaty partners of high rank share much, and the rest comes from your agent network and
 * how recent the last gathered intel is. Used by the UI to fog exact numbers.
 */
export function knowledgeOf(
  state: Pick<GameState, 'relations'>,
  observer: Nation,
  target: Nation,
  content: Content,
): number {
  if (observer.id === target.id) return 1;
  const b = content.balance.intel;
  let floor = 0;
  const rel = state.relations.find(
    (r) => (r.a === observer.id && r.b === target.id) || (r.a === target.id && r.b === observer.id),
  );
  if (rel) {
    floor = b.neighbourKnowledge;
    if (rel.treaty) {
      const def = content.treaties.kinds.find((k) => k.id === rel.treaty?.kind);
      if (def && def.rank >= b.allyRank) floor = b.allyKnowledge;
    }
  }
  const earned =
    networkIn(observer, target.id) * b.networkKnowledgeWeight +
    (observer.intel.fresh[target.id] ?? 0) * b.freshKnowledgeWeight;
  return clamp01(Math.max(floor, earned));
}

/** What an observer believes about another nation: the truth blurred by what it does not know. */
export interface BelievedView {
  /** Same unit as armyStrength. */
  army: number;
  techLevel: number;
  stability: number;
  /** The knowledge (0..1) the picture is based on. */
  knowledge: number;
}

/**
 * The picture `observer` has of `target`. Exact for its own nation and at high knowledge; otherwise
 * the true value shifted by the standing error, which shrinks as knowledge grows. Rough army
 * strength is always visible, so its error band is narrower (beliefArmyShare).
 */
export function believedView(
  state: Pick<GameState, 'relations'>,
  observer: Nation,
  target: Nation,
  content: Content,
): BelievedView {
  const b = content.balance.intel;
  const k = knowledgeOf(state, observer, target, content);
  const army = armyStrength(target, content);
  if (k >= 0.9 || observer.id === target.id) {
    return {
      army,
      techLevel: target.techLevel,
      stability: target.resources.stability,
      knowledge: k,
    };
  }
  const err = observer.intel.error[target.id] ?? { army: 0, tech: 0, stability: 0 };
  const w = (1 - k) * b.beliefWidth;
  return {
    army: Math.max(0, army * (1 + err.army * w * b.beliefArmyShare)),
    techLevel: clamp01(target.techLevel + err.tech * w * b.beliefTechShare),
    stability: clamp01(target.resources.stability + err.stability * w * b.beliefStabilityShare),
    knowledge: k,
  };
}

/** Army strength of `nation` as `observer` sees it (the truth for its own nation). */
export function believedArmy(
  state: Pick<GameState, 'relations' | 'nations'>,
  observerId: NationId,
  nation: Nation,
  content: Content,
): number {
  const observer = state.nations.find((n) => n.id === observerId);
  return observer
    ? believedView(state, observer, nation, content).army
    : armyStrength(nation, content);
}

/** Probability that an operation succeeds (counterIntel always does). */
export function successChance(
  nation: Nation,
  target: Nation | null,
  def: OperationDef,
  content: Content,
): number {
  if (!def.needsTarget || !target) return 1;
  const b = content.balance.intel;
  const p =
    def.base +
    b.successNetworkWeight * networkIn(nation, target.id) +
    b.skillEffect * skillBalance(nation, 'intelligence') -
    b.successCounterWeight * counterLevel(target, content);
  return Math.min(0.95, Math.max(0.05, p));
}

/** Money an operation costs (share of yearly revenue). */
export function operationMoney(nation: Nation, def: OperationDef): number {
  return nation.lastTick.revenue * def.money;
}

/** The tech a theft would target: the next tech of one of the nation's branches that the target has. */
export function stealableTech(
  nation: Nation,
  target: Nation,
  content: Content,
): { branch: (typeof BRANCH_IDS)[number]; techId: string } | null {
  let best: { branch: (typeof BRANCH_IDS)[number]; techId: string; weight: number } | null = null;
  for (const branch of BRANCH_IDS) {
    const tech = nextTech(nation, branch, content);
    if (!tech || !target.research.techs.includes(tech.id)) continue;
    const weight = nation.research.priorities[branch];
    if (!best || weight > best.weight) best = { branch, techId: tech.id, weight };
  }
  return best ? { branch: best.branch, techId: best.techId } : null;
}

/** Why an operation cannot be started now, or null. */
export function cannotRun(
  state: GameState,
  nation: Nation,
  id: OperationId,
  targetId: NationId | undefined,
  content: Content,
): string | null {
  const def = content.intel.operations.find((o) => o.id === id);
  if (!def) return `unknown operation ${String(id)}`;
  if (state.tick < nation.intel.nextOpAt) return 'the agency needs time before the next operation';
  if (def.needsTarget) {
    const target = state.nations.find((n) => n.id === targetId);
    if (!target) return `unknown target ${String(targetId)}`;
    if (target.id === nation.id) return 'cannot target your own nation';
    if (networkIn(nation, target.id) < def.minNetwork) {
      return `needs a ${Math.round(def.minNetwork * 100)}% agent network there`;
    }
    if (id === 'stealTech' && !stealableTech(nation, target, content)) {
      return 'they have nothing you are ready to steal';
    }
  }
  if (nation.resources.politicalCapital < def.cost) return `needs ${def.cost} political capital`;
  if (nation.resources.treasury < operationMoney(nation, def)) return 'not enough money';
  return null;
}

function note(records: IntelRecord[], rec: IntelRecord, kept: number): void {
  records.push(rec);
  if (records.length > kept) records.splice(0, records.length - kept);
}

/** Run one operation (already validated with cannotRun). Mutates the state. */
export function runOperation(
  state: GameState,
  nation: Nation,
  id: OperationId,
  targetId: NationId | undefined,
  content: Content,
): void {
  const b = content.balance.intel;
  const def = operationDef(content, id);
  const dt = yearsPerTick(state);
  const target = def.needsTarget ? (state.nations.find((n) => n.id === targetId) ?? null) : null;
  const rng = Rng.fromSeed('intelop', state.seed, state.tick, nation.id, id, targetId ?? '-');
  nation.resources.politicalCapital -= def.cost;
  nation.resources.treasury -= operationMoney(nation, def);
  nation.intel.nextOpAt = state.tick + Math.ceil(b.cooldownYears / dt);

  let planted: NewsEntry | null = null;
  const success = rng.next() < successChance(nation, target, def, content);
  let text = '';
  if (!target) {
    nation.intel.counter = Math.min(1, nation.intel.counter + b.counterOpBoost);
    text = 'Foreign agents hunted at home.';
  } else if (!success) {
    nation.intel.network[target.id] = Math.max(
      0,
      networkIn(nation, target.id) * (1 - b.failureNetworkLoss),
    );
    text = 'The operation failed.';
  } else if (id === 'gatherIntel') {
    nation.intel.fresh[target.id] = 1;
    const err = nation.intel.error[target.id];
    if (err) {
      err.army *= b.gatherSharpen;
      err.tech *= b.gatherSharpen;
      err.stability *= b.gatherSharpen;
    }
    nation.intel.network[target.id] = clamp01(networkIn(nation, target.id) + 0.05);
    text = 'Fresh reports on their armies, tech and finances.';
  } else if (id === 'stealTech') {
    const steal = stealableTech(nation, target, content);
    const tech = content.techs.find((t) => t.id === steal?.techId);
    if (steal && tech) {
      nation.research.progress[steal.branch] +=
        techCost(state, nation, tech, content) * b.stealFraction;
      text = `Plans for ${tech.label} copied.`;
    }
  } else if (id === 'assassinate') {
    assassinate(state, target, rng, content);
    text = 'Their leader is dead.';
  } else if (id === 'sabotage') {
    target.resources.industry.civilian *= 1 - b.sabotageIndustry;
    text = 'Civilian industry damaged.';
  } else if (id === 'propaganda') {
    const n = content.balance.newspaper;
    const line = rng.int(0, Math.max(0, content.newspaper.world.rumourLines.length - 1));
    planted = pushNews(
      state,
      {
        kind: 'rumour',
        nations: [target.id],
        subject: target.id,
        polarity: 'bad',
        detail: String(line),
        importance: 2,
        planted: nation.id,
      },
      content,
    );
    target.resources.stability = clamp01(target.resources.stability - n.propagandaStability);
    const ideo = target.factions.find((f) => f.id === 'ideological');
    if (ideo) ideo.approval = clamp01(ideo.approval - n.propagandaIdeological);
    text = 'A false story is out in the world press.';
  } else {
    target.resources.stability = clamp01(target.resources.stability - b.rebelsStability);
    const regional = target.factions.find((f) => f.id === 'regional');
    if (regional) regional.approval = clamp01(regional.approval - b.rebelsRegionalApproval);
    text = 'Opposition groups funded.';
  }

  let exposed = false;
  if (target) {
    const pExpose = !success
      ? b.exposeOnFailure
      : def.hostile
        ? b.exposeOnHostileSuccess
        : b.exposeOnGatherSuccess;
    exposed =
      rng.next() <
      Math.min(1, pExpose * (def.exposeFactor ?? 1) * (1 + counterLevel(target, content)));
  }
  if (target && exposed) {
    if (planted) planted.debunked = true;
    const scale = def.hostile ? 1 : 0.3;
    const rel = relationOf(state, nation.id, target.id);
    if (rel) {
      rel.tension = clamp01(rel.tension + b.incidentTension * scale);
      rel.opinion = clamp01(rel.opinion - b.incidentOpinion * scale);
      rel.trust = clamp01(rel.trust - b.incidentTrust * scale);
    }
    note(
      target.intel.incidents,
      { tick: state.tick, op: id, other: nation.id, success, exposed: true, note: def.name },
      b.logKept,
    );
  }
  note(
    nation.intel.log,
    { tick: state.tick, op: id, other: target?.id ?? null, success, exposed, note: text },
    b.logKept,
  );
}

/** Set agency funding and focus. Returns an error text or null. */
export function setIntel(
  state: GameState,
  nation: Nation,
  share: number,
  focus: NationId | null,
  content: Content,
): string | null {
  const b = content.balance.intel;
  if (!Number.isFinite(share) || share < 0 || share > b.maxShare) {
    return `intelligence share ${share} outside 0..${b.maxShare}`;
  }
  if (focus !== null && !state.nations.some((n) => n.id === focus && n.id !== nation.id)) {
    return `unknown focus ${String(focus)}`;
  }
  const changed = share !== nation.intel.share;
  if (changed) {
    if (nation.resources.politicalCapital < b.shareChangeCost) {
      return `needs ${b.shareChangeCost} political capital`;
    }
    nation.resources.politicalCapital -= b.shareChangeCost;
  }
  nation.intel.share = share;
  nation.intel.focus = focus;
  return null;
}

/** The AI's focus: the neighbour it feels most tension with (ties by id). */
function rivalOf(state: GameState, nation: Nation): NationId | null {
  let best: NationId | null = null;
  let bestTension = -1;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    if (rel.tension > bestTension) {
      bestTension = rel.tension;
      best = rel.a === nation.id ? rel.b : rel.a;
    }
  }
  return best;
}

/**
 * Per-tick agency upkeep for one nation: pay for the agency, grow agent networks (more in the focus
 * nation), let networks, fresh intel and counter-intelligence boosts fade.
 */
export function updateIntel(state: GameState, nation: Nation, content: Content): void {
  const b = content.balance.intel;
  const dt = yearsPerTick(state);
  const intel = nation.intel;
  if (nation.aiControlled) intel.focus = rivalOf(state, nation);

  const pay = Math.min(nation.resources.treasury, nation.lastTick.revenue * intel.share * dt);
  nation.resources.treasury -= pay;
  const funded =
    nation.lastTick.revenue * intel.share * dt > 0
      ? pay / (nation.lastTick.revenue * intel.share * dt)
      : 0;

  const others = liveNations(state).filter((n) => n.id !== nation.id);
  const focus =
    intel.focus !== null && others.some((n) => n.id === intel.focus) ? intel.focus : null;
  const rate =
    intel.share *
    b.pointsScale *
    funded *
    (1 + b.skillEffect * skillBalance(nation, 'intelligence'));
  for (const other of others) {
    const weight =
      focus === null
        ? 1 / others.length
        : other.id === focus
          ? b.focusShare
          : (1 - b.focusShare) / Math.max(1, others.length - 1);
    const n = networkIn(nation, other.id);
    const next = n + (rate * weight * (1 - n) - b.networkDecayPerYear * n) * dt;
    intel.network[other.id] = clamp01(next);
    const f = intel.fresh[other.id] ?? 0;
    intel.fresh[other.id] = Math.max(0, f - b.freshDecayPerYear * dt);
  }
  intel.counter = Math.max(0, intel.counter - b.counterDecayPerYear * dt);
  const rng = Rng.fromSeed('belief', state.seed, state.tick, nation.id);
  const walk = Math.sqrt(dt) * b.beliefDriftPerYear;
  for (const other of others) {
    const e = intel.error[other.id] ?? { army: 0, tech: 0, stability: 0 };
    const step = (v: number): number =>
      Math.min(
        1,
        Math.max(-1, v * (1 - b.beliefDecayPerYear * dt) + (rng.next() - 0.5) * 2 * walk * 0.3),
      );
    intel.error[other.id] = {
      army: step(e.army),
      tech: step(e.tech),
      stability: step(e.stability),
    };
  }
}

/** Share of hidden unrest the agency also suppresses as secret police (0 in democracies). */
export function secretPolice(nation: Nation, content: Content): number {
  const b = content.balance.intel;
  const kind = nation.government;
  const factor = kind === 'authoritarian' ? 1 : kind === 'monarchy' ? 0.5 : 0;
  return Math.min(b.secretPoliceCap, nation.intel.share * b.secretPolicePerShare) * factor;
}
