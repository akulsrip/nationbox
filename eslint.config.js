// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Math functions whose results are not guaranteed bit-identical across JS engines.
 * Banned in sim/ to keep runs deterministic across machines (saves, bug repro, multiplayer).
 * Basic arithmetic, Math.sqrt, floor/ceil/round/trunc, min/max, abs, imul are exact and allowed.
 */
const NONDETERMINISTIC_MATH = [
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'pow',
  'cbrt',
  'hypot',
].map((property) => ({
  object: 'Math',
  property,
  message:
    property === 'random'
      ? 'Use the seeded Rng from sim/src/core/rng.ts.'
      : 'Not bit-identical across engines; breaks determinism. Use arithmetic or an approximation in sim/src/core/math.ts.',
}));

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'coverage/**', 'runs/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
    },
  },
  {
    files: [
      'cli/**/*.ts',
      '*.config.ts',
      '*.config.js',
      'web/e2e/**/*.mjs',
      'web/*.config.ts',
      'scripts/**/*.mjs',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['web/**/*.ts', 'web/**/*.tsx'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Simulation purity: no I/O, no clocks, no unseeded randomness, no presentation code.
    files: ['sim/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'navigator',
          'localStorage',
          'sessionStorage',
          'fetch',
          'setTimeout',
          'setInterval',
          'setImmediate',
          'requestAnimationFrame',
          'performance',
          'process',
          'require',
          'Buffer',
          'crypto',
          'structuredClone',
          'Date',
          'Intl',
          'console',
        ].map((name) => ({ name, message: `sim/ must stay pure: '${name}' is not allowed.` })),
      ],
      'no-restricted-properties': ['error', ...NONDETERMINISTIC_MATH],
      'no-restricted-syntax': [
        'error',
        {
          selector: "BinaryExpression[operator='**']",
          message: 'Exponentiation is not bit-identical across engines; breaks determinism.',
        },
        {
          selector: "AssignmentExpression[operator='**=']",
          message: 'Exponentiation is not bit-identical across engines; breaks determinism.',
        },
        {
          selector: 'ForInStatement',
          message: 'Iterate arrays or explicit key lists; keep iteration order obvious.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'sim/ must not use Node APIs.' },
            {
              group: ['fs', 'path', 'os', 'crypto', 'util', 'child_process', 'worker_threads'],
              message: 'sim/ must not use Node APIs.',
            },
            {
              group: ['**/cli/**', '**/web/**', '@nationbox/cli', '@nationbox/web'],
              message: 'sim/ must not depend on presentation or tooling code.',
            },
          ],
        },
      ],
    },
  },
  {
    // The game session is shared by the web worker and the Node host: no environment APIs.
    // Clocks and timers are injected (session/src/clock.ts); unlike sim/ it may use any Math.
    files: ['session/src/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'navigator',
          'localStorage',
          'sessionStorage',
          'fetch',
          'setTimeout',
          'setInterval',
          'setImmediate',
          'requestAnimationFrame',
          'performance',
          'process',
          'require',
          'Buffer',
          'Date',
          'console',
        ].map((name) => ({
          name,
          message: `session/ must stay environment-free: '${name}' is not allowed (inject it).`,
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'session/ must not use Node APIs.' },
            {
              group: ['**/cli/**', '**/web/**', '**/server/**', '@nationbox/web'],
              message: 'session/ must not depend on presentation or host code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['server/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    // Tests may use console for debugging but otherwise follow sim rules.
    files: ['sim/test/**/*.ts', 'cli/test/**/*.ts', 'session/test/**/*.ts', 'server/test/**/*.ts'],
    rules: { 'no-restricted-globals': 'off', '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
