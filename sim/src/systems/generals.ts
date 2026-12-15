import type { Rng } from '../core/rng';
import { Rng as RngClass } from '../core/rng';
import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import { generateName, soundSetById } from '../worldgen';
import type { WorldMap } from '../worldgen';
import type { General, GameState, GeneralTrait, Nation, War } from '../state/types';
import { yearsPerTick } from './economy';

const TRAITS: GeneralTrait[] = ['aggressive', 'cautious', 'logistician'];

function yearNow(state: Pick<GameState, 'date'>): number {
  const d = state.date;
  return d.year + (d.month - 1) / 12 + (d.day - 1) / 365;
}

export function generalAge(state: Pick<GameState, 'date'>, g: General): number {
  return yearNow(state) - g.birthYear;
}

/** A new officer of the given culture. */
export function generateGeneral(
  map: WorldMap,
  culture: number,
  year: number,
  ageMin: number,
  ageMax: number,
  id: number,
  rng: Rng,
): General {
  const set = soundSetById((map.cultures[culture] as { soundSet: string }).soundSet);
  const used = new Set<string>();
  const name = `${generateName(set, rng, 'place', used, 12)} ${generateName(set, rng, 'place', used, 12)}`;
  return {
    id,
    name,
    birthYear: year - rng.range(ageMin, ageMax),
    skill: rng.range(0.2, 0.9),
    loyalty: rng.range(0.3, 0.95),
    ambition: rng.range(0.1, 0.9),
    trait: rng.pick(TRAITS),
    popularity: rng.range(0.05, 0.3),
    victories: 0,
  };
}

/** The officer corps a nation starts with. */
export function initialCorps(
  map: WorldMap,
  culture: number,
  year: number,
  seed: number | string,
  nationId: string,
  content: Content,
): General[] {
  const b = content.balance.generals;
  const rng = RngClass.fromSeed('generals', seed, nationId);
  const out: General[] = [];
  for (let i = 1; i <= b.count; i++) {
    out.push(generateGeneral(map, culture, year, b.startAgeMin, b.startAgeMax, i, rng));
  }
  return out;
}

/** How dangerous a general is to the leader: popular, ambitious and disloyal. */
export function generalRisk(g: General, commanding: boolean, content: Content): number {
  const risk = g.popularity * g.ambition * (1 - g.loyalty);
  return commanding ? risk * content.balance.generals.commandRiskFactor : risk;
}

export function commanding(state: GameState, nation: Nation, g: General): boolean {
  return state.wars.some(
    (w) =>
      (w.attacker === nation.id && w.commanders.attacker === g.id) ||
      (w.defender === nation.id && w.commanders.defender === g.id),
  );
}

/** Added yearly coup chance from the officer corps. */
export function generalCoupChance(state: GameState, nation: Nation, content: Content): number {
  let risk = 0;
  for (const g of nation.generals) risk += generalRisk(g, commanding(state, nation, g), content);
  return content.balance.generals.coupPerRisk * risk;
}

/** The general who takes power in a coup (removed from the corps), if any is dangerous enough. */
export function takeCoupGeneral(
  state: GameState,
  nation: Nation,
  content: Content,
): General | null {
  let best: General | null = null;
  let bestRisk = content.balance.generals.coupLeaderMinRisk;
  for (const g of nation.generals) {
    const r = generalRisk(g, commanding(state, nation, g), content);
    if (r >= bestRisk) {
      best = g;
      bestRisk = r;
    }
  }
  if (best) nation.generals = nation.generals.filter((g) => g.id !== best?.id);
  return best;
}

/** AI scoring: skill minus a weighted coup risk. */
export function generalScore(g: General, content: Content): number {
  return g.skill - content.balance.generals.aiRiskWeight * generalRisk(g, false, content);
}

export interface CommanderEffect {
  attack: number;
  defence: number;
  supply: number;
}

const NEUTRAL: CommanderEffect = { attack: 1, defence: 1, supply: 1 };

