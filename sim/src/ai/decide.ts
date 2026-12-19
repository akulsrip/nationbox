import { regimeForIdeology } from '../systems/regime';
import { annexCost, liveNations } from '../systems/annex';
import { netPerYear } from '../systems/cash';
import {
  cannotDeclareEmergency,
  cannotSelfCoup,
  emergencyCost,
  selfCoupChance,
} from '../systems/powers';
import { cannotCounterRevolution, revolutionCost } from '../systems/revolution';
import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import type {
  BudgetCategory,
  BuildingKind,
  BudgetShares,
  GameState,
  Nation,
  NationId,
  PendingEvent,
  RebelPolicy,
} from '../state/types';
import { BUDGET_CATEGORIES, SECTORS, TRADED } from '../state/types';
import type { Action } from '../actions/types';
import type { BranchId, Content, DecreeDef, OperationId } from '../content/types';
import { generalRisk, generalScore } from '../systems/generals';
import {
  cannotStartProgramme,
  cannotStrike,
  deterrenceOf,
  publiclyNuclear,
  strikeTarget,
  warheadCount,
} from '../systems/nuclear';
import { cannotIssue, decreeCost, decreeDef } from '../systems/decrees';
import { borrowRoom, creditRating, optionBlocked } from '../systems/debt';
import { cannotCounter, counterCost } from '../systems/coups';
import { claimedShare, dealMaxTension } from '../systems/cultures';
import { BRANCH_IDS, nextTech } from '../systems/research';
import { yearsSinceLawChange } from '../actions/apply';
import { LAW_CATEGORY_IDS, lawCategory } from '../systems/laws';
import {
  believedArmy,
  believedView,
  cannotRun,
  counterLevel,
  knowledgeOf,
  operationDef,
  successChance,
} from '../systems/intel';
import { evaluateTreaty, joinOptions, ratifies, treatyDef } from '../systems/diplomacy';
import { eventTemplate } from '../systems/events';
import { evaluateLaw } from '../systems/parliament';
import { conscriptionShare, yearsPerTick } from '../systems/economy';
import { annualDemand } from '../systems/resources';
import { buildCost, buildReturn, cannotBuild } from '../systems/construction';
import { LEVELS, cannotSetOwnership, stepPrice } from '../systems/ownership';
import { debtOf, proximity } from '../systems/market';
import { airShare, partisanLoad } from '../systems/fleets';
import { rebelProvinces } from '../systems/rebels';
import {
  cannotContract,
  cannotUltimatum,
  contractableAmount,
  evaluatePact,
} from '../systems/pacts';
import type { Demand } from '../systems/pacts';
import {
  armyStrength,
  cannotDeclare,
  casusBelliAgainst,
  declarationCost,
  enemyOf,
  objectiveCandidates,
  peaceAcceptable,
  warBetween,
  warScore,
  warsOf,
  calmYears,
} from '../systems/war';
import type { DecisionRecord, Reason } from './types';

export interface AiOutput {
  actions: Action[];
  decisions: DecisionRecord[];
}

interface Option {
  choice: string;
  reasons: Reason[];
  action?: Action;
  /** The option wants political capital the nation does not have yet: other spending waits. */
  saving?: boolean;
}

const HOLD_BIAS = 0.08;

/** The AI never lets agriculture fall below this share of research. */
const AGRICULTURE_FLOOR = 0.15;

/** The share of research each branch is aimed at by the AI (the rest follows needs). */
const RESEARCH_TARGET: Record<BranchId, number> = {
  agriculture: 0.26,
  industry: 0.22,
  extraction: 0.2,
  science: 0.2,
  military: 0.08,
  air: 0.03,
  naval: 0.02,
  nuclear: 0.02,
};

function score(reasons: readonly Reason[]): number {
  let total = 0;
  for (const r of reasons) total += r.contribution;
  return total;
}

/** Is it this nation's turn to think? Monthly cadence, staggered by nation index. */
export function aiActsThisTick(state: GameState, index: number): boolean {
  const daysPerTick = state.config.tickLength === 'week' ? 7 : 1;
  const interval = Math.max(1, Math.round(30 / daysPerTick));
  return (state.tick + index) % interval === 0;
}

/**
 * PLACEHOLDER utility AI. Each month a nation picks one budget shift (or holds) and one tax
 * change (or holds). Every option is scored as a sum of named reasons; the winner's top reasons
 * are logged. Randomness comes from a stream derived from (seed, tick, nation), so decisions never
 * disturb the world RNG and are reproducible after a save/load.
 */
export function decide(state: GameState, nationId: NationId, content: Content): AiOutput {
  const nation = state.nations.find((n) => n.id === nationId);
  if (!nation) throw new Error(`Unknown nation ${nationId}`);
  const rng = Rng.fromSeed('ai', state.seed, state.tick, nationId);
  const out: AiOutput = { actions: [], decisions: [] };

  // War comes first: it needs the most political capital, and a nation that wants one saves up.
  const warPick = pick(
    state,
    nation,
    'war',
    warOptions(state, nation, content, rng, nation.resources.politicalCapital),
    content,
  );
  const warCost =
    warPick.action?.type === 'declareWar'
      ? declarationCost(
          state,
          nation,
          state.nations.find(
            (n) => n.id === (warPick.action as { target: string }).target,
          ) as Nation,
          content,
        )
      : warPick.action?.type === 'proposePeace'
        ? content.balance.war.peaceCost
        : warPick.action?.type === 'setOccupationPolicy'
          ? content.balance.war.occupation.policyChangeCost
          : 0;
  // A hard-line leader in a crisis saves up for emergency powers instead of spending on routine things.
  const crisisSaving = savingForEmergency(state, nation, content);
  const pcStart = warPick.saving || crisisSaving ? 0 : nation.resources.politicalCapital - warCost;
  // The budget is only reconsidered every third month (staggered by nation).
  const monthsPerTurn = Math.max(1, Math.round(30 / (state.config.tickLength === 'week' ? 7 : 1)));
  const nationIndex = state.nations.findIndex((n) => n.id === nation.id);
  const budgetTurn = Math.floor((state.tick + nationIndex) / monthsPerTurn) % 3 === 0;
  const budgetPick = pick(
    state,
    nation,
    'budget',
    budgetOptions(state, nation, content, rng, budgetTurn ? pcStart : 0),
    content,
  );
  // Political capital left for the tax decision after any budget change this turn.
  const pcLeft = pcStart - (budgetPick.action ? content.balance.politics.budgetChangeCost : 0);
  const taxPick = pick(state, nation, 'tax', taxOptions(nation, content, rng, pcLeft), content);
  const pcAfterTax = pcLeft - (taxPick.action ? content.balance.politics.taxChangeCost : 0);
  const tradePick = pick(
    state,
    nation,
    'trade',
    tradeOptions(state, nation, content, rng, pcAfterTax),
    content,
  );
  const tradeCost =
    tradePick.action?.type === 'proposeTradeDeal'
      ? content.balance.market.dealCost
      : tradePick.action?.type === 'setEmbargo' && tradePick.action.on
        ? content.balance.market.embargoCost
        : tradePick.action?.type === 'setTariff' && tradePick.action.rate > nation.tariff
          ? content.balance.market.tariffCost
          : 0;
  const cabinetPick = pick(
    state,
    nation,
    'cabinet',
    cabinetOptions(nation, content, rng, pcAfterTax - tradeCost),
    content,
  );
  const pcAfterCabinet =
    pcAfterTax - tradeCost - (cabinetPick.action ? content.balance.ministers.changeCost : 0);
  const researchPick = pick(
    state,
    nation,
    'research',
    researchOptions(state, nation, content, rng, pcAfterCabinet),
    content,
  );
  const researchCost = researchPick.action ? content.balance.research.priorityChangeCost : 0;
  const lawPick = pick(
    state,
    nation,
    'law',
    lawOptions(
      state,
      nation,
      content,
      rng,
      // A minister change this turn shifts faction approval first, so the projected vote would be stale.
      cabinetPick.action ? 0 : pcAfterCabinet - researchCost,
      crisisSaving ? nation.resources.politicalCapital - warCost : undefined,
    ),
    content,
  );
  for (const picked of [
    warPick,
    budgetPick,
    taxPick,
    tradePick,
    cabinetPick,
    researchPick,
    lawPick,
  ]) {
    out.decisions.push(picked.record);
    if (picked.action) out.actions.push(picked.action);
  }
  const lawCost =
    lawPick.action && lawPick.action.type === 'proposeLaw'
      ? (lawCategory(content, lawPick.action.category).levels[lawPick.action.level]?.cost ?? 0)
      : lawPick.action?.type === 'declareEmergency'
        ? emergencyCost(nation, content)
        : lawPick.action?.type === 'selfCoup'
          ? content.balance.powers.selfCoupCost
          : lawPick.action?.type === 'counterRevolution'
            ? revolutionCost(lawPick.action.measure, content)
            : 0;
  const diplomacyPick = pick(
    state,
    nation,
    'diplomacy',
    diplomacyOptions(state, nation, content, rng, pcAfterCabinet - researchCost - lawCost),
    content,
  );
  out.decisions.push(diplomacyPick.record);
  if (diplomacyPick.action) out.actions.push(diplomacyPick.action);
  const diplomacyCost =
    diplomacyPick.action?.type === 'proposeTreaty'
      ? treatyDef(content, diplomacyPick.action.kind).cost
      : diplomacyPick.action?.type === 'joinWar'
        ? content.balance.diplomacy.joinCost
        : 0;
  const pcBeforeIntel = pcAfterCabinet - researchCost - lawCost - diplomacyCost;
  const intelPick = pick(
    state,
    nation,
    'intel',
    intelOptions(state, nation, content, rng, pcBeforeIntel),
    content,
  );
  out.decisions.push(intelPick.record);
  if (intelPick.action) out.actions.push(intelPick.action);
  const intelCost =
    intelPick.action?.type === 'runOperation'
      ? operationDef(content, intelPick.action.op).cost
      : intelPick.action?.type === 'setIntel'
        ? content.balance.intel.shareChangeCost
        : 0;
  const pcBeforeDecree = pcBeforeIntel - intelCost;
  const decreePick = pick(
    state,
    nation,
    'decree',
    decreeOptions(state, nation, content, rng, pcBeforeDecree),
    content,
  );
  out.decisions.push(decreePick.record);
  if (decreePick.action) out.actions.push(decreePick.action);
  const decreeSpent =
    decreePick.action?.type === 'issueDecree'
      ? decreeCost(nation, decreeDef(content, decreePick.action.decree) as DecreeDef)
      : 0;
  const generalPick = pick(
    state,
    nation,
    'general',
    generalOptions(state, nation, content, out.actions),
    content,
  );
  if (generalPick.action) {
    out.decisions.push(generalPick.record);
    out.actions.push(generalPick.action);
  }
  const nuclearPick = pick(
    state,
    nation,
    'nuclear',
    nuclearOptions(state, nation, content, rng, pcBeforeDecree - decreeSpent, out.actions),
    content,
  );
  if (nuclearPick.action) {
    out.decisions.push(nuclearPick.record);
    out.actions.push(nuclearPick.action);
  }
  const nuclearSpent =
    nuclearPick.action?.type === 'startNuclearProgramme'
      ? content.balance.nuclear.programmeCost
      : 0;
  const pcBeforePact = pcBeforeDecree - decreeSpent - nuclearSpent;
  const pactPick = pick(
    state,
    nation,
    'pact',
    pactOptions(state, nation, content, rng, pcBeforePact),
    content,
  );
  out.decisions.push(pactPick.record);
  // An ultimatum is moot if a war was declared on the same neighbour this very tick.
  const warDeclared = out.actions.some((a) => a.type === 'declareWar');
  // Nor if a treaty with the same neighbour was proposed this tick (a treaty forbids ultimatums).
  const treatyWith =
    diplomacyPick.action?.type === 'proposeTreaty' ? diplomacyPick.action.target : null;
  const pa =
    pactPick.action?.type === 'issueUltimatum' &&
    (warDeclared || pactPick.action.target === treatyWith)
      ? undefined
      : pactPick.action;
  if (pa) out.actions.push(pa);
  const pactCost = !pa
    ? 0
    : pa.type === 'proposePact'
      ? pa.pact === 'freeTrade'
        ? content.balance.pacts.freeTradeCost
        : content.balance.pacts.intelSharingCost
      : pa.type === 'proposeContract'
        ? content.balance.pacts.contractCost
        : pa.type === 'setSanction' && pa.on
          ? content.balance.pacts.sanctionCost
          : pa.type === 'issueUltimatum'
            ? content.balance.pacts.ultimatumCost
            : pa.type === 'annexPuppet'
              ? annexCost(nation, state.nations.find((n) => n.id === pa.target) as Nation, content)
              : 0;
  const buildPick = pick(
    state,
    nation,
    'build',
    [
      ...buildOptions(state, nation, content, rng),
      ...ownershipOptions(state, nation, content, rng, pcBeforePact - pactCost),
    ],
    content,
  );
  out.decisions.push(buildPick.record);
  if (buildPick.action) out.actions.push(buildPick.action);
  const debtPick = pick(state, nation, 'debt', debtOptions(state, nation, content, rng), content);
  out.decisions.push(debtPick.record);
  if (debtPick.action) out.actions.push(debtPick.action);
  const pcAfterBuild =
    pcBeforePact -
    pactCost -
    (buildPick.action?.type === 'setOwnership'
      ? content.balance.ownership.politicalCapitalCost
      : 0);
  let coupCost = 0;
  if (nation.conspiracy.stage > 0) {
    const coupPick = pick(
      state,
      nation,
      'coup',
      coupOptions(state, nation, content, rng, pcAfterBuild),
      content,
    );
    out.decisions.push(coupPick.record);
    if (coupPick.action) {
      out.actions.push(coupPick.action);
      if (coupPick.action.type === 'counterCoup')
        coupCost = counterCost(coupPick.action.measure, content);
    }
  }
  // Pending events: one decision each, spending what political capital is left.
  let pcForEvents =
    pcBeforePact -
    pactCost -
    coupCost -
    (buildPick.action?.type === 'setOwnership'
      ? content.balance.ownership.politicalCapitalCost
      : 0);
  for (const pending of nation.events.pending) {
    const eventPick = pick(
      state,
      nation,
      'event',
      eventOptions(state, nation, pending, content, rng, pcForEvents),
      content,
    );
    out.decisions.push(eventPick.record);
    const act = eventPick.action;
    if (act && act.type === 'resolveEvent') {
      out.actions.push(act);
      const tpl = eventTemplate(content, pending.template);
      pcForEvents -= tpl.options.find((o) => o.id === act.option)?.cost ?? 0;
    }
  }
  return out;
}

