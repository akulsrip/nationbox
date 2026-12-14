import { describe, expect, it } from 'vitest';
import { measure } from '../src/balanceMetrics';

// Light regression check: loose bands, two seeds, 30 years. The full table is `pnpm balance`.
describe('balance regression', () => {
  for (const seed of [1, 2]) {
    it(`seed ${seed} stays inside loose bands`, () => {
      const m = measure({ seed, years: 30 });
      expect(m.rejected).toBe(0);
      expect(m.stabilityMean).toBeGreaterThan(0.3);
      expect(m.stabilityMean).toBeLessThan(0.7);
      expect(m.stabilityMinEver).toBeGreaterThan(0.15);
      expect(m.priceAtCapWorst).toBeLessThan(0.35);
      expect(m.reservesLeft).toBeGreaterThan(0.1);
      expect(m.techsFinal).toBeGreaterThan(5);
      expect(m.techsFinal).toBeLessThan(16);
      expect(m.zeroTreasuryShare).toBeLessThan(0.95);
      expect(m.maxGrowth).toBeLessThan(4);
    });
  }
});
