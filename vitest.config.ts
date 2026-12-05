import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['packages/*/test/**/*.test.{ts,mjs}', 'scripts/test/**/*.test.mjs', 'apps/*/test/**/*.test.ts'], environment: 'node' } });
