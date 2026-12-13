import { aiActsThisTick, decide } from './ai/decide';
import type { DecisionRecord } from './ai/types';
import type { Action } from './actions/types';
import { defaultContent } from './content';
import type { Content } from './content/types';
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
    if (!nation.aiControlled || !aiActsThisTick(state, index)) return;
    const out = decide(state, nation.id, content);
    actions.push(...out.actions);
    decisions.push(...out.decisions);
  });
  const result = tick(state, { actions, decisions }, content);
  return { state: result.state, events: result.events, decisions };
}