/** Multipliers for one side's strength from its commander. */
export function commanderEffect(
  nation: Nation,
  commanderId: number | null,
  content: Content,
): CommanderEffect {
  if (commanderId === null) return NEUTRAL;
  const g = nation.generals.find((x) => x.id === commanderId);
  if (!g) return NEUTRAL;
  const b = content.balance.generals;
  const s = (g.skill - 0.5) * 2 * b.skillEffect;
  const a = g.trait === 'aggressive' ? b.traitEffect : g.trait === 'cautious' ? -b.traitEffect : 0;
  return {
    attack: 1 + s + a,
    defence: 1 + s - a,
    supply: 1 + (g.trait === 'logistician' ? b.logisticianEffect : 0),
  };
}

function busyIds(state: GameState, nation: Nation, except: War | null): Set<number> {
  const ids = new Set<number>();
  for (const w of state.wars) {
    if (w === except) continue;
    if (w.attacker === nation.id && w.commanders.attacker !== null) ids.add(w.commanders.attacker);
    if (w.defender === nation.id && w.commanders.defender !== null) ids.add(w.commanders.defender);
  }
  return ids;
}

/** Make sure every side of every war has a valid commander (the best free general otherwise). */
export function assignCommanders(state: GameState, content: Content): void {
  for (const war of state.wars) {
    for (const side of ['attacker', 'defender'] as const) {
      const nation = state.nations.find((n) => n.id === war[side]);
      if (!nation) continue;
      const cur = war.commanders[side];
      if (cur !== null && nation.generals.some((g) => g.id === cur)) continue;
      const busy = busyIds(state, nation, war);
      let best: General | null = null;
      for (const g of nation.generals) {
        if (busy.has(g.id)) continue;
        if (!best || generalScore(g, content) > generalScore(best, content)) best = g;
      }
      war.commanders[side] = best ? best.id : null;
    }
  }
}

/** Experience and popularity from one combat round: `loss` is our loss, `enemyLoss` theirs. */
export function recordBattle(
  war: War,
  side: 'attacker' | 'defender',
  nation: Nation,
  loss: number,
  enemyLoss: number,
  rng: Rng,
  content: Content,
): void {
  const id = war.commanders[side];
  const g = id === null ? undefined : nation.generals.find((x) => x.id === id);
  if (!g) return;
  const b = content.balance.generals;
  if (enemyLoss > 0 && enemyLoss >= b.winRatio * loss) {
    g.victories += 1;
    g.popularity = clamp01(g.popularity + b.victoryPopularity * (1 - g.popularity));
  } else if (loss > 0 && loss >= b.winRatio * enemyLoss) {
    g.popularity = clamp01(g.popularity - b.defeatPopularity);
    const roll = rng.next();
    if (roll < b.defeatKillChance + b.defeatSackChance) {
      nation.generals = nation.generals.filter((x) => x.id !== g.id);
      war.commanders[side] = null;
    }
  }
}

/** One tick of one nation's officer corps: popularity fades, old officers retire, new ones rise. */
export function updateGenerals(state: GameState, nation: Nation, content: Content): void {
  const b = content.balance.generals;
  const dt = yearsPerTick(state);
  const now = yearNow(state);
  for (const g of nation.generals) g.popularity *= 1 - Math.min(1, b.popularityDecayPerYear * dt);
  const old = nation.generals.some((g) => now - g.birthYear >= b.retireFromAge);
  const short = nation.generals.length < b.count;
  if (old || short) {
    const rng = RngClass.fromSeed('generals', state.seed, state.tick, nation.id);
    if (old) {
      nation.generals = nation.generals.filter(
        (g) => now - g.birthYear < b.retireFromAge || !rng.chance(b.retirePerYear * dt),
      );
    }
    if (
      nation.generals.length === 0 ||
      (nation.generals.length < b.count && rng.chance(b.replenishPerYear * dt))
    ) {
      nation.generals.push(
        generateGeneral(
          state.map,
          nation.culture,
          now,
          b.newAgeMin,
          b.newAgeMax,
          nation.nextGeneralId,
          rng,
        ),
      );
      nation.nextGeneralId += 1;
    }
  }
  // A popular commander at the head of a war lifts war support a little.
  for (const w of state.wars) {
    const id =
      w.attacker === nation.id
        ? w.commanders.attacker
        : w.defender === nation.id
          ? w.commanders.defender
          : null;
    const g = id === null ? undefined : nation.generals.find((x) => x.id === id);
    if (g) {
      nation.resources.warSupport = clamp01(
        nation.resources.warSupport + b.warSupportPerPopularity * g.popularity * dt,
      );
    }
  }
}
