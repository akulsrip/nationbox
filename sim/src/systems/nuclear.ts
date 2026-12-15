import { Rng } from '../core/rng';
import { liveNations } from './annex';
import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation, ProvinceState } from '../state/types';
import { yearsPerTick } from './economy';
import { knowledgeOf } from './intel';
import { pushNews } from './news';
import { techMultiplier } from './research';

/**
 * PLACEHOLDER nuclear weapons (see docs/nuclear.md, `balance.nuclear`): a programme, an arsenal,
 * deterrence and strikes.
 */

export type Delivery = 'bomber' | 'missile' | 'submarine';

export const knows = (nation: Nation, tech: string): boolean =>
  nation.research.techs.includes(tech);

/** Whole warheads ready to use. */
export const warheadCount = (nation: Nation): number => Math.floor(nation.nuclear.warheads + 1e-9);

/** The delivery systems a nation has. */
export function deliveries(nation: Nation): Delivery[] {
  const out: Delivery[] = [];
  if (knows(nation, 'strategic_bombers') && nation.air > 0.05) out.push('bomber');
  if (knows(nation, 'ballistic_missiles')) out.push('missile');
  if (
    knows(nation, 'ballistic_missiles') &&
    knows(nation, 'ballistic_submarines') &&
    nation.navy > 0.05
  )
    out.push('submarine');
  return out;
}

/** The delivery most likely to get through to `target`, with its chance. */
export function bestDelivery(
  nation: Nation,
  target: Nation,
  content: Content,
): { delivery: Delivery; chance: number } | null {
  const b = content.balance.nuclear;
  let best: { delivery: Delivery; chance: number } | null = null;
  for (const d of deliveries(nation)) {
    let chance = b.reliability[d];
    if (d === 'bomber') {
      const share = target.air / Math.max(1e-9, target.air + nation.air);
      chance *= 1 - b.airDefence * share;
    } else if (knows(target, 'missile_defence')) {
      chance *= 1 - b.missileDefence;
    }
    if (!best || chance > best.chance) best = { delivery: d, chance };
  }
  return best;
}

/** Can this nation start a programme now? Returns a reason when not. */
export function cannotStartProgramme(nation: Nation): string | null {
  if (nation.nuclear.programme) return 'a programme is already under way';
  if (!knows(nation, 'nuclear_fission')) return 'needs nuclear fission';
  return null;
}

function worldOpinion(state: GameState, nation: Nation, opinion: number, trust: number): void {
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    rel.opinion = clamp01(rel.opinion - opinion);
    rel.trust = clamp01(rel.trust - trust);
  }
  nation.diplomacy.betrayal = clamp01(nation.diplomacy.betrayal + trust * 0.5);
}

/** One tick of one nation's programme, arsenal and devastation. */
export function updateNuclear(state: GameState, nation: Nation, content: Content): void {
  const b = content.balance.nuclear;
  const n = nation.nuclear;
  const dt = yearsPerTick(state);
  for (const id of nation.provinces) {
    const ps = state.provinceState[id] as ProvinceState;
    if (ps.devastation > 0)
      ps.devastation = Math.max(0, ps.devastation - b.devastationDecayPerYear * dt);
  }
  if (!n.programme) return;
  const money = b.moneyPerYearShare * nation.lastTick.revenue * dt;
  if (nation.resources.treasury < money) return; // stalled for lack of money
  const need = b.uraniumPerYear * dt;
  const supply = need > 0 ? Math.min(1, nation.stockpile.uranium / need) : 1;
  nation.resources.treasury -= money * supply;
  nation.stockpile.uranium = Math.max(0, nation.stockpile.uranium - need * supply);
  if (n.progress < 1) {
    n.progress = Math.min(
      1,
      n.progress +
        (dt / b.yearsToBuild) * techMultiplier(nation, 'researchSpeed', content) * supply,
    );
  } else if (knows(nation, 'atomic_weapons')) {
    if (!n.tested) {
      n.warheads = 1;
      n.tested = true;
      pushNews(
        state,
        {
          kind: 'nuclearTest',
          nations: [nation.id],
          subject: nation.id,
          polarity: 'bad',
          detail: null,
          importance: 3,
        },
        content,
      );
      worldOpinion(state, nation, b.testOpinion, 0);
    } else {
      n.warheads = Math.min(b.maxWarheads, n.warheads + b.warheadsPerYear * supply * dt);
    }
  }
  if (!n.tested && !n.revealed) {
    let seen = 0;
    for (const other of liveNations(state)) {
      if (other.id !== nation.id) seen = Math.max(seen, knowledgeOf(state, other, nation, content));
    }
    const rng = Rng.fromSeed('nuclear', state.seed, state.tick, nation.id);
    if (rng.chance(b.revealPerYearPerKnowledge * seen * dt)) {
      n.revealed = true;
      pushNews(
        state,
        {
          kind: 'nuclearProgramme',
          nations: [nation.id],
          subject: nation.id,
          polarity: 'bad',
          detail: null,
          importance: 3,
        },
        content,
      );
      worldOpinion(state, nation, b.testOpinion * 0.5, 0);
    }
  }
}

