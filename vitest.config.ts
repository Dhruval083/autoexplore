import { defineConfig } from 'vitest/config';

// Unit tests for every package and app. End-to-end tests against the sample bank are separate
// (npm run mock:e2e), because they need a browser and a running app.
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
  },
});
