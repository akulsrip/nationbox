import cultureJson from '../../../data/cultures.json' with { type: 'json' };
import type { Rng } from '../core/rng';

/** An invented sound set (data/cultures.json): phoneme inventories and syllable shapes. */
export interface SoundSet {
  id: string;
  label: string;
  onsets: string[];
  vowels: string[];
  codas: string[];
  codaChance: number;
  /** Syllables in a name root, [min, max]. */
  syllables: [number, number];
  placeSuffixes: string[];
  suffixChance: number;
  countryEndings: string[];
  demonymEndings: string[];
}

export const soundSets = cultureJson.cultures as SoundSet[];

export function soundSetById(id: string): SoundSet {
  const set = soundSets.find((s) => s.id === id);
  if (!set) throw new Error(`Unknown sound set ${id}`);
  return set;
}

const pick = <T>(rng: Rng, items: readonly T[]): T => items[rng.int(0, items.length - 1)] as T;
const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A pronounceable root: onset + vowel (+ coda) syllables. Never starts with a vowel-less syllable. */
function root(set: SoundSet, rng: Rng, syllables: number): string {
  let out = '';
  for (let i = 0; i < syllables; i++) {
    out += pick(rng, set.onsets) + pick(rng, set.vowels);
    if (rng.chance(set.codaChance) || i === syllables - 1) {
      // The last syllable often closes, so names do not all end in a vowel.
      if (rng.chance(i === syllables - 1 ? 0.5 : 1)) out += pick(rng, set.codas);
    }
  }
  return out;
}

const MIN_NAME_LENGTH = 4;

/** The kind of thing being named decides how the root is finished. */
export type NameKind = 'place' | 'country' | 'demonym';

function once(set: SoundSet, rng: Rng, kind: NameKind, extra: number): string {
  const [lo, hi] = set.syllables;
  switch (kind) {
    case 'place': {
      // A suffix replaces a second syllable, so names stay short.
      if (rng.chance(set.suffixChance)) {
        return capitalise(root(set, rng, lo + extra) + pick(rng, set.placeSuffixes));
      }
      return capitalise(root(set, rng, rng.int(lo, hi) + extra));
    }
    case 'country':
      return capitalise(root(set, rng, lo + extra) + pick(rng, set.countryEndings));
    case 'demonym':
      return capitalise(root(set, rng, lo + extra) + pick(rng, set.demonymEndings));
  }
}

/**
 * A name in the sound set's style that is not in `used` (which is updated). Retries with
 * longer roots if the short ones keep colliding, so it always terminates.
 */
export function generateName(
  set: SoundSet,
  rng: Rng,
  kind: NameKind,
  used: Set<string>,
  attempts: number,
): string {
  for (let extra = 0; ; extra++) {
    for (let i = 0; i < attempts; i++) {
      const name = once(set, rng, kind, extra);
      if (name.length >= MIN_NAME_LENGTH && !used.has(name)) {
        used.add(name);
        return name;
      }
    }
  }
}
