import { clamp } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import {
  applyDemand,
  cannotContract,
  cannotUltimatum,
  enactContract,
  enactPact,
  evaluatePact,
  ultimatumAccepted,
} from './pacts';
import { cannotDeclare, relationOf, startWar } from './war';

/**
 * Answers to pact, contract and ultimatum offers that AI nations make to a player-controlled
 * nation (PLACEHOLDER; the proposer already paid the political capital). Accepting enacts the
 * deal when it is still valid; declining an ultimatum costs the proposer's opinion and raises
 * tension, and an aggressive proposer that out-guns the target goes to war.
 */
export function answerPactOffer(
  state: GameState,
  nation: Nation,
  uid: number,
  accept: boolean,
  content: Content,
): { ok: true } | { ok: false; reason: string } {
  const offer = nation.diplomacy.pactOffers.find((o) => o.uid === uid);
  if (!offer) return { ok: false, reason: `no offer ${uid}` };
  nation.diplomacy.pactOffers = nation.diplomacy.pactOffers.filter((o) => o.uid !== uid);
  const from = state.nations.find((n) => n.id === offer.from);
  const rel = relationOf(state, nation.id, offer.from);
  if (!from || !rel) return { ok: true };
  const b = offer.body;
  const p = content.balance.pacts;
  if (b.kind === 'ultimatum') {
    const still = cannotUltimatum(state, from, nation.id, b.demand, content, true);
    if (still) return { ok: true }; // the moment has passed
    if (accept) {
      applyDemand(state, from, nation, b.demand, content);
      return { ok: true };
    }
    rel.tension = clamp(rel.tension + p.ultimatumRefuseTension, 0, 1);
    rel.opinion = clamp(rel.opinion - p.ultimatumRefuseOpinion, 0, 1);
    const stronger = ultimatumAccepted(from, nation, b.demand, content);
    if (
      stronger &&
      from.traits.aggressive >= 0.5 &&
      cannotDeclare(state, from, nation, content) === null
    ) {
      startWar(state, from, nation, content);
    }
    return { ok: true };
  }
  if (!accept) return { ok: true };
  if (b.kind === 'pact') {
    const ev = evaluatePact(state, from.id, nation.id, b.pact, content);
    if (ev.blocked) return { ok: false, reason: ev.blocked };
    enactPact(rel, b.pact);
    return { ok: true };
  }
  const terms = { resource: b.resource, amount: b.amount, years: b.years, sells: b.sells };
  const why = cannotContract(state, from, nation.id, terms, content);
  if (why) return { ok: false, reason: why };
  enactContract(state, from, nation.id, terms);
  return { ok: true };
}
