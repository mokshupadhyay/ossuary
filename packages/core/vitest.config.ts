import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Properties run their full numRuns with no wall-clock interrupt, so a busy machine is slower but
    // never red. These timeouts only stop a hung test; keep them equal to PROPERTY_TEST_TIMEOUT_MS
    // in tests/helpers/arbitraries.ts (checked by tests/unit/runConfig.test.ts).
    testTimeout: 900_000,
    // createTestDb() boots pglite in beforeEach/beforeAll; under heavy load that can take minutes.
    hookTimeout: 300_000,
    include: ['tests/**/*.test.ts', 'tests/**/*.property.ts'],
  },
});
