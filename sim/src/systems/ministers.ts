import type { Rng } from '../core/rng';
import { liveNations } from './annex';
import type { Content, FactionId, Ministry } from '../content/types';
import { generateName, soundSetById } from '../worldgen';
import type { WorldMap } from '../worldgen';
import type { GameState, Minister, Nation } from '../state/types';
import { yearsPerTick } from './economy';

/** Cabinet order. Each ministry has a title role `minister<Name>` in data/titles.json. */
export const MINISTRIES: readonly Ministry[] = [
  'finance',
  'interior',
  'foreign',
  'defence',
  'industry',
  'intelligence',
];

/** The faction a minister is most likely tied to (placeholder). */
const NATURAL_FACTION: Record<Ministry, FactionId> = {
  finance: 'business',
  interior: 'regional',
  foreign: 'ideological',
  defence: 'military',
  industry: 'workers',
  intelligence: 'military',
};

function ministerName(map: WorldMap, culture: number, rng: Rng, used: Set<string>): string {
  const set = soundSetById((map.cultures[culture] as { soundSet: string }).soundSet);
  const given = generateName(set, rng, 'place', used, 12);
  const family = generateName(set, rng, 'place', used, 12);
  return `${given} ${family}`;
}

/** A new minister for a ministry, from the nation's culture. `used` collects names in use. */
export function generateMinister(
  map: WorldMap,
  culture: number,
  ministry: Ministry,
  factions: readonly FactionId[],
  rng: Rng,
  used: Set<string>,
): Minister {
  const name = ministerName(map, culture, rng, used);
  const faction = rng.chance(0.5)
    ? NATURAL_FACTION[ministry]
    : (factions[rng.int(0, factions.length - 1)] as FactionId);
  return {
    ministry,
    name,
    skill: rng.next(),
    loyalty: rng.next(),
    ambition: rng.next(),
    faction,
  };
}

export function generateCabinet(
  map: WorldMap,
  culture: number,
  factions: readonly FactionId[],
  rng: Rng,
): Minister[] {
  const used = new Set<string>();
  return MINISTRIES.map((m) => generateMinister(map, culture, m, factions, rng, used));
}

export function minister(nation: Nation, ministry: Ministry): Minister {
  const found = nation.cabinet.find((m) => m.ministry === ministry);
  if (!found) throw new Error(`${nation.id} has no ${ministry} minister`);
  return found;
}

/** Skill mapped to -1..+1 around the average minister (0.5). */
export function skillBalance(nation: Nation, ministry: Ministry): number {
  return (minister(nation, ministry).skill - 0.5) * 2;
}

/** Fractional swing from a finance, defence or industry minister, e.g. +0.04. */
export function skillEffect(nation: Nation, ministry: Ministry, content: Content): number {
  return content.balance.ministers.skillEffect * skillBalance(nation, ministry);
}

/** Replace a minister with a new one, tracking names in use. Returns the dismissed minister. */
export function replaceMinister(
  state: GameState,
  nation: Nation,
  ministry: Ministry,
  rng: Rng,
  content: Content,
): Minister {
  const old = minister(nation, ministry);
  const used = new Set(nation.cabinet.map((m) => m.name));
  const fresh = generateMinister(
    state.map,
    nation.culture,
    ministry,
    content.factions.map((f) => f.id),
    rng,
    used,
  );
  nation.cabinet[nation.cabinet.indexOf(old)] = fresh;
  return old;
}

/**
 * Resignations: each tick every minister draws once from the world RNG and quits with
 * probability resignRate * ambition * (1 - loyalty) per year. The replacement is generated at once.
 */
export function updateCabinet(
  state: GameState,
  rng: Rng,
  content: Content,
): { nationId: string; ministry: Ministry; name: string }[] {
  const x = content.balance.ministers;
  const dt = yearsPerTick(state);
  const resigned: { nationId: string; ministry: Ministry; name: string }[] = [];
  for (const nation of liveNations(state)) {
    for (const m of [...nation.cabinet]) {
      const p = x.resignRatePerYear * m.ambition * (1 - m.loyalty) * dt;
      if (rng.next() < p) {
        replaceMinister(state, nation, m.ministry, rng, content);
        resigned.push({ nationId: nation.id, ministry: m.ministry, name: m.name });
      }
    }
  }
  return resigned;
}
