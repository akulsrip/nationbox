import { applyAction } from './actions/apply';
import { liveNations, updateIntegration } from './systems/annex';
import { foldCash } from './systems/cash';
import type { Action } from './actions/types';
import type { DecisionRecord } from './ai/types';
import { dateAtTick } from './core/calendar';
import { cloneData } from './core/clone';
import { Rng } from './core/rng';
import { defaultContent } from './content';
import type { Content, Ministry } from './content/types';
import { updateCabinet } from './systems/ministers';
import { updateResearch } from './systems/research';
import { updateLeaders } from './systems/leaders';
import type { CoupNotice } from './systems/coups';
import { updateGenerals } from './systems/generals';
import { updateNuclear } from './systems/nuclear';
import { updateOpposition } from './systems/opposition';
import { updateEconomy, updatePoliticalCapital } from './systems/economy';
import { consumeResources, produceResources } from './systems/resources';
import { updateMarket } from './systems/market';
import { updateDiscovery } from './systems/discovery';
import { updateForces, updateWars } from './systems/war';
import { updateFleets } from './systems/fleets';
import { updateInteractions } from './systems/interactions';
import { updateUnrest } from './systems/cultures';
import { updateRebels } from './systems/rebels';
import { updateConstruction } from './systems/construction';
import { updateIdeology } from './systems/ideology';
import { updateClasses } from './systems/population';
import { updateDiplomacy } from './systems/diplomacy';
import { updatePacts } from './systems/pacts';
import { updateEvents } from './systems/events';
import type { EventNotice } from './systems/events';
import { recordNews } from './systems/news';
import { updateIntel } from './systems/intel';
import { updateLaws } from './systems/laws';
import { updateRegime } from './systems/regime';
import { updatePowers } from './systems/powers';
import { updateRevolution } from './systems/revolution';
import type { RevolutionNotice } from './systems/revolution';
import { updateParliament } from './systems/parliament';
import { updatePolitics } from './systems/politics';
import type { GameState } from './state/types';

export interface TickInput {
  actions: readonly Action[];
  /** AI/player decisions to record in each nation's history (with their reasons). */
  decisions?: readonly DecisionRecord[];
}

export type TickEvent =
  | { type: 'actionRejected'; action: Action; reason: string }
  | { type: 'ministerResigned'; nationId: string; ministry: Ministry; name: string }
  | { type: 'election'; nationId: string }
  | { type: 'eventPending'; notice: EventNotice }
  | { type: 'eventAuto'; notice: EventNotice }
  | CoupNotice
  | RevolutionNotice;

export interface TickResult {
  state: GameState;
  events: TickEvent[];
}

/**
 * Advance the game by one tick. Pure: the input state is never modified.
 * Order: apply actions, nation interactions, production, world market, per-nation consumption, economy then politics, advance the clock.
 */
export function tick(
  prev: GameState,
  input: TickInput = { actions: [] },
  content: Content = defaultContent,
): TickResult {
  // The map is static, so it is shared rather than copied on every tick.
  const { map, ...rest } = prev;
  const state: GameState = { ...cloneData(rest), map };
  const events: TickEvent[] = [];

  for (const action of input.actions) {
    const result = applyAction(state, action, content);
    if (!result.ok) events.push({ type: 'actionRejected', action, reason: result.reason });
  }

  const rng = new Rng(state.rng);
  updateInteractions(state, rng, content);
  updateDiplomacy(state, content);
  const pactRng = Rng.fromSeed('pacts', state.seed, state.tick);
  updatePacts(state, content, () => pactRng.next());
  for (const r of updateCabinet(state, rng, content))
    events.push({ type: 'ministerResigned', ...r });
  updateDiscovery(state, rng, content);
  state.rng = rng.state();

  for (const nation of liveNations(state)) {
    for (const notice of updateEvents(state, nation, content)) {
      events.push({ type: notice.auto ? 'eventAuto' : 'eventPending', notice });
    }
    updateRegime(state, nation, content);
    updateLaws(state, nation, content);
    produceResources(state, nation, content);
  }
  updateMarket(state, content);
  for (const nation of liveNations(state)) {
    consumeResources(state, nation, content);
    updateEconomy(state, nation, content);
    updateForces(state, nation, content);
    updateFleets(state, nation, content);
    updateResearch(state, nation, content);
    updateIntel(state, nation, content);
    updatePoliticalCapital(state, nation, content);
    updateIntegration(state, nation, content);
    updateUnrest(state, nation, content);
    updateRebels(state, nation, content);
    updateConstruction(state, nation, content);
    updateClasses(state, nation, content);
    updateIdeology(
      state,
      nation,
      Rng.fromSeed('ideologyDrift', state.seed, state.tick, nation.id),
      content,
    );
    updatePolitics(state, nation, content);
    const electionRng = Rng.fromSeed('election', state.seed, state.tick, nation.id);
    const elected = updateParliament(state, nation, electionRng, content);
    if (elected) events.push({ type: 'election', nationId: nation.id });
    for (const n of updateLeaders(state, nation, elected, content)) events.push(n);
    updatePowers(state, nation);
    for (const n of updateRevolution(
      state,
      nation,
      Rng.fromSeed('revolution', state.seed, state.tick, nation.id),
      content,
    ))
      events.push(n);
    updateGenerals(state, nation, content);
    updateNuclear(state, nation, content);
  }

  updateOpposition(state, content);
  updateWars(state, content);
  for (const nation of liveNations(state)) foldCash(state, nation, content);

  for (const decision of input.decisions ?? []) {
    const nation = state.nations.find((n) => n.id === decision.nationId);
    if (!nation) continue;
    nation.recentDecisions.push(decision);
    const keep = content.balance.ai.recentDecisionsKept;
    if (nation.recentDecisions.length > keep) {
      nation.recentDecisions.splice(0, nation.recentDecisions.length - keep);
    }
  }

  recordNews(prev, state, events, content);
  state.tick += 1;
  state.date = dateAtTick(state.config.startDate, state.config.tickLength, state.tick);
  return { state, events };
}
