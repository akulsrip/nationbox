import { cyrb128 } from './hash';

/** Serialisable PRNG state: four unsigned 32-bit words (xoshiro128**). */
export type RngState = [number, number, number, number];

/** Build an RNG state from any combination of seed parts (seed, tick, nation id...). */
export function seedRng(...parts: (string | number)[]): RngState {
  const state = cyrb128(parts.join('|'));
  // xoshiro must never have an all-zero state.
  if (state.every((w) => w === 0)) state[0] = 1;
  return state;
}

/**
 * xoshiro128** (Blackman & Vigna). Small, fast, good statistical quality, and
 * fully deterministic because it only uses 32-bit integer operations.
 *
 * An Rng owns a private copy of its state; read it back with `state()` to persist it.
 */
export class Rng {
  private s: RngState;

  constructor(state: RngState) {
    this.s = [state[0] >>> 0, state[1] >>> 0, state[2] >>> 0, state[3] >>> 0];
  }

  static fromSeed(...parts: (string | number)[]): Rng {
    return new Rng(seedRng(...parts));
  }

  state(): RngState {
    return [this.s[0], this.s[1], this.s[2], this.s[3]];
  }

  /** Next unsigned 32-bit integer. */
  nextU32(): number {
    const s = this.s;
    const result = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
    const t = s[1] << 9;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotl(s[3], 11);
    s[0] >>>= 0;
    s[1] >>>= 0;
    s[2] >>>= 0;
    s[3] >>>= 0;
    return result;
  }

  /** Float in [0, 1). */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty array');
    return items[Math.floor(this.next() * items.length)] as T;
  }
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}
