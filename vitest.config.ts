import { defineConfig } from 'vitest/config';
// (testTimeout: a minute, not vitest's five seconds. Several tests work through every preset or settle a cloth and take
// one to three seconds on the reference machine; on GitHub's smaller one a 1.7 s test ran past five and failed the gate.)
export default defineConfig({ test: { include: ['packages/*/test/**/*.test.{ts,mjs}', 'scripts/test/**/*.test.mjs', 'apps/*/test/**/*.test.ts'], environment: 'node', testTimeout: 60000 } });
