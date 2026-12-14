import type { Content, DecreeDef } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { applyEffects } from './events';

/**
 * PLACEHOLDER decrees and campaigns (data/decrees.json, see docs/decrees.md): ways to spend
 * political capital on the nation itself. Effects are the same ones events use. The cooldown
 * is kept in `events.lastFired` under the key `decree:<id>`.
 */

export function decreeDef(content: Content, id: string): DecreeDef | undefined {
  return content.decrees.decrees.find((d) => d.id === id);
}

/** Political capital a nation pays for a decree (some are cheaper under some governments). */
export function decreeCost(nation: Nation, def: DecreeDef): number {
  return def.costByGovernment?.[nation.government] ?? def.cost;
}

/** Money a decree takes up front. */
export function decreeMoney(nation: Nation, def: DecreeDef): number {
  return (def.money ?? 0) * nation.lastTick.revenue;
}

/** Ticks left before the decree can be issued again (0 when ready). */
export function decreeCooldownLeft(state: GameState, nation: Nation, def: DecreeDef): number {
  const last = nation.events.lastFired[`decree:${def.id}`];
  if (last === undefined) return 0;
  const ready = last + Math.ceil(def.cooldownYears / yearsPerTick(state));
  return Math.max(0, ready - state.tick);
}

/** Why a decree cannot be issued right now, or null. */
export function cannotIssue(
  state: GameState,
  nation: Nation,
  id: string,
  content: Content,
): string | null {
  const def = decreeDef(content, id);
  if (!def) return `unknown decree ${id}`;
  if (def.governments && !def.governments.includes(nation.government)) {
    return `not available to a ${nation.government}`;
  }
  const left = decreeCooldownLeft(state, nation, def);
  if (left > 0) return 'issued too recently';
  const cost = decreeCost(nation, def);
  if (nation.resources.politicalCapital < cost) return `needs ${cost} political capital`;
  if (nation.resources.treasury < decreeMoney(nation, def)) return 'not enough money';
  return null;
}

/** Issue a decree (already validated with cannotIssue). Mutates the state. */
export function issueDecree(state: GameState, nation: Nation, id: string, content: Content): void {
  const def = decreeDef(content, id) as DecreeDef;
  nation.resources.politicalCapital -= decreeCost(nation, def);
  nation.resources.treasury -= decreeMoney(nation, def);
  nation.events.lastFired[`decree:${id}`] = state.tick;
  applyEffects(
    state,
    nation,
    {
      uid: -state.tick,
      template: `decree:${id}`,
      since: state.tick,
      ministry: null,
      ministerName: null,
      faction: null,
    },
    def.effects,
    content,
  );
}

/** True while a home propaganda campaign is running (the domestic paper prints the official line). */
export function propagandaRunning(nation: Nation): boolean {
  return nation.events.modifiers.some((m) => m.label === 'Propaganda drive');
}