function pick(
  state: GameState,
  nation: Nation,
  kind: DecisionRecord['kind'],
  options: Option[],
  content: Content,
): { record: DecisionRecord; action: Action | undefined; saving: boolean } {
  const scored = options
    .map((o) => ({ ...o, score: score(o.reasons) }))
    .sort((a, b) => b.score - a.score || (a.choice < b.choice ? -1 : 1));
  const best = scored[0];
  if (!best) throw new Error('AI had no options');
  const reasons = [...best.reasons]
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, 3)
    .map((r) => ({ factor: r.factor, contribution: round(r.contribution) }));
  void content;
  return {
    action: best.action,
    saving: best.saving === true,
    record: {
      tick: state.tick,
      date: state.date,
      nationId: nation.id,
      kind,
      choice: best.choice,
      score: round(best.score),
      reasons,
      options: scored.slice(0, 5).map((o) => ({ choice: o.choice, score: round(o.score) })),
    },
  };
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000 + 0; // + 0 turns -0 into 0 so saves round-trip
}

function power(nation: Nation, id: string): number {
  return nation.factions.find((f) => f.id === id)?.power ?? 0;
}
function approval(nation: Nation, id: string): number {
  return nation.factions.find((f) => f.id === id)?.approval ?? 0.5;
}

/** Why each budget category is wanted right now: named, signed components. */
function needs(
  state: GameState,
  nation: Nation,
  content: Content,
): Record<BudgetCategory, Reason[]> {
  const e = content.balance.economy;
  const r = nation.resources;
  const civCap = nation.population * e.civilianCapPerMillionPeople;
  const share = nation.policy.budget;
  const lag = techLag(state, nation, content);
  const saturation = (category: BudgetCategory): Reason => ({
    factor: 'already a large share of the budget',
    contribution: -1.5 * (share[category] - 1 / 3),
  });
  return {
    military: [
      saturation('military'),
      { factor: 'tension with rivals', contribution: 1.2 * nation.lastTick.maxTension },
      { factor: 'aggressive leader', contribution: 0.5 * (nation.traits.aggressive - 0.5) },
      { factor: 'cautious leader', contribution: -0.3 * (nation.traits.cautious - 0.5) },
      {
        factor: 'military faction unhappy',
        contribution: 0.6 * power(nation, 'military') * (1 - approval(nation, 'military')),
      },
      {
        factor: 'workforce already conscripted',
        contribution: -2 * conscriptionShare(nation, content),
      },
    ],
    welfare: [
      saturation('welfare'),
      { factor: 'low stability', contribution: 1.5 * (0.6 - r.stability) },
      {
        factor: 'workers unhappy',
        contribution: 0.8 * power(nation, 'workers') * (1 - approval(nation, 'workers')),
      },
      {
        factor: 'welfare effect lacking',
        contribution: 0.4 * (0.7 - nation.lastTick.welfareEffect),
      },
    ],
    research: [
      {
        factor: 'already a large share of the budget',
        contribution:
          -content.balance.research.saturationSlope *
          (share.research - content.balance.research.shareReference),
      },
      {
        factor: 'long-term need for technology',
        contribution: content.balance.research.baselineNeed,
      },
      { factor: 'behind related nations in technology', contribution: 1.5 * lag },
      {
        factor: 'food supply barely above demand',
        contribution: 1.2 * foodTightness(nation, content),
      },
      {
        factor: 'shortages that technology could ease',
        contribution:
          2 *
          (1 -
            (nation.lastTick.resources.satisfaction.food +
              nation.lastTick.resources.civilianFactor) /
              2),
      },
      { factor: 'tension favours arms over labs', contribution: -0.5 * nation.lastTick.maxTension },
    ],
    infrastructure: [
      saturation('infrastructure'),
      { factor: 'separatist unrest', contribution: 0.8 * nation.lastTick.unrest },
      {
        factor: 'low extraction coverage',
        contribution: 1.2 * (1 - nation.lastTick.resources.coverage),
      },
      {
        factor: 'food shortage',
        contribution: 1.5 * (1 - nation.lastTick.resources.satisfaction.food),
      },
      {
        factor: 'overworked land',
        contribution:
          -0.6 *
          (1 - nation.lastTick.resources.health) *
          (nation.lastTick.resources.coverage > content.balance.resources.sustainableCoverage
            ? 1
            : 0),
      },
      { factor: 'room to grow industry', contribution: 0.8 * (1 - r.industry.civilian / civCap) },
      {
        factor: 'business and regions unhappy',
        contribution:
          0.5 *
          (power(nation, 'business') * (1 - approval(nation, 'business')) +
            power(nation, 'regional') * (1 - approval(nation, 'regional'))),
      },
    ],
  };
}

/** The same split of the budget lines, scaled so they add up to `total` of revenue. */
function scaledBudget(nation: Nation, total: number): BudgetShares {
  const now = BUDGET_CATEGORIES.reduce((a, c) => a + nation.policy.budget[c], 0);
  const f = now > 0 ? total / now : 1;
  const out = { ...nation.policy.budget };
  for (const c of BUDGET_CATEGORIES) out[c] = round(nation.policy.budget[c] * f);
  return out;
}

function budgetOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const step = content.balance.ai.budgetStep;
  const noise = content.balance.ai.noise;
  const need = needs(state, nation, content);
  const cost = content.balance.politics.budgetChangeCost;
  const options: Option[] = [
    { choice: 'hold budget', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  if (pc < cost) return options;

  for (const from of BUDGET_CATEGORIES) {
    for (const to of BUDGET_CATEGORIES) {
      if (from === to || nation.policy.budget[from] < step) continue;
      const reasons: Reason[] = [
        ...need[to].map((r) => ({ factor: `${to}: ${r.factor}`, contribution: r.contribution })),
        ...need[from].map((r) => ({
          factor: `${from}: ${r.factor}`,
          contribution: -r.contribution,
        })),
        { factor: 'political cost', contribution: -0.02 * cost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ];
      const budget = { ...nation.policy.budget };
      budget[from] = clamp(budget[from] - step, 0, 1);
      budget[to] = clamp(budget[to] + step, 0, 1);
      options.push({
        choice: `shift ${Math.round(step * 100)}% ${from} -> ${to}`,
        reasons,
        action: { type: 'setBudget', nationId: nation.id, budget },
      });
    }
  }

  // The explicit budget also has a level: spend less when cash is short or shrinking, more when
  // it piles up. Wars accept deficits (the AI cuts later and less eagerly).
  const total = BUDGET_CATEGORIES.reduce((a, c) => a + nation.policy.budget[c], 0);
  const revenue = Math.max(1, nation.lastTick.revenue);
  const cashYears = nation.resources.treasury / revenue;
  const net = netPerYear(nation.cash) / revenue;
  const reserveYears = content.balance.economy.reserveYearsOfRevenue;
  const atWar = warsOf(state, nation.id).length > 0;
  const lean = atWar ? 0.5 : 1;
  const levelStep = content.balance.ai.budgetLevelStep;
  const min = content.balance.ai.budgetMinTotal;
  const tight = Math.max(0, reserveYears - cashYears);
  const bonded = nation.debt.principal > 0 ? 0.3 : 0;
  if (total - levelStep >= min) {
    options.push({
      choice: `cut spending ${Math.round(levelStep * 100)}% of revenue`,
      reasons: [
        { factor: 'treasury below reserve', contribution: lean * 3 * tight },
        { factor: 'spending above income', contribution: lean * 5 * Math.max(0, -net) },
        { factor: 'debt to service', contribution: lean * bonded },
        { factor: 'wants a cushion', contribution: -0.4 },
        { factor: 'political cost', contribution: -0.02 * cost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: {
        type: 'setBudget',
        nationId: nation.id,
        budget: scaledBudget(nation, total - levelStep),
      },
    });
  }
  if (total + levelStep <= content.balance.economy.maxBudgetTotal) {
    options.push({
      choice: `spend ${Math.round(levelStep * 100)}% more of revenue`,
      reasons: [
        {
          factor: 'treasury above reserve',
          contribution: 1.5 * Math.max(0, cashYears - 1.2 * reserveYears),
        },
        { factor: 'income above spending', contribution: 4 * Math.max(0, net - 0.03) },
        { factor: 'war effort', contribution: atWar ? 0.3 : 0 },
        { factor: 'wants a cushion', contribution: -0.3 },
        { factor: 'political cost', contribution: -0.02 * cost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: {
        type: 'setBudget',
        nationId: nation.id,
        budget: scaledBudget(nation, total + levelStep),
      },
    });
  }
  return options;
}

/** PLACEHOLDER: why a ruler would tighten (towardControl) or loosen the constitution. */
function constitutionReasons(state: GameState, nation: Nation, towardControl: boolean): Reason[] {
  const military = nation.factions.find((f) => f.id === 'military')?.power ?? 0;
  const bloc = nation.factions.find((f) => f.id === 'ideological')?.power ?? 0;
  const hardline = ['nationalist', 'communist', 'fascist'].includes(nation.ideology);
  const atWar = warsOf(state, nation.id).length > 0;
  const unrest = Math.max(0, 0.5 - nation.resources.stability);
  if (towardControl) {
    return [
      { factor: 'respect for the constitution', contribution: -0.6 },
      { factor: 'aggressive leader', contribution: 0.5 * nation.traits.aggressive },
      { factor: 'low caution', contribution: 0.3 * (1 - nation.traits.cautious) },
      { factor: 'hardline ideology', contribution: hardline ? 0.4 : 0 },
      { factor: 'unrest to contain', contribution: 2 * unrest },
      { factor: 'war emergency', contribution: atWar ? 0.3 : 0 },
      { factor: 'powerful military', contribution: military },
    ];
  }
  return [
    { factor: 'liberal ideology', contribution: nation.ideology === 'liberal' ? 0.4 : 0 },
    { factor: 'strong ideological bloc', contribution: bloc },
    { factor: 'stable enough to open up', contribution: nation.resources.stability - 0.5 },
    { factor: 'inertia of the regime', contribution: -0.2 },
  ];
}

/** PLACEHOLDER law decision: only reforms parliament would pass; faction power-weighted support drives it. */
function lawOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
  /** What the powers may spend: the savings a crisis nation kept back from routine spending. */
  pcPower?: number,
): Option[] {
  const options: Option[] = [
    { choice: 'hold the laws', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const b = content.balance.laws;
  const noise = content.balance.ai.noise;
  for (const id of LAW_CATEGORY_IDS) {
    const def = lawCategory(content, id);
    const cur = def.levels[nation.laws[id].level];
    if (!cur || yearsSinceLawChange(state, nation, id) < b.minYearsBetweenChanges) continue;
    def.levels.forEach((next, level) => {
      if (level === nation.laws[id].level || pc < next.cost) return;
      // The constitution moves one step at a time.
      if (def.group === 'constitution' && Math.abs(level - nation.laws[id].level) !== 1) return;
      const vote = evaluateLaw(nation, id, level, null, content);
      if (!vote.passes) return;
      let support = 0;
      for (const f of nation.factions) {
        support += f.power * ((next.stance[f.id] ?? 0) - (cur.stance[f.id] ?? 0));
      }
      const stabilityGain = (next.effects.stability ?? 0) - (cur.effects.stability ?? 0);
      const reasons: Reason[] = [
        { factor: 'faction support', contribution: 3 * support },
        {
          factor: 'stability need',
          contribution: Math.max(0, 0.5 - nation.resources.stability) * stabilityGain * 10,
        },
        { factor: 'reform inertia', contribution: -0.15 },
        { factor: 'political cost', contribution: -0.03 * next.cost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ];
      if (def.group === 'constitution') {
        reasons.push(...constitutionReasons(state, nation, level < nation.laws[id].level));
      }
      options.push({
        choice: `${def.label}: ${next.label}`,
        reasons,
        action: { type: 'proposeLaw', nationId: nation.id, category: id, level },
      });
    });
  }
  options.push(...powerOptions(state, nation, content, rng, pcPower ?? pc));
  return options;
}

/**
 * A democracy or monarchy led by an aggressive hand in a crisis keeps its political capital for
 * emergency powers (until it can afford them) instead of spending it on routine adjustments.
 */
function savingForEmergency(state: GameState, nation: Nation, content: Content): boolean {
  if (nation.government === 'authoritarian') return false;
  if (nation.traits.aggressive < 0.5) return false;
  if (cannotDeclareEmergency(state, nation, content)) return false;
  return nation.resources.politicalCapital < emergencyCost(nation, content) + 2;
}

/** PLACEHOLDER: emergency powers, a self-coup and answers to a revolutionary movement. */
function powerOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const out: Option[] = [];
  const noise = (rng.next() - 0.5) * 2 * content.balance.ai.noise;
  const aggressive = nation.traits.aggressive;
  const incautious = 1 - nation.traits.cautious;
  const hardline = ['nationalist', 'communist', 'fascist'].includes(nation.ideology);
  if (nation.government !== 'authoritarian') {
    const why = cannotDeclareEmergency(state, nation, content);
    const cost = emergencyCost(nation, content);
    if (!why && pc >= cost) {
      out.push({
        choice: nation.emergency ? 'extend emergency powers' : 'declare emergency powers',
        reasons: [
          { factor: 'crisis', contribution: 0.3 },
          { factor: 'aggressive leader', contribution: 0.4 * aggressive },
          { factor: 'low caution', contribution: 0.2 * incautious },
          { factor: 'respect for the constitution', contribution: -0.45 },
          { factor: 'political cost', contribution: -0.02 * cost },
          { factor: 'noise', contribution: noise },
        ],
        action: { type: 'declareEmergency', nationId: nation.id },
      });
    }
    const cant = cannotSelfCoup(nation, content);
    const sc = content.balance.powers.selfCoupCost;
    if (!cant && pc >= sc) {
      const chance = selfCoupChance(nation, content);
      out.push({
        choice: 'seize absolute power',
        reasons: [
          { factor: 'chance of success', contribution: 2 * (chance - 0.5) },
          { factor: 'aggressive leader', contribution: 0.5 * aggressive },
          { factor: 'hardline ideology', contribution: hardline ? 0.3 : 0 },
          { factor: 'fear of failing', contribution: -0.6 },
          { factor: 'political cost', contribution: -0.02 * sc },
          { factor: 'noise', contribution: noise },
        ],
        action: {
          type: 'selfCoup',
          nationId: nation.id,
          regime: regimeForIdeology(nation.ideology) === 'oneParty' ? 'oneParty' : 'personal',
        },
      });
    }
  } else if (nation.revolution.stage > 0) {
    const stage = nation.revolution.stage;
    for (const measure of ['crackdown', 'reform', 'concede'] as const) {
      const why = cannotCounterRevolution(nation, measure, content);
      const cost = revolutionCost(measure, content);
      if (why || pc < cost) continue;
      const reasons: Reason[] =
        measure === 'crackdown'
          ? [
              { factor: 'movement growing', contribution: 0.3 * stage },
              { factor: 'low caution', contribution: 0.2 * incautious },
              { factor: 'risk of backfiring', contribution: -0.2 },
            ]
          : measure === 'reform'
            ? [
                { factor: 'movement growing', contribution: 0.25 * stage },
                { factor: 'cautious leader', contribution: 0.2 * nation.traits.cautious },
              ]
            : [
                { factor: 'movement growing', contribution: 0.1 * stage },
                {
                  factor: 'liberal ideology',
                  contribution: nation.ideology === 'liberal' ? 0.3 : 0,
                },
                { factor: 'giving up power', contribution: -0.5 },
              ];
      out.push({
        choice: `${measure} against the movement`,
        reasons: [
          ...reasons,
          { factor: 'political cost', contribution: -0.02 * cost },
          { factor: 'noise', contribution: noise },
        ],
        action: { type: 'counterRevolution', nationId: nation.id, measure },
      });
    }
  }
  return out;
}

/** PLACEHOLDER diplomacy decision: sign treaties, honour calls to arms, or break with a nation. */
function diplomacyOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const d = content.balance.diplomacy;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'hold diplomacy', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const mine = armyStrength(nation, content);
  const atWarCount = warsOf(state, nation.id).length;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find(
      (n) => n.id === (rel.a === nation.id ? rel.b : rel.a),
    ) as Nation;
    for (const def of content.treaties.kinds) {
      if (pc < def.cost) continue;
      const ev = evaluateTreaty(state, nation.id, other.id, def.id, content);
      if (!ev.accepts || !ratifies(nation, def.id, content).passes) continue;
      if (other.aiControlled && !ratifies(other, def.id, content).passes) continue;
      if (!other.aiControlled && other.diplomacy.offers.some((o) => o.from === nation.id)) continue;
      options.push({
        choice: `propose ${def.label.toLowerCase()} to ${other.id}`,
        reasons: [
          ...ev.reasons,
          { factor: 'security', contribution: 0.1 * def.rank },
          { factor: 'caution about commitments', contribution: -0.3 },
          { factor: 'political cost', contribution: -0.03 * def.cost },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'proposeTreaty', nationId: nation.id, target: other.id, kind: def.id },
      });
    }
    if (rel.treaty && rel.opinion < 0.3 && rel.tension > 0.5) {
      options.push({
        choice: `break the treaty with ${other.id}`,
        reasons: [
          { factor: 'opinion has collapsed', contribution: 2 * (0.3 - rel.opinion) },
          { factor: 'rising tension', contribution: 0.3 * (rel.tension - 0.5) },
          { factor: 'reputation cost', contribution: -0.4 },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'breakTreaty', nationId: nation.id, target: other.id },
      });
    }
  }
  for (const j of joinOptions(state, nation, content)) {
    // Earlier decisions this turn may have spent the political capital the call to arms needs.
    if (pc < d.joinCost) continue;
    const enemy = state.nations.find((n) => n.id === j.enemy) as Nation;
    const ratio = mine / Math.max(1e-6, believedArmy(state, nation.id, enemy, content));
    options.push({
      choice: `join the war against ${j.enemy} for ${j.partner}`,
      reasons: [
        { factor: `${j.kind} bond`, contribution: j.kind === 'alliance' ? 0.7 : 0.5 },
        { factor: 'stronger army', contribution: 0.4 * clamp((ratio - 1) / 2, -1, 1) },
        { factor: 'outgunned', contribution: -2 * Math.max(0, 0.7 - ratio) },
        { factor: 'already at war', contribution: -0.6 * atWarCount },
        { factor: 'political cost', contribution: -0.03 * d.joinCost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'joinWar', nationId: nation.id, enemy: j.enemy },
    });
  }
  return options;
}

/**
 * PLACEHOLDER intelligence decision: gather intel on a rival, steal a lead in technology, sabotage or
 * undermine an enemy, hunt foreign agents after incidents, or fund the agency. The AI judges by the
 * true state of the world (it does not use the fogged view yet).
 */
function intelOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const b = content.balance.intel;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'hold intelligence', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const wars = warsOf(state, nation.id);
  const ready = (op: OperationId, target?: NationId): boolean =>
    cannotRun(state, nation, op, target, content) === null && pc >= operationDef(content, op).cost;
  const threats = nation.intel.incidents.filter(
    (i) => (state.tick - i.tick) * yearsPerTick(state) < 2,
  ).length;
  if (ready('counterIntel') && counterLevel(nation, content) < 0.3) {
    options.push({
      choice: 'hunt foreign agents',
      reasons: [
        { factor: 'recent incidents', contribution: 0.3 * Math.min(3, threats) },
        { factor: 'cost', contribution: -0.1 },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'runOperation', nationId: nation.id, op: 'counterIntel' },
    });
  }
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find(
      (n) => n.id === (rel.a === nation.id ? rel.b : rel.a),
    ) as Nation;
    const atWar = wars.some((w) => w.attacker === other.id || w.defender === other.id);
    const drift = (op: OperationId): number => {
      const def = operationDef(content, op);
      return successChance(nation, other, def, content);
    };
    if (ready('gatherIntel', other.id)) {
      options.push({
        choice: `gather intelligence on ${other.id}`,
        reasons: [
          { factor: 'rivalry tension', contribution: 0.6 * rel.tension },
          {
            factor: 'blind to a likely target',
            contribution:
              rel.tension > 0.4
                ? 0.8 *
                  Math.max(
                    0,
                    content.balance.intel.scoutBeforeWar -
                      knowledgeOf(state, nation, other, content),
                  )
                : 0,
          },
          { factor: 'at war', contribution: atWar ? 0.4 : 0 },
          {
            factor: 'stale picture',
            contribution: 0.2 * (1 - (nation.intel.fresh[other.id] ?? 0)),
          },
          { factor: 'cost', contribution: -0.15 },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'runOperation', nationId: nation.id, op: 'gatherIntel', target: other.id },
      });
    }
    if (ready('stealTech', other.id) && !rel.treaty) {
      options.push({
        choice: `steal technology from ${other.id}`,
        reasons: [
          {
            factor: 'tech gap (estimated)',
            contribution:
              0.5 *
              (believedView(state, nation, other, content).techLevel - nation.techLevel + 0.1),
          },
          { factor: 'chance of success', contribution: 0.3 * drift('stealTech') },
          { factor: 'risk of exposure', contribution: -0.3 - 0.3 * (1 - nation.traits.aggressive) },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'runOperation', nationId: nation.id, op: 'stealTech', target: other.id },
      });
    }
    if (!rel.treaty && (atWar || rel.tension > 0.6)) {
      for (const op of ['sabotage', 'fundRebels', 'propaganda'] as const) {
        if (!ready(op, other.id)) continue;
        options.push({
          choice: `${operationDef(content, op).name.toLowerCase()} in ${other.id}`,
          reasons: [
            { factor: 'at war', contribution: atWar ? 0.6 : 0 },
            { factor: 'rivalry tension', contribution: 0.5 * (rel.tension - 0.5) },
            { factor: 'aggressive leader', contribution: 0.3 * nation.traits.aggressive },
            { factor: 'chance of success', contribution: 0.2 * drift(op) },
            { factor: 'diplomatic risk', contribution: -0.5 },
            { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
          ],
          action: { type: 'runOperation', nationId: nation.id, op, target: other.id },
        });
      }
    }
  }
  for (const w of wars) {
    const enemy = w.attacker === nation.id ? w.defender : w.attacker;
    if (!ready('assassinate', enemy)) continue;
    options.push({
      choice: `assassinate the leader of ${enemy}`,
      reasons: [
        { factor: 'at war', contribution: 0.5 },
        { factor: 'aggressive leader', contribution: 0.4 * nation.traits.aggressive },
        {
          factor: 'chance of success',
          contribution:
            0.2 *
            successChance(
              nation,
              enemyNation(state, enemy),
              operationDef(content, 'assassinate'),
              content,
            ),
        },
        { factor: 'grave diplomatic risk', contribution: -0.9 },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'runOperation', nationId: nation.id, op: 'assassinate', target: enemy },
    });
  }
  const surplus = nation.resources.treasury > nation.lastTick.revenue * 0.5;
  if (
    nation.intel.share < b.defaultShare * 2 &&
    surplus &&
    pc >= b.shareChangeCost &&
    threats > 0
  ) {
    options.push({
      choice: 'fund the agency more',
      reasons: [
        { factor: 'recent incidents', contribution: 0.3 },
        { factor: 'money in the treasury', contribution: 0.1 },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: {
        type: 'setIntel',
        nationId: nation.id,
        share: nation.intel.share * 2,
        focus: nation.intel.focus,
      },
    });
  }
  return options;
}

/**
 * PLACEHOLDER construction decision: pick the best farm, mine or factory level to build, by the
 * yearly return (in money at world prices) per money spent, lifted by shortages the building
 * would ease. Only with a reserve in the treasury, and never more than a share of it at once.
 */
function buildOptions(state: GameState, nation: Nation, content: Content, rng: Rng): Option[] {
  const x = content.balance.resources;
  const c = x.construction;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'build nothing', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const revenue = nation.lastTick.revenue;
  const treasury = nation.resources.treasury;
  // Budget discipline: build only with a reserve in hand and no debt to service.
  if (treasury < c.aiReserveYears * revenue || debtOf(state, nation.id) > 0) return options;
  const candidates: { kind: BuildingKind; province: number; roi: number; need: number }[] = [];
  for (const id of nation.provinces) {
    const ps = state.provinceState[id];
    if (!ps || ps.occupier || ps.rebels >= content.balance.rebels.holdAt) continue;
    for (const kind of ['farm', 'mine', 'factory'] as const) {
      if (cannotBuild(state, nation, id, kind, content)) continue;
      const cost = buildCost(state, nation, id, kind, content);
      if (cost > c.aiSpendShare * treasury) continue;
      const r = buildReturn(state, nation, id, kind, content);
      if (!r) continue;
      // A level must pay for its upkeep unless it eases a real shortage.
      if (r.roi < c.upkeepShare && r.need < 0.1) continue;
      candidates.push({ kind, province: id, roi: r.roi, need: r.need });
    }
  }
  candidates.sort((a, b) => b.roi + b.need - (a.roi + a.need) || a.province - b.province);
  for (const cand of candidates.slice(0, 3)) {
    options.push({
      choice: `build ${cand.kind} in province ${cand.province}`,
      reasons: [
        {
          factor: `yearly return ${Math.round(cand.roi * 100)}% of the cost`,
          contribution: Math.min(0.8, cand.roi * 2),
        },
        { factor: 'shortage it would ease', contribution: 1.5 * cand.need },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'build', nationId: nation.id, province: cand.province, kind: cand.kind },
    });
  }
  return options;
}

/** PLACEHOLDER ownership choice: governments lean to their type's preferred state share, more at war. */
/** Borrow when cash is thin and the rating allows it; repay when cash is comfortable. */
/** PLACEHOLDER: how a nation answers a building coup plot (arrest, appease, sweep, or wait). */
function coupOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const c = nation.conspiracy;
  const revenue = Math.max(1, nation.lastTick.revenue);
  const mil = nation.factions.find((f) => f.id === 'military');
  const noise = (): Reason => ({
    factor: 'noise',
    contribution: (rng.next() - 0.5) * 2 * content.balance.ai.noise,
  });
  const options: Option[] = [
    { choice: 'wait and watch', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const act = (measure: 'arrest' | 'appease' | 'sweep'): Action => ({
    type: 'counterCoup',
    nationId: nation.id,
    measure,
  });
  if (!cannotCounter(state, nation, 'arrest', content) && pc >= counterCost('arrest', content)) {
    options.push({
      choice: `arrest ${c.plotter?.name ?? 'the plotters'}`,
      reasons: [
        { factor: 'a plot is known', contribution: 0.5 + 0.3 * c.stage },
        { factor: 'cautious leader', contribution: 0.3 * nation.traits.cautious },
        { factor: 'a strong military would resent it', contribution: -0.5 * (mil?.power ?? 0) },
        noise(),
      ],
      action: act('arrest'),
    });
  }
  if (
    !cannotCounter(state, nation, 'appease', content) &&
    nation.resources.treasury > 0.6 * revenue
  ) {
    options.push({
      choice: 'pay and promote the officers',
      reasons: [
        { factor: 'a plot is brewing', contribution: 0.25 + 0.2 * c.stage },
        { factor: 'officers are unhappy', contribution: 0.5 * (1 - (mil?.approval ?? 0.5)) },
        noise(),
      ],
      action: act('appease'),
    });
  }
  if (!cannotCounter(state, nation, 'sweep', content) && pc >= counterCost('sweep', content)) {
    options.push({
      choice: 'counter-intelligence sweep',
      reasons: [
        { factor: 'who is behind it?', contribution: c.revealed ? 0.2 : 0.55 },
        { factor: 'a plot is brewing', contribution: 0.1 * c.stage },
        noise(),
      ],
      action: act('sweep'),
    });
  }
  return options;
}

function debtOptions(state: GameState, nation: Nation, content: Content, rng: Rng): Option[] {
  const a = content.balance.debt.ai;
  const revenue = Math.max(1, nation.lastTick.revenue);
  const cash = nation.resources.treasury / revenue;
  const options: Option[] = [
    { choice: 'hold bonds', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const room = borrowRoom(state, nation, content);
  const rating = creditRating(state, nation, content);
  const atWarNow = warsOf(state, nation.id).length > 0;
  if (room > 0.01 * revenue) {
    // A margin keeps the order valid when revenue and the rating move before it is applied.
    const amount = Math.min(room * 0.8, a.borrowChunk * revenue);
    options.push({
      choice: `borrow ${Math.round(amount)}`,
      reasons: [
        {
          factor: 'treasury is thin',
          contribution: (1.2 * Math.max(0, a.thinCash - cash)) / a.thinCash,
        },
        { factor: 'at war', contribution: atWarNow ? 0.3 : 0 },
        {
          factor: `rating ${rating} costs interest`,
          contribution: (-0.5 * content.balance.debt.rate[rating]) / 0.15,
        },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * content.balance.ai.noise },
      ],
      action: { type: 'issueBonds', nationId: nation.id, amount: round(amount) },
    });
  }
  const spare = nation.resources.treasury - a.keepCash * revenue;
  if (nation.debt.principal > 0.01 * revenue && spare > 0.01 * revenue) {
    const amount = Math.min(nation.debt.principal, spare * 0.8);
    options.push({
      choice: `repay ${Math.round(amount)}`,
      reasons: [
        {
          factor: 'treasury is comfortable',
          contribution: 0.8 * Math.min(1, (cash - a.comfortCash) / a.comfortCash + 0.5),
        },
        {
          factor: 'interest burden',
          contribution: 0.6 * (content.balance.debt.rate[rating] / 0.15),
        },
        { factor: 'at war', contribution: atWarNow ? -0.5 : 0 },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * content.balance.ai.noise },
      ],
      action: { type: 'repayBonds', nationId: nation.id, amount: round(amount) },
    });
  }
  return options;
}

function ownershipOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const o = content.balance.ownership;
  const noise = content.balance.ai.noise;
  const atWar = warsOf(state, nation.id).length > 0;
  const wanted = Math.min(1, o.aiWantedState[nation.government] + (atWar ? o.aiWarState : 0));
  const options: Option[] = [];
  if (pc < o.politicalCapitalCost + o.aiReserve) return options;
  for (const sector of SECTORS) {
    const cur = nation.ownership[sector].level;
    const share = o.stateShare[cur];
    const target = sector === 'industry' ? wanted : wanted * 0.8;
    for (const level of LEVELS) {
      if (cannotSetOwnership(state, nation, sector, level, content)) continue;
      const toward = Math.abs(o.stateShare[level] - target) < Math.abs(share - target);
      if (!toward) continue;
      // Do not run a treasury dry for it.
      const price = stepPrice(nation, sector, content);
      if (LEVELS.indexOf(level) > LEVELS.indexOf(cur) && nation.resources.treasury < price * 3) {
        continue;
      }
      options.push({
        choice: `${level === 'private' || LEVELS.indexOf(level) < LEVELS.indexOf(cur) ? 'privatise' : 'nationalise'} ${sector}`,
        reasons: [
          {
            factor: atWar ? 'wants wartime control' : `${nation.government} prefers this ownership`,
            contribution: Math.min(0.6, Math.abs(share - target)),
          },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'setOwnership', nationId: nation.id, sector, level },
      });
    }
  }
  return options.slice(0, 2);
}

/**
 * PLACEHOLDER pact decision (free trade, intel sharing, supply contracts, sanctions, ultimatums)
 * toward AI-controlled neighbours; ultimatums read the target through the believed (fogged) view.
 */
function pactOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const p = content.balance.pacts;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'make no new pact', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const own = meanDependence(nation);
  const mine = armyStrength(nation, content);
  const jitter = (): Reason => ({ factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise });
  // Absorbing a puppet: the big step of full annexation, taken by aggressive and nationalist rulers.
  const a = content.balance.annex;
  for (const puppet of liveNations(state)) {
    if (puppet.overlord !== nation.id || !puppet.aiControlled) continue;
    const cost = annexCost(nation, puppet, content);
    if (pc < cost) continue;
    options.push({
      choice: `annex puppet ${puppet.id}`,
      reasons: [
        { factor: 'annexing is a big step', contribution: a.ai.base },
        { factor: 'aggressive leader', contribution: a.ai.aggressive * nation.traits.aggressive },
        ...(nation.ideology === 'nationalist'
          ? [{ factor: 'nationalist ideology', contribution: a.ai.nationalist }]
          : []),
        ...(nation.culture === puppet.culture
          ? [{ factor: 'same culture: unification', contribution: a.ai.sameCulture }]
          : []),
        {
          factor: 'size of the puppet against our own',
          contribution:
            -a.ai.loserSize * Math.min(1, puppet.population / Math.max(0.1, nation.population)),
        },
        { factor: 'political cost', contribution: -0.02 * cost },
        jitter(),
      ],
      action: { type: 'annexPuppet', nationId: nation.id, target: puppet.id },
    });
  }
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const otherId = rel.a === nation.id ? rel.b : rel.a;
    const other = state.nations.find((n) => n.id === otherId);
    if (!other || warBetween(state, nation.id, otherId)) continue;
    // A player target gets an offer to answer; at most one of each kind waits at a time.
    if (!other.aiControlled && other.diplomacy.pactOffers.some((o) => o.from === nation.id))
      continue;

    if (!rel.pacts.includes('freeTrade') && rel.deal && pc >= p.freeTradeCost) {
      if (evaluatePact(state, nation.id, otherId, 'freeTrade', content).accepts) {
        options.push({
          choice: `free trade with ${otherId}`,
          reasons: [
            { factor: 'import dependence', contribution: 0.8 * own },
            { factor: 'good relations', contribution: 0.8 * (rel.opinion - 0.5) },
            { factor: 'business favours open trade', contribution: 0.3 },
            { factor: 'political cost', contribution: -0.02 * p.freeTradeCost },
            jitter(),
          ],
          action: { type: 'proposePact', nationId: nation.id, target: otherId, pact: 'freeTrade' },
        });
      }
    }
    if (rel.treaty && !rel.pacts.includes('intelSharing') && pc >= p.intelSharingCost) {
      if (evaluatePact(state, nation.id, otherId, 'intelSharing', content).accepts) {
        options.push({
          choice: `share intelligence with ${otherId}`,
          reasons: [
            { factor: 'treaty partner', contribution: 0.4 },
            { factor: 'little knowledge of others', contribution: 0.3 },
            { factor: 'political cost', contribution: -0.02 * p.intelSharingCost },
            jitter(),
          ],
          action: {
            type: 'proposePact',
            nationId: nation.id,
            target: otherId,
            pact: 'intelSharing',
          },
        });
      }
    }
    // Supply contracts: buy what we lack, sell what we have to spare.
    if (pc >= p.contractCost && !rel.embargo) {
      for (const r of TRADED) {
        const short = nation.lastTick.trade.dependence[r];
        const wantBuy = short > 0.05;
        const spare = contractableAmount(nation, r, content);
        const terms = (sells: boolean) => {
          const base = sells ? spare : contractableAmount(other, r, content);
          return {
            resource: r,
            amount: base * p.contractMaxShare * 0.8,
            years: 5,
            sells,
          };
        };
        const buyTerms = terms(false);
        if (wantBuy && cannotContract(state, nation, otherId, buyTerms, content) === null) {
          options.push({
            choice: `contract to buy ${r} from ${otherId}`,
            reasons: [
              { factor: 'import dependence', contribution: 1.5 * short },
              { factor: 'good relations', contribution: 0.6 * (rel.opinion - 0.5) },
              { factor: 'political cost', contribution: -0.02 * p.contractCost },
              jitter(),
            ],
            action: {
              type: 'proposeContract',
              nationId: nation.id,
              target: otherId,
              ...buyTerms,
            },
          });
        }
        const sellTerms = terms(true);
        if (
          nation.stockpile[r] > annualDemand(nation, content)[r] * 0.5 &&
          cannotContract(state, nation, otherId, sellTerms, content) === null
        ) {
          options.push({
            choice: `contract to sell ${r} to ${otherId}`,
            reasons: [
              { factor: 'stockpile above need', contribution: 0.5 },
              { factor: 'good relations', contribution: 0.5 * (rel.opinion - 0.5) },
              { factor: 'political cost', contribution: -0.02 * p.contractCost },
              jitter(),
            ],
            action: {
              type: 'proposeContract',
              nationId: nation.id,
              target: otherId,
              ...sellTerms,
            },
          });
        }
      }
    }
    // Sanctions against a rival.
    if (
      other.aiControlled &&
      pc >= p.sanctionCost &&
      !nation.sanctions.includes(otherId) &&
      rel.embargo === null &&
      rel.tension > 0.5
    ) {
      options.push({
        choice: `sanction ${otherId}`,
        reasons: [
          { factor: 'high tension with target', contribution: 1.2 * (rel.tension - 0.5) },
          { factor: 'aggressive leader', contribution: 0.4 * (nation.traits.aggressive - 0.5) },
          { factor: 'we depend on imports', contribution: -1.2 * own },
          { factor: 'political cost', contribution: -0.02 * p.sanctionCost },
          jitter(),
        ],
        action: { type: 'setSanction', nationId: nation.id, target: otherId, on: true },
      });
    }
    // Ultimatums: only against a clearly weaker neighbour, judged through the fog.
    if (pc >= p.ultimatumCost && rel.border > 0) {
      const believed = believedArmy(state, nation.id, other, content);
      const ratio = mine / Math.max(1e-6, believed);
      const demands: Demand[] = ['puppet', 'province', 'tribute'];
      for (const demand of demands) {
        const need =
          demand === 'puppet'
            ? p.ultimatumPuppetRatio
            : demand === 'province'
              ? p.ultimatumProvinceRatio
              : p.ultimatumTributeRatio;
        if (ratio < need || cannotUltimatum(state, nation, otherId, demand, content) !== null) {
          continue;
        }
        const poor = nation.resources.treasury < nation.lastTick.revenue * 0.3 ? 0.5 : 0;
        options.push({
          choice: `ultimatum to ${otherId}: ${demand}`,
          reasons: [
            { factor: 'army advantage', contribution: 0.5 * Math.min(2, ratio / need - 1) },
            { factor: 'aggressive leader', contribution: 0.9 * (nation.traits.aggressive - 0.5) },
            { factor: 'old grudges', contribution: 0.6 * (rel.grudge.a + rel.grudge.b) },
            { factor: 'thin treasury', contribution: demand === 'tribute' ? poor : 0 },
            { factor: 'cautious leader', contribution: -0.6 * (nation.traits.cautious - 0.5) },
            { factor: 'political cost', contribution: -0.03 * p.ultimatumCost },
            jitter(),
          ],
          action: { type: 'issueUltimatum', nationId: nation.id, target: otherId, demand },
        });
      }
    }
  }
  return options;
}

/** PLACEHOLDER nuclear decision: start a programme when threatened, or (very rarely) strike. */
function nuclearOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
  planned: readonly Action[],
): Option[] {
  const b = content.balance.nuclear;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'no nuclear step', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  if (cannotStartProgramme(nation) === null && pc >= b.programmeCost) {
    const rivalArmed = state.relations.some((rel) => {
      if (rel.a !== nation.id && rel.b !== nation.id) return false;
      const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
      return other !== undefined && publiclyNuclear(other) && other.nuclear.warheads > 0;
    });
    options.push({
      choice: 'start a nuclear weapons programme',
      reasons: [
        { factor: 'a rival is nuclear-armed', contribution: rivalArmed ? 1.2 : 0 },
        { factor: 'tension with rivals', contribution: 0.8 * nation.lastTick.maxTension },
        { factor: 'aggressive leader', contribution: 0.6 * (nation.traits.aggressive - 0.5) },
        {
          factor: nation.stockpile.uranium > 0 ? 'uranium on hand' : 'no uranium on hand',
          contribution: 1.5 * Math.min(1, nation.stockpile.uranium / (b.uraniumPerYear * 4)) - 1,
        },
        {
          factor: 'great power ambition',
          contribution:
            0.7 *
            clamp(
              nation.population /
                Math.max(
                  1e-6,
                  liveNations(state).reduce((a, n) => a + n.population, 0) /
                    liveNations(state).length,
                ) -
                1,
              0,
              1,
            ),
        },
        {
          factor: 'programme is costly',
          contribution: -0.9 - (nation.resources.treasury < nation.lastTick.revenue ? 0.6 : 0),
        },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'startNuclearProgramme', nationId: nation.id },
    });
  }
  if (warheadCount(nation) >= 1) {
    for (const war of warsOf(state, nation.id)) {
      if (planned.some((x) => x.type === 'proposePeace' && x.warId === war.id)) continue;
      const enemy = state.nations.find((n) => n.id === enemyOf(war, nation.id)) as Nation;
      const province = strikeTarget(state, enemy);
      if (cannotStrike(state, nation, war.id, province, content) !== null) continue;
      const score = warScore(state, war, nation.id);
      options.push({
        choice: `nuclear strike on province ${province} in ${war.id}`,
        reasons: [
          { factor: 'reluctance to use the bomb', contribution: b.aiLaunchBase },
          {
            factor: 'losing the war badly',
            contribution: b.aiLaunchLosing * Math.max(0, -score - 0.4),
          },
          { factor: 'aggressive leader', contribution: 1.0 * (nation.traits.aggressive - 0.5) },
          { factor: 'cautious leader', contribution: -1.0 * (nation.traits.cautious - 0.5) },
          { factor: 'enemy can retaliate', contribution: warheadCount(enemy) > 0 ? -4 : 0 },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'launchStrike', nationId: nation.id, warId: war.id, province },
      });
    }
  }
  return options;
}

/** PLACEHOLDER general decision: swap a commander for a clearly better or safer one. Free. */
function generalOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  planned: readonly Action[],
): Option[] {
  const b = content.balance.generals;
  const options: Option[] = [
    { choice: 'keep commanders', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  for (const war of warsOf(state, nation.id)) {
    // A peace proposed earlier this turn may end the war before this action applies.
    if (planned.some((x) => x.type === 'proposePeace' && x.warId === war.id)) continue;
    const side = war.attacker === nation.id ? 'attacker' : 'defender';
    const curId = war.commanders[side];
    const cur = nation.generals.find((g) => g.id === curId);
    const busy = new Set<number>();
    for (const w of state.wars) {
      if (w === war) continue;
      if (w.attacker === nation.id && w.commanders.attacker !== null)
        busy.add(w.commanders.attacker);
      if (w.defender === nation.id && w.commanders.defender !== null)
        busy.add(w.commanders.defender);
    }
    let best = null as (typeof nation.generals)[number] | null;
    for (const g of nation.generals) {
      if (busy.has(g.id) || g.id === curId) continue;
      if (!best || generalScore(g, content) > generalScore(best, content)) best = g;
    }
    if (!best) continue;
    const curScore = cur ? generalScore(cur, content) : -1;
    const gain = generalScore(best, content) - curScore;
    const curRisk = cur ? generalRisk(cur, true, content) : 0;
    if (gain < 0.15 && !(curRisk > b.aiRiskThreshold && gain > 0)) continue;
    const reasons = [{ factor: `${best.name} is the better commander`, contribution: gain * 4 }];
    if (curRisk > b.aiRiskThreshold) {
      reasons.push({ factor: 'current commander is a coup risk', contribution: curRisk * 10 });
    }
    options.push({
      choice: `appoint ${best.name}`,
      reasons,
      action: { type: 'appointGeneral', nationId: nation.id, warId: war.id, generalId: best.id },
    });
  }
  return options;
}

/** PLACEHOLDER decree decision: what the nation needs right now versus what each decree does. */
function decreeOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'issue no decree', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const r = nation.resources;
  const atWar = warsOf(state, nation.id).length > 0;
  const lowStability = Math.max(0, 0.5 - r.stability);
  const treasuryNeed = r.treasury < nation.lastTick.revenue * 0.2 ? 1 : 0;
  for (const def of content.decrees.decrees) {
    if (cannotIssue(state, nation, def.id, content) !== null) continue;
    const cost = decreeCost(nation, def);
    if (cost > pc) continue;
    const e = def.effects;
    let approvalGain = 0;
    for (const [key, delta] of Object.entries(e.approval ?? {})) {
      const targets = key === 'all' ? nation.factions : nation.factions.filter((f) => f.id === key);
      for (const f of targets) approvalGain += f.power * (delta ?? 0) * (1.5 - f.approval) * 5;
    }
    const treasury = (e.treasuryYears ?? 0) + (def.money ?? 0) * -1;
    options.push({
      choice: `decree: ${def.name.toLowerCase()}`,
      reasons: [
        {
          factor: 'stability is low',
          contribution: 6 * (e.stability ?? 0) * (0.3 + 3 * lowStability),
        },
        { factor: 'war support', contribution: 3 * (e.warSupport ?? 0) * (atWar ? 2 : 0.3) },
        { factor: 'faction approval', contribution: 1.5 * approvalGain },
        {
          factor: 'treasury',
          contribution:
            treasury > 0
              ? 1.5 * treasury * (0.5 + treasuryNeed)
              : 1.2 * treasury * (1 - treasuryNeed * 0.5),
        },
        {
          factor: 'mandate',
          contribution: 2 * (e.mandate ?? 0) * (nation.parliament.mandate < 0.5 ? 1 : 0.3),
        },
        { factor: 'political capital spent', contribution: -0.05 * cost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'issueDecree', nationId: nation.id, decree: def.id },
    });
  }
  return options;
}

function enemyNation(state: GameState, id: NationId): Nation {
  return state.nations.find((n) => n.id === id) as Nation;
}

/** How a nation weighs the debt-crisis measures (a bailout is free help, a default hurts most). */
const DEBT_MEASURE_SCORE = {
  austerity: 0.3,
  bailout: 0.8,
  repudiate: -0.1,
  default: -0.5,
} as const;

/** PLACEHOLDER event decision: weigh each option's effects like a nation would. */
function eventOptions(
  state: GameState,
  nation: Nation,
  pending: PendingEvent,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const tpl = eventTemplate(content, pending.template);
  const noise = content.balance.ai.noise;
  const options: Option[] = [];
  for (const o of tpl.options) {
    if (o.cost > pc) continue;
    if (optionBlocked(state, nation, o, content)) continue;
    const e = o.effects;
    let approvalGain = 0;
    for (const [key, delta] of Object.entries(e.approval ?? {})) {
      if (key === 'all') approvalGain += delta ?? 0;
      else {
        const id = key === 'minister' ? pending.faction : key;
        if (id) approvalGain += power(nation, id) * (delta ?? 0) * 5;
      }
    }
    const minister = pending.ministry
      ? nation.cabinet.find((m) => m.ministry === pending.ministry)
      : undefined;
    const reasons: Reason[] = [
      { factor: 'stability', contribution: 3 * (e.stability ?? 0) },
      { factor: 'treasury', contribution: 0.8 * (e.treasuryYears ?? 0) },
      { factor: 'faction approval', contribution: 2 * approvalGain },
      {
        factor: 'temporary damage',
        contribution:
          (e.modifier?.years ?? 0) *
          (5 * (e.modifier?.output ?? 0) + 3 * (e.modifier?.stability ?? 0)),
      },
      { factor: 'population', contribution: 3 * (e.population ?? 0) },
      { factor: 'industry', contribution: 3 * (e.civilianIndustry ?? 0) },
      {
        factor: 'weak minister',
        contribution: e.fireMinister && minister ? 0.4 * (0.5 - minister.skill) + 0.2 : 0,
      },
      {
        factor: 'risk of a later blow',
        contribution: -0.2 * (e.schedule ?? []).reduce((a, s) => a + s.chance, 0),
      },
      { factor: 'debt measure', contribution: e.debt ? DEBT_MEASURE_SCORE[e.debt] : 0 },
      { factor: 'political cost', contribution: -0.03 * o.cost },
      { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
    ];
    options.push({
      choice: o.label,
      reasons,
      action: { type: 'resolveEvent', nationId: nation.id, uid: pending.uid, option: o.id },
    });
  }
  if (options.length === 0) {
    options.push({
      choice: 'let it ride',
      reasons: [{ factor: 'cannot afford any option', contribution: 0 }],
    });
  }
  return options;
}

function taxOptions(nation: Nation, content: Content, rng: Rng, pc: number): Option[] {
  const { minTaxRate, maxTaxRate } = content.balance.economy;
  const { taxStep, noise } = content.balance.ai;
  const cost = content.balance.politics.taxChangeCost;
  const p = content.balance.politics;
  const options: Option[] = [
    { choice: 'hold tax', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  if (pc < cost) return options;

  const reserve = nation.lastTick.revenue * content.balance.economy.reserveYearsOfRevenue;
  const fiscalPressure = clamp((reserve - nation.resources.treasury) / Math.max(1, reserve), -1, 1);
  const excess = nation.policy.taxRate - p.stabilityTaxThreshold;
  const businessAnger = power(nation, 'business') * (1 - approval(nation, 'business'));
  const militaryDemand = nation.policy.budget.military * nation.lastTick.maxTension;

  for (const dir of [1, -1] as const) {
    const next = nation.policy.taxRate + dir * taxStep;
    if (next < minTaxRate - 1e-9 || next > maxTaxRate + 1e-9) continue;
    const sign = dir; // +1 raising, -1 lowering
    const reasons: Reason[] = [
      {
        factor: fiscalPressure >= 0 ? 'treasury below reserve' : 'treasury above reserve',
        contribution: sign * 0.8 * fiscalPressure,
      },
      { factor: 'tax above stability threshold', contribution: -sign * 2 * excess },
      { factor: 'business unhappy with taxes', contribution: -sign * 1 * businessAnger },
      { factor: 'arms need funding', contribution: sign * 0.3 * militaryDemand },
      { factor: 'political cost', contribution: -0.02 * cost },
      { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
    ];
    options.push({
      choice: `${dir > 0 ? 'raise' : 'lower'} tax to ${Math.round(next * 100)}%`,
      reasons,
      action: { type: 'setTaxRate', nationId: nation.id, taxRate: round(next) },
    });
  }
  return options;
}

/** Replace a weak or disloyal minister, or hold. A replacement is a random new candidate. */
function cabinetOptions(nation: Nation, content: Content, rng: Rng, pc: number): Option[] {
  const x = content.balance.ministers;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'hold cabinet', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  if (pc < x.changeCost) return options;
  for (const m of nation.cabinet) {
    options.push({
      choice: `replace ${m.ministry} minister`,
      reasons: [
        { factor: `weak ${m.ministry} minister`, contribution: 1.5 * (0.5 - m.skill) },
        { factor: `disloyal ${m.ministry} minister`, contribution: 0.8 * (0.4 - m.loyalty) },
        {
          factor: 'their faction would be angered',
          contribution: -1.0 * power(nation, m.faction) * x.dismissFactionAnger * 5,
        },
        { factor: 'political cost', contribution: -0.02 * x.changeCost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'setMinister', nationId: nation.id, ministry: m.ministry },
    });
  }
  return options;
}

/** How far the nation is behind the mean tech count of its related nations, 0..1. */
function techLag(state: GameState, nation: Nation, content: Content): number {
  const others = state.relations
    .filter((r) => r.a === nation.id || r.b === nation.id)
    .map((r) => state.nations.find((n) => n.id === (r.a === nation.id ? r.b : r.a)))
    .filter((n): n is Nation => n !== undefined);
  if (others.length === 0) return 0;
  // Only the civilian and military tech base counts; air, naval and nuclear techs do not.
  const base = (n: Nation): number =>
    n.research.techs.filter((id) => {
      const branch = content.techs.find((t) => t.id === id)?.branch;
      return branch !== 'air' && branch !== 'naval' && branch !== 'nuclear';
    }).length;
  const mean = others.reduce((a, n) => a + base(n), 0) / others.length;
  return clamp((mean - base(nation)) / 5, 0, 1);
}

/** 0..1: how close home food production is to (or below) what people eat; 1 = at or under demand. */
function foodTightness(nation: Nation, content: Content): number {
  const demand = annualDemand(nation, content).food;
  if (demand <= 0) return 0;
  const ratio = nation.lastTick.resources.production.food / demand;
  return clamp((1.25 - ratio) / 0.25, 0, 1);
}

/** Shift research priority between branches, or hold. Wants follow what the nation is short of. */
function researchOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const r = content.balance.research;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    {
      choice: 'hold research priorities',
      reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }],
    },
  ];
  if (pc < r.priorityChangeCost) return options;
  const last = nation.lastTick.resources;
  const share = nation.research.priorities;
  const want: Record<BranchId, Reason[]> = {
    agriculture: [
      { factor: 'food shortage', contribution: 2 * (1 - last.satisfaction.food) },
      { factor: 'overworked land', contribution: 0.6 * (1 - last.health) },
    ],
    industry: [
      { factor: 'input shortage', contribution: 1.0 * (1 - last.civilianFactor) },
      { factor: 'growing economy', contribution: 0.3 },
    ],
    extraction: [{ factor: 'low extraction coverage', contribution: 1.5 * (1 - last.coverage) }],
    science: [{ factor: 'research is slow', contribution: 0.4 }],
    military: [
      { factor: 'at war', contribution: warsOf(state, nation.id).length > 0 ? 1.2 : 0 },
      { factor: 'rivals nearby', contribution: 0.3 },
    ],
    air: [
      { factor: 'at war', contribution: warsOf(state, nation.id).length > 0 ? 0.8 : 0 },
      { factor: 'air power matters', contribution: 0.2 },
    ],
    naval: [
      {
        factor: 'coastal and at war',
        contribution: nation.navy > 0.05 && warsOf(state, nation.id).length > 0 ? 0.8 : 0,
      },
      { factor: 'sea trade to protect', contribution: nation.navy > 0.05 ? 0.2 : -0.2 },
    ],
    nuclear: [
      { factor: 'tension with rivals', contribution: 0.6 * nation.lastTick.maxTension },
      { factor: 'nuclear race', contribution: nation.nuclear.programme ? 0.4 : 0 },
    ],
  };
  for (const to of BRANCH_IDS) {
    const finished = nextTech(nation, to, content) === undefined;
    for (const from of BRANCH_IDS) {
      if (from === to || share[from] < r.priorityStep) continue;
      // Farming keeps a floor, so food techs never dry up.
      if (from === 'agriculture' && share.agriculture - r.priorityStep < AGRICULTURE_FLOOR)
        continue;
      const reasons: Reason[] = [
        ...want[to].map((x) => ({ factor: `${to}: ${x.factor}`, contribution: x.contribution })),
        ...want[from].map((x) => ({
          factor: `${from}: ${x.factor}`,
          contribution: -x.contribution,
        })),
        {
          factor: `${to} already well funded`,
          contribution: -1.5 * (share[to] - RESEARCH_TARGET[to]),
        },
        { factor: `${to} has nothing left to research`, contribution: finished ? -2 : 0 },
        { factor: 'political cost', contribution: -0.02 * r.priorityChangeCost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ];
      const priorities = { ...share };
      priorities[from] -= r.priorityStep;
      priorities[to] += r.priorityStep;
      options.push({
        choice: `shift ${Math.round(r.priorityStep * 100)}% research ${from} -> ${to}`,
        reasons,
        action: { type: 'setResearchPriorities', nationId: nation.id, priorities },
      });
    }
  }
  return options;
}

function meanDependence(nation: Nation): number {
  const d = nation.lastTick.trade.dependence;
  return (d.food + d.timber + d.ore + d.fuel) / 4;
}

/**
 * Trade policy toward neighbours: propose a deal, impose an embargo, lift one of ours, or hold.
 * Deals are wanted by import-dependent nations with a short-handed industry; embargoes by
 * aggressive nations against tense, import-dependent rivals, at the cost of their own trade.
 */
function tradeOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const m = content.balance.market;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    { choice: 'hold trade policy', reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }] },
  ];
  const own = meanDependence(nation);
  const shortage = 1 - nation.lastTick.resources.civilianFactor;
  // Import tariff: raised when the treasury is thin and we hardly import, lowered when we depend on imports.
  const cash = nation.resources.treasury / Math.max(1, nation.lastTick.revenue);
  if (nation.tariff < m.maxTariff && pc >= m.tariffCost) {
    options.push({
      choice: 'raise the import tariff',
      reasons: [
        { factor: 'treasury is thin', contribution: 0.7 * (1 - Math.min(1, cash)) },
        { factor: 'few imports to lose', contribution: 0.6 * (0.3 - own) },
        { factor: 'already high tariff', contribution: -2 * nation.tariff },
        { factor: 'political cost', contribution: -0.02 * m.tariffCost },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: {
        type: 'setTariff',
        nationId: nation.id,
        rate: Math.min(m.maxTariff, nation.tariff + 0.1),
      },
    });
  }
  if (nation.tariff > 0) {
    options.push({
      choice: 'lower the import tariff',
      reasons: [
        { factor: 'import dependence', contribution: 1.2 * own },
        { factor: 'input shortage', contribution: 0.8 * shortage },
        { factor: 'treasury is comfortable', contribution: 0.4 * Math.min(1, cash) },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'setTariff', nationId: nation.id, rate: Math.max(0, nation.tariff - 0.1) },
    });
  }
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    if (warBetween(state, rel.a, rel.b)) continue; // no deals with an enemy
    const otherId = rel.a === nation.id ? rel.b : rel.a;
    const other = state.nations.find((n) => n.id === otherId);
    if (!other) continue;
    const touching = rel.border > 0 || rel.seaLinks > 0;
    const distant: Reason = {
      factor: 'distant partner',
      contribution: touching ? 0 : -0.5 * (1 - proximity(rel.distance, m.farDistance)),
    };
    const maxTension = dealMaxTension(nation, other, content, rel.grudge);
    const grudgeSum = rel.grudge.a + rel.grudge.b;
    const sameCulture: Reason = {
      factor: 'shared culture eases the deal',
      contribution: nation.culture === other.culture ? 0.3 : 0,
    };
    const claimPressure = claimedShare(state, nation, other) + claimedShare(state, other, nation);
    const jitter: Reason = { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise };

    if (rel.embargo === nation.id) {
      options.push({
        choice: `lift embargo on ${otherId}`,
        reasons: [
          { factor: 'tension has eased', contribution: 1.5 * (0.5 - rel.tension) },
          { factor: 'lost trade', contribution: 0.6 * own },
          { factor: 'aggressive leader', contribution: -0.4 * (nation.traits.aggressive - 0.5) },
          jitter,
        ],
        action: { type: 'setEmbargo', nationId: nation.id, target: otherId, on: false },
      });
    } else if (rel.embargo === null) {
      if (!rel.deal && rel.tension <= maxTension && pc >= m.dealCost) {
        options.push({
          choice: `propose trade deal to ${otherId}`,
          reasons: [
            { factor: 'import dependence', contribution: 1.2 * own },
            { factor: 'input shortage', contribution: 0.8 * shortage },
            {
              factor: 'low tension with partner',
              contribution: 0.6 * (maxTension - rel.tension),
            },
            { factor: 'political cost', contribution: -0.02 * m.dealCost },
            sameCulture,
            distant,
            jitter,
          ],
          action: { type: 'proposeTradeDeal', nationId: nation.id, target: otherId },
        });
      }
      if (pc >= m.embargoCost) {
        options.push({
          choice: `embargo ${otherId}`,
          reasons: [
            { factor: 'high tension with target', contribution: 1.5 * (rel.tension - 0.5) },
            { factor: 'international disapproval', contribution: -0.3 },
            { factor: 'claims between the two nations', contribution: 1.0 * claimPressure },
            { factor: 'old grudges', contribution: 1.0 * grudgeSum },
            { factor: 'target depends on imports', contribution: 0.5 * meanDependence(other) },
            { factor: 'aggressive leader', contribution: 0.5 * (nation.traits.aggressive - 0.5) },
            { factor: 'cautious leader', contribution: -0.4 * (nation.traits.cautious - 0.5) },
            { factor: 'we depend on imports too', contribution: -1.5 * own },
            { factor: 'political cost', contribution: -0.02 * m.embargoCost },
            distant,
            jitter,
          ],
          action: { type: 'setEmbargo', nationId: nation.id, target: otherId, on: true },
        });
      }
    }
  }
  return options;
}

/** This nation's side of a war, as the war's own orders key. */
function sideKey(war: { attacker: string }, id: string): 'attacker' | 'defender' {
  return war.attacker === id ? 'attacker' : 'defender';
}

/**
 * War decisions, one per month: stay as things are, start a war on a neighbour (or save the
 * political capital for one), change a war's stance and objective, or ask for peace.
 */
function warOptions(
  state: GameState,
  nation: Nation,
  content: Content,
  rng: Rng,
  pc: number,
): Option[] {
  const w = content.balance.war;
  const a = w.ai;
  const noise = content.balance.ai.noise;
  const options: Option[] = [
    {
      choice: 'hold course on war and peace',
      reasons: [{ factor: 'inertia', contribution: HOLD_BIAS }],
    },
  ];
  const mine = armyStrength(nation, content);
  const atWarCount = warsOf(state, nation.id).length;
  const calm = calmYears(state, content);

  // Start a war on a neighbour.
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find(
      (n) => n.id === (rel.a === nation.id ? rel.b : rel.a),
    ) as Nation;
    if (warBetween(state, nation.id, other.id) || state.tick < rel.truceUntil) continue;
    if (rel.border <= 0 && rel.seaLinks <= 0) continue;
    const grudge = rel.a === nation.id ? rel.grudge.a : rel.grudge.b;
    const view = believedView(state, nation, other, content);
    const ratio = mine / Math.max(1e-6, view.army);
    const scout = content.balance.intel.scoutBeforeWar;
    const cb = casusBelliAgainst(state, nation, other, content);
    const reasons: Reason[] = [
      { factor: 'reluctance to fight', contribution: -a.reluctance },
      { factor: 'tension with them', contribution: a.tension * rel.tension },
      { factor: 'old grudge', contribution: a.grudge * grudge },
      {
        factor: 'claims on their land',
        contribution: a.claims * claimedShare(state, nation, other),
      },
      { factor: 'stronger army', contribution: a.strengthEdge * clamp((ratio - 1) / 2, -1, 1) },
      // No nation starts a war it would plainly lose.
      { factor: 'outgunned', contribution: -2 * Math.max(0, 0.7 - ratio) },
      {
        factor: 'public backs war',
        contribution: a.warSupport * (nation.resources.warSupport - 0.4),
      },
      {
        factor: 'aggressive leader',
        contribution: a.aggressive * (nation.traits.aggressive - 0.5),
      },
      { factor: 'cautious leader', contribution: a.cautious * (nation.traits.cautious - 0.5) },
      { factor: 'already at war', contribution: -1.5 * atWarCount },
      { factor: 'stable at home', contribution: 0.6 * (nation.resources.stability - 0.5) },
      {
        factor: cb === 'none' ? 'no casus belli' : `casus belli: ${cb}`,
        contribution: cb === 'none' ? -0.4 : 0.2,
      },
      {
        factor: 'long peace in the world',
        contribution: a.peaceRestlessness * Math.min(1, calm / a.peaceRestYears),
      },
      { factor: 'treaty with them', contribution: rel.treaty ? -1 : 0 },
      {
        factor: 'they are nuclear-armed or under an umbrella',
        contribution: -deterrenceOf(state, other, content),
      },
      { factor: 'they look unstable (estimated)', contribution: 0.3 * (0.5 - view.stability) },
      {
        factor: 'poor picture of them',
        contribution: -1 * Math.max(0, scout - view.knowledge),
      },
      { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
    ];
    const label = `declare war on ${other.id}`;
    if (cannotDeclare(state, nation, other, content) === null) {
      options.push({
        choice: label,
        reasons,
        action: { type: 'declareWar', nationId: nation.id, target: other.id },
      });
    } else if (pc < declarationCost(state, nation, other, content)) {
      options.push({
        choice: `save political capital for war on ${other.id}`,
        reasons: [...reasons, { factor: 'not enough political capital yet', contribution: -0.05 }],
        saving: true,
      });
    }
  }

  // Orders and peace in the wars already under way.
  for (const war of warsOf(state, nation.id)) {
    const enemy = state.nations.find((n) => n.id === enemyOf(war, nation.id)) as Nation;
    const side = sideKey(war, nation.id);
    const current = war.orders[side];
    const ratio = mine / Math.max(1e-6, believedArmy(state, nation.id, enemy, content));
    const score = warScore(state, war, nation.id);
    const stance = ratio >= a.advanceRatio ? 'advance' : ratio >= 0.8 ? 'hold' : 'defend';
    const candidates = objectiveCandidates(state, war, nation.id, content);
    const best = candidates.reduce<number | null>((b, id) => {
      const pop = (state.map.provinces[id] as { population: number }).population;
      const bonus = enemy.capital === id ? 10 : 0;
      const bestPop =
        b === null
          ? -1
          : (state.map.provinces[b] as { population: number }).population +
            (enemy.capital === b ? 10 : 0);
      return pop + bonus > bestPop ? id : b;
    }, null);
    const objective = stance === 'advance' ? best : null;
    if (stance !== current.stance || (stance === 'advance' && current.objective !== objective)) {
      options.push({
        choice: `orders for ${war.id}: ${stance}${objective === null ? '' : ` toward province ${objective}`}`,
        reasons: [
          {
            factor: `army ratio ${Math.round(ratio * 100) / 100} calls for ${stance}`,
            contribution: 0.2 + 0.1 * Math.abs(ratio - 1),
          },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: {
          type: 'setFrontOrders',
          nationId: nation.id,
          warId: war.id,
          stance,
          objective,
        },
      });
    }
    // Air mission: bomb when the sky is ours, otherwise support the fronts.
    const sky = airShare(nation, enemy, content);
    const mission = sky > 0.6 && nation.air > 0.1 ? 'bomb' : 'support';
    if (mission !== current.airMission) {
      options.push({
        choice: `air mission for ${war.id}: ${mission}`,
        reasons: [
          {
            factor: `air superiority ${Math.round(sky * 100)}% favours ${mission}`,
            contribution: 0.2 + 0.4 * Math.abs(sky - 0.5),
          },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'setAirMission', nationId: nation.id, warId: war.id, mission },
      });
    }
    if (pc >= w.peaceCost && peaceAcceptable(state, war, nation.id, content)) {
      options.push({
        choice: `ask for peace in ${war.id}`,
        reasons: [
          { factor: 'losing the war', contribution: 2 * Math.max(0, -score - a.sueScore) },
          {
            factor: 'war support is low',
            contribution: 1.5 * Math.max(0, 0.45 - nation.resources.warSupport),
          },
          {
            factor: 'winning: impose terms',
            contribution: score >= w.peace.winScore ? 0.3 + score : 0,
          },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'proposePeace', nationId: nation.id, warId: war.id },
      });
    }
  }
  // Occupation policy: crack down where resistance is high, ease off where it is low.
  const load = partisanLoad(state, nation.id);
  if (load.held > 0 && pc >= w.occupation.policyChangeCost) {
    const wanted = load.mean > 0.5 ? 'strict' : load.mean < 0.2 ? 'lenient' : 'standard';
    if (wanted !== nation.occupationPolicy) {
      options.push({
        choice: `occupation policy: ${wanted}`,
        reasons: [
          {
            factor: `resistance in occupied land is ${Math.round(load.mean * 100)}%`,
            contribution: 0.25 + 0.3 * Math.abs(load.mean - 0.35),
          },
          { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
        ],
        action: { type: 'setOccupationPolicy', nationId: nation.id, policy: wanted },
      });
    }
  }
  // Rebels at home: put them down, give in, or ignore them.
  const rebelIds = rebelProvinces(state, nation);
  const wantedRebel: RebelPolicy =
    rebelIds.length === 0
      ? 'tolerate'
      : nation.government === 'democracy' || nation.resources.stability < 0.3
        ? 'concede'
        : 'suppress';
  if (wantedRebel !== nation.rebelPolicy) {
    options.push({
      choice: `rebel policy: ${wantedRebel}`,
      reasons: [
        {
          factor:
            rebelIds.length === 0
              ? 'no rebels left'
              : `${rebelIds.length} provinces have rebels (${nation.government})`,
          contribution: 0.3 + 0.2 * Math.min(1, rebelIds.length / 2),
        },
        { factor: 'noise', contribution: (rng.next() - 0.5) * 2 * noise },
      ],
      action: { type: 'setRebelPolicy', nationId: nation.id, policy: wantedRebel },
    });
  }
  return options;
}
