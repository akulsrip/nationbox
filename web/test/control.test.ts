import { describe, expect, it } from 'vitest';
import { playerRules } from '../src/worker/control';

describe('playerRules', () => {
  it('is true for a ruling player and false while leading the opposition', () => {
    expect(playerRules({ opposition: null }, 'n001')).toBe(true);
    expect(playerRules({ opposition: { nationId: 'n001' } }, 'n001')).toBe(false);
    expect(playerRules({ opposition: { nationId: 'n002' } }, 'n001')).toBe(true);
    expect(playerRules({ opposition: null }, null)).toBe(false);
  });
});
