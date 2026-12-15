import { clamp } from '../core/math';
import type { Content, CreditRating, DebtMeasure, EventOptionDef } from '../content/types';
import type { GameState, Nation, Relation } from '../state/types';
import { pushNews } from './news';

/** The part of the game state a rating needs (the web snapshot has it too). */
export type DebtView = Pick<GameState, 'tick' | 'wars'>;

/**
 * PLACEHOLDER government bonds. A nation can borrow up to a limit set by its credit rating
 * (A to D, from debt against a year of revenue, stability and war). Interest at the rating's
 * rate is paid from the treasury before discretionary spending; unpaid interest is added to the
 * debt. After `defaultMissedYears` of mostly unpaid interest the nation defaults: part of the debt
 * is written off, every other nation trusts it less, stability takes a shock, and the bond
 * market is closed to it for years.
 */
export function creditRating(state: DebtView, nation: Nation, content: Content): CreditRating {
  const d = content.balance.debt;
  if (nation.debt.closedUntil > state.tick) return 'D';
  const ratio = nation.debt.principal / Math.max(1, nation.lastTick.revenue);
  const wars = state.wars.some((w) => w.attacker === nation.id || w.defender === nation.id);
  let level = ratio < d.ratioA ? 0 : ratio < d.ratioB ? 1 : ratio < d.ratioC ? 2 : 3;
  if (level === 0 && nation.resources.stability < d.minStabilityA) level = 1;
  if (wars && level < 3) level += 1;
  if (nation.debt.defaults > 0 && level < 2) level = 2;
  return (['A', 'B', 'C', 'D'] as const)[level] as CreditRating;
}

/** Yearly interest rate on the nation's debt. */
export function bondRate(state: DebtView, nation: Nation, content: Content): number {
  return content.balance.debt.rate[creditRating(state, nation, content)];
}

/** How much more the nation may borrow now. */
export function borrowRoom(state: DebtView, nation: Nation, content: Content): number {
  const rating = creditRating(state, nation, content);
  const limit = content.balance.debt.limitYears[rating] * nation.lastTick.revenue;
  return Math.max(0, limit - nation.debt.principal);
}

/** Pay this tick's interest from the treasury; call once per tick after revenue is in. */
export function serviceDebt(state: GameState, nation: Nation, dt: number, content: Content): void {
  const d = content.balance.debt;
  const debt = nation.debt;
  if (debt.principal <= 0) {
    debt.missedYears = 0;
    return;
  }
  const due = debt.principal * bondRate(state, nation, content) * dt;
  const paid = Math.min(due, Math.max(0, nation.resources.treasury));
  nation.resources.treasury -= paid;
  debt.principal += due - paid; // unpaid interest is capitalised
  if (paid < due * 0.5) debt.missedYears += dt;
  else debt.missedYears = Math.max(0, debt.missedYears - dt);
  const inCrisis = nation.events.pending.some((p) => p.template === 'debt_crisis');
  if (debt.missedYears >= d.defaultMissedYears && !inCrisis) defaultOnDebt(state, nation, content);
  if (debt.missedYears < 0.05) debt.warned = false;
}

export function defaultOnDebt(state: GameState, nation: Nation, content: Content): void {
  const d = content.balance.debt;
  const dpt = state.config.tickLength === 'week' ? 7 : 1;
  nation.debt.principal *= 1 - d.haircut;
  nation.debt.missedYears = 0;
  nation.debt.warned = false;
  nation.debt.defaults += 1;
  nation.debt.closedUntil = state.tick + Math.round((d.closedYears * 365) / dpt);
  nation.resources.stability = clamp(nation.resources.stability - d.stabilityShock, 0, 1);
  nation.diplomacy.betrayal = clamp(nation.diplomacy.betrayal + d.betrayal, 0, 1);
  for (const rel of state.relations as Relation[]) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    rel.trust = clamp(rel.trust - d.trustLoss, 0, 1);
    rel.opinion = clamp(rel.opinion - d.opinionLoss, 0, 1);
  }
  pushNews(
    state,
    {
      kind: 'debtDefault',
      nations: [nation.id],
      subject: nation.id,
      polarity: 'bad',
      detail: null,
      importance: 3,
    },
    content,
  );
}

