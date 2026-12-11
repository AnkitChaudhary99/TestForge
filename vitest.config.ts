import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: [
      'packages/*/src/__tests__/**/*.test.ts',
      'apps/*/src/__tests__/**/*.test.ts',
    ],
    testTimeout: 30000,
  },
});
