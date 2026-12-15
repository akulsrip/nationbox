import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Long headless runs (50 simulated years, checked every tick) need more than the 5 s default.
    testTimeout: 30000,
    include: [
      'sim/test/**/*.test.ts',
      'session/test/**/*.test.ts',
      'cli/test/**/*.test.ts',
      'web/test/**/*.test.ts',
      'server/test/**/*.test.ts',
    ],
  },
});
