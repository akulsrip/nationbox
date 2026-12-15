import { aiActsThisTick, decide } from './ai/decide';
import type { DecisionRecord } from './ai/types';
import type { Action } from './actions/types';
import { defaultContent } from './content';
import type { Content } from './content/types';
import { applyAction } from './actions/apply';
import { cloneData } from './core/clone';
import { tick } from './tick';
import type { TickEvent } from './tick';
import type { GameState } from './state/types';

export interface StepResult {
  state: GameState;
  events: TickEvent[];
  decisions: DecisionRecord[];
}

/**
 * One full step of an AI-only world: every AI-controlled nation that is due decides, then the
 * tick runs with those actions. A future player layer would add its own actions to `extraActions`.
 */
export function stepWithAi(
  state: GameState,
  content: Content = defaultContent,
  extraActions: readonly Action[] = [],
): StepResult {
  const actions: Action[] = [...extraActions];
  const decisions: DecisionRecord[] = [];
  state.nations.forEach((nation, index) => {
    if (nation.defunct || !nation.aiControlled || !aiActsThisTick(state, index)) return;
    const out = decide(state, nation.id, content);
    actions.push(...out.actions);
    decisions.push(...out.decisions);
  });
  // Treaty proposals go first: they were judged on the state before any war declared this tick.
  const first = (x: Action): number => (x.type === 'proposeTreaty' ? 0 : 1);
  actions.sort((x, y) => first(x) - first(y));
  const result = tick(state, { actions, decisions }, content);
  return { state: result.state, events: result.events, decisions };
}

export interface ActionOutcome {
  action: Action;
  ok: boolean;
  /** Why the action was refused (only when `ok` is false). */
  reason?: string;
}

/**
 * Apply actions to a state between ticks (for a player acting while the clock is paused).
 * Same validation and costs as inside a tick; the input state is never modified. Applying them
 * here is the same as applying them first thing in the next tick.
 */
export function applyActions(
  state: GameState,
  actions: readonly Action[],
  content: Content = defaultContent,
): { state: GameState; outcomes: ActionOutcome[] } {
  const { map, ...rest } = state;
  const next: GameState = { ...cloneData(rest), map };
  const outcomes: ActionOutcome[] = [];
  for (const action of actions) {
    const result = applyAction(next, action, content);
    outcomes.push(result.ok ? { action, ok: true } : { action, ok: false, reason: result.reason });
  }
  return { state: next, outcomes };
}

/** Hand a nation to the player: the AI stops deciding for it. The input state is not modified. */
export function takeControl(state: GameState, nationId: string): GameState {
  return {
    ...state,
    nations: state.nations.map((n) => (n.id === nationId ? { ...n, aiControlled: false } : n)),
  };
}