export type DebtResult = { ok: true } | { ok: false; reason: string };

/** Borrow `amount` by selling bonds, within the rating's limit. */
export function issueBonds(
  state: GameState,
  nation: Nation,
  amount: number,
  content: Content,
): DebtResult {
  if (!Number.isFinite(amount) || amount <= 0)
    return { ok: false, reason: 'amount must be positive' };
  if (nation.debt.closedUntil > state.tick)
    return { ok: false, reason: 'bond market closed after a default' };
  const room = borrowRoom(state, nation, content);
  if (amount > room + 1e-9) return { ok: false, reason: `can borrow at most ${room.toFixed(1)}` };
  nation.debt.principal += amount;
  nation.resources.treasury += amount;
  return { ok: true };
}

/** Repay `amount` of the debt from the treasury. */
export function repayBonds(nation: Nation, amount: number): DebtResult {
  if (!Number.isFinite(amount) || amount <= 0)
    return { ok: false, reason: 'amount must be positive' };
  if (amount > nation.debt.principal + 1e-9) return { ok: false, reason: 'more than is owed' };
  if (amount > nation.resources.treasury + 1e-9)
    return { ok: false, reason: 'not enough in the treasury' };
  nation.debt.principal -= amount;
  nation.resources.treasury -= amount;
  return { ok: true };
}

/** The nation most willing to take over part of this one's debt, or null. */
export function bailoutLender(
  state: Pick<GameState, 'nations' | 'relations' | 'wars'>,
  nation: Nation,
  content: Content,
): Nation | null {
  const d = content.balance.debt;
  const amount = nation.debt.principal * d.bailoutShare;
  let best: Nation | null = null;
  let bestScore = -1;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    if (rel.trust < d.bailoutMinTrust || rel.opinion < d.bailoutMinOpinion) continue;
    const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
    if (!other || other.resources.treasury < amount * 1.2) continue;
    if (state.wars.some((w) => w.attacker === other.id || w.defender === other.id)) continue;
    if (other.overlord === nation.id || nation.overlord === other.id) continue;
    const score = rel.trust + rel.opinion;
    if (score > bestScore) {
      bestScore = score;
      best = other;
    }
  }
  return best;
}

/** Why an event option cannot be chosen now, or null. */
export function optionBlocked(
  state: Pick<GameState, 'nations' | 'relations' | 'wars'>,
  nation: Nation,
  option: EventOptionDef,
  content: Content,
): string | null {
  if (option.requires === 'lender' && !bailoutLender(state, nation, content)) {
    return 'no friendly nation can lend right now';
  }
  return null;
}

/** Carry out a debt-crisis measure chosen in the debt_crisis event. */
export function applyDebtMeasure(
  state: GameState,
  nation: Nation,
  measure: DebtMeasure,
  content: Content,
): void {
  const d = content.balance.debt;
  const calm = () => {
    nation.debt.missedYears = 0;
    nation.debt.warned = false;
  };
  // The crisis may have passed while the event waited (debt repaid, arrears cleared).
  if (
    measure !== 'austerity' &&
    (nation.debt.principal <= 0 || nation.debt.missedYears < d.warnMissedYears)
  ) {
    calm();
    return;
  }
  if (measure === 'repudiate' || measure === 'default') {
    defaultOnDebt(state, nation, content);
    return;
  }
  if (measure === 'austerity') {
    const e = content.balance.economy;
    nation.policy.taxRate = clamp(
      nation.policy.taxRate + d.austerityTax,
      e.minTaxRate,
      e.maxTaxRate,
    );
    calm();
    return;
  }
  const lender = bailoutLender(state, nation, content);
  if (!lender) {
    calm();
    return;
  }
  const amount = nation.debt.principal * d.bailoutShare;
  lender.resources.treasury -= amount;
  nation.debt.principal -= amount;
  state.loans.push({ lender: lender.id, borrower: nation.id, balance: amount, missedYears: 0 });
  const rel = state.relations.find(
    (r) => (r.a === lender.id && r.b === nation.id) || (r.a === nation.id && r.b === lender.id),
  );
  if (rel) rel.opinion = clamp(rel.opinion + 0.05, 0, 1);
  calm();
}
