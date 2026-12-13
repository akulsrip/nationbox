import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import type { BudgetCategory, GameState, Nation, NationId } from '../state/types';
import { BUDGET_CATEGORIES } from '../state/types';
import type { Action } from '../actions/types';
import type { BranchId, Content } from '../content/types';
import { claimedShare, dealMaxTension } from '../systems/cultures';
import { BRANCH_IDS, nextTech } from '../systems/research';
import { conscriptionShare } from '../systems/economy';
import { annualDemand } from '../systems/resources';
import { proximity } from '../systems/market';
import type { DecisionRecord, Reason } from './types';

export interface AiOutput {
  actions: Action[];
  decisions: DecisionRecord[];
}

interface Option {
  choice: string;
  reasons: Reason[];
  action?: Action;
}

const HOLD_BIAS = 0.08;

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

  const budgetPick = pick(
    state,
    nation,
    'budget',
    budgetOptions(state, nation, content, rng, nation.resources.politicalCapital),
    content,
  );
  // Political capital left for the tax decision after any budget change this turn.
  const pcLeft =
    nation.resources.politicalCapital -
    (budgetPick.action ? content.balance.politics.budgetChangeCost : 0);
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
    researchOptions(nation, content, rng, pcAfterCabinet),
    content,
  );
  for (const picked of [budgetPick, taxPick, tradePick, cabinetPick, researchPick]) {
    out.decisions.push(picked.record);
    if (picked.action) out.actions.push(picked.action);
  }
  return out;
}

function pick(
  state: GameState,
  nation: Nation,
  kind: DecisionRecord['kind'],
  options: Option[],
  content: Content,
): { record: DecisionRecord; action: Action | undefined } {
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
  return Math.round(n * 1000) / 1000;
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
  const lag = techLag(state, nation);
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
function techLag(state: GameState, nation: Nation): number {
  const others = state.relations
    .filter((r) => r.a === nation.id || r.b === nation.id)
    .map((r) => state.nations.find((n) => n.id === (r.a === nation.id ? r.b : r.a)))
    .filter((n): n is Nation => n !== undefined);
  if (others.length === 0) return 0;
  const mean = others.reduce((a, n) => a + n.research.techs.length, 0) / others.length;
  return clamp((mean - nation.research.techs.length) / 5, 0, 1);
}

/** 0..1: how close home food production is to (or below) what people eat; 1 = at or under demand. */
function foodTightness(nation: Nation, content: Content): number {
  const demand = annualDemand(nation, content).food;
  if (demand <= 0) return 0;
  const ratio = nation.lastTick.resources.production.food / demand;
  return clamp((1.25 - ratio) / 0.25, 0, 1);
}

/** Shift research priority between branches, or hold. Wants follow what the nation is short of. */
function researchOptions(nation: Nation, content: Content, rng: Rng, pc: number): Option[] {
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
  };
  for (const to of BRANCH_IDS) {
    const finished = nextTech(nation, to, content) === undefined;
    for (const from of BRANCH_IDS) {
      if (from === to || share[from] < r.priorityStep) continue;
      const reasons: Reason[] = [
        ...want[to].map((x) => ({ factor: `${to}: ${x.factor}`, contribution: x.contribution })),
        ...want[from].map((x) => ({
          factor: `${from}: ${x.factor}`,
          contribution: -x.contribution,
        })),
        { factor: `${to} already well funded`, contribution: -1.5 * (share[to] - 0.25) },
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
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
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
