import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Long headless runs (50 simulated years, checked every tick) need more than the 5 s default.
    // They take 10 to 20 s alone and up to about 40 s with the whole suite running in parallel.
    testTimeout: 90000,
    include: [
      'sim/test/**/*.test.ts',
      'session/test/**/*.test.ts',
      'cli/test/**/*.test.ts',
      'web/test/**/*.test.ts',
      'server/test/**/*.test.ts',
    ],
  },
});