/** Does the world know that this nation has (or is building) the bomb? */
export const publiclyNuclear = (nation: Nation): boolean =>
  nation.nuclear.tested || nation.nuclear.revealed;

/**
 * How much a nuclear defender deters an attacker: its own arsenal weighs most, the arsenals of
 * its treaty partners count as an umbrella. Zero when nobody known is armed.
 */
export function deterrenceOf(state: GameState, target: Nation, content: Content): number {
  const b = content.balance.nuclear;
  let d = 0;
  if (warheadCount(target) > 0 && target.nuclear.tested) d += b.deterrence;
  for (const rel of state.relations) {
    if (!rel.treaty || (rel.treaty.kind !== 'alliance' && rel.treaty.kind !== 'defensive'))
      continue;
    const otherId = rel.a === target.id ? rel.b : rel.b === target.id ? rel.a : null;
    if (otherId === null) continue;
    const other = state.nations.find((x) => x.id === otherId);
    if (other && warheadCount(other) > 0 && other.nuclear.tested) d += b.umbrella;
  }
  return d;
}

/** Why a strike cannot be launched, or null. */
export function cannotStrike(
  state: GameState,
  nation: Nation,
  warId: string,
  province: number,
  content: Content,
): string | null {
  const b = content.balance.nuclear;
  const war = state.wars.find((w) => w.id === warId);
  if (!war || (war.attacker !== nation.id && war.defender !== nation.id)) return 'not in that war';
  const enemyId = war.attacker === nation.id ? war.defender : war.attacker;
  const enemy = state.nations.find((x) => x.id === enemyId) as Nation;
  const ps = state.provinceState[province];
  if (!ps || !enemy.provinces.includes(province)) return 'not an enemy province';
  if (ps.occupier === nation.id) return 'you already hold that province';
  if (ps.devastation >= 0.5) return 'already devastated';
  if (warheadCount(nation) < 1) return 'no warheads';
  if (!bestDelivery(nation, enemy, content)) return 'no way to deliver it';
  const days = (state.tick - nation.nuclear.lastStrike) * (365 * yearsPerTick(state));
  if (nation.nuclear.lastStrike >= 0 && days < b.cooldownDays) return 'strike cooldown';
  return null;
}

/** Launch a strike. Caller checks `cannotStrike` first. */
export function launchStrike(
  state: GameState,
  nation: Nation,
  warId: string,
  province: number,
  content: Content,
): { hit: boolean } {
  const b = content.balance.nuclear;
  const war = state.wars.find((w) => w.id === warId);
  if (!war) return { hit: false };
  const enemyId = war.attacker === nation.id ? war.defender : war.attacker;
  const enemy = state.nations.find((x) => x.id === enemyId) as Nation;
  const way = bestDelivery(nation, enemy, content);
  nation.nuclear.warheads -= 1;
  nation.nuclear.tested = true;
  nation.nuclear.lastStrike = state.tick;
  const rng = Rng.fromSeed('strike', state.seed, state.tick, nation.id);
  const hit = way !== null && rng.chance(way.chance);
  const outrage = hit ? 1 : b.failedStrikeShare;
  worldOpinion(state, nation, b.outrageOpinion * outrage, b.outrageTrust * outrage);
  const r = nation.resources;
  r.stability = clamp01(r.stability - b.userStability * outrage);
  r.warSupport = clamp01(r.warSupport - b.userWarSupport * outrage);
  for (const f of nation.factions) {
    if (f.id === 'ideological' || f.id === 'workers')
      f.approval = clamp01(f.approval - b.userApproval * outrage);
  }
  if (hit) {
    (state.provinceState[province] as ProvinceState).devastation = 1;
    const share = 1 / Math.max(1, enemy.provinces.length);
    enemy.population = Math.max(0.1, enemy.population * (1 - b.casualtyShare * share));
    for (const key of Object.keys(enemy.forces) as (keyof typeof enemy.forces)[]) {
      enemy.forces[key] *= 1 - b.forceLossShare;
    }
    enemy.resources.stability = clamp01(enemy.resources.stability - b.targetStability);
    enemy.resources.warSupport = clamp01(enemy.resources.warSupport - b.targetWarSupport);
  }
  pushNews(
    state,
    {
      kind: 'nuclearStrike',
      nations: [nation.id, enemy.id],
      subject: nation.id,
      polarity: 'bad',
      detail: hit ? 'hit' : 'intercepted',
      importance: 3,
    },
    content,
  );
  return { hit };
}

/** The province an AI would strike: the enemy's most populous one (its capital if tied). */
export function strikeTarget(state: GameState, enemy: Nation): number {
  let best = enemy.capital;
  let bestPop = -1;
  for (const id of enemy.provinces) {
    const p = state.map.provinces[id];
    const ps = state.provinceState[id];
    if (!p || !ps || ps.devastation >= 0.5) continue;
    if (p.population > bestPop) {
      best = id;
      bestPop = p.population;
    }
  }
  return best;
}
