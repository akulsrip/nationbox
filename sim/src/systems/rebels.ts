import { clamp01 } from '../core/math';
import { liveNations } from './annex';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { yearOf } from './leaders';
import { refreshRelations, transferProvince } from './war';

/**
 * PLACEHOLDER rebellions, secession and incumbency fatigue (data/balance.json "rebels").
 * Rebels grow where separatist unrest is high and the nation is unstable. Held provinces yield
 * nothing and drain stability. The government can tolerate, suppress or concede; rebels that
 * hold a province for years break it away to a bordering nation of the same culture.
 */

/** Share (0..1) of the nation's population living in provinces the rebels hold. */
export function rebelShare(
  state: Pick<GameState, 'map' | 'provinceState'>,
  nation: Nation,
  content: Content,
): number {
  const hold = content.balance.rebels.holdAt;
  let rebel = 0;
  let total = 0;
  for (const id of nation.provinces) {
    const pop = state.map.provinces[id]?.population ?? 0;
    total += pop;
    if ((state.provinceState[id]?.rebels ?? 0) >= hold) rebel += pop;
  }
  return total > 0 ? rebel / total : 0;
}

/** Ids of the nation's provinces with any real rebel presence (at least a fifth). */
export function rebelProvinces(state: Pick<GameState, 'provinceState'>, nation: Nation): number[] {
  return nation.provinces.filter((id) => (state.provinceState[id]?.rebels ?? 0) >= 0.2);
}

/** 0..1 weariness with the leader: years in office, less relief from decrees. */
export function fatigueOf(
  state: Pick<GameState, 'date'>,
  nation: Nation,
  content: Content,
): number {
  const years = yearOf(state) - nation.leader.sinceYear - nation.fatigueRelief;
  return clamp01(years / content.balance.rebels.fatigueYears);
}

function secessionTarget(state: GameState, nation: Nation, id: number): Nation | null {
  const province = state.map.provinces[id];
  if (!province) return null;
  const owner = new Map<number, string>();
  for (const n of liveNations(state)) for (const p of n.provinces) owner.set(p, n.id);
  let best: Nation | null = null;
  for (const nb of province.neighbours) {
    const ownerId = owner.get(nb.id);
    if (!ownerId || ownerId === nation.id) continue;
    const other = state.nations.find((n) => n.id === ownerId);
    if (other && other.culture === province.culture) {
      if (!best || other.provinces.length > best.provinces.length) best = other;
    }
  }
  return best;
}

/** One tick of rebel growth, the government's answer and secession for one nation. */
export function updateRebels(state: GameState, nation: Nation, content: Content): void {
  const b = content.balance.rebels;
  const dt = yearsPerTick(state);
  const stability = nation.resources.stability;
  let present = 0;
  let seceded = false;
  for (const id of [...nation.provinces]) {
    const ps = state.provinceState[id];
    if (!ps) continue;
    const pressure =
      Math.max(0, ps.unrest - b.unrestThreshold) / (1 - b.unrestThreshold) +
      Math.max(0, b.stabilityThreshold - stability);
    const live = ps.unrest > b.unrestThreshold && stability < b.stabilityThreshold;
    let rebels = ps.rebels;
    if (live) rebels += b.growPerYear * pressure * dt * 4;
    else rebels -= b.decayPerYear * dt;
    if (nation.rebelPolicy === 'suppress' && rebels > 0) {
      rebels -= b.suppressPerYear * dt;
      ps.unrest = clamp01(ps.unrest + b.suppressUnrestPerYear * dt);
    } else if (nation.rebelPolicy === 'concede' && rebels > 0) {
      rebels -= b.concedePerYear * dt;
      ps.unrest = clamp01(ps.unrest - b.concedeUnrestPerYear * dt);
    }
    ps.rebels = clamp01(rebels);
    if (ps.rebels >= 0.2) present += 1;
    if (ps.rebels >= b.secedeAt) ps.rebelYears += dt;
    else ps.rebelYears = Math.max(0, ps.rebelYears - dt);

    if (
      !seceded &&
      ps.rebelYears >= b.secedeYears &&
      stability < b.secedeStability &&
      id !== nation.capital &&
      nation.provinces.length > b.minProvinces &&
      !ps.occupier &&
      (!nation.lastSecession ||
        (state.tick - nation.lastSecession.tick) * dt >= b.secessionCooldownYears)
    ) {
      const to = secessionTarget(state, nation, id);
      if (to) {
        transferProvince(state, id, nation, to);
        ps.rebels = 0;
        ps.rebelYears = 0;
        ps.unrest = 0;
        nation.lastSecession = { tick: state.tick, to: to.id };
        nation.resources.stability = clamp01(nation.resources.stability - b.secessionStability);
        refreshRelations(state, content);
        seceded = true;
      }
    }
  }
  // The policy has a running cost while rebels are around.
  if (present > 0 && nation.rebelPolicy !== 'tolerate') {
    const share = nation.rebelPolicy === 'suppress' ? b.suppressCost : b.concedeCost;
    nation.resources.treasury = Math.max(
      0,
      nation.resources.treasury - share * nation.lastTick.revenue * dt,
    );
  }
}

/** Stability target change from rebels and leader fatigue. */
export function rebelStability(state: GameState, nation: Nation, content: Content): number {
  const b = content.balance.rebels;
  const conceding = nation.rebelPolicy === 'concede' && rebelProvinces(state, nation).length > 0;
  return (
    b.stabilityPerRebelShare * rebelShare(state, nation, content) +
    (conceding ? b.concedeStability : 0) +
    b.stabilityPerFatigue * fatigueOf(state, nation, content)
  );
}

/** Supply multiplier lost to rebels. */
export function rebelSupplyLoss(state: GameState, nation: Nation, content: Content): number {
  return content.balance.rebels.supplyPenalty * rebelShare(state, nation, content);
}
