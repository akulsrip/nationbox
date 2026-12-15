import { Rng, generateName, soundSetById } from '@nationbox/sim';
import type { Nation, WorldMap } from '@nationbox/sim';

/** The chief of staff's name: made from the nation's culture, the same every visit. */
export function chiefName(map: WorldMap, nation: Nation): string {
  const culture = map.cultures[nation.culture];
  if (!culture) return 'the Chief of Staff';
  const set = soundSetById(culture.soundSet);
  const rng = Rng.fromSeed(map.meta.seed, 'chief', nation.id);
  return (
    generateName(set, rng, 'country', new Set<string>(), 20).replace(/(ia|a|land)$/i, '') + 'son'
  );
}
